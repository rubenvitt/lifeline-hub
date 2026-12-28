use super::modul::ist_ausblendbar;
use super::modul_override::EinsatzModulOverride;
use super::recht::{EinsatzRecht, Rechte};
use super::{modul_override, Einsatz, EinsatzRolle, STATUS_ABGESCHLOSSEN, STATUS_AKTIV};
use crate::auth::Benutzer;
use crate::einsatz::effektiv::{effektiv_sichtbar, effektive_modul_rolle};
use crate::error::{AppError, LeseSperre};
use crate::org::modul_einstellung::OrgModulVorgabe;
use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};
use utoipa::ToSchema;

/// DSGVO-Schonfrist in Stunden: solange bleibt ein abgeschlossener Einsatz
/// für alle Mitglieder lesbar; danach nur noch für höhere Berechtigungen.
pub const NACHLAUF_STUNDEN: i64 = 24;

/// Ob ein abgeschlossener Einsatz noch in der Schonfrist liegt. Fehlt der
/// Zeitstempel oder ist er unparsebar, wird konservativ `false` geliefert.
pub fn ist_in_nachlauffrist(abgeschlossen_at: Option<&str>, jetzt: DateTime<Utc>) -> bool {
    let Some(s) = abgeschlossen_at else {
        return false;
    };
    let Some(abgeschlossen) = crate::zeit::parse_utc(s) else {
        return false;
    };
    jetzt - abgeschlossen < Duration::hours(NACHLAUF_STUNDEN)
}

/// Ob die Aufbewahrungsfrist abgelaufen ist (`jetzt >= retention_bis`). `None`
/// (keine Frist) oder ein unparsebarer Wert → `false`: die Sperre greift nur bei
/// gültig gesetzter Frist. Der Aufrufer wertet dies bewusst nur für ABGESCHLOSSENE
/// Einsätze aus — aktive Einsätze werden nie retention-gesperrt.
pub fn retention_abgelaufen(retention_bis: Option<&str>, jetzt: DateTime<Utc>) -> bool {
    let Some(s) = retention_bis else {
        return false;
    };
    let Some(frist) = crate::zeit::parse_utc(s) else {
        return false;
    };
    jetzt >= frist
}

/// Ob `neu` gegenüber `alt` eine Verkürzung der Aufbewahrungsfrist darstellt
/// (der Sperr-Zeitpunkt wird vorverlegt) und daher eine Bestätigung erfordert:
/// - Aufheben der Frist (`neu = None`, unbegrenzt) ist nie eine Verkürzung.
/// - Setzen einer Frist auf einen bislang unbegrenzten Einsatz (`alt = None`) zählt
///   als Verkürzung (von „unendlich" auf endlich).
/// - Sonst: ein früherer Zeitpunkt ist eine Verkürzung. Vergleich lexikografisch —
///   korrekt für das feste, links-aufgefüllte Format `%Y-%m-%d %H:%M:%S`; beide
///   Werte sind über `normalisiere_zeit` vereinheitlicht.
pub fn ist_fristverkuerzung(alt: Option<&str>, neu: Option<&str>) -> bool {
    match (alt, neu) {
        (_, None) => false,
        (None, Some(_)) => true,
        (Some(a), Some(n)) => n < a,
    }
}

/// Reine Lese-Policy für Einsätze (DSGVO-Lesezugriff):
/// - System-Admin und org-weite Führungskraft: jeden Einsatz der EIGENEN Organisation
///   (`einsatz_org_id == benutzer.org_id`) ohne Mitgliedschaft — aber KEINE fremden Orgs
///   (LFH-115, LLH-2353/ADR-0136, via [`crate::auth::Benutzer::darf_fremdeinsatz_lesen`]).
/// - Ohne Mitgliedschaft und ohne diesen Fremdeinsatz-Lesezugriff: kein Zugriff.
/// - Aktiver Einsatz: jedes Mitglied (jede Rolle).
/// - Abgeschlossener Einsatz in der Schonfrist: jedes Mitglied.
/// - Abgeschlossener Einsatz nach der Schonfrist: nur ein Mitglied mit `incident:archive_read`
///   (LLH-2282; bei den mitgelieferten Rollen die Einsatzleitung).
/// - Abgeschlossener Einsatz mit abgelaufener Aufbewahrungsfrist (`retention_bis`):
///   für NIEMANDEN lesbar, auch nicht für höhere Berechtigungen (DSGVO-Löschpflicht;
///   die Daten sind physisch noch da, der Purge folgt im Archiv-Feature). Greift nie
///   auf aktive Einsätze.
/// - Soft-Delete-Tombstone (`geloescht_at`, LFH-135): gesetzt → für NIEMANDEN lesbar,
///   vor allen anderen Checks (auch höhere Berechtigung, auch aktive Einsätze — der
///   Tombstone wird ausschließlich vom Purge auf abgeschlossene Einsätze gesetzt,
///   die Sperre ist aber bewusst statusunabhängig defensiv).
///
/// Liefert den Grund der Sperre oder `None`, wenn der Benutzer lesen darf (LLH-1819). Die
/// Reihenfolge der Gründe ist Datenschutz: zuerst `KeinMitglied` (weder Rolle noch
/// Fremdeinsatz-Lesezugriff), erst danach `NichtMehrLesbar` und `NachlaufAbgelaufen`. So erfährt
/// ein Fremder nie, dass ein Einsatz gelöscht oder abgelaufen ist; für das Ja/Nein ist die
/// Reihenfolge gleichgültig, es entspricht dem früheren `darf_lesen` für jede Eingabe.
///
/// `jetzt` wird injiziert (Testbarkeit).
#[allow(clippy::too_many_arguments)]
pub fn lese_sperre(
    benutzer: &Benutzer,
    einsatz_org_id: i64,
    status: &str,
    abgeschlossen_at: Option<&str>,
    retention_bis: Option<&str>,
    geloescht_at: Option<&str>,
    rolle: Option<EinsatzRolle>,
    rechte: &Rechte,
    jetzt: DateTime<Utc>,
) -> Option<LeseSperre> {
    let fremdleser = benutzer.darf_fremdeinsatz_lesen(einsatz_org_id);
    if rolle.is_none() && !fremdleser {
        return Some(LeseSperre::KeinMitglied);
    }
    // Soft-Delete-Tombstone und abgelaufene Aufbewahrung → harte Sperre, auch höhere Berechtigung.
    if geloescht_at.is_some_and(|s| !s.is_empty())
        || (status == STATUS_ABGESCHLOSSEN && retention_abgelaufen(retention_bis, jetzt))
    {
        return Some(LeseSperre::NichtMehrLesbar);
    }
    if fremdleser {
        return None;
    }
    if status == STATUS_AKTIV || ist_in_nachlauffrist(abgeschlossen_at, jetzt) {
        return None;
    }
    if rolle.is_some() && rechte.hat_einsatzrecht(EinsatzRecht::ArchiveRead) {
        None
    } else {
        Some(LeseSperre::NachlaufAbgelaufen)
    }
}

/// Darf der Benutzer den Einsatz lesen? Ja/Nein zu [`lese_sperre`].
#[allow(clippy::too_many_arguments)]
pub fn darf_lesen(
    benutzer: &Benutzer,
    einsatz_org_id: i64,
    status: &str,
    abgeschlossen_at: Option<&str>,
    retention_bis: Option<&str>,
    geloescht_at: Option<&str>,
    rolle: Option<EinsatzRolle>,
    rechte: &Rechte,
    jetzt: DateTime<Utc>,
) -> bool {
    lese_sperre(
        benutzer,
        einsatz_org_id,
        status,
        abgeschlossen_at,
        retention_bis,
        geloescht_at,
        rolle,
        rechte,
        jetzt,
    )
    .is_none()
}

/// Handler-Gate: liefert [`AppError::KeinLesezugriff`] mit dem Grund aus [`lese_sperre`], wenn
/// der Benutzer den Einsatz nicht lesen darf.
pub fn fordere_lesezugriff(
    benutzer: &Benutzer,
    einsatz: &Einsatz,
    rolle: Option<EinsatzRolle>,
    rechte: &Rechte,
) -> Result<(), AppError> {
    match lese_sperre(
        benutzer,
        einsatz.org_id,
        einsatz.status.as_str(),
        einsatz.abgeschlossen_at.as_deref(),
        einsatz.retention_bis.as_deref(),
        einsatz.geloescht_at.as_deref(),
        rolle,
        rechte,
        Utc::now(),
    ) {
        None => Ok(()),
        Some(grund) => Err(AppError::KeinLesezugriff(grund)),
    }
}

/// Org-Isolations-Floor (LFH-121): der minimale, un-vergessliche Zugriffs-Boden für
/// JEDEN einsatz-gebundenen Handler — gedacht, um vom `EinsatzKontext`-Extractor VOR
/// jedem `/api/incidents/{id}/…`-Handler erzwungen zu werden, damit die Cross-Org-Lücke
/// (LFH-115) strukturell nicht mehr „vergessen" werden kann.
///
/// Erlaubt, wenn der Benutzer Mitglied ist (`rolle.is_some()`) ODER den Einsatz als
/// höhere Berechtigung fremd lesen darf ([`Benutzer::darf_fremdeinsatz_lesen`]:
/// System-Admin und org-weite Führungskraft nur in der EIGENEN Org, ADR-0136). Sonst
/// [`AppError::KeinLesezugriff`] mit [`LeseSperre::KeinMitglied`] (LLH-1819).
///
/// BEWUSST schwächer als [`fordere_lesezugriff`]: dieser Floor erzwingt KEINE
/// DSGVO-Zeit-Policy (Nachlauffrist/Aufbewahrungsfrist/Tombstone) — die bleibt
/// handler-lokal über `fordere_lesezugriff`. Nur so kann der Extractor den Floor
/// pauschal ziehen, ohne den Sonderfall `aufbewahrungsfrist_setzen` auszusperren
/// (Admin/Einsatzleitung verlängert reaktiv die Frist eines bereits abgelaufenen
/// Einsatzes — dort sperrt `darf_lesen` hart, auch höhere Berechtigung).
pub fn fordere_org_zugehoerigkeit(
    benutzer: &Benutzer,
    einsatz_org_id: i64,
    rolle: Option<EinsatzRolle>,
) -> Result<(), AppError> {
    if rolle.is_some() || benutzer.darf_fremdeinsatz_lesen(einsatz_org_id) {
        Ok(())
    } else {
        Err(AppError::KeinLesezugriff(LeseSperre::KeinMitglied))
    }
}

/// Stellt sicher, dass die Rechtemenge das Einsatzrecht `recht` trägt (LLH-2282, Entwurf §5);
/// sonst `Forbidden`. Ohne Mitgliedschaft ist die Menge leer.
pub fn fordere_recht(rechte: &Rechte, recht: EinsatzRecht) -> Result<(), AppError> {
    if rechte.hat_einsatzrecht(recht) {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

/// Schreib-Gate eines Moduls (Entwurf §5): `module:<modul>:write`. `None` (Gate ohne Modul) heißt
/// „in irgendeinem Modul“. Die nicht ausblendbaren Module tragen keine Modulrechte; wer dort
/// schreibt, verwaltet den Einsatz (`incident:edit`). `Forbidden` sonst.
pub fn fordere_schreibrecht(rechte: &Rechte, modul: Option<&str>) -> Result<(), AppError> {
    let darf = match modul {
        None => rechte.darf_irgendwo_schreiben(),
        Some(m) if !ist_ausblendbar(m) => rechte.hat_einsatzrecht(EinsatzRecht::Edit),
        Some(m) => rechte.darf_schreiben(m),
    };
    if darf {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

/// Erfassungs-Gate eines Moduls (Entwurf §5, ADR-0072): `module:<modul>:record`, das `write`
/// einschließt. `None` heißt „in irgendeinem Modul“; nicht ausblendbare Module wie bei
/// [`fordere_schreibrecht`]. Nur für Handler der Positivliste, siehe `src/AGENTS.md`,
/// „Erfassungs-Gate (LLH-1817)“.
pub fn fordere_erfassungsrecht(rechte: &Rechte, modul: Option<&str>) -> Result<(), AppError> {
    let darf = match modul {
        None => rechte.darf_irgendwo_erfassen(),
        Some(m) if !ist_ausblendbar(m) => rechte.hat_einsatzrecht(EinsatzRecht::Edit),
        Some(m) => rechte.darf_erfassen(m),
    };
    if darf {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

/// Einsatzrecht `recht` ODER System-Admin der Einsatz-Org (`src/AGENTS.md`, „Admin-Schreibwege am
/// Einsatz“, LFH-1066): hinter `EinsatzVerwaltungszugriff` (`incident:edit`),
/// `EinsatzFuehrungszugriff` (`incident:command`) und `EinsatzWiedereroeffnungszugriff`
/// (`incident:close`). Der Admin einer fremden Org schreibt nur mit Mitgliedschaft (ADR-0136);
/// die Admin-Erlaubnis gilt NICHT für org-weite Führungskräfte ohne Mitgliedschaft.
pub fn fordere_recht_oder_admin(
    benutzer: &Benutzer,
    einsatz_org_id: i64,
    rechte: &Rechte,
    recht: EinsatzRecht,
) -> Result<(), AppError> {
    if benutzer.ist_admin() && benutzer.org_id == einsatz_org_id {
        return Ok(());
    }
    fordere_recht(rechte, recht)
}

/// Stellt sicher, dass der Einsatz noch aktiv (beschreibbar) ist: `Conflict` (409) bei
/// abgeschlossenem (read-only) Einsatz. Führt eine andere gekoppelte Instanz, ist der Einsatz hier
/// ein Spiegel, und dessen Schutz-Trigger antworten mit 409 (LLH-1641; ADR-0018, ADR-0044).
pub fn fordere_aktiv(einsatz: &Einsatz) -> Result<(), AppError> {
    if !einsatz.ist_aktiv() {
        return Err(AppError::Conflict(
            "Einsatz ist abgeschlossen und schreibgeschützt".into(),
        ));
    }
    Ok(())
}

/// Wer eine Modulfreigabe erfragt (LLH-2526): die Angaben über die Person, die neben dem
/// Benutzerkonto zählen.
#[derive(Debug, Clone, Copy, Default)]
pub struct ModulPerson<'a> {
    /// Ob die Person im Einsatz zur Führung gehört (`incident:leadership`, Modulstufe
    /// „Führung im Einsatz“); ein gekoppeltes Gerät nie.
    pub fuehrung: bool,
    /// Die Rechte eines Mitglieds, nach denen es Module lesen darf (`module:<m>:read`).
    /// `None`, wo keine Mitgliedschaft liest: Fremdleser der Org-Achse (ADR-0136), Wege ohne
    /// Person (Lagemonitor-Alarm, Kopplungsmaske) und ein gekoppeltes Gerät, dessen Ansicht
    /// über `lese_module` schneidet.
    pub lesen: Option<&'a Rechte>,
}

impl<'a> ModulPerson<'a> {
    /// Ein Mitglied mit seinen Rechten: Führung aus `incident:leadership`, Lesen je Modul.
    pub fn mitglied(rechte: &'a Rechte) -> Self {
        ModulPerson {
            fuehrung: rechte.hat_einsatzrecht(EinsatzRecht::Leadership),
            lesen: Some(rechte),
        }
    }
}

/// In den Tests der Freigabe steht `fuehrung` allein für eine Person ohne Leseschranke.
#[cfg(test)]
impl From<bool> for ModulPerson<'static> {
    fn from(fuehrung: bool) -> Self {
        ModulPerson {
            fuehrung,
            lesen: None,
        }
    }
}

/// Die effektive Modulfreigabe eines Benutzers für ein Modul (LFH-669) — Antwort von
/// `GET /api/incidents/{id}/module-access` und die EINE Auswertung hinter
/// [`fordere_modul_zugriff`] und [`erlaubte_module`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
pub struct ModulFreigabe {
    /// Das Modul erscheint in der Navigation. `false` nur, wenn ein ausblendbares Modul
    /// ausgeblendet ist — vom Einsatz oder, ohne eigenen Wert des Einsatzes, von der Organisation
    /// (LLH-1179) —, auch für System-Admins, die es dennoch erreichen (`zugriff`).
    pub sichtbar: bool,
    /// Der Benutzer darf die Endpunkte des Moduls aufrufen: genau die Entscheidung des
    /// Modul-Gates der Listen-Endpunkte.
    pub zugriff: bool,
}

/// Reine Auswertung der Modul-Sichtbarkeit/Berechtigung (LFH-132, LFH-669) gegen die bereits
/// geladenen Override-Maps eines Einsatzes.
///
/// `zugriff` — Reihenfolge (additive Verschärfung NACH dem bestehenden Lese-/Schreibrecht-Gate;
/// loosened nie eine bestehende Schranke):
/// 1. System-Admin der Einsatz-Org behält IMMER Zugriff (Mindest-Guard), unabhängig vom
///    Override; der Admin einer fremden Org nicht (LLH-2353, ADR-0136).
/// 2. Nicht-ausblendbare Module (Stammdaten, Einstellungen) sind NIE sperrbar — weder
///    versteckt noch rollen-beschränkt (Selbst-Aussperr-Schutz, beide Dimensionen). Ein
///    etwaiger Override darauf wird defensiv ignoriert.
/// 3. Ausblenden: effektive Sichtbarkeit = Einsatz-Override ?? Org-Vorgabe ?? sichtbar
///    ([`effektiv_sichtbar`], LLH-1179); `false` → kein Zugriff.
/// 4. Rollen-Schranke: effektive Rolle = Einsatz-Override ?? Org-Default. `admin` → nur
///    System-Admin der Einsatz-Org (oben schon durch); `fuehrungskraft` → System-Admin oder
///    Führungskraft der Einsatz-Org (`darf_fremdeinsatz_lesen(einsatz_org_id)`, LLH-1157);
///    `einsatzfuehrung` →
///    dieselben oder `fuehrung` (LFH-1150; seit LLH-2282 `incident:leadership`). `None` → frei;
///    ein unbekannter Wert sperrt (nur System-Admin), damit eine künftige Stufe nie als „frei“
///    gelesen wird.
/// 5. Lesen (LLH-2526): ein Mitglied ohne `module:<m>:read` sieht das Modul nicht
///    (`sichtbar` und `zugriff` `false`), außer es ist Führungskraft der Einsatz-Org: die
///    Org-Achse geht vor, sonst gäbe das Entfernen aus dem Einsatz mehr Lesen als die
///    Mitgliedschaft (Entscheidung 08.12.2026, Entwurf
///    `docs/superpowers/specs/2026-12-08-ssymsi7f-lesen-je-modul-design.md`).
///
/// `einsatz_org_id` ist die Organisation des Einsatzes: eine Führungskraft einer fremden
/// Organisation, die im Einsatz etwa als Beobachter Mitglied ist, zählt nicht als Führungskraft
/// (LLH-1157). `person.fuehrung` sagt, ob die Person im Einsatz zur Führung gehört
/// (`incident:leadership`, LLH-2282); ein gekoppeltes Gerät gibt `false`
/// ([`super::kontext::EinsatzKontext::modul_fuehrung`], design.md D4 der Change LFH-1150).
/// `person.lesen` trägt die Rechte eines Mitglieds für Schritt 5 ([`ModulPerson`]).
///
/// `sichtbar` hängt bewusst NICHT am Admin: ein ausgeblendetes Modul steht auch für ihn in
/// keiner Navigation (das bisherige Client-Verhalten), erreichbar bleibt es über `zugriff`.
///
/// Die Seite „Kräfte“ (`kraefteuebersicht`) öffnet auch mit dem Zugriff auf „Einheiten“
/// (LLH-2689): Sie hat keine eigenen Daten, ihre Tafel ist seit LLH-2542 die Liste der Einheiten,
/// und der Navigationseintrag „Einheiten“ führt dorthin. `sichtbar` bleibt die eigene Angabe:
/// Ein ausgeblendetes oder nicht lesbares „Kräfte“ steht weiter in keiner Navigation, an seiner
/// Stelle steht „Einheiten“.
pub fn modul_freigabe<'a>(
    overrides: &HashMap<String, EinsatzModulOverride>,
    org_defaults: &HashMap<String, OrgModulVorgabe>,
    modul_key: &str,
    benutzer: &Benutzer,
    einsatz_org_id: i64,
    person: impl Into<ModulPerson<'a>>,
) -> ModulFreigabe {
    let person = person.into();
    let eigene = eigene_modul_freigabe(
        overrides,
        org_defaults,
        modul_key,
        benutzer,
        einsatz_org_id,
        person,
    );
    if modul_key == KRAEFTE && !eigene.zugriff {
        let einheiten = eigene_modul_freigabe(
            overrides,
            org_defaults,
            EINHEITEN,
            benutzer,
            einsatz_org_id,
            person,
        );
        return ModulFreigabe {
            sichtbar: eigene.sichtbar,
            zugriff: einheiten.zugriff,
        };
    }
    eigene
}

/// Seite „Kräfte“, die auch mit dem Zugriff auf [`EINHEITEN`] öffnet ([`modul_freigabe`]).
const KRAEFTE: &str = "kraefteuebersicht";
const EINHEITEN: &str = "einheiten";

/// [`modul_freigabe`] eines Moduls für sich, ohne die Kopplung von „Kräfte“ an „Einheiten“.
fn eigene_modul_freigabe(
    overrides: &HashMap<String, EinsatzModulOverride>,
    org_defaults: &HashMap<String, OrgModulVorgabe>,
    modul_key: &str,
    benutzer: &Benutzer,
    einsatz_org_id: i64,
    person: ModulPerson<'_>,
) -> ModulFreigabe {
    let ModulPerson { fuehrung, lesen } = person;
    if !ist_ausblendbar(modul_key) {
        return ModulFreigabe {
            sichtbar: true,
            zugriff: true,
        };
    }
    let ueberschreibung = overrides.get(modul_key);
    let org_vorgabe = org_defaults.get(modul_key);
    let sichtbar = !is_ausgeblendet(overrides, org_defaults, modul_key);
    // Die Freifahrt des Admins gilt nur in der Einsatz-Org (LLH-2353, ADR-0136), wie an den
    // Schreibwegen (LFH-1066). Ein Admin einer fremden Org, der Mitglied ist, läuft durch die
    // Rollenprüfung unten.
    let admin_der_einsatz_org = benutzer.ist_admin() && benutzer.org_id == einsatz_org_id;
    if admin_der_einsatz_org {
        return ModulFreigabe {
            sichtbar,
            zugriff: true,
        };
    }
    if !sichtbar {
        return ModulFreigabe {
            sichtbar,
            zugriff: false,
        };
    }
    let einsatz_override_rolle = ueberschreibung.and_then(|o| o.benoetigte_rolle.as_deref());
    let org_default = org_vorgabe.and_then(|v| v.benoetigte_rolle.as_deref());
    // Dieselbe Grenze wie beim Lesen ohne Mitgliedschaft: System-Admin oder Führungskraft der
    // Einsatz-Org, nie die einer fremden Organisation (LLH-1157).
    let fuehrungskraft_der_einsatz_org = benutzer.darf_fremdeinsatz_lesen(einsatz_org_id);
    let zugriff = match effektive_modul_rolle(einsatz_override_rolle, org_default).as_deref() {
        None => true,
        Some("fuehrungskraft") => fuehrungskraft_der_einsatz_org,
        Some("einsatzfuehrung") => fuehrungskraft_der_einsatz_org || fuehrung,
        // `admin` und jeder unbekannte Wert: nur System-Admin der Einsatz-Org, und der ist oben
        // bereits durch.
        Some(_) => false,
    };
    // Schritt 5: Lesen je Modul (LLH-2526); die Org-Achse geht vor.
    if !fuehrungskraft_der_einsatz_org && lesen.is_some_and(|r| !r.darf_lesen(modul_key)) {
        return ModulFreigabe {
            sichtbar: false,
            zugriff: false,
        };
    }
    ModulFreigabe { sichtbar, zugriff }
}

/// Ob ein Modul im Einsatz ausgeblendet ist: wirksame Sichtbarkeit `false` (Einsatz-Override,
/// sonst Org-Vorgabe, LLH-1179). Hängt an keiner Person und keiner Rolle; nicht ausblendbare
/// Module sind es nie. Die eine Auswertung hinter [`ModulFreigabe::sichtbar`] und
/// [`load_ausgeblendete_module`].
fn is_ausgeblendet(
    overrides: &HashMap<String, EinsatzModulOverride>,
    org_defaults: &HashMap<String, OrgModulVorgabe>,
    modul_key: &str,
) -> bool {
    ist_ausblendbar(modul_key)
        && !effektiv_sichtbar(
            overrides.get(modul_key).and_then(|o| o.sichtbar),
            org_defaults.get(modul_key).and_then(|v| v.sichtbar),
        )
}

/// Die Modul-Keys ([`super::modul::MODUL_KEYS`]), die im Einsatz ausgeblendet sind
/// ([`is_ausgeblendet`]). Rein, gegen die geladenen Override-Maps.
pub fn ausgeblendete_module_from(
    overrides: &HashMap<String, EinsatzModulOverride>,
    org_defaults: &HashMap<String, OrgModulVorgabe>,
) -> HashSet<&'static str> {
    super::modul::MODUL_KEYS
        .iter()
        .copied()
        .filter(|key| is_ausgeblendet(overrides, org_defaults, key))
        .collect()
}

/// [`ausgeblendete_module_from`] aus der Datenbank. Für Anzeigen ohne Person, die zeigen sollen,
/// was der Einsatz zeigt: die Alarmzeile des Lagemonitors (LLH-1964,
/// `frontend/src/geraet/AGENTS.md`, Lagemonitor).
pub async fn load_ausgeblendete_module(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
) -> Result<HashSet<&'static str>, AppError> {
    let (overrides, org_defaults) = lade_modul_regeln(pool, einsatz_id, org_id).await?;
    Ok(ausgeblendete_module_from(&overrides, &org_defaults))
}

/// Ob das Modul `modul_key` im Einsatz ausgeblendet ist ([`is_ausgeblendet`]), gelesen auf einer
/// offenen Verbindung: für einen Schreibweg ohne Person, der in derselben Transaktion prüft, ob
/// jemand das Ergebnis sehen kann (Meldungsvorschläge, LLH-2112).
pub async fn is_modul_ausgeblendet_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    modul_key: &str,
) -> Result<bool, AppError> {
    let overrides = modul_override::laden_alle(&mut *conn, einsatz_id).await?;
    let org_defaults = crate::org::modul_einstellung::laden_alle(&mut *conn, org_id).await?;
    Ok(is_ausgeblendet(&overrides, &org_defaults, modul_key))
}

/// Per-Handler-Guard für die Modul-Berechtigung (LFH-132): `Forbidden`, wenn
/// [`modul_freigabe`] keinen Zugriff gibt.
pub fn fordere_modul_zugriff<'a>(
    overrides: &HashMap<String, EinsatzModulOverride>,
    org_defaults: &HashMap<String, OrgModulVorgabe>,
    modul_key: &str,
    benutzer: &Benutzer,
    einsatz_org_id: i64,
    person: impl Into<ModulPerson<'a>>,
) -> Result<(), AppError> {
    if modul_freigabe(
        overrides,
        org_defaults,
        modul_key,
        benutzer,
        einsatz_org_id,
        person,
    )
    .zugriff
    {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

/// Ob `benutzer` das Modul `modul_key` in diesem Einsatz nutzen darf, gelesen auf einer offenen
/// Verbindung: für einen Einsatz, den dieselbe Transaktion eben angelegt hat (Übernahme einer
/// Planung, LLH-1587), samt der Module, die seine Vorlage ausblendet.
pub async fn can_use_modul_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    modul_key: &str,
    benutzer: &Benutzer,
    person: ModulPerson<'_>,
) -> Result<bool, AppError> {
    let overrides = modul_override::laden_alle(&mut *conn, einsatz_id).await?;
    let org_defaults = crate::org::modul_einstellung::laden_alle(&mut *conn, org_id).await?;
    Ok(modul_freigabe(
        &overrides,
        &org_defaults,
        modul_key,
        benutzer,
        org_id,
        person,
    )
    .zugriff)
}

/// Lädt die beiden Eingaben der Modulregel: Einsatz-Override-Map und Org-Modul-Defaults.
///
/// Bewusst uncached (LFH-230): Autorisierungs-Daten; ein Rechte-Entzug muss sofort
/// greifen. Override-/Org-Default-Maps sind auf je eine Zeile pro Modul-Key gedeckelt
/// (PK `(einsatz_id, modul_key)` / `(org_id, modul_key)`) — ein Per-Request-Cache
/// spart nichts (kein Handler zieht das Gate doppelt), ein App-Cache tauschte den
/// korrektheits-neutralen Read gegen eine Invalidierungs-Angriffsfläche.
pub async fn lade_modul_regeln(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
) -> Result<
    (
        HashMap<String, EinsatzModulOverride>,
        HashMap<String, OrgModulVorgabe>,
    ),
    AppError,
> {
    let overrides = modul_override::laden_alle(pool, einsatz_id).await?;
    let org_defaults = crate::org::modul_einstellung::laden_alle(pool, org_id).await?;
    Ok((overrides, org_defaults))
}

/// Welche der `module` in diesem Einsatz einem gekoppelten Gerät gesperrt sind (LFH-892): ein
/// Konto ohne System- und Org-Rolle und ohne Einsatzrolle für die Modulfreigabe (LFH-1150,
/// [`super::kontext::EinsatzKontext::modul_fuehrung`]). Die Kopplungsmaske nennt sie, bevor ein
/// Gerät gekoppelt wird, das seine Ansicht nicht nutzen könnte.
pub async fn gesperrt_fuer_geraet(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    module: &[&'static str],
) -> Result<Vec<&'static str>, AppError> {
    let (overrides, org_defaults) = lade_modul_regeln(pool, einsatz_id, org_id).await?;
    let mitglied = Benutzer {
        id: 0,
        org_id,
        anzeigename: String::new(),
        benutzername: String::new(),
        passwort_hash: String::new(),
        system_rolle: crate::auth::SystemRolle::Keiner,
        org_rolle: crate::auth::OrgRolle::Keine,
        aktiv: true,
        erstellt_at: String::new(),
        neue_oberflaeche: false,
        konto_kennung: None,
    };
    Ok(module
        .iter()
        .copied()
        .filter(|m| {
            !modul_freigabe(
                &overrides,
                &org_defaults,
                m,
                &mitglied,
                org_id,
                ModulPerson::default(),
            )
            .zugriff
        })
        .collect())
}

/// Async-Wrapper für Route-Handler: lädt die Modulregeln aus der DB und ruft dann
/// `fordere_modul_zugriff` auf.
pub async fn fordere_modul_zugriff_laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    modul_key: &str,
    benutzer: &Benutzer,
    person: ModulPerson<'_>,
) -> Result<(), AppError> {
    let (overrides, org_defaults) = lade_modul_regeln(pool, einsatz_id, org_id).await?;
    fordere_modul_zugriff(
        &overrides,
        &org_defaults,
        modul_key,
        benutzer,
        org_id,
        person,
    )
}

/// Die Freigabe JEDES Modul-Keys ([`super::modul::MODUL_KEYS`]) für `benutzer` in diesem
/// Einsatz (LFH-669): die Auskunft, nach der der Client Module zeigt und Daten lädt, statt
/// die Regel nachzubauen (ihm fehlen die Org-Defaults).
pub async fn modul_freigaben(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    benutzer: &Benutzer,
    person: ModulPerson<'_>,
) -> Result<HashMap<&'static str, ModulFreigabe>, AppError> {
    let (overrides, org_defaults) = lade_modul_regeln(pool, einsatz_id, org_id).await?;
    Ok(super::modul::MODUL_KEYS
        .iter()
        .map(|key| {
            (
                *key,
                modul_freigabe(&overrides, &org_defaults, key, benutzer, org_id, person),
            )
        })
        .collect())
}

/// Die Modul-Keys, die `benutzer` in diesem Einsatz sehen darf — [`modul_freigaben`] mit
/// `zugriff`.
///
/// Konsumenten: der Event-Filter des Live-Feeds (F01/LFH-227) und die Modulzähler
/// (LFH-612) — beide gehören keinem Modul und lassen die Modulrechte als FILTER wirken,
/// nicht als Türsteher. Eine zweite Auswertung der Rangfolge daneben wäre die Stelle, an
/// der ein Zähler ein Modul verriete, das die Liste mit 403 abweist.
pub async fn erlaubte_module(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    benutzer: &Benutzer,
    person: ModulPerson<'_>,
) -> Result<HashSet<&'static str>, AppError> {
    Ok(modul_freigaben(pool, einsatz_id, org_id, benutzer, person)
        .await?
        .into_iter()
        .filter(|(_, f)| f.zugriff)
        .map(|(key, _)| key)
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::{
        OrgRolle, SystemRolle, ORG_ROLLE_FUEHRUNGSKRAFT, ORG_ROLLE_KEINE, ROLLE_ADMIN, ROLLE_KEINER,
    };
    use crate::einsatz::recht::mitgeliefert;
    use crate::einsatz::{EinsatzStatus, STATUS_ABGESCHLOSSEN, STATUS_AKTIV};

    /// Die Rechte der mitgelieferten Rolle; `None` (kein Mitglied) trägt keine (LLH-2282).
    fn rechte_von(rolle: Option<EinsatzRolle>) -> Rechte {
        rolle.map(mitgeliefert).unwrap_or_default()
    }

    /// Ob die mitgelieferte Rolle zur Führung gehört (`incident:leadership`), wie
    /// `EinsatzKontext::modul_fuehrung` für eine Person.
    fn fuehrung(rolle: Option<EinsatzRolle>) -> bool {
        rechte_von(rolle).hat_einsatzrecht(EinsatzRecht::Leadership)
    }

    fn rechte(keys: &[&str]) -> Rechte {
        let keys: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
        Rechte::aus_keys(&keys).unwrap()
    }

    fn einsatz_mit_status(status: EinsatzStatus) -> Einsatz {
        Einsatz {
            id: 1,
            org_id: 1,
            org_name: "Orga".into(),
            pegel_festgelegt: false,
            teilschwaerzungen: None,
            evakuierung_angeordnet: false,
            nachforderungen_gewaehlt: false,
            sanitaetsdienst_gewaehlt: false,
            bezeichnung: "Lage".into(),
            stichwort: None,
            status,
            begonnen_at: "2026-05-23".into(),
            naechste_lagebesprechung_at: None,
            abgeschlossen_at: None,
            abgeschlossen_von: None,
            abgeschlossen_von_name: None,
            einsatzart: crate::einsatz::Einsatzart::Realeinsatz,
            einsatznummer_intern: None,
            angelegt_at: "2026-05-23".into(),
            leitstellen_nr: None,
            einsatzort: None,
            einsatzort_lat: None,
            einsatzort_lon: None,
            meldende_stelle: None,
            sachverhalt: None,
            anzahl_betroffene_initial: None,
            retention_bis: None,
            nachbereitung_bis: None,
            verwahrung_gegenstelle: None,
            verwahrung_grund: None,
            geloescht_at: None,
            einsatzleiter: Default::default(),
            fuehrung: Default::default(),
            spiegel: Default::default(),
            uebung: Default::default(),
            ios_push_hub_gesperrt: Default::default(),
        }
    }

    fn benutzer_mit(system_rolle: &str, org_rolle: &str) -> Benutzer {
        Benutzer {
            id: 1,
            org_id: 1,
            anzeigename: "Test".into(),
            benutzername: "test".into(),
            passwort_hash: "h".into(),
            system_rolle: SystemRolle::parse(system_rolle).unwrap(),
            org_rolle: OrgRolle::parse(org_rolle).unwrap(),
            aktiv: true,
            erstellt_at: "2026-05-23".into(),
            neue_oberflaeche: false,
            konto_kennung: None,
        }
    }

    /// Organisation der Einsätze in den Modul-Tests; `benutzer_mit` gehört zu ihr.
    const EINSATZ_ORG: i64 = 1;

    /// Derselbe Benutzer in einer anderen Organisation als der des Einsatzes (LLH-1157).
    fn aus_fremder_org(benutzer: Benutzer) -> Benutzer {
        Benutzer {
            org_id: EINSATZ_ORG + 1,
            ..benutzer
        }
    }

    /// Fester Referenzzeitpunkt für die Zeit-abhängigen Tests.
    fn jetzt() -> DateTime<Utc> {
        crate::zeit::parse_utc("2026-05-25 12:00:00").unwrap()
    }

    #[test]
    fn ist_in_nachlauffrist_innerhalb_ist_true() {
        // 1 Stunde vor jetzt abgeschlossen -> in der 24h-Frist.
        assert!(ist_in_nachlauffrist(Some("2026-05-25 11:00:00"), jetzt()));
    }

    #[test]
    fn ist_in_nachlauffrist_ausserhalb_ist_false() {
        // 25 Stunden vor jetzt abgeschlossen -> außerhalb der 24h-Frist.
        assert!(!ist_in_nachlauffrist(Some("2026-05-24 11:00:00"), jetzt()));
    }

    #[test]
    fn ist_in_nachlauffrist_ohne_zeitstempel_ist_false() {
        assert!(!ist_in_nachlauffrist(None, jetzt()));
    }

    #[test]
    fn ist_in_nachlauffrist_unparsebar_ist_false() {
        assert!(!ist_in_nachlauffrist(Some("kaputt"), jetzt()));
    }

    #[test]
    fn darf_lesen_aktiv_mitglied_ist_true() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(darf_lesen(
            &b,
            1,
            STATUS_AKTIV,
            None,
            None,
            None,
            Some(EinsatzRolle::Beobachter),
            &rechte_von(Some(EinsatzRolle::Beobachter)),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_aktiv_nicht_mitglied_normal_ist_false() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(!darf_lesen(
            &b,
            1,
            STATUS_AKTIV,
            None,
            None,
            None,
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_abgeschlossen_in_frist_beobachter_ist_true() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(darf_lesen(
            &b,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-25 11:00:00"),
            None,
            None,
            Some(EinsatzRolle::Beobachter),
            &rechte_von(Some(EinsatzRolle::Beobachter)),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_abgeschlossen_nach_frist_beobachter_ist_false() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(!darf_lesen(
            &b,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-24 11:00:00"),
            None,
            None,
            Some(EinsatzRolle::Beobachter),
            &rechte_von(Some(EinsatzRolle::Beobachter)),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_abgeschlossen_nach_frist_mit_der_einsatzleitung_ist_true() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(darf_lesen(
            &b,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-24 11:00:00"),
            None,
            None,
            Some(EinsatzRolle::Einsatzleitung),
            &rechte_von(Some(EinsatzRolle::Einsatzleitung)),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_abgeschlossen_nach_frist_nicht_mitglied_admin_ist_true() {
        let b = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(darf_lesen(
            &b,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-24 11:00:00"),
            None,
            None,
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_abgeschlossen_nach_frist_nicht_mitglied_fuehrungskraft_ist_true() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(darf_lesen(
            &b,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-24 11:00:00"),
            None,
            None,
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    // --- Org-Isolation beim Lesen (LFH-115) ---
    // benutzer_mit(...) hat org_id = 1; variiert wird der einsatz_org_id-Parameter (2. Argument).

    #[test]
    fn darf_lesen_fuehrungskraft_eigene_org_ist_true() {
        // Org-Führungskraft (org_id=1) darf einen Einsatz der eigenen Org auch ohne Mitgliedschaft lesen.
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(darf_lesen(
            &fk,
            1,
            STATUS_AKTIV,
            None,
            None,
            None,
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_fuehrungskraft_fremde_org_ohne_mitgliedschaft_ist_false() {
        // Die geschlossene Org-Isolations-Lücke: Führungskraft aus Org 1 darf einen
        // Einsatz aus Org 2 ohne Mitgliedschaft NICHT lesen.
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(!darf_lesen(
            &fk,
            2,
            STATUS_AKTIV,
            None,
            None,
            None,
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_admin_fremde_org_ist_false() {
        // LLH-2353 (ADR-0136): auch der System-Admin liest fremde Orgs nur als Mitglied.
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(!darf_lesen(
            &admin,
            2,
            STATUS_AKTIV,
            None,
            None,
            None,
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    // --- Aufbewahrungsfrist (retention_bis), LFH-130 ---

    #[test]
    fn retention_abgelaufen_ohne_frist_ist_false() {
        assert!(!retention_abgelaufen(None, jetzt()));
    }

    #[test]
    fn retention_abgelaufen_in_zukunft_ist_false() {
        assert!(!retention_abgelaufen(Some("2026-05-26 12:00:00"), jetzt()));
    }

    #[test]
    fn retention_abgelaufen_in_vergangenheit_ist_true() {
        assert!(retention_abgelaufen(Some("2026-05-24 12:00:00"), jetzt()));
    }

    #[test]
    fn retention_abgelaufen_unparsebar_ist_false() {
        assert!(!retention_abgelaufen(Some("kaputt"), jetzt()));
    }

    #[test]
    fn darf_lesen_abgelaufene_frist_sperrt_einsatzleitung() {
        // Innerhalb der Nachlauffrist, aber Aufbewahrungsfrist abgelaufen → gesperrt.
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(!darf_lesen(
            &b,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-25 11:00:00"),
            Some("2026-05-24 12:00:00"),
            None,
            Some(EinsatzRolle::Einsatzleitung),
            &rechte_von(Some(EinsatzRolle::Einsatzleitung)),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_abgelaufene_frist_sperrt_auch_admin() {
        // Höhere Berechtigung wird durch die abgelaufene Aufbewahrungsfrist überstimmt.
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(!darf_lesen(
            &admin,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-24 11:00:00"),
            Some("2026-05-24 12:00:00"),
            None,
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_abgelaufene_frist_greift_nicht_auf_aktive() {
        // Aktiver Einsatz: retention_bis wird ignoriert (Frist greift erst ab Abschluss).
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(darf_lesen(
            &b,
            1,
            STATUS_AKTIV,
            None,
            Some("2026-05-24 12:00:00"),
            None,
            Some(EinsatzRolle::Beobachter),
            &rechte_von(Some(EinsatzRolle::Beobachter)),
            jetzt()
        ));
    }

    #[test]
    fn ist_fristverkuerzung_aufheben_ist_keine() {
        assert!(!ist_fristverkuerzung(Some("2026-06-01 00:00:00"), None));
        assert!(!ist_fristverkuerzung(None, None));
    }

    #[test]
    fn ist_fristverkuerzung_setzen_auf_unbegrenzt_ist_verkuerzung() {
        assert!(ist_fristverkuerzung(None, Some("2026-06-01 00:00:00")));
    }

    #[test]
    fn ist_fristverkuerzung_frueher_ist_verkuerzung_spaeter_nicht() {
        assert!(ist_fristverkuerzung(
            Some("2026-06-01 00:00:00"),
            Some("2026-05-01 00:00:00")
        ));
        assert!(!ist_fristverkuerzung(
            Some("2026-06-01 00:00:00"),
            Some("2026-07-01 00:00:00")
        ));
        assert!(!ist_fristverkuerzung(
            Some("2026-06-01 00:00:00"),
            Some("2026-06-01 00:00:00")
        ));
    }

    #[test]
    fn darf_lesen_gueltige_frist_erlaubt_lesen() {
        // Aufbewahrungsfrist in der Zukunft → normaler Zugriff (Einsatzleitung nach Schonfrist).
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(darf_lesen(
            &b,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-24 11:00:00"),
            Some("2026-06-24 12:00:00"),
            None,
            Some(EinsatzRolle::Einsatzleitung),
            &rechte_von(Some(EinsatzRolle::Einsatzleitung)),
            jetzt()
        ));
    }

    // --- Soft-Delete-Tombstone (geloescht_at), LFH-135 ---

    #[test]
    fn darf_lesen_tombstone_sperrt_mitglied() {
        // Gesetzter geloescht_at-Tombstone sperrt selbst die Einsatzleitung eines
        // ansonsten frisch abgeschlossenen Einsatzes (gültige Frist, in Schonfrist).
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(!darf_lesen(
            &b,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-25 11:00:00"),
            Some("2026-06-24 12:00:00"),
            Some("2026-05-24 12:00:00"),
            Some(EinsatzRolle::Einsatzleitung),
            &rechte_von(Some(EinsatzRolle::Einsatzleitung)),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_tombstone_sperrt_auch_admin() {
        // Höhere Berechtigung wird durch den Tombstone überstimmt (vor allen Checks).
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(!darf_lesen(
            &admin,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-25 11:00:00"),
            None,
            Some("2026-05-24 12:00:00"),
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_tombstone_sperrt_auch_fuehrungskraft() {
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(!darf_lesen(
            &fk,
            1,
            STATUS_ABGESCHLOSSEN,
            Some("2026-05-25 11:00:00"),
            None,
            Some("2026-05-24 12:00:00"),
            None,
            &rechte_von(None),
            jetzt()
        ));
    }

    #[test]
    fn darf_lesen_ohne_tombstone_unveraendert() {
        // Ungesetzter Tombstone (None) → Verhalten wie bisher (Mitglied liest aktiven Einsatz).
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(darf_lesen(
            &b,
            1,
            STATUS_AKTIV,
            None,
            None,
            None,
            Some(EinsatzRolle::Beobachter),
            &rechte_von(Some(EinsatzRolle::Beobachter)),
            jetzt()
        ));
    }

    // --- Grund der Lesesperre (LLH-1819) ---

    /// Kurzform für `lese_sperre` mit fester Org und festem Zeitpunkt.
    fn sperre(
        b: &Benutzer,
        status: &str,
        abgeschlossen_at: Option<&str>,
        retention_bis: Option<&str>,
        geloescht_at: Option<&str>,
        rolle: Option<EinsatzRolle>,
    ) -> Option<LeseSperre> {
        lese_sperre(
            b,
            1,
            status,
            abgeschlossen_at,
            retention_bis,
            geloescht_at,
            rolle,
            &rechte_von(rolle),
            jetzt(),
        )
    }

    #[test]
    fn lese_sperre_nicht_mitglied_ist_kein_mitglied() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert_eq!(
            sperre(&b, STATUS_AKTIV, None, None, None, None),
            Some(LeseSperre::KeinMitglied)
        );
    }

    #[test]
    fn lese_sperre_fremder_mit_tombstone_ist_kein_mitglied() {
        // Ein Fremder erfährt nicht, dass der Einsatz gelöscht ist.
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert_eq!(
            sperre(
                &b,
                STATUS_ABGESCHLOSSEN,
                Some("2026-05-25 11:00:00"),
                None,
                Some("2026-05-24 12:00:00"),
                None
            ),
            Some(LeseSperre::KeinMitglied)
        );
    }

    #[test]
    fn lese_sperre_fremder_mit_abgelaufener_aufbewahrung_ist_kein_mitglied() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert_eq!(
            sperre(
                &b,
                STATUS_ABGESCHLOSSEN,
                Some("2026-04-01 12:00:00"),
                Some("2026-05-01 12:00:00"),
                None,
                None
            ),
            Some(LeseSperre::KeinMitglied)
        );
    }

    #[test]
    fn lese_sperre_mitglied_mit_tombstone_ist_nicht_mehr_lesbar() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert_eq!(
            sperre(
                &b,
                STATUS_ABGESCHLOSSEN,
                Some("2026-05-25 11:00:00"),
                None,
                Some("2026-05-24 12:00:00"),
                Some(EinsatzRolle::Einsatzleitung)
            ),
            Some(LeseSperre::NichtMehrLesbar)
        );
    }

    #[test]
    fn lese_sperre_fremdleser_mit_abgelaufener_aufbewahrung_ist_nicht_mehr_lesbar() {
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert_eq!(
            sperre(
                &admin,
                STATUS_ABGESCHLOSSEN,
                Some("2026-04-01 12:00:00"),
                Some("2026-05-01 12:00:00"),
                None,
                None
            ),
            Some(LeseSperre::NichtMehrLesbar)
        );
    }

    #[test]
    fn lese_sperre_mitglied_nach_nachlauf_ist_nachlauf_abgelaufen() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert_eq!(
            sperre(
                &b,
                STATUS_ABGESCHLOSSEN,
                Some("2026-05-24 11:00:00"),
                None,
                None,
                Some(EinsatzRolle::Fuehrungspersonal)
            ),
            Some(LeseSperre::NachlaufAbgelaufen)
        );
    }

    #[test]
    fn lese_sperre_einsatzleitung_nach_nachlauf_ist_none() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert_eq!(
            sperre(
                &b,
                STATUS_ABGESCHLOSSEN,
                Some("2026-05-24 11:00:00"),
                None,
                None,
                Some(EinsatzRolle::Einsatzleitung)
            ),
            None
        );
    }

    /// Nach der Nachlauffrist liest, wer `incident:archive_read` trägt, nicht wer die Grundstufe
    /// Einsatzleitung hat (LLH-2282).
    #[test]
    fn lese_sperre_nach_nachlauf_fragt_archive_read() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let nach = |rolle, rechte: &Rechte| {
            lese_sperre(
                &b,
                1,
                STATUS_ABGESCHLOSSEN,
                Some("2026-05-24 11:00:00"),
                None,
                None,
                rolle,
                rechte,
                jetzt(),
            )
        };
        assert_eq!(
            nach(
                Some(EinsatzRolle::Beobachter),
                &rechte(&["incident:archive_read"])
            ),
            None
        );
        let mut el_ohne = mitgeliefert(EinsatzRolle::Einsatzleitung).keys();
        el_ohne.retain(|k| k != "incident:archive_read");
        assert_eq!(
            nach(
                Some(EinsatzRolle::Einsatzleitung),
                &Rechte::aus_keys(&el_ohne).unwrap()
            ),
            Some(LeseSperre::NachlaufAbgelaufen)
        );
        // Ohne Mitgliedschaft trägt auch eine Rechtemenge nichts.
        assert_eq!(
            nach(None, &rechte(&["incident:archive_read"])),
            Some(LeseSperre::KeinMitglied)
        );
    }

    #[test]
    fn modul_erfassen_laesst_mitarbeit_durch_und_sperrt_beobachter() {
        for (rolle, darf) in [
            (Some(EinsatzRolle::Mitarbeit), true),
            (Some(EinsatzRolle::Fuehrungspersonal), true),
            (Some(EinsatzRolle::Einsatzleitung), true),
            (Some(EinsatzRolle::Beobachter), false),
            (None, false),
        ] {
            for modul in [Some("etb"), None] {
                let r = fordere_erfassungsrecht(&rechte_von(rolle), modul);
                assert_eq!(r.is_ok(), darf, "{rolle:?} {modul:?}");
                if !darf {
                    assert!(matches!(r.unwrap_err(), AppError::Forbidden));
                }
            }
        }
        // Erfassen gibt es nur bei Meldungen, Chat, ETB und Dokumente; die Mitarbeit schreibt nirgends.
        assert!(fordere_erfassungsrecht(
            &rechte_von(Some(EinsatzRolle::Mitarbeit)),
            Some("lagekarte")
        )
        .is_err());
    }

    #[test]
    fn modul_schreiben_blockt_beobachter_mitarbeit_und_fremde() {
        for (rolle, darf) in [
            (Some(EinsatzRolle::Einsatzleitung), true),
            (Some(EinsatzRolle::Fuehrungspersonal), true),
            (Some(EinsatzRolle::Mitarbeit), false),
            (Some(EinsatzRolle::Beobachter), false),
            (None, false),
        ] {
            for modul in [Some("lagekarte"), Some("etb"), None] {
                let r = fordere_schreibrecht(&rechte_von(rolle), modul);
                assert_eq!(r.is_ok(), darf, "{rolle:?} {modul:?}");
                if !darf {
                    assert!(matches!(r.unwrap_err(), AppError::Forbidden));
                }
            }
        }
    }

    #[test]
    fn modul_rechte_gelten_je_modul() {
        let karte = rechte(&["module:lagekarte:write", "module:etb:record"]);
        assert!(fordere_schreibrecht(&karte, Some("lagekarte")).is_ok());
        assert!(fordere_schreibrecht(&karte, Some("einheiten")).is_err());
        assert!(fordere_schreibrecht(&karte, Some("etb")).is_err());
        assert!(fordere_erfassungsrecht(&karte, Some("etb")).is_ok());
        assert!(fordere_erfassungsrecht(&karte, Some("chat")).is_err());
        // Ohne Modul: in irgendeinem.
        assert!(fordere_schreibrecht(&karte, None).is_ok());
        assert!(fordere_schreibrecht(&rechte(&["module:etb:record"]), None).is_err());
        assert!(fordere_erfassungsrecht(&rechte(&["module:etb:record"]), None).is_ok());
        // Nicht ausblendbare Module tragen keine Modulrechte: dort zählt `incident:edit`.
        assert!(fordere_schreibrecht(&karte, Some("einsatzdaten")).is_err());
        assert!(fordere_schreibrecht(&rechte(&["incident:edit"]), Some("einsatzdaten")).is_ok());
    }

    #[test]
    fn einsatzrecht_fragt_nur_das_eine_recht() {
        let geraete = rechte(&["incident:devices"]);
        assert!(fordere_recht(&geraete, EinsatzRecht::Devices).is_ok());
        assert!(matches!(
            fordere_recht(&geraete, EinsatzRecht::Members).unwrap_err(),
            AppError::Forbidden
        ));
        assert!(fordere_recht(&Rechte::default(), EinsatzRecht::Devices).is_err());
    }

    #[test]
    fn fordere_aktiv_blockt_abgeschlossene() {
        assert!(fordere_aktiv(&einsatz_mit_status(EinsatzStatus::Aktiv)).is_ok());
        assert!(matches!(
            fordere_aktiv(&einsatz_mit_status(EinsatzStatus::Abgeschlossen)).unwrap_err(),
            AppError::Conflict(_)
        ));
    }

    /// LLH-1641: die Akte allein sperrt nicht; führt eine andere Instanz, schützt der Spiegel
    /// (Trigger). Ein abgeschlossener Einsatz nennt weiter den Abschluss.
    #[test]
    fn fordere_aktiv_prueft_nur_den_abschluss() {
        let mut e = einsatz_mit_status(EinsatzStatus::Aktiv);
        e.fuehrung.fuehrung_fremd = true;
        assert!(fordere_aktiv(&e).is_ok());
        e.status = EinsatzStatus::Abgeschlossen;
        match fordere_aktiv(&e).unwrap_err() {
            AppError::Conflict(t) => assert!(t.contains("abgeschlossen"), "{t}"),
            f => panic!("{f:?}"),
        }
    }

    #[test]
    fn recht_oder_admin_erlaubt_admin_der_einsatz_org_ohne_rolle() {
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(fordere_recht_oder_admin(&admin, 1, &rechte_von(None), EinsatzRecht::Edit).is_ok());
    }

    #[test]
    fn recht_oder_admin_blockt_admin_einer_fremden_org_ohne_schreibrolle() {
        // LFH-1066: schreiben nur in der eigenen Org (lesen seit LLH-2353 ebenso).
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(matches!(
            fordere_recht_oder_admin(&admin, 2, &rechte_von(None), EinsatzRecht::Edit).unwrap_err(),
            AppError::Forbidden
        ));
        assert!(matches!(
            fordere_recht_oder_admin(
                &admin,
                2,
                &rechte_von(Some(EinsatzRolle::Beobachter)),
                EinsatzRecht::Edit
            )
            .unwrap_err(),
            AppError::Forbidden
        ));
        // Die Mitgliedschaft trägt über die Org-Grenze.
        assert!(fordere_recht_oder_admin(
            &admin,
            2,
            &rechte_von(Some(EinsatzRolle::Einsatzleitung)),
            EinsatzRecht::Edit
        )
        .is_ok());
        assert!(fordere_recht_oder_admin(
            &admin,
            2,
            &rechte_von(Some(EinsatzRolle::Fuehrungspersonal)),
            EinsatzRecht::Edit
        )
        .is_ok());
    }

    #[test]
    fn recht_oder_admin_erlaubt_schreibberechtigte_rollen() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(fordere_recht_oder_admin(
            &normal,
            1,
            &rechte_von(Some(EinsatzRolle::Einsatzleitung)),
            EinsatzRecht::Edit
        )
        .is_ok());
        assert!(fordere_recht_oder_admin(
            &normal,
            1,
            &rechte_von(Some(EinsatzRolle::Fuehrungspersonal)),
            EinsatzRecht::Edit
        )
        .is_ok());
    }

    #[test]
    fn recht_oder_admin_blockt_beobachter_und_fremde_ohne_admin() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(matches!(
            fordere_recht_oder_admin(
                &normal,
                1,
                &rechte_von(Some(EinsatzRolle::Beobachter)),
                EinsatzRecht::Edit
            )
            .unwrap_err(),
            AppError::Forbidden
        ));
        assert!(matches!(
            fordere_recht_oder_admin(&normal, 1, &rechte_von(None), EinsatzRecht::Edit)
                .unwrap_err(),
            AppError::Forbidden
        ));
        // Org-Führungskraft ohne Mitgliedschaft ist KEIN System-Admin → blockiert.
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(matches!(
            fordere_recht_oder_admin(&fk, 1, &rechte_von(None), EinsatzRecht::Edit).unwrap_err(),
            AppError::Forbidden
        ));
    }

    // --- Org-Isolations-Floor (LFH-121) ---

    #[test]
    fn org_zugehoerigkeit_mitglied_ok() {
        // Mitgliedschaft (rolle Some) genügt — auch für einen Einsatz einer fremden Org.
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE); // org_id = 1
        assert!(fordere_org_zugehoerigkeit(&b, 1, Some(EinsatzRolle::Beobachter)).is_ok());
        assert!(fordere_org_zugehoerigkeit(&b, 2, Some(EinsatzRolle::Beobachter)).is_ok());
    }

    #[test]
    fn org_zugehoerigkeit_admin_fremde_org_forbidden() {
        // LLH-2353 (ADR-0136): der System-Admin trifft am Org-Floor dieselbe Grenze wie die
        // Führungskraft; in der eigenen Org bleibt er ohne Mitgliedschaft durch.
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(fordere_org_zugehoerigkeit(&admin, 1, None).is_ok());
        assert!(matches!(
            fordere_org_zugehoerigkeit(&admin, 2, None).unwrap_err(),
            AppError::KeinLesezugriff(LeseSperre::KeinMitglied)
        ));
    }

    #[test]
    fn org_zugehoerigkeit_fuehrungskraft_eigene_org_ok() {
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT); // org_id = 1
        assert!(fordere_org_zugehoerigkeit(&fk, 1, None).is_ok());
    }

    #[test]
    fn org_zugehoerigkeit_fuehrungskraft_fremde_org_forbidden() {
        // Die Kern-Invariante gegen die Cross-Org-Lücke (LFH-115): org-weite
        // Führungskraft aus Org 1 hat an einem Einsatz aus Org 2 ohne Mitgliedschaft
        // nichts verloren.
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(matches!(
            fordere_org_zugehoerigkeit(&fk, 2, None).unwrap_err(),
            AppError::KeinLesezugriff(LeseSperre::KeinMitglied)
        ));
    }

    #[test]
    fn org_zugehoerigkeit_nicht_mitglied_normal_forbidden() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(matches!(
            fordere_org_zugehoerigkeit(&b, 1, None).unwrap_err(),
            AppError::KeinLesezugriff(LeseSperre::KeinMitglied)
        ));
    }

    // --- Modul-Zugriff-Guard (LFH-132) ---

    /// Override-Zeile mit eigenem Sichtbarkeitswert; ohne eigenen Wert: [`override_nur_rolle`].
    fn override_zeile(
        modul_key: &str,
        sichtbar: bool,
        benoetigte_rolle: Option<&str>,
    ) -> EinsatzModulOverride {
        EinsatzModulOverride {
            sichtbar: Some(sichtbar),
            ..override_nur_rolle(modul_key, benoetigte_rolle)
        }
    }

    /// Override-Zeile, die nur eine Rolle trägt: die Sichtbarkeit erbt (LLH-1179).
    fn override_nur_rolle(modul_key: &str, benoetigte_rolle: Option<&str>) -> EinsatzModulOverride {
        EinsatzModulOverride {
            einsatz_id: 1,
            modul_key: modul_key.into(),
            sichtbar: None,
            benoetigte_rolle: benoetigte_rolle.map(str::to_string),
            geaendert_at: None,
            geaendert_von: None,
        }
    }

    fn overrides_mit(zeilen: Vec<EinsatzModulOverride>) -> HashMap<String, EinsatzModulOverride> {
        zeilen
            .into_iter()
            .map(|o| (o.modul_key.clone(), o))
            .collect()
    }

    fn leere_org_defaults() -> HashMap<String, OrgModulVorgabe> {
        HashMap::new()
    }

    fn org_defaults_mit(modul_key: &str, rolle: Option<&str>) -> HashMap<String, OrgModulVorgabe> {
        let mut m = HashMap::new();
        m.insert(
            modul_key.to_string(),
            OrgModulVorgabe {
                benoetigte_rolle: rolle.map(str::to_string),
                sichtbar: None,
            },
        );
        m
    }

    /// Org-Vorgabe, die `modul_key` für alle Einsätze ausblendet (LLH-1179).
    fn org_blendet_aus(modul_key: &str) -> HashMap<String, OrgModulVorgabe> {
        let mut m = HashMap::new();
        m.insert(
            modul_key.to_string(),
            OrgModulVorgabe {
                benoetigte_rolle: None,
                sichtbar: Some(false),
            },
        );
        m
    }

    #[test]
    fn modul_zugriff_ohne_override_ist_frei() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let leer = HashMap::new();
        assert!(fordere_modul_zugriff(
            &leer,
            &leere_org_defaults(),
            "etb",
            &normal,
            EINSATZ_ORG,
            fuehrung(None)
        )
        .is_ok());
    }

    #[test]
    fn modul_zugriff_versteckt_blockt_normalen_benutzer() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_zeile("etb", false, None)]);
        assert!(matches!(
            fordere_modul_zugriff(
                &ov,
                &leere_org_defaults(),
                "etb",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            )
            .unwrap_err(),
            AppError::Forbidden
        ));
    }

    #[test]
    fn modul_zugriff_admin_kommt_immer_durch() {
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        // Selbst bei versteckt + admin-Rolle erforderlich: Admin-Mindest-Guard.
        let ov = overrides_mit(vec![override_zeile("etb", false, Some("admin"))]);
        assert!(fordere_modul_zugriff(
            &ov,
            &leere_org_defaults(),
            "etb",
            &admin,
            EINSATZ_ORG,
            fuehrung(None)
        )
        .is_ok());
    }

    #[test]
    fn modul_zugriff_rolle_fuehrungskraft_blockt_normalen_erlaubt_fuehrungskraft() {
        let ov = overrides_mit(vec![override_zeile("etb", true, Some("fuehrungskraft"))]);
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(matches!(
            fordere_modul_zugriff(
                &ov,
                &leere_org_defaults(),
                "etb",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            )
            .unwrap_err(),
            AppError::Forbidden
        ));
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(fordere_modul_zugriff(
            &ov,
            &leere_org_defaults(),
            "etb",
            &fk,
            EINSATZ_ORG,
            fuehrung(None)
        )
        .is_ok());
    }

    #[test]
    fn modul_zugriff_rolle_admin_blockt_auch_fuehrungskraft() {
        let ov = overrides_mit(vec![override_zeile("etb", true, Some("admin"))]);
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(matches!(
            fordere_modul_zugriff(
                &ov,
                &leere_org_defaults(),
                "etb",
                &fk,
                EINSATZ_ORG,
                fuehrung(None)
            )
            .unwrap_err(),
            AppError::Forbidden
        ));
    }

    #[test]
    fn modul_zugriff_nicht_ausblendbar_ignoriert_versteckt() {
        // einsatzdaten/einsatz-einstellungen dürfen nie versteckt werden — ein
        // sichtbar=false darauf wird defensiv ignoriert (Selbst-Aussperr-Schutz).
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        for key in ["einsatzdaten", "einsatz-einstellungen"] {
            let ov = overrides_mit(vec![override_zeile(key, false, None)]);
            assert!(
                fordere_modul_zugriff(
                    &ov,
                    &leere_org_defaults(),
                    key,
                    &normal,
                    EINSATZ_ORG,
                    fuehrung(None)
                )
                .is_ok(),
                "{key} darf nicht versteckt werden"
            );
        }
    }

    #[test]
    fn modul_zugriff_nicht_ausblendbar_nie_rollen_gesperrt() {
        // Nicht-ausblendbare Module sind in BEIDEN Dimensionen exempt: ein (defensiv
        // ohnehin abgelehnter) Rollen-Override darf niemanden aussperren — sonst
        // könnte sich eine Einsatzleitung aus den Einstellungen selbst aussperren.
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_zeile(
            "einsatz-einstellungen",
            false,
            Some("fuehrungskraft"),
        )]);
        assert!(fordere_modul_zugriff(
            &ov,
            &leere_org_defaults(),
            "einsatz-einstellungen",
            &normal,
            EINSATZ_ORG,
            fuehrung(None)
        )
        .is_ok());
    }

    // --- Org-Default-Tests (Task 11) ---

    #[test]
    fn modul_zugriff_org_default_fuehrungskraft_blockt_normal() {
        // Kein Einsatz-Override, aber Org-Default „etb → fuehrungskraft":
        // normaler Benutzer ohne Führungskraft-Rolle bekommt 403.
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let leer = HashMap::new();
        let org = org_defaults_mit("etb", Some("fuehrungskraft"));
        assert!(matches!(
            fordere_modul_zugriff(&leer, &org, "etb", &normal, EINSATZ_ORG, fuehrung(None))
                .unwrap_err(),
            AppError::Forbidden
        ));
        // Führungskraft kommt durch.
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(
            fordere_modul_zugriff(&leer, &org, "etb", &fk, EINSATZ_ORG, fuehrung(None)).is_ok()
        );
    }

    #[test]
    fn modul_zugriff_einsatz_override_schlaegt_org_default() {
        // Einsatz-Override „etb → admin" schlägt Org-Default „etb → fuehrungskraft":
        // Führungskraft ist NICHT Admin → 403.
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        let ov = overrides_mit(vec![override_zeile("etb", true, Some("admin"))]);
        let org = org_defaults_mit("etb", Some("fuehrungskraft"));
        assert!(matches!(
            fordere_modul_zugriff(&ov, &org, "etb", &fk, EINSATZ_ORG, fuehrung(None)).unwrap_err(),
            AppError::Forbidden
        ));
    }

    #[test]
    fn modul_zugriff_kein_override_kein_org_default_frei() {
        // Weder Einsatz-Override noch Org-Default → frei.
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let leer: HashMap<String, EinsatzModulOverride> = HashMap::new();
        assert!(fordere_modul_zugriff(
            &leer,
            &leere_org_defaults(),
            "etb",
            &normal,
            EINSATZ_ORG,
            fuehrung(None)
        )
        .is_ok());
    }

    #[test]
    fn modul_zugriff_org_default_null_rolle_ist_frei() {
        // Org-Default mit explizit NULL-Rolle (Some(None) im HashMap) → kein Rollenzwang.
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let leer: HashMap<String, EinsatzModulOverride> = HashMap::new();
        let org = org_defaults_mit("etb", None); // NULL in DB: Some(None) in Map
        assert!(
            fordere_modul_zugriff(&leer, &org, "etb", &normal, EINSATZ_ORG, fuehrung(None)).is_ok()
        );
    }

    #[test]
    fn modul_zugriff_nicht_ausblendbar_ignoriert_org_default() {
        // Org-Default auf nicht-ausblendbarem Modul darf nicht aussperren
        // (gleicher Selbst-Aussperr-Schutz wie bei Einsatz-Override).
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let leer: HashMap<String, EinsatzModulOverride> = HashMap::new();
        let org = org_defaults_mit("einsatz-einstellungen", Some("fuehrungskraft"));
        assert!(
            fordere_modul_zugriff(
                &leer,
                &org,
                "einsatz-einstellungen",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            )
            .is_ok(),
            "Org-Default darf nicht-ausblendbares Modul nicht sperren"
        );
    }

    // --- Modulfreigabe je Benutzer (LFH-669) ---

    fn freigabe(sichtbar: bool, zugriff: bool) -> ModulFreigabe {
        ModulFreigabe { sichtbar, zugriff }
    }

    #[test]
    fn freigabe_ohne_override_und_org_default_ist_frei() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let leer = overrides_mit(vec![]);
        assert_eq!(
            modul_freigabe(
                &leer,
                &leere_org_defaults(),
                "schaeden",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(true, true)
        );
    }

    #[test]
    fn freigabe_org_default_fuehrungskraft_sperrt_mitglied() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let leer = overrides_mit(vec![]);
        let org = org_defaults_mit("schaeden", Some("fuehrungskraft"));
        assert_eq!(
            modul_freigabe(
                &leer,
                &org,
                "schaeden",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(true, false)
        );
    }

    #[test]
    fn freigabe_org_default_fuehrungskraft_laesst_fuehrungskraft_durch() {
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        let leer = overrides_mit(vec![]);
        let org = org_defaults_mit("schaeden", Some("fuehrungskraft"));
        assert_eq!(
            modul_freigabe(&leer, &org, "schaeden", &fk, EINSATZ_ORG, fuehrung(None)),
            freigabe(true, true)
        );
    }

    #[test]
    fn freigabe_einsatz_override_geht_org_default_vor() {
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        let ov = overrides_mit(vec![override_zeile("schaeden", true, Some("admin"))]);
        let org = org_defaults_mit("schaeden", Some("fuehrungskraft"));
        assert_eq!(
            modul_freigabe(&ov, &org, "schaeden", &fk, EINSATZ_ORG, fuehrung(None)),
            freigabe(true, false)
        );
    }

    #[test]
    fn freigabe_nicht_ausblendbar_ist_immer_frei() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        for key in crate::einsatz::modul::NICHT_AUSBLENDBAR {
            let ov = overrides_mit(vec![override_zeile(key, false, Some("admin"))]);
            let org = org_defaults_mit(key, Some("admin"));
            assert_eq!(
                modul_freigabe(&ov, &org, key, &normal, EINSATZ_ORG, fuehrung(None)),
                freigabe(true, true),
                "{key} ist nie sperrbar"
            );
        }
    }

    #[test]
    fn freigabe_ausgeblendet_fuer_mitglied() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_zeile("meldungen", false, None)]);
        assert_eq!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "meldungen",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(false, false)
        );
    }

    #[test]
    fn freigabe_ausgeblendet_bleibt_fuer_admin_unsichtbar_aber_erreichbar() {
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_zeile("meldungen", false, None)]);
        assert_eq!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "meldungen",
                &admin,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(false, true)
        );
    }

    // --- Stufe „Führung im Einsatz“ (LFH-1150) ---

    fn einsatzfuehrung_auf(modul_key: &str) -> HashMap<String, EinsatzModulOverride> {
        overrides_mit(vec![override_zeile(
            modul_key,
            true,
            Some("einsatzfuehrung"),
        )])
    }

    #[test]
    fn einsatzfuehrung_laesst_einsatzleitung_ohne_org_rolle_durch() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = einsatzfuehrung_auf("schaeden");
        assert_eq!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "schaeden",
                &normal,
                EINSATZ_ORG,
                fuehrung(Some(EinsatzRolle::Einsatzleitung))
            ),
            freigabe(true, true)
        );
    }

    #[test]
    fn einsatzfuehrung_laesst_fuehrungspersonal_durch() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = einsatzfuehrung_auf("schaeden");
        assert!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "schaeden",
                &normal,
                EINSATZ_ORG,
                fuehrung(Some(EinsatzRolle::Fuehrungspersonal))
            )
            .zugriff
        );
    }

    #[test]
    fn einsatzfuehrung_sperrt_beobachter_und_nicht_mitglied() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = einsatzfuehrung_auf("schaeden");
        for einsatz_rolle in [Some(EinsatzRolle::Beobachter), None] {
            assert_eq!(
                modul_freigabe(
                    &ov,
                    &leere_org_defaults(),
                    "schaeden",
                    &normal,
                    EINSATZ_ORG,
                    fuehrung(einsatz_rolle)
                ),
                freigabe(true, false),
                "{einsatz_rolle:?}"
            );
        }
    }

    #[test]
    fn einsatzfuehrung_laesst_org_fuehrungskraft_ohne_mitgliedschaft_durch() {
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        let ov = einsatzfuehrung_auf("schaeden");
        assert!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "schaeden",
                &fk,
                EINSATZ_ORG,
                fuehrung(None)
            )
            .zugriff
        );
    }

    #[test]
    fn einsatzfuehrung_als_org_vorgabe_wirkt_ohne_override() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let org = org_defaults_mit("schaeden", Some("einsatzfuehrung"));
        let leer = overrides_mit(vec![]);
        let mit =
            |r| modul_freigabe(&leer, &org, "schaeden", &normal, EINSATZ_ORG, fuehrung(r)).zugriff;
        assert!(mit(Some(EinsatzRolle::Einsatzleitung)));
        assert!(!mit(Some(EinsatzRolle::Beobachter)));
    }

    #[test]
    fn fuehrungskraft_sperrt_einsatzleitung_ohne_org_rolle_weiter() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_zeile(
            "schaeden",
            true,
            Some("fuehrungskraft"),
        )]);
        assert!(
            !modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "schaeden",
                &normal,
                EINSATZ_ORG,
                fuehrung(Some(EinsatzRolle::Einsatzleitung))
            )
            .zugriff
        );
    }

    // --- Führungskraft einer fremden Organisation (LLH-1157) ---

    #[test]
    fn fuehrungskraft_fremder_org_passiert_die_stufe_fuehrungskraft_nicht() {
        let fk = aus_fremder_org(benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT));
        let ov = overrides_mit(vec![override_zeile(
            "schaeden",
            true,
            Some("fuehrungskraft"),
        )]);
        for einsatz_rolle in [Some(EinsatzRolle::Beobachter), None] {
            assert_eq!(
                modul_freigabe(
                    &ov,
                    &leere_org_defaults(),
                    "schaeden",
                    &fk,
                    EINSATZ_ORG,
                    fuehrung(einsatz_rolle)
                ),
                freigabe(true, false),
                "{einsatz_rolle:?}"
            );
        }
    }

    #[test]
    fn fuehrungskraft_fremder_org_als_beobachter_passiert_einsatzfuehrung_nicht() {
        let fk = aus_fremder_org(benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT));
        let org = org_defaults_mit("schaeden", Some("einsatzfuehrung"));
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &org,
                "schaeden",
                &fk,
                EINSATZ_ORG,
                fuehrung(Some(EinsatzRolle::Beobachter))
            ),
            freigabe(true, false)
        );
    }

    #[test]
    fn fremde_org_zaehlt_bei_einsatzfuehrung_ueber_die_einsatzrolle() {
        // Die Org-Rolle trägt nur in der eigenen Org; die Rolle im Einsatz trägt immer.
        let fk = aus_fremder_org(benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT));
        let ov = einsatzfuehrung_auf("schaeden");
        assert!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "schaeden",
                &fk,
                EINSATZ_ORG,
                fuehrung(Some(EinsatzRolle::Einsatzleitung))
            )
            .zugriff
        );
    }

    #[test]
    fn system_admin_fremder_org_kommt_nicht_durch() {
        // LLH-2353 (ADR-0136): die Freifahrt gilt nur in der Einsatz-Org.
        let admin = aus_fremder_org(benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE));
        for rolle in ["fuehrungskraft", "einsatzfuehrung", "admin"] {
            let ov = overrides_mit(vec![override_zeile("schaeden", true, Some(rolle))]);
            assert!(
                !modul_freigabe(
                    &ov,
                    &leere_org_defaults(),
                    "schaeden",
                    &admin,
                    EINSATZ_ORG,
                    fuehrung(None)
                )
                .zugriff,
                "{rolle}"
            );
        }
    }

    #[test]
    fn unbekannter_rollenwert_sperrt() {
        // D6: ein Wert, den kein Schreibweg kennt, ist keine Freigabe; nur System-Admins kommen durch.
        let ov = overrides_mit(vec![override_zeile("schaeden", true, Some("unbekannt"))]);
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        let el = Some(EinsatzRolle::Einsatzleitung);
        assert!(
            !modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "schaeden",
                &fk,
                EINSATZ_ORG,
                fuehrung(el)
            )
            .zugriff
        );
        assert!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "schaeden",
                &admin,
                EINSATZ_ORG,
                fuehrung(None)
            )
            .zugriff
        );
    }

    /// LLH-2353 (ADR-0136): Die Freifahrt des System-Admins gilt nur in der Org des Einsatzes.
    /// Ein Admin einer fremden Org, der etwa als Beobachter Mitglied ist, fällt in die normale
    /// Rollenprüfung und zählt dort nicht als Führungskraft (LLH-1157).
    #[test]
    fn admin_fremder_org_umgeht_keine_modulsperre() {
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        let fremd = aus_fremder_org(benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE));
        let beobachter = Some(EinsatzRolle::Beobachter);
        let ohne = HashMap::new();
        for rolle in ["fuehrungskraft", "einsatzfuehrung", "admin"] {
            let org = org_defaults_mit("etb", Some(rolle));
            assert!(
                modul_freigabe(&ohne, &org, "etb", &admin, EINSATZ_ORG, fuehrung(None)).zugriff,
                "Admin der Einsatz-Org, {rolle}"
            );
            assert!(
                !modul_freigabe(
                    &ohne,
                    &org,
                    "etb",
                    &fremd,
                    EINSATZ_ORG,
                    fuehrung(beobachter)
                )
                .zugriff,
                "Admin fremder Org, {rolle}"
            );
        }
        let versteckt = overrides_mit(vec![override_zeile("etb", false, None)]);
        assert!(
            !modul_freigabe(
                &versteckt,
                &leere_org_defaults(),
                "etb",
                &fremd,
                EINSATZ_ORG,
                fuehrung(beobachter)
            )
            .zugriff,
            "ausgeblendet"
        );
        assert!(
            modul_freigabe(
                &ohne,
                &leere_org_defaults(),
                "etb",
                &fremd,
                EINSATZ_ORG,
                fuehrung(beobachter)
            )
            .zugriff,
            "ohne Sperre frei"
        );
    }

    /// Unabhängige Referenz: die Entscheidung von `fordere_modul_zugriff` vor LFH-669, Wort für
    /// Wort aus dem alten Rumpf (Admin → nicht ausblendbar → versteckt → Rolle aus Einsatz-Override,
    /// sonst Org-Vorgabe), seit LLH-1157 mit der Org des Einsatzes für die Führungskraft.
    /// `fordere_modul_zugriff` delegiert heute an `modul_freigabe`; ein Vergleich damit wäre
    /// tautologisch.
    fn alte_entscheidung(
        overrides: &HashMap<String, EinsatzModulOverride>,
        org_defaults: &HashMap<String, OrgModulVorgabe>,
        key: &str,
        b: &Benutzer,
    ) -> bool {
        // LLH-2353: die Freifahrt des Admins nur in der Einsatz-Org.
        if b.ist_admin() && b.org_id == EINSATZ_ORG {
            return true;
        }
        if !ist_ausblendbar(key) {
            return true;
        }
        let ue = overrides.get(key);
        if ue.is_some_and(|o| o.sichtbar == Some(false)) {
            return false;
        }
        let ov = ue.and_then(|o| o.benoetigte_rolle.as_deref());
        let org = org_defaults
            .get(key)
            .and_then(|v| v.benoetigte_rolle.as_deref());
        match ov.or(org) {
            Some("admin") => false,
            Some("fuehrungskraft") => b.ist_hoehere_berechtigung() && b.org_id == EINSATZ_ORG,
            _ => true,
        }
    }

    /// Gleichlauf: `zugriff` ist für jede Kombination die alte Entscheidung des Gates, und das
    /// Gate folgt `zugriff`.
    #[test]
    fn freigabe_zugriff_ist_die_alte_entscheidung_des_gates() {
        let benutzer = [
            benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE),
            benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT),
            benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE),
            aus_fremder_org(benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT)),
            aus_fremder_org(benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE)),
        ];
        let rollen = [None, Some("fuehrungskraft"), Some("admin")];
        let einsatz_rollen = [
            None,
            Some(EinsatzRolle::Einsatzleitung),
            Some(EinsatzRolle::Fuehrungspersonal),
            Some(EinsatzRolle::Beobachter),
        ];
        for b in &benutzer {
            for ov in [None, Some(true), Some(false)] {
                for ov_rolle in rollen {
                    for org_rolle in rollen {
                        for key in ["etb", "einsatzdaten"] {
                            let ovs = match ov {
                                None => overrides_mit(vec![]),
                                Some(sichtbar) => {
                                    overrides_mit(vec![override_zeile(key, sichtbar, ov_rolle)])
                                }
                            };
                            let org = org_defaults_mit(key, org_rolle);
                            let fall = format!("{key} ov={ov:?}/{ov_rolle:?} org={org_rolle:?}");
                            // Die bisherigen Stufen hängen nicht an der Einsatzrolle (LFH-1150).
                            for einsatz_rolle in einsatz_rollen {
                                let fall = format!("{fall} einsatz={einsatz_rolle:?}");
                                let zugriff = modul_freigabe(
                                    &ovs,
                                    &org,
                                    key,
                                    b,
                                    EINSATZ_ORG,
                                    fuehrung(einsatz_rolle),
                                )
                                .zugriff;
                                assert_eq!(
                                    zugriff,
                                    alte_entscheidung(&ovs, &org, key, b),
                                    "{fall}"
                                );
                                assert_eq!(
                                    fordere_modul_zugriff(
                                        &ovs,
                                        &org,
                                        key,
                                        b,
                                        EINSATZ_ORG,
                                        fuehrung(einsatz_rolle)
                                    )
                                    .is_ok(),
                                    zugriff,
                                    "{fall}"
                                );
                            }
                        }
                    }
                }
            }
        }
    }

    // --- Sichtbarkeits-Vorgabe der Organisation (LLH-1179) ---

    #[test]
    fn org_blendet_aus_einsatz_ohne_wert_ist_ausgeblendet() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &org_blendet_aus("lagebesprechung"),
                "lagebesprechung",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(false, false)
        );
    }

    #[test]
    fn org_blendet_aus_einsatz_zeigt_ist_sichtbar() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_zeile("lagebesprechung", true, None)]);
        assert_eq!(
            modul_freigabe(
                &ov,
                &org_blendet_aus("lagebesprechung"),
                "lagebesprechung",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(true, true)
        );
    }

    #[test]
    fn org_ohne_vorgabe_einsatz_blendet_aus_ist_ausgeblendet() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_zeile("lagebesprechung", false, None)]);
        assert_eq!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "lagebesprechung",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(false, false)
        );
    }

    #[test]
    fn override_nur_mit_rolle_uebergeht_die_org_ausblendung_nicht() {
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        let ov = overrides_mit(vec![override_nur_rolle(
            "lagebesprechung",
            Some("fuehrungskraft"),
        )]);
        assert_eq!(
            modul_freigabe(
                &ov,
                &org_blendet_aus("lagebesprechung"),
                "lagebesprechung",
                &fk,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(false, false)
        );
    }

    #[test]
    fn org_ausblendung_admin_unsichtbar_aber_erreichbar() {
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &org_blendet_aus("lagebesprechung"),
                "lagebesprechung",
                &admin,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(false, true)
        );
    }

    #[test]
    fn org_ausblendung_trifft_kein_nicht_ausblendbares_modul() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        for key in ["einsatzdaten", "einsatz-einstellungen"] {
            assert_eq!(
                modul_freigabe(
                    &HashMap::new(),
                    &org_blendet_aus(key),
                    key,
                    &normal,
                    EINSATZ_ORG,
                    fuehrung(None)
                ),
                freigabe(true, true),
                "{key}"
            );
        }
    }

    // --- Integrationstest: DB + Guard-Kette (Task 11) ---

    #[tokio::test]
    async fn org_default_fuehrungskraft_blockt_normal_via_db() {
        let pool = crate::db::test_pool().await;

        // Org + Benutzer anlegen und Modul-Default setzen.
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'TestOrg')")
            .execute(&pool)
            .await
            .unwrap();
        let bid: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'a', 'a', 'h') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        crate::org::modul_einstellung::setzen(&pool, 1, "etb", Some("fuehrungskraft"), None, bid)
            .await
            .unwrap();

        // Org-Defaults laden (DB-Integration).
        let org_defaults = crate::org::modul_einstellung::laden_alle(&pool, 1)
            .await
            .unwrap();

        // Leere Einsatz-Override-Map.
        let leer: HashMap<String, EinsatzModulOverride> = HashMap::new();

        // Normaler Benutzer → 403.
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert!(matches!(
            fordere_modul_zugriff(
                &leer,
                &org_defaults,
                "etb",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            )
            .unwrap_err(),
            AppError::Forbidden
        ));

        // Führungskraft → OK.
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        assert!(fordere_modul_zugriff(
            &leer,
            &org_defaults,
            "etb",
            &fk,
            EINSATZ_ORG,
            fuehrung(None)
        )
        .is_ok());

        // Admin → OK (Mindest-Guard).
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(fordere_modul_zugriff(
            &leer,
            &org_defaults,
            "etb",
            &admin,
            EINSATZ_ORG,
            fuehrung(None)
        )
        .is_ok());
    }

    /// LLH-1964: ausgeblendet ist, was die wirksame Sichtbarkeit (Einsatz vor Organisation)
    /// verbirgt; eine Rollenschranke blendet nichts aus, nicht ausblendbare Module nie.
    #[test]
    fn ausgeblendet_folgt_der_wirksamen_sichtbarkeit() {
        let overrides = overrides_mit(vec![
            override_zeile("material", false, None),
            override_zeile("auftraege", true, None),
        ]);
        let mut org = org_blendet_aus("auftraege");
        org.extend(org_blendet_aus("erinnerungen"));
        org.extend(org_blendet_aus("einsatzdaten"));
        org.extend(org_defaults_mit("personen", Some("admin")));
        let aus = ausgeblendete_module_from(&overrides, &org);
        assert_eq!(aus, HashSet::from(["material", "erinnerungen"]));
    }

    // --- „Kräfte“ öffnet auch mit dem Zugriff auf „Einheiten“ (LLH-2689) ---

    #[test]
    fn kraefte_oeffnet_mit_einheiten_trotz_rollenschranke() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_nur_rolle("kraefteuebersicht", Some("admin"))]);
        let f = |m: &str| {
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                m,
                &normal,
                EINSATZ_ORG,
                fuehrung(None),
            )
        };
        assert_eq!(f("kraefteuebersicht"), freigabe(true, true));
        assert_eq!(f("einheiten"), freigabe(true, true));
    }

    #[test]
    fn ausgeblendete_kraefte_oeffnen_mit_einheiten_bleiben_aber_unsichtbar() {
        // Die Navigation zeigt dann „Einheiten“, die Tafel darf öffnen.
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_zeile("kraefteuebersicht", false, None)]);
        assert_eq!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "kraefteuebersicht",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(false, true)
        );
    }

    #[test]
    fn kraefte_ohne_lesen_oeffnen_mit_einheiten() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let r = liest_ohne("kraefteuebersicht");
        let person = ModulPerson {
            fuehrung: false,
            lesen: Some(&r),
        };
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &HashMap::new(),
                "kraefteuebersicht",
                &b,
                EINSATZ_ORG,
                person
            ),
            freigabe(false, true)
        );
    }

    #[test]
    fn kraefte_bleiben_zu_wenn_auch_einheiten_zu_sind() {
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![
            override_nur_rolle("kraefteuebersicht", Some("admin")),
            override_zeile("einheiten", false, None),
        ]);
        assert_eq!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "kraefteuebersicht",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(true, false)
        );
    }

    #[test]
    fn einheiten_oeffnen_nicht_mit_kraefte() {
        // Die Kopplung geht nur in eine Richtung: Einheiten tragen Daten, Kräfte nicht.
        let normal = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let ov = overrides_mit(vec![override_nur_rolle("einheiten", Some("admin"))]);
        assert_eq!(
            modul_freigabe(
                &ov,
                &leere_org_defaults(),
                "einheiten",
                &normal,
                EINSATZ_ORG,
                fuehrung(None)
            ),
            freigabe(true, false)
        );
    }

    // --- Schritt 5: Lesen je Modul (LLH-2526) ---

    /// Rechte, die alle Module außer `ohne` lesen.
    fn liest_ohne(ohne: &str) -> Rechte {
        let keys: Vec<String> = Rechte::default()
            .mit_lesen_aller_module()
            .keys()
            .into_iter()
            .filter(|k| k != &format!("module:{ohne}:read"))
            .collect();
        Rechte::aus_keys(&keys).unwrap()
    }

    #[test]
    fn mitglied_ohne_lesen_sieht_das_modul_nicht() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let r = liest_ohne("personal");
        let person = ModulPerson {
            fuehrung: false,
            lesen: Some(&r),
        };
        let f =
            |m: &str| modul_freigabe(&HashMap::new(), &HashMap::new(), m, &b, EINSATZ_ORG, person);
        assert_eq!(f("personal"), freigabe(false, false), "nicht lesbar");
        assert_eq!(f("etb"), freigabe(true, true), "anderes Modul lesbar");
        assert_eq!(f("einsatzdaten"), freigabe(true, true), "nicht ausblendbar");
    }

    #[test]
    fn mitglied_in_der_fuehrung_ohne_lesen_sieht_das_modul_nicht() {
        // `incident:leadership` ersetzt das Lesen nicht, nur die Org-Achse tut es.
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let r = liest_ohne("personal");
        let person = ModulPerson {
            fuehrung: true,
            lesen: Some(&r),
        };
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &HashMap::new(),
                "personal",
                &b,
                EINSATZ_ORG,
                person
            ),
            freigabe(false, false)
        );
    }

    #[test]
    fn fuehrungskraft_der_einsatz_org_liest_trotz_eingeschraenkter_rolle() {
        // Entscheidung 08.12.2026: Die Org-Achse geht vor.
        let fk = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT);
        let r = liest_ohne("personal");
        let person = ModulPerson {
            fuehrung: false,
            lesen: Some(&r),
        };
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &HashMap::new(),
                "personal",
                &fk,
                EINSATZ_ORG,
                person
            ),
            freigabe(true, true)
        );
        // Eine Führungskraft einer fremden Org nicht (LLH-1157).
        let fremd = aus_fremder_org(fk);
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &HashMap::new(),
                "personal",
                &fremd,
                EINSATZ_ORG,
                person
            ),
            freigabe(false, false)
        );
    }

    #[test]
    fn admin_der_einsatz_org_liest_trotz_eingeschraenkter_rolle() {
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        let r = liest_ohne("personal");
        let person = ModulPerson {
            fuehrung: false,
            lesen: Some(&r),
        };
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &HashMap::new(),
                "personal",
                &admin,
                EINSATZ_ORG,
                person
            ),
            freigabe(true, true)
        );
    }

    #[test]
    fn ohne_rechte_kein_schritt_fuenf() {
        // Gerät und Leser ohne Mitgliedschaft tragen keine Rechte (`lesen: None`).
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        assert_eq!(
            modul_freigabe(
                &HashMap::new(),
                &HashMap::new(),
                "personal",
                &b,
                EINSATZ_ORG,
                ModulPerson::default()
            ),
            freigabe(true, true)
        );
    }

    #[test]
    fn erfassen_schliesst_lesen_ein() {
        let b = benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE);
        let r = rechte(&["module:chat:record"]);
        let person = ModulPerson::mitglied(&r);
        let f =
            |m: &str| modul_freigabe(&HashMap::new(), &HashMap::new(), m, &b, EINSATZ_ORG, person);
        assert_eq!(f("chat"), freigabe(true, true));
        assert_eq!(f("etb"), freigabe(false, false));
    }
}
