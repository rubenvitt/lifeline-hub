use super::AnhangAnzeige;
// „Zur Entfernung vorgesehen“ (LFH-905): die atomare Schwärzung lässt solche Anhänge stehen und
// löst nur ihre Verknüpfungen (`Strategie::ZeileEinzelnLoeschen`); der Nachlauf der Schwärzung
// löscht sie danach einzeln, und bis dahin liefern die Lese-Funktionen hier `NotFound`.
use crate::einsatz::schwaerzung_nachlauf::zur_entfernung_vorgesehen_sql;
use crate::error::AppError;
use chrono::{DateTime, Duration, Utc};
use sha2::{Digest, Sha256};
use sqlx::{SqliteConnection, SqlitePool};

/// Karenz (Stunden), die ein verwaister Anhang „überleben" darf, bevor der Sweep ihn
/// entfernt — großzügig gewählt, damit ein regulärer Upload→Senden-Ablauf (Anhang wird
/// beim Nachricht-Senden verknüpft) nie in die Löschung läuft.
pub const VERWAISTE_KARENZ_STUNDEN: i64 = 24;

/// Projektion der Anzeige-Spalten (ohne `daten`/`sha256`).
const ANZEIGE_SELECT: &str =
    "SELECT id, einsatz_id, dateiname, mime, groesse, hochgeladen_von, erstellt_at FROM anhang";

/// Hex-Kodierung (kleingeschrieben) ohne externe Crate.
fn hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

/// SHA-256 der Bytes als Hex-String — Integritäts-/Dedup-Schlüssel und künftiger
/// Cache-Key des AV-Scan-Ergebnisses (LFH-114).
pub fn sha256_hex(daten: &[u8]) -> String {
    hex(&Sha256::digest(daten))
}

/// Lädt die Anzeige eines Anhangs. `NotFound`, wenn er nicht existiert oder zur Entfernung
/// vorgesehen ist (LFH-905).
pub async fn anzeige_laden(pool: &SqlitePool, id: i64) -> Result<AnhangAnzeige, AppError> {
    sqlx::query_as::<_, AnhangAnzeige>(sqlx::AssertSqlSafe(format!(
        "{ANZEIGE_SELECT} WHERE id = ? AND NOT {}",
        zur_entfernung_vorgesehen_sql("anhang")
    )))
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

/// Persistiert einen Anhang (Bytes als BLOB) und liefert seine Anzeige.
/// `groesse` und `sha256` werden serverseitig aus den Bytes berechnet. Der INSERT selbst
/// liegt in [`anlegen_tx`], damit es ihn nur einmal gibt.
pub async fn anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    hochgeladen_von: i64,
    dateiname: &str,
    mime: &str,
    daten: &[u8],
) -> Result<AnhangAnzeige, AppError> {
    let id = {
        let mut conn = pool.acquire().await?;
        anlegen_tx(
            &mut conn,
            einsatz_id,
            hochgeladen_von,
            dateiname,
            mime,
            daten,
        )
        .await?
    };
    anzeige_laden(pool, id).await
}

/// Persistiert einen Anhang INNERHALB einer offenen Transaktion und liefert die neue `id`
/// (LFH-632: Dokument-Ablage legt Anhang, Dokument und ETB-Eintrag atomar an). Die
/// Pool-Variante [`anlegen`] bleibt für den Chat-Upload.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    hochgeladen_von: i64,
    dateiname: &str,
    mime: &str,
    daten: &[u8],
) -> Result<i64, AppError> {
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
         VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(dateiname)
    .bind(mime)
    .bind(daten.len() as i64)
    .bind(sha256_hex(daten))
    .bind(daten)
    .bind(hochgeladen_von)
    .fetch_one(&mut *conn)
    .await?;
    Ok(id)
}

/// Lädt die Download-Metadaten OHNE die Bytes: `(dateiname, mime, sha256)`. Speist die
/// Cache-Header (ETag/Content-Type/Content-Disposition) und erlaubt die
/// `If-None-Match`-304-Kurzschluss-Antwort, ohne den (teuren) BLOB zu lesen (LFH-258).
/// `NotFound`, wenn der Anhang nicht existiert oder zur Entfernung vorgesehen ist (LFH-905).
pub async fn meta_fuer_download(
    pool: &SqlitePool,
    id: i64,
) -> Result<(String, String, String), AppError> {
    sqlx::query_as::<_, (String, String, String)>(sqlx::AssertSqlSafe(format!(
        "SELECT dateiname, mime, sha256 FROM anhang WHERE id = ? AND NOT {}",
        zur_entfernung_vorgesehen_sql("anhang")
    )))
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

/// Lädt die Bytes eines Anhangs für den Download: `(dateiname, mime, daten)`.
/// `NotFound`, wenn der Anhang nicht existiert oder zur Entfernung vorgesehen ist (LFH-905).
pub async fn laden_bytes(
    pool: &SqlitePool,
    id: i64,
) -> Result<(String, String, Vec<u8>), AppError> {
    sqlx::query_as::<_, (String, String, Vec<u8>)>(sqlx::AssertSqlSafe(format!(
        "SELECT dateiname, mime, daten FROM anhang WHERE id = ? AND NOT {}",
        zur_entfernung_vorgesehen_sql("anhang")
    )))
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

/// Prüft, ob ein Anhang zum angegebenen Einsatz gehört (Schutz gegen
/// Cross-Einsatz-Zugriff beim Download und beim Verknüpfen). Ein zur Entfernung vorgesehener
/// Anhang gehört zu keinem mehr (LFH-905): so endet ein Abruf schon am ersten Gate mit 404, vor
/// jedem Lese-Audit.
pub async fn gehoert_anhang_zu_einsatz(
    pool: &SqlitePool,
    anhang_id: i64,
    einsatz_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT 1 FROM anhang WHERE id = ? AND einsatz_id = ? AND NOT {}",
        zur_entfernung_vorgesehen_sql("anhang")
    )))
    .bind(anhang_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?;
    Ok(treffer.is_some())
}

/// Hard-Delete eines Anhangs, einsatz-gescopt (Ownership: `AND einsatz_id = ?` weist
/// fremde Anhänge ab). Der `ON DELETE CASCADE`-FK räumt die `chat_nachricht_anhang`-
/// Verknüpfungen automatisch mit. `NotFound`, wenn keine Zeile getroffen wird
/// (unbekannter oder fremder Anhang) — Freigabepfad gegen monotones Wachstum (LFH-250).
///
/// **Dokument-gebundene Anhänge löscht diese Funktion nie** (LFH-632): die Route weist sie
/// vorher mit 422 ab, der `NOT EXISTS`-Riegel im DELETE hält dasselbe atomar, auch für
/// künftige Aufrufer ohne die Routenprüfung und im Fenster zwischen `linker_stand` und
/// DELETE. Ohne ihn räumte `einsatz_dokument.anhang_id … ON DELETE CASCADE` die
/// Dokument-Zeile still mit weg — am Soft-Delete und seinem ETB-Nachweis vorbei. Der Fall
/// liefert `NotFound`, nicht 422: über DIESEN Pfad ist die Zeile nicht löschbar, und aus
/// `rows_affected() == 0` ist „unbekannt" von „gebunden" nicht zu trennen, ohne eine zweite
/// Abfrage, die das Rennen wieder öffnete. Im Rennfall antwortet die Route also 404.
///
/// **Dasselbe gilt für jeden modulgebundenen Linker** ([`MODUL_LINKER`]): ETB-Anhänge
/// (LFH-117) sind bis zur Schwärzung unveränderlich wie der Eintrag, Schaden-Anhänge (LFH-21)
/// werden am Schaden mit Nachweis entfernt; die CASCADE nähme sonst still die Verknüpfung
/// mit. Der Chat steht nicht im Riegel — seine Verknüpfungen räumt die CASCADE bewusst.
pub async fn loeschen(pool: &SqlitePool, einsatz_id: i64, id: i64) -> Result<(), AppError> {
    let betroffen = sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM anhang WHERE id = ? AND einsatz_id = ? AND NOT {}",
        modul_gebunden_sql("anhang")
    )))
    .bind(id)
    .bind(einsatz_id)
    .execute(pool)
    .await?
    .rows_affected();
    if betroffen == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Ein **modulgebundener** Linker auf `anhang` (LFH-21, design.md D2): die Datei gehört einem
/// Fachmodul, ist nur über dessen Route ladbar, generisch nicht löschbar, für den Sweep nie
/// verwaist und an keinen zweiten Linker bindbar. Jede Tabelle trägt eine Spalte `anhang_id`.
#[derive(Debug, PartialEq, Eq)]
pub struct ModulLinker {
    /// Tabellenname des Linkers (Compile-Zeit-Konstante, geht in SQL-Texte).
    pub tabelle: &'static str,
    /// Meldung des generischen DELETE (422) für eine Datei dieses Linkers.
    pub loesch_meldung: &'static str,
    /// Kurzname für die Bindungsmeldung des ETB ([`gebunden_meldung`]).
    pub ort: &'static str,
}

/// **Das Register der modulgebundenen Linker** (LFH-21). Ein neuer Linker auf `anhang`
/// braucht hier genau einen Eintrag; daraus beziehen alle Stellen, die jeden Linker kennen
/// müssen, ihre Bedingung: [`LinkerStand`]/[`linker_stand`], [`sweep_verwaiste`],
/// [`loeschen`], `chat::repo::anlegen_mit_anhaengen` und `etb::repo::pruefe_anhaenge`. Der
/// Guard `jeder_fremdschluessel_auf_anhang_ist_registriert` vergleicht die Liste mit allen
/// Fremdschlüsseln auf `anhang` und wird rot, sobald eine Tabelle fehlt.
///
/// Der Chat (`chat_nachricht_anhang`) steht bewusst NICHT hier: n : m, Tombstone-Regel, und
/// der generische Upload/Download ist sein Weg. Wer eine Chat-Datei ins ETB heraufstuft,
/// bindet eine KOPIE (`etb::repo::anhaenge_kopieren_tx`, LFH-700) und braucht deshalb keine
/// Ausnahme hier. Die Reihenfolge ist die der Meldung in
/// [`gebunden_meldung`].
pub const MODUL_LINKER: &[ModulLinker] = &[
    ModulLinker {
        tabelle: "einsatz_dokument",
        loesch_meldung: "Anhang gehört zur Dokumentenablage und wird dort entfernt",
        ort: "Dokumentenablage",
    },
    // LLH-2292: eine Datei im Dokumenten-Eingang (offen oder verworfen). Ohne diesen Eintrag wäre
    // sie generisch ladbar, auch für die Mitarbeit, die nur ihre eigenen Eingänge sieht.
    ModulLinker {
        tabelle: "dokument_eingang",
        loesch_meldung:
            "Anhang liegt im Dokumenten-Eingang und wird dort übernommen oder verworfen",
        ort: "Dokumenten-Eingang",
    },
    ModulLinker {
        tabelle: "etb_eintrag_anhang",
        loesch_meldung: "Anhang gehört zu einem ETB-Eintrag und ist unveränderlich",
        ort: "ETB-Eintrag",
    },
    ModulLinker {
        tabelle: "einsatz_schaden_anhang",
        loesch_meldung: "Anhang gehört zu einem Schaden und wird dort entfernt",
        ort: "Schaden",
    },
    ModulLinker {
        tabelle: "einsatz_tier_anhang",
        loesch_meldung: "Anhang gehört zu einem Tier und wird dort entfernt",
        ort: "Tier",
    },
    ModulLinker {
        tabelle: "uhs_anhang",
        loesch_meldung: "Anhang gehört zu einer Unfallhilfsstelle und wird dort entfernt",
        ort: "Unfallhilfsstelle",
    },
    // LFH-757: Personen-Anhänge. Ohne diesen Eintrag wäre eine Personen-Datei für die ablegende
    // Person generisch ladbar — am Lese-Audit der Personenroute vorbei.
    ModulLinker {
        tabelle: "einsatz_person_anhang",
        loesch_meldung: "Anhang gehört zu einer Person und wird dort entfernt",
        ort: "Person",
    },
    // LFH-1028: Bild-Anlagen an Lagebericht und Befehl. Ohne Eintrag fiele eine Anlage dem
    // Sweep zum Opfer und wäre generisch lad- und löschbar.
    ModulLinker {
        tabelle: "lagebericht_anlage",
        loesch_meldung: "Anhang ist Anlage eines Lageberichts und wird dort entfernt",
        ort: "Lagebericht",
    },
    ModulLinker {
        tabelle: "befehl_anlage",
        loesch_meldung: "Anhang ist Anlage eines Befehls und wird dort entfernt",
        ort: "Befehl",
    },
];

/// Positiver SQL-Baustein: „der Anhang `{alias}` hängt an einem modulgebundenen Linker" —
/// `(EXISTS (SELECT 1 FROM einsatz_dokument x WHERE x.anhang_id = {alias}.id) OR …)`. Die
/// Aufrufer negieren (`NOT …`) oder verodern ihn; eine Negation als Baustein passte nicht in
/// `etb::repo::pruefe_anhaenge`, das die Bindung als WERT neben `hochgeladen_von` liest.
///
/// Der Text entsteht aus Compile-Zeit-Konstanten (Register und Alias-Literal des Aufrufers);
/// kein Eingabewert gelangt hinein. Aufrufer reichen ihn über `sqlx::AssertSqlSafe` weiter.
pub fn modul_gebunden_sql(alias: &str) -> String {
    let teile: Vec<String> = MODUL_LINKER
        .iter()
        .map(|l| {
            format!(
                "EXISTS (SELECT 1 FROM {} x WHERE x.anhang_id = {alias}.id)",
                l.tabelle
            )
        })
        .collect();
    format!("({})", teile.join(" OR "))
}

/// Die 422-Meldung „bereits gebunden" des ETB (`etb::repo::pruefe_anhaenge`), aus dem Chat
/// und den `ort`-Namen des Registers gebaut — ein neuer Linker erweitert sie ohne Handarbeit.
pub fn gebunden_meldung() -> String {
    let mut orte: Vec<&str> = vec!["Chat-Nachricht"];
    orte.extend(MODUL_LINKER.iter().map(|l| l.ort));
    let letzter = orte.pop().unwrap_or_default();
    let liste = if orte.is_empty() {
        letzter.to_string()
    } else {
        format!("{} oder {letzter}", orte.join(", "))
    };
    format!("Anhang ist bereits gebunden ({liste})")
}

/// Tabelle des Chat-Linkers — die eine Ausnahme neben [`MODUL_LINKER`].
pub const CHAT_LINKER: &str = "chat_nachricht_anhang";

/// Wer einen Anhang referenziert — über ALLE Linker aggregiert (LFH-116 → LFH-632 → LFH-21).
/// Vorher lag diese Frage chat-lokal in `chat::repo` und kannte nur einen Linker; seit LFH-21
/// kommen die modulgebundenen Linker aus dem Register [`MODUL_LINKER`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LinkerStand {
    /// Verknüpfungen über `chat_nachricht_anhang`.
    pub chat_gesamt: i64,
    /// Davon an nicht soft-gelöschten Nachrichten.
    pub chat_lebend: i64,
    /// Der modulgebundene Linker, an dem der Anhang hängt (gelöscht oder nicht) — `None`,
    /// wenn an keinem. Jeder dieser Linker hält `anhang_id UNIQUE`, also höchstens einer.
    pub modul: Option<&'static ModulLinker>,
}

impl LinkerStand {
    /// Der Anhang gehört einem Fachmodul (Dokumentenablage, ETB-Eintrag, Schaden …): nur
    /// über dessen Route erreichbar, generisch nicht löschbar.
    pub fn ist_modul_gebunden(&self) -> bool {
        self.modul.is_some()
    }

    /// Ob der **generische** Download (`GET /anhaenge/{aid}`) gesperrt ist:
    /// (a) ein modulgebundener Anhang ist nur über die modul-gegatete Route seines Moduls
    ///     ladbar — die generische Route ist modul-los (`PFAD_KEY … None`) und wäre sonst ein
    ///     Bypass für ein ausgeblendetes Modul und für soft-gelöschte Einträge (LFH-632,
    ///     LFH-117, LFH-21);
    /// (b) Chat-Tombstone (LFH-116): an ≥ 1 Nachricht verknüpft und ALLE tragen den
    ///     Tombstone. Ein verwaister Anhang (Upload→Senden) bleibt ladbar.
    pub fn generischer_download_gesperrt(&self) -> bool {
        self.ist_modul_gebunden() || (self.chat_gesamt > 0 && self.chat_lebend == 0)
    }

    /// An mindestens einer Chat-Nachricht verknüpft, lebend oder gelöscht: die Datei gehört dem
    /// Chat, die generische Route bedient sie nur mit dessen Freigabe (LLH-2195, DATEI-02).
    pub fn ist_chat_gebunden(&self) -> bool {
        self.chat_gesamt > 0
    }

    /// An KEINEM Linker gebunden: hochgeladen, aber (noch) nicht gesendet oder erfasst. Die
    /// generische Route bedient einen solchen Anhang nur für die hochladende Person
    /// (LFH-117, Review C1) — wem er gehören wird, steht erst mit dem Linker fest.
    pub fn ist_ungebunden(&self) -> bool {
        self.chat_gesamt == 0 && self.modul.is_none()
    }
}

/// Wer den Anhang hochgeladen hat (`None`: unbekannt).
pub async fn hochgeladen_von(pool: &SqlitePool, anhang_id: i64) -> Result<Option<i64>, AppError> {
    sqlx::query_scalar("SELECT hochgeladen_von FROM anhang WHERE id = ?")
        .bind(anhang_id)
        .fetch_optional(pool)
        .await
        .map_err(Into::into)
}

/// Aggregiert die Linker eines Anhangs in EINER Abfrage: Chat gesamt/lebend und je
/// Registereintrag ([`MODUL_LINKER`]) eine Zählung. Ein unbekannter Anhang liefert lauter
/// Nullen — die Existenz prüft der Aufrufer vorher (`gehoert_anhang_zu_einsatz`).
pub async fn linker_stand(pool: &SqlitePool, anhang_id: i64) -> Result<LinkerStand, AppError> {
    use sqlx::Row;
    let modul_zaehler: String = MODUL_LINKER
        .iter()
        .map(|l| {
            format!(
                ", (SELECT COUNT(*) FROM {} WHERE anhang_id = ?1)",
                l.tabelle
            )
        })
        .collect();
    let zeile = sqlx::query(sqlx::AssertSqlSafe(format!(
        "SELECT \
           (SELECT COUNT(*) FROM chat_nachricht_anhang WHERE anhang_id = ?1), \
           (SELECT COUNT(*) FROM chat_nachricht_anhang cna \
              JOIN chat_nachricht n ON n.id = cna.nachricht_id \
             WHERE cna.anhang_id = ?1 AND n.geloescht_at IS NULL)\
           {modul_zaehler}"
    )))
    .bind(anhang_id)
    .fetch_one(pool)
    .await?;
    let mut modul = None;
    for (i, linker) in MODUL_LINKER.iter().enumerate() {
        if zeile.try_get::<i64, _>(2 + i)? > 0 {
            modul = Some(linker);
            break;
        }
    }
    Ok(LinkerStand {
        chat_gesamt: zeile.try_get(0)?,
        chat_lebend: zeile.try_get(1)?,
        modul,
    })
}

/// Löscht „verwaiste" Anhänge — an KEINEN Linker gebunden (weder am Chat noch an einem
/// Eintrag von [`MODUL_LINKER`]), z. B. hochgeladen aber nie gesendet oder nie erfasst —, deren Upload länger als
/// [`VERWAISTE_KARENZ_STUNDEN`] zurückliegt. Gegen monotones BLOB-Wachstum (LFH-250).
/// Injiziertes `jetzt` = deterministisch testbar; der `WHERE`-Guard macht wiederholte Läufe
/// idempotent. Liefert die Anzahl gelöschter Anhänge.
///
/// **Jeder Linker gehört in diese Bedingung** — der Chat (LFH-102) als eigenes `NOT EXISTS`,
/// alle modulgebundenen über das Register ([`MODUL_LINKER`], LFH-21). Ein fehlender Linker
/// macht keinen Fehler, sondern löscht dort gebundene Dateien nach der Karenz still — die
/// Tests `sweep_verwaiste_haelt_{dokument,etb,schaden}_gebundene_anhaenge` pinnen das.
/// Ein soft-gelöschtes Dokument ist bewusst KEIN Orphan (Beweissicherung, LFH-632 E1).
///
/// **Zur Entfernung vorgesehene Anhänge übergeht der Sweep** (LFH-905): nach der atomaren
/// Schwärzung haben sie keinen Linker mehr und sähen verwaist aus. Löschte der Sweep sie in
/// seinem einen `DELETE`, hielte er die Schreibsperre so lange wie vor dem Nachlauf; sie gehören
/// allein [`crate::einsatz::schwaerzung_nachlauf::entferne_vorgesehene`].
///
/// **In Einzelschritten** (LFH-928): je Anhang eine Transaktion, mit [`SWEEP_PAUSE`]
/// dazwischen, wie der Nachlauf der Schwärzung (LFH-905). Mit `secure_delete = ON` schreibt
/// jedes gelöschte MB ein MB genullter Seiten ins WAL (LFH-725); in einem `DELETE` hielte ein
/// Stau verwaister Fotos nach langem Stillstand die Schreibsperre so lange, dass
/// `write_retry!`-Schreibende aller Einsätze mit 503 aufgeben. Die Kandidaten werden einmal
/// außerhalb der Schreibsperre gesucht (ohne Index auf `erstellt_at` ein Scan über die ganze
/// Tabelle); das `DELETE` je Anhang trifft nur den Primärschlüssel und wiederholt die Bedingung,
/// damit ein inzwischen gebundener Anhang bleibt.
pub async fn sweep_verwaiste(pool: &SqlitePool, jetzt: DateTime<Utc>) -> Result<u64, AppError> {
    sweep_verwaiste_mit_pause(pool, jetzt, SWEEP_PAUSE).await
}

/// Pause zwischen zwei Transaktionen des Sweeps. Ohne sie nähme die Schleife die Sperre gleich
/// wieder, bevor ein wartender Schreibender (Busy-Handler) zum Zug kommt.
const SWEEP_PAUSE: std::time::Duration = std::time::Duration::from_millis(50);

/// [`sweep_verwaiste`] mit wählbarer Pause (Tests: null).
async fn sweep_verwaiste_mit_pause(
    pool: &SqlitePool,
    jetzt: DateTime<Utc>,
    pause: std::time::Duration,
) -> Result<u64, AppError> {
    let grenze = crate::zeit::formatiere_utc(jetzt - Duration::hours(VERWAISTE_KARENZ_STUNDEN));
    // Anhänge eines Spiegels bleiben (LLH-1492, design.md D10): ihre Verknüpfung kann noch
    // ausstehen, und ein Löschen scheiterte am Schutz-Trigger.
    let verwaist = format!(
        "anhang.erstellt_at < ? \
         AND NOT EXISTS \
             (SELECT 1 FROM chat_nachricht_anhang cna WHERE cna.anhang_id = anhang.id) \
         AND NOT {} \
         AND NOT {} \
         AND {}",
        modul_gebunden_sql("anhang"),
        zur_entfernung_vorgesehen_sql("anhang"),
        crate::einsatz::spiegel_filter::nicht_gespiegelt("anhang.einsatz_id")
    );
    let ids: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT id FROM anhang WHERE {verwaist} ORDER BY id"
    )))
    .bind(&grenze)
    .fetch_all(pool)
    .await?;
    let sql = format!("DELETE FROM anhang WHERE id = ? AND {verwaist}");
    let mut geloescht = 0;
    for (i, id) in ids.into_iter().enumerate() {
        if i > 0 {
            tokio::time::sleep(pause).await;
        }
        geloescht += crate::write_retry!(pool, |conn| {
            Ok(sqlx::query(sqlx::AssertSqlSafe(sql.clone()))
                .bind(id)
                .bind(&grenze)
                .execute(&mut *conn)
                .await?
                .rows_affected())
        })?;
    }
    Ok(geloescht)
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        let benutzer_id: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leitung', 'leit', 'h') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let einsatz_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        (benutzer_id, einsatz_id)
    }

    #[test]
    fn sha256_hex_ist_stabil() {
        // Bekannter Vektor: SHA-256 der leeren Eingabe.
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }

    #[tokio::test]
    async fn anlegen_und_laden_roundtrip() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;

        let bytes = b"PDF-Inhalt";
        let a = anlegen(
            &pool,
            einsatz,
            benutzer,
            "lage.pdf",
            "application/pdf",
            bytes,
        )
        .await
        .unwrap();
        assert_eq!(a.dateiname, "lage.pdf");
        assert_eq!(a.mime, "application/pdf");
        assert_eq!(a.groesse, bytes.len() as i64);

        let (name, mime, daten) = laden_bytes(&pool, a.id).await.unwrap();
        assert_eq!(name, "lage.pdf");
        assert_eq!(mime, "application/pdf");
        assert_eq!(daten, bytes);
    }

    #[tokio::test]
    async fn gehoert_anhang_zu_einsatz_prueft_zugehoerigkeit() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = anlegen(&pool, einsatz, benutzer, "f.png", "image/png", b"x")
            .await
            .unwrap();

        assert!(gehoert_anhang_zu_einsatz(&pool, a.id, einsatz)
            .await
            .unwrap());
        assert!(!gehoert_anhang_zu_einsatz(&pool, a.id, 999).await.unwrap());
        assert!(!gehoert_anhang_zu_einsatz(&pool, 12345, einsatz)
            .await
            .unwrap());
    }

    #[tokio::test]
    async fn laden_bytes_unbekannt_ist_notfound() {
        let pool = crate::db::test_pool().await;
        setup(&pool).await;
        assert!(matches!(
            laden_bytes(&pool, 999).await.unwrap_err(),
            AppError::NotFound
        ));
    }

    fn t(s: &str) -> DateTime<Utc> {
        crate::zeit::parse_utc(s).unwrap()
    }

    /// Verwaisten Anhang mit kontrolliertem `erstellt_at` direkt einfügen (umgeht
    /// `anlegen`s `datetime('now')`), um die Karenz-Grenze deterministisch zu prüfen.
    async fn anhang_mit_zeit(
        pool: &SqlitePool,
        einsatz_id: i64,
        von: i64,
        name: &str,
        erstellt_at: &str,
    ) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO anhang \
                (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von, erstellt_at) \
             VALUES (?, ?, 'application/pdf', 3, 'deadbeef', ?, ?, ?) RETURNING id",
        )
        .bind(einsatz_id)
        .bind(name)
        .bind(b"ABC".as_slice())
        .bind(von)
        .bind(erstellt_at)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn sweep_verwaiste_loescht_alte_orphans_haelt_junge() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;

        // Zwei verwaiste Anhänge (nie an eine Nachricht gehängt), unterschiedlich alt.
        let alt = anhang_mit_zeit(&pool, einsatz, von, "alt.pdf", "2026-01-01 00:00:00").await;
        let jung = anhang_mit_zeit(&pool, einsatz, von, "jung.pdf", "2026-06-15 12:00:00").await;

        // jetzt = 2026-06-16 00:00:00 → Karenz-Grenze (24h) = 2026-06-15 00:00:00.
        let geloescht = sweep_verwaiste(&pool, t("2026-06-16 00:00:00"))
            .await
            .unwrap();
        assert_eq!(geloescht, 1, "nur der alte verwaiste Anhang wird gelöscht");

        assert!(
            anzeige_laden(&pool, alt).await.is_err(),
            "alter Orphan ist gelöscht"
        );
        assert!(
            anzeige_laden(&pool, jung).await.is_ok(),
            "junger Orphan bleibt (innerhalb Karenz)"
        );

        // Zweiter Lauf ohne neue Fälligkeit ist idempotent (0 gelöscht).
        let zweiter = sweep_verwaiste(&pool, t("2026-06-16 00:00:00"))
            .await
            .unwrap();
        assert_eq!(zweiter, 0, "idempotent: kein erneutes Löschen");
    }

    /// LFH-928: der Sweep räumt in einem Lauf alle fälligen Anhänge ab, einzeln je Transaktion
    /// (die Grenze je Transaktion misst `sweep_haelt_jede_transaktion_auf_einen_anhang` im
    /// Purge-Lauf).
    #[tokio::test]
    async fn sweep_verwaiste_loescht_einzeln_alle_faelligen() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        for i in 0..5 {
            anhang_mit_zeit(
                &pool,
                einsatz,
                von,
                &format!("{i}.pdf"),
                "2026-01-01 00:00:00",
            )
            .await;
        }
        let jung = anhang_mit_zeit(&pool, einsatz, von, "jung.pdf", "2026-06-15 12:00:00").await;

        let geloescht =
            sweep_verwaiste_mit_pause(&pool, t("2026-06-16 00:00:00"), std::time::Duration::ZERO)
                .await
                .unwrap();
        assert_eq!(geloescht, 5, "alle fälligen in einem Lauf");
        let rest: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM anhang")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(rest, 1, "nur der junge bleibt");
        assert!(anzeige_laden(&pool, jung).await.is_ok());
    }

    /// Hängt einen Anhang als Dokument an (direkter INSERT, inkl. ETB-Pflicht-FK).
    async fn als_dokument(
        pool: &SqlitePool,
        einsatz_id: i64,
        von: i64,
        anhang_id: i64,
        geloescht: bool,
    ) {
        let etb_id: i64 = sqlx::query_scalar(
            "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (?, (SELECT COALESCE(MAX(lfd_nr), 0) + 1 FROM etb_eintrag WHERE einsatz_id = ?), \
                     'system', 'Dokument abgelegt', ?, datetime('now')) RETURNING id",
        )
        .bind(einsatz_id)
        .bind(einsatz_id)
        .bind(von)
        .fetch_one(pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO einsatz_dokument \
               (einsatz_id, anhang_id, kategorie, titel, etb_eintrag_id, abgelegt_von_id, geloescht_at) \
             VALUES (?, ?, 'foto', 'Titel', ?, ?, CASE WHEN ? THEN datetime('now') END)",
        )
        .bind(einsatz_id)
        .bind(anhang_id)
        .bind(etb_id)
        .bind(von)
        .bind(geloescht)
        .execute(pool)
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn sweep_verwaiste_haelt_dokument_gebundene_anhaenge() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let dok = anhang_mit_zeit(&pool, einsatz, von, "plan.pdf", "2026-01-01 00:00:00").await;
        let geloeschtes_dok =
            anhang_mit_zeit(&pool, einsatz, von, "alt.pdf", "2026-01-01 00:00:00").await;
        als_dokument(&pool, einsatz, von, dok, false).await;
        als_dokument(&pool, einsatz, von, geloeschtes_dok, true).await;

        let geloescht = sweep_verwaiste(&pool, t("2026-06-16 00:00:00"))
            .await
            .unwrap();

        assert_eq!(
            geloescht, 0,
            "ein Dokument ist kein Orphan — auch ein soft-gelöschtes nicht"
        );
        assert!(anzeige_laden(&pool, dok).await.is_ok());
        assert!(anzeige_laden(&pool, geloeschtes_dok).await.is_ok());
    }

    #[tokio::test]
    async fn loeschen_verweigert_dokument_gebundene_anhaenge() {
        // LFH-632: die Route weist dokument-gebundene Anhänge mit 422 ab; der Repo-Riegel
        // hält dasselbe auch ohne sie (und im Fenster zwischen Linker-Prüfung und DELETE).
        // Ohne ihn räumte die CASCADE die `einsatz_dokument`-Zeile still mit weg.
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let frei = anhang_mit_zeit(&pool, einsatz, von, "a.pdf", "2026-01-01 00:00:00").await;
        let dok = anhang_mit_zeit(&pool, einsatz, von, "b.pdf", "2026-01-01 00:00:00").await;
        als_dokument(&pool, einsatz, von, dok, false).await;

        assert!(matches!(
            loeschen(&pool, einsatz, dok).await.unwrap_err(),
            AppError::NotFound
        ));
        assert!(
            anzeige_laden(&pool, dok).await.is_ok(),
            "Dokument-Anhang bleibt"
        );
        let dokumente: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_dokument WHERE anhang_id = ?")
                .bind(dok)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(dokumente, 1, "die Dokument-Zeile bleibt (keine CASCADE)");

        // Gegenaussage: ein freier Anhang desselben Einsatzes wird gelöscht.
        loeschen(&pool, einsatz, frei).await.unwrap();
        assert!(anzeige_laden(&pool, frei).await.is_err());
    }

    #[tokio::test]
    async fn linker_stand_zaehlt_beide_linker() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let frei = anhang_mit_zeit(&pool, einsatz, von, "a.pdf", "2026-01-01 00:00:00").await;
        let dok = anhang_mit_zeit(&pool, einsatz, von, "b.pdf", "2026-01-01 00:00:00").await;
        als_dokument(&pool, einsatz, von, dok, false).await;

        let s = linker_stand(&pool, frei).await.unwrap();
        assert_eq!((s.chat_gesamt, s.chat_lebend, s.modul), (0, 0, None));
        assert!(!s.ist_modul_gebunden());
        assert!(
            !s.generischer_download_gesperrt(),
            "verwaist bleibt ladbar (Upload→Senden)"
        );

        let s = linker_stand(&pool, dok).await.unwrap();
        assert_eq!(s.modul.map(|l| l.tabelle), Some("einsatz_dokument"));
        assert!(s.ist_modul_gebunden());
        assert!(
            s.generischer_download_gesperrt(),
            "Dokument-Anhang nur über die Modul-Route"
        );
    }

    #[test]
    fn ungebunden_heisst_an_keinem_linker() {
        let null = LinkerStand {
            chat_gesamt: 0,
            chat_lebend: 0,
            modul: None,
        };
        assert!(null.ist_ungebunden());
        // Auch ein toter Chat-Linker bindet: der Tombstone sperrt dann ohnehin (LFH-116).
        let mut gebundene = vec![LinkerStand {
            chat_gesamt: 1,
            ..null
        }];
        // Jeder Registereintrag bindet (Dokument, ETB, …).
        gebundene.extend(MODUL_LINKER.iter().map(|l| LinkerStand {
            modul: Some(l),
            ..null
        }));
        for gebunden in gebundene {
            assert!(!gebunden.ist_ungebunden(), "{gebunden:?}");
        }
    }

    #[test]
    fn generischer_download_gesperrt_folgt_dem_chat_tombstone() {
        let nur_tot = LinkerStand {
            chat_gesamt: 2,
            chat_lebend: 0,
            modul: None,
        };
        let einer_lebt = LinkerStand {
            chat_gesamt: 2,
            chat_lebend: 1,
            modul: None,
        };
        assert!(nur_tot.generischer_download_gesperrt());
        assert!(!einer_lebt.generischer_download_gesperrt());
        // Ein modulgebundener Linker hat Vorrang: auch eine lebende Chat-Verknüpfung öffnet
        // den generischen Download nicht (Dokument LFH-632, ETB LFH-117, …). Die Kreuzsperren
        // verhindern den Zustand, aber die Sperre darf nicht davon abhängen, dass es sie gibt.
        for l in MODUL_LINKER {
            let modul_und_lebender_chat = LinkerStand {
                chat_gesamt: 1,
                chat_lebend: 1,
                modul: Some(l),
            };
            assert!(
                modul_und_lebender_chat.generischer_download_gesperrt(),
                "{}",
                l.tabelle
            );
        }
    }

    #[test]
    fn gebunden_meldung_nennt_chat_und_jeden_registereintrag() {
        let m = gebunden_meldung();
        assert!(
            m.starts_with("Anhang ist bereits gebunden (Chat-Nachricht, "),
            "{m}"
        );
        for l in MODUL_LINKER {
            assert!(m.contains(l.ort), "{m} nennt {} nicht", l.ort);
        }
    }

    #[test]
    fn modul_gebunden_sql_verodert_jeden_registereintrag() {
        let sql = modul_gebunden_sql("a");
        assert!(sql.starts_with('(') && sql.ends_with(')'), "{sql}");
        for l in MODUL_LINKER {
            assert!(
                sql.contains(&format!("FROM {} x WHERE x.anhang_id = a.id", l.tabelle)),
                "{sql}"
            );
        }
        assert_eq!(sql.matches(" OR ").count(), MODUL_LINKER.len() - 1);
    }

    /// LFH-21, design.md D2: jede Tabelle mit einem Fremdschlüssel auf `anhang` ist entweder
    /// der Chat-Linker oder steht im Register. Ein neuer Linker ohne Registereintrag gälte
    /// sonst als „ungebunden": der Sweep löschte seine Dateien nach der Karenz, und die
    /// hochladende Person könnte sie über die generische Route laden und hart löschen (D12).
    ///
    /// **Grenze:** gesehen werden nur DEKLARIERTE Fremdschlüssel (`REFERENCES anhang`). Eine
    /// Tabelle, die `anhang.id` ohne `REFERENCES` speichert, entgeht dem Guard — dieselbe
    /// Grenze wie beim Schwärzungs-Guard.
    #[tokio::test]
    async fn jeder_fremdschluessel_auf_anhang_ist_registriert() {
        let pool = crate::db::test_pool().await;
        let zeilen: Vec<(String, String)> = sqlx::query_as(
            "SELECT m.name, f.\"from\" FROM sqlite_master m, pragma_foreign_key_list(m.name) f \
             WHERE m.type = 'table' AND f.\"table\" = 'anhang' ORDER BY m.name",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let mut in_db: Vec<&str> = zeilen.iter().map(|(t, _)| t.as_str()).collect();
        in_db.dedup();
        let mut erwartet: Vec<&str> = MODUL_LINKER.iter().map(|l| l.tabelle).collect();
        erwartet.push(CHAT_LINKER);
        erwartet.sort_unstable();
        assert_eq!(
            in_db, erwartet,
            "Tabellen mit FK auf anhang ≠ {{chat_nachricht_anhang}} ∪ MODUL_LINKER — \
             ein neuer Linker gehört ins Register (anhang::repo::MODUL_LINKER)"
        );
        for l in MODUL_LINKER {
            assert!(
                zeilen
                    .iter()
                    .any(|(t, spalte)| t == l.tabelle && spalte == "anhang_id"),
                "{} verweist nicht über eine Spalte anhang_id auf anhang",
                l.tabelle
            );
        }
    }

    // --- LFH-117: `etb_eintrag_anhang` als dritter Linker ---

    /// Hängt einen Anhang an einen frischen ETB-Eintrag (direkter INSERT).
    async fn als_etb(pool: &SqlitePool, einsatz_id: i64, von: i64, anhang_id: i64) -> i64 {
        let etb_id: i64 = sqlx::query_scalar(
            "INSERT INTO etb_eintrag (einsatz_id, lfd_nr, typ, inhalt, erfasser_id, ereigniszeit) \
             VALUES (?, (SELECT COALESCE(MAX(lfd_nr), 0) + 1 FROM etb_eintrag WHERE einsatz_id = ?), \
                     'meldung', 'Foto der Schadenstelle', ?, datetime('now')) RETURNING id",
        )
        .bind(einsatz_id)
        .bind(einsatz_id)
        .bind(von)
        .fetch_one(pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO etb_eintrag_anhang (eintrag_id, anhang_id) VALUES (?, ?)")
            .bind(etb_id)
            .bind(anhang_id)
            .execute(pool)
            .await
            .unwrap();
        etb_id
    }

    #[tokio::test]
    async fn linker_stand_zaehlt_den_etb_linker() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let frei = anhang_mit_zeit(&pool, einsatz, von, "a.jpg", "2026-01-01 00:00:00").await;
        let etb = anhang_mit_zeit(&pool, einsatz, von, "b.jpg", "2026-01-01 00:00:00").await;
        als_etb(&pool, einsatz, von, etb).await;

        let s = linker_stand(&pool, frei).await.unwrap();
        assert_eq!(s.modul, None);
        assert!(!s.ist_modul_gebunden());
        assert!(!s.generischer_download_gesperrt());

        let s = linker_stand(&pool, etb).await.unwrap();
        assert_eq!(s.modul.map(|l| l.tabelle), Some("etb_eintrag_anhang"));
        assert!(s.ist_modul_gebunden());
        assert!(
            s.generischer_download_gesperrt(),
            "ETB-Anhang nur über die ETB-Route ladbar"
        );
    }

    #[tokio::test]
    async fn sweep_verwaiste_haelt_etb_gebundene_anhaenge() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let etb = anhang_mit_zeit(&pool, einsatz, von, "foto.jpg", "2026-01-01 00:00:00").await;
        let frei = anhang_mit_zeit(&pool, einsatz, von, "frei.jpg", "2026-01-01 00:00:00").await;
        als_etb(&pool, einsatz, von, etb).await;

        let geloescht = sweep_verwaiste(&pool, t("2026-06-16 00:00:00"))
            .await
            .unwrap();

        assert_eq!(geloescht, 1, "nur der nie gebundene Anhang geht");
        assert!(
            anzeige_laden(&pool, etb).await.is_ok(),
            "ein ETB-Anhang ist kein Orphan, gleich wie alt"
        );
        assert!(anzeige_laden(&pool, frei).await.is_err());
    }

    #[tokio::test]
    async fn loeschen_verweigert_etb_gebundene_anhaenge() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let frei = anhang_mit_zeit(&pool, einsatz, von, "a.jpg", "2026-01-01 00:00:00").await;
        let etb = anhang_mit_zeit(&pool, einsatz, von, "b.jpg", "2026-01-01 00:00:00").await;
        als_etb(&pool, einsatz, von, etb).await;

        assert!(matches!(
            loeschen(&pool, einsatz, etb).await.unwrap_err(),
            AppError::NotFound
        ));
        assert!(anzeige_laden(&pool, etb).await.is_ok(), "ETB-Anhang bleibt");
        let links: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag_anhang WHERE anhang_id = ?")
                .bind(etb)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(links, 1, "die Verknüpfung bleibt (keine CASCADE)");

        loeschen(&pool, einsatz, frei).await.unwrap();
        assert!(anzeige_laden(&pool, frei).await.is_err());
    }

    // --- LFH-21: `einsatz_schaden_anhang` als vierter Linker ---

    /// Hängt einen Anhang an einen frischen Schaden (direkter INSERT); optional soft-gelöscht.
    async fn als_schaden(
        pool: &SqlitePool,
        einsatz_id: i64,
        von: i64,
        anhang_id: i64,
        geloescht: bool,
    ) {
        let schaden_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_schaden \
               (einsatz_id, registrier_nr, typ, ausmass, ort, erfasst_von, geaendert_von) \
             VALUES (?, (SELECT COALESCE(MAX(registrier_nr), 0) + 1 FROM einsatz_schaden \
                         WHERE einsatz_id = ?), 'sachschaden', 'gering', 'Hauptstr. 1', ?, ?) \
             RETURNING id",
        )
        .bind(einsatz_id)
        .bind(einsatz_id)
        .bind(von)
        .bind(von)
        .fetch_one(pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO einsatz_schaden_anhang \
               (einsatz_id, schaden_id, anhang_id, abgelegt_von_id, geloescht_at, geloescht_von_id) \
             VALUES (?, ?, ?, ?, CASE WHEN ? THEN datetime('now') END, CASE WHEN ? THEN ? END)",
        )
        .bind(einsatz_id)
        .bind(schaden_id)
        .bind(anhang_id)
        .bind(von)
        .bind(geloescht)
        .bind(geloescht)
        .bind(von)
        .execute(pool)
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn linker_stand_erkennt_schaden_linker() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let lebend = anhang_mit_zeit(&pool, einsatz, von, "dach.jpg", "2026-01-01 00:00:00").await;
        let entfernt = anhang_mit_zeit(&pool, einsatz, von, "alt.jpg", "2026-01-01 00:00:00").await;
        als_schaden(&pool, einsatz, von, lebend, false).await;
        als_schaden(&pool, einsatz, von, entfernt, true).await;

        // Auch ein ENTFERNTER (soft-gelöschter) Linker bindet: die Datei ist Beweisstück bis
        // zur Schwärzung und darf über keinen Weg ladbar werden (Spec „Anhang entfernen“).
        // Ein Filter auf lebende Linker in `linker_stand` machte sie für die ablegende Person
        // generisch ladbar (D12) — Review C2 zu LFH-21.
        for (a, fall) in [(lebend, "lebend"), (entfernt, "entfernt")] {
            let s = linker_stand(&pool, a).await.unwrap();
            assert_eq!(
                s.modul.map(|l| l.tabelle),
                Some("einsatz_schaden_anhang"),
                "{fall}"
            );
            assert!(s.ist_modul_gebunden(), "{fall}");
            assert!(
                !s.ist_ungebunden(),
                "{fall}: nie „ungebunden“ im Sinne von D12"
            );
            assert!(
                s.generischer_download_gesperrt(),
                "{fall}: Schaden-Anhang nur über die Schadensroute ladbar"
            );
        }
    }

    #[tokio::test]
    async fn sweep_verwaiste_haelt_schaden_gebundene_anhaenge() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let lebend = anhang_mit_zeit(&pool, einsatz, von, "a.jpg", "2026-01-01 00:00:00").await;
        let entfernt = anhang_mit_zeit(&pool, einsatz, von, "b.jpg", "2026-01-01 00:00:00").await;
        let frei = anhang_mit_zeit(&pool, einsatz, von, "c.jpg", "2026-01-01 00:00:00").await;
        als_schaden(&pool, einsatz, von, lebend, false).await;
        als_schaden(&pool, einsatz, von, entfernt, true).await;

        let geloescht = sweep_verwaiste(&pool, t("2026-06-16 00:00:00"))
            .await
            .unwrap();

        assert_eq!(geloescht, 1, "nur der nie gebundene Anhang geht");
        assert!(anzeige_laden(&pool, lebend).await.is_ok());
        assert!(
            anzeige_laden(&pool, entfernt).await.is_ok(),
            "ein entfernter Schaden-Anhang bleibt als Beweis bis zur Schwärzung"
        );
        assert!(anzeige_laden(&pool, frei).await.is_err());
    }

    #[tokio::test]
    async fn loeschen_verweigert_schaden_gebundene_anhaenge() {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let a = anhang_mit_zeit(&pool, einsatz, von, "dach.jpg", "2026-01-01 00:00:00").await;
        als_schaden(&pool, einsatz, von, a, false).await;

        assert!(matches!(
            loeschen(&pool, einsatz, a).await.unwrap_err(),
            AppError::NotFound
        ));
        assert!(
            anzeige_laden(&pool, a).await.is_ok(),
            "Schaden-Anhang bleibt"
        );
        let links: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_schaden_anhang WHERE anhang_id = ?")
                .bind(a)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(links, 1, "die Verknüpfung bleibt (keine CASCADE)");
    }

    // --- LFH-758: Tier- und UHS-Linker (Erfassungs-Anhänge) ---

    /// Legt einen frischen Besitzer im Einsatz an und liefert seine id.
    async fn besitzer(pool: &SqlitePool, tabelle: &str, einsatz_id: i64, von: i64) -> i64 {
        let sql = match tabelle {
            "einsatz_tier" => {
                "INSERT INTO einsatz_tier \
                   (einsatz_id, registrier_nr, spezies, erfasst_von, geaendert_von) \
                 VALUES (?1, (SELECT COALESCE(MAX(registrier_nr), 0) + 1 FROM einsatz_tier \
                              WHERE einsatz_id = ?1), 'hund', ?2, ?2) RETURNING id"
            }
            "uhs" => {
                "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
                 VALUES (?1, 'behandlungsplatz', 'BHP ' || (SELECT COUNT(*) + 1 FROM uhs), ?2, ?2) \
                 RETURNING id"
            }
            "einsatz_person" => {
                "INSERT INTO einsatz_person (einsatz_id, registrier_nr, erfasst_von, geaendert_von) \
                 VALUES (?1, (SELECT COALESCE(MAX(registrier_nr), 0) + 1 FROM einsatz_person \
                              WHERE einsatz_id = ?1), ?2, ?2) RETURNING id"
            }
            andere => panic!("kein Besitzer-Fixture für {andere}"),
        };
        sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .bind(einsatz_id)
            .bind(von)
            .fetch_one(pool)
            .await
            .unwrap()
    }

    /// Hängt einen Anhang an einen frischen Besitzer der Ablage `d`; optional soft-gelöscht.
    async fn als_erfassung(
        pool: &SqlitePool,
        d: &crate::anhang::erfassung::ErfassungsAblage,
        einsatz_id: i64,
        von: i64,
        anhang_id: i64,
        geloescht: bool,
    ) {
        let besitzer_id = besitzer(pool, d.besitzer_tabelle, einsatz_id, von).await;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO {} \
               (einsatz_id, {}, anhang_id, abgelegt_von_id, geloescht_at, geloescht_von_id) \
             VALUES (?, ?, ?, ?, CASE WHEN ? THEN datetime('now') END, CASE WHEN ? THEN ? END)",
            d.linker, d.besitzer_spalte
        )))
        .bind(einsatz_id)
        .bind(besitzer_id)
        .bind(anhang_id)
        .bind(von)
        .bind(geloescht)
        .bind(geloescht)
        .bind(von)
        .execute(pool)
        .await
        .unwrap();
    }

    /// Die drei Linker-Aussagen (LinkerStand, Sweep, generisches Löschen) für eine Ablage —
    /// auch ein ENTFERNTER Linker bindet (Beweis bis zur Schwärzung).
    async fn pruefe_erfassungs_linker(d: &crate::anhang::erfassung::ErfassungsAblage) {
        let pool = crate::db::test_pool().await;
        let (von, einsatz) = setup(&pool).await;
        let lebend = anhang_mit_zeit(&pool, einsatz, von, "a.jpg", "2026-01-01 00:00:00").await;
        let entfernt = anhang_mit_zeit(&pool, einsatz, von, "b.jpg", "2026-01-01 00:00:00").await;
        let frei = anhang_mit_zeit(&pool, einsatz, von, "c.jpg", "2026-01-01 00:00:00").await;
        als_erfassung(&pool, d, einsatz, von, lebend, false).await;
        als_erfassung(&pool, d, einsatz, von, entfernt, true).await;

        for (a, fall) in [(lebend, "lebend"), (entfernt, "entfernt")] {
            let s = linker_stand(&pool, a).await.unwrap();
            assert_eq!(s.modul.map(|l| l.tabelle), Some(d.linker), "{fall}");
            assert!(s.ist_modul_gebunden(), "{fall}");
            assert!(!s.ist_ungebunden(), "{fall}");
            assert!(s.generischer_download_gesperrt(), "{fall}");
        }

        assert!(matches!(
            loeschen(&pool, einsatz, lebend).await.unwrap_err(),
            AppError::NotFound
        ));
        let geloescht = sweep_verwaiste(&pool, t("2026-06-16 00:00:00"))
            .await
            .unwrap();
        assert_eq!(
            geloescht, 1,
            "{}: nur der nie gebundene Anhang geht",
            d.linker
        );
        assert!(anzeige_laden(&pool, lebend).await.is_ok());
        assert!(anzeige_laden(&pool, entfernt).await.is_ok());
        assert!(anzeige_laden(&pool, frei).await.is_err());
    }

    #[tokio::test]
    async fn tier_linker_bindet_haelt_im_sweep_und_verweigert_loeschen() {
        pruefe_erfassungs_linker(&crate::tier::anhang::TIER_ABLAGE).await;
    }

    #[tokio::test]
    async fn uhs_linker_bindet_haelt_im_sweep_und_verweigert_loeschen() {
        pruefe_erfassungs_linker(&crate::uhs::anhang::UHS_ABLAGE).await;
    }

    // Auch ein entfernter Personen-Linker bindet: sonst wäre die Datei für die ablegende Person
    // generisch ladbar — ohne Lese-Audit (LFH-757, design.md D12).
    #[tokio::test]
    async fn person_linker_bindet_haelt_im_sweep_und_verweigert_loeschen() {
        pruefe_erfassungs_linker(&crate::person::anhang::PERSON_ABLAGE).await;
    }
}
