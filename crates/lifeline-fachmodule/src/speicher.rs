//! Speicher des Servers bei Uploads (LLH-2188, DATEI-07): der Mindestplatz als harte Schranke
//! vor jedem Upload und die Hinweisgrenze je Einsatz.
//!
//! Beides prüft die Konto-Schicht der Upload-Routen (`transfer::upload_konto`), damit jede
//! heutige und künftige Upload-Route sie bekommt, ohne dass ihr Handler etwas tut. Die Grenzen
//! reisen in [`crate::app_zustand::AppState`], nicht in einem prozessweiten Setzer: Tests laufen in
//! Bündeln (`src/AGENTS.md`, „Integrationstests in Bündeln“).
//! Entwurf: `docs/superpowers/specs/2026-11-30-nuaecp0s-uploads-begrenzen-design.md`.

use crate::error::AppError;
use axum::http::{header, HeaderMap};
use sqlx::SqlitePool;
use std::path::{Path, PathBuf};

const MIB: u64 = 1024 * 1024;

/// Vorgabe der Startoption `--upload-mindestplatz-mib`.
pub const MINDESTPLATZ_MIB_VORGABE: u64 = 1024;

/// Vorgabe der Startoption `--einsatz-speicher-hinweis-mib`.
pub const EINSATZ_HINWEIS_MIB_VORGABE: u64 = 2048;

/// Woher der freie Platz kommt: im Betrieb das Verzeichnis der Datenbank, in Tests ein fester
/// Wert.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Platzquelle {
    Verzeichnis(PathBuf),
    Fest(u64),
}

impl Platzquelle {
    /// Freier Platz in Bytes.
    pub fn frei(&self) -> std::io::Result<u64> {
        match self {
            Platzquelle::Verzeichnis(pfad) => fs4::available_space(pfad),
            Platzquelle::Fest(frei) => Ok(*frei),
        }
    }
}

/// Grenzen des Speichers bei Uploads. `Default` ist „keine Schranke“ (unbegrenzter Platz,
/// Mindestplatz 0) mit der Vorgabe der Hinweisgrenze, für Tests und Inline-Konstruktionen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Speichergrenzen {
    pub platz: Platzquelle,
    /// So viel muss nach dem Upload noch frei bleiben, in Bytes.
    pub mindestplatz: u64,
    /// Ab so vielen Bytes Dateien je Einsatz bekommt die Einsatzleitung einen Hinweis.
    pub einsatz_hinweis_ab: u64,
}

impl Default for Speichergrenzen {
    fn default() -> Self {
        Self {
            platz: Platzquelle::Fest(u64::MAX),
            mindestplatz: 0,
            einsatz_hinweis_ab: EINSATZ_HINWEIS_MIB_VORGABE * MIB,
        }
    }
}

impl Speichergrenzen {
    /// Aus der Config: gemessen wird das Verzeichnis von `--db-path` (ohne Verzeichnis `.`).
    pub fn aus_config(db_path: &str, mindestplatz_mib: u64, hinweis_mib: u64) -> Self {
        let verzeichnis = Path::new(db_path)
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        Self {
            platz: Platzquelle::Verzeichnis(verzeichnis),
            mindestplatz: mindestplatz_mib.saturating_mul(MIB),
            einsatz_hinweis_ab: hinweis_mib.saturating_mul(MIB),
        }
    }
}

/// Wie viel ein Upload höchstens belegt: `Content-Length` der Anfrage, ohne Angabe die
/// Body-Grenze der Upload-Routen ([`crate::transfer::UPLOAD_BODY_MAX`]).
pub fn benoetigt(headers: &HeaderMap) -> u64 {
    headers
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok())
        .unwrap_or(crate::transfer::UPLOAD_BODY_MAX as u64)
}

/// Die harte Schranke: bleibt nach dem Upload weniger als der Mindestplatz frei, 503 mit Grund
/// und den gemessenen Zahlen. Lässt sich der Platz nicht messen, geht der Upload durch (eine
/// kaputte Messung sperrt keine Uploads, wo genug Platz ist).
pub fn pruefe_platz(grenzen: &Speichergrenzen, benoetigt: u64) -> Result<(), AppError> {
    let frei = match grenzen.platz.frei() {
        Ok(frei) => frei,
        Err(fehler) => {
            tracing::warn!(%fehler, "Freier Platz nicht messbar, Upload wird zugelassen");
            return Ok(());
        }
    };
    if frei < grenzen.mindestplatz.saturating_add(benoetigt) {
        tracing::warn!(
            frei,
            mindestplatz = grenzen.mindestplatz,
            benoetigt,
            "Upload abgewiesen: zu wenig Speicherplatz (503)"
        );
        return Err(AppError::ServiceUnavailable(format!(
            "Auf dem Server ist zu wenig Speicherplatz frei ({} MiB frei, mindestens {} MiB \
             nötig). Bitte die Verwaltung informieren.",
            frei / MIB,
            grenzen.mindestplatz / MIB
        )));
    }
    Ok(())
}

/// Bytes aller Dateien eines Einsatzes (LLH-2188): Anhänge, Kartenhintergründe, UHS-Pläne und
/// die GeoJSON-Bytes der Fremdebenen (aktuelle Daten und Stände). Eine neue Tabelle mit
/// Datei-Bytes eines Einsatzes gehört hierher (`src/AGENTS.md`, „Upload-Grenzen“).
///
/// Läuft nach jedem Upload im Antwortpfad, darf also keinen BLOB laden: eine Spalte, die hinter
/// dem BLOB steht (`uhs_plan.groesse`, 0152), erreicht SQLite nur über dessen Überlaufkette.
/// `length()` auf einem BLOB liest dagegen nur den Satzkopf.
pub async fn einsatz_belegt(pool: &SqlitePool, einsatz_id: i64) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT \
            (SELECT COALESCE(SUM(groesse), 0) FROM anhang WHERE einsatz_id = ?1) \
          + (SELECT COALESCE(SUM(groesse), 0) FROM karte_hintergrundbild WHERE einsatz_id = ?1) \
          + (SELECT COALESCE(SUM(length(daten)), 0) FROM uhs_plan WHERE einsatz_id = ?1) \
          + (SELECT COALESCE(SUM(length(d.geojson)), 0) FROM karte_fremdebene_daten d \
               JOIN karte_fremdebene e ON e.id = d.ebene_id WHERE e.einsatz_id = ?1) \
          + (SELECT COALESCE(SUM(length(geojson)), 0) FROM karte_fremdebene_stand \
               WHERE einsatz_id = ?1)",
    )
    .bind(einsatz_id)
    .fetch_one(pool)
    .await
}

/// Abstand zwischen zwei Speicherhinweisen eines Einsatzes (LLH-2238).
pub const HINWEIS_ABSTAND_STUNDEN: i64 = 24;

/// Nach einem erfolgreichen Upload (LLH-2188): liegen die Dateien des Einsatzes auf oder über
/// der Hinweisgrenze, bekommt die Einsatzleitung einen Hinweis `speicher_kontingent`, höchstens
/// einen je Einsatz in [`HINWEIS_ABSTAND_STUNDEN`]. Liegt der Einsatz danach noch darüber, kommt
/// der nächste beim nächsten Upload (gewollt, Entwurf Abschnitt 6). Ohne Auslöser, damit auch
/// eine hochladende Einsatzleitung ihn sieht. Fehler gehen ins Log und ändern die Antwort des
/// Uploads nicht.
///
/// Die Sperre hängt am Merker `einsatz_speicher_hinweis`, nicht an der Benachrichtigungszeile
/// (LLH-2238): ohne lokale Einsatzleitung reist der Hinweis nur zum Hub, und lokal entsteht keine
/// Zeile. Der Merker wird gesetzt, bevor gemeldet wird, und nur wer ihn setzt, meldet; so ergeben
/// auch gleichzeitige Uploads einen Hinweis. Scheitert das Melden danach, kommt der nächste erst
/// nach Ablauf des Abstands.
pub async fn hinweis_pruefen(state: &crate::app_zustand::AppState, einsatz_id: i64) {
    if let Err(fehler) = hinweis_pruefen_mit_fehler(state, einsatz_id).await {
        tracing::warn!(einsatz_id, %fehler, "Speicherhinweis nicht geprüft");
    }
}

async fn hinweis_pruefen_mit_fehler(
    state: &crate::app_zustand::AppState,
    einsatz_id: i64,
) -> Result<(), sqlx::Error> {
    use crate::benachrichtigung::{
        self, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
    };
    if einsatz_belegt(&state.pool, einsatz_id).await? < state.speicher.einsatz_hinweis_ab as i64 {
        return Ok(());
    }
    if !hinweis_merken(&state.pool, einsatz_id).await? {
        return Ok(());
    }
    let anlass = Anlass::neu(
        einsatz_id,
        BenachrichtigungArt::SpeicherKontingent,
        Bezug::neu(BenachrichtigungBezugTyp::Einsatz, einsatz_id),
    )
    .an(Adressat::Einsatzleitung);
    benachrichtigung::melden(&state.pool, &state.live, anlass).await;
    Ok(())
}

/// Setzt den Merker des Einsatzes auf jetzt, wenn er fehlt oder älter als
/// [`HINWEIS_ABSTAND_STUNDEN`] ist (LLH-2238). `true`, wenn er gesetzt wurde: dann darf gemeldet
/// werden. Eine Anweisung, also atomar gegen gleichzeitige Uploads.
async fn hinweis_merken(pool: &SqlitePool, einsatz_id: i64) -> Result<bool, sqlx::Error> {
    let jetzt = chrono::Utc::now();
    let frist =
        crate::zeit::formatiere_utc(jetzt - chrono::Duration::hours(HINWEIS_ABSTAND_STUNDEN));
    let gesetzt = sqlx::query(
        "INSERT INTO einsatz_speicher_hinweis (einsatz_id, gemeldet_at) VALUES (?, ?) \
         ON CONFLICT (einsatz_id) DO UPDATE SET gemeldet_at = excluded.gemeldet_at \
         WHERE einsatz_speicher_hinweis.gemeldet_at <= ?",
    )
    .bind(einsatz_id)
    .bind(crate::zeit::formatiere_utc(jetzt))
    .bind(frist)
    .execute(pool)
    .await?
    .rows_affected();
    Ok(gesetzt == 1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn benoetigt_nimmt_content_length() {
        let mut h = HeaderMap::new();
        h.insert(header::CONTENT_LENGTH, HeaderValue::from_static("4711"));
        assert_eq!(benoetigt(&h), 4711);
    }

    #[test]
    fn benoetigt_ohne_angabe_ist_upload_body_max() {
        assert_eq!(
            benoetigt(&HeaderMap::new()),
            crate::transfer::UPLOAD_BODY_MAX as u64
        );
    }

    fn grenzen(frei: u64, mindest: u64) -> Speichergrenzen {
        Speichergrenzen {
            platz: Platzquelle::Fest(frei),
            mindestplatz: mindest,
            ..Default::default()
        }
    }

    #[test]
    fn zu_wenig_platz_ist_503_mit_zahlen() {
        match pruefe_platz(&grenzen(100 * MIB, 1024 * MIB), MIB) {
            Err(AppError::ServiceUnavailable(m)) => {
                assert!(m.contains("100 MiB frei"), "{m}");
                assert!(m.contains("mindestens 1024 MiB nötig"), "{m}");
            }
            andere => panic!("erwartet 503, war {andere:?}"),
        }
    }

    /// Der Upload selbst zählt mit: 1024 MiB frei reichen nicht für 1024 MiB Rest plus Datei.
    #[test]
    fn der_upload_zaehlt_zum_bedarf() {
        assert!(pruefe_platz(&grenzen(1024 * MIB, 1024 * MIB), 1).is_err());
        assert!(pruefe_platz(&grenzen(1025 * MIB, 1024 * MIB), MIB).is_ok());
    }

    #[test]
    fn nicht_messbarer_platz_laesst_durch() {
        let g = Speichergrenzen {
            platz: Platzquelle::Verzeichnis(PathBuf::from("/gibt/es/nicht/llh-2188")),
            mindestplatz: u64::MAX,
            ..Default::default()
        };
        assert!(pruefe_platz(&g, MIB).is_ok());
    }

    #[test]
    fn aus_config_nimmt_das_db_verzeichnis() {
        assert_eq!(
            Speichergrenzen::aus_config("/var/lib/x/lifeline.db", 1, 1).platz,
            Platzquelle::Verzeichnis(PathBuf::from("/var/lib/x"))
        );
        assert_eq!(
            Speichergrenzen::aus_config("lifeline.db", 1, 1).platz,
            Platzquelle::Verzeichnis(PathBuf::from("."))
        );
        assert_eq!(
            Speichergrenzen::aus_config("lifeline.db", 1024, 2048).mindestplatz,
            1024 * MIB
        );
    }
}
