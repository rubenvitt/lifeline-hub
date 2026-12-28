//! Vorschläge von Fremdsystemen für den Meldungseingang (LLH-2112).
//!
//! Ein Maschinenzugang mit `meldungen:write` legt einen kurzen Text als unbestätigten Vorschlag
//! ab; ein Mensch übernimmt ihn als Meldung oder verwirft ihn (Design-Doc
//! `docs/superpowers/specs/2026-11-28-jd4jgna4-maschinen-eingang-meldungen-design.md`).
//!
//! **Abgelaufen** ist kein gespeicherter Zustand: ein offener Vorschlag gilt als abgelaufen, wenn
//! er älter als [`ABLAUF_STUNDEN`] Stunden ist, sein Einsatz nicht aktiv ist, die Instanz den
//! Einsatz nicht mehr führt (Zeile in `einsatz_spiegel`), sein Zugang den Einsatz nicht mehr
//! freigegeben hat (Widerruf, Ende oder Umstellen der Freigabe, Entzug des Rechts, gelöschter
//! Zugang) oder der Zugang widerrufen bzw. abgelaufen ist (LLH-2180). Alle Lesewege teilen das
//! Prädikat [`ist_abgelaufen_sql`]; `?1` ist dort immer `jetzt`.

use crate::error::AppError;
use sqlx::{Row, SqliteConnection, SqlitePool};

/// Ein offener Vorschlag verfällt nach so vielen Stunden ab `empfangen_at`.
pub const ABLAUF_STUNDEN: i64 = 12;
/// Erledigte Vorschläge (und offene ab Empfang) werden nach so vielen Tagen gelöscht.
pub const AUFBEWAHRUNG_TAGE: i64 = 7;
/// So viele offene, nicht abgelaufene Vorschläge hält ein Zugang an einem Einsatz höchstens
/// (LLH-2180); darüber antwortet die Route 429.
pub const OFFENE_JE_ZUGANG: i64 = 200;
/// So viele neue Vorschläge legt ein Zugang in 24 Stunden höchstens ab, gleich welcher Status
/// (LLH-2180); darüber antwortet die Route 429.
pub const NEUE_JE_TAG: i64 = 1_000;
/// So viele offene Vorschläge liefert die Liste eines Einsatzes höchstens (LLH-2180); den Rest
/// nennt sie als Zahl.
pub const LISTE_MAX: i64 = 200;

/// Prädikat „Vorschlag (Alias `v`) ist abgelaufen“, nur sinnvoll zusammen mit `v.status = 'offen'`.
/// Die Stunden stehen als Literal (`concat!`) und müssen [`ABLAUF_STUNDEN`] gleichen; ein Test
/// (`ablaufpraedikat_nutzt_ablauf_stunden`) hält beide zusammen.
/// `?1` ist `jetzt`. Es gibt kein zweites: Liste, Zähler, Laden und Übernehmen beziehen es von hier.
macro_rules! ist_abgelaufen_sql {
    () => {
        concat!(
            "(v.empfangen_at < datetime(?1, '-12 hours') \
             OR EXISTS (SELECT 1 FROM einsatz e WHERE e.id = v.einsatz_id AND e.status != 'aktiv') \
             OR EXISTS (SELECT 1 FROM einsatz_spiegel s WHERE s.einsatz_id = v.einsatz_id) \
             OR NOT EXISTS (SELECT 1 FROM maschinenzugang_freigabe f \
                            WHERE f.zugang_id = v.zugang_id AND f.einsatz_id = v.einsatz_id) \
             OR EXISTS (SELECT 1 FROM maschinenzugang z WHERE z.id = v.zugang_id \
                        AND (z.zustand = 'widerrufen' \
                             OR (z.gueltig_bis IS NOT NULL AND z.gueltig_bis <= ?1))))"
        )
    };
}

/// Der Status einer Zeile, wie ihn die Lesewege melden (`abgelaufen` abgeleitet).
macro_rules! status_sql {
    () => {
        concat!(
            "CASE WHEN v.status = 'offen' AND ",
            ist_abgelaufen_sql!(),
            " THEN 'abgelaufen' ELSE v.status END"
        )
    };
}

const SPALTEN: &str = "v.id, v.einsatz_id, v.text, v.adapter, v.absender_kennung, \
                       v.absender_name, v.signiert, v.gesendet_at, v.empfangen_at, v.zugang_id, \
                       (SELECT z.name FROM maschinenzugang z WHERE z.id = v.zugang_id) \
                       AS zugang_name";

/// Der Maschinenzugang, der einen Vorschlag eingereicht hat (Kennung und Name).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Zugangskopf {
    pub id: String,
    pub name: String,
}

/// Wer den Vorschlag geschickt hat.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Herkunft {
    pub adapter: String,
    pub kennung: String,
    pub name: Option<String>,
    pub signiert: bool,
}

/// Eingabe für [`einreichen_tx`] (vom Handler geprüft).
#[derive(Debug)]
pub struct NeuerVorschlag<'a> {
    pub einsatz_id: i64,
    pub zugang_id: &'a str,
    pub external_id: &'a str,
    pub text: &'a str,
    pub herkunft: &'a Herkunft,
    pub gesendet_at: Option<&'a str>,
    pub empfangen_at: &'a str,
}

crate::wire_enum::wire_enum! {
    #[wire(ohne_serde)]
    /// Zustand eines Vorschlags; `Abgelaufen` wird beim Lesen bestimmt, nicht gespeichert.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum VorschlagStatus {
        Offen => "offen",
        Angenommen => "angenommen",
        Verworfen => "verworfen",
        Abgelaufen => "abgelaufen",
    }
    try_from = |s| format!("Ungültiger Vorschlagsstatus: {s}");
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Vorschlag {
    pub id: i64,
    pub einsatz_id: i64,
    /// `None` nach der Übernahme (der Wortlaut steht dann in der Meldung) und nach dem Verwerfen
    /// bleibt er stehen bis zum Löschlauf.
    pub text: Option<String>,
    pub herkunft: Herkunft,
    pub gesendet_at: Option<String>,
    pub empfangen_at: String,
    pub status: VorschlagStatus,
    /// `None`, wenn der Zugang gelöscht ist.
    pub zugang: Option<Zugangskopf>,
}

fn aus_zeile(r: &sqlx::sqlite::SqliteRow, status: &str) -> Result<Vorschlag, AppError> {
    Ok(Vorschlag {
        id: r.try_get("id")?,
        einsatz_id: r.try_get("einsatz_id")?,
        text: r.try_get("text")?,
        herkunft: Herkunft {
            adapter: r.try_get("adapter")?,
            kennung: r.try_get("absender_kennung")?,
            name: r.try_get("absender_name")?,
            signiert: r.try_get::<i64, _>("signiert")? != 0,
        },
        gesendet_at: r.try_get("gesendet_at")?,
        empfangen_at: r.try_get("empfangen_at")?,
        status: VorschlagStatus::parse(status).ok_or_else(|| {
            AppError::Internal(format!("Vorschlag mit unbekanntem Status: {status}"))
        })?,
        zugang: match (
            r.try_get::<Option<String>, _>("zugang_id")?,
            r.try_get::<Option<String>, _>("zugang_name")?,
        ) {
            (Some(id), Some(name)) => Some(Zugangskopf { id, name }),
            _ => None,
        },
    })
}

async fn lade_je_external_id(
    conn: &mut SqliteConnection,
    zugang_id: &str,
    external_id: &str,
    jetzt: &str,
) -> Result<Option<Vorschlag>, AppError> {
    let sql = format!(
        "SELECT {SPALTEN}, {status} AS status_ber FROM meldung_vorschlag v \
         WHERE v.zugang_id = ?2 AND v.external_id = ?3",
        status = status_sql!()
    );
    let Some(r) = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(zugang_id)
        .bind(external_id)
        .fetch_optional(&mut *conn)
        .await?
    else {
        return Ok(None);
    };
    let status: String = r.try_get("status_ber")?;
    aus_zeile(&r, &status).map(Some)
}

/// Was das Einreichen ergab ([`einreichen_tx`]).
#[derive(Debug)]
pub enum Einreichung {
    /// Neu abgelegt.
    Neu(Vorschlag),
    /// `(zugang_id, external_id)` gab es schon; der Bestand mit seinem bestimmten Status.
    Wiederholung(Vorschlag),
    /// Der Zugang hat [`NEUE_JE_TAG`] neue Vorschläge in 24 Stunden erreicht; nichts abgelegt.
    Tagesgrenze,
    /// Der Zugang hält am Einsatz schon [`OFFENE_JE_ZUGANG`] offene Vorschläge; nichts abgelegt.
    ZuVieleOffene,
}

/// Legt einen Vorschlag an (LLH-2112, Deckel LLH-2180). Reihenfolge: Gibt es
/// `(zugang_id, external_id)` schon, kommt der Bestand als [`Einreichung::Wiederholung`] zurück,
/// auch an einer Grenze, sonst hielte die Brücke einen angekommenen Vorschlag für verloren. Erst
/// danach greifen [`NEUE_JE_TAG`] und [`OFFENE_JE_ZUGANG`]. Läuft in der Transaktion des
/// Aufrufers; Zählen und Einfügen sehen denselben Stand.
pub async fn einreichen_tx(
    conn: &mut SqliteConnection,
    neu: &NeuerVorschlag<'_>,
    jetzt: &str,
) -> Result<Einreichung, AppError> {
    if let Some(v) = lade_je_external_id(conn, neu.zugang_id, neu.external_id, jetzt).await? {
        return Ok(Einreichung::Wiederholung(v));
    }
    let heute: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM meldung_vorschlag \
         WHERE zugang_id = ?2 AND empfangen_at > datetime(?1, '-24 hours')",
    )
    .bind(jetzt)
    .bind(neu.zugang_id)
    .fetch_one(&mut *conn)
    .await?;
    if heute >= NEUE_JE_TAG {
        return Ok(Einreichung::Tagesgrenze);
    }
    let sql = format!(
        "SELECT COUNT(*) FROM meldung_vorschlag v \
         WHERE v.zugang_id = ?2 AND v.einsatz_id = ?3 AND v.status = 'offen' \
         AND NOT {abgelaufen}",
        abgelaufen = ist_abgelaufen_sql!()
    );
    let offen: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(neu.zugang_id)
        .bind(neu.einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
    if offen >= OFFENE_JE_ZUGANG {
        return Ok(Einreichung::ZuVieleOffene);
    }
    let eingefuegt = sqlx::query(
        "INSERT INTO meldung_vorschlag (einsatz_id, zugang_id, external_id, text, adapter, \
         absender_kennung, absender_name, signiert, gesendet_at, empfangen_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (zugang_id, external_id) DO NOTHING",
    )
    .bind(neu.einsatz_id)
    .bind(neu.zugang_id)
    .bind(neu.external_id)
    .bind(neu.text)
    .bind(&neu.herkunft.adapter)
    .bind(&neu.herkunft.kennung)
    .bind(&neu.herkunft.name)
    .bind(neu.herkunft.signiert)
    .bind(neu.gesendet_at)
    .bind(neu.empfangen_at)
    .execute(&mut *conn)
    .await?
    .rows_affected()
        == 1;
    let v = lade_je_external_id(conn, neu.zugang_id, neu.external_id, jetzt)
        .await?
        .ok_or_else(|| AppError::Internal("Vorschlag nach dem Einfügen nicht lesbar".into()))?;
    Ok(if eingefuegt {
        Einreichung::Neu(v)
    } else {
        Einreichung::Wiederholung(v)
    })
}

/// Die offenen, nicht abgelaufenen Vorschläge eines Einsatzes, älteste zuerst, höchstens
/// [`LISTE_MAX`]; die Gesamtzahl liefert [`zaehle_offene`].
pub async fn offene(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: &str,
) -> Result<Vec<Vorschlag>, AppError> {
    let sql = format!(
        "SELECT {SPALTEN} FROM meldung_vorschlag v \
         WHERE v.einsatz_id = ?2 AND v.status = 'offen' AND NOT {abgelaufen} \
         ORDER BY v.empfangen_at, v.id LIMIT ?3",
        abgelaufen = ist_abgelaufen_sql!()
    );
    let zeilen = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(einsatz_id)
        .bind(LISTE_MAX)
        .fetch_all(pool)
        .await?;
    zeilen.iter().map(|r| aus_zeile(r, "offen")).collect()
}

/// Anzahl der offenen, nicht abgelaufenen Vorschläge eines Einsatzes.
pub async fn zaehle_offene(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: &str,
) -> Result<i64, AppError> {
    let sql = format!(
        "SELECT COUNT(*) FROM meldung_vorschlag v \
         WHERE v.einsatz_id = ?2 AND v.status = 'offen' AND NOT {abgelaufen}",
        abgelaufen = ist_abgelaufen_sql!()
    );
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(einsatz_id)
        .fetch_one(pool)
        .await?)
}

/// Die Zugänge mit offenen, nicht abgelaufenen Vorschlägen am Einsatz und deren Zahl, die meisten
/// zuerst. Vorschläge gelöschter Zugänge sind abgelaufen und fehlen hier.
pub async fn offene_je_zugang(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: &str,
) -> Result<Vec<(Zugangskopf, i64)>, AppError> {
    let sql = format!(
        "SELECT z.id, z.name, COUNT(*) AS anzahl FROM meldung_vorschlag v \
         JOIN maschinenzugang z ON z.id = v.zugang_id \
         WHERE v.einsatz_id = ?2 AND v.status = 'offen' AND NOT {abgelaufen} \
         GROUP BY z.id, z.name ORDER BY anzahl DESC, z.name, z.id",
        abgelaufen = ist_abgelaufen_sql!()
    );
    let zeilen: Vec<(String, String, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(einsatz_id)
        .fetch_all(pool)
        .await?;
    Ok(zeilen
        .into_iter()
        .map(|(id, name, n)| (Zugangskopf { id, name }, n))
        .collect())
}

/// Verwirft alle offenen, nicht abgelaufenen Vorschläge eines Zugangs am Einsatz in einer
/// Anweisung (LLH-2180) und gibt ihre Zahl zurück. Ohne ETB- und Audit-Eintrag wie
/// [`verwerfen_tx`]; ein unbekannter oder fremder Zugang ergibt 0.
pub async fn verwerfen_je_zugang_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    zugang_id: &str,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<u64, AppError> {
    let sql = format!(
        "UPDATE meldung_vorschlag AS v SET status = 'verworfen', erledigt_at = ?1, \
         erledigt_von_id = ?4 \
         WHERE v.einsatz_id = ?2 AND v.zugang_id = ?3 AND v.status = 'offen' \
         AND NOT {abgelaufen}",
        abgelaufen = ist_abgelaufen_sql!()
    );
    Ok(sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(einsatz_id)
        .bind(zugang_id)
        .bind(benutzer_id)
        .execute(&mut *conn)
        .await?
        .rows_affected())
}

/// Die Meldung, als die der Vorschlag des Einsatzes übernommen wurde; `None`, solange er nicht
/// angenommen ist (oder fremd/unbekannt). Für die Wiederholung einer Übernahme mit `client_id`.
pub async fn meldung_id(
    pool: &SqlitePool,
    einsatz_id: i64,
    vorschlag_id: i64,
) -> Result<Option<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT meldung_id FROM meldung_vorschlag WHERE id = ? AND einsatz_id = ?",
    )
    .bind(vorschlag_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?
    .flatten())
}

/// Lädt einen Vorschlag des Einsatzes, der noch offen und nicht abgelaufen ist. Fremd oder
/// unbekannt ist `NotFound`, nicht mehr offen oder abgelaufen ist `Conflict`.
pub async fn laden_offen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    vorschlag_id: i64,
    jetzt: &str,
) -> Result<Vorschlag, AppError> {
    let sql = format!(
        "SELECT {SPALTEN}, {status} AS status_ber FROM meldung_vorschlag v \
         WHERE v.id = ?2 AND v.einsatz_id = ?3",
        status = status_sql!()
    );
    let r = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(vorschlag_id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)?;
    let status: String = r.try_get("status_ber")?;
    if status != "offen" {
        return Err(AppError::Conflict(
            "Der Vorschlag ist nicht mehr offen".into(),
        ));
    }
    aus_zeile(&r, &status)
}

/// Schließt einen offenen Vorschlag ab (`angenommen` oder `verworfen`); 0 Zeilen heißt
/// nicht mehr offen oder abgelaufen.
async fn erledige_tx(
    conn: &mut SqliteConnection,
    status: &str,
    leere_text: bool,
    einsatz_id: Option<i64>,
    vorschlag_id: i64,
    meldung_id: Option<i64>,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    let sql = format!(
        "UPDATE meldung_vorschlag AS v SET status = ?2, \
         text = CASE WHEN ?3 THEN NULL ELSE v.text END, meldung_id = ?4, \
         erledigt_at = ?1, erledigt_von_id = ?5 \
         WHERE v.id = ?6 AND (?7 IS NULL OR v.einsatz_id = ?7) \
         AND v.status = 'offen' AND NOT {abgelaufen}",
        abgelaufen = ist_abgelaufen_sql!()
    );
    let n = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(status)
        .bind(leere_text)
        .bind(meldung_id)
        .bind(benutzer_id)
        .bind(vorschlag_id)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
    if n == 0 {
        let vorhanden: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM meldung_vorschlag WHERE id = ? AND (?2 IS NULL OR einsatz_id = ?2)",
        )
        .bind(vorschlag_id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
        return Err(match vorhanden {
            None => AppError::NotFound,
            Some(_) => AppError::Conflict("Der Vorschlag ist nicht mehr offen".into()),
        });
    }
    Ok(())
}

/// Übernimmt den Vorschlag als Meldung: Status `angenommen`, Text geleert, `meldung_id`,
/// `erledigt_*`, und die Herkunft wandert in die Meldung (sie überlebt den Vorschlag). Nur aus
/// `offen` und nicht abgelaufen, sonst `Conflict`.
pub async fn annehmen_tx(
    conn: &mut SqliteConnection,
    vorschlag_id: i64,
    meldung_id: i64,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    erledige_tx(
        conn,
        "angenommen",
        true,
        None,
        vorschlag_id,
        Some(meldung_id),
        benutzer_id,
        jetzt,
    )
    .await?;
    sqlx::query(
        "UPDATE meldung SET (herkunft_adapter, herkunft_kennung, herkunft_name, \
         herkunft_signiert) = (SELECT adapter, absender_kennung, absender_name, signiert \
         FROM meldung_vorschlag WHERE id = ?1) WHERE id = ?2",
    )
    .bind(vorschlag_id)
    .bind(meldung_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Verwirft einen offenen Vorschlag des Einsatzes. Fremd oder unbekannt ist `NotFound`, nicht
/// mehr offen oder abgelaufen ist `Conflict`.
pub async fn verwerfen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    vorschlag_id: i64,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    erledige_tx(
        conn,
        "verworfen",
        false,
        Some(einsatz_id),
        vorschlag_id,
        None,
        benutzer_id,
        jetzt,
    )
    .await
}

/// Löschlauf (Purge, Phase C): [`AUFBEWAHRUNG_TAGE`] Tage nach `erledigt_at`, bei offenen nach
/// `empfangen_at`. Gibt die Zahl der gelöschten Zeilen zurück.
pub async fn purge(pool: &SqlitePool, jetzt: &str) -> Result<u64, AppError> {
    Ok(sqlx::query(
        "DELETE FROM meldung_vorschlag WHERE \
         (erledigt_at IS NOT NULL AND erledigt_at < datetime(?1, ?2)) \
         OR (status = 'offen' AND empfangen_at < datetime(?1, ?2))",
    )
    .bind(jetzt)
    .bind(format!("-{AUFBEWAHRUNG_TAGE} days"))
    .execute(pool)
    .await?
    .rows_affected())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use crate::public_api::scope::Scope;

    /// Ein Maschinenzugang wie `public_api::zugang::anlegen` (liegt in den Fachmodulen darüber,
    /// ADR-0204), hier per SQL.
    mod zugang {
        use super::Scope;
        use sqlx::SqliteConnection;

        pub async fn anlegen(
            conn: &mut SqliteConnection,
            org_id: i64,
            name: &str,
            scopes: &[Scope],
            gueltig_bis: Option<&str>,
            von: Option<i64>,
            jetzt: &str,
        ) -> Result<String, crate::error::AppError> {
            let id = uuid::Uuid::new_v4().to_string();
            let scopes =
                serde_json::to_string(&scopes.iter().map(|s| s.as_str()).collect::<Vec<_>>())
                    .unwrap();
            sqlx::query(
                "INSERT INTO maschinenzugang (id, org_id, name, scopes, gueltig_bis, angelegt_at, \
                 angelegt_von) VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&id)
            .bind(org_id)
            .bind(name)
            .bind(scopes)
            .bind(gueltig_bis)
            .bind(jetzt)
            .bind(von)
            .execute(&mut *conn)
            .await?;
            Ok(id)
        }
    }

    const JETZT: &str = "2026-11-28 10:00:00";

    /// Das SQL-Prädikat braucht ein Literal (`concat!`); dieser Test bindet es an
    /// [`ABLAUF_STUNDEN`], damit eine Änderung der Konstante den Ablauf mitändert (Review M6).
    #[test]
    fn ablaufpraedikat_nutzt_ablauf_stunden() {
        assert!(
            ist_abgelaufen_sql!().contains(&format!("datetime(?1, '-{ABLAUF_STUNDEN} hours')")),
            "ist_abgelaufen_sql! weicht von ABLAUF_STUNDEN ab"
        );
    }

    async fn grundlage(pool: &SqlitePool) -> (i64, String, i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Test-Orga')")
            .execute(pool)
            .await
            .unwrap();
        let einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'E') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let z = {
            let mut c = pool.acquire().await.unwrap();
            zugang::anlegen(&mut c, 1, "Z1", &[Scope::LageRead], None, None, JETZT)
                .await
                .unwrap()
        };
        let benutzer: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leitung', 'leitung', 'x') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        freigeben(pool, &z, einsatz).await;
        (einsatz, z, benutzer)
    }

    /// Gibt den Einsatz für den Zugang frei und ersetzt eine frühere Freigabe (ohne Freigabe
    /// gilt ein offener Vorschlag als abgelaufen, LLH-2180).
    async fn freigeben(pool: &SqlitePool, zugang_id: &str, einsatz_id: i64) {
        sqlx::query("DELETE FROM maschinenzugang_freigabe WHERE zugang_id = ?")
            .bind(zugang_id)
            .execute(pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO maschinenzugang_freigabe (zugang_id, einsatz_id) VALUES (?, ?)")
            .bind(zugang_id)
            .bind(einsatz_id)
            .execute(pool)
            .await
            .unwrap();
    }

    fn herkunft() -> Herkunft {
        Herkunft {
            adapter: "boswatch".into(),
            kennung: "wache-1".into(),
            name: Some("Wache 1".into()),
            signiert: true,
        }
    }

    async fn einreichung(
        pool: &SqlitePool,
        einsatz_id: i64,
        zugang_id: &str,
        external_id: &str,
        empfangen_at: &str,
        jetzt: &str,
    ) -> Einreichung {
        let h = herkunft();
        let mut c = pool.acquire().await.unwrap();
        einreichen_tx(
            &mut c,
            &NeuerVorschlag {
                einsatz_id,
                zugang_id,
                external_id,
                text: "Keller läuft voll",
                herkunft: &h,
                gesendet_at: Some("2026-11-28 09:59:00"),
                empfangen_at,
            },
            jetzt,
        )
        .await
        .unwrap()
    }

    /// Reicht ein und erwartet `Neu` (`true`) oder `Wiederholung` (`false`), keine Grenze.
    async fn reiche(
        pool: &SqlitePool,
        einsatz_id: i64,
        zugang_id: &str,
        external_id: &str,
        empfangen_at: &str,
        jetzt: &str,
    ) -> (Vorschlag, bool) {
        match einreichung(
            pool,
            einsatz_id,
            zugang_id,
            external_id,
            empfangen_at,
            jetzt,
        )
        .await
        {
            Einreichung::Neu(v) => (v, true),
            Einreichung::Wiederholung(v) => (v, false),
            andere => panic!("unerwartet an einer Grenze: {andere:?}"),
        }
    }

    /// Legt `anzahl` Vorschläge des Zugangs am Einsatz in einer Anweisung an.
    async fn massen(
        pool: &SqlitePool,
        einsatz_id: i64,
        zugang_id: &str,
        anzahl: i64,
        empfangen_at: &str,
        status: &str,
    ) {
        sqlx::query(
            "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1) \
             INSERT INTO meldung_vorschlag (einsatz_id, zugang_id, external_id, text, adapter, \
             absender_kennung, signiert, empfangen_at, status) \
             SELECT ?2, ?3, 'massen-' || ?5 || '-' || i, 'x', 'a', 'k', 0, ?4, ?5 FROM n",
        )
        .bind(anzahl)
        .bind(einsatz_id)
        .bind(zugang_id)
        .bind(empfangen_at)
        .bind(status)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn meldung(pool: &SqlitePool, einsatz_id: i64, benutzer: i64) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, ereigniszeit, \
             eingang_at, erfasst_von_id) VALUES (?, 1, 'A', 'sonstige', 'x', ?2, ?2, ?3) \
             RETURNING id",
        )
        .bind(einsatz_id)
        .bind(JETZT)
        .bind(benutzer)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn einreichen_legt_an_und_meldet_die_dopplung() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        let (a, neu_a) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        let (b, neu_b) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        assert!(neu_a);
        assert!(!neu_b);
        assert_eq!(a.id, b.id);
        assert_eq!(a.status, VorschlagStatus::Offen);
        assert_eq!(a.herkunft, herkunft());
        assert_eq!(a.text.as_deref(), Some("Keller läuft voll"));
    }

    #[tokio::test]
    async fn gleiche_external_id_zweier_zugaenge_sind_zwei_vorschlaege() {
        let pool = db::test_pool().await;
        let (e, z1, _) = grundlage(&pool).await;
        let mut c = pool.acquire().await.unwrap();
        let z2 = zugang::anlegen(&mut c, 1, "Z2", &[Scope::LageRead], None, None, JETZT)
            .await
            .unwrap();
        drop(c);
        freigeben(&pool, &z2, e).await;
        let (a, neu_a) = reiche(&pool, e, &z1, "ext-1", JETZT, JETZT).await;
        let (b, neu_b) = reiche(&pool, e, &z2, "ext-1", JETZT, JETZT).await;
        assert!(neu_a && neu_b);
        assert_ne!(a.id, b.id);
        assert_eq!(zaehle_offene(&pool, e, JETZT).await.unwrap(), 2);
    }

    #[tokio::test]
    async fn nach_zwoelf_stunden_ist_ein_vorschlag_abgelaufen() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        let (v, _) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        // Genau zwölf Stunden zählen noch nicht als abgelaufen.
        let genau = "2026-11-28 22:00:00";
        assert_eq!(offene(&pool, e, genau).await.unwrap().len(), 1);
        let spaeter = "2026-11-28 22:01:00";
        assert!(offene(&pool, e, spaeter).await.unwrap().is_empty());
        assert_eq!(zaehle_offene(&pool, e, spaeter).await.unwrap(), 0);
        let (b, neu) = reiche(&pool, e, &z, "ext-1", JETZT, spaeter).await;
        assert!(!neu);
        assert_eq!(b.status, VorschlagStatus::Abgelaufen);
        let mut c = pool.acquire().await.unwrap();
        let fehler = laden_offen_tx(&mut c, e, v.id, spaeter).await.unwrap_err();
        assert!(matches!(fehler, AppError::Conflict(_)));
    }

    #[tokio::test]
    async fn am_abgeschlossenen_einsatz_und_am_spiegel_abgelaufen() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        let (v, _) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
            .bind(e)
            .execute(&pool)
            .await
            .unwrap();
        assert!(offene(&pool, e, JETZT).await.unwrap().is_empty());
        let mut c = pool.acquire().await.unwrap();
        assert!(matches!(
            laden_offen_tx(&mut c, e, v.id, JETZT).await,
            Err(AppError::Conflict(_))
        ));
        drop(c);

        let (e2, _, _) = {
            let id: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Spiegel') RETURNING id",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            (id, (), ())
        };
        freigeben(&pool, &z, e2).await;
        let (v2, _) = reiche(&pool, e2, &z, "ext-2", JETZT, JETZT).await;
        assert_eq!(offene(&pool, e2, JETZT).await.unwrap().len(), 1);
        crate::einsatz::spiegel_filter::als_spiegel_markieren(&pool, e2).await;
        assert!(offene(&pool, e2, JETZT).await.unwrap().is_empty());
        let mut c = pool.acquire().await.unwrap();
        assert!(matches!(
            laden_offen_tx(&mut c, e2, v2.id, JETZT).await,
            Err(AppError::Conflict(_))
        ));
    }

    #[tokio::test]
    async fn annehmen_leert_den_text_und_setzt_die_herkunft_der_meldung() {
        let pool = db::test_pool().await;
        let (e, z, b) = grundlage(&pool).await;
        let (v, _) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        let m = meldung(&pool, e, b).await;
        let mut c = pool.acquire().await.unwrap();
        annehmen_tx(&mut c, v.id, m, b, JETZT).await.unwrap();
        drop(c);
        let r = sqlx::query(
            "SELECT status, text, meldung_id, erledigt_at, erledigt_von_id \
             FROM meldung_vorschlag WHERE id = ?",
        )
        .bind(v.id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(r.get::<String, _>("status"), "angenommen");
        assert_eq!(r.get::<Option<String>, _>("text"), None);
        assert_eq!(r.get::<Option<i64>, _>("meldung_id"), Some(m));
        assert_eq!(
            r.get::<Option<String>, _>("erledigt_at").as_deref(),
            Some(JETZT)
        );
        assert_eq!(r.get::<Option<i64>, _>("erledigt_von_id"), Some(b));
        let h = sqlx::query(
            "SELECT herkunft_adapter, herkunft_kennung, herkunft_name, herkunft_signiert \
             FROM meldung WHERE id = ?",
        )
        .bind(m)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(h.get::<Option<String>, _>(0).as_deref(), Some("boswatch"));
        assert_eq!(h.get::<Option<String>, _>(1).as_deref(), Some("wache-1"));
        assert_eq!(h.get::<Option<String>, _>(2).as_deref(), Some("Wache 1"));
        assert_eq!(h.get::<Option<i64>, _>(3), Some(1));
        assert!(offene(&pool, e, JETZT).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn annehmen_zweimal_ist_ein_konflikt() {
        let pool = db::test_pool().await;
        let (e, z, b) = grundlage(&pool).await;
        let (v, _) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        let m = meldung(&pool, e, b).await;
        let mut c = pool.acquire().await.unwrap();
        annehmen_tx(&mut c, v.id, m, b, JETZT).await.unwrap();
        let zweites = annehmen_tx(&mut c, v.id, m, b, JETZT).await.unwrap_err();
        assert!(matches!(zweites, AppError::Conflict(_)));
        let verwerfen = verwerfen_tx(&mut c, e, v.id, b, JETZT).await.unwrap_err();
        assert!(matches!(verwerfen, AppError::Conflict(_)));
        let fremd = verwerfen_tx(&mut c, e + 99, v.id, b, JETZT)
            .await
            .unwrap_err();
        assert!(matches!(fremd, AppError::NotFound));
    }

    #[tokio::test]
    async fn verwerfen_schliesst_den_offenen_vorschlag() {
        let pool = db::test_pool().await;
        let (e, z, b) = grundlage(&pool).await;
        let (v, _) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        let mut c = pool.acquire().await.unwrap();
        verwerfen_tx(&mut c, e, v.id, b, JETZT).await.unwrap();
        drop(c);
        assert_eq!(zaehle_offene(&pool, e, JETZT).await.unwrap(), 0);
        let (d, neu) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        assert!(!neu);
        assert_eq!(d.status, VorschlagStatus::Verworfen);
    }

    #[tokio::test]
    async fn ohne_freigabe_ist_ein_offener_vorschlag_abgelaufen() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        let (v, _) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        sqlx::query("DELETE FROM maschinenzugang_freigabe")
            .execute(&pool)
            .await
            .unwrap();
        assert!(offene(&pool, e, JETZT).await.unwrap().is_empty());
        assert_eq!(zaehle_offene(&pool, e, JETZT).await.unwrap(), 0);
        let mut c = pool.acquire().await.unwrap();
        assert!(matches!(
            laden_offen_tx(&mut c, e, v.id, JETZT).await,
            Err(AppError::Conflict(_))
        ));
    }

    #[tokio::test]
    async fn nach_umstellen_der_freigabe_ist_er_am_alten_einsatz_abgelaufen() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        let e2: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Zweiter') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        freigeben(&pool, &z, e2).await;
        assert!(offene(&pool, e, JETZT).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn mit_widerrufenem_oder_abgelaufenem_zugang_ist_er_abgelaufen() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        sqlx::query("UPDATE maschinenzugang SET gueltig_bis = '2026-11-28 10:01:00' WHERE id = ?")
            .bind(&z)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(offene(&pool, e, JETZT).await.unwrap().len(), 1);
        sqlx::query("UPDATE maschinenzugang SET gueltig_bis = ? WHERE id = ?")
            .bind(JETZT)
            .bind(&z)
            .execute(&pool)
            .await
            .unwrap();
        assert!(offene(&pool, e, JETZT).await.unwrap().is_empty());
        sqlx::query(
            "UPDATE maschinenzugang SET gueltig_bis = NULL, zustand = 'widerrufen' WHERE id = ?",
        )
        .bind(&z)
        .execute(&pool)
        .await
        .unwrap();
        assert!(offene(&pool, e, JETZT).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn der_zweihundertunderste_offene_vorschlag_ist_zu_viel() {
        let pool = db::test_pool().await;
        let (e, z, b) = grundlage(&pool).await;
        massen(&pool, e, &z, OFFENE_JE_ZUGANG - 1, JETZT, "offen").await;
        let (letzter, neu) = reiche(&pool, e, &z, "letzter", JETZT, JETZT).await;
        assert!(neu);
        assert!(matches!(
            einreichung(&pool, e, &z, "zu-viel", JETZT, JETZT).await,
            Einreichung::ZuVieleOffene
        ));
        let mut c = pool.acquire().await.unwrap();
        verwerfen_tx(&mut c, e, letzter.id, b, JETZT).await.unwrap();
        drop(c);
        assert!(matches!(
            einreichung(&pool, e, &z, "zu-viel", JETZT, JETZT).await,
            Einreichung::Neu(_)
        ));
    }

    #[tokio::test]
    async fn abgelaufene_belegen_den_deckel_nicht() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        massen(
            &pool,
            e,
            &z,
            OFFENE_JE_ZUGANG,
            "2026-11-27 20:00:00",
            "offen",
        )
        .await;
        assert!(matches!(
            einreichung(&pool, e, &z, "neu", JETZT, JETZT).await,
            Einreichung::Neu(_)
        ));
    }

    #[tokio::test]
    async fn der_tausendunderste_am_tag_ist_zu_viel() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        massen(
            &pool,
            e,
            &z,
            NEUE_JE_TAG,
            "2026-11-27 10:00:01",
            "verworfen",
        )
        .await;
        assert!(matches!(
            einreichung(&pool, e, &z, "neu", JETZT, JETZT).await,
            Einreichung::Tagesgrenze
        ));
        // Eine Sekunde später liegt der älteste außerhalb der 24 Stunden.
        let spaeter = "2026-11-28 10:00:02";
        assert!(matches!(
            einreichung(&pool, e, &z, "neu", spaeter, spaeter).await,
            Einreichung::Neu(_)
        ));
    }

    #[tokio::test]
    async fn eine_wiederholung_am_deckel_bleibt_eine_wiederholung() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        let (v, _) = reiche(&pool, e, &z, "ext-1", JETZT, JETZT).await;
        massen(&pool, e, &z, NEUE_JE_TAG, JETZT, "offen").await;
        match einreichung(&pool, e, &z, "ext-1", JETZT, JETZT).await {
            Einreichung::Wiederholung(w) => assert_eq!(w.id, v.id),
            andere => panic!("erwartet Wiederholung, war {andere:?}"),
        }
    }

    #[tokio::test]
    async fn die_liste_endet_bei_liste_max_und_nennt_den_zugang() {
        let pool = db::test_pool().await;
        let (e, z, _) = grundlage(&pool).await;
        massen(&pool, e, &z, LISTE_MAX + 5, JETZT, "offen").await;
        let liste = offene(&pool, e, JETZT).await.unwrap();
        assert_eq!(liste.len() as i64, LISTE_MAX);
        assert!(
            liste.windows(2).all(|w| w[0].id < w[1].id),
            "älteste zuerst"
        );
        assert_eq!(zaehle_offene(&pool, e, JETZT).await.unwrap(), LISTE_MAX + 5);
        let kopf = liste[0].zugang.as_ref().unwrap();
        assert_eq!((kopf.id.as_str(), kopf.name.as_str()), (z.as_str(), "Z1"));
    }

    #[tokio::test]
    async fn offene_je_zugang_zaehlt_absteigend() {
        let pool = db::test_pool().await;
        let (e, z1, _) = grundlage(&pool).await;
        let mut c = pool.acquire().await.unwrap();
        let z2 = zugang::anlegen(&mut c, 1, "Z2", &[Scope::LageRead], None, None, JETZT)
            .await
            .unwrap();
        drop(c);
        freigeben(&pool, &z2, e).await;
        massen(&pool, e, &z1, 3, JETZT, "offen").await;
        massen(&pool, e, &z2, 5, JETZT, "offen").await;
        // Abgelaufene zählen nicht.
        reiche(&pool, e, &z1, "alt", "2026-11-27 20:00:00", JETZT).await;
        let je: Vec<(String, i64)> = offene_je_zugang(&pool, e, JETZT)
            .await
            .unwrap()
            .into_iter()
            .map(|(k, n)| (k.name, n))
            .collect();
        assert_eq!(je, vec![("Z2".to_string(), 5), ("Z1".to_string(), 3)]);
    }

    #[tokio::test]
    async fn verwerfen_je_zugang_trifft_nur_offene_dieses_zugangs_und_einsatzes() {
        let pool = db::test_pool().await;
        let (e, z1, b) = grundlage(&pool).await;
        let mut c = pool.acquire().await.unwrap();
        let z2 = zugang::anlegen(&mut c, 1, "Z2", &[Scope::LageRead], None, None, JETZT)
            .await
            .unwrap();
        drop(c);
        freigeben(&pool, &z2, e).await;
        massen(&pool, e, &z1, 3, JETZT, "offen").await;
        massen(&pool, e, &z1, 1, JETZT, "angenommen").await;
        reiche(&pool, e, &z1, "alt", "2026-11-27 20:00:00", JETZT).await;
        massen(&pool, e, &z2, 2, JETZT, "offen").await;

        let mut c = pool.acquire().await.unwrap();
        assert_eq!(
            verwerfen_je_zugang_tx(&mut c, e + 99, &z1, b, JETZT)
                .await
                .unwrap(),
            0
        );
        assert_eq!(
            verwerfen_je_zugang_tx(&mut c, e, &z1, b, JETZT)
                .await
                .unwrap(),
            3
        );
        drop(c);
        assert_eq!(zaehle_offene(&pool, e, JETZT).await.unwrap(), 2);
        let je_status: Vec<(String, i64)> = sqlx::query_as(
            "SELECT status, COUNT(*) FROM meldung_vorschlag WHERE zugang_id = ? \
             GROUP BY status ORDER BY status",
        )
        .bind(&z1)
        .fetch_all(&pool)
        .await
        .unwrap();
        // Der abgelaufene bleibt `offen` gespeichert, der angenommene unberührt.
        assert_eq!(
            je_status,
            vec![
                ("angenommen".to_string(), 1),
                ("offen".to_string(), 1),
                ("verworfen".to_string(), 3)
            ]
        );
    }

    #[tokio::test]
    async fn purge_loescht_nach_sieben_tagen_und_laesst_juengere() {
        let pool = db::test_pool().await;
        let (e, z, b) = grundlage(&pool).await;
        // Offen, älter als sieben Tage; offen, jünger; erledigt vor acht Tagen; erledigt vor sechs.
        let alt = "2026-11-20 09:00:00";
        let (a, _) = reiche(&pool, e, &z, "alt", alt, alt).await;
        let (j, _) = reiche(&pool, e, &z, "jung", "2026-11-27 09:00:00", JETZT).await;
        let (x, _) = reiche(&pool, e, &z, "erledigt-alt", "2026-11-19 09:00:00", alt).await;
        let (y, _) = reiche(&pool, e, &z, "erledigt-jung", "2026-11-22 09:00:00", alt).await;
        sqlx::query("UPDATE meldung_vorschlag SET status = 'verworfen', erledigt_at = '2026-11-20 08:00:00', erledigt_von_id = ? WHERE id = ?")
            .bind(b).bind(x.id).execute(&pool).await.unwrap();
        sqlx::query("UPDATE meldung_vorschlag SET status = 'verworfen', erledigt_at = '2026-11-22 12:00:00', erledigt_von_id = ? WHERE id = ?")
            .bind(b).bind(y.id).execute(&pool).await.unwrap();
        assert_eq!(purge(&pool, JETZT).await.unwrap(), 2);
        let rest: Vec<i64> = sqlx::query_scalar("SELECT id FROM meldung_vorschlag ORDER BY id")
            .fetch_all(&pool)
            .await
            .unwrap();
        assert_eq!(rest, vec![j.id, y.id]);
        assert!(!rest.contains(&a.id));
    }
}
