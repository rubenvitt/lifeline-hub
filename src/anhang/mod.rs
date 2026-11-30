//! Generische Datei-Anhang-Infrastruktur (LFH-102).
//!
//! Top-Level-Modul, weil Anhänge modulübergreifend sind; modulspezifische Verknüpfungen (z. B.
//! `chat_nachricht_anhang`) leben im jeweiligen Modul. Dateien liegen als BLOB in der SQLite-DB
//! und sind damit automatisch im Backup.

pub mod audit_repo;
pub mod erfassung;
pub mod metadaten;
pub mod repo;
pub mod vorschau;

use crate::error::AppError;
use serde::Serialize;
use std::sync::OnceLock;
use utoipa::ToSchema;

/// Maximale Upload-Größe je Datei (25 MiB). Muss zum Body-Limit der Upload-Routen passen und
/// entspricht dem clamd-`StreamMaxLength` (Default 25M).
pub const MAX_GROESSE: usize = 25 * 1024 * 1024;

/// Längster Dateiname eines Uploads in Zeichen (LLH-2188, DATEI-04). Der Name steht in jeder
/// ETB-Seite und im `Content-Disposition` des Downloads; ohne Grenze deckelte ihn nur die
/// Body-Grenze. Spiegel `DATEINAME_MAX` in `frontend/src/api/eingabegrenzen.ts`.
pub const DATEINAME_MAX: usize = 255;

/// Erlaubte MIME-Typen (Allowlist): Bilder, PDF, einfache Texte/CSV und Office-Open-XML — die
/// typischen BOS-Dokumente, ohne ausführbare Inhalte. Geprüft wird der aus der Dateiendung
/// abgeleitete Typ.
pub const ERLAUBTE_MIME: &[&str] = &[
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];

/// Öffentliche Darstellung eines Anhangs — ohne die Bytes (`daten`), die nur
/// über den Download-Endpoint ausgeliefert werden.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct AnhangAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    pub dateiname: String,
    pub mime: String,
    pub groesse: i64,
    pub hochgeladen_von: i64,
    pub erstellt_at: String,
}

/// Prüft die Upload-Größe gegen `MAX_GROESSE`. Leere Dateien sind unzulässig.
pub fn pruefe_groesse(len: usize) -> Result<(), AppError> {
    if len == 0 {
        return Err(AppError::Validation("Datei ist leer".into()));
    }
    if len > MAX_GROESSE {
        return Err(AppError::Validation(format!(
            "Datei ist zu groß ({} MiB erlaubt)",
            MAX_GROESSE / 1024 / 1024
        )));
    }
    Ok(())
}

/// Allowlist der Dokumentenablage: die Chat-Liste plus HEIC/HEIF (iPhone-Kamera) und TIFF
/// (Scans). Der Chat bleibt bei [`ERLAUBTE_MIME`].
pub const ERLAUBTE_MIME_DOKUMENT: &[&str] = &[
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/heic",
    "image/heif",
    "image/tiff",
    "application/pdf",
    "text/plain",
    "text/csv",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];

/// Allowlist der Erfassungsmodule (Schäden, Tiere, UHS, Personen; modulneutral benannt):
/// Kamerabilder und PDF.
/// - HEIC/HEIF ist das Standardformat der iPhone-Kamera.
/// - JPEG/PNG/WebP decken Android-Kameras, Screenshots und Messenger-Weiterleitungen.
/// - PDF trägt Kostenvoranschlag, Gutachten, Übergabeprotokoll.
///
/// Nicht enthalten: Office und Text/CSV (gehören in die Ablage), GIF, TIFF (im Browser nicht
/// darstellbar). Echte Teilmenge von [`ERLAUBTE_MIME_DOKUMENT`] (Unit-Test). Das Frontend
/// spiegelt die Liste als `ERFASSUNG_ACCEPT` in `api/upload.ts` — dort mit ändern.
pub const ERLAUBTE_MIME_ERFASSUNG: &[&str] = &[
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "application/pdf",
];

/// Leitet den MIME-Typ aus der Dateiendung ab und prüft ihn gegen [`ERLAUBTE_MIME`]. Der vom
/// Client gemeldete Content-Type ist manipulierbar und wird nicht herangezogen.
pub fn ermittle_mime(dateiname: &str) -> Result<String, AppError> {
    ermittle_mime_aus(dateiname, ERLAUBTE_MIME)
}

/// Wie [`ermittle_mime`], gegen eine übergebene Allowlist. `mime_guess` kennt
/// `.heic`/`.heif`/`.tif`/`.tiff` selbst (der Unit-Test pinnt das).
pub fn ermittle_mime_aus(dateiname: &str, erlaubt: &[&str]) -> Result<String, AppError> {
    pruefe_dateiname(dateiname)?;
    let mime = mime_guess::from_path(dateiname)
        .first_raw()
        .ok_or_else(|| AppError::Validation("Dateityp nicht erkennbar".into()))?;
    pruefe_mime(mime, erlaubt)?;
    Ok(mime.to_string())
}

/// Prüft die Länge des Dateinamens gegen [`DATEINAME_MAX`]: Zeichen, nicht Bytes, und ohne
/// Trimmen (der Name ist kein Freitext, Leerzeichen am Rand gehören zu ihm). Zu lang → 400 im
/// Wortlaut von `routes::support::pflicht_max`. Läuft als erstes in [`ermittle_mime_aus`] und
/// gilt damit auf jedem Upload-Weg, der die Endung prüft.
pub fn pruefe_dateiname(dateiname: &str) -> Result<(), AppError> {
    if dateiname.chars().count() > DATEINAME_MAX {
        return Err(AppError::Validation(format!(
            "Dateiname darf höchstens {DATEINAME_MAX} Zeichen lang sein"
        )));
    }
    Ok(())
}

/// Prüft einen bereits ermittelten MIME-Typ gegen `erlaubt` — die Ablehnung beim Upload und
/// beim Verknüpfen einer schon gespeicherten Datei (`chat::repo::anlegen_mit_anhaengen`,
/// LFH-745) klingt damit gleich.
pub fn pruefe_mime(mime: &str, erlaubt: &[&str]) -> Result<(), AppError> {
    if !erlaubt.contains(&mime) {
        return Err(AppError::Validation(format!(
            "Dateityp {mime} ist nicht erlaubt"
        )));
    }
    Ok(())
}

/// **Die eine Prüfkette vor jedem Persistieren:** Typ aus der Endung gegen `erlaubt`, Größe,
/// Virenscan — in dieser Reihenfolge; liefert den serverseitig ermittelten MIME. Gerufen von
/// [`hochladen_multipart`], der Dokumentenablage und der Schaden-Ablage, damit die Wege bei der
/// nächsten Prüfung nicht still auseinanderlaufen.
pub async fn pruefe_vor_persist(
    dateiname: &str,
    daten: &[u8],
    erlaubt: &[&str],
) -> Result<String, AppError> {
    let mime = ermittle_mime_aus(dateiname, erlaubt)?;
    pruefe_groesse(daten.len())?;
    // AV-Scan vor dem Persistieren (Default fail-closed); ohne konfigurierten clamd ein No-op.
    scan(scan_config(), daten).await?;
    Ok(mime)
}

/// Liest alle Datei-Felder eines Multipart-Uploads, prüft je Feld Endung, Größe und Virenscan
/// und legt jede Datei als ungebundenen Anhang des Einsatzes an. Felder ohne Dateiname werden
/// übersprungen; ohne Datei → 400 „Keine Datei im Upload“.
///
/// Ein Pfad für den generischen und den ETB-Upload; sie unterscheiden sich nur in den Gates
/// davor und der Allowlist.
///
/// Best-Effort je Feld ohne umschließende Transaktion: scheitert ein späteres Feld, bleiben die
/// bereits gespeicherten sauberen BLOBs verwaist zurück. Schadcode landet nie in der DB, und
/// verwaiste Anhänge räumt [`repo::sweep_verwaiste`] nach der Karenz.
pub async fn hochladen_multipart(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    hochgeladen_von: i64,
    multipart: &mut axum::extract::Multipart,
    erlaubt: &[&str],
) -> Result<Vec<AnhangAnzeige>, AppError> {
    // Erst alle Felder lesen, dann prüfen und speichern (Review LLH-2188): so liest der Handler
    // durchgehend, und die Prüfung einer Datei (Virenscan) zählt nicht gegen den
    // Mindestdurchsatz der übrigen (`transfer::DurchsatzBody`). Bricht der Upload ab, liegt keine
    // halbe Ablage im ETB; und erst wenn jede Datei die Prüfung besteht, wird eine gespeichert.
    let mut dateien = Vec::new();
    while let Some(feld) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::Validation(format!("Multipart-Fehler: {e}")))?
    {
        // Nur echte Datei-Felder (mit Dateiname) verarbeiten.
        let Some(dateiname) = feld.file_name().map(str::to_string) else {
            continue;
        };
        // Frühe Endungsprüfung VOR dem Lesen der Bytes, damit ein verbotener Typ ohne Lesen
        // abgewiesen wird. `pruefe_vor_persist` prüft sie danach noch einmal, damit die Kette an
        // einer Stelle bleibt.
        ermittle_mime_aus(&dateiname, erlaubt)?;
        let daten = feld
            .bytes()
            .await
            .map_err(|e| AppError::Validation(format!("Datei lesen fehlgeschlagen: {e}")))?;
        dateien.push((dateiname, daten));
    }
    let mut gepruefte = Vec::with_capacity(dateien.len());
    for (dateiname, daten) in dateien {
        let mime = pruefe_vor_persist(&dateiname, &daten, erlaubt).await?;
        gepruefte.push((dateiname, mime, daten));
    }
    let mut angelegt = Vec::with_capacity(gepruefte.len());
    for (dateiname, mime, daten) in gepruefte {
        angelegt.push(
            repo::anlegen(pool, einsatz_id, hochgeladen_von, &dateiname, &mime, &daten).await?,
        );
    }
    if angelegt.is_empty() {
        return Err(AppError::Validation("Keine Datei im Upload".into()));
    }
    Ok(angelegt)
}

/// Dateiname des Originals (LFH-747): `.original` vor der Endung (`dach.jpg` →
/// `dach.original.jpg`), damit Original und bereinigte Fassung nicht als `dach.jpg` und
/// `dach (1).jpg` nebeneinander liegen. Spiegel im Frontend: `originalDateiname` in
/// `api/anhangFassung.ts`.
pub fn original_dateiname(dateiname: &str) -> String {
    match dateiname.rfind('.') {
        Some(punkt) if punkt > 0 => {
            format!("{}.original{}", &dateiname[..punkt], &dateiname[punkt..])
        }
        _ => format!("{dateiname}.original"),
    }
}

/// Dateiname eines Vorschaubilds (LFH-759): `.vorschau.jpg` statt der Endung (`dach.png` →
/// `dach.vorschau.jpg`), denn die Vorschau ist immer ein JPEG.
pub fn vorschau_dateiname(dateiname: &str) -> String {
    let stamm = match dateiname.rfind('.') {
        Some(punkt) if punkt > 0 => &dateiname[..punkt],
        _ => dateiname,
    };
    format!("{stamm}.vorschau.jpg")
}

/// Sicherer `Content-Disposition`-Wert: ASCII-Fallback plus RFC-5987 `filename*` mit
/// prozent-kodiertem UTF-8, damit Umlaute ankommen, ohne dass `HeaderValue::from_str` scheitert.
/// Geteilt von Anhang- und Hintergrundbild-Download.
pub fn content_disposition(dateiname: &str) -> String {
    disposition("attachment", dateiname)
}

/// Wie [`content_disposition`], aber `inline`: NUR für Vorschaubilder, die der Server selbst
/// kodiert hat (LFH-759, Spec `anhang-vorschau`, „Inline nur für Vorschaubilder“).
pub fn content_disposition_inline(dateiname: &str) -> String {
    disposition("inline", dateiname)
}

fn disposition(art: &str, dateiname: &str) -> String {
    let ascii: String = dateiname
        .chars()
        .map(|c| {
            if c.is_ascii_graphic() && c != '"' && c != '\\' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!(
        "{art}; filename=\"{ascii}\"; filename*=UTF-8''{}",
        prozent_kodiere(dateiname)
    )
}

/// Minimale Prozent-Kodierung (RFC 3986 unreserved bleibt erhalten).
fn prozent_kodiere(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(*b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Ergebnis eines AV-Scans — Eingabe für die reine [`entscheide`]-Logik.
#[derive(Debug, PartialEq, Eq)]
pub enum ScanErgebnis {
    /// clamd meldet die Bytes als sauber.
    Sauber,
    /// clamd meldet einen Fund (Signaturname).
    Fund(String),
    /// clamd war nicht erreichbar / der Scan schlug technisch fehl.
    ScannerNichtErreichbar,
}

/// Default-Timeout (Sekunden) für den clamd-Scan.
const DEFAULT_CLAMD_TIMEOUT_SEKUNDEN: u64 = 30;

/// Konfiguration des Upload-AV-Scans, einmal beim Serverstart per [`init_scan_config`] gesetzt.
#[derive(Debug, Clone)]
pub struct ScanConfig {
    /// clamd-Adresse: TCP `host:port` oder Unix-Socket `unix:/pfad`. `None` → Scan deaktiviert.
    pub clamd_addr: Option<String>,
    /// Verhalten bei nicht erreichbarem clamd: `false` (Default) = fail-closed (503), `true` =
    /// fail-open (Feld-/Offline-Kompromiss).
    pub fail_open: bool,
    /// Max. Wartezeit auf clamd; danach gilt der Scanner als „nicht erreichbar“. Ein clamd, der die
    /// Verbindung annimmt, aber nie antwortet, blockierte den Upload sonst unbegrenzt.
    pub timeout: std::time::Duration,
}

impl Default for ScanConfig {
    fn default() -> Self {
        Self {
            clamd_addr: None,
            fail_open: false,
            timeout: std::time::Duration::from_secs(DEFAULT_CLAMD_TIMEOUT_SEKUNDEN),
        }
    }
}

static SCAN_CONFIG: OnceLock<ScanConfig> = OnceLock::new();

/// Setzt die prozessweite Scan-Konfiguration (einmal beim Start, idempotent). Nicht in
/// `AppState`, um die Inline-Test-Konstruktionen nicht zu brechen.
pub fn init_scan_config(cfg: ScanConfig) {
    let _ = SCAN_CONFIG.set(cfg);
}

/// Aktuelle Scan-Konfiguration; ohne Initialisierung deaktiviert (Default, z.B. Tests).
pub fn scan_config() -> &'static ScanConfig {
    SCAN_CONFIG.get_or_init(ScanConfig::default)
}

/// Reine Entscheidung aus AV-Ergebnis und fail-Modus → persistieren (`Ok`) oder ablehnen; ohne
/// laufenden clamd testbar.
pub fn entscheide(ergebnis: ScanErgebnis, fail_open: bool) -> Result<(), AppError> {
    match ergebnis {
        ScanErgebnis::Sauber => Ok(()),
        ScanErgebnis::Fund(sig) => Err(AppError::UnprocessableEntity(format!(
            "Datei durch Virenscan abgelehnt (Fund: {sig})"
        ))),
        ScanErgebnis::ScannerNichtErreichbar => {
            if fail_open {
                Ok(())
            } else {
                Err(AppError::ServiceUnavailable(
                    "Virenscanner nicht erreichbar — Upload abgelehnt (fail-closed)".into(),
                ))
            }
        }
    }
}

/// AV-Scan eines Upload-Puffers vor dem Persistieren. Ohne `clamd_addr` (oder ohne das
/// `clamav`-Feature) ein No-op → `Ok`. Fund → 422, clamd nicht erreichbar → fail-open/closed
/// gemäß [`ScanConfig`].
pub async fn scan(cfg: &ScanConfig, daten: &[u8]) -> Result<(), AppError> {
    let Some(addr) = cfg.clamd_addr.as_deref() else {
        return Ok(());
    };
    // Timeout gegen einen hängenden clamd, damit die fail-open/closed-Entscheidung greift.
    let ergebnis = match tokio::time::timeout(cfg.timeout, clamd_scan(addr, daten)).await {
        Ok(e) => e,
        Err(_zeitueberschritten) => {
            tracing::warn!(
                "clamd-Scan-Timeout nach {:?} — als nicht erreichbar behandelt",
                cfg.timeout
            );
            ScanErgebnis::ScannerNichtErreichbar
        }
    };
    entscheide(ergebnis, cfg.fail_open)
}

#[cfg(not(feature = "clamav"))]
async fn clamd_scan(_addr: &str, _daten: &[u8]) -> ScanErgebnis {
    // Adresse gesetzt, aber `clamav`-Feature fehlt: Fehlkonfiguration, als „nicht erreichbar“
    // behandelt, damit fail-closed greift statt still ungescannt zu speichern. Der Serverstart
    // warnt zusätzlich.
    ScanErgebnis::ScannerNichtErreichbar
}

/// Streamt den Puffer per INSTREAM an clamd. Jeder Verbindungs-/Protokollfehler wird zu
/// `ScannerNichtErreichbar`; die Politik entscheidet [`entscheide`].
#[cfg(feature = "clamav")]
async fn clamd_scan(addr: &str, daten: &[u8]) -> ScanErgebnis {
    let antwort = clamd_verbinden(addr, daten).await;
    match antwort {
        Ok(bytes) => klassifiziere_antwort(&bytes),
        Err(e) => {
            tracing::warn!("clamd nicht erreichbar / Scan fehlgeschlagen: {e}");
            ScanErgebnis::ScannerNichtErreichbar
        }
    }
}

/// Verbindet je nach Adressform zu clamd. **Der `unix:`-Zweig existiert nur unter Unix**:
/// `clamav_client::tokio::Socket` ist `#[cfg(unix)]`-gated, ohne die Trennung wäre das Crate auf
/// `x86_64-pc-windows-gnu` nicht übersetzbar (E0422).
///
/// Unter Windows landet eine `unix:`-Adresse als Verbindungsfehler bei `ScannerNichtErreichbar`
/// (dieselbe fail-open/closed-Entscheidung), mit lauter Warnung.
#[cfg(all(feature = "clamav", unix))]
async fn clamd_verbinden(addr: &str, daten: &[u8]) -> clamav_client::IoResult {
    if let Some(pfad) = addr.strip_prefix("unix:") {
        clamav_client::tokio::scan_buffer(
            daten,
            clamav_client::tokio::Socket { socket_path: pfad },
            None,
        )
        .await
    } else {
        clamav_client::tokio::scan_buffer(
            daten,
            clamav_client::tokio::Tcp { host_address: addr },
            None,
        )
        .await
    }
}

#[cfg(all(feature = "clamav", not(unix)))]
async fn clamd_verbinden(addr: &str, daten: &[u8]) -> clamav_client::IoResult {
    if addr.starts_with("unix:") {
        tracing::warn!(
            "clamd-Adresse '{addr}' verlangt einen Unix-Socket — auf dieser Plattform nicht \
             verfügbar. Der Scan gilt als nicht erreichbar; für Windows eine TCP-Adresse \
             (host:port) konfigurieren."
        );
    }
    clamav_client::tokio::scan_buffer(
        daten,
        clamav_client::tokio::Tcp { host_address: addr },
        None,
    )
    .await
}

/// Übersetzt eine clamd-INSTREAM-Antwort: `OK` (sauber), `<Sig> FOUND` (Fund) oder
/// `<Meldung> ERROR` (Betriebsfehler, z. B. Größenlimit). ERROR und unerwartete Formate gelten
/// als `ScannerNichtErreichbar`, damit ein Betriebsfehler nicht als Virenfund (422) beim Nutzer
/// landet. `clamav_client::clean` allein wertete jedes Nicht-`OK` als Fund.
#[cfg(feature = "clamav")]
fn klassifiziere_antwort(antwort: &[u8]) -> ScanErgebnis {
    let s = String::from_utf8_lossy(antwort);
    let s = s.trim().trim_end_matches('\0').trim();
    if let Some(rest) = s.strip_suffix(" FOUND") {
        // Format: `stream: <Signatur> FOUND` — Signaturname best-effort extrahieren.
        let sig = rest.rsplit(':').next().map(str::trim).unwrap_or(rest);
        ScanErgebnis::Fund(sig.to_string())
    } else if s.ends_with("OK") {
        ScanErgebnis::Sauber
    } else {
        tracing::warn!("unerwartete/fehlerhafte clamd-Antwort: {s}");
        ScanErgebnis::ScannerNichtErreichbar
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// LLH-2188: gezählt werden Zeichen, nicht Bytes — 255 Umlaute (510 Bytes) sind erlaubt.
    #[test]
    fn dateiname_mit_255_zeichen_ist_erlaubt() {
        let name = format!("{}.jpg", "ü".repeat(251));
        assert_eq!(name.chars().count(), 255);
        assert!(pruefe_dateiname(&name).is_ok());
    }

    #[test]
    fn dateiname_mit_256_zeichen_ist_400() {
        let name = format!("{}.jpg", "a".repeat(252));
        match pruefe_dateiname(&name) {
            Err(AppError::Validation(m)) => {
                assert_eq!(m, "Dateiname darf höchstens 255 Zeichen lang sein")
            }
            andere => panic!("erwartet 400, war {andere:?}"),
        }
    }

    /// Der Name wird vor dem Typ geprüft: auch ein überlanger Name mit verbotener Endung nennt
    /// die Länge.
    #[test]
    fn ermittle_mime_aus_prueft_den_namen_zuerst() {
        let name = format!("{}.exe", "a".repeat(252));
        match ermittle_mime_aus(&name, ERLAUBTE_MIME) {
            Err(AppError::Validation(m)) => assert!(m.contains("Dateiname"), "{m}"),
            andere => panic!("erwartet 400 zum Namen, war {andere:?}"),
        }
    }

    /// Die Dokumenten-Allowlist erkennt HEIC/HEIF/TIFF, die Chat-Allowlist lehnt sie ab.
    #[test]
    fn dokument_allowlist_kennt_heic_und_tiff_chat_nicht() {
        for (datei, mime) in [
            ("a.heic", "image/heic"),
            ("a.HEIC", "image/heic"),
            ("a.heif", "image/heif"),
            ("a.tif", "image/tiff"),
            ("a.tiff", "image/tiff"),
        ] {
            assert_eq!(
                ermittle_mime_aus(datei, ERLAUBTE_MIME_DOKUMENT).unwrap(),
                mime,
                "{datei}"
            );
        }
        assert!(ermittle_mime("a.heic").is_err());
        assert!(ermittle_mime("a.tiff").is_err());
        assert!(ermittle_mime_aus("a.exe", ERLAUBTE_MIME_DOKUMENT).is_err());
        // Die Dokumenten-Liste ist eine Obermenge der Chat-Liste.
        for m in ERLAUBTE_MIME {
            assert!(ERLAUBTE_MIME_DOKUMENT.contains(m), "{m}");
        }
    }

    /// Die Erfassungs-Allowlist nimmt Kamerabilder samt HEIC/HEIF und PDF, sonst nichts.
    #[test]
    fn erfassung_allowlist_nimmt_kamerabilder_und_pdf() {
        for (datei, mime) in [
            ("IMG_0412.HEIC", "image/heic"),
            ("a.heif", "image/heif"),
            ("dach.jpg", "image/jpeg"),
            ("dach.JPEG", "image/jpeg"),
            ("screen.png", "image/png"),
            ("weiter.webp", "image/webp"),
            ("bericht.pdf", "application/pdf"),
        ] {
            assert_eq!(
                ermittle_mime_aus(datei, ERLAUBTE_MIME_ERFASSUNG).unwrap(),
                mime,
                "{datei}"
            );
        }
        for datei in [
            "liste.xlsx",
            "notiz.txt",
            "scan.tiff",
            "anim.gif",
            "x.csv",
            "a.exe",
        ] {
            assert!(
                matches!(
                    ermittle_mime_aus(datei, ERLAUBTE_MIME_ERFASSUNG).unwrap_err(),
                    AppError::Validation(_)
                ),
                "{datei}"
            );
        }
        // Echte Teilmenge der Dokumenten-Liste.
        for m in ERLAUBTE_MIME_ERFASSUNG {
            assert!(ERLAUBTE_MIME_DOKUMENT.contains(m), "{m}");
        }
        assert!(ERLAUBTE_MIME_ERFASSUNG.len() < ERLAUBTE_MIME_DOKUMENT.len());
    }

    #[test]
    fn pruefe_groesse_lehnt_leer_und_zu_gross_ab() {
        assert!(matches!(
            pruefe_groesse(0).unwrap_err(),
            AppError::Validation(_)
        ));
        assert!(pruefe_groesse(1).is_ok());
        assert!(pruefe_groesse(MAX_GROESSE).is_ok());
        assert!(matches!(
            pruefe_groesse(MAX_GROESSE + 1).unwrap_err(),
            AppError::Validation(_)
        ));
    }

    #[test]
    fn ermittle_mime_akzeptiert_erlaubte_und_lehnt_andere_ab() {
        assert_eq!(ermittle_mime("lage.pdf").unwrap(), "application/pdf");
        assert_eq!(ermittle_mime("foto.JPG").unwrap(), "image/jpeg");
        // Ausführbares / unbekanntes wird abgelehnt.
        assert!(matches!(
            ermittle_mime("schad.exe").unwrap_err(),
            AppError::Validation(_)
        ));
        assert!(matches!(
            ermittle_mime("ohne_endung").unwrap_err(),
            AppError::Validation(_)
        ));
    }

    #[test]
    fn content_disposition_kodiert_umlaute_und_bleibt_ascii() {
        let cd = content_disposition("Lageübersicht \"v2\".pdf");
        assert!(cd.is_ascii(), "Header-Wert muss reines ASCII sein");
        assert!(cd.starts_with("attachment"));
        assert!(cd.contains("filename*=UTF-8''"));
        // Umlaut prozent-kodiert (ü = C3 BC in UTF-8).
        assert!(cd.contains("%C3%BC"));
        // Quotes im ASCII-Fallback ersetzt.
        assert!(!cd.contains("\"v2\""));
    }

    // --- AV-Scan-Entscheidung ---

    #[test]
    fn entscheide_sauber_ist_ok() {
        assert!(entscheide(ScanErgebnis::Sauber, false).is_ok());
        assert!(entscheide(ScanErgebnis::Sauber, true).is_ok());
    }

    #[test]
    fn entscheide_fund_wird_immer_abgelehnt() {
        // Ein Fund wird IMMER (422) abgelehnt — unabhängig vom fail-Modus.
        for fail_open in [false, true] {
            let err = entscheide(ScanErgebnis::Fund("Eicar-Test-Signature".into()), fail_open)
                .unwrap_err();
            assert!(
                matches!(err, AppError::UnprocessableEntity(_)),
                "Fund muss 422 sein (fail_open={fail_open})"
            );
        }
    }

    #[test]
    fn entscheide_scanner_weg_fail_closed_lehnt_ab() {
        // Sicherheits-Default: kein erreichbarer Scanner → Upload ablehnen (503).
        let err = entscheide(ScanErgebnis::ScannerNichtErreichbar, false).unwrap_err();
        assert!(
            matches!(err, AppError::ServiceUnavailable(_)),
            "fail-closed muss 503 sein"
        );
    }

    #[test]
    fn entscheide_scanner_weg_fail_open_laesst_durch() {
        // Bewusster Offline-/Feld-Kompromiss: Scanner weg → durchlassen.
        assert!(entscheide(ScanErgebnis::ScannerNichtErreichbar, true).is_ok());
    }

    // --- clamd-Antwort-Klassifikation (nur mit `clamav`-Feature) ---

    #[test]
    fn original_dateiname_wie_im_frontend() {
        assert_eq!(original_dateiname("dach.jpg"), "dach.original.jpg");
        assert_eq!(
            original_dateiname("IMG_0001.HEIC"),
            "IMG_0001.original.HEIC"
        );
        assert_eq!(
            original_dateiname("foto.final.png"),
            "foto.final.original.png"
        );
        assert_eq!(original_dateiname("ohneendung"), "ohneendung.original");
        assert_eq!(original_dateiname(".versteckt"), ".versteckt.original");
        assert_eq!(
            original_dateiname("Müller Süd.jpg"),
            "Müller Süd.original.jpg"
        );
    }

    #[cfg(feature = "clamav")]
    #[test]
    fn klassifiziere_ok_ist_sauber() {
        assert_eq!(klassifiziere_antwort(b"stream: OK\0"), ScanErgebnis::Sauber);
    }

    #[cfg(feature = "clamav")]
    #[test]
    fn klassifiziere_found_extrahiert_signatur() {
        assert_eq!(
            klassifiziere_antwort(b"stream: Eicar-Test-Signature FOUND\0"),
            ScanErgebnis::Fund("Eicar-Test-Signature".into())
        );
    }

    #[cfg(feature = "clamav")]
    #[test]
    fn klassifiziere_error_ist_nicht_erreichbar_nicht_fund() {
        // clamd-Betriebsfehler landen nicht als Virenfund (422), sondern durchlaufen die
        // fail-open/closed-Politik.
        assert_eq!(
            klassifiziere_antwort(b"INSTREAM size limit exceeded. ERROR\0"),
            ScanErgebnis::ScannerNichtErreichbar
        );
        assert_eq!(
            klassifiziere_antwort(b"Can't allocate memory ERROR"),
            ScanErgebnis::ScannerNichtErreichbar
        );
    }

    // --- Echter I/O-Pfad gegen nicht erreichbaren clamd (nur mit `clamav`-Feature) ---
    // 127.0.0.1:1 verweigert die Verbindung; kein laufender clamd nötig.

    #[cfg(feature = "clamav")]
    #[tokio::test]
    async fn scan_gegen_toten_clamd_fail_closed_lehnt_ab() {
        // 127.0.0.1:1 verweigert die Verbindung sofort (ECONNREFUSED).
        let cfg = ScanConfig {
            clamd_addr: Some("127.0.0.1:1".into()),
            fail_open: false,
            ..ScanConfig::default()
        };
        let err = scan(&cfg, b"beliebige bytes").await.unwrap_err();
        assert!(
            matches!(err, AppError::ServiceUnavailable(_)),
            "toter clamd + fail-closed → 503"
        );
    }

    #[cfg(feature = "clamav")]
    #[tokio::test]
    async fn scan_gegen_toten_clamd_fail_open_laesst_durch() {
        let cfg = ScanConfig {
            clamd_addr: Some("127.0.0.1:1".into()),
            fail_open: true,
            ..ScanConfig::default()
        };
        assert!(
            scan(&cfg, b"beliebige bytes").await.is_ok(),
            "toter clamd + fail-open → durchgelassen"
        );
    }

    #[cfg(feature = "clamav")]
    #[tokio::test]
    async fn scan_gegen_haengenden_clamd_timeout_lehnt_ab() {
        // Ein clamd, der annimmt, aber nie antwortet, darf den Upload nicht blockieren: Timeout und
        // fail-closed.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap().to_string();
        tokio::spawn(async move {
            let mut offen = Vec::new();
            loop {
                match listener.accept().await {
                    Ok((sock, _)) => offen.push(sock), // annehmen + offen halten, nie antworten
                    Err(_) => break,
                }
            }
        });
        let cfg = ScanConfig {
            clamd_addr: Some(addr),
            fail_open: false,
            timeout: std::time::Duration::from_millis(200),
        };
        let err = scan(&cfg, b"beliebige bytes").await.unwrap_err();
        assert!(
            matches!(err, AppError::ServiceUnavailable(_)),
            "hängender clamd + fail-closed → 503 via Timeout"
        );
    }

    // No-op ohne Adresse gilt in beiden Builds, deshalb ohne Feature-Gate.
    #[tokio::test]
    async fn scan_ohne_adresse_ist_noop() {
        let cfg = ScanConfig {
            clamd_addr: None,
            ..ScanConfig::default()
        };
        assert!(scan(&cfg, b"x").await.is_ok(), "ohne clamd-Adresse → No-op");
    }

    // Fehlkonfig-Pfad des `--no-default-features`-Builds (Feature aus, Adresse gesetzt) →
    // `ScannerNichtErreichbar`, kein stiller ungescannter Upload. Läuft nur unter
    // `cargo test --no-default-features`.

    #[cfg(not(feature = "clamav"))]
    #[tokio::test]
    async fn scan_adresse_ohne_feature_fail_closed_lehnt_ab() {
        let cfg = ScanConfig {
            clamd_addr: Some("127.0.0.1:3310".into()),
            fail_open: false,
            ..ScanConfig::default()
        };
        let err = scan(&cfg, b"x").await.unwrap_err();
        assert!(
            matches!(err, AppError::ServiceUnavailable(_)),
            "Adresse gesetzt + Feature aus + fail-closed → 503 (kein ungescannter Upload)"
        );
    }

    #[cfg(not(feature = "clamav"))]
    #[tokio::test]
    async fn scan_adresse_ohne_feature_fail_open_laesst_durch() {
        let cfg = ScanConfig {
            clamd_addr: Some("127.0.0.1:3310".into()),
            fail_open: true,
            ..ScanConfig::default()
        };
        assert!(
            scan(&cfg, b"x").await.is_ok(),
            "Adresse gesetzt + Feature aus + fail-open → durchgelassen"
        );
    }
}
