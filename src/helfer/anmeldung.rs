//! Anmelden einer Helfer-App (Spec `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`,
//! „Ablauf“, Schritte 2–3, und „Server“): Zielliste vor dem Einlösen, Prüfung des Ziels und der
//! eigene Zustand der Helfer-Kopplung (`GET /api/devices/me`).
//!
//! Vor der Bestätigung sieht das Gerät nur Namen und Rufnamen von Einheiten und Fahrzeugen des
//! Einsatzes, keine Personen und keine Lage.

use super::{HelferPerson, HelferStatus, HelferZiel, HelferZielArt};
use crate::error::AppError;
use crate::geraet::repo::{
    self as geraet_repo, HelferAngelegt, HelferZielSpalte, NeueHelferKopplung,
};
use crate::org::einstellungen::OrtungFreigabe;
use crate::wire_enum::wire_enum;
use axum::response::Response;
use serde::{Deserialize, Serialize};
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// Längster Anzeigename in Zeichen (wie die Gerätebezeichnung).
pub const ANZEIGENAME_MAX: usize = crate::geraet::BEZEICHNUNG_MAX;

/// Höchstens so viele Qualifikationen trägt ein Profil (Spec Helfer-App eigenes Handy, „Profil“).
pub const QUALIFIKATIONEN_MAX: usize = 10;

/// Längstes Label einer Qualifikation in Zeichen.
pub const QUALIFIKATION_MAX: usize = 60;

/// Längste Telefonnummer in Zeichen.
pub const TELEFON_MAX: usize = 30;

/// Trenner der Qualifikationen in `geraet_kopplung.qualifikationen`; kein Label enthält ihn.
pub const QUALIFIKATIONEN_TRENNER: char = ',';

wire_enum! {
    /// Warum eine Helfer-Kopplung endet. Jedes Ende ist für das Gerät 401, auch die Ablehnung:
    /// sie löscht die Sitzungen (`routes::helfer::ablehnen`). Die App nennt den Grund aus der
    /// letzten bekannten Antwort selbst; `rejected` liefert `GET /api/devices/me` nur für eine
    /// abgelehnte Kopplung, die noch eine Sitzung hätte.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum HelferEndeGrund {
        /// Der Einsatz ist beendet. Steht in `geraet_kopplung.ende_grund`, wenn der Abgleich die
        /// Kopplung am abgeschlossenen Spiegel widerruft (`geraet::repo::widerrufe_am_spiegel`).
        EinsatzBeendet => "incident_closed",
        /// Die Leitung hat die Kopplung widerrufen.
        Widerrufen => "revoked",
        /// Die Kopplung ist abgelaufen.
        Abgelaufen => "expired",
        /// Die Leitung hat die Anmeldung abgelehnt.
        Abgelehnt => "rejected",
        /// Die Kraft hat sich abgemeldet.
        Abgemeldet => "signed_out",
        /// Die Führung des Einsatzes ist gewechselt (LLH-2392); steht in
        /// `geraet_kopplung.ende_grund` (CHECK in Migration 0417), wie `incident_closed`.
        LeadChanged => "lead_changed",
    }
}

/// Ziel, wie es die App beim Anmelden und beim Ändern schickt.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct ZielEingabe {
    pub kind: HelferZielArt,
    pub id: i64,
}

impl ZielEingabe {
    /// Die Spalte, die dieses Ziel in `geraet_kopplung` belegt; ungeprüft gegen den Einsatz.
    pub fn spalte(self) -> HelferZielSpalte {
        match self.kind {
            HelferZielArt::Einheit => HelferZielSpalte::Einheit(self.id),
            HelferZielArt::Fahrzeug => HelferZielSpalte::Fahrzeug(self.id),
        }
    }
}

/// Der Einsatz einer Helfer-Kopplung, nur Kennung und Bezeichnung.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct HelferEinsatz {
    pub id: i64,
    pub name: String,
}

/// Der eigene Zustand einer Helfer-Kopplung (`GET /api/devices/me`, Antwort auf das Einlösen).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct HelferZustand {
    /// `beendet` kommt hier nicht vor: nach dem Ende ist die Sitzung ungültig (401).
    pub state: HelferStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<HelferEndeGrund>,
    pub incident: HelferEinsatz,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<HelferZiel>,
    /// Die Person, die die Leitung zugeordnet hat; fehlt vor der Bestätigung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub person: Option<HelferPerson>,
    /// Das Gerät schreibt die Position seines Ziels.
    pub is_tracker: bool,
    /// Die Kraft hat bei der Anmeldung „Mich orten lassen“ gewählt (`ortung_gewuenscht`).
    /// Ohne startet die App keinen Ortungsdienst, auch nicht nach einem Neustart; Sendungen
    /// wären 403 `tracking_not_requested`.
    pub tracking_requested: bool,
    pub paused: bool,
    /// Ablauf der Kopplung (UTC, `%Y-%m-%d %H:%M:%S`).
    pub expires_at: String,
    /// Uhrzeit des Servers in derselben Form, für Restzeiten auf dem Gerät.
    pub server_time: String,
    /// Die Kopplung ist an die Instanz vermittelt, die den Einsatz führt (LLH-2392): diese
    /// Instanz ist nur die Heimat des Geräts.
    pub relayed: bool,
    /// Die führende Instanz hat sich in den letzten
    /// [`ERREICHBAR_SEKUNDEN`](crate::helfer::geraet::ERREICHBAR_SEKUNDEN) gemeldet; sonst zeigt
    /// die App, dass die Anmeldung zugestellt wird, sobald sie sich meldet. Ohne Vermittlung
    /// immer `true`.
    pub reachable: bool,
}

/// Ein wählbares Ziel vor dem Einlösen.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct HelferZielOption {
    pub kind: HelferZielArt,
    pub id: i64,
    /// Name der Einheit bzw. Funkrufname des Fahrzeugs.
    pub name: String,
    /// Eigener Funkrufname der Einheit; fehlt beim Fahrzeug (der Name ist sein Rufname).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub call_sign: Option<String>,
    /// Taktisches Zeichen: Fachaufgabe (`tz_fachaufgabe`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sign_function: Option<String>,
    /// Taktisches Zeichen: Organisation (`tz_organisation`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sign_organization: Option<String>,
}

/// Antwort von `POST /api/devices/helpers/targets` und von
/// `GET /api/helper-devices/me/incidents/{id}/targets`: Einheiten und Fahrzeuge des Einsatzes,
/// ohne Personen, dazu die Ortung der Organisation.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct HelferZielliste {
    pub targets: Vec<HelferZielOption>,
    /// „Ortung im Einsatz“ der Organisation; aus, blendet die App das Häkchen „Mich orten
    /// lassen“ aus.
    pub tracking_allowed: bool,
    /// Ob die Organisation „Auch Personen orten“ erlaubt; sonst blendet die App das Häkchen aus.
    /// Ohne „Ortung im Einsatz“ immer `false`.
    pub person_tracking_allowed: bool,
}

/// Zeichen, die in Namen und Profilfeldern nichts zu suchen haben, die die Leitung liest
/// (Anzeigename, Qualifikationen, Telefon, Name und Gerätename eines Helfergeräts; LLH-2193,
/// GER-02): Steuerzeichen samt Zeilenumbruch und Tabulator, Zeilen- und Absatztrenner, die
/// unsichtbaren Formatzeichen (Unicode-Kategorie Cf: Richtungswechsel, Nullbreiten,
/// Bytereihenfolge, Tags), Variantenwähler und die Füllzeichen, die wie Leerraum aussehen, aber
/// keiner sind. Der Name steht in Übersicht, Karte und ETB; mit diesen Zeichen ließe er sich als
/// zweite Zeile, umgedrehter oder leer wirkender Text ausgeben. Anführungszeichen und Apostroph
/// bleiben erlaubt. Die eine Regel für alle diese Felder: [`check_text`] nutzt sie.
pub fn is_unzulaessig(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            // Formatzeichen (Cf)
            '\u{00AD}'
                | '\u{0600}'..='\u{0605}'
                | '\u{061C}'
                | '\u{06DD}'
                | '\u{070F}'
                | '\u{0890}'..='\u{0891}'
                | '\u{08E2}'
                | '\u{180E}'
                | '\u{200B}'..='\u{200F}'
                | '\u{2028}'..='\u{202E}'
                | '\u{2060}'..='\u{206F}'
                | '\u{FEFF}'
                | '\u{FFF9}'..='\u{FFFB}'
                | '\u{110BD}'
                | '\u{110CD}'
                | '\u{13430}'..='\u{1343F}'
                | '\u{1BCA0}'..='\u{1BCA3}'
                | '\u{1D173}'..='\u{1D17A}'
                | '\u{E0000}'..='\u{E007F}'
                // Kombinierendes Graphem-Verbindungszeichen und Variantenwähler
                | '\u{034F}'
                | '\u{180B}'..='\u{180D}'
                | '\u{180F}'
                | '\u{FE00}'..='\u{FE0F}'
                | '\u{E0100}'..='\u{E01EF}'
                // Füllzeichen, die leer aussehen
                | '\u{115F}'
                | '\u{1160}'
                | '\u{2800}'
                | '\u{3164}'
                | '\u{FFA0}'
        )
}

/// Ein Pflicht-Textfeld: getrimmt, nicht leer, höchstens `max` Zeichen, ohne Zeichen nach
/// [`is_unzulaessig`] (je 400).
pub fn check_text(wert: &str, feld: &str, max: usize) -> Result<String, AppError> {
    let w = crate::routes::support::pflicht_max(wert, feld, max)?;
    if w.chars().any(is_unzulaessig) {
        return Err(AppError::Validation(format!(
            "{feld} darf keine Zeilenumbrüche, Steuer- oder unsichtbaren Zeichen enthalten"
        )));
    }
    Ok(w)
}

/// Prüft den Anzeigenamen (400 leer, länger als [`ANZEIGENAME_MAX`] oder mit einem Zeichen nach
/// [`is_unzulaessig`]) und liefert ihn getrimmt.
pub fn check_anzeigename(name: &str) -> Result<String, AppError> {
    // Das Feld für sich: leer oder zu lang ist 400 (`src/AGENTS.md`, Statuscode-Konvention und
    // Eingabegrenzen).
    check_text(name, "Der Name", ANZEIGENAME_MAX)
}

/// Profil, wie die App es beim Beitreten und beim Einlösen schickt. Es liegt nur auf dem Handy;
/// der Server hält es allein an der Helfer-Kopplung (ADR-0153).
#[derive(Debug, Clone, Deserialize)]
pub struct ProfilEingabe {
    pub name: String,
    #[serde(default)]
    pub qualifications: Vec<String>,
    #[serde(default)]
    pub phone: Option<String>,
}

/// Geprüftes Profil in der Form der Spalten von `geraet_kopplung`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Profil {
    pub name: String,
    /// Labels durch [`QUALIFIKATIONEN_TRENNER`] getrennt; `None` ohne Qualifikation.
    pub qualifikationen: Option<String>,
    pub telefon: Option<String>,
}

/// Prüft ein Profil (je 400): Name wie [`check_anzeigename`]; höchstens
/// [`QUALIFIKATIONEN_MAX`] Qualifikationen, jede nicht leer, höchstens [`QUALIFIKATION_MAX`]
/// Zeichen, ohne Komma und Steuerzeichen; Telefon optional (leer = keins), höchstens
/// [`TELEFON_MAX`] Zeichen aus Ziffern, Leerzeichen, `+`, `/` und `-`, mit mindestens einer
/// Ziffer.
pub fn check_profil(p: ProfilEingabe) -> Result<Profil, AppError> {
    let name = check_anzeigename(&p.name)?;
    if p.qualifications.len() > QUALIFIKATIONEN_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {QUALIFIKATIONEN_MAX} Qualifikationen"
        )));
    }
    let mut labels = Vec::with_capacity(p.qualifications.len());
    for q in &p.qualifications {
        let label = check_text(q, "Eine Qualifikation", QUALIFIKATION_MAX)?;
        if label.contains(QUALIFIKATIONEN_TRENNER) {
            return Err(AppError::Validation(
                "Eine Qualifikation darf kein Komma enthalten".into(),
            ));
        }
        // Doppelte Labels einmal, in der Reihenfolge ihres ersten Auftretens.
        if !labels.contains(&label) {
            labels.push(label);
        }
    }
    let qualifikationen =
        (!labels.is_empty()).then(|| labels.join(&QUALIFIKATIONEN_TRENNER.to_string()));
    let telefon = match p.phone.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(t) => {
            if t.chars().count() > TELEFON_MAX {
                return Err(AppError::Validation(format!(
                    "Die Telefonnummer darf höchstens {TELEFON_MAX} Zeichen haben"
                )));
            }
            if !t
                .chars()
                .all(|c| c.is_ascii_digit() || matches!(c, ' ' | '+' | '/' | '-'))
                || !t.chars().any(|c| c.is_ascii_digit())
            {
                return Err(AppError::Validation(
                    "Die Telefonnummer darf nur Ziffern, Leerzeichen, +, / und - enthalten".into(),
                ));
            }
            Some(t.to_string())
        }
    };
    Ok(Profil {
        name,
        qualifikationen,
        telefon,
    })
}

/// Die Qualifikationen aus `geraet_kopplung.qualifikationen` als Liste; leer ohne.
pub fn qualifikationen_liste(gespeichert: Option<&str>) -> Vec<String> {
    gespeichert
        .map(|q| {
            q.split(QUALIFIKATIONEN_TRENNER)
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// Prüft ein Ziel gegen den Einsatz: eine nicht aufgelöste Einheit oder ein nicht beendetes
/// Fahrzeug dieses Einsatzes. Fehlt das Ziel → 400 (Pflichtfeld), gehört es nicht dazu → 422.
pub async fn check_ziel(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: Option<ZielEingabe>,
) -> Result<HelferZielSpalte, AppError> {
    let ziel = ziel.ok_or_else(|| {
        AppError::Validation("Bitte eine Einheit oder ein Fahrzeug wählen".into())
    })?;
    let sql = match ziel.kind {
        HelferZielArt::Einheit => {
            "SELECT EXISTS (SELECT 1 FROM einsatz_einheit \
             WHERE id = ? AND einsatz_id = ? AND aufgeloest_at IS NULL)"
        }
        HelferZielArt::Fahrzeug => {
            "SELECT EXISTS (SELECT 1 FROM einsatz_fahrzeug \
             WHERE id = ? AND einsatz_id = ? AND beendet_als IS NULL)"
        }
    };
    let spalte = ziel.spalte();
    let gibt_es: bool = sqlx::query_scalar(sql)
        .bind(ziel.id)
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
    if gibt_es {
        Ok(spalte)
    } else {
        Err(AppError::UnprocessableEntity(
            "Das Ziel gehört nicht zu diesem Einsatz".into(),
        ))
    }
}

/// Wie [`check_ziel`], aber das Ziel ist freiwillig (Beitreten aus der Liste: „Teilt mir die
/// Einsatzleitung zu“). Ohne Ziel `None`; ein fremdes Ziel bleibt 422.
pub async fn check_ziel_optional(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: Option<ZielEingabe>,
) -> Result<Option<HelferZielSpalte>, AppError> {
    match ziel {
        None => Ok(None),
        Some(z) => check_ziel(conn, einsatz_id, Some(z)).await.map(Some),
    }
}

/// Prüft die Häkchen „Mich orten lassen“ (`track`) und „… auch als Person“ (`track_person`)
/// zueinander: die Person orten setzt die Ortung voraus. `track_person` ohne `track` ist eine
/// Feld-Kombination, also 422 `{reason: "person_tracking_needs_tracking"}`
/// ([`GRUND_PERSONENORTUNG_OHNE_ORTUNG`](crate::routes::helfer::GRUND_PERSONENORTUNG_OHNE_ORTUNG)).
pub fn check_ortungshaekchen(track: bool, track_person: bool) -> Result<(), Response> {
    if track_person && !track {
        return Err(crate::routes::helfer::personenortung_ohne_ortung());
    }
    Ok(())
}

/// Erlaubt die Organisation, was die Kraft angehakt hat (Spec Helfer-App eigenes Handy,
/// Entscheidung 4)? `track` braucht „Ortung im Einsatz“, `track_person` „Auch Personen orten“
/// (das nur mit „Ortung im Einsatz“ gilt, [`OrtungFreigabe`]). Nein heißt beim Einlösen und
/// Beitreten 422 `tracking_not_allowed`; der Wunsch wird nicht still `false`.
pub fn is_ortungswunsch_erlaubt(freigabe: OrtungFreigabe, track: bool, track_person: bool) -> bool {
    (!track || freigabe.im_einsatz) && (!track_person || freigabe.personen)
}

/// Legt Helfer-Kopplung (`unbestaetigt`), Gerätekonto und Sitzung an, ein Schritt der
/// Schreibtransaktion des Aufrufers. Gemeinsamer Weg von Einlösen
/// (`POST /api/devices/helpers/redeem`) und Beitreten (`POST …/me/incidents/{id}/join`).
/// Liefert die neue Kopplung und das Sitzungs-Token für das Cookie.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    neu: NeueHelferKopplung<'_>,
    peer_ip: Option<&str>,
) -> Result<(HelferAngelegt, String), AppError> {
    let angelegt = geraet_repo::anlegen_helfer(conn, neu, peer_ip).await?;
    let token = crate::auth::session::anlegen_geraet(
        conn,
        angelegt.benutzer_id,
        angelegt.kopplung_id,
        &angelegt.laeuft_ab_at,
    )
    .await?;
    Ok((angelegt, token))
}

#[derive(sqlx::FromRow)]
struct OptionZeile {
    id: i64,
    name: String,
    call_sign: Option<String>,
    tz_fachaufgabe: Option<String>,
    tz_organisation: Option<String>,
}

/// Die wählbaren Ziele des Einsatzes: Einheiten, dann Fahrzeuge, je nach Name.
pub async fn zielliste(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<HelferZielOption>, AppError> {
    let einheiten: Vec<OptionZeile> = sqlx::query_as(
        "SELECT id, name, funkrufname AS call_sign, tz_fachaufgabe, tz_organisation \
         FROM einsatz_einheit WHERE einsatz_id = ? AND aufgeloest_at IS NULL \
         ORDER BY name COLLATE NOCASE, id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let fahrzeuge: Vec<OptionZeile> = sqlx::query_as(concat!(
        "SELECT ef.id, ",
        crate::fahrzeug::funkrufname_anzeige_sql!("ef"),
        " AS name, NULL AS call_sign, ef.tz_fachaufgabe, ef.tz_organisation \
         FROM einsatz_fahrzeug ef WHERE ef.einsatz_id = ? AND ef.beendet_als IS NULL \
         ORDER BY name COLLATE NOCASE, ef.id"
    ))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let option = |kind| {
        move |z: OptionZeile| HelferZielOption {
            kind,
            id: z.id,
            name: z.name,
            call_sign: z.call_sign,
            sign_function: z.tz_fachaufgabe,
            sign_organization: z.tz_organisation,
        }
    };
    Ok(einheiten
        .into_iter()
        .map(option(HelferZielArt::Einheit))
        .chain(fahrzeuge.into_iter().map(option(HelferZielArt::Fahrzeug)))
        .collect())
}

#[derive(sqlx::FromRow)]
struct ZustandZeile {
    helfer_zustand: Option<String>,
    einsatz_id: i64,
    einsatz_name: String,
    einheit_id: Option<i64>,
    einheit_name: Option<String>,
    fahrzeug_id: Option<i64>,
    fahrzeug_name: Option<String>,
    person_id: Option<i64>,
    person_name: Option<String>,
    ortungsgeraet: bool,
    ortung_gewuenscht: bool,
    pausiert: bool,
    laeuft_ab_at: String,
    server_time: String,
    relayed: bool,
    erreichbar: bool,
}

/// Der eigene Zustand einer (gültigen) Helfer-Kopplung. Eine fremde Ansicht oder unbekannte
/// Kopplung → 404.
pub async fn zustand(pool: &SqlitePool, kopplung_id: i64) -> Result<HelferZustand, AppError> {
    let z: ZustandZeile = sqlx::query_as(concat!(
        "SELECT gk.helfer_zustand, e.id AS einsatz_id, e.bezeichnung AS einsatz_name, \
                gk.einheit_id, ee.name AS einheit_name, gk.fahrzeug_id, ",
        crate::fahrzeug::funkrufname_anzeige_sql!("ef"),
        " AS fahrzeug_name, \
                gk.person_id, COALESCE(p.name, ep.snap_name) AS person_name, \
                gk.ortungsgeraet <> 0 AS ortungsgeraet, \
                gk.ortung_gewuenscht <> 0 AS ortung_gewuenscht, \
                gk.pausiert_at IS NOT NULL AS pausiert, \
                gk.laeuft_ab_at, datetime('now') AS server_time, \
                gk.vermittelt_an IS NOT NULL AS relayed, \
                COALESCE(ik.zustand = 'aktiv' AND ik.zuletzt_gesehen_at > datetime('now', ?), 0) \
                    AS erreichbar \
         FROM geraet_kopplung gk \
         JOIN einsatz e ON e.id = gk.einsatz_id \
         LEFT JOIN instanz_kopplung ik ON ik.id = gk.vermittelt_an \
         LEFT JOIN einsatz_einheit ee ON ee.id = gk.einheit_id \
         LEFT JOIN einsatz_fahrzeug ef ON ef.id = gk.fahrzeug_id \
         LEFT JOIN einsatz_personal ep ON ep.id = gk.person_id \
         LEFT JOIN personal p ON p.id = ep.personal_id \
         WHERE gk.id = ? AND gk.ansicht = 'helfer'"
    ))
    .bind(format!(
        "-{} seconds",
        crate::helfer::geraet::ERREICHBAR_SEKUNDEN
    ))
    .bind(kopplung_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)?;
    let state = z
        .helfer_zustand
        .as_deref()
        .and_then(HelferStatus::parse)
        .ok_or_else(|| {
            AppError::Internal(format!(
                "Helfer-Kopplung {kopplung_id} ohne gültigen Zustand"
            ))
        })?;
    let target = match (z.einheit_id, z.fahrzeug_id) {
        (Some(id), _) => Some(HelferZiel {
            kind: HelferZielArt::Einheit,
            id,
            name: z.einheit_name.unwrap_or_default(),
        }),
        (None, Some(id)) => Some(HelferZiel {
            kind: HelferZielArt::Fahrzeug,
            id,
            name: z.fahrzeug_name.unwrap_or_default(),
        }),
        (None, None) => None,
    };
    Ok(HelferZustand {
        state,
        reason: (state == HelferStatus::Abgelehnt).then_some(HelferEndeGrund::Abgelehnt),
        incident: HelferEinsatz {
            id: z.einsatz_id,
            name: z.einsatz_name,
        },
        target,
        person: z.person_id.map(|id| HelferPerson {
            id,
            name: z.person_name.unwrap_or_default(),
        }),
        is_tracker: z.ortungsgeraet,
        tracking_requested: z.ortung_gewuenscht,
        paused: z.pausiert,
        expires_at: z.laeuft_ab_at,
        server_time: z.server_time,
        reachable: !z.relayed || z.erreichbar,
        relayed: z.relayed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anzeigename_wird_getrimmt_und_begrenzt() {
        assert_eq!(check_anzeigename("  Max M. ").unwrap(), "Max M.");
        assert!(matches!(
            check_anzeigename("   "),
            Err(AppError::Validation(_))
        ));
        assert!(check_anzeigename(&"ä".repeat(60)).is_ok());
        assert!(matches!(
            check_anzeigename(&"ä".repeat(61)),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            check_anzeigename("Max\nM."),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn unzulaessige_zeichen() {
        let hat = |w: &str| w.chars().any(is_unzulaessig);
        assert!(!hat("Erika Müller, San-Trupp 2"));
        assert!(!hat("Zoë Øre 李 👍 \"O'Neil\""));
        // Vertreter jeder Gruppe: Cc (C0, DEL, C1), Zl/Zp, die unsichtbaren Formatzeichen,
        // Variantenwähler und Füllzeichen (LLH-2193).
        let verboten = concat!(
            "\n\r\t\u{0007}\u{007F}\u{0085}\u{00AD}\u{034F}\u{061C}\u{0600}\u{0605}\u{06DD}",
            "\u{070F}\u{0890}\u{0891}\u{08E2}\u{115F}\u{1160}\u{180E}\u{200B}\u{200D}",
            "\u{200F}\u{2028}\u{2029}\u{202A}\u{202E}\u{2060}\u{2066}\u{206F}\u{3164}",
            "\u{FEFF}\u{FFA0}\u{FFF9}\u{FFFB}\u{110BD}\u{110CD}\u{13430}\u{1343F}\u{1BCA0}",
            "\u{1BCA3}\u{1D173}\u{1D17A}\u{E0001}\u{E0041}\u{E007F}",
            "\u{180B}\u{180D}\u{180F}\u{FE00}\u{FE0F}\u{E0100}\u{E01EF}\u{2800}",
        );
        for c in verboten.chars() {
            assert!(hat(&format!("a{c}b")), "U+{:04X}", c as u32);
        }
    }

    fn eingabe(name: &str, quali: &[&str], telefon: Option<&str>) -> ProfilEingabe {
        ProfilEingabe {
            name: name.into(),
            qualifications: quali.iter().map(|q| q.to_string()).collect(),
            phone: telefon.map(str::to_string),
        }
    }

    #[test]
    fn profil_wird_getrimmt_und_kommagetrennt() {
        let p = check_profil(eingabe(
            " Max ",
            &[" Sanitäter ", "Gruppenführer"],
            Some(" +49 151/123-45 "),
        ))
        .unwrap();
        assert_eq!(
            p,
            Profil {
                name: "Max".into(),
                qualifikationen: Some("Sanitäter,Gruppenführer".into()),
                telefon: Some("+49 151/123-45".into()),
            }
        );
        assert_eq!(
            qualifikationen_liste(p.qualifikationen.as_deref()),
            ["Sanitäter", "Gruppenführer"]
        );
        let leer = check_profil(eingabe("Max", &[], Some("  "))).unwrap();
        assert_eq!((leer.qualifikationen, leer.telefon), (None, None));
        assert!(qualifikationen_liste(None).is_empty());
    }

    #[test]
    fn profil_grenzen() {
        let elf: Vec<&str> = vec!["Q"; 11];
        let zehn: Vec<&str> = vec!["Q"; 10];
        let lang = "ä".repeat(61);
        assert!(check_profil(eingabe("Max", &zehn, None)).is_ok());
        for e in [
            eingabe("Max", &elf, None),
            eingabe("Max", &[lang.as_str()], None),
            eingabe("Max", &["a,b"], None),
            eingabe("Max", &[" "], None),
            eingabe("Max", &["a\u{200B}b"], None),
            eingabe("Max", &[], Some("0151 abc")),
            eingabe("Max", &[], Some("+ / -")),
            eingabe("Max", &[], Some(&"1".repeat(31))),
            eingabe("A\nB", &[], None),
        ] {
            assert!(
                matches!(check_profil(e.clone()), Err(AppError::Validation(_))),
                "{e:?}"
            );
        }
        assert!(check_profil(eingabe("Max", &[], Some(&"1".repeat(30)))).is_ok());
    }

    /// Erstes Feld, das eine abgewiesene Prüfung nennt, als Wire-Name der gemeinsamen Fälle.
    fn abgewiesenes_feld(text: &str) -> &'static str {
        if text.starts_with("Der Name") {
            "name"
        } else if text.contains("Qualifikation") {
            "qualifications"
        } else if text.starts_with("Die Telefonnummer") {
            "phone"
        } else {
            panic!("unbekannter Prüftext: {text}")
        }
    }

    /// Gegenprobe der gemeinsamen Fälle `src-tauri/faelle/helfer-profil.json`: die Kerne der
    /// Helfer-App (`android/helferkern`, `ios/HelferKern`) prüfen das Profil vor dem Senden und
    /// müssen für jeden Fall dasselbe ergeben wie [`check_profil`].
    #[test]
    fn profilfaelle_wie_die_apps() {
        #[derive(Deserialize)]
        struct Datei {
            faelle: Vec<Fall>,
        }
        #[derive(Deserialize)]
        struct Fall {
            name: String,
            eingabe: ProfilEingabe,
            ergebnis: Option<Erwartet>,
            feld: Option<String>,
        }
        #[derive(Deserialize, Debug, PartialEq)]
        struct Erwartet {
            name: String,
            qualifications: Vec<String>,
            phone: Option<String>,
        }

        let datei: Datei =
            serde_json::from_str(include_str!("../../src-tauri/faelle/helfer-profil.json"))
                .expect("helfer-profil.json ist lesbar");
        assert!(datei.faelle.len() >= 30);
        for fall in datei.faelle {
            match (check_profil(fall.eingabe), fall.ergebnis) {
                (Ok(p), Some(erwartet)) => {
                    let geprueft = Erwartet {
                        name: p.name,
                        qualifications: qualifikationen_liste(p.qualifikationen.as_deref()),
                        phone: p.telefon,
                    };
                    assert_eq!(geprueft, erwartet, "{}", fall.name);
                    assert_eq!(fall.feld, None, "{}", fall.name);
                }
                (Err(AppError::Validation(text)), None) => {
                    assert_eq!(
                        Some(abgewiesenes_feld(&text)),
                        fall.feld.as_deref(),
                        "{}: {text}",
                        fall.name
                    );
                }
                (geprueft, erwartet) => {
                    panic!("{}: geprüft {geprueft:?}, erwartet {erwartet:?}", fall.name)
                }
            }
        }
    }

    #[test]
    fn ortungswunsch_gegen_die_freigabe_der_org() {
        let aus = OrtungFreigabe {
            im_einsatz: false,
            personen: false,
        };
        let ohne_personen = OrtungFreigabe {
            im_einsatz: true,
            personen: false,
        };
        let alles = OrtungFreigabe {
            im_einsatz: true,
            personen: true,
        };
        assert!(is_ortungswunsch_erlaubt(aus, false, false));
        assert!(!is_ortungswunsch_erlaubt(aus, true, false));
        assert!(!is_ortungswunsch_erlaubt(aus, true, true));
        assert!(is_ortungswunsch_erlaubt(ohne_personen, true, false));
        assert!(!is_ortungswunsch_erlaubt(ohne_personen, true, true));
        assert!(is_ortungswunsch_erlaubt(alles, true, true));

        assert!(check_ortungshaekchen(true, true).is_ok());
        assert!(check_ortungshaekchen(true, false).is_ok());
        assert!(check_ortungshaekchen(false, false).is_ok());
        let abgewiesen = check_ortungshaekchen(false, true).unwrap_err();
        assert_eq!(
            abgewiesen.status(),
            axum::http::StatusCode::UNPROCESSABLE_ENTITY
        );
    }
}
