//! Speicher des Servers bei Uploads (LLH-2188, DATEI-07): der Mindestplatz als harte Schranke
//! vor jedem Upload und die Hinweisgrenze je Einsatz.
//!
//! Beides prüft die Konto-Schicht der Upload-Routen (`transfer::upload_konto`), damit jede
//! heutige und künftige Upload-Route sie bekommt, ohne dass ihr Handler etwas tut. Die Grenzen
//! reisen in [`crate::app::AppState`], nicht in einem prozessweiten Setzer: Tests laufen in
//! Bündeln (`src/AGENTS.md`, „Integrationstests in Bündeln“).
//! Entwurf: `docs/superpowers/specs/2026-11-30-nuaecp0s-uploads-begrenzen-design.md`.

use crate::error::AppError;
use axum::http::{header, HeaderMap};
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
