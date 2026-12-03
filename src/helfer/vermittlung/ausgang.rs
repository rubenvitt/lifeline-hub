//! Der Ausgang des Hubs (LLH-2392, ADR-0153): Meldungen einer vermittelten Helfer-Kopplung an das
//! ELW, das den Einsatz führt. Der Hub stellt sie im Abgleich zu (`helfer_meldungen`, älteste
//! zuerst) und löscht eine Meldung erst, wenn das ELW sie quittiert (`helfer_meldung_quittungen`).
//! Je Einsatz stehen höchstens [`AUSGANG_JE_EINSATZ_MAX`] offen; was älter als
//! [`AUSGANG_ALTER_MAX`] ist, löscht der Takt ohne Zustellung, außer `raus` und `abgemeldet`.
//! Zugestellt wird nur, solange die Instanzkopplung den Spiegel trägt
//! (`hub::spiegel_traegt_sql`); `raus` und `abgemeldet` gehen immer.

use super::{
    is_daten_klein, is_kennung_gueltig, HelferMeldung, MeldungArt, AUSGANG_ALTER_MAX,
    AUSGANG_JE_EINSATZ_MAX, GRUND_AUSGANG_VOLL, HELFER_DATEN_BYTES_MAX, HELFER_MELDUNGEN_BYTES_MAX,
    HELFER_MELDUNGEN_MAX,
};
use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

/// Reiht eine Meldung zur Helfer-Kopplung `kopplung_id` ein, wenn sie an eine Instanzkopplung
/// vermittelt ist (`vermittelt_an`); sonst geschieht nichts. In der Transaktion des Aufrufers.
/// Daten über [`HELFER_DATEN_BYTES_MAX`] sind 400: Das ELW lehnte sonst das ganze Paket ab.
pub async fn einreihen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    art: MeldungArt,
    daten: serde_json::Value,
) -> Result<(), AppError> {
    let zeile: Option<(Option<i64>, i64, Option<String>)> = sqlx::query_as(
        "SELECT vermittelt_an, einsatz_id, ferne_kennung FROM geraet_kopplung WHERE id = ?",
    )
    .bind(kopplung_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((vermittelt_an, einsatz_id, ferne_kennung)) = zeile else {
        return Err(AppError::NotFound);
    };
    let Some(instanz_kopplung_id) = vermittelt_an else {
        return Ok(());
    };
    let Some(ferne_kennung) = ferne_kennung.filter(|k| is_kennung_gueltig(k)) else {
        return Err(AppError::Internal(format!(
            "Vermittelte Helfer-Kopplung {kopplung_id} ohne gültige ferne Kennung"
        )));
    };
    if !is_daten_klein(&daten) {
        return Err(AppError::Validation(format!(
            "Die Angaben für die führende Stelle sind größer als {HELFER_DATEN_BYTES_MAX} Byte"
        )));
    }
    sqlx::query(
        "INSERT INTO helfer_vermittlung_ausgang \
         (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(instanz_kopplung_id)
    .bind(einsatz_id)
    .bind(kopplung_id)
    .bind(&ferne_kennung)
    .bind(art.as_str())
    .bind(daten.to_string())
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// 503 [`GRUND_AUSGANG_VOLL`], wenn für den Einsatz schon [`AUSGANG_JE_EINSATZ_MAX`] Meldungen
/// offen sind, über alle Instanzkopplungen. Vor `join`, Ziel, Pause und Quittung; „Ich bin raus“
/// und Abmelden fragen nicht.
pub async fn check_platz(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<(), AppError> {
    let offen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM helfer_vermittlung_ausgang WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
    if usize::try_from(offen).unwrap_or(usize::MAX) >= AUSGANG_JE_EINSATZ_MAX {
        return Err(AppError::ServiceUnavailableGrund {
            meldung: "Die führende Stelle hat noch nicht alle Meldungen abgeholt. Bitte später \
                      erneut versuchen."
                .into(),
            grund: GRUND_AUSGANG_VOLL,
        });
    }
    Ok(())
}

/// Eine Zeile des Ausgangs mit der Kennung des Einsatzes.
#[derive(sqlx::FromRow)]
struct AusgangZeile {
    id: i64,
    ferne_kennung: String,
    einsatz: String,
    art: String,
    daten: String,
    erstellt_at: String,
}

/// Die offenen Meldungen an eine Instanzkopplung, aufsteigend nach `id`: höchstens
/// [`HELFER_MELDUNGEN_MAX`] und so viele, wie in `min(rest, HELFER_MELDUNGEN_BYTES_MAX)` Bytes
/// passen (je Meldung ihr JSON und ein Komma). Die erste, die nicht passt, beendet die Liste,
/// damit die Reihenfolge hält. Eine Zeile, die das ELW ablehnen müsste, bleibt aus und verfällt
/// mit [`AUSGANG_ALTER_MAX`]. Trägt die Instanzkopplung den Spiegel nicht mehr (Org-Zuordnung
/// widerrufen, Spiegel beendet, Kopplung nicht aktiv), gehen nur noch `raus` und `abgemeldet`
/// hinaus: Sie verraten nichts über die Kraft und beenden die ferne Kopplung am ELW.
pub async fn list_offene(
    pool: &SqlitePool,
    instanz_kopplung_id: i64,
    rest: usize,
) -> Result<Vec<HelferMeldung>, AppError> {
    let zeilen: Vec<AusgangZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT a.id, a.ferne_kennung, e.kennung AS einsatz, a.art, a.daten, a.erstellt_at \
         FROM helfer_vermittlung_ausgang a JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE a.instanz_kopplung_id = ? AND e.kennung IS NOT NULL \
           AND (a.art IN ('raus', 'abgemeldet') OR {}) \
         ORDER BY a.id LIMIT ?",
        super::hub::spiegel_traegt_sql("a.einsatz_id", "a.instanz_kopplung_id")
    )))
    .bind(instanz_kopplung_id)
    .bind(i64::try_from(HELFER_MELDUNGEN_MAX).unwrap_or(i64::MAX))
    .fetch_all(pool)
    .await?;
    let mut rest = rest.min(HELFER_MELDUNGEN_BYTES_MAX);
    let mut meldungen = Vec::new();
    for z in zeilen {
        let (Some(art), Ok(daten)) = (MeldungArt::parse(&z.art), serde_json::from_str(&z.daten))
        else {
            tracing::warn!(
                id = z.id,
                "Vermittlung: unlesbare Meldung im Ausgang übersprungen"
            );
            continue;
        };
        let m = HelferMeldung {
            id: z.id,
            kennung: z.ferne_kennung,
            einsatz: z.einsatz,
            art: art.as_str().to_owned(),
            daten,
            seit: z.erstellt_at,
        };
        if !m.is_gueltig() {
            tracing::warn!(
                id = m.id,
                "Vermittlung: ungültige Meldung im Ausgang übersprungen"
            );
            continue;
        }
        if !crate::ortung::fern::passt(&mut rest, &m) {
            break;
        }
        meldungen.push(m);
    }
    Ok(meldungen)
}

/// Löscht die quittierten Meldungen, nur Zeilen dieser Instanzkopplung. Liefert die Zahl. Die
/// Liste hat `SpiegelPaket::check` schon auf [`super::HELFER_QUITTUNGEN_MAX`] begrenzt.
pub async fn delete_quittiert(
    pool: &SqlitePool,
    instanz_kopplung_id: i64,
    ids: &[i64],
) -> Result<u64, AppError> {
    if ids.is_empty() {
        return Ok(0);
    }
    let ids = serde_json::to_string(ids).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::write_retry!(pool, |conn| {
        let r = sqlx::query(
            "DELETE FROM helfer_vermittlung_ausgang \
             WHERE instanz_kopplung_id = ? AND id IN (SELECT value FROM json_each(?))",
        )
        .bind(instanz_kopplung_id)
        .bind(&ids)
        .execute(&mut *conn)
        .await?;
        Ok(r.rows_affected())
    })
}

/// Löscht alle offenen Meldungen einer Helfer-Kopplung des Hubs.
pub async fn delete_fuer_kopplung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM helfer_vermittlung_ausgang WHERE kopplung_id = ?")
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Löscht Meldungen, die älter als [`AUSGANG_ALTER_MAX`] sind, ohne Zustellung (Takt in
/// `geraet::ablauf`). Liefert die Zahl. `raus` und `abgemeldet` bleiben bis zur Quittung: Eine
/// bestätigte Kopplung läuft am ELW bis zu 72 h, und ohne die Meldung bliebe dort eine entlassene
/// Kraft aktiv. Je Kopplung gibt es höchstens eine; sie fallen mit der Kopplung
/// ([`delete_fuer_kopplung`]), der Instanzkopplung oder dem Einsatz.
pub async fn delete_veraltet(pool: &SqlitePool) -> Result<u64, AppError> {
    let alter = chrono::Duration::from_std(AUSGANG_ALTER_MAX)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let grenze = crate::zeit::formatiere_utc(chrono::Utc::now() - alter);
    crate::write_retry!(pool, |conn| {
        let r = sqlx::query(
            "DELETE FROM helfer_vermittlung_ausgang \
             WHERE erstellt_at < ? AND art NOT IN ('raus', 'abgemeldet')",
        )
        .bind(&grenze)
        .execute(&mut *conn)
        .await?;
        Ok(r.rows_affected())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::response::IntoResponse;

    /// Org, Einsatz mit Kennung und zwei Instanzkopplungen (1 und 2).
    async fn grundlage() -> (SqlitePool, i64) {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung, kennung) VALUES (1, 'E', 'elw/1-ab') \
             RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        for id in [1, 2] {
            sqlx::query(
                "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
                 gegenueber_name, richtung, zustand) \
                 VALUES (?, ?, 's', 'ELW', 'wird_gemeldet', 'aktiv')",
            )
            .bind(id)
            .bind(format!("elw{id}"))
            .execute(&pool)
            .await
            .unwrap();
        }
        crate::instanz::spiegel::kontingent::testhilfe::als_spiegel(&pool, einsatz, 1).await;
        (pool, einsatz)
    }

    async fn zeile(pool: &SqlitePool, instanz_kopplung_id: i64, einsatz: i64, art: &str) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO helfer_vermittlung_ausgang \
             (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
             VALUES (?, ?, 7, '00000000-0000-4000-8000-000000000007', ?, '{\"x\":1}') \
             RETURNING id",
        )
        .bind(instanz_kopplung_id)
        .bind(einsatz)
        .bind(art)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn liste_haelt_budget_und_reihenfolge() {
        let (pool, einsatz) = grundlage().await;
        let a = zeile(&pool, 1, einsatz, "angemeldet").await;
        let b = zeile(&pool, 1, einsatz, "ziel_geaendert").await;
        let c = zeile(&pool, 1, einsatz, "abgemeldet").await;
        zeile(&pool, 2, einsatz, "raus").await;
        let alle = list_offene(&pool, 1, usize::MAX).await.unwrap();
        assert_eq!(
            alle.iter().map(|m| m.id).collect::<Vec<_>>(),
            [a, b, c],
            "aufsteigend, nur diese Instanzkopplung"
        );
        assert_eq!(alle[0].art(), Some(MeldungArt::Angemeldet));
        assert_eq!(alle[0].einsatz, "elw/1-ab");
        assert_eq!(alle[0].kennung, "00000000-0000-4000-8000-000000000007");
        assert_eq!(alle[0].daten, serde_json::json!({ "x": 1 }));
        // Budget für die ersten zwei samt Komma, nicht für die dritte.
        let kosten = |m: &HelferMeldung| serde_json::to_vec(m).unwrap().len() + 1;
        let budget = kosten(&alle[0]) + kosten(&alle[1]) + kosten(&alle[2]) - 1;
        let zwei = list_offene(&pool, 1, budget).await.unwrap();
        assert_eq!(zwei.iter().map(|m| m.id).collect::<Vec<_>>(), [a, b]);
        assert!(
            list_offene(&pool, 1, kosten(&alle[0]) - 1)
                .await
                .unwrap()
                .is_empty(),
            "passt die erste nicht, kommt keine"
        );
    }

    #[tokio::test]
    async fn quittung_loescht_nur_eigene_kopplung() {
        let (pool, einsatz) = grundlage().await;
        let eigen = zeile(&pool, 1, einsatz, "raus").await;
        let fremd = zeile(&pool, 2, einsatz, "raus").await;
        let n = delete_quittiert(&pool, 1, &[eigen, fremd]).await.unwrap();
        assert_eq!(n, 1);
        let uebrig: Vec<i64> =
            sqlx::query_scalar("SELECT id FROM helfer_vermittlung_ausgang ORDER BY id")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(
            uebrig,
            [fremd],
            "die Zeile der anderen Instanzkopplung bleibt"
        );
    }

    #[tokio::test]
    async fn platz_ist_bei_500_voll() {
        let (pool, einsatz) = grundlage().await;
        sqlx::query(
            "INSERT INTO helfer_vermittlung_ausgang \
             (instanz_kopplung_id, einsatz_id, kopplung_id, ferne_kennung, art, daten) \
             WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) \
             SELECT 1, ?, i, 'k', 'raus', '{}' FROM n",
        )
        .bind((AUSGANG_JE_EINSATZ_MAX - 1) as i64)
        .bind(einsatz)
        .execute(&pool)
        .await
        .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        check_platz(&mut conn, einsatz).await.expect("499 offen");
        drop(conn);
        zeile(&pool, 2, einsatz, "raus").await;
        let mut conn = pool.acquire().await.unwrap();
        let fehler = check_platz(&mut conn, einsatz)
            .await
            .expect_err("500 offen, über alle Instanzkopplungen des Einsatzes");
        let antwort = fehler.into_response();
        assert_eq!(
            antwort.status(),
            axum::http::StatusCode::SERVICE_UNAVAILABLE
        );
        let bytes = axum::body::to_bytes(antwort.into_body(), usize::MAX)
            .await
            .unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["reason"], "relay_backlog");
        assert_eq!(GRUND_AUSGANG_VOLL, "relay_backlog");
    }

    /// Ergänzend: der Takt löscht nur, was älter als [`AUSGANG_ALTER_MAX`] ist, und nie `raus`
    /// oder `abgemeldet` (Fixwelle I3).
    #[tokio::test]
    async fn ausgang_loescht_veraltete_meldungen() {
        let (pool, einsatz) = grundlage().await;
        let alt = zeile(&pool, 1, einsatz, "pausiert").await;
        let raus = zeile(&pool, 1, einsatz, "raus").await;
        let abgemeldet = zeile(&pool, 1, einsatz, "abgemeldet").await;
        let neu = zeile(&pool, 1, einsatz, "pausiert").await;
        let vorher = chrono::Utc::now()
            - chrono::Duration::from_std(AUSGANG_ALTER_MAX).unwrap()
            - chrono::Duration::minutes(1);
        sqlx::query("UPDATE helfer_vermittlung_ausgang SET erstellt_at = ? WHERE id <> ?")
            .bind(crate::zeit::formatiere_utc(vorher))
            .bind(neu)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(delete_veraltet(&pool).await.unwrap(), 1);
        let uebrig: Vec<i64> =
            sqlx::query_scalar("SELECT id FROM helfer_vermittlung_ausgang ORDER BY id")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(uebrig, [raus, abgemeldet, neu], "nur {alt} ist verfallen");
    }

    /// Ergänzend: `einreihen` schreibt nur für eine vermittelte Kopplung, und zu große Daten
    /// gehen nicht in den Ausgang (das ELW lehnte sonst das ganze Paket ab).
    #[tokio::test]
    async fn ausgang_reiht_nur_vermittelte_kopplungen_ein() {
        let (pool, einsatz) = grundlage().await;
        sqlx::query(
            "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (903, 1, 'Gerät', 'geraet', 'x')",
        )
        .execute(&pool)
        .await
        .unwrap();
        // Die Ansicht ist hier gleich: `einreihen` liest nur Einsatz und Vermittlung.
        let gk: i64 = sqlx::query_scalar(
            "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
             erstellt_von, laeuft_ab_at) VALUES (?, 903, 'lagemonitor', 'Monitor', 903, \
             '2099-01-01 00:00:00') RETURNING id",
        )
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        einreihen(&mut conn, gk, MeldungArt::Raus, serde_json::json!({}))
            .await
            .unwrap();
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM helfer_vermittlung_ausgang")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        assert_eq!(n, 0, "nicht vermittelt");
        sqlx::query(
            "UPDATE geraet_kopplung SET vermittelt_an = 2, \
             ferne_kennung = '00000000-0000-4000-8000-000000000001' WHERE id = ?",
        )
        .bind(gk)
        .execute(&mut *conn)
        .await
        .unwrap();
        einreihen(
            &mut conn,
            gk,
            MeldungArt::Raus,
            serde_json::json!({ "a": 1 }),
        )
        .await
        .unwrap();
        let zu_gross = serde_json::json!({ "a": "x".repeat(HELFER_DATEN_BYTES_MAX) });
        assert!(einreihen(&mut conn, gk, MeldungArt::Raus, zu_gross)
            .await
            .is_err());
        drop(conn);
        let m = list_offene(&pool, 2, usize::MAX).await.unwrap();
        assert_eq!(m.len(), 1);
        assert_eq!(m[0].art(), Some(MeldungArt::Raus));
        assert_eq!(m[0].kennung, "00000000-0000-4000-8000-000000000001");
        assert_eq!(m[0].daten, serde_json::json!({ "a": 1 }));
        let mut conn = pool.acquire().await.unwrap();
        delete_fuer_kopplung(&mut conn, gk).await.unwrap();
        drop(conn);
        assert!(list_offene(&pool, 2, usize::MAX).await.unwrap().is_empty());
    }
}
