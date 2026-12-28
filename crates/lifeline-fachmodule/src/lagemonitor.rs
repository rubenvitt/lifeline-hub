//! Lagebild des Lagemonitors (LFH-892, Subtask LFH-1026; Spec `lagemonitor`, design.md D6).
//!
//! Verdichtete Zahlen statt der Listen des Lage-Dashboards: Kopfzahlen der Betroffenen, Belegung
//! je UHS als Zahl, Kräftesummen und der Datenstand. **Keine Namen, keine Personenkennungen** —
//! auch nicht in der Antwort; gepinnt von `lagemonitor_antwort_traegt_keine_personen` in
//! `tests/geraet_kopplung.rs`. Personen-Ereignisse erreichen den Monitor im Live-Kanal nicht
//! (`LiveEvent::Person` gehört nur `personen`); der Client holt die Zahlen deshalb zusätzlich in
//! festem Takt (`geraet/LagemonitorPage.tsx`).
//!
//! Für die Kachel „Lagekarte“ liefert die Antwort auch die Gefahrenzonen und die Flächen der
//! Einsatzabschnitte (LLH-1153), damit der Monitor bei diesem einen Abruf bleibt: `/zonen` trägt
//! Notizen und Bezirke, `/abschnitte` den Leiternamen. Zonen kommen nur als Typ und Geometrie,
//! Abschnitte nur mit Bezeichnung und Fläche.
//!
//! Die offenen Sofortmeldungen kommen nur als Zahl (Change `kcjecn9e-benachrichtigungskonzept`,
//! D12): kein Text, kein Absender, kein Empfänger; gepinnt von
//! `lagemonitor_zaehlt_offene_sofortmeldungen_ohne_meldungsfelder`. Den Anstieg erkennt der
//! Client selbst.

use crate::app_zustand::AppState;
use crate::einsatz::kontext::EinsatzLesezugriff;
use crate::einsatz::zaehler::{
    count_kraefte, count_uhs_belegung, KraefteZaehler, KraftMerkmale, UhsBelegungMerkmale,
    UhsBelegungZaehler,
};
use crate::error::AppError;
use crate::geraet::Funktionsansicht;
use crate::lage_zone::LageZoneTyp;
use crate::person::{
    versorgung_von, zaehle_lage_sichtung, PersonStatus, Sichtungskategorie, TransportDurch,
    VerbleibArt, VerbleibStatus,
};
use crate::staerke::{Staerke, StaerkePosition};
use crate::uhs::{PlatzTyp, UhsStatus, UhsTyp};
use axum::extract::State;
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;
use utoipa::ToSchema;

/// Betroffene in Zahlen, wie die Kopfzahl des Lage-Dashboards (`lageVerdichtung.ts`).
#[derive(Debug, Default, Serialize, ToSchema)]
pub struct LagemonitorBetroffene {
    pub gesamt: i64,
    /// SK I bis SK IV.
    pub patienten: i64,
    pub sk1: i64,
    pub sk2: i64,
    pub sk3: i64,
    pub sk4: i64,
    pub tot: i64,
    pub unverletzt: i64,
    /// Noch nicht gesichtet.
    pub ohne: i64,
    pub vermisst: i64,
    /// Abgeschlossene Patienten (LLH-1332): in `gesamt` enthalten, in keiner Sichtungszahl.
    pub abgeschlossen: i64,
}

/// Kräfte in Zahlen: Einheiten, disponiertes Personal und seine Stärke.
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorKraefte {
    pub einheiten: i64,
    pub personal: i64,
    pub staerke: Staerke,
}

/// Eine nicht aufgelöste UHS mit ihrer Belegung als Zahl.
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorUhs {
    pub id: i64,
    pub bezeichnung: String,
    pub typ: UhsTyp,
    pub status: UhsStatus,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// Personen auf einem Platz, ohne Wartebereich (LLH-2660, `count_uhs_belegung`).
    pub belegt: i64,
    /// Plätze ohne Wartebereich.
    pub plaetze: i64,
    /// Personen in dieser UHS ohne Platz oder im Wartebereich.
    pub wartend: i64,
    /// Gesamtstärke der zugeordneten Kräfte (LFH-1045), nur als Zahl; wie die Stärke der UHS
    /// zählt jede aktive Kraft, auch ohne Position (LLH-1234).
    pub kraefte: i64,
}

/// Eine Gefahrenzone für die Monitorkarte (Gefahrengebiet, Absperrung, Sperrgebiet), einsatzweit
/// und gleich welcher Kartenansicht. Ohne Beschriftung und Notiz: beides ist Freitext der Zone.
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorZone {
    pub id: i64,
    pub typ: LageZoneTyp,
    /// GeoJSON-Geometrie als String, wie in der Zonenliste.
    pub geometrie: String,
    /// Das Gefahrengebiet der Zone (LLH-1746), nur bei Typ `gefahrengebiet` mit zugeordnetem
    /// Gebiet; sonst fehlt das Feld.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gebiet: Option<LagemonitorGefahrengebiet>,
}

/// Was der Monitor über das Gefahrengebiet einer Zone erfährt (LLH-1746, Spec `lagemonitor`,
/// „Zonen ohne Freitext“): die Bezeichnung des Gebiets, seine höchste Warnstufe und ob die
/// Beurteilung bestätigt ist. Nicht, wer bestätigt hat, und nicht wann.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct LagemonitorGefahrengebiet {
    /// Bezeichnung des Gefahrengebiets (nicht die Beschriftung der Zone), falls gesetzt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bezeichnung: Option<String>,
    /// Höchste Warnstufe der Matrix, dieselbe Rang-Regel wie die Gebietsliste.
    pub warnstufe: crate::gefahr::Warnstufe,
    /// Ob die Beurteilung der Matrix bestätigt ist (LLH-1090).
    pub bestaetigt: bool,
}

/// Die Fläche eines Einsatzabschnitts für die Monitorkarte, ohne Leiter und Freitexte.
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorAbschnitt {
    pub id: i64,
    pub bezeichnung: String,
    /// Kurzbezeichnung im Einsatz (z. B. „EA-N“), falls gesetzt.
    pub kurzbezeichnung: Option<String>,
    /// GeoJSON-Polygon als String.
    pub flaeche_geojson: String,
}

/// Ein einsatzweites freies Zeichen für die Monitorkarte (LLH-2383): Ort und Zeichenbeschreibung,
/// ohne Beschriftung (Freitext). Die Zeichenbeschreibung trägt selbst keinen Freitext
/// (`freies_zeichen::pruefung`: kein `designation`, `labels` nur aus der festen Zusatzliste).
/// Zeichen einer Kartenansicht gehören zu dieser Ansicht und fehlen.
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorZeichen {
    pub id: i64,
    pub lat: f64,
    pub lon: f64,
    /// Zeichenbeschreibung, wie `freies_zeichen.zeichen_spec` sie hält (JSON als String).
    pub zeichen_spec: String,
}

/// Hilfeleistungen in Zahlen für die Reihe „Sanitätsdienst“ (LLH-1574, design.md D6): dieselben
/// Regeln wie die Kennzahlen des Lagebilds (`pages/lage-dashboard/lagebild.ts`). Nur Zahlen.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
pub struct LagemonitorSanitaetsdienst {
    /// Kontakte: alle Personen außer Vermissten, Abgeschlossene eingeschlossen
    /// (`anlassbild().gesamt` im Client).
    pub kontakte: i64,
    /// Kontakte, die in den letzten 60 Minuten erfasst wurden.
    pub kontakte_letzte_stunde: i64,
    /// Angetroffene, die noch nicht abgeschlossen sind (offen oder unterwegs).
    pub in_versorgung: i64,
    /// Transporte wie im Einsatzbericht (`transportBilanz().transportiert`): Verbleib Transport,
    /// nicht nur angemeldet.
    pub transporte: i64,
}

/// Eine Person für [`zaehle_sanitaetsdienst`]: Status, Verbleib-Art und -Status, Versorgung und
/// ob sie in der letzten Stunde erfasst wurde.
pub struct SanitaetsdienstZeile {
    pub status: PersonStatus,
    pub art: Option<VerbleibArt>,
    pub verbleib_status: Option<VerbleibStatus>,
    pub versorgung: crate::person::Versorgung,
    pub letzte_stunde: bool,
}

/// Die Zählung der Reihe „Sanitätsdienst“ (LLH-1574). Rein; stornierte Personen hat der Aufrufer
/// schon weggelassen.
pub fn zaehle_sanitaetsdienst(
    zeilen: impl IntoIterator<Item = SanitaetsdienstZeile>,
) -> LagemonitorSanitaetsdienst {
    let mut z = LagemonitorSanitaetsdienst::default();
    for p in zeilen {
        if p.status == PersonStatus::Vermisst {
            continue;
        }
        z.kontakte += 1;
        if p.letzte_stunde {
            z.kontakte_letzte_stunde += 1;
        }
        let angetroffen = matches!(
            p.status,
            PersonStatus::Erfasst | PersonStatus::Betroffen | PersonStatus::Verstorben
        );
        if !angetroffen {
            continue;
        }
        if p.versorgung != crate::person::Versorgung::Abgeschlossen {
            z.in_versorgung += 1;
        }
        if p.art == Some(VerbleibArt::Transport)
            && p.verbleib_status != Some(VerbleibStatus::Angemeldet)
        {
            z.transporte += 1;
        }
    }
    z
}

/// Eine Einheit mit überfälliger Rückmeldung: nur ihr Name und seit wann (LLH-1743).
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorRueckmeldung {
    pub einheit: String,
    /// Minuten seit der Fälligkeit (abgerundet).
    pub seit_min: i64,
}

/// Eine Quelle der Alarmzeile, benannt wie in `AlarmQuellen` (`lage/alarmZeile.ts`). Für
/// [`LagemonitorAlarm::ausgeblendet`] (LLH-1964).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AlarmQuelle {
    Meldungen,
    Auftraege,
    Erinnerungen,
    Nachforderungen,
    Vermisst,
    Kritisch,
    Rueckmeldung,
    Ausfall,
    /// Einstufung der Dienststrecken („zu lang“, „Ruhe zu kurz“, LLH-2277).
    Dienst,
}

impl AlarmQuelle {
    /// Ob die Quelle ausgeblendet ist, wenn `aus` die im Einsatz ausgeblendeten Module nennt. Die
    /// Zuordnung folgt `useAlarmZeile` (`frontend/src/geraet/AGENTS.md`, Lagemonitor).
    fn is_ausgeblendet(self, aus: &std::collections::HashSet<&'static str>) -> bool {
        let module: &[&str] = match self {
            Self::Meldungen => &["meldungen"],
            Self::Auftraege => &["auftraege"],
            Self::Erinnerungen => &["erinnerungen"],
            Self::Nachforderungen => &["nachforderungen"],
            Self::Vermisst => &["personen"],
            Self::Kritisch => &["einsatzabschnitte"],
            Self::Rueckmeldung => &["meldungen", "einheiten"],
            Self::Ausfall => &["einheiten"],
            Self::Dienst => &["einheiten"],
        };
        module.iter().any(|m| aus.contains(m))
    }

    const ALL: [Self; 9] = [
        Self::Meldungen,
        Self::Auftraege,
        Self::Erinnerungen,
        Self::Nachforderungen,
        Self::Vermisst,
        Self::Kritisch,
        Self::Rueckmeldung,
        Self::Ausfall,
        Self::Dienst,
    ];
}

/// Eine Kachel des Lagemonitors, die mit ihrem Modul ausgeblendet wird (LLH-2072). Für
/// [`LagemonitorAnzeige::ausgeblendet`]; „Ablauf“ hängt an den Einsatzdaten und fehlt nie.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum LagemonitorKachel {
    /// „Betroffene“ bzw. „Hilfeleistungen“.
    Betroffene,
    /// „Meldungen“ (offene Sofortmeldungen).
    Meldungen,
    Kraefte,
    /// „Belegung der Unfallhilfsstellen“ samt Zusatz „an UHS“ und UHS-Marken der Karte.
    Uhs,
}

impl LagemonitorKachel {
    /// Ob die Kachel fehlt, wenn `aus` die im Einsatz ausgeblendeten Module nennt. Kräfte fehlt
    /// wie die Kennzahl im Lagebild (`kraefteZustand`), sobald Personal oder Einheiten aus ist
    /// (`frontend/src/geraet/AGENTS.md`, Lagemonitor).
    fn is_ausgeblendet(self, aus: &std::collections::HashSet<&'static str>) -> bool {
        let module: &[&str] = match self {
            Self::Betroffene => &["personen"],
            Self::Meldungen => &["meldungen"],
            Self::Kraefte => &["personal", "einheiten"],
            Self::Uhs => &["unfallhilfsstellen"],
        };
        module.iter().any(|m| aus.contains(m))
    }

    const ALL: [Self; 4] = [Self::Betroffene, Self::Meldungen, Self::Kraefte, Self::Uhs];
}

/// Die Werte der Alarmzeile „Handlungsbedarf“ (LLH-1743, Spec `lagemonitor`, „Alarmzeile ohne
/// Personenbezug“, design.md D5): Zahlen aus denselben Zählfunktionen wie der Modulzähler und die
/// überfälligen Rückmeldungen nach der Regel von `meldung::rueckmeldung`. Namen nur von Einheiten
/// und Abschnitten; kein Meldungs-, Auftrags- oder Erinnerungstext. Den Ausfall zählt
/// `einsatz::ausfall` nach der Regel des Meldebilds (LLH-1929).
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorAlarm {
    /// Offene, unbestätigte Sofortmeldungen (`meldungen.sofort_offen` des Modulzählers).
    pub sofort_offen: i64,
    /// Eingang der ältesten davon (UTC); fehlt ohne offene Sofortmeldung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sofort_aelteste_at: Option<String>,
    /// Ungesichtete dringende Meldungen (`meldungen.dringend_offen` des Modulzählers, LLH-2471).
    pub dringend_offen: i64,
    pub bestaetigung_ueberfaellig: i64,
    pub auftraege_ueberfaellig: i64,
    pub erinnerungen_faellig: i64,
    pub nachforderungen_ueberfaellig: i64,
    /// Einheiten mit überfälliger Rückmeldung, die längste zuerst.
    pub rueckmeldung_ueberfaellig: Vec<LagemonitorRueckmeldung>,
    /// Bezeichnungen der Abschnitte im Lagezustand „kritisch“, in der Folge der Gliederung.
    pub abschnitte_kritisch: Vec<String>,
    /// Bezeichnungen der Einheiten mit Ausfall (LLH-1929, `einsatz::ausfall`), in der Folge der
    /// Einheitenliste, „Ohne Einheit“ zuletzt. Leer ohne Ausfall; Namen von Personen nie.
    pub ausfall: Vec<String>,
    /// Einheiten, deren laufende Dienststrecke länger als der Höchstdienst ist (LLH-2277,
    /// `zeitachse::einstufung`), in der Folge der Einheitenliste.
    pub dienst_zu_lang: Vec<String>,
    /// Einheiten, deren Ruhe vor der offenen Periode kürzer als die Mindestruhe war (LLH-2277).
    pub ruhe_zu_kurz: Vec<String>,
    /// Quellen, deren Modul im Einsatz ausgeblendet ist (LLH-1964), in der Folge von
    /// [`AlarmQuelle`]. Ihre Werte liest der Server nicht; sie stehen auf 0 bzw. leer. Der
    /// Monitor lässt sie weg, ohne den Stand unvollständig zu nennen.
    pub ausgeblendet: Vec<AlarmQuelle>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorAnzeige {
    /// Zeitpunkt der Berechnung (UTC, SQLite-Format).
    pub stand_at: String,
    pub betroffene: LagemonitorBetroffene,
    pub kraefte: LagemonitorKraefte,
    pub uhs: Vec<LagemonitorUhs>,
    /// Gefahrenzonen; Evakuierungsbezirke und freie Skizzen fehlen.
    pub zonen: Vec<LagemonitorZone>,
    /// Einsatzabschnitte mit gezeichneter Fläche.
    pub abschnitte: Vec<LagemonitorAbschnitt>,
    /// Sofortmeldungen, die noch unbestätigt und nicht erledigt sind; nur die Zahl.
    pub sofortmeldungen_offen: i64,
    /// Die nächsten anstehenden Programmpunkte der Veranstaltung (LLH-1570, höchstens
    /// [`crate::programmpunkt::MONITOR_ANZAHL`]), aufsteigend; verstrichene fehlen.
    pub programm: Vec<crate::programmpunkt::Programmpunkt>,
    /// Hilfeleistungen in Zahlen, nur wenn am Einsatz die Reihe „Sanitätsdienst“ gewählt ist
    /// (LLH-1574); dann zeigt der Monitor sie statt der Sichtungszeile.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sanitaetsdienst: Option<LagemonitorSanitaetsdienst>,
    /// Werte der Alarmzeile (LLH-1743). Nur der gekoppelte Lagemonitor bekommt sie: [`verdichte`]
    /// speist auch das Lagebild für Externe und die API v1, die den Block nicht tragen.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alarm: Option<LagemonitorAlarm>,
    /// Kacheln, deren Modul im Einsatz ausgeblendet ist (LLH-2072), in der Folge von
    /// [`LagemonitorKachel`]. Ihre Werte liest der Server nicht; sie stehen auf 0 bzw. leer, und
    /// der Monitor lässt die Kachel weg. Leer fehlt das Feld; nur [`lagebild`] füllt es.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub ausgeblendet: Vec<LagemonitorKachel>,
    /// Livebild der Drohne (LLH-2109): nur wenn die Einsatzleitung den Schalter „Livebild auf dem
    /// Lagemonitor“ eingeschaltet hat; nur [`lagebild`] füllt ihn.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drohne: Option<LagemonitorDrohne>,
    /// Taktische Zeichen der Lagekarte ohne Beschriftung (LLH-2383): nur [`lagebild`] füllt sie,
    /// und nur bei sichtbarer Lagekarte. Das Lagebild für Externe und die API v1 tragen sie als
    /// Features ihrer `karte` ([`load_karten_features`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zeichen: Option<Vec<LagemonitorZeichen>>,
}

/// Was der Lagemonitor vom Livebild der Drohne erfährt (LLH-2109): die eigenen Videokennungen
/// (keine Seriennummern) und den Datenstand der Drohnenlage. Leer, wenn die Quelle gerade keinen
/// Strom meldet; die Kachel zeigt dann „Kein Livebild“.
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorDrohne {
    pub videos: Vec<String>,
    /// Zeit des letzten Abrufs bei Suchlage (UTC, SQLite-Format); ohne Abruf die Zuschaltung.
    pub stand_at: String,
}

/// GET /api/incidents/{id}/situation-monitor — für einen gekoppelten Lagemonitor und für die Wand
/// einer Person (LLH-2730, Epic LLH-2726). Jede andere Geräteansicht bekommt 403.
///
/// Die Wand bekommt genau die Antwort des Monitors, nie mehr, auch wenn die Person mehr sehen darf:
/// auf dem Fernseher liest der ganze Raum mit. Sie braucht das Leserecht auf das Lagebild
/// (`lage-dashboard`), und Module, die sie nicht lesen darf, fehlen wie im Einsatz ausgeblendete
/// (die Zahlen umgingen sonst etwa das Modul `personen`). Die Antwort trägt keinen Personenbezug,
/// also auch keinen Eintrag im Zugriffsprotokoll, wie beim Monitor.
pub async fn lagebild(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<LagemonitorAnzeige>, AppError> {
    let wand = match ctx.geraet.as_ref().map(|g| g.ansicht) {
        Some(Funktionsansicht::Lagemonitor) => false,
        Some(_) => return Err(AppError::Forbidden),
        None => {
            // Leseweg: die Wand zeigt einen Ausschnitt des Lagebilds (LLH-2730).
            ctx.fordere_modul_zugriff(&state.pool, "lage-dashboard")
                .await?;
            true
        }
    };
    // Module, die im Einsatz ausgeblendet sind, lassen Kacheln und Alarmzeile gleich weg
    // (LLH-1964, LLH-2072; Regel: `frontend/src/geraet/AGENTS.md`, Lagemonitor).
    let mut aus = crate::einsatz::berechtigung::load_ausgeblendete_module(
        &state.pool,
        ctx.einsatz.id,
        ctx.einsatz.org_id,
    )
    .await?;
    if wand {
        aus.extend(wand_ohne_recht(&state.pool, &ctx).await?);
    }
    let mut anzeige = load_anzeige(&state.pool, ctx.einsatz.id, &aus).await?;
    let alarm = alarm(
        &state.pool,
        ctx.einsatz.id,
        ctx.einsatz.org_id,
        &aus,
        &anzeige.stand_at,
    )
    .await?;
    // Kachel und Alarmzeile zeigen in einer Antwort dieselbe Zahl (Review LLH-1743): `verdichte`
    // und `alarm` zählen in getrennten Lesevorgängen; dazwischen kann eine Sofortmeldung
    // eingehen oder bestätigt werden. Es gilt die Zählung des Alarm-Blocks. Ist Meldungen
    // ausgeblendet, stehen beide auf 0, und die Kachel fehlt.
    anzeige.sofortmeldungen_offen = alarm.sofort_offen;
    anzeige.alarm = Some(alarm);
    // Livebild (LLH-2109) und taktische Zeichen (LLH-2383) nur bei sichtbarer Lagekarte; das
    // Livebild dazu nur bei eingeschaltetem Schalter.
    if !aus.contains("lagekarte") {
        anzeige.drohne = load_drohne(&state, ctx.einsatz.id).await?;
        anzeige.zeichen = Some(load_freie_zeichen(&state.pool, ctx.einsatz.id).await?);
    }
    Ok(Json(anzeige))
}

/// Die Module, die die Person hinter der Wand nicht lesen darf (LLH-2730): Für die Antwort zählen
/// sie wie ausgeblendete, ihre Kacheln und Quellen der Alarmzeile fehlen.
async fn wand_ohne_recht(
    pool: &SqlitePool,
    ctx: &crate::einsatz::kontext::EinsatzKontext,
) -> Result<std::collections::HashSet<&'static str>, AppError> {
    let erlaubt = crate::einsatz::berechtigung::erlaubte_module(
        pool,
        ctx.einsatz.id,
        ctx.einsatz.org_id,
        &ctx.benutzer,
        ctx.modul_person(),
    )
    .await?;
    Ok(crate::einsatz::modul::MODUL_KEYS
        .iter()
        .copied()
        .filter(|m| !erlaubt.contains(m))
        .collect())
}

/// Der Block `drohne` für den Lagemonitor (LLH-2109), aus der Zuschaltung mit eingeschaltetem
/// Schalter und dem Speicher ihres Adapters.
async fn load_drohne(
    state: &AppState,
    einsatz_id: i64,
) -> Result<Option<LagemonitorDrohne>, AppError> {
    let zuschaltung = {
        let mut conn = state.pool.acquire().await?;
        crate::drohne::repo::find_lagemonitor(&mut conn, einsatz_id).await?
    };
    Ok(zuschaltung.map(|z| match state.drohne.get(&z.adapter_id) {
        Some(stand) => LagemonitorDrohne {
            videos: stand.lage.videos.iter().map(|v| v.key.clone()).collect(),
            stand_at: chrono::DateTime::from_timestamp_millis(stand.lage.stand_ms)
                .map(crate::zeit::formatiere_utc)
                .unwrap_or(z.zugeschaltet_at),
        },
        None => LagemonitorDrohne {
            videos: Vec::new(),
            stand_at: z.zugeschaltet_at,
        },
    }))
}

/// Die Werte der Alarmzeile für den Lagemonitor (LLH-1743, design.md D5). Prüft keine Rechte: der
/// Aufrufer ist der gekoppelte Lagemonitor, und der Block trägt nur Zahlen und Namen von
/// Einheiten und Abschnitten (wie `sofortmeldungen_offen`, Change `kcjecn9e`, D12). Module, die
/// im Einsatz ausgeblendet sind, liest er nicht (LLH-1964, [`AlarmQuelle`]; Regel:
/// `frontend/src/geraet/AGENTS.md`, Lagemonitor).
pub async fn alarm(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    aus: &std::collections::HashSet<&'static str>,
    jetzt: &str,
) -> Result<LagemonitorAlarm, AppError> {
    let ausgeblendet: Vec<AlarmQuelle> = AlarmQuelle::ALL
        .into_iter()
        .filter(|q| q.is_ausgeblendet(aus))
        .collect();
    let sichtbar = |q: AlarmQuelle| !ausgeblendet.contains(&q);

    let meldungen = if sichtbar(AlarmQuelle::Meldungen) {
        Some(crate::meldung::repo::zaehlen(pool, einsatz_id, jetzt).await?)
    } else {
        None
    };
    let auftraege_ueberfaellig = if sichtbar(AlarmQuelle::Auftraege) {
        crate::auftrag::repo::zaehlen(pool, einsatz_id, jetzt)
            .await?
            .ueberfaellig
    } else {
        0
    };
    // Bestätigungs- und Quittierfristen offener Meldungen und Aufträge zählen schon in
    // `bestaetigung_ueberfaellig` und `auftraege_ueberfaellig` (LLH-1908, `src/AGENTS.md`,
    // „Automatische Fristen stehen am Bezug“), aber nur, wenn deren Quelle sichtbar ist; sonst
    // bleiben sie fällige Erinnerungen. Ablösungen zeigt die Alarmzeile nicht; ihre Fristen
    // bleiben Erinnerungen.
    let erinnerungen_faellig = if sichtbar(AlarmQuelle::Erinnerungen) {
        crate::erinnerung::repo::faellige_offene(
            pool,
            einsatz_id,
            jetzt,
            &crate::erinnerung::am_bezug_getragen(|m| match m {
                "meldungen" => sichtbar(AlarmQuelle::Meldungen),
                "auftraege" => sichtbar(AlarmQuelle::Auftraege),
                _ => false,
            }),
        )
        .await?
    } else {
        0
    };
    let nachforderungen_ueberfaellig = if sichtbar(AlarmQuelle::Nachforderungen) {
        crate::nachforderung::repo::zaehlen(pool, einsatz_id, jetzt)
            .await?
            .ueberfaellig
    } else {
        0
    };

    let rueckmeldung_ueberfaellig = if sichtbar(AlarmQuelle::Rueckmeldung) {
        rueckmeldung_ueberfaellig(pool, einsatz_id, org_id, jetzt).await?
    } else {
        Vec::new()
    };

    let abschnitte_kritisch: Vec<String> = if sichtbar(AlarmQuelle::Kritisch) {
        sqlx::query_scalar(
            "SELECT name FROM einsatzabschnitt \
             WHERE einsatz_id = ? AND lagezustand = 'kritisch' ORDER BY sortier, id",
        )
        .bind(einsatz_id)
        .fetch_all(pool)
        .await?
    } else {
        Vec::new()
    };

    // Ausgeblendete Mittel-Listen gehen leer ein, wie im Browser (`leerWennGesperrt`).
    let ausfall = if sichtbar(AlarmQuelle::Ausfall) {
        crate::einsatz::ausfall::load_einheiten_mit_ausfall(
            pool,
            einsatz_id,
            crate::einsatz::ausfall::AusfallListen::from_ausgeblendet(aus),
        )
        .await?
    } else {
        Vec::new()
    };

    let (dienst_zu_lang, ruhe_zu_kurz) = if sichtbar(AlarmQuelle::Dienst) {
        dienst_einstufung(pool, einsatz_id, jetzt).await?
    } else {
        (Vec::new(), Vec::new())
    };

    Ok(LagemonitorAlarm {
        sofort_offen: meldungen.as_ref().map_or(0, |m| m.sofort_offen),
        sofort_aelteste_at: meldungen
            .as_ref()
            .and_then(|m| m.sofort_aelteste_at.clone()),
        dringend_offen: meldungen.as_ref().map_or(0, |m| m.dringend_offen),
        bestaetigung_ueberfaellig: meldungen
            .as_ref()
            .map_or(0, |m| m.bestaetigung_ueberfaellig),
        auftraege_ueberfaellig,
        erinnerungen_faellig,
        nachforderungen_ueberfaellig,
        rueckmeldung_ueberfaellig,
        abschnitte_kritisch,
        ausfall,
        dienst_zu_lang,
        ruhe_zu_kurz,
        ausgeblendet,
    })
}

/// Einheiten je Einstufung ihrer laufenden Dienststrecke (LLH-2277), wie `stufeEin` im Browser;
/// aufgelöste Einheiten nicht, in der Folge der Einheitenliste.
async fn dienst_einstufung(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: &str,
) -> Result<(Vec<String>, Vec<String>), AppError> {
    use crate::zeitachse::einstufung::{stufe_ein, Einstufung};
    let jetzt_utc = crate::zeit::parse_utc(jetzt)
        .ok_or_else(|| AppError::Internal(format!("Zeitpunkt {jetzt}")))?;
    let perioden: std::collections::HashMap<i64, Vec<crate::zeitachse::Einsatzperiode>> =
        crate::zeitachse::repo::perioden_einheiten(pool, einsatz_id)
            .await?
            .into_iter()
            .map(|p| (p.einheit_id, p.perioden))
            .collect();
    if perioden.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }
    let grenzwerte = crate::abloesung::schichtplan::repo::grenzwerte(pool, einsatz_id).await?;
    let einheiten: Vec<(i64, String)> = sqlx::query_as(
        "SELECT id, name FROM einsatz_einheit WHERE einsatz_id = ? AND aufgeloest_at IS NULL \
         ORDER BY sortier, id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let (mut zu_lang, mut ruhe) = (Vec::new(), Vec::new());
    for (id, name) in einheiten {
        match perioden
            .get(&id)
            .and_then(|p| stufe_ein(p, grenzwerte, jetzt_utc))
        {
            Some(Einstufung::ZuLang { .. }) => zu_lang.push(name),
            Some(Einstufung::RuheZuKurz) => ruhe.push(name),
            None => {}
        }
    }
    Ok((zu_lang, ruhe))
}

/// Rückmeldung je Einheit wie der Hinweis „Rückmeldung überfällig“ und das Meldebild
/// (`meldung::rueckmeldung`): jüngste an die Einheit gebundene Meldung plus wirksame Frist. Die
/// längste zuerst.
async fn rueckmeldung_ueberfaellig(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    jetzt: &str,
) -> Result<Vec<LagemonitorRueckmeldung>, AppError> {
    let jetzt_utc = crate::zeit::parse_utc(jetzt)
        .ok_or_else(|| AppError::Internal(format!("Zeitpunkt {jetzt}")))?;
    let frist = crate::meldung::rueckmeldung::frist_min(pool, einsatz_id, org_id).await?;
    // Aufgelöste Einheiten melden nichts (wie `letzte_je_einheit`).
    let namen: std::collections::HashMap<i64, String> = sqlx::query_as(
        "SELECT id, name FROM einsatz_einheit WHERE einsatz_id = ? AND aufgeloest_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?
    .into_iter()
    .collect();
    let mut rueckmeldung_ueberfaellig = Vec::new();
    // Wie der Hinweis: ab der letzten Rückmeldung, ohne sie ab dem Eintreffen (LLH-2277), ohne
    // ruhende Einheiten (LLH-2512).
    for (einheit_id, a) in
        crate::meldung::rueckmeldung::pflichten(&mut *pool.acquire().await?, einsatz_id).await?
    {
        let faellig = crate::meldung::rueckmeldung::faellig_at(a.anker().zeit(), frist);
        if !crate::meldung::rueckmeldung::ist_ueberfaellig(&faellig, jetzt_utc) {
            continue;
        }
        let Some(einheit) = namen.get(&einheit_id) else {
            continue;
        };
        let seit_min = crate::zeit::parse_utc(&faellig)
            .map(|f| (jetzt_utc - f).num_minutes().max(0))
            .unwrap_or(0);
        rueckmeldung_ueberfaellig.push(LagemonitorRueckmeldung {
            einheit: einheit.clone(),
            seit_min,
        });
    }
    rueckmeldung_ueberfaellig.sort_by(|a, b| {
        b.seit_min
            .cmp(&a.seit_min)
            .then_with(|| a.einheit.cmp(&b.einheit))
    });
    Ok(rueckmeldung_ueberfaellig)
}

/// Die Verdichtung des Lagebilds. Sie trägt den gekoppelten Lagemonitor, das Lagebild für Externe
/// (`routes::lagebild_extern`) und die Lage der öffentlichen API (`public_api::lage`), damit alle
/// dieselben Zahlen zeigen. Prüft keine Rechte: das tun die Aufrufer.
pub async fn verdichte(pool: &SqlitePool, einsatz_id: i64) -> Result<LagemonitorAnzeige, AppError> {
    load_anzeige(pool, einsatz_id, &std::collections::HashSet::new()).await
}

/// [`verdichte`] ohne die Kacheln, deren Modul in `aus` steht (LLH-2072): ihre Abfragen laufen
/// nicht, ihre Werte stehen auf 0 bzw. leer, und [`LagemonitorAnzeige::ausgeblendet`] nennt sie.
/// Nur der gekoppelte Lagemonitor übergibt eine nicht leere Menge; Lagebild für Externe und
/// API v1 bleiben bei [`verdichte`].
pub async fn load_anzeige(
    pool: &SqlitePool,
    einsatz_id: i64,
    aus: &std::collections::HashSet<&'static str>,
) -> Result<LagemonitorAnzeige, AppError> {
    let ausgeblendet: Vec<LagemonitorKachel> = LagemonitorKachel::ALL
        .into_iter()
        .filter(|k| k.is_ausgeblendet(aus))
        .collect();
    let sichtbar = |k: LagemonitorKachel| !ausgeblendet.contains(&k);
    let (betroffene, sanitaetsdienst) = if sichtbar(LagemonitorKachel::Betroffene) {
        load_betroffene(pool, einsatz_id).await?
    } else {
        (LagemonitorBetroffene::default(), None)
    };
    let kraefte = if sichtbar(LagemonitorKachel::Kraefte) {
        load_kraefte(pool, einsatz_id).await?
    } else {
        LagemonitorKraefte {
            einheiten: 0,
            personal: 0,
            staerke: Staerke::neu(0, 0, 0),
        }
    };
    let uhs = if sichtbar(LagemonitorKachel::Uhs) {
        load_uhs(pool, einsatz_id).await?
    } else {
        Vec::new()
    };
    let zonen = load_zonen(pool, einsatz_id).await?;
    let abschnitte = sqlx::query_as::<_, (i64, String, Option<String>, String)>(
        "SELECT id, name, kurzbezeichnung, flaeche_geojson FROM einsatzabschnitt \
         WHERE einsatz_id = ? AND flaeche_geojson IS NOT NULL ORDER BY sortier, id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(
        |(id, bezeichnung, kurzbezeichnung, flaeche_geojson)| LagemonitorAbschnitt {
            id,
            bezeichnung,
            kurzbezeichnung,
            flaeche_geojson,
        },
    )
    .collect();

    let stand_at = crate::zeit::jetzt();
    // Dieselbe Zählung wie der Modulzähler (`meldungen.sofort_offen`, LLH-1743): eine Regel.
    let sofortmeldungen_offen = if sichtbar(LagemonitorKachel::Meldungen) {
        crate::meldung::repo::zaehlen(pool, einsatz_id, &stand_at)
            .await?
            .sofort_offen
    } else {
        0
    };
    let programm = crate::programmpunkt::repo::anstehende(
        pool,
        einsatz_id,
        &stand_at,
        crate::programmpunkt::MONITOR_ANZAHL,
    )
    .await?;

    Ok(LagemonitorAnzeige {
        stand_at,
        betroffene,
        kraefte,
        uhs,
        zonen,
        abschnitte,
        sofortmeldungen_offen,
        programm,
        sanitaetsdienst,
        alarm: None,
        ausgeblendet,
        drohne: None,
        zeichen: None,
    })
}

/// Betroffene und, falls am Einsatz gewählt, die Reihe „Sanitätsdienst“ (LLH-1574).
async fn load_betroffene(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<(LagemonitorBetroffene, Option<LagemonitorSanitaetsdienst>), AppError> {
    let mut betroffene = LagemonitorBetroffene::default();
    // Sichtung und Versorgungszustand je Person; die Zählung ist die gemeinsame Regel
    // (`person::zaehle_lage_sichtung`, Fixture `regeln.json` Abschnitt `versorgung`).
    // Die letzte Stunde zählt gegen die Uhr der Datenbank, wie `erfasst_at` geschrieben wird.
    type Zeile = (
        String,
        Option<Sichtungskategorie>,
        Option<VerbleibArt>,
        Option<VerbleibStatus>,
        Option<TransportDurch>,
        bool,
    );
    let zeilen: Vec<Zeile> = sqlx::query_as(
        "SELECT status, aktuelle_sichtung, aktuelle_verbleib_art, aktueller_verbleib_status, \
                aktueller_transport_durch, erfasst_at >= datetime('now', '-1 hour') \
         FROM einsatz_person WHERE einsatz_id = ? AND storniert_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    betroffene.gesamt = zeilen.len() as i64;
    let mut lage_zeilen = Vec::with_capacity(zeilen.len());
    let mut san_zeilen = Vec::with_capacity(zeilen.len());
    for (person, sk, art, status, durch, letzte_stunde) in zeilen {
        let person = PersonStatus::try_from(person).map_err(AppError::Internal)?;
        let versorgung = versorgung_von(person, art, status, durch);
        lage_zeilen.push((sk, versorgung));
        san_zeilen.push(SanitaetsdienstZeile {
            status: person,
            art,
            verbleib_status: status,
            versorgung,
            letzte_stunde,
        });
    }
    let sanitaetsdienst_gewaehlt: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM einsatz_lagekennzahl_wahl \
                        WHERE einsatz_id = ? AND kennzahl = 'sanitaetsdienst')",
    )
    .bind(einsatz_id)
    .fetch_one(pool)
    .await?;
    let sanitaetsdienst = sanitaetsdienst_gewaehlt.then(|| zaehle_sanitaetsdienst(san_zeilen));
    let lage = zaehle_lage_sichtung(lage_zeilen);
    betroffene.sk1 = lage.sk1;
    betroffene.sk2 = lage.sk2;
    betroffene.sk3 = lage.sk3;
    betroffene.sk4 = lage.sk4;
    betroffene.tot = lage.tot;
    betroffene.unverletzt = lage.unverletzt;
    betroffene.ohne = lage.ohne;
    betroffene.abgeschlossen = lage.abgeschlossen;
    betroffene.patienten = lage.patienten();
    betroffene.vermisst = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_person \
         WHERE einsatz_id = ? AND storniert_at IS NULL AND status = 'vermisst'",
    )
    .bind(einsatz_id)
    .fetch_one(pool)
    .await?;
    Ok((betroffene, sanitaetsdienst))
}

/// Kräfte: Einheiten, disponiertes Personal und seine Stärke.
async fn load_kraefte(pool: &SqlitePool, einsatz_id: i64) -> Result<LagemonitorKraefte, AppError> {
    let einheiten: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_einheit WHERE einsatz_id = ? AND aufgeloest_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_one(pool)
    .await?;
    // Wie die Verdichtung der Kräfte-Seiten (`kraefte/kraeftebild.ts`, `verdichte`): jedes
    // aktive Personal, auch ohne Einheit; entlassene und stornierte zählen nicht (LLH-1079,
    // Regel `count_kraefte`, Fixture `regeln.json` Abschnitt `kraefte`).
    let zeilen: Vec<(Option<String>, bool)> = sqlx::query_as(
        "SELECT COALESCE(ep.staerke_position, p.staerke_position), ep.beendet_at IS NOT NULL \
         FROM einsatz_personal ep LEFT JOIN personal p ON p.id = ep.personal_id \
         WHERE ep.einsatz_id = ? AND ep.beendet_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let merkmale: Vec<KraftMerkmale> = zeilen
        .into_iter()
        .map(|(position, beendet)| KraftMerkmale {
            staerke_position: position.as_deref().and_then(StaerkePosition::parse),
            beendet,
        })
        .collect();
    let KraefteZaehler { personal, staerke } = count_kraefte(&merkmale);
    Ok(LagemonitorKraefte {
        einheiten,
        personal,
        staerke,
    })
}

/// Nicht aufgelöste UHS mit Belegung, Plätzen und Kräften als Zahl.
async fn load_uhs(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<LagemonitorUhs>, AppError> {
    let zeilen: Vec<(
        i64,
        String,
        String,
        String,
        Option<f64>,
        Option<f64>,
        i64,
        i64,
    )> = sqlx::query_as(
        "SELECT u.id, u.bezeichnung, u.typ, u.status, u.lat, u.lon, \
               (SELECT COUNT(*) FROM uhs_platz pl \
                 WHERE pl.uhs_id = u.id AND pl.storniert_at IS NULL \
                   AND pl.typ <> 'wartebereich'), \
               (SELECT COUNT(*) FROM einsatz_personal ep \
                 WHERE ep.uhs_id = u.id AND ep.beendet_at IS NULL) \
             FROM uhs u \
             WHERE u.einsatz_id = ? AND u.storniert_at IS NULL AND u.status <> 'aufgeloest' \
             ORDER BY u.bezeichnung COLLATE NOCASE, u.id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let personen = load_uhs_personen(pool, einsatz_id).await?;
    let mut uhs = Vec::with_capacity(zeilen.len());
    for (id, bezeichnung, typ, status, lat, lon, plaetze, kraefte) in zeilen {
        let UhsBelegungZaehler { belegt, wartend } =
            count_uhs_belegung(personen.get(&id).into_iter().flatten());
        uhs.push(LagemonitorUhs {
            id,
            bezeichnung,
            typ: UhsTyp::parse(&typ).ok_or_else(|| AppError::Internal(format!("UHS-Typ {typ}")))?,
            status: UhsStatus::parse(&status)
                .ok_or_else(|| AppError::Internal(format!("UHS-Status {status}")))?,
            lat,
            lon,
            belegt,
            plaetze,
            wartend,
            kraefte,
        });
    }
    Ok(uhs)
}

/// Die Personen je UHS mit dem Typ ihres Platzes, für [`count_uhs_belegung`].
async fn load_uhs_personen(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, Vec<UhsBelegungMerkmale>>, AppError> {
    let zeilen: Vec<(i64, Option<String>)> = sqlx::query_as(
        "SELECT p.aktuelle_uhs_id, pl.typ \
             FROM einsatz_person p \
             LEFT JOIN uhs_platz pl ON pl.id = p.aktueller_platz_id AND pl.storniert_at IS NULL \
             WHERE p.einsatz_id = ? AND p.aktuelle_uhs_id IS NOT NULL \
               AND p.storniert_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut je_uhs: HashMap<i64, Vec<UhsBelegungMerkmale>> = HashMap::new();
    for (uhs_id, platz_typ) in zeilen {
        let platz_typ = platz_typ
            .map(|t| PlatzTyp::parse(&t).ok_or_else(|| AppError::Internal(format!("Platztyp {t}"))))
            .transpose()?;
        je_uhs.entry(uhs_id).or_default().push(UhsBelegungMerkmale {
            platz_typ,
            storniert: false,
        });
    }
    Ok(je_uhs)
}

/// Gefahrenzonen für die Monitorkarte.
async fn load_zonen(pool: &SqlitePool, einsatz_id: i64) -> Result<Vec<LagemonitorZone>, AppError> {
    // Gefahrenzonen wie beim Abschnittsgerät (`routes/lage_zone.rs`, `liste`): einsatzweit, ohne
    // Bezirke und Skizzen. Das Gebiet einer Gefahrengebiet-Zone kommt aus der Gebietsliste (eine
    // Rang-Regel für die Warnstufe); deren Name der bestätigenden Person bleibt hier liegen.
    let zonen_roh: Vec<(i64, String, String, Option<i64>)> = sqlx::query_as(
        "SELECT id, typ, geometrie, gefahrengebiet_id FROM lage_zone \
         WHERE einsatz_id = ? ORDER BY id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let gebiete = crate::gefahr::repo::gebiete_liste(pool, einsatz_id).await?;
    let mut zonen = Vec::new();
    for (id, typ, geometrie, gebiet_id) in zonen_roh {
        let typ = LageZoneTyp::parse(&typ)
            .ok_or_else(|| AppError::Internal(format!("Zonentyp {typ}")))?;
        if !typ.ist_gefahrenzone() {
            continue;
        }
        let gebiet = gebiet_id
            .filter(|_| typ == LageZoneTyp::Gefahrengebiet)
            .and_then(|gid| gebiete.iter().find(|g| g.id == gid))
            .map(|g| LagemonitorGefahrengebiet {
                bezeichnung: g.label.clone(),
                warnstufe: g.hoechste_warnstufe,
                bestaetigt: g.beurteilt_at.is_some(),
            });
        zonen.push(LagemonitorZone {
            id,
            typ,
            geometrie,
            gebiet,
        });
    }
    Ok(zonen)
}

// ---------------------------------------------------------------------------------------------
// Lagekarte und Lagemeldung für Abrufe von außen (Lagebild für Externe, `GET /api/v1/situation`)
// ---------------------------------------------------------------------------------------------

/// `?karte=`, mit dem das Lagebild für Externe die Karte abbestellt.
pub const KARTE_AUS: &str = "aus";

/// Abfrage des Lagebilds für Externe.
#[derive(Debug, Deserialize)]
pub struct LageQuery {
    /// `aus` oder die Fassung der Karte, die die Anzeige schon hat.
    pub karte: Option<String>,
}

/// Eine UHS in Zahlen.
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorUhsZahl {
    pub id: i64,
    pub bezeichnung: String,
    pub typ: UhsTyp,
    pub status: UhsStatus,
    /// Personen auf einem Platz, ohne Wartebereich.
    pub belegt: i64,
    /// Plätze ohne Wartebereich.
    pub plaetze: i64,
    /// Personen in dieser UHS ohne Platz oder im Wartebereich.
    pub wartend: i64,
    /// Stärke der zugeordneten Kräfte.
    pub kraefte: i64,
}

/// Die Lagemeldung für die Anzeige.
#[derive(Debug, Serialize, ToSchema)]
pub struct LagemonitorLagemeldung {
    pub text: String,
    /// Freigabe des Lageberichts (UTC, SQLite-Format).
    pub freigegeben_at: String,
}

/// Fassung einer Karte: die ersten 16 Hex-Zeichen des SHA-256 ihrer Serialisierung.
pub fn karte_etag<T: Serialize>(karte: &T) -> String {
    let text = serde_json::to_string(karte).expect("Karte ist serialisierbar");
    crate::anhang::repo::sha256_hex(text.as_bytes())[..16].to_string()
}

/// Eine gespeicherte GeoJSON-Geometrie; ein Feature wird auf seine Geometrie zurückgeführt, und
/// die Geometrie auf [`sanitize_geometrie`]. Kaputtes bleibt weg, statt die ganze Antwort
/// scheitern zu lassen.
fn geometrie(roh: &str) -> Option<Value> {
    let wert: Value = serde_json::from_str(roh).ok()?;
    match wert.get("type").and_then(Value::as_str) {
        Some("Feature") => sanitize_geometrie(wert.get("geometry")?),
        _ => sanitize_geometrie(&wert),
    }
}

/// Führt eine gespeicherte GeoJSON-Geometrie auf `type` und `coordinates` zurück (bei einer
/// `GeometryCollection` auf `type` und `geometries`). Die Zonen- und Abschnittsrouten speichern
/// den gesendeten Text; ein Zusatzschlüssel darin (etwa eine Notiz) ginge sonst mit hinaus, ins
/// Lagebild für Externe wie in die öffentliche API (LLH-1638, LLH-1867). Unbekanntes bleibt weg.
fn sanitize_geometrie(roh: &Value) -> Option<Value> {
    let typ = roh.get("type")?.as_str()?;
    match typ {
        "Point" | "MultiPoint" | "LineString" | "MultiLineString" | "Polygon" | "MultiPolygon" => {
            let coordinates = roh.get("coordinates")?;
            is_zahlenfeld(coordinates).then(|| json!({ "type": typ, "coordinates": coordinates }))
        }
        "GeometryCollection" => {
            let geometries: Vec<Value> = roh
                .get("geometries")?
                .as_array()?
                .iter()
                .filter_map(sanitize_geometrie)
                .collect();
            Some(json!({ "type": typ, "geometries": geometries }))
        }
        _ => None,
    }
}

/// Besteht der Wert nur aus Zahlen und Listen davon? So tragen Koordinaten keinen Text.
fn is_zahlenfeld(wert: &Value) -> bool {
    match wert {
        Value::Number(_) => true,
        Value::Array(teile) => teile.iter().all(is_zahlenfeld),
        _ => false,
    }
}

fn punkt(lat: f64, lon: f64) -> Value {
    json!({ "type": "Point", "coordinates": [lon, lat] })
}

/// Ein Feature der Lagekarte in getypter Form (LLH-1638, design.md D7). Jeder Abruf von außen
/// serialisiert daraus seine eigene Fassung: das Lagebild für Externe über [`karte_json`], die
/// öffentliche API über `public_api::lage`. Ein Feld, das hier dazukommt, erscheint dort erst,
/// wenn jemand es ausdrücklich aufnimmt.
#[derive(Debug, Clone, PartialEq)]
pub struct KartenFeature {
    /// GeoJSON-Geometrie, aus [`load_karten_features`] nur mit `type` und `coordinates` (bzw.
    /// `geometries`), siehe [`sanitize_geometrie`].
    pub geometrie: Value,
    pub art: KartenFeatureArt,
}

/// Was ein [`KartenFeature`] zeigt. Ohne Freitext: keine Notiz, keine Beschriftung.
#[derive(Debug, Clone, PartialEq)]
pub enum KartenFeatureArt {
    /// Die Koordinate des Einsatzorts, nicht seine Adresse.
    Einsatzort,
    /// Gefahrenzone (Gefahrengebiet, Absperrung, Sperrgebiet).
    Zone { id: i64, typ: LageZoneTyp },
    /// Fläche eines Einsatzabschnitts.
    Abschnitt {
        id: i64,
        bezeichnung: String,
        kurzbezeichnung: Option<String>,
    },
    /// Verortete Unfallhilfsstelle mit Belegung.
    Uhs {
        id: i64,
        bezeichnung: String,
        typ: UhsTyp,
        belegt: i64,
        plaetze: i64,
        wartend: i64,
    },
    /// Einsatzweites freies Zeichen, nur mit seiner Zeichenbeschreibung.
    Zeichen { id: i64, zeichen_spec: String },
}

/// Die Features der Lagekarte: Einsatzort, Gefahrenzonen, Abschnittsflächen, UHS und die
/// einsatzweiten freien Zeichen. Freie Zeichen nur mit ihrer Zeichenbeschreibung, ohne
/// Beschriftung (Freitext); Zeichen einer Kartenansicht gehören zu dieser Ansicht und bleiben weg.
pub async fn load_karten_features(
    pool: &SqlitePool,
    kopf: &crate::einsatz::Einsatz,
    verdichtet: &LagemonitorAnzeige,
) -> Result<Vec<KartenFeature>, AppError> {
    let mut features = Vec::new();
    if let (Some(lat), Some(lon)) = (kopf.einsatzort_lat, kopf.einsatzort_lon) {
        features.push(KartenFeature {
            geometrie: punkt(lat, lon),
            art: KartenFeatureArt::Einsatzort,
        });
    }
    for zone in &verdichtet.zonen {
        if let Some(g) = geometrie(&zone.geometrie) {
            features.push(KartenFeature {
                geometrie: g,
                art: KartenFeatureArt::Zone {
                    id: zone.id,
                    typ: zone.typ,
                },
            });
        }
    }
    for abschnitt in &verdichtet.abschnitte {
        if let Some(g) = geometrie(&abschnitt.flaeche_geojson) {
            features.push(KartenFeature {
                geometrie: g,
                art: KartenFeatureArt::Abschnitt {
                    id: abschnitt.id,
                    bezeichnung: abschnitt.bezeichnung.clone(),
                    kurzbezeichnung: abschnitt.kurzbezeichnung.clone(),
                },
            });
        }
    }
    for uhs in &verdichtet.uhs {
        if let (Some(lat), Some(lon)) = (uhs.lat, uhs.lon) {
            features.push(KartenFeature {
                geometrie: punkt(lat, lon),
                art: KartenFeatureArt::Uhs {
                    id: uhs.id,
                    bezeichnung: uhs.bezeichnung.clone(),
                    typ: uhs.typ,
                    belegt: uhs.belegt,
                    plaetze: uhs.plaetze,
                    wartend: uhs.wartend,
                },
            });
        }
    }
    for z in load_freie_zeichen(pool, kopf.id).await? {
        features.push(KartenFeature {
            geometrie: punkt(z.lat, z.lon),
            art: KartenFeatureArt::Zeichen {
                id: z.id,
                zeichen_spec: z.zeichen_spec,
            },
        });
    }
    Ok(features)
}

/// Die einsatzweiten freien Zeichen (ohne Kartenansicht), ohne Beschriftung: eine Abfrage für die
/// Karte des Lagebilds ([`load_karten_features`]) und den Block `zeichen` des Lagemonitors.
pub async fn load_freie_zeichen(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<LagemonitorZeichen>, AppError> {
    let zeilen: Vec<(i64, f64, f64, String)> = sqlx::query_as(
        "SELECT id, lat, lon, zeichen_spec FROM freies_zeichen \
         WHERE einsatz_id = ? AND ansicht_id IS NULL ORDER BY id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .map(|(id, lat, lon, zeichen_spec)| LagemonitorZeichen {
            id,
            lat,
            lon,
            zeichen_spec,
        })
        .collect())
}

/// Die Karte als GeoJSON-FeatureCollection in der Form des Lagebilds für Externe (D5 von
/// LLH-1484): `properties.kind` nennt die Art, `typ` die Zonen- oder UHS-Art. Die Form ist
/// festgehalten (`karte_des_lagebilds_bleibt_byte_fuer_byte`), weil `karte_etag` an ihr hängt.
pub fn karte_json(features: &[KartenFeature]) -> Value {
    let features: Vec<Value> = features
        .iter()
        .map(|f| {
            let properties = match &f.art {
                KartenFeatureArt::Einsatzort => json!({ "kind": "einsatzort" }),
                KartenFeatureArt::Zone { id, typ } => {
                    json!({ "kind": "zone", "id": id, "typ": typ })
                }
                KartenFeatureArt::Abschnitt {
                    id,
                    bezeichnung,
                    kurzbezeichnung,
                } => json!({
                    "kind": "abschnitt",
                    "id": id,
                    "bezeichnung": bezeichnung,
                    "kurzbezeichnung": kurzbezeichnung,
                }),
                KartenFeatureArt::Uhs {
                    id,
                    bezeichnung,
                    typ,
                    belegt,
                    plaetze,
                    wartend,
                } => json!({
                    "kind": "uhs",
                    "id": id,
                    "bezeichnung": bezeichnung,
                    "typ": typ,
                    "belegt": belegt,
                    "plaetze": plaetze,
                    "wartend": wartend,
                }),
                KartenFeatureArt::Zeichen { id, zeichen_spec } => {
                    json!({ "kind": "zeichen", "id": id, "zeichen_spec": zeichen_spec })
                }
            };
            json!({ "type": "Feature", "geometry": f.geometrie, "properties": properties })
        })
        .collect();
    json!({ "type": "FeatureCollection", "features": features })
}

/// Die Lagekarte des Lagebilds für Externe: [`load_karten_features`] in der Form von
/// [`karte_json`].
pub async fn build_karte(
    pool: &SqlitePool,
    kopf: &crate::einsatz::Einsatz,
    verdichtet: &LagemonitorAnzeige,
) -> Result<Value, AppError> {
    Ok(karte_json(
        &load_karten_features(pool, kopf, verdichtet).await?,
    ))
}

/// Abschnitt `zusammenfassung` des jüngsten freigegebenen Lageberichts der Vorlage
/// `lagebericht` (D6 von LLH-1484). Leer oder geschwärzt: `None`.
pub async fn lagemeldung(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Option<LagemonitorLagemeldung>, AppError> {
    let zeile: Option<(String, Option<String>)> = sqlx::query_as(
        "SELECT abschnitte, freigegeben_at FROM lagebericht \
         WHERE einsatz_id = ? AND status = 'freigegeben' AND vorlage = 'lagebericht' \
         ORDER BY freigegeben_at DESC, id DESC LIMIT 1",
    )
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?;
    let Some((abschnitte, Some(freigegeben_at))) = zeile else {
        return Ok(None);
    };
    #[derive(Deserialize)]
    struct Abschnitt {
        schluessel: String,
        text: String,
    }
    let abschnitte: Vec<Abschnitt> = serde_json::from_str(&abschnitte).unwrap_or_default();
    Ok(abschnitte
        .into_iter()
        .find(|a| a.schluessel == "zusammenfassung")
        .map(|a| a.text.trim().to_string())
        .filter(|t| !t.is_empty())
        .map(|text| LagemonitorLagemeldung {
            text,
            freigegeben_at,
        }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::person::Versorgung;

    fn zeile(
        status: PersonStatus,
        art: Option<VerbleibArt>,
        verbleib_status: Option<VerbleibStatus>,
        letzte_stunde: bool,
    ) -> SanitaetsdienstZeile {
        SanitaetsdienstZeile {
            status,
            art,
            verbleib_status,
            versorgung: versorgung_von(status, art, verbleib_status, None),
            letzte_stunde,
        }
    }

    #[test]
    fn sanitaetsdienst_zaehlt_wie_das_lagebild() {
        use PersonStatus::*;
        let z = zaehle_sanitaetsdienst([
            // offen, frisch
            zeile(Betroffen, None, None, true),
            // entlassen: Kontakt, aber nicht mehr in Versorgung
            zeile(Erfasst, Some(VerbleibArt::Entlassung), None, false),
            // Transport übergeben: Transport, abgeschlossen
            zeile(
                Betroffen,
                Some(VerbleibArt::Transport),
                Some(VerbleibStatus::Uebergeben),
                true,
            ),
            // nur angemeldet: kein Transport, noch in Versorgung
            zeile(
                Betroffen,
                Some(VerbleibArt::Transport),
                Some(VerbleibStatus::Angemeldet),
                false,
            ),
            // vermisst: kein Kontakt
            zeile(Vermisst, None, None, true),
            // abgemeldet: Kontakt, nicht angetroffen
            zeile(Abgemeldet, None, None, false),
        ]);
        assert_eq!(
            z,
            LagemonitorSanitaetsdienst {
                kontakte: 5,
                kontakte_letzte_stunde: 2,
                in_versorgung: 2,
                transporte: 1,
            }
        );
        assert_eq!(
            zeile(Betroffen, None, None, false).versorgung,
            Versorgung::Offen
        );
    }

    /// Ein Einsatz mit Einsatzort und einem freien Zeichen, dazu eine Verdichtung mit Zone,
    /// Abschnitt und verorteter UHS: jede Art von Karten-Feature einmal.
    async fn karten_fall() -> (SqlitePool, crate::einsatz::Einsatz, LagemonitorAnzeige) {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let einsatz_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung, einsatzort_lat, einsatzort_lon) \
             VALUES (1, 'Lage', 52.1, 9.3) RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO freies_zeichen (id, einsatz_id, lat, lon, zeichen_spec) \
             VALUES (7, ?, 50.2, 8.7, '{\"v\":1}')",
        )
        .bind(einsatz_id)
        .execute(&pool)
        .await
        .unwrap();
        let kopf = crate::einsatz::repo::laden(&pool, einsatz_id)
            .await
            .unwrap();
        let polygon = r#"{"type":"Polygon","coordinates":[[[9,52],[9.1,52],[9,52.1],[9,52]]]}"#;
        let verdichtet = LagemonitorAnzeige {
            stand_at: "2026-11-12 19:00:00".into(),
            betroffene: LagemonitorBetroffene::default(),
            kraefte: LagemonitorKraefte {
                einheiten: 0,
                personal: 0,
                staerke: Staerke::neu(0, 0, 0),
            },
            uhs: vec![
                LagemonitorUhs {
                    id: 5,
                    bezeichnung: "BHP Nord".into(),
                    typ: UhsTyp::Behandlungsplatz,
                    status: UhsStatus::Aktiv,
                    lat: Some(52.11),
                    lon: Some(9.31),
                    belegt: 3,
                    plaetze: 10,
                    wartend: 2,
                    kraefte: 4,
                },
                // Ohne Koordinate: steht in der Liste, nicht in der Karte.
                LagemonitorUhs {
                    id: 6,
                    bezeichnung: "PA Süd".into(),
                    typ: UhsTyp::Patientenablage,
                    status: UhsStatus::Geplant,
                    lat: None,
                    lon: None,
                    belegt: 0,
                    plaetze: 0,
                    wartend: 0,
                    kraefte: 0,
                },
            ],
            zonen: vec![LagemonitorZone {
                id: 3,
                typ: LageZoneTyp::Absperrbereich,
                geometrie: format!(
                    r#"{{"type":"Feature","properties":{{}},"geometry":{polygon}}}"#
                ),
                gebiet: None,
            }],
            abschnitte: vec![
                LagemonitorAbschnitt {
                    id: 4,
                    bezeichnung: "Abschnitt Nord".into(),
                    kurzbezeichnung: None,
                    flaeche_geojson: polygon.into(),
                },
                // Kaputte Fläche bleibt weg, statt die Karte scheitern zu lassen.
                LagemonitorAbschnitt {
                    id: 8,
                    bezeichnung: "Abschnitt Süd".into(),
                    kurzbezeichnung: Some("EA-S".into()),
                    flaeche_geojson: "kein json".into(),
                },
            ],
            sofortmeldungen_offen: 0,
            programm: Vec::new(),
            sanitaetsdienst: None,
            alarm: None,
            ausgeblendet: Vec::new(),
            drohne: None,
            zeichen: None,
        };
        (pool, kopf, verdichtet)
    }

    /// Die Karte des Lagebilds für Externe, Byte für Byte (LLH-1638, design.md D7): der Umzug des
    /// Kartenbaus auf getypte Features darf weder Inhalt noch `karte_etag` ändern.
    const KARTE_LAGEBILD: &str = r##"{"features":[{"geometry":{"coordinates":[9.3,52.1],"type":"Point"},"properties":{"kind":"einsatzort"},"type":"Feature"},{"geometry":{"coordinates":[[[9,52],[9.1,52],[9,52.1],[9,52]]],"type":"Polygon"},"properties":{"id":3,"kind":"zone","typ":"absperrbereich"},"type":"Feature"},{"geometry":{"coordinates":[[[9,52],[9.1,52],[9,52.1],[9,52]]],"type":"Polygon"},"properties":{"bezeichnung":"Abschnitt Nord","id":4,"kind":"abschnitt","kurzbezeichnung":null},"type":"Feature"},{"geometry":{"coordinates":[9.31,52.11],"type":"Point"},"properties":{"belegt":3,"bezeichnung":"BHP Nord","id":5,"kind":"uhs","plaetze":10,"typ":"behandlungsplatz","wartend":2},"type":"Feature"},{"geometry":{"coordinates":[8.7,50.2],"type":"Point"},"properties":{"id":7,"kind":"zeichen","zeichen_spec":"{\"v\":1}"},"type":"Feature"}],"type":"FeatureCollection"}"##;

    #[tokio::test]
    async fn karte_des_lagebilds_bleibt_byte_fuer_byte() {
        let (pool, kopf, verdichtet) = karten_fall().await;
        let karte = build_karte(&pool, &kopf, &verdichtet).await.unwrap();
        assert_eq!(serde_json::to_string(&karte).unwrap(), KARTE_LAGEBILD);
    }

    /// Gespeicherte Geometrien sind der Text des Aufrufers (LLH-1867): ein Zusatzschlüssel in
    /// einer Zone oder Abschnittsfläche, auch in der Geometrie eines Features, geht nicht in die
    /// Karte des Lagebilds für Externe. Sie ist Byte für Byte die Karte ohne Zusatzschlüssel.
    #[tokio::test]
    async fn karte_traegt_keine_zusatzschluessel_einer_geometrie() {
        let (pool, kopf, mut verdichtet) = karten_fall().await;
        let ring = "[[[9,52],[9.1,52],[9,52.1],[9,52]]]";
        verdichtet.zonen[0].geometrie = format!(
            r#"{{"type":"Feature","properties":{{"notiz":"Muster"}},"geometry":{{"type":"Polygon","coordinates":{ring},"notiz":"Herr Muster gestürzt"}}}}"#
        );
        verdichtet.abschnitte[0].flaeche_geojson = format!(
            r#"{{"type":"Polygon","coordinates":{ring},"bbox":[9,52,9.1,52.1],"properties":{{"name":"Muster"}}}}"#
        );
        let karte = build_karte(&pool, &kopf, &verdichtet).await.unwrap();
        assert_eq!(serde_json::to_string(&karte).unwrap(), KARTE_LAGEBILD);
    }

    #[tokio::test]
    async fn karten_features_tragen_jede_art_einmal() {
        let (pool, kopf, verdichtet) = karten_fall().await;
        let features = load_karten_features(&pool, &kopf, &verdichtet)
            .await
            .unwrap();
        let arten: Vec<&str> = features
            .iter()
            .map(|f| match f.art {
                KartenFeatureArt::Einsatzort => "einsatzort",
                KartenFeatureArt::Zone { .. } => "zone",
                KartenFeatureArt::Abschnitt { .. } => "abschnitt",
                KartenFeatureArt::Uhs { .. } => "uhs",
                KartenFeatureArt::Zeichen { .. } => "zeichen",
            })
            .collect();
        // Die UHS ohne Koordinate und der Abschnitt mit kaputter Fläche fehlen.
        assert_eq!(arten, ["einsatzort", "zone", "abschnitt", "uhs", "zeichen"]);
    }

    #[test]
    fn geometrie_nimmt_feature_und_geometrie_und_verwirft_kaputtes() {
        let g = r#"{"type":"Polygon","coordinates":[[[10,52],[10.1,52],[10,52.1],[10,52]]]}"#;
        assert_eq!(geometrie(g).unwrap()["type"], "Polygon");
        let f = format!(r#"{{"type":"Feature","properties":{{}},"geometry":{g}}}"#);
        assert_eq!(geometrie(&f).unwrap()["type"], "Polygon");
        assert!(geometrie("kein json").is_none());
        assert!(geometrie("{}").is_none());
    }

    /// Nur `type` und Koordinaten gehen hinaus, kein Zusatzschlüssel und kein Text an Stelle
    /// einer Zahl (LLH-1638, LLH-1867).
    #[test]
    fn geometrie_traegt_nur_typ_und_koordinaten() {
        let polygon = json!([[[9.0, 52.0], [9.1, 52.0], [9.0, 52.1], [9.0, 52.0]]]);
        let roh = json!({
            "type": "Polygon",
            "coordinates": polygon,
            "notiz": "Herr Muster gestürzt",
            "properties": { "name": "Muster" },
        });
        let sauber = json!({ "type": "Polygon", "coordinates": polygon });
        assert_eq!(sanitize_geometrie(&roh), Some(sauber.clone()));
        let feature =
            json!({ "type": "Feature", "properties": { "notiz": "Muster" }, "geometry": roh });
        assert_eq!(geometrie(&feature.to_string()), Some(sauber.clone()));
        let sammlung = json!({
            "type": "GeometryCollection",
            "titel": "Muster",
            "geometries": [roh, { "type": "Unbekannt", "coordinates": [1, 2] }],
        });
        assert_eq!(
            sanitize_geometrie(&sammlung),
            Some(json!({ "type": "GeometryCollection", "geometries": [sauber] }))
        );
        // Text an Stelle einer Koordinate, ein verschachteltes Feature, ein unbekannter oder gar
        // kein Typ: bleibt weg.
        assert_eq!(
            sanitize_geometrie(&json!({ "type": "Point", "coordinates": [9.0, "Muster"] })),
            None
        );
        assert_eq!(
            sanitize_geometrie(&json!({ "type": "Feature", "geometry": roh })),
            None
        );
        assert_eq!(
            sanitize_geometrie(&json!({ "type": "Kreis", "coordinates": [9.0, 52.0] })),
            None
        );
        assert_eq!(
            sanitize_geometrie(&json!({ "coordinates": [9.0, 52.0] })),
            None
        );
    }

    #[test]
    fn karte_etag_haengt_am_inhalt() {
        let a = json!({"type": "FeatureCollection", "features": []});
        let b = json!({"type": "FeatureCollection", "features": [{"x": 1}]});
        assert_eq!(karte_etag(&a), karte_etag(&a));
        assert_ne!(karte_etag(&a), karte_etag(&b));
        assert_eq!(karte_etag(&a).len(), 16);
    }

    /// LLH-1964, Review: jede Quelle hängt an genau den Modulen, die `useAlarmZeile` für sie prüft.
    /// Je Modul einzeln ausgeblendet, damit eine vertauschte Zuordnung auffällt.
    #[test]
    fn jede_alarmquelle_haengt_an_ihren_modulen() {
        use std::collections::HashSet;
        let erwartet: [(&str, &[AlarmQuelle]); 11] = [
            (
                "meldungen",
                &[AlarmQuelle::Meldungen, AlarmQuelle::Rueckmeldung],
            ),
            ("auftraege", &[AlarmQuelle::Auftraege]),
            ("erinnerungen", &[AlarmQuelle::Erinnerungen]),
            ("nachforderungen", &[AlarmQuelle::Nachforderungen]),
            ("personen", &[AlarmQuelle::Vermisst]),
            ("einsatzabschnitte", &[AlarmQuelle::Kritisch]),
            (
                "einheiten",
                &[
                    AlarmQuelle::Rueckmeldung,
                    AlarmQuelle::Ausfall,
                    AlarmQuelle::Dienst,
                ],
            ),
            // Mittel-Listen gehen leer in den Ausfall, blenden aber keine Quelle aus.
            ("personal", &[]),
            ("fahrzeuge", &[]),
            ("material", &[]),
            ("etb", &[]),
        ];
        for (modul, quellen) in erwartet {
            assert!(
                crate::einsatz::modul::MODUL_KEYS.contains(&modul),
                "{modul} ist kein Modul-Key"
            );
            let aus = HashSet::from([modul]);
            let ist: Vec<AlarmQuelle> = AlarmQuelle::ALL
                .into_iter()
                .filter(|q| q.is_ausgeblendet(&aus))
                .collect();
            assert_eq!(ist, quellen, "{modul} ausgeblendet");
        }
    }
}
