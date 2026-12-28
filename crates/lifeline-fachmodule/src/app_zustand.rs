//! Geteilter Anwendungszustand (`AppState`) und die Body-Grenzen, die auch Fachmodule brauchen
//! (LLH-2698, ADR-0204). Der Router selbst bleibt in `app` des Pakets `lifeline-hub`, das beides
//! unter `crate::app` weitergibt.

use crate::karte::FachebenenState;
use crate::live::LiveHub;
use sqlx::SqlitePool;
use std::path::PathBuf;
use std::sync::Arc;

/// Geteilter Anwendungszustand, der an alle Handler übergeben wird.
#[derive(Clone)]
pub struct AppState {
    pub pool: SqlitePool,
    pub live: LiveHub,
    pub fachebenen: FachebenenState,
    /// Lokales Verzeichnis für Offline-Karten (s. `config::default_karten_dir`). Nicht in der DB,
    /// weil ein absoluter Pfad nach Backup/Restore auf einem anderen Host falsch wäre.
    pub karten_dir: PathBuf,
    /// HTTP-Client für Offline-Karten-Downloads: Connect-Timeout, kein Gesamt-Timeout (große
    /// Downloads), SSRF-prüfende Redirect-Policy. Getrennt vom kurzlebigen `fachebenen.client`.
    pub download_client: reqwest::Client,
    /// Transienter Download-Fortschritt je Karte-`id` (in-memory, keine DB-Spalte).
    pub download_fortschritt: crate::karte::download::FortschrittMap,
    /// Basis-URL des karten-service für den Region-Bau; `None` = Bau-Feature aus.
    pub karten_service_url: Option<String>,
    /// Bearer-Token für den karten-service; bleibt serverseitig. `None` = Feature aus.
    pub karten_service_token: Option<String>,
    /// Automatische Aktualisierung der Offline-Karten (LFH-993): Vorgabe, Laufzustand des
    /// Wächters, Katalogquelle und Lader.
    pub auto_aktualisierung: crate::karte::auto_aktualisierung::AutoAktualisierung,
    /// Lässt höchstens einen Sicherungs-Download zugleich zu (LFH-926, `GET /api/backup`).
    pub backup_download: crate::backup::DownloadSperre,
    /// Ein ZIP der Einsatzakte je Einsatz zugleich (LLH-1835, design.md D7).
    pub einsatzakte_bau: crate::einsatzakte::BauSperre,
    /// Öffentliche Schlüssel, an die `GET /api/backup` verschlüsselt (LFH-1002); leer → Klartext.
    pub backup_empfaenger: crate::backup::Empfaenger,
    /// Letztes Ergebnis der Datenträgerprüfung (LFH-1100), `GET /api/system/storage`.
    pub datentraeger: crate::datentraeger::Stand,
    /// Adapter-Rahmen (LLH-2017): Geheimnisspeicher mit dem Schlüssel aus der Umgebung und die
    /// bekannten Arten. Vorgabe: kein Schlüssel, die Arten dieses Builds.
    pub adapter: crate::adapter::Rahmen,
    /// Weckt den Lauf des Ausgangskorbs (LLH-2093, `ausgang::lauf`), sobald ein Versand angelegt
    /// oder erneut gesendet wird; sonst sieht er erst im nächsten Takt nach.
    pub ausgang_wecker: Arc<tokio::sync::Notify>,
    /// Weg nach draußen der URL-Fremdebenen (LLH-2100) samt Single-Flight je Ebene. Vorgabe: der
    /// echte Abruf über `adapter::ziel`; Tests setzen einen eigenen Abrufer ein.
    pub fremdebene_abrufer: crate::karte_fremdebene::abruf::Abrufer,
    /// Zuschaltungen der Drohnenquellen und ihr letzter Stand (LLH-2105): Abbild von
    /// `adapter_einsatz`, nur im Arbeitsspeicher.
    pub drohne: std::sync::Arc<crate::drohne::Store>,
    /// Mindestplatz und Hinweisgrenze je Einsatz bei Uploads (LLH-2188, `speicher`). Vorgabe:
    /// keine Schranke.
    pub speicher: crate::speicher::Speichergrenzen,
    /// Client, Token-Bucket und Such-Cache des Geocoders (LLH-2349): ein Zustand je Anwendung,
    /// damit das Limit des Dienstes für alle Einstiege zusammen gilt.
    pub geocoder: crate::geocoding::Geocoder,
    /// Wer Betreiber ist (`--betreiber`, LLH-2222, ADR-0135). Vorgabe: keine Angabe, also an
    /// einer Ein-Org-Instanz jeder System-Admin.
    pub betreiber: crate::auth::betreiber::Betreiber,
    /// Review-Zugang der Helfer-App (`--review-zugang-code`, LLH-2405, ADR-0158). Vorgabe aus.
    pub review_zugang: crate::helfer::review_zugang::Schalter,
    /// Online-Stufe der Leckprüfung neuer Passwörter (`--passwort-leckpruefung`, LLH-2284,
    /// ADR-0167). Vorgabe aus.
    pub passwort_leckpruefung: crate::auth::passwort_pruefung::Leckpruefung,
}

// Fach A (`lifeline-einsatz`) kennt `AppState` nicht (LLH-2699, ADR-0204): seine Extraktoren
// (`CurrentUser`, `EinsatzKontext` …) nehmen nur die Teile, die sie brauchen, über `FromRef`.
impl axum::extract::FromRef<AppState> for SqlitePool {
    fn from_ref(state: &AppState) -> Self {
        state.pool.clone()
    }
}

impl axum::extract::FromRef<AppState> for LiveHub {
    fn from_ref(state: &AppState) -> Self {
        state.live.clone()
    }
}

impl axum::extract::FromRef<AppState> for crate::auth::betreiber::Betreiber {
    fn from_ref(state: &AppState) -> Self {
        state.betreiber.clone()
    }
}

/// Body-Limit jeder Route ohne eigenes (LFH-1074, `src/AGENTS.md`, Eingabegrenzen). Kein
/// legitimer JSON-Body erreicht es: ETB-Eingänge tragen höchstens 80 KB, die übrigen weniger.
/// Darüber lehnt `JsonBody` mit 413 ab, bevor der Handler läuft.
pub const JSON_BODY_MAX: usize = 256 * 1024;

/// Body-Grenze der öffentlichen API unter `/api/v1/` (LLH-1653, Spec `oeffentliche-api-vertrag`):
/// Fremdsysteme schicken kurze JSON-Bodies (Alarmmeldung, Position, Rechner-Anfrage). Angewendet
/// in `public_api::mount`, also innen, vor `JSON_BODY_MAX`.
pub const PUBLIC_API_BODY_MAX: usize = 64 * 1024;
