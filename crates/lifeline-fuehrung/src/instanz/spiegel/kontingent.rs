//! Kontingent je Kopplung (LLH-2184, `src/AGENTS.md`, Instanzkopplung): Eine Gegenstelle legt
//! höchstens so viele Spiegel-Einsätze an und lässt höchstens so viele Bytes an Inhalten holen.
//! Die Paketgrenzen (`paket`, `anhang::INHALT_MAX`) gelten je Paket, dieses über die Zeit.
//! Herleitung: `docs/superpowers/specs/2026-11-30-bpadlblp-abgleich-robust-gegenstelle-design.md`.

use crate::error::AppError;
use sqlx::SqliteConnection;
use std::sync::OnceLock;

/// Vorgabe der Spiegel-Einsätze je Kopplung (`--instanz-spiegel-einsaetze-max`).
pub const EINSAETZE_VORGABE: u64 = 2000;
/// Vorgabe der Inhalte je Kopplung in GiB (`--instanz-spiegel-inhalt-gib-max`).
pub const GIB_VORGABE: u64 = 20;
const GIB: i64 = 1 << 30;

static AKTUELL: OnceLock<Kontingent> = OnceLock::new();

/// Grenzen einer Kopplung.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Kontingent {
    /// Höchstzahl Spiegel-Einsätze.
    pub einsaetze: i64,
    /// Höchstens so viele Bytes fertiger und begonnener Inhalte.
    pub bytes: i64,
}

impl Default for Kontingent {
    fn default() -> Self {
        Self::aus_optionen(EINSAETZE_VORGABE, GIB_VORGABE)
    }
}

impl Kontingent {
    /// Ohne Grenze: für ein Archiv, das ein Admin einspielt (keine Gegenstelle).
    pub fn unbegrenzt() -> Self {
        Self {
            einsaetze: i64::MAX,
            bytes: i64::MAX,
        }
    }

    fn aus_optionen(einsaetze: u64, gib: u64) -> Self {
        Self {
            einsaetze: i64::try_from(einsaetze).unwrap_or(i64::MAX),
            bytes: i64::try_from(gib).unwrap_or(i64::MAX).saturating_mul(GIB),
        }
    }
}

/// Setzt die Grenzen einmal beim Start.
pub fn set(einsaetze: u64, gib: u64) {
    let _ = AKTUELL.set(Kontingent::aus_optionen(einsaetze, gib));
}

/// Die geltenden Grenzen (ohne [`set`] die Vorgaben).
pub fn aktuell() -> Kontingent {
    AKTUELL.get().copied().unwrap_or_default()
}

/// Spiegel-Einsätze der Kopplung, auch beendete und abgeschlossene: sie belegen Platz. Ein
/// verwahrter Einsatz ist umgewandelt und zählt nicht mehr.
pub async fn count_einsaetze(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_spiegel s \
         JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id WHERE o.kopplung_id = ?",
    )
    .bind(kopplung_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Bytes der Inhalte an Spiegeln der Kopplung, die fertig oder begonnen sind.
pub async fn load_bytes_belegt(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT COALESCE(SUM(a.groesse), 0) FROM spiegel_anhang a \
         JOIN einsatz_spiegel s ON s.einsatz_id = a.einsatz_id \
         JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
         WHERE o.kopplung_id = ? AND (a.fertig_at IS NOT NULL OR a.empfangen > 0)",
    )
    .bind(kopplung_id)
    .fetch_one(&mut *conn)
    .await?)
}

fn gib(bytes: i64) -> String {
    let wert = bytes as f64 / GIB as f64;
    if wert.fract() == 0.0 {
        format!("{wert:.0}")
    } else {
        format!("{wert:.1}").replace('.', ",")
    }
}

/// Hinweis an der Kopplung, solange ein Kontingent erschöpft ist; sonst `None`.
pub fn build_hinweis(
    einsaetze: i64,
    bytes: i64,
    k: Kontingent,
    gegenueber: &str,
) -> Option<String> {
    let mut teile = Vec::new();
    if einsaetze >= k.einsaetze {
        teile.push(format!(
            "Kontingent erreicht: {einsaetze} gespiegelte Einsätze von {gegenueber} (Grenze {}); \
             weitere werden nicht übernommen.",
            k.einsaetze
        ));
    }
    if bytes >= k.bytes {
        teile.push(format!(
            "Kontingent für Anhänge erreicht: {} GiB von {gegenueber} (Grenze {} GiB); \
             weitere Inhalte werden nicht geholt.",
            gib(bytes),
            gib(k.bytes)
        ));
    }
    (!teile.is_empty()).then(|| teile.join(" "))
}

/// Kopplungen, Spiegel und Inhalte in Tests (auch `anhang`).
#[cfg(test)]
pub(crate) mod testhilfe {
    use sqlx::SqlitePool;

    pub(crate) async fn exec(pool: &SqlitePool, sql: &str) {
        sqlx::raw_sql(sqlx::AssertSqlSafe(sql.to_string()))
            .execute(pool)
            .await
            .unwrap();
    }

    /// Zwei Kopplungen (1, 2) mit je einer Org-Zuordnung (11, 12) für Org 1.
    pub(crate) async fn zwei_kopplungen() -> SqlitePool {
        let pool = crate::db::test_pool().await;
        exec(
            &pool,
            "INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Org')",
        )
        .await;
        for id in [1, 2] {
            exec(
                &pool,
                &format!(
                    "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
                     gegenueber_name, richtung, zustand, gegenueber_adresse) \
                     VALUES ({id}, 'g{id}', 'x', 'G', 'meldet_sich', 'aktiv', 'https://h'); \
                     INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, \
                     fremde_org_kennung, fremde_org_name) VALUES (1{id}, {id}, 1, 'g{id}/1', 'Org')"
                ),
            )
            .await;
        }
        pool
    }

    /// Macht den Einsatz `einsatz` (Org 1) zum laufenden Spiegel der Instanzkopplung `kopplung`,
    /// über eine neue Org-Zuordnung (Helfer-Vermittlung, LLH-2392).
    pub(crate) async fn als_spiegel(pool: &SqlitePool, einsatz: i64, kopplung: i64) {
        exec(
            pool,
            &format!(
                "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
                 fremde_org_name) VALUES (9{kopplung}, {kopplung}, 1, 'v{kopplung}/1', 'Org'); \
                 INSERT INTO spiegel_uebernahme (id) VALUES (1); \
                 INSERT INTO einsatz_spiegel (einsatz_id, kopplung_org_id, fremde_kennung) \
                 VALUES ({einsatz}, 9{kopplung}, 'v/{einsatz}'); DELETE FROM spiegel_uebernahme"
            ),
        )
        .await;
    }

    /// Ein Spiegel-Einsatz an der Zuordnung `kopplung_org_id`.
    pub(crate) async fn spiegel(pool: &SqlitePool, kopplung_org_id: i64) -> i64 {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        exec(
            pool,
            &format!(
                "UPDATE einsatz SET kennung = 'g/{id}' WHERE id = {id}; \
                 INSERT INTO spiegel_uebernahme (id) VALUES (1); \
                 INSERT INTO einsatz_spiegel (einsatz_id, kopplung_org_id, fremde_kennung) \
                 VALUES ({id}, {kopplung_org_id}, 'g/{id}'); DELETE FROM spiegel_uebernahme"
            ),
        )
        .await;
        id
    }

    pub(crate) async fn inhalt(
        pool: &SqlitePool,
        einsatz: i64,
        n: i64,
        groesse: i64,
        zustand: &str,
    ) {
        let (empfangen, fertig) = match zustand {
            "fertig" => (groesse, "'2026-11-30 12:00:00'"),
            "begonnen" => (1, "NULL"),
            _ => (0, "NULL"),
        };
        exec(
            pool,
            &format!(
                "INSERT INTO spiegel_anhang (einsatz_id, art, lokaler_schluessel, \
                 fremder_schluessel, sha256, groesse, empfangen, fertig_at) \
                 VALUES ({einsatz}, 'anhang', '{n}', '{n}', 'x', {groesse}, {empfangen}, {fertig})"
            ),
        )
        .await;
    }
}

#[cfg(test)]
mod tests {
    use super::testhilfe::*;
    use super::*;

    #[test]
    fn vorgaben_sind_2000_einsaetze_und_20_gib() {
        let k = Kontingent::default();
        assert_eq!(k.einsaetze, 2000);
        assert_eq!(k.bytes, 20 * 1024 * 1024 * 1024);
    }

    #[tokio::test]
    async fn zaehlt_nur_spiegel_dieser_kopplung() {
        let pool = zwei_kopplungen().await;
        spiegel(&pool, 11).await;
        spiegel(&pool, 11).await;
        spiegel(&pool, 12).await;
        // Ein eigener Einsatz zählt nicht.
        exec(
            &pool,
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Eigen')",
        )
        .await;
        let mut conn = pool.acquire().await.unwrap();
        assert_eq!(count_einsaetze(&mut conn, 1).await.unwrap(), 2);
        assert_eq!(count_einsaetze(&mut conn, 2).await.unwrap(), 1);
    }

    #[tokio::test]
    async fn belegt_zaehlt_fertige_und_begonnene() {
        let pool = zwei_kopplungen().await;
        let a = spiegel(&pool, 11).await;
        inhalt(&pool, a, 1, 10, "fertig").await;
        inhalt(&pool, a, 2, 5, "begonnen").await;
        inhalt(&pool, a, 3, 100, "offen").await;
        let b = spiegel(&pool, 12).await;
        inhalt(&pool, b, 4, 1000, "fertig").await;
        // Inhalt eines eigenen Einsatzes (ein neuer Führer holt ihn vom alten) zählt nicht.
        let eigen: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Eigen') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        inhalt(&pool, eigen, 5, 7, "begonnen").await;
        let mut conn = pool.acquire().await.unwrap();
        assert_eq!(load_bytes_belegt(&mut conn, 1).await.unwrap(), 15);
        assert_eq!(load_bytes_belegt(&mut conn, 2).await.unwrap(), 1000);
    }

    #[test]
    fn hinweis_nur_bei_erschoepftem_kontingent() {
        let k = Kontingent {
            einsaetze: 2,
            bytes: 2 * GIB,
        };
        assert_eq!(build_hinweis(1, GIB, k, "ELW 1"), None);
        assert_eq!(
            build_hinweis(2, 0, k, "ELW 1").as_deref(),
            Some(
                "Kontingent erreicht: 2 gespiegelte Einsätze von ELW 1 (Grenze 2); \
                 weitere werden nicht übernommen."
            )
        );
        assert_eq!(
            build_hinweis(0, 2 * GIB + GIB / 2, k, "ELW 1").as_deref(),
            Some(
                "Kontingent für Anhänge erreicht: 2,5 GiB von ELW 1 (Grenze 2 GiB); \
                 weitere Inhalte werden nicht geholt."
            )
        );
        let beide = build_hinweis(3, 3 * GIB, k, "ELW 1").unwrap();
        assert!(beide.contains("Einsätze") && beide.contains("Anhänge"));
    }
}
