use super::erwaehnung::Erwaehnung;
use super::{BezugTyp, ChatKanalAnzeige, ChatNachrichtAnzeige, DEFAULT_KANAL_NAME};
use crate::anhang::AnhangAnzeige;
use crate::error::AppError;
use crate::kommunikation::OBJEKT_CHAT_NACHRICHT;
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use std::collections::HashMap;

/// Lädt alle Kanäle eines Einsatzes und stellt sicher, dass mindestens der
/// Default-Kanal existiert (lazy-Anlage mit `default_ersteller_id` als Ersteller).
/// Das deckt Bestands-Einsätze ohne Backfill ab. Das `INSERT … WHERE NOT EXISTS`
/// verhindert ein Duplikat, falls bereits ein Kanal existiert.
pub async fn liste_kanaele(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer_id: i64,
) -> Result<Vec<ChatKanalAnzeige>, AppError> {
    sqlx::query(
        "INSERT INTO chat_kanal (einsatz_id, name, erstellt_von_id) \
         SELECT ?, ?, ? \
         WHERE NOT EXISTS (SELECT 1 FROM chat_kanal WHERE einsatz_id = ?)",
    )
    .bind(einsatz_id)
    .bind(DEFAULT_KANAL_NAME)
    .bind(benutzer_id)
    .bind(einsatz_id)
    .execute(pool)
    .await?;

    kanaele_lesen(pool, einsatz_id, benutzer_id).await
}

/// Ungelesen für einen Benutzer: eine Nachricht (Alias `n`) eines anderen, nicht gelöscht und
/// ohne Lesevermerk in der Zustellung (Alias `z`). Trägt EIN `?` für den Benutzer. EINMAL
/// definiert für [`kanaele_lesen`] und den Modulzähler [`ungelesen_gesamt`] (LFH-935).
macro_rules! ungelesen_sql {
    () => {
        "(n.autor_id <> ? AND n.geloescht_at IS NULL AND z.gelesen_at IS NULL)"
    };
}

/// Der Lesevermerk einer Nachricht für einen Benutzer (Alias `z`). Trägt zwei `?`: Objekttyp,
/// Benutzer.
macro_rules! zustellung_join_sql {
    () => {
        " LEFT JOIN kommunikation_zustellung z \
           ON z.einsatz_id = k.einsatz_id AND z.objekt_typ = ? AND z.objekt_id = n.id \
          AND z.empfaenger_id = ?"
    };
}

/// Die Kanäle eines Einsatzes mit Ungelesen-Zahl für `benutzer_id` — rein lesend, OHNE den
/// Standardkanal anzulegen (LFH-612). Der Modulzähler ruft sie bei jedem gezählten
/// Live-Ereignis; ein INSERT dort nähme bei jedem Abruf die Schreibsperre der Datenbank, auch
/// wenn es nichts einfügt. Fehlt der Standardkanal noch, gibt es auch nichts Ungelesenes.
/// Eine Quelle für das Ungelesen-Prädikat: [`liste_kanaele`] liest über diese Funktion.
pub async fn kanaele_lesen(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer_id: i64,
) -> Result<Vec<ChatKanalAnzeige>, AppError> {
    const SQL: &str = concat!(
        "SELECT k.id, k.einsatz_id, k.name, k.beschreibung, k.erstellt_von_id, \
                k.erstellt_at, k.archiviert_at, MAX(n.erstellt_at) AS letzte_nachricht_at, \
                COALESCE(SUM(CASE WHEN n.id IS NOT NULL AND ",
        ungelesen_sql!(),
        " THEN 1 ELSE 0 END), 0) AS ungelesen_anzahl \
         FROM chat_kanal k \
         LEFT JOIN chat_nachricht n ON n.kanal_id = k.id AND n.einsatz_id = k.einsatz_id",
        zustellung_join_sql!(),
        " WHERE k.einsatz_id = ? \
         GROUP BY k.id, k.einsatz_id, k.name, k.beschreibung, k.erstellt_von_id, \
                  k.erstellt_at, k.archiviert_at \
         ORDER BY k.erstellt_at, k.id"
    );
    sqlx::query_as::<_, ChatKanalAnzeige>(SQL)
        .bind(benutzer_id)
        .bind(OBJEKT_CHAT_NACHRICHT)
        .bind(benutzer_id)
        .bind(einsatz_id)
        .fetch_all(pool)
        .await
        .map_err(Into::into)
}

/// Modulzähler des Chats (LFH-935): ungelesene Nachrichten über alle Kanäle des Einsatzes in
/// EINEM `COUNT(*)`, ohne Gruppierung je Kanal. Dieselben Fragmente und dieselbe Kanalbindung
/// wie [`kanaele_lesen`]; rein lesend, legt keinen Standardkanal an. Bind-Reihenfolge:
/// Objekttyp, Benutzer (Zustellung), `einsatz_id`, Benutzer (Prädikat).
pub async fn ungelesen_gesamt(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer_id: i64,
) -> Result<i64, AppError> {
    const SQL: &str = concat!(
        "SELECT COUNT(*) FROM chat_kanal k \
         JOIN chat_nachricht n ON n.kanal_id = k.id AND n.einsatz_id = k.einsatz_id",
        zustellung_join_sql!(),
        " WHERE k.einsatz_id = ? AND ",
        ungelesen_sql!()
    );
    sqlx::query_scalar(SQL)
        .bind(OBJEKT_CHAT_NACHRICHT)
        .bind(benutzer_id)
        .bind(einsatz_id)
        .bind(benutzer_id)
        .fetch_one(pool)
        .await
        .map_err(Into::into)
}

/// Legt einen neuen Kanal an und liefert ihn als Anzeige.
pub async fn kanal_anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    ersteller_id: i64,
    name: &str,
    beschreibung: Option<&str>,
) -> Result<ChatKanalAnzeige, AppError> {
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO chat_kanal (einsatz_id, name, beschreibung, erstellt_von_id) \
         VALUES (?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(name)
    .bind(beschreibung)
    .bind(ersteller_id)
    .fetch_one(pool)
    .await?;

    sqlx::query_as::<_, ChatKanalAnzeige>(
        "SELECT id, einsatz_id, name, beschreibung, erstellt_von_id, erstellt_at, archiviert_at, \
                NULL AS letzte_nachricht_at, CAST(0 AS INTEGER) AS ungelesen_anzahl \
         FROM chat_kanal WHERE id = ?",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .map_err(Into::into)
}

/// Markiert alle aktuell vorhandenen, nicht selbst verfassten Nachrichten eines Kanals
/// für einen Benutzer gelesen. Der bestehende Zustell-Unterbau macht den Vorgang persistent
/// und idempotent; neue Nachrichten bleiben danach weiterhin ungelesen.
pub async fn kanal_gelesen_markieren(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
    kanal_id: i64,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<u64, AppError> {
    let ergebnis = sqlx::query(
        "INSERT INTO kommunikation_zustellung \
           (org_id, einsatz_id, objekt_typ, objekt_id, empfaenger_id, gelesen_at) \
         SELECT ?, n.einsatz_id, ?, n.id, ?, ? \
         FROM chat_nachricht n \
         WHERE n.einsatz_id = ? AND n.kanal_id = ? AND n.autor_id <> ? \
               AND n.geloescht_at IS NULL \
         ON CONFLICT(objekt_typ, objekt_id, empfaenger_id) DO UPDATE SET \
           gelesen_at = COALESCE(kommunikation_zustellung.gelesen_at, excluded.gelesen_at)",
    )
    .bind(org_id)
    .bind(OBJEKT_CHAT_NACHRICHT)
    .bind(benutzer_id)
    .bind(jetzt)
    .bind(einsatz_id)
    .bind(kanal_id)
    .bind(benutzer_id)
    .execute(pool)
    .await?;
    Ok(ergebnis.rows_affected())
}

/// Prüft, ob ein Kanal zum angegebenen Einsatz gehört (Schutz gegen Cross-Einsatz-Zugriff).
pub async fn gehoert_kanal_zu_einsatz(
    pool: &SqlitePool,
    kanal_id: i64,
    einsatz_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM chat_kanal WHERE id = ? AND einsatz_id = ?")
            .bind(kanal_id)
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?;
    Ok(treffer.is_some())
}

/// Standard-Seitengröße der Nachrichten-Abfrage.
pub const STANDARD_LIMIT: i64 = 100;
/// Maximale Seitengröße.
pub const MAX_LIMIT: i64 = 500;

/// Eingabedaten für eine neue Nachricht (bereits validiert/getrimmt vom Handler).
#[derive(Debug)]
pub struct NachrichtDaten<'a> {
    pub kanal_id: i64,
    pub inhalt: &'a str,
}

/// Filter-/Cursor-Parameter der Nachrichten-Abfrage.
#[derive(Debug)]
pub struct NachrichtFilter {
    pub kanal_id: i64,
    /// Cursor: nur Nachrichten mit `id <` diesem Wert (ältere Seite).
    pub before_id: Option<i64>,
    /// Cursor nach oben (LLH-1886): die Seite direkt über diesem Wert, geliefert absteigend wie
    /// jede Seite. Nie zusammen mit `before_id` (der Handler weist das ab).
    pub after_id: Option<i64>,
    pub limit: i64,
}

/// SELECT-Projektion einer Nachricht inkl. Autor-Name. `inhalt` wird bei
/// gelöschten Nachrichten als NULL ausgeliefert (Tombstone).
const NACHRICHT_SELECT: &str =
    "SELECT n.id, n.einsatz_id, n.kanal_id, n.autor_id, b.anzeigename AS autor_name, \
            CASE WHEN n.geloescht_at IS NULL THEN n.inhalt ELSE NULL END AS inhalt, \
            n.erstellt_at, n.bearbeitet_at, n.geloescht_at, n.etb_eintrag_id, n.auftrag_id, \
            n.bezug_typ, n.bezug_id \
     FROM chat_nachricht n JOIN benutzer b ON b.id = n.autor_id";

/// Zeile der Anhang-Sammelabfrage: ein Anhang samt der Nachricht, an der er hängt.
#[derive(sqlx::FromRow)]
struct AnhangMitNachricht {
    nachricht_id: i64,
    #[sqlx(flatten)]
    anhang: AnhangAnzeige,
}

/// Lädt alle Anhänge für die gegebenen Nachrichten in EINER Abfrage (kein N+1)
/// und gruppiert sie je `nachricht_id`. Leere Eingabe → leere Map.
async fn anhaenge_map(
    pool: &SqlitePool,
    nachricht_ids: &[i64],
) -> Result<HashMap<i64, Vec<AnhangAnzeige>>, AppError> {
    let mut map: HashMap<i64, Vec<AnhangAnzeige>> = HashMap::new();
    if nachricht_ids.is_empty() {
        return Ok(map);
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT cna.nachricht_id AS nachricht_id, a.id AS id, a.einsatz_id AS einsatz_id, \
                a.dateiname AS dateiname, a.mime AS mime, a.groesse AS groesse, \
                a.hochgeladen_von AS hochgeladen_von, a.erstellt_at AS erstellt_at \
         FROM chat_nachricht_anhang cna JOIN anhang a ON a.id = cna.anhang_id \
         WHERE cna.nachricht_id IN (",
    );
    let mut sep = qb.separated(", ");
    for id in nachricht_ids {
        sep.push_bind(*id);
    }
    qb.push(") ORDER BY a.id");

    let zeilen = qb
        .build_query_as::<AnhangMitNachricht>()
        .fetch_all(pool)
        .await?;
    for z in zeilen {
        map.entry(z.nachricht_id).or_default().push(z.anhang);
    }
    Ok(map)
}

/// Hängt die Anhänge an eine bereits geladene Nachrichtenliste (in-place).
async fn anhaenge_anreichern(
    pool: &SqlitePool,
    nachrichten: &mut [ChatNachrichtAnzeige],
) -> Result<(), AppError> {
    // Soft-gelöschte Nachrichten liefern keine Anhang-Metadaten (Tombstone, LFH-116),
    // analog zum inhalt-Nullen in NACHRICHT_SELECT — daher gar nicht erst nachladen.
    let ids: Vec<i64> = nachrichten
        .iter()
        .filter(|n| n.geloescht_at.is_none())
        .map(|n| n.id)
        .collect();
    let mut map = anhaenge_map(pool, &ids).await?;
    for n in nachrichten.iter_mut() {
        n.anhaenge = map.remove(&n.id).unwrap_or_default();
    }
    Ok(())
}

/// Lädt eine einzelne Nachricht als Anzeige (inkl. Anhänge). `NotFound`, wenn sie
/// nicht existiert.
pub async fn laden(pool: &SqlitePool, id: i64) -> Result<ChatNachrichtAnzeige, AppError> {
    let mut nachricht = sqlx::query_as::<_, ChatNachrichtAnzeige>(sqlx::AssertSqlSafe(format!(
        "{NACHRICHT_SELECT} WHERE n.id = ?"
    )))
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)?;
    // Soft-gelöschte Nachricht liefert keine Anhang-Metadaten (Tombstone, LFH-116).
    if nachricht.geloescht_at.is_none() {
        nachricht.anhaenge = anhaenge_map(pool, &[id])
            .await?
            .remove(&id)
            .unwrap_or_default();
    }
    Ok(nachricht)
}

/// Legt eine Nachricht an und liefert sie als Anzeige.
pub async fn anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    autor_id: i64,
    daten: NachrichtDaten<'_>,
) -> Result<ChatNachrichtAnzeige, AppError> {
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO chat_nachricht (einsatz_id, kanal_id, autor_id, inhalt) \
         VALUES (?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(daten.kanal_id)
    .bind(autor_id)
    .bind(daten.inhalt)
    .fetch_one(pool)
    .await?;
    laden(pool, id).await
}

/// Legt eine Nachricht an und verknüpft sie mit bereits hochgeladenen Anhängen —
/// alles in EINER Transaktion. Jeder `anhang_id` muss zu `einsatz_id` gehören
/// (Cross-Einsatz-Schutz) und entweder ein freier Upload von `autor_id` sein oder an
/// mindestens einer nicht gelöschten Nachricht hängen (LFH-903); andernfalls Rollback und
/// `Validation`, sodass keine Nachricht ohne ihre Anhänge zurückbleibt. `inhalt` darf leer
/// sein, wenn mindestens ein Anhang vorhanden ist (Anhang-only-Nachricht).
pub async fn anlegen_mit_anhaengen(
    pool: &SqlitePool,
    einsatz_id: i64,
    autor_id: i64,
    kanal_id: i64,
    inhalt: &str,
    anhang_ids: &[i64],
) -> Result<ChatNachrichtAnzeige, AppError> {
    anlegen_mit_erwaehnungen(
        pool,
        einsatz_id,
        autor_id,
        kanal_id,
        inhalt,
        anhang_ids,
        &[],
    )
    .await
}

/// Wie [`anlegen_mit_anhaengen`], dazu die geprüften Erwähnungen (`chat::erwaehnung::pruefen`)
/// in derselben Transaktion (LLH-1220, design.md D9). Ein erwähnter Nutzer muss Mitglied des
/// Einsatzes sein, sonst Rollback und 422. Prüfen und Schreiben brauchen je Art eine Anweisung,
/// gleich wie lang die Liste ist (`json_each`, `src/AGENTS.md`, Eingabegrenzen).
pub async fn anlegen_mit_erwaehnungen(
    pool: &SqlitePool,
    einsatz_id: i64,
    autor_id: i64,
    kanal_id: i64,
    inhalt: &str,
    anhang_ids: &[i64],
    erwaehnungen: &[Erwaehnung],
) -> Result<ChatNachrichtAnzeige, AppError> {
    let nutzer: Vec<i64> = erwaehnungen
        .iter()
        .filter_map(|e| match e {
            Erwaehnung::Nutzer(id) => Some(*id),
            Erwaehnung::Funktion(_) => None,
        })
        .collect();
    let funktionen: Vec<&str> = erwaehnungen
        .iter()
        .filter_map(|e| match e {
            Erwaehnung::Funktion(f) => Some(f.as_str()),
            Erwaehnung::Nutzer(_) => None,
        })
        .collect();
    let nutzer_json = serde_json::to_string(&nutzer).expect("ID-Liste serialisierbar");
    let funktionen_json = serde_json::to_string(&funktionen).expect("Codeliste serialisierbar");
    let anhaenge_json = serde_json::to_string(anhang_ids).expect("ID-Liste serialisierbar");
    let id = crate::write_retry!(pool, |conn| {
        if !anhang_ids.is_empty() {
            // Modulgebundene Anhänge (Dokument LFH-632, ETB LFH-117, Schaden LFH-21) sind nicht
            // verknüpfbar: sie gehören ihrem Modul, ein zweiter Linker würde deren Lösch-/
            // Rechte-Semantik aushebeln („eine Datei, ein Lebenszyklus"). Die Bedingung kommt
            // aus dem Linker-Register `anhang::repo::MODUL_LINKER` (src/AGENTS.md „ETB-Anhänge"):
            // ein neuer Linker braucht dort einen Eintrag, hier keine Handarbeit.
            //
            // LFH-903, Gegenstück zu `etb::repo::pruefe_anhaenge`: verknüpfbar ist ein freier
            // Upload nur für die hochladende Person, eine Chat-Datei nur, solange eine Nachricht
            // mit ihr lebt. Sonst hängte jemand einen erratenen fremden Entwurf oder eine per
            // Tombstone (LFH-116) gesperrte Datei an die eigene Nachricht und lüde sie dort,
            // bis ins ETB heraufgestuft. Alles andere klingt wie eine unbekannte ID, auch vor
            // der Typ-Prüfung, damit sich keine IDs abtasten lassen.
            //
            // Eine Abfrage für die ganze Liste (LLH-2195, `src/AGENTS.md`, „Eingabegrenzen“); die
            // Zeilen kommen in der Reihenfolge der Liste, die Prüfung läuft wie zuvor je ID.
            let gefunden: Vec<Option<String>> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT a.mime FROM json_each(?) j \
                   LEFT JOIN anhang a ON a.id = j.value AND a.einsatz_id = ? AND NOT {} \
                   AND (EXISTS (SELECT 1 FROM chat_nachricht_anhang c \
                                  JOIN chat_nachricht n ON n.id = c.nachricht_id \
                                 WHERE c.anhang_id = a.id AND n.geloescht_at IS NULL) \
                        OR (a.hochgeladen_von = ? AND NOT EXISTS \
                              (SELECT 1 FROM chat_nachricht_anhang c WHERE c.anhang_id = a.id))) \
                 ORDER BY j.key",
                crate::anhang::repo::modul_gebunden_sql("a")
            )))
            .bind(&anhaenge_json)
            .bind(einsatz_id)
            .bind(autor_id)
            .fetch_all(&mut *conn)
            .await?;
            for mime in gefunden {
                let Some(mime) = mime else {
                    return Err(AppError::Validation(
                        "Unbekannter oder fremder Anhang".into(),
                    ));
                };
                // LFH-745: Ein ungebundener Upload eines anderen Moduls (ETB nimmt die Dokument-
                // Allowlist, also auch HEIC/TIFF) fällt durch die Kreuzsperre. Der Chat prüft
                // deshalb beim Verknüpfen selbst gegen seine Allowlist, mit dem Wortlaut seines
                // Uploads.
                crate::anhang::pruefe_mime(&mime, crate::anhang::ERLAUBTE_MIME)?;
            }
        }

        // Nach den Anhängen: ihr 400 geht dem 422 des Zusammenhangs vor.
        if !nutzer.is_empty() {
            let fremd: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM json_each(?) j WHERE NOT EXISTS \
                   (SELECT 1 FROM einsatz_mitgliedschaft m \
                     WHERE m.einsatz_id = ? AND m.benutzer_id = j.value)",
            )
            .bind(&nutzer_json)
            .bind(einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
            if fremd > 0 {
                return Err(AppError::UnprocessableEntity(
                    "Erwähnte Person gehört nicht zum Einsatz".into(),
                ));
            }
        }

        let id: i64 = sqlx::query_scalar(
            "INSERT INTO chat_nachricht (einsatz_id, kanal_id, autor_id, inhalt) \
             VALUES (?, ?, ?, ?) RETURNING id",
        )
        .bind(einsatz_id)
        .bind(kanal_id)
        .bind(autor_id)
        .bind(inhalt)
        .fetch_one(&mut *conn)
        .await?;

        if !anhang_ids.is_empty() {
            sqlx::query(
                "INSERT INTO chat_nachricht_anhang (nachricht_id, anhang_id) \
                 SELECT ?, value FROM json_each(?)",
            )
            .bind(id)
            .bind(&anhaenge_json)
            .execute(&mut *conn)
            .await?;
        }

        if !nutzer.is_empty() {
            sqlx::query(
                "INSERT INTO chat_erwaehnung (nachricht_id, benutzer_id) \
                 SELECT ?, value FROM json_each(?)",
            )
            .bind(id)
            .bind(&nutzer_json)
            .execute(&mut *conn)
            .await?;
        }
        if !funktionen.is_empty() {
            sqlx::query(
                "INSERT INTO chat_erwaehnung (nachricht_id, funktion) \
                 SELECT ?, value FROM json_each(?)",
            )
            .bind(id)
            .bind(&funktionen_json)
            .execute(&mut *conn)
            .await?;
        }

        Ok(id)
    })?;
    laden(pool, id).await
}

/// Fragt Nachrichten eines Kanals ab (inkl. Anhänge). Sortierung: `id DESC`
/// (neueste zuerst), Cursor über `before_id` (ältere Seite) bzw. `after_id` (neuere Seite).
pub async fn abfrage(
    pool: &SqlitePool,
    einsatz_id: i64,
    filter: &NachrichtFilter,
) -> Result<Vec<ChatNachrichtAnzeige>, AppError> {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(NACHRICHT_SELECT);
    qb.push(" WHERE n.einsatz_id = ");
    qb.push_bind(einsatz_id);
    qb.push(" AND n.kanal_id = ");
    qb.push_bind(filter.kanal_id);
    if let Some(cursor) = filter.before_id {
        qb.push(" AND n.id < ");
        qb.push_bind(cursor);
    }
    // Nach oben: aufsteigend lesen, damit die Seite DIREKT über dem Cursor beginnt (absteigend
    // gelesen käme die neueste Seite, und der Weg zurück nach unten hätte eine Lücke).
    if let Some(cursor) = filter.after_id {
        qb.push(" AND n.id > ");
        qb.push_bind(cursor);
        qb.push(" ORDER BY n.id ASC LIMIT ");
    } else {
        qb.push(" ORDER BY n.id DESC LIMIT ");
    }
    qb.push_bind(filter.limit);

    let mut nachrichten = qb
        .build_query_as::<ChatNachrichtAnzeige>()
        .fetch_all(pool)
        .await?;
    if filter.after_id.is_some() {
        nachrichten.reverse();
    }
    anhaenge_anreichern(pool, &mut nachrichten).await?;
    Ok(nachrichten)
}

/// Prüft, ob eine Nachricht zum angegebenen Einsatz gehört (Cross-Einsatz-Schutz).
pub async fn gehoert_nachricht_zu_einsatz(
    pool: &SqlitePool,
    nachricht_id: i64,
    einsatz_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM chat_nachricht WHERE id = ? AND einsatz_id = ?")
            .bind(nachricht_id)
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?;
    Ok(treffer.is_some())
}

/// Liefert die Autor-ID einer Nachricht (`None`, wenn sie nicht existiert).
/// Grundlage für die Autor-Prüfung bei Bearbeiten/Löschen.
pub async fn autor_von(pool: &SqlitePool, nachricht_id: i64) -> Result<Option<i64>, AppError> {
    sqlx::query_scalar("SELECT autor_id FROM chat_nachricht WHERE id = ?")
        .bind(nachricht_id)
        .fetch_optional(pool)
        .await
        .map_err(Into::into)
}

/// Bearbeitet den Inhalt einer Nachricht und setzt `bearbeitet_at` auf jetzt.
pub async fn bearbeiten(
    pool: &SqlitePool,
    nachricht_id: i64,
    neuer_inhalt: &str,
) -> Result<ChatNachrichtAnzeige, AppError> {
    sqlx::query(
        "UPDATE chat_nachricht SET inhalt = ?, bearbeitet_at = datetime('now') \
         WHERE id = ? AND geloescht_at IS NULL",
    )
    .bind(neuer_inhalt)
    .bind(nachricht_id)
    .execute(pool)
    .await?;
    laden(pool, nachricht_id).await
}

/// Soft-löscht eine Nachricht (Tombstone via `geloescht_at`).
pub async fn loeschen(pool: &SqlitePool, nachricht_id: i64) -> Result<(), AppError> {
    sqlx::query("UPDATE chat_nachricht SET geloescht_at = datetime('now') WHERE id = ?")
        .bind(nachricht_id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Prüft, ob das Bezug-Ziel (polymorph, LFH-103) zum Einsatz gehört — FK-Ersatz, da
/// `bezug_id` keinen DB-FK trägt. Dispatch auf den Typ über die bereits vorhandenen,
/// einsatz-gescopten Lese-Funktionen der Module; `NotFound` (fremder/ungültiger
/// Einsatz) wird zu `false`, echte DB-Fehler werden propagiert.
async fn ziel_gehoert_zu_einsatz(
    pool: &SqlitePool,
    einsatz_id: i64,
    typ: BezugTyp,
    ziel_id: i64,
) -> Result<bool, AppError> {
    // Übersetzt ein einsatz-gescoptes `laden` (Ok = vorhanden, NotFound = nicht) in bool.
    fn vorhanden<T>(r: Result<T, AppError>) -> Result<bool, AppError> {
        match r {
            Ok(_) => Ok(true),
            Err(AppError::NotFound) => Ok(false),
            Err(e) => Err(e),
        }
    }
    match typ {
        BezugTyp::Schaden => {
            vorhanden(crate::schaden::repo::laden(pool, einsatz_id, ziel_id).await)
        }
        BezugTyp::Uhs => vorhanden(crate::uhs::repo::laden(pool, einsatz_id, ziel_id).await),
        BezugTyp::Person => vorhanden(crate::person::repo::laden(pool, einsatz_id, ziel_id).await),
        BezugTyp::Lagebericht => {
            vorhanden(crate::lagebericht::repo::laden(pool, einsatz_id, ziel_id).await)
        }
        BezugTyp::Meldung => {
            crate::meldung::repo::gehoert_zu_einsatz(pool, ziel_id, einsatz_id).await
        }
        BezugTyp::Auftrag => {
            crate::auftrag::repo::gehoert_zu_einsatz(pool, ziel_id, einsatz_id).await
        }
    }
}

/// Setzt den polymorphen Sachbezug einer Nachricht auf ein bestehendes Objekt
/// (LFH-103). Das Ziel muss zum selben Einsatz gehören (Cross-Einsatz-Guard, Muster
/// `anlegen_mit_anhaengen`) — sonst `Validation`. Eine gelöschte Nachricht → `Conflict`.
/// `bezug_typ` und `bezug_id` werden immer gemeinsam gesetzt (both-or-neither).
pub async fn bezug_setzen(
    pool: &SqlitePool,
    einsatz_id: i64,
    nachricht_id: i64,
    typ: BezugTyp,
    ziel_id: i64,
) -> Result<ChatNachrichtAnzeige, AppError> {
    // Existenz + nicht gelöscht (analog Heraufstufen-Guard).
    let geloescht: Option<String> =
        sqlx::query_scalar("SELECT geloescht_at FROM chat_nachricht WHERE id = ?")
            .bind(nachricht_id)
            .fetch_optional(pool)
            .await?
            .ok_or(AppError::NotFound)?;
    if geloescht.is_some() {
        return Err(AppError::Conflict(
            "Gelöschte Nachricht kann keinen Bezug erhalten".into(),
        ));
    }

    if !ziel_gehoert_zu_einsatz(pool, einsatz_id, typ, ziel_id).await? {
        return Err(AppError::Validation(
            "Bezug-Ziel existiert nicht in diesem Einsatz".into(),
        ));
    }

    sqlx::query("UPDATE chat_nachricht SET bezug_typ = ?, bezug_id = ? WHERE id = ?")
        .bind(typ.as_str())
        .bind(ziel_id)
        .bind(nachricht_id)
        .execute(pool)
        .await?;
    laden(pool, nachricht_id).await
}

/// Löst den Sachbezug einer Nachricht (LFH-103); setzt `bezug_typ` und `bezug_id`
/// gemeinsam auf NULL (both-or-neither). Idempotent.
pub async fn bezug_loesen(
    pool: &SqlitePool,
    nachricht_id: i64,
) -> Result<ChatNachrichtAnzeige, AppError> {
    sqlx::query("UPDATE chat_nachricht SET bezug_typ = NULL, bezug_id = NULL WHERE id = ?")
        .bind(nachricht_id)
        .execute(pool)
        .await?;
    laden(pool, nachricht_id).await
}

/// 400-Wortlaut, wenn die Auswahl beim Heraufstufen eine Datei nennt, die nicht an der
/// Nachricht hängt (LFH-700). Fremde und unbekannte IDs klingen gleich, damit sich keine IDs
/// abtasten lassen.
pub const ANHANG_NICHT_AN_NACHRICHT: &str = "Anhang gehört nicht zur Nachricht";

/// Stuft eine Chat-Nachricht zu einem ETB-Eintrag herauf — transaktional nach dem
/// Muster von `lagebericht::freigeben`: legt den ETB-Eintrag an und setzt den
/// Rückverweis `chat_nachricht.etb_eintrag_id` im selben Commit. Der ETB-Eintrag
/// ist ein Snapshot (Text + Ereigniszeit der Nachricht); spätere Bearbeitungen der
/// Nachricht wirken nicht zurück. Doppel-Heraufstufung → `Conflict`.
///
/// `etb_typ`, `inhalt` und `ereigniszeit` sind bereits vom Handler validiert/normalisiert.
/// Liefert die neue ETB-`id`.
///
/// `anhang_ids` (LFH-700, sortiert und dedupliziert vom Handler): Anhänge DIESER Nachricht,
/// die als Kopie an den Eintrag gehen (`etb::repo::anhaenge_kopieren_tx`). Die Chat-Datei
/// selbst bleibt am Chat. Eine ID, die nicht an der Nachricht hängt, ergibt 400, und nichts
/// wird geschrieben. Die 409-Guards (heraufgestuft, gelöscht) gehen vor.
///
/// `meldung` (y3zh5ymv D8): legt im selben Commit die Meldung zum Eintrag an
/// (`meldung::repo::anlegen_zu_etb_tx`, beidseitiger Backlink, kein Auto-ETB). Ohne `client_id`:
/// eine zweite Heraufstufung sperrt schon der Guard oben. Liefert (ETB-`id`, Meldungs-`id`).
#[allow(clippy::too_many_arguments)]
pub async fn heraufstufen_zu_etb(
    pool: &SqlitePool,
    einsatz_id: i64,
    nachricht_id: i64,
    heraufstufer_id: i64,
    etb_typ: &str,
    inhalt: &str,
    ereigniszeit: &str,
    anhang_ids: &[i64],
    meldung: Option<&crate::meldung::repo::MeldungDaten<'_>>,
) -> Result<(i64, Option<i64>), AppError> {
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    let ergebnis = crate::write_retry!(pool, |conn| {
        // Guard: schon heraufgestuft oder gelöscht? (Sperrt Doppel-Heraufstufung.)
        let zustand: Option<(Option<i64>, Option<String>)> =
            sqlx::query_as("SELECT etb_eintrag_id, geloescht_at FROM chat_nachricht WHERE id = ?")
                .bind(nachricht_id)
                .fetch_optional(&mut *conn)
                .await?;
        let (etb_vorhanden, geloescht) = zustand.ok_or(AppError::NotFound)?;
        if etb_vorhanden.is_some() {
            return Err(AppError::Conflict(
                "Nachricht ist bereits heraufgestuft".into(),
            ));
        }
        if geloescht.is_some() {
            return Err(AppError::Conflict(
                "Gelöschte Nachricht kann nicht heraufgestuft werden".into(),
            ));
        }
        // Die Auswahl vor dem Eintrag prüfen: ein Fehler kostet dann keinen Insert. Dass danach
        // weder Kopie noch laufende Nummer bleibt, leistet der Rollback von `write_retry!`.
        for &aid in anhang_ids {
            let an_der_nachricht: Option<i64> = sqlx::query_scalar(
                "SELECT 1 FROM chat_nachricht_anhang l JOIN anhang a ON a.id = l.anhang_id \
                 WHERE l.nachricht_id = ? AND l.anhang_id = ? AND a.einsatz_id = ?",
            )
            .bind(nachricht_id)
            .bind(aid)
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?;
            if an_der_nachricht.is_none() {
                return Err(AppError::Validation(ANHANG_NICHT_AN_NACHRICHT.into()));
            }
        }

        let etb_id = crate::etb::repo::anlegen_tx(
            &mut *conn,
            einsatz_id,
            heraufstufer_id,
            etb_startwert,
            crate::etb::repo::EintragDaten {
                typ: etb_typ,
                inhalt,
                von: None,
                an: None,
                meldeweg: None,
                veranlassung: None,
                ereigniszeit: Some(ereigniszeit),
                erfasst_lokal_at: None,
                berichtigt_eintrag_id: None,
            },
        )
        .await?;
        crate::etb::repo::anhaenge_kopieren_tx(&mut *conn, einsatz_id, etb_id, anhang_ids).await?;
        let meldung_id = match meldung {
            Some(daten) => Some(
                crate::meldung::repo::anlegen_zu_etb_tx(
                    &mut *conn,
                    einsatz_id,
                    heraufstufer_id,
                    None,
                    etb_id,
                    daten,
                )
                .await?,
            ),
            None => None,
        };

        sqlx::query("UPDATE chat_nachricht SET etb_eintrag_id = ? WHERE id = ?")
            .bind(etb_id)
            .bind(nachricht_id)
            .execute(&mut *conn)
            .await?;

        Ok((etb_id, meldung_id))
    })?;
    Ok(ergebnis)
}

/// Stuft eine Chat-Nachricht zu einem Auftrag herauf (LFH-101) — in EINEM Commit:
/// legt den Auftrag inkl. seiner ETB-Anordnung an (`auftrag::repo::anlegen_tx`,
/// Pattern B) und setzt den Rückverweis `chat_nachricht.auftrag_id`. Die Heraufstufung
/// zu Auftrag ist unabhängig von der ETB-Heraufstufung — eine Nachricht darf beides
/// tragen. Erneute Auftrag-Heraufstufung oder eine gelöschte Nachricht → `Conflict`.
/// `daten` ist bereits vom Handler validiert (Auftragstext + >=1 Empfänger,
/// Slots/Zugehörigkeit geprüft). Liefert die neue `auftrag_id`.
pub async fn heraufstufen_zu_auftrag(
    pool: &SqlitePool,
    einsatz_id: i64,
    nachricht_id: i64,
    heraufstufer_id: i64,
    daten: crate::auftrag::repo::AuftragDaten<'_>,
) -> Result<i64, AppError> {
    let einst = crate::einsatz::einstellungen::laden_oder_default(pool, einsatz_id).await?;
    let org_id: Option<i64> = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?;
    let org_einst =
        crate::org::einstellungen::laden_oder_default(pool, org_id.unwrap_or(0)).await?;
    let auftrag_id = crate::write_retry!(pool, |conn| {
        // Guard: schon zu einem Auftrag heraufgestuft oder gelöscht? (Sperrt Doppel-Heraufstufung.)
        let zustand: Option<(Option<i64>, Option<String>)> =
            sqlx::query_as("SELECT auftrag_id, geloescht_at FROM chat_nachricht WHERE id = ?")
                .bind(nachricht_id)
                .fetch_optional(&mut *conn)
                .await?;
        let (auftrag_vorhanden, geloescht) = zustand.ok_or(AppError::NotFound)?;
        if auftrag_vorhanden.is_some() {
            return Err(AppError::Conflict(
                "Nachricht ist bereits zu einem Auftrag heraufgestuft".into(),
            ));
        }
        if geloescht.is_some() {
            return Err(AppError::Conflict(
                "Gelöschte Nachricht kann nicht heraufgestuft werden".into(),
            ));
        }

        let auftrag_id = crate::auftrag::repo::anlegen_tx(
            &mut *conn,
            einsatz_id,
            heraufstufer_id,
            einst.auftrag_startwert(),
            einst.etb_startwert(),
            crate::einsatz::effektiv::effektiv_auto_etb_aktiv(&einst, &org_einst),
            &daten,
        )
        .await?;

        sqlx::query("UPDATE chat_nachricht SET auftrag_id = ? WHERE id = ?")
            .bind(auftrag_id)
            .bind(nachricht_id)
            .execute(&mut *conn)
            .await?;

        Ok(auftrag_id)
    })?;
    Ok(auftrag_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::etb::EtbTyp;

    async fn kanal(pool: &SqlitePool, einsatz: i64, benutzer: i64) -> i64 {
        kanal_anlegen(pool, einsatz, benutzer, "K", None)
            .await
            .unwrap()
            .id
    }

    /// Legt Org (id=1), einen Benutzer und einen Einsatz an; liefert (benutzer_id, einsatz_id).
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

    #[tokio::test]
    async fn liste_kanaele_legt_default_an() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;

        let kanaele = liste_kanaele(&pool, einsatz, benutzer).await.unwrap();
        assert_eq!(kanaele.len(), 1);
        assert_eq!(kanaele[0].name, DEFAULT_KANAL_NAME);

        // Idempotent: ein zweiter Aufruf legt keinen weiteren Default an.
        let nochmal = liste_kanaele(&pool, einsatz, benutzer).await.unwrap();
        assert_eq!(nochmal.len(), 1);
    }

    #[tokio::test]
    async fn kanal_anlegen_erscheint_in_liste() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        liste_kanaele(&pool, einsatz, benutzer).await.unwrap(); // Default sicherstellen

        let kanal = kanal_anlegen(&pool, einsatz, benutzer, "S2/S3", Some("Lagebild"))
            .await
            .unwrap();
        assert_eq!(kanal.name, "S2/S3");
        assert_eq!(kanal.beschreibung.as_deref(), Some("Lagebild"));

        let kanaele = liste_kanaele(&pool, einsatz, benutzer).await.unwrap();
        assert_eq!(kanaele.len(), 2);
    }

    #[tokio::test]
    async fn kanal_ungelesen_ist_pro_benutzer_persistent() {
        let pool = crate::db::test_pool().await;
        let (autor, einsatz) = setup(&pool).await;
        let leser: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leser', 'leser', 'h') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let kid = kanal(&pool, einsatz, autor).await;

        anlegen(
            &pool,
            einsatz,
            autor,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "eins",
            },
        )
        .await
        .unwrap();
        anlegen(
            &pool,
            einsatz,
            autor,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "zwei",
            },
        )
        .await
        .unwrap();

        let vor = liste_kanaele(&pool, einsatz, leser).await.unwrap();
        assert_eq!(vor[0].ungelesen_anzahl, 2);
        assert!(vor[0].letzte_nachricht_at.is_some());
        // Eigene Nachrichten sind für den Autor nie ungelesen.
        assert_eq!(
            liste_kanaele(&pool, einsatz, autor).await.unwrap()[0].ungelesen_anzahl,
            0
        );

        kanal_gelesen_markieren(&pool, 1, einsatz, kid, leser, "2026-08-06 12:00:00")
            .await
            .unwrap();
        assert_eq!(
            liste_kanaele(&pool, einsatz, leser).await.unwrap()[0].ungelesen_anzahl,
            0
        );

        // Eine später hinzukommende Nachricht bleibt ungelesen; der Cursor ist kein
        // pauschales Kanal-Flag, sondern hängt persistent an den einzelnen Nachrichten.
        anlegen(
            &pool,
            einsatz,
            autor,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "drei",
            },
        )
        .await
        .unwrap();
        assert_eq!(
            liste_kanaele(&pool, einsatz, leser).await.unwrap()[0].ungelesen_anzahl,
            1
        );
    }

    #[tokio::test]
    async fn gehoert_kanal_zu_einsatz_prueft_zugehoerigkeit() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kanal = kanal_anlegen(&pool, einsatz, benutzer, "K", None)
            .await
            .unwrap();

        assert!(gehoert_kanal_zu_einsatz(&pool, kanal.id, einsatz)
            .await
            .unwrap());
        assert!(!gehoert_kanal_zu_einsatz(&pool, kanal.id, 999)
            .await
            .unwrap());
        assert!(!gehoert_kanal_zu_einsatz(&pool, 12345, einsatz)
            .await
            .unwrap());
    }

    #[tokio::test]
    async fn anlegen_und_abfrage_neueste_zuerst() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;

        let m1 = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "Hallo",
            },
        )
        .await
        .unwrap();
        anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "Welt",
            },
        )
        .await
        .unwrap();

        assert_eq!(m1.inhalt.as_deref(), Some("Hallo"));
        assert_eq!(m1.autor_name, "Leitung");

        let liste = abfrage(
            &pool,
            einsatz,
            &NachrichtFilter {
                kanal_id: kid,
                before_id: None,
                after_id: None,
                limit: STANDARD_LIMIT,
            },
        )
        .await
        .unwrap();
        assert_eq!(liste.len(), 2);
        assert_eq!(liste[0].inhalt.as_deref(), Some("Welt"), "neueste zuerst");
    }

    #[tokio::test]
    async fn abfrage_cursor_blaettert_zu_aelteren() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        for i in 1..=3 {
            anlegen(
                &pool,
                einsatz,
                benutzer,
                NachrichtDaten {
                    kanal_id: kid,
                    inhalt: &format!("m{i}"),
                },
            )
            .await
            .unwrap();
        }

        let f = NachrichtFilter {
            kanal_id: kid,
            before_id: None,
            after_id: None,
            limit: 1,
        };
        let seite1 = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(seite1[0].inhalt.as_deref(), Some("m3"));

        let f2 = NachrichtFilter {
            kanal_id: kid,
            before_id: Some(seite1[0].id),
            after_id: None,
            limit: 1,
        };
        let seite2 = abfrage(&pool, einsatz, &f2).await.unwrap();
        assert_eq!(seite2[0].inhalt.as_deref(), Some("m2"));
    }

    #[tokio::test]
    async fn abfrage_nur_des_kanals() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let k1 = kanal(&pool, einsatz, benutzer).await;
        let k2 = kanal(&pool, einsatz, benutzer).await;
        anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: k1,
                inhalt: "in k1",
            },
        )
        .await
        .unwrap();
        anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: k2,
                inhalt: "in k2",
            },
        )
        .await
        .unwrap();

        let liste = abfrage(
            &pool,
            einsatz,
            &NachrichtFilter {
                kanal_id: k1,
                before_id: None,
                after_id: None,
                limit: STANDARD_LIMIT,
            },
        )
        .await
        .unwrap();
        assert_eq!(liste.len(), 1);
        assert_eq!(liste[0].inhalt.as_deref(), Some("in k1"));
    }

    #[tokio::test]
    async fn gehoert_nachricht_zu_einsatz_prueft_zugehoerigkeit() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "x",
            },
        )
        .await
        .unwrap();

        assert!(gehoert_nachricht_zu_einsatz(&pool, m.id, einsatz)
            .await
            .unwrap());
        assert!(!gehoert_nachricht_zu_einsatz(&pool, m.id, 999)
            .await
            .unwrap());
    }

    #[tokio::test]
    async fn autor_von_liefert_autor_id() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "x",
            },
        )
        .await
        .unwrap();

        assert_eq!(autor_von(&pool, m.id).await.unwrap(), Some(benutzer));
        assert_eq!(autor_von(&pool, 999).await.unwrap(), None);
    }

    #[tokio::test]
    async fn bearbeiten_setzt_inhalt_und_bearbeitet_at() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "alt",
            },
        )
        .await
        .unwrap();
        assert_eq!(m.bearbeitet_at, None);

        let bearbeitet = bearbeiten(&pool, m.id, "neu").await.unwrap();
        assert_eq!(bearbeitet.inhalt.as_deref(), Some("neu"));
        assert!(bearbeitet.bearbeitet_at.is_some());
    }

    #[tokio::test]
    async fn loeschen_setzt_tombstone() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "geheim",
            },
        )
        .await
        .unwrap();

        loeschen(&pool, m.id).await.unwrap();
        let nachher = laden(&pool, m.id).await.unwrap();
        assert!(nachher.geloescht_at.is_some());
        assert_eq!(
            nachher.inhalt, None,
            "Inhalt gelöschter Nachrichten wird nicht ausgeliefert"
        );
    }

    #[tokio::test]
    async fn heraufstufen_legt_etb_an_und_setzt_rueckverweis() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "Deich instabil",
            },
        )
        .await
        .unwrap();

        let etb_id = heraufstufen_zu_etb(
            &pool,
            einsatz,
            m.id,
            benutzer,
            "meldung",
            "Deich instabil",
            &m.erstellt_at,
            &[],
            None,
        )
        .await
        .unwrap()
        .0;

        // ETB-Eintrag existiert mit dem Text und der Ereigniszeit der Nachricht (Snapshot).
        let etb = crate::etb::repo::laden(&pool, etb_id).await.unwrap();
        assert_eq!(etb.typ, EtbTyp::Meldung);
        assert_eq!(etb.inhalt, "Deich instabil");
        assert_eq!(etb.ereigniszeit, m.erstellt_at);

        // Rückverweis an der Nachricht ist gesetzt.
        let nachher = laden(&pool, m.id).await.unwrap();
        assert_eq!(nachher.etb_eintrag_id, Some(etb_id));
    }

    #[tokio::test]
    async fn heraufstufen_doppelt_ist_konflikt() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "x",
            },
        )
        .await
        .unwrap();
        heraufstufen_zu_etb(
            &pool,
            einsatz,
            m.id,
            benutzer,
            "meldung",
            "x",
            &m.erstellt_at,
            &[],
            None,
        )
        .await
        .unwrap();

        let zweimal = heraufstufen_zu_etb(
            &pool,
            einsatz,
            m.id,
            benutzer,
            "meldung",
            "x",
            &m.erstellt_at,
            &[],
            None,
        )
        .await;
        assert!(matches!(zweimal.unwrap_err(), AppError::Conflict(_)));
    }

    // --- LFH-700: Anhänge beim Heraufstufen kopieren ---

    /// Datei im Einsatz, direkt eingefügt (Bytes „ABC").
    async fn datei(pool: &SqlitePool, einsatz: i64, von: i64, name: &str) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
             VALUES (?, ?, 'image/jpeg', 3, 'deadbeef', ?, ?) RETURNING id",
        )
        .bind(einsatz)
        .bind(name)
        .bind(b"ABC".as_slice())
        .bind(von)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    async fn zaehle(pool: &SqlitePool, sql: &str) -> i64 {
        sqlx::query_scalar(sqlx::AssertSqlSafe(sql.to_string()))
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn heraufstufen_kopiert_den_gewaehlten_anhang_und_laesst_die_quelle_am_chat() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let foto = datei(&pool, einsatz, benutzer, "deich.jpg").await;
        let andere = datei(&pool, einsatz, benutzer, "privat.jpg").await;
        let m = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "Deich", &[foto, andere])
            .await
            .unwrap();

        let etb_id = heraufstufen_zu_etb(
            &pool,
            einsatz,
            m.id,
            benutzer,
            "meldung",
            "Deich",
            &m.erstellt_at,
            &[foto],
            None,
        )
        .await
        .unwrap()
        .0;

        let etb = crate::etb::repo::laden(&pool, etb_id).await.unwrap();
        assert_eq!(etb.anhaenge.len(), 1, "nur die gewählte Datei");
        assert_eq!(etb.anhaenge[0].dateiname, "deich.jpg");
        assert_ne!(etb.anhaenge[0].id, foto, "Kopie, nicht die Chat-Datei");
        let nachher = laden(&pool, m.id).await.unwrap();
        let am_chat: Vec<i64> = nachher.anhaenge.iter().map(|a| a.id).collect();
        assert_eq!(am_chat, vec![foto, andere], "der Chat behält beide Dateien");
    }

    #[tokio::test]
    async fn heraufstufen_ohne_auswahl_uebernimmt_keinen_anhang() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let foto = datei(&pool, einsatz, benutzer, "deich.jpg").await;
        let m = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "Deich", &[foto])
            .await
            .unwrap();

        let etb_id = heraufstufen_zu_etb(
            &pool,
            einsatz,
            m.id,
            benutzer,
            "meldung",
            "Deich",
            &m.erstellt_at,
            &[],
            None,
        )
        .await
        .unwrap()
        .0;

        let etb = crate::etb::repo::laden(&pool, etb_id).await.unwrap();
        assert!(etb.anhaenge.is_empty());
        assert_eq!(zaehle(&pool, "SELECT COUNT(*) FROM anhang").await, 1);
    }

    #[tokio::test]
    async fn heraufstufen_mit_datei_einer_anderen_nachricht_rollt_alles_zurueck() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let eigen = datei(&pool, einsatz, benutzer, "eigen.jpg").await;
        let fremd = datei(&pool, einsatz, benutzer, "fremd.jpg").await;
        let m = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "Deich", &[eigen])
            .await
            .unwrap();
        anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "andere", &[fremd])
            .await
            .unwrap();
        let etb_vorher = zaehle(&pool, "SELECT COUNT(*) FROM etb_eintrag").await;

        // Die eigene Datei steht VORN: der Test belegt die Atomarität. Was vor dem Fehler schon
        // geschrieben war, rollt mit zurück.
        let err = heraufstufen_zu_etb(
            &pool,
            einsatz,
            m.id,
            benutzer,
            "meldung",
            "Deich",
            &m.erstellt_at,
            &[eigen, fremd],
            None,
        )
        .await
        .unwrap_err();

        assert!(matches!(err, AppError::Validation(_)), "{err:?}");
        assert_eq!(
            zaehle(&pool, "SELECT COUNT(*) FROM etb_eintrag").await,
            etb_vorher,
            "kein Eintrag, keine verbrauchte laufende Nummer"
        );
        assert_eq!(
            zaehle(&pool, "SELECT COUNT(*) FROM anhang").await,
            2,
            "keine Kopie"
        );
        assert_eq!(laden(&pool, m.id).await.unwrap().etb_eintrag_id, None);
    }

    #[tokio::test]
    async fn heraufstufen_einer_geloeschten_nachricht_bleibt_konflikt_vor_der_auswahl() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "x",
            },
        )
        .await
        .unwrap();
        loeschen(&pool, m.id).await.unwrap();

        // Unbekannte Datei UND gelöschte Nachricht: der Lebenszyklus (409) geht vor.
        let err = heraufstufen_zu_etb(
            &pool,
            einsatz,
            m.id,
            benutzer,
            "meldung",
            "x",
            &m.erstellt_at,
            &[9999],
            None,
        )
        .await
        .unwrap_err();
        assert!(matches!(err, AppError::Conflict(_)), "{err:?}");
    }

    /// Baut minimale, valide Auftragsdaten (ein Funktions-Empfänger, keine DB-Lookups nötig).
    fn auftrag_daten(text: &str) -> crate::auftrag::repo::AuftragDaten<'_> {
        crate::auftrag::repo::AuftragDaten {
            auftrag_text: text,
            absicht: None,
            lage: None,
            ort: None,
            ort_punkt: None,
            zeit: None,
            mittel: None,
            verbindung: None,
            sicherheit: None,
            weg: None,
            prioritaet: "normal",
            richtung: "intern",
            frist_at: None,
            erledigungsfrist_at: None,
            erteilt_at: "2026-06-12 10:00:00",
            empfaenger: vec![crate::auftrag::repo::EmpfaengerEingabe {
                empfaenger_typ: "funktion".into(),
                abschnitt_id: None,
                einheit_id: None,
                person_id: None,
                fahrzeug_id: None,
                funktion_text: Some("S4".into()),
                funktion: None,
                extern_kategorie: None,
                extern_bezeichnung: None,
            }],
        }
    }

    #[tokio::test]
    async fn heraufstufen_zu_auftrag_legt_auftrag_an_und_setzt_rueckverweis() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "Tank fordern",
            },
        )
        .await
        .unwrap();

        let auftrag_id = heraufstufen_zu_auftrag(
            &pool,
            einsatz,
            m.id,
            benutzer,
            auftrag_daten("Tank fordern"),
        )
        .await
        .unwrap();

        // Auftrag landet im Auftrag-Modul, ETB-Anordnung entsteht im selben Commit (Pattern B).
        let detail = crate::auftrag::repo::laden(&pool, auftrag_id, "2026-06-12 10:00:00")
            .await
            .unwrap();
        assert_eq!(detail.auftrag.auftrag_text, "Tank fordern");
        assert!(
            detail.auftrag.etb_anordnung_id.is_some(),
            "ETB-Anordnung im selben Commit erzeugt"
        );
        assert_eq!(detail.empfaenger.len(), 1);

        // Rückverweis an der Nachricht ist gesetzt (Markierung „heraufgestuft zu Auftrag").
        let nachher = laden(&pool, m.id).await.unwrap();
        assert_eq!(nachher.auftrag_id, Some(auftrag_id));
    }

    #[tokio::test]
    async fn heraufstufen_zu_auftrag_doppelt_ist_konflikt() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "x",
            },
        )
        .await
        .unwrap();
        heraufstufen_zu_auftrag(&pool, einsatz, m.id, benutzer, auftrag_daten("x"))
            .await
            .unwrap();

        let zweimal =
            heraufstufen_zu_auftrag(&pool, einsatz, m.id, benutzer, auftrag_daten("x")).await;
        assert!(matches!(zweimal.unwrap_err(), AppError::Conflict(_)));
    }

    #[tokio::test]
    async fn heraufstufen_zu_auftrag_geloescht_ist_konflikt() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let m = anlegen(
            &pool,
            einsatz,
            benutzer,
            NachrichtDaten {
                kanal_id: kid,
                inhalt: "x",
            },
        )
        .await
        .unwrap();
        loeschen(&pool, m.id).await.unwrap();

        let ergebnis =
            heraufstufen_zu_auftrag(&pool, einsatz, m.id, benutzer, auftrag_daten("x")).await;
        assert!(matches!(ergebnis.unwrap_err(), AppError::Conflict(_)));
    }

    // --- LFH-116: Tombstone-Sperre über anhang::repo::linker_stand (n:m-Semantik) ---

    async fn anhang_anlegen(pool: &SqlitePool, einsatz: i64, benutzer: i64) -> i64 {
        crate::anhang::repo::anlegen(pool, einsatz, benutzer, "f.pdf", "application/pdf", b"x")
            .await
            .unwrap()
            .id
    }

    #[tokio::test]
    async fn anhang_guard_verwaist_ist_false() {
        // Nie an eine Nachricht verknüpfter Anhang bleibt ladbar (nicht gesperrt).
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let aid = anhang_anlegen(&pool, einsatz, benutzer).await;
        assert!(!crate::anhang::repo::linker_stand(&pool, aid)
            .await
            .unwrap()
            .generischer_download_gesperrt());
    }

    #[tokio::test]
    async fn anhang_guard_an_lebender_nachricht_ist_false() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let aid = anhang_anlegen(&pool, einsatz, benutzer).await;
        anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "m", &[aid])
            .await
            .unwrap();
        assert!(!crate::anhang::repo::linker_stand(&pool, aid)
            .await
            .unwrap()
            .generischer_download_gesperrt());
    }

    #[tokio::test]
    async fn anhang_guard_an_einziger_geloeschter_nachricht_ist_true() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let aid = anhang_anlegen(&pool, einsatz, benutzer).await;
        let m = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "m", &[aid])
            .await
            .unwrap();
        loeschen(&pool, m.id).await.unwrap();
        assert!(crate::anhang::repo::linker_stand(&pool, aid)
            .await
            .unwrap()
            .generischer_download_gesperrt());
    }

    #[tokio::test]
    async fn anhang_guard_eine_geloescht_eine_lebend_ist_false() {
        // n:m-Kern: solange EINE verknüpfende Nachricht lebt, bleibt der Anhang ladbar.
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let aid = anhang_anlegen(&pool, einsatz, benutzer).await;
        let m1 = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "m1", &[aid])
            .await
            .unwrap();
        anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "m2", &[aid])
            .await
            .unwrap();
        loeschen(&pool, m1.id).await.unwrap();
        assert!(!crate::anhang::repo::linker_stand(&pool, aid)
            .await
            .unwrap()
            .generischer_download_gesperrt());
    }

    #[tokio::test]
    async fn anhang_guard_alle_verknuepfenden_geloescht_ist_true() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let aid = anhang_anlegen(&pool, einsatz, benutzer).await;
        let m1 = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "m1", &[aid])
            .await
            .unwrap();
        let m2 = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "m2", &[aid])
            .await
            .unwrap();
        loeschen(&pool, m1.id).await.unwrap();
        loeschen(&pool, m2.id).await.unwrap();
        assert!(crate::anhang::repo::linker_stand(&pool, aid)
            .await
            .unwrap()
            .generischer_download_gesperrt());
    }

    // --- LFH-116: Metadaten-Unterdrückung für soft-gelöschte Nachrichten ---

    #[tokio::test]
    async fn geloeschte_nachricht_laden_ohne_anhang_metadaten() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let aid = anhang_anlegen(&pool, einsatz, benutzer).await;
        let m = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "m", &[aid])
            .await
            .unwrap();
        assert_eq!(
            laden(&pool, m.id).await.unwrap().anhaenge.len(),
            1,
            "vor dem Löschen ist der Anhang sichtbar"
        );

        loeschen(&pool, m.id).await.unwrap();

        let geladen = laden(&pool, m.id).await.unwrap();
        assert!(geladen.geloescht_at.is_some());
        assert!(
            geladen.anhaenge.is_empty(),
            "gelöschte Nachricht liefert keine Anhang-Metadaten (laden)"
        );
    }

    #[tokio::test]
    async fn geloeschte_nachricht_abfrage_ohne_anhang_metadaten() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let kid = kanal(&pool, einsatz, benutzer).await;
        let aid = anhang_anlegen(&pool, einsatz, benutzer).await;
        let m = anlegen_mit_anhaengen(&pool, einsatz, benutzer, kid, "m", &[aid])
            .await
            .unwrap();
        loeschen(&pool, m.id).await.unwrap();

        let liste = abfrage(
            &pool,
            einsatz,
            &NachrichtFilter {
                kanal_id: kid,
                before_id: None,
                after_id: None,
                limit: STANDARD_LIMIT,
            },
        )
        .await
        .unwrap();
        let n = liste
            .iter()
            .find(|n| n.id == m.id)
            .expect("gelöschte Nachricht erscheint als Tombstone in der Liste");
        assert!(
            n.anhaenge.is_empty(),
            "gelöschte Nachricht liefert keine Anhang-Metadaten (abfrage)"
        );
    }
}
