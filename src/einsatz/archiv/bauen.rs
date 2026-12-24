//! Archivdatei eines Einsatzes bauen (LLH-1494, design.md D9).
//!
//! Eine Archivdatei ist eine SQLite-Datei mit demselben Schema wie die Einsatz-Datenbank samt
//! `_sqlx_migrations`. Sie enthält nur den einen Einsatz. Archive leben Jahre; eine spätere
//! Version spielt sie über ihre Migrationen ein wie eine alte Sicherung.
//!
//! 1. Eine leere Datei neben der Datenbank (`lifeline-zwischen-…`) wird migriert.
//! 2. Die Zeilen des Einsatzes kommen hinein: alle gespiegelten Tabellen
//!    ([`crate::instanz::spiegel::art::GESPIEGELT`]) und die Kategorie-Fristen. Dazu kommen die
//!    Stammdaten, auf die sie verweisen ([`STAMM`]), ohne Anmeldedaten und Notizen.
//! 3. Je Block entsteht eine Kopie, auf der die Schwärzung der früher endenden Kategorien läuft
//!    (vorhandener Code, [`crate::einsatz::aufbewahrung_kategorie::schwaerzen`]). Danach wird sie
//!    neu geschrieben (`VACUUM`) und an die Empfänger verschlüsselt.
//!
//! Die Zwischendateien liegen nur während des Baus neben der Datenbank, nur für den Dienst lesbar,
//! und werden gelöscht ([`Zwischendatei`]); was ein Prozessabbruch liegen lässt, räumt der Start
//! des Purge-Laufs weg ([`zwischendateien_aufraeumen`]).

use crate::einsatz::aufbewahrung_kategorie as kategorie;
use crate::einsatz::retention::Datenkategorie;
use crate::einsatz::schwaerzung_registry::Scoping;
use crate::error::AppError;
use crate::instanz::spiegel::art;
use futures::TryStreamExt;
use sha2::{Digest, Sha256};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteRow};
use sqlx::{Column, Row, SqlitePool, TypeInfo, ValueRef};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

/// Einsatztabellen außerhalb des Spiegels, die ins Archiv gehören: die Fristen je Kategorie,
/// damit ein Block weiß, was in ihm schon geschwärzt ist.
pub const ZUSAETZLICH: &[&str] = &["einsatz_aufbewahrung_kategorie"];

/// Was eine Stammdaten-Spalte im Archiv trägt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stammspalte {
    /// Der Wert, wie er ist.
    Behalten,
    /// NULL statt des Werts.
    Leer,
    /// Eine feste Zahl statt des Werts (für `NOT NULL`-Spalten).
    Zahl(i64),
    /// Ein fester Text statt des Werts (für `NOT NULL`-Spalten).
    Text(&'static str),
}

use Stammspalte::{Behalten as B, Leer as L};

/// Stammdaten, auf die Einsatzzeilen verweisen, mit jeder ihrer Spalten. Ein Konto kommt mit
/// Namen und Rollen ins Archiv, ohne Anmeldedaten und gesperrt; Telefonnummern und Notizen der
/// Stammdaten bleiben draußen. Der Test `stamm_deckt_alle_verweise_und_spalten` hält Tabellen und
/// Spalten gegen das Schema fest: eine neue Spalte muss hier eingeordnet werden.
pub const STAMM: &[(&str, &[(&str, Stammspalte)])] = &[
    (
        "organisation",
        &[
            ("id", B),
            ("name", B),
            ("erstellt_at", B),
            ("tz_organisation", B),
        ],
    ),
    (
        "benutzer",
        &[
            ("id", B),
            ("org_id", B),
            ("anzeigename", B),
            ("benutzername", B),
            ("passwort_hash", Stammspalte::Text("")),
            ("system_rolle", B),
            ("aktiv", Stammspalte::Zahl(0)),
            ("erstellt_at", B),
            ("org_rolle", B),
            ("oidc_subject", L),
            ("oidc_issuer", L),
            ("totp_secret", L),
            ("totp_aktiviert", Stammspalte::Zahl(0)),
            ("webauthn_user_handle", L),
            ("totp_letzter_schritt", L),
            ("totp_fehlversuche", Stammspalte::Zahl(0)),
            ("totp_gesperrt_bis", L),
            ("passwort_wechsel_pflicht", Stammspalte::Zahl(0)),
            ("totp_einrichtung_seit", L),
            ("system_rolle_am_server", Stammspalte::Zahl(0)),
            // LLH-2378: beim Einspielen setzt der Trigger eine neue (Migration 0458).
            ("konto_kennung", L),
            // Schalter dieser Instanz, reist nicht mit.
            ("neue_oberflaeche", Stammspalte::Zahl(0)),
        ],
    ),
    (
        "personal",
        &[
            ("id", B),
            ("org_id", B),
            ("benutzer_id", B),
            ("name", B),
            ("personalnummer", B),
            ("traegerorganisation", B),
            ("telefon", L),
            ("staerke_position", B),
            ("bemerkung", L),
            ("dienststatus", B),
            ("angelegt_at", B),
        ],
    ),
    (
        "fahrzeug",
        &[
            ("id", B),
            ("org_id", B),
            ("funkrufname", B),
            ("fahrzeugtyp", B),
            ("traegerorganisation", B),
            ("kennzeichen", B),
            ("opta", B),
            ("standort", B),
            ("fms_issi", B),
            ("sondersignal", B),
            ("tragenkapazitaet", B),
            ("staerke_fuehrer", B),
            ("staerke_unterfuehrer", B),
            ("staerke_mannschaft", B),
            ("bemerkung", L),
            ("dienststatus", B),
            ("angelegt_at", B),
        ],
    ),
    (
        "material",
        &[
            ("id", B),
            ("org_id", B),
            ("bezeichnung", B),
            ("kategorie", B),
            ("bestandsnummer", B),
            ("traegerorganisation", B),
            ("standort", B),
            ("bemerkung", L),
            ("dienststatus", B),
            ("angelegt_at", B),
            ("art", B),
        ],
    ),
    (
        "einheit_typ",
        &[
            ("id", B),
            ("org_id", B),
            ("label", B),
            ("soll_fuehrer", B),
            ("soll_unterfuehrer", B),
            ("soll_mannschaft", B),
            ("sortier", B),
            ("aktiv", B),
            ("quali_soll", B),
        ],
    ),
    (
        "fahrzeug_status",
        &[
            ("id", B),
            ("org_id", B),
            ("label", B),
            ("kategorie", B),
            ("farbe", B),
            ("fms_anker", B),
            ("sortier", B),
            ("aktiv", B),
            ("zeitachse_marke", B),
        ],
    ),
    (
        "personal_status",
        &[
            ("id", B),
            ("org_id", B),
            ("label", B),
            ("kategorie", B),
            ("farbe", B),
            ("sortier", B),
            ("aktiv", B),
            ("zeitachse_marke", B),
            ("pause", B),
        ],
    ),
];

/// Die Einsatztabellen im Archiv.
pub fn tabellen() -> impl Iterator<Item = &'static str> {
    art::GESPIEGELT
        .iter()
        .map(|g| g.tabelle)
        .chain(ZUSAETZLICH.iter().copied())
}

/// Bedingung „die Zeile gehört zum Einsatz“; Bind-Parameter ist die `einsatz_id`. Ohne den
/// Zeilenfilter der Registry: ins Archiv gehören auch die Zeilen, die die Schwärzung als
/// Stammdaten übergeht.
fn zum_einsatz(tabelle: &str) -> String {
    match art::scoping(tabelle) {
        Scoping::SelbstId => "id = ?".into(),
        Scoping::EinsatzId => "einsatz_id = ?".into(),
        Scoping::UeberParent { fk, parent } => {
            format!("{fk} IN (SELECT id FROM {parent} WHERE einsatz_id = ?)")
        }
    }
}

/// Eine Zwischendatei im Klartext; wird beim Fallenlassen mit ihren Nebendateien gelöscht.
pub struct Zwischendatei(PathBuf);

impl Zwischendatei {
    /// Legt die Datei exklusiv an (`privat_anlegen`). Erst danach gilt sie als eigene und wird
    /// beim Fallenlassen gelöscht: ein fremder, schon vorhandener Pfad bleibt unberührt.
    pub(super) fn anlegen(pfad: PathBuf) -> Result<(Self, std::fs::File), AppError> {
        let datei = privat_anlegen(&pfad)?;
        Ok((Self(pfad), datei))
    }

    pub fn pfad(&self) -> &Path {
        &self.0
    }
}

impl Drop for Zwischendatei {
    fn drop(&mut self) {
        for endung in ["", "-wal", "-shm", "-journal"] {
            let mut p = self.0.clone().into_os_string();
            p.push(endung);
            let _ = std::fs::remove_file(PathBuf::from(p));
        }
    }
}

/// Das Verzeichnis der Datenbank, sonst (In-Memory, Tests) das Temp-Verzeichnis.
pub(super) async fn verzeichnis(pool: &SqlitePool) -> Result<PathBuf, AppError> {
    let zeilen: Vec<(i64, String, String)> = sqlx::query_as("PRAGMA database_list")
        .fetch_all(pool)
        .await?;
    let datei = zeilen
        .into_iter()
        .find(|(_, name, _)| name == "main")
        .map(|(_, _, datei)| datei)
        .filter(|d| !d.is_empty());
    Ok(
        match datei.as_deref().map(Path::new).and_then(Path::parent) {
            Some(p) if !p.as_os_str().is_empty() => p.to_path_buf(),
            _ => std::env::temp_dir(),
        },
    )
}

pub(super) fn zwischendatei(
    verzeichnis: &Path,
    einsatz_id: i64,
    teil: &str,
) -> Result<(Zwischendatei, std::fs::File), AppError> {
    let zufall: u64 = getrandom::u64().expect("Zufallsquelle des Systems");
    Zwischendatei::anlegen(verzeichnis.join(format!(
        "{ZWISCHEN_PRAEFIX}{einsatz_id}-{teil}-{zufall:016x}.sqlite"
    )))
}

const ZWISCHEN_PRAEFIX: &str = "lifeline-zwischen-archiv-";

/// Legt eine Zwischendatei neu an, die nur der Dienst lesen kann (Klartext mit Personendaten).
/// Ein vorhandener Pfad ist ein Fehler, nie ein Überschreiben. Die Nebendateien von SQLite
/// übernehmen die Rechte der Hauptdatei.
fn privat_anlegen(pfad: &Path) -> Result<std::fs::File, AppError> {
    let mut optionen = std::fs::OpenOptions::new();
    optionen.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        optionen.mode(0o600);
    }
    optionen
        .open(pfad)
        .map_err(|e| AppError::Internal(format!("Archiv: Zwischendatei nicht anlegbar: {e}")))
}

/// Teil im Namen der Zwischendatei des Befehls `archiv einspielen` (`einspielen.rs`).
pub(super) const TEIL_EINSPIELEN: &str = "einspielen";

/// Teil im Namen der Datei, in die die Verwaltung einen hochgeladenen Block schreibt (LLH-1711,
/// design.md D4). Sie ist verschlüsselt, wird aber wie ein Einspielen erst alt gelöscht: ein
/// großer Upload dauert.
pub(super) const TEIL_HOCHGELADEN: &str = "hochgeladen";

/// Teil im Namen der Zwischendateien des Befehls `archiv loeschersuchen` (`loeschersuchen.rs`,
/// LLH-1712); dahinter folgt die Nummer des Blocks.
pub(super) const TEIL_LOESCHERSUCHEN: &str = "loeschersuchen";

/// Teil im Namen der Zwischendatei des Befehls `archiv personen` (`personen.rs`, LLH-1712).
pub(super) const TEIL_PERSONEN: &str = "personen";

/// Teil im Namen der Zwischendateien des Befehls `archiv umschluesseln` (`umschluesseln.rs`,
/// LLH-2638); dahinter folgt die Nummer des Blocks.
pub(super) const TEIL_UMSCHLUESSELN: &str = "umschluesseln";

/// Teile der Befehle und des Uploads: sie laufen als eigener Prozess bzw. eigener Request neben
/// dem Purge-Lauf.
const BEFEHL_TEILE: &[&str] = &[
    TEIL_EINSPIELEN,
    TEIL_HOCHGELADEN,
    TEIL_LOESCHERSUCHEN,
    TEIL_PERSONEN,
    TEIL_UMSCHLUESSELN,
];

/// So alt muss die Zwischendatei eines Befehls oder Uploads sein, bevor der Purge-Lauf sie
/// löscht: der Befehl läuft als eigener Prozess, ein Upload als eigener Request, und beide
/// können gerade an ihr arbeiten.
const EINSPIELEN_LIEGT_STUNDEN: u64 = 6;

/// Löscht Zwischendateien, die ein abgebrochener Bau liegen ließ (`Drop` läuft bei einem
/// Prozessabbruch nicht). Vor jedem Purge-Lauf, der als einziger Archive baut, also nie während
/// eines Baus; die Datei eines Befehls (eigener Prozess: einspielen, Löschersuchen, Suche) erst
/// nach [`EINSPIELEN_LIEGT_STUNDEN`].
pub async fn zwischendateien_aufraeumen(pool: &SqlitePool) {
    let verzeichnis = match verzeichnis(pool).await {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("Archiv: Verzeichnis der Zwischendateien unbekannt: {e}");
            return;
        }
    };
    let Ok(eintraege) = std::fs::read_dir(&verzeichnis) else {
        return;
    };
    for eintrag in eintraege.flatten() {
        let name = eintrag.file_name();
        let name_s = name.to_string_lossy();
        // `-<teil>-…` bzw. `-<teil><block>-…`: die Datei eines Befehls (eigener Prozess) oder
        // eines Uploads (eigener Request).
        let einspielen = BEFEHL_TEILE
            .iter()
            .any(|t| name_s.contains(&format!("-{t}")));
        let frisch = || {
            eintrag
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.elapsed().ok())
                .is_none_or(|alter| {
                    alter < std::time::Duration::from_secs(EINSPIELEN_LIEGT_STUNDEN * 3600)
                })
        };
        if name_s.starts_with(ZWISCHEN_PRAEFIX) && !(einspielen && frisch()) {
            match std::fs::remove_file(eintrag.path()) {
                Ok(()) => tracing::warn!(
                    datei = %name.to_string_lossy(),
                    "Archiv: Zwischendatei eines abgebrochenen Baus gelöscht"
                ),
                Err(e) => tracing::error!(
                    datei = %name.to_string_lossy(),
                    "Archiv: Zwischendatei nicht löschbar: {e}"
                ),
            }
        }
    }
}

/// Ein Pool mit genau einer Verbindung auf einer Zwischendatei, die `Zwischendatei::anlegen` angelegt
/// hat.
///
/// Jede Verbindung ist gehärtet (LLH-2186), denn die Datei kann aus einem Block stammen, den
/// jemand anderes gebaut hat: `trusted_schema = OFF` (Views und Trigger der Datei rufen keine
/// Funktionen mit Nebenwirkung), `cell_size_check = ON` (eine beschädigte Seite ist ein Fehler,
/// kein Lesen daneben) und der Defensive-Modus (kein `writable_schema`, keine Schreibzugriffe
/// am Schema vorbei).
pub(super) async fn oeffnen(pfad: &Path, fremdschluessel: bool) -> Result<SqlitePool, AppError> {
    oeffnen_mit(pfad, fremdschluessel, None).await
}

/// Wie [`oeffnen`], für eine Datei aus einem gelieferten Block (LLH-2186):
///
/// - Jede Anweisung bricht ab, sobald die [`Frist`] verstrichen ist. Eine View oder ein Trigger
///   der Datei, der nicht endet, hält so weder die Schreibsperre der Hauptdatenbank noch einen
///   Thread auf Dauer.
/// - Ein Wert oder eine Zeile ist höchstens [`LAENGE_MAX`] lang, und die Datei wächst höchstens
///   auf das Vierfache (mindestens 64 MiB). Ein Trigger der Datei läuft beim Migrieren, bevor ihr
///   Schema geprüft ist; er füllt so weder den Speicher des Servers noch die Platte neben der
///   Hauptdatenbank.
pub(super) async fn oeffnen_fremd(pfad: &Path, frist: &Frist) -> Result<SqlitePool, AppError> {
    let groesse = std::fs::metadata(pfad)
        .map_err(|e| AppError::Internal(format!("Archivdatei: {e}")))?
        .len();
    let wachstum = groesse.saturating_mul(4).max(64 * 1024 * 1024);
    oeffnen_mit(pfad, false, Some((frist.clone(), wachstum))).await
}

/// Längster Wert und längste Zeile in einer fremden Archivdatei (`SQLITE_LIMIT_LENGTH`): das
/// Doppelte des größten Inhalts, den ein Spiegel überträgt.
pub const LAENGE_MAX: i64 = 2 * crate::instanz::spiegel::anhang::INHALT_MAX;

async fn oeffnen_mit(
    pfad: &Path,
    fremdschluessel: bool,
    fremd: Option<(Frist, u64)>,
) -> Result<SqlitePool, AppError> {
    let optionen = SqliteConnectOptions::new()
        .filename(pfad)
        .create_if_missing(false)
        .journal_mode(SqliteJournalMode::Delete)
        .foreign_keys(fremdschluessel)
        .pragma("trusted_schema", "OFF")
        .pragma("cell_size_check", "ON");
    Ok(SqlitePoolOptions::new()
        .max_connections(1)
        .after_connect(move |conn, _| {
            let fremd = fremd.clone();
            Box::pin(async move {
                if let Some((_, wachstum)) = &fremd {
                    let seite: i64 = sqlx::query_scalar("PRAGMA page_size")
                        .fetch_one(&mut *conn)
                        .await?;
                    let seiten = wachstum / u64::try_from(seite.max(512)).unwrap_or(512);
                    sqlx::query(sqlx::AssertSqlSafe(format!(
                        "PRAGMA max_page_count = {seiten}"
                    )))
                    .execute(&mut *conn)
                    .await?;
                }
                let mut handle = conn.lock_handle().await?;
                defensiv(&mut handle)?;
                if let Some((frist, _)) = fremd {
                    laenge_begrenzen(&mut handle);
                    handle.set_progress_handler(FRIST_PRUEFEN_ALLE, move || frist.weiter());
                }
                Ok(())
            })
        })
        .connect_with(optionen)
        .await?)
}

/// Setzt `SQLITE_LIMIT_LENGTH` der Verbindung auf [`LAENGE_MAX`].
fn laenge_begrenzen(handle: &mut sqlx::sqlite::LockedSqliteHandle<'_>) {
    let grenze = std::ffi::c_int::try_from(LAENGE_MAX).unwrap_or(std::ffi::c_int::MAX);
    // SAFETY: `handle` hält die Verbindung gesperrt und den Zeiger gültig; `sqlite3_limit`
    // setzt nur eine Grenze der Verbindung und liefert die alte zurück.
    unsafe {
        libsqlite3_sys::sqlite3_limit(
            handle.as_raw_handle().as_ptr(),
            libsqlite3_sys::SQLITE_LIMIT_LENGTH,
            grenze,
        );
    }
}

/// Schaltet den Defensive-Modus der Verbindung ein (`SQLITE_DBCONFIG_DEFENSIVE`).
fn defensiv(handle: &mut sqlx::sqlite::LockedSqliteHandle<'_>) -> Result<(), sqlx::Error> {
    // SAFETY: `handle` hält die Verbindung gesperrt und den Zeiger gültig. Die Option erwartet
    // nach dem Wert einen `int*` für die Rückmeldung oder NULL; NULL ist erlaubt.
    let rc = unsafe {
        libsqlite3_sys::sqlite3_db_config(
            handle.as_raw_handle().as_ptr(),
            libsqlite3_sys::SQLITE_DBCONFIG_DEFENSIVE,
            1 as std::ffi::c_int,
            std::ptr::null_mut::<std::ffi::c_int>(),
        )
    };
    if rc == libsqlite3_sys::SQLITE_OK {
        Ok(())
    } else {
        Err(sqlx::Error::Protocol(format!(
            "Archivdatei: Defensive-Modus nicht einschaltbar ({rc})"
        )))
    }
}

/// Wie viele Schritte der SQLite-Maschine zwischen zwei Blicken auf die [`Frist`] liegen.
const FRIST_PRUEFEN_ALLE: i32 = 10_000;

/// Bis wann Anweisungen auf einer Archivdatei laufen dürfen (LLH-2186). Verschiebbar: das
/// Einspielen gibt dem ganzen Block eine lange Frist und der Übernahme, die die Schreibsperre der
/// Hauptdatenbank hält, eine kurze. Ob sie eine Anweisung abgebrochen hat, merkt sie sich
/// ([`Frist::hat_abgebrochen`]); die Uhr danach zu fragen, hilft nicht, wenn das Ende inzwischen
/// wieder verschoben ist.
#[derive(Clone, Debug)]
pub struct Frist(std::sync::Arc<FristInnen>);

#[derive(Debug)]
struct FristInnen {
    bis: std::sync::Mutex<std::time::Instant>,
    abgebrochen: std::sync::atomic::AtomicBool,
}

impl Frist {
    /// Eine Frist, die in `dauer` endet.
    pub fn ab_jetzt(dauer: std::time::Duration) -> Self {
        Frist(std::sync::Arc::new(FristInnen {
            bis: std::sync::Mutex::new(std::time::Instant::now() + dauer),
            abgebrochen: std::sync::atomic::AtomicBool::new(false),
        }))
    }

    /// Setzt das Ende auf `bis`.
    pub fn bis(&self, bis: std::time::Instant) {
        *self.0.bis.lock().unwrap_or_else(|e| e.into_inner()) = bis;
    }

    /// Das gesetzte Ende.
    pub fn ende(&self) -> std::time::Instant {
        *self.0.bis.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Für den Progress-Handler: `true` heißt weiter; ist das Ende erreicht, merkt sie sich den
    /// Abbruch und liefert `false`.
    fn weiter(&self) -> bool {
        if std::time::Instant::now() < self.ende() {
            return true;
        }
        self.0
            .abgebrochen
            .store(true, std::sync::atomic::Ordering::Relaxed);
        false
    }

    /// Ob die Frist je eine Anweisung abgebrochen hat.
    pub fn hat_abgebrochen(&self) -> bool {
        self.0
            .abgebrochen
            .load(std::sync::atomic::Ordering::Relaxed)
    }
}

/// Ein Wert beliebigen Typs aus einer Zeile.
enum Wert {
    Null,
    Zahl(i64),
    Real(f64),
    Text(String),
    Bytes(Vec<u8>),
}

fn wert(zeile: &SqliteRow, i: usize) -> Result<Wert, AppError> {
    let roh = zeile.try_get_raw(i)?;
    if roh.is_null() {
        return Ok(Wert::Null);
    }
    let typ = roh.type_info().name().to_string();
    Ok(match typ.as_str() {
        "INTEGER" | "BOOLEAN" => Wert::Zahl(zeile.try_get_unchecked(i)?),
        "REAL" => Wert::Real(zeile.try_get_unchecked(i)?),
        "BLOB" => Wert::Bytes(zeile.try_get_unchecked(i)?),
        _ => Wert::Text(zeile.try_get_unchecked(i)?),
    })
}

/// Kopiert die Zeilen aus `quelle`, die `bedingung` mit `einsatz_id` trifft, in die gleichnamige
/// Tabelle des Archivs. `ersatz` ersetzt Spaltenwerte (Stammdaten). Liefert die Zahl der Zeilen.
async fn kopiere(
    quelle: &SqlitePool,
    archiv: &SqlitePool,
    tabelle: &str,
    bedingung: &str,
    bind: &[i64],
    ersatz: Option<&[(&str, Stammspalte)]>,
) -> Result<usize, AppError> {
    // Ohne Lesefrist (LLH-2226, ADR-0125): der Stream schreibt je Zeile ins Archiv, und die
    // Wanduhr der Anweisung zählte diese Schreibzeit mit.
    let sql = format!(
        "{} SELECT * FROM {tabelle} WHERE {bedingung}",
        crate::db::OHNE_FRIST
    );
    let mut abfrage = sqlx::query(sqlx::AssertSqlSafe(sql));
    for b in bind {
        abfrage = abfrage.bind(*b);
    }
    let mut zeilen = abfrage.fetch(quelle);
    let mut ziel = archiv.acquire().await?;
    let mut anzahl = 0;
    while let Some(zeile) = zeilen.try_next().await? {
        let spalten: Vec<String> = zeile
            .columns()
            .iter()
            .map(|c| c.name().to_string())
            .collect();
        let liste = spalten
            .iter()
            .map(|s| format!("\"{s}\""))
            .collect::<Vec<_>>()
            .join(", ");
        let platzhalter = vec!["?"; spalten.len()].join(", ");
        let sql = format!("INSERT OR IGNORE INTO {tabelle} ({liste}) VALUES ({platzhalter})");
        let mut einfuegen = sqlx::query(sqlx::AssertSqlSafe(sql));
        for (i, name) in spalten.iter().enumerate() {
            let regel = ersatz.map(|e| {
                e.iter()
                    .find(|(s, _)| s == name)
                    .map(|(_, r)| *r)
                    // Eine Spalte, die STAMM nicht kennt, geht leer hinein (fail-closed); der
                    // Test `stamm_deckt_alle_verweise_und_spalten` meldet sie vorher.
                    .unwrap_or(Stammspalte::Leer)
            });
            let w = match regel {
                Some(Stammspalte::Leer) => Wert::Null,
                Some(Stammspalte::Zahl(z)) => Wert::Zahl(z),
                Some(Stammspalte::Text(t)) => Wert::Text(t.to_string()),
                Some(Stammspalte::Behalten) | None => wert(&zeile, i)?,
            };
            einfuegen = match w {
                Wert::Null => einfuegen.bind(None::<i64>),
                Wert::Zahl(z) => einfuegen.bind(z),
                Wert::Real(r) => einfuegen.bind(r),
                Wert::Text(t) => einfuegen.bind(t),
                Wert::Bytes(b) => einfuegen.bind(b),
            };
        }
        anzahl += einfuegen.execute(&mut *ziel).await?.rows_affected() as usize;
    }
    Ok(anzahl)
}

/// Zieht die Stammdaten nach, auf die Zeilen im Archiv verweisen, bis nichts mehr fehlt.
async fn stamm_nachziehen(quelle: &SqlitePool, archiv: &SqlitePool) -> Result<(), AppError> {
    let stamm: BTreeMap<&str, &[(&str, Stammspalte)]> = STAMM.iter().copied().collect();
    let mut kopiert: BTreeMap<&str, BTreeSet<i64>> = BTreeMap::new();
    loop {
        let mut gewuenscht: BTreeMap<&str, BTreeSet<i64>> = BTreeMap::new();
        let tabellen: Vec<String> = tabellen()
            .map(str::to_string)
            .chain(stamm.keys().map(|s| s.to_string()))
            .collect();
        for t in &tabellen {
            let verweise: Vec<(i64, i64, String, String, Option<String>)> =
                sqlx::query_as(sqlx::AssertSqlSafe(format!(
                    "SELECT id, seq, \"table\", \"from\", \"to\" FROM pragma_foreign_key_list('{t}')"
                )))
                .fetch_all(archiv)
                .await?;
            for (_, _, eltern, spalte, _) in verweise {
                let Some((name, _)) = stamm.get_key_value(eltern.as_str()) else {
                    continue;
                };
                let ids: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                    "SELECT DISTINCT \"{spalte}\" FROM {t} WHERE typeof(\"{spalte}\") = 'integer'"
                )))
                .fetch_all(archiv)
                .await?;
                gewuenscht.entry(name).or_default().extend(ids);
            }
        }
        let mut neu = false;
        for (name, ids) in gewuenscht {
            let schon = kopiert.entry(name).or_default();
            let fehlend: Vec<i64> = ids.difference(schon).copied().collect();
            if fehlend.is_empty() {
                continue;
            }
            for stueck in fehlend.chunks(500) {
                let platzhalter = vec!["?"; stueck.len()].join(", ");
                kopiere(
                    quelle,
                    archiv,
                    name,
                    &format!("id IN ({platzhalter})"),
                    stueck,
                    Some(stamm[name]),
                )
                .await?;
            }
            schon.extend(fehlend);
            neu = true;
        }
        if !neu {
            return Ok(());
        }
    }
}

/// Die vollständige Kopie des Einsatzes, ohne Schwärzung (Grundlage aller Blöcke).
pub async fn vollkopie(pool: &SqlitePool, einsatz_id: i64) -> Result<Zwischendatei, AppError> {
    let (datei, _) = zwischendatei(&verzeichnis(pool).await?, einsatz_id, "voll")?;
    let archiv = oeffnen(datei.pfad(), false).await?;
    crate::db::migrate(&archiv)
        .await
        .map_err(|e| AppError::Internal(format!("Archiv: Migration der Datei: {e}")))?;
    // Migrationen, die Tabellen neu bauen, schalten Fremdschlüssel am Ende wieder ein.
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&archiv)
        .await?;
    // Der Kopf zuletzt: Trigger, die Zeilen eines abgeschlossenen Einsatzes abweisen, sehen ihn
    // so noch nicht. Fremdschlüssel sind während der Kopie aus; die Stammdaten folgen danach.
    let mut reihenfolge: Vec<&str> = tabellen().filter(|t| *t != "einsatz").collect();
    reihenfolge.push("einsatz");
    for t in reihenfolge {
        kopiere(pool, &archiv, t, &zum_einsatz(t), &[einsatz_id], None).await?;
    }
    stamm_nachziehen(pool, &archiv).await?;
    // Was die Log-Trigger beim Einfügen mitschrieben, gehört nicht ins Archiv.
    sqlx::query("DELETE FROM einsatz_aenderung")
        .execute(&archiv)
        .await?;
    let verletzt: Vec<(String, Option<i64>, String, i64)> =
        sqlx::query_as("PRAGMA foreign_key_check")
            .fetch_all(&archiv)
            .await?;
    for (tabelle, _, eltern, _) in verletzt.iter().take(5) {
        tracing::debug!(einsatz_id, %tabelle, %eltern, "Archiv: Verweis ohne Ziel (bleibt stehen)");
    }
    archiv.close().await;
    Ok(datei)
}

/// Eine Kategorie mit eigener Frist, die beim Archivieren noch nicht geschwärzt ist.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OffeneKategorie {
    pub kategorie: Datenkategorie,
    pub frist_bis: String,
}

/// Ein Block vor der Verschlüsselung: bis wann er gilt und welche Kategorien in ihm geschwärzt
/// sind.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlockPlan {
    pub block: i64,
    pub gueltig_bis: Option<String>,
    pub geschwaerzt: Vec<Datenkategorie>,
}

/// Gestaffelte Blöcke (K3): Fristenden `t1 < … < tn` aus den Kategorie-Fristen vor dem Ende der
/// Aufbewahrung und dem Ende selbst (`None` = unbegrenzt). In Block i sind alle Kategorien
/// geschwärzt, deren Frist spätestens mit Block i−1 endet; eine schon abgelaufene Frist zählt
/// für alle Blöcke.
pub fn plane_bloecke(
    kategorien: &[OffeneKategorie],
    aufbewahrung_bis: Option<&str>,
    jetzt: &str,
) -> Vec<BlockPlan> {
    let mut enden: BTreeSet<&str> = kategorien
        .iter()
        .map(|k| k.frist_bis.as_str())
        .filter(|f| *f > jetzt && aufbewahrung_bis.is_none_or(|a| *f < a))
        .collect();
    let mut grenzen: Vec<Option<&str>> = enden.iter().map(|e| Some(*e)).collect();
    grenzen.push(aufbewahrung_bis);
    enden.clear();
    let mut vorher = jetzt;
    let mut plan = Vec::with_capacity(grenzen.len());
    for (i, grenze) in grenzen.into_iter().enumerate() {
        let geschwaerzt = kategorien
            .iter()
            .filter(|k| k.frist_bis.as_str() <= vorher)
            .map(|k| k.kategorie)
            .collect();
        plan.push(BlockPlan {
            block: i as i64 + 1,
            gueltig_bis: grenze.map(str::to_string),
            geschwaerzt,
        });
        if let Some(g) = grenze {
            vorher = g;
        }
    }
    plan
}

/// Ein fertiger, verschlüsselter Block. Der Inhalt liegt bis zur Ablage in einer Datei: so hält
/// der Bau nie mehrere ganze Blöcke im Speicher (Anhänge machen sie groß).
pub struct Block {
    pub plan: BlockPlan,
    pub datei: Zwischendatei,
    pub groesse: i64,
    pub sha256: String,
}

impl Block {
    /// Der verschlüsselte Inhalt für die Ablage.
    pub fn inhalt(&self) -> Result<Vec<u8>, AppError> {
        std::fs::read(self.datei.pfad()).map_err(|e| {
            AppError::Internal(format!("Archiv: Block {} lesen: {e}", self.plan.block))
        })
    }
}

/// Schreibt durch und zählt Länge und SHA-256 mit.
struct Mitzaehlen<W> {
    innen: W,
    hash: Sha256,
    laenge: u64,
}

impl<W: std::io::Write> std::io::Write for Mitzaehlen<W> {
    fn write(&mut self, puffer: &[u8]) -> std::io::Result<usize> {
        let n = self.innen.write(puffer)?;
        self.hash.update(&puffer[..n]);
        self.laenge += n as u64;
        Ok(n)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.innen.flush()
    }
}

/// Schwärzt Kategorien in einer Archivdatei ohne Karenz: die Datei steht für die Zeit nach ihrem
/// Fristende (beim Bau eines Blocks und beim Einspielen eines veralteten Blocks).
pub(super) async fn schwaerze_ohne_karenz(
    archiv: &SqlitePool,
    einsatz_id: i64,
    kategorien: &[Datenkategorie],
    jetzt: chrono::DateTime<chrono::Utc>,
    wo: &str,
) -> Result<(), AppError> {
    for k in kategorien {
        sqlx::query(
            "UPDATE einsatz_aufbewahrung_kategorie SET vorgemerkt_at = '2000-01-01 00:00:00' \
             WHERE einsatz_id = ? AND kategorie = ? AND geschwaerzt_at IS NULL",
        )
        .bind(einsatz_id)
        .bind(k.as_str())
        .execute(archiv)
        .await?;
        kategorie::schwaerzen(archiv, einsatz_id, *k, jetzt)
            .await
            .map_err(|e| {
                AppError::Internal(format!("Archiv: Schwärzung „{}“ in {wo}: {e}", k.as_str()))
            })?;
    }
    Ok(())
}

/// Baut einen Block aus der Vollkopie: Kopie, Schwärzung der Kategorien des Plans, `VACUUM`,
/// Verschlüsselung.
pub async fn baue_block(
    voll: &Zwischendatei,
    einsatz_id: i64,
    plan: BlockPlan,
    empfaenger: &[crate::age_schluessel::Empfaenger],
    jetzt: chrono::DateTime<chrono::Utc>,
) -> Result<Block, AppError> {
    let verzeichnis = voll
        .pfad()
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(std::env::temp_dir);
    let (datei, mut ziel) =
        zwischendatei(&verzeichnis, einsatz_id, &format!("block{}", plan.block))?;
    {
        // Über das Handle der exklusiv angelegten Datei kopieren: `std::fs::copy` überschriebe
        // einen vorhandenen Pfad und setzte die Rechte erst danach.
        let mut quelle = std::fs::File::open(voll.pfad())
            .map_err(|e| AppError::Internal(format!("Archiv: Kopie für Block: {e}")))?;
        std::io::copy(&mut quelle, &mut ziel)
            .map_err(|e| AppError::Internal(format!("Archiv: Kopie für Block: {e}")))?;
        drop(ziel);
    }
    let archiv = oeffnen(datei.pfad(), true).await?;
    schwaerze_ohne_karenz(
        &archiv,
        einsatz_id,
        &plan.geschwaerzt,
        jetzt,
        &format!("Block {}", plan.block),
    )
    .await?;
    sqlx::query("DELETE FROM einsatz_aenderung")
        .execute(&archiv)
        .await?;
    sqlx::query("VACUUM").execute(&archiv).await?;
    archiv.close().await;

    let (ziel, groesse, sha256) = verschluesseln(
        datei,
        &verzeichnis,
        einsatz_id,
        &format!("block{}-age", plan.block),
        empfaenger,
    )
    .await?;
    Ok(Block {
        plan,
        datei: ziel,
        groesse,
        sha256,
    })
}

/// Verschlüsselt eine Klartext-Zwischendatei an `empfaenger` in eine neue Zwischendatei (Teil
/// `teil`) und löscht den Klartext. Liefert die verschlüsselte Datei, ihre Größe und ihren
/// SHA-256 (hex).
pub(super) async fn verschluesseln(
    klartext: Zwischendatei,
    verzeichnis: &Path,
    einsatz_id: i64,
    teil: &str,
    empfaenger: &[crate::age_schluessel::Empfaenger],
) -> Result<(Zwischendatei, i64, String), AppError> {
    let empfaenger = crate::backup::verschluesselung::Empfaenger::neu(empfaenger.to_vec());
    let abbruch = std::sync::atomic::AtomicBool::new(false);
    let (ziel, ziel_datei) = zwischendatei(verzeichnis, einsatz_id, teil)?;
    let ausgabe = Mitzaehlen {
        innen: std::io::BufWriter::new(ziel_datei),
        hash: Sha256::new(),
        laenge: 0,
    };
    let pfad = klartext.pfad().to_path_buf();
    let fertig = tokio::task::spawn_blocking(move || {
        let mut fertig = crate::backup::verschluesselung::verschluessele_datei(
            &pfad,
            ausgabe,
            &empfaenger,
            &abbruch,
        )?;
        std::io::Write::flush(&mut fertig)?;
        Ok::<_, std::io::Error>(fertig)
    })
    .await
    .map_err(|e| AppError::Internal(format!("Archiv: Verschlüsselung: {e}")))?
    .map_err(|e| AppError::Internal(format!("Archiv: Verschlüsselung: {e}")))?;
    drop(klartext);
    let sha256 = fertig
        .hash
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    Ok((ziel, fertig.laenge as i64, sha256))
}

/// Entschlüsselt einen Block (`inhalt`) mit `schluessel` in eine neue Zwischendatei (Teil
/// `teil`). Ein falscher Schlüssel ist 400 („passt nicht“); dann bleibt keine Datei liegen.
pub(super) fn entschluesseln(
    inhalt: &[u8],
    schluessel: &crate::backup::verschluesselung::Schluessel,
    verzeichnis: &Path,
    einsatz_id: i64,
    teil: &str,
) -> Result<Zwischendatei, AppError> {
    let (klar, handle) = zwischendatei(verzeichnis, einsatz_id, teil)?;
    schluessel
        .entschluessele(inhalt, std::io::BufWriter::new(handle))
        .and_then(|mut w| {
            std::io::Write::flush(&mut w)
                .map_err(|e| AppError::Internal(format!("Archivblock schreiben: {e}")))
        })
        .map_err(|e| match e {
            AppError::Validation(m) => AppError::Validation(format!("Archivblock: {m}")),
            andere => andere,
        })?;
    Ok(klar)
}
