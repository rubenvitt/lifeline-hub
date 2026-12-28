//! Positionspuffer des Hubs (LLH-2392, ADR-0153, Spec „Vermittlung Hub → führendes ELW“,
//! „Positionen“): Für eine vermittelte Helfer-Kopplung hält der Hub nur die letzte Position im
//! Speicher, nie in der Datenbank und nie im Spiegel. Das ELW fragt sie im Abgleich an
//! (`helfer_positionen_gewuenscht`), der Hub liefert sie einmal (`helfer_positionen`) und nimmt
//! sie dabei aus dem Puffer.
//!
//! - Schlüssel ist die Datenbank (Adresse des Pools, wie in `ortung::fern`) und die
//!   Helfer-Kopplung am Hub.
//! - Geliefert wird nur über die Instanzkopplung, an die die Kopplung vermittelt ist
//!   (`vermittelt_an`), solange sie den Spiegel trägt (`hub::spiegel_traegt_sql`), nur für eine
//!   `aktive`, offene, nicht pausierte Kopplung mit „Mich orten lassen“, deren Organisation
//!   „Ortung im Einsatz“ an hat, und nur, was jünger ist als [`POSITION_ALTER_MAX`].
//! - Verfallenes räumen [`merke`] und [`beantworte`] ab; Pause, Fortsetzen und Abmelden
//!   vergessen die Position der Kopplung ([`vergiss`]).
//! - Dieses Modul schreibt nichts in die Datenbank, und kein Log trägt Koordinaten.

use super::{HelferPosition, HELFER_POSITIONEN_MAX, POSITION_ALTER_MAX};
use crate::error::AppError;
use crate::instanz::repo::KopplungZeile;
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Obergrenze der Bytes einer [`HelferPosition`] im Paket samt Komma: Feldnamen und Klammern
/// (58), Kennung (36), drei Zahlen zu höchstens 24 Zeichen, Zeitpunkt (40) sind 206. Der Abgleich
/// fragt nur so viele Positionen ab, wie in den Platz passen, damit keine herausgenommene fällt.
pub const POSITION_BYTES_MAX: usize = 256;

/// Datenbank (Adresse des Pools) und Helfer-Kopplung am Hub.
type Schluessel = (usize, i64);

fn schluessel(pool: &SqlitePool, kopplung_id: i64) -> Schluessel {
    (std::ptr::from_ref(pool.options()) as usize, kopplung_id)
}

struct Eintrag {
    position: HelferPosition,
    seit: Instant,
    /// Nur Tests ([`altere_fuer_tests`]): so viel älter, als die Uhr sagt.
    vorgealtert: Duration,
}

impl Eintrag {
    fn is_frisch(&self, jetzt: Instant) -> bool {
        jetzt.saturating_duration_since(self.seit) + self.vorgealtert < POSITION_ALTER_MAX
    }
}

static PUFFER: Mutex<Option<HashMap<Schluessel, Eintrag>>> = Mutex::new(None);

fn puffer<T>(f: impl FnOnce(&mut HashMap<Schluessel, Eintrag>) -> T) -> T {
    let mut g = PUFFER.lock().unwrap_or_else(|e| e.into_inner());
    f(g.get_or_insert_with(HashMap::new))
}

/// Merkt die Position der Helfer-Kopplung `kopplung_id` und ersetzt dabei den älteren Eintrag;
/// eine Position mit älterem `zeitpunkt` als der gemerkten (verspätete Wiederholung) fällt.
/// Verfallene Einträge räumt jeder Aufruf ab.
pub fn merke(pool: &SqlitePool, kopplung_id: i64, p: HelferPosition) {
    let jetzt = Instant::now();
    puffer(|b| {
        b.retain(|_, e| e.is_frisch(jetzt));
        let k = schluessel(pool, kopplung_id);
        if b.get(&k)
            .is_some_and(|alt| alt.position.zeitpunkt > p.zeitpunkt)
        {
            return;
        }
        b.insert(
            k,
            Eintrag {
                position: p,
                seit: jetzt,
                vorgealtert: Duration::ZERO,
            },
        );
    });
}

/// Vergisst die gemerkte Position der Helfer-Kopplung `kopplung_id` (Pause, Fortsetzen, Abmelden).
pub fn vergiss(pool: &SqlitePool, kopplung_id: i64) {
    puffer(|b| {
        b.remove(&schluessel(pool, kopplung_id));
    });
}

/// Die Positionen auf `helfer_positionen_gewuenscht` des ELW der Instanzkopplung `kopplung`:
/// höchstens [`HELFER_POSITIONEN_MAX`], je Kennung die gemerkte, wenn die Kopplung an `kopplung`
/// vermittelt, `aktiv`, offen und nicht pausiert ist, Ortung wünscht, ihre Organisation die
/// Ortung im Einsatz an hat, ihr Einsatz noch ein laufender Spiegel von `kopplung` ist und der
/// Eintrag jünger als [`POSITION_ALTER_MAX`] ist. Jeder gelieferte Eintrag verlässt den Puffer
/// (einmal liefern); verfallene aller Kopplungen auch, damit der Puffer ohne neue Positionen
/// nicht stehen bleibt.
pub async fn beantworte(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
    gewuenscht: &[String],
) -> Result<Vec<HelferPosition>, AppError> {
    let jetzt = Instant::now();
    puffer(|b| b.retain(|_, e| e.is_frisch(jetzt)));
    let mut kennungen: Vec<&str> = Vec::new();
    for k in gewuenscht.iter().take(HELFER_POSITIONEN_MAX) {
        if super::is_kennung_gueltig(k) && !kennungen.contains(&k.as_str()) {
            kennungen.push(k);
        }
    }
    if kennungen.is_empty() {
        return Ok(Vec::new());
    }
    let liste = serde_json::to_string(&kennungen).map_err(|e| AppError::Internal(e.to_string()))?;
    let zeilen: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT gk.id, gk.ferne_kennung FROM geraet_kopplung gk \
         JOIN einsatz e ON e.id = gk.einsatz_id \
         JOIN org_einstellungen o ON o.org_id = e.org_id AND o.ortung_im_einsatz = 1 \
         WHERE gk.vermittelt_an = ? AND gk.ansicht = 'helfer' AND gk.helfer_zustand = 'aktiv' \
           AND gk.widerrufen_at IS NULL AND gk.laeuft_ab_at > datetime('now') \
           AND gk.pausiert_at IS NULL AND gk.ortung_gewuenscht <> 0 \
           AND gk.ferne_kennung IN (SELECT value FROM json_each(?)) AND {} \
         ORDER BY gk.id",
        super::hub::spiegel_traegt_sql("gk.einsatz_id", "gk.vermittelt_an")
    )))
    .bind(kopplung.id)
    .bind(&liste)
    .fetch_all(pool)
    .await?;
    Ok(puffer(|b| {
        zeilen
            .into_iter()
            .filter_map(|(id, kennung)| {
                let e = b.remove(&schluessel(pool, id))?;
                (e.is_frisch(jetzt) && e.position.kennung == kennung && e.position.is_gueltig())
                    .then_some(e.position)
            })
            .collect()
    }))
}

/// Test-Hook: lässt die gemerkte Position der Helfer-Kopplung `kopplung_id` um `sekunden` altern.
/// Nicht `cfg(test)`, weil die Integrationstests ihn brauchen; kein Aufrufer im Produktcode.
#[doc(hidden)]
pub fn altere_fuer_tests(pool: &SqlitePool, kopplung_id: i64, sekunden: i64) {
    let um = Duration::from_secs(u64::try_from(sekunden).unwrap_or(0));
    puffer(|b| {
        if let Some(e) = b.get_mut(&schluessel(pool, kopplung_id)) {
            e.vorgealtert += um;
        }
    });
}

/// Test-Hook: ob für die Helfer-Kopplung `kopplung_id` eine Position im Puffer liegt. Nicht
/// `cfg(test)`, weil die Integrationstests ihn brauchen; kein Aufrufer im Produktcode.
#[doc(hidden)]
pub fn is_gemerkt_fuer_tests(pool: &SqlitePool, kopplung_id: i64) -> bool {
    puffer(|b| b.contains_key(&schluessel(pool, kopplung_id)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const KENNUNG: &str = "00000000-0000-4000-8000-0000000000c1";

    /// Org, Einsatz, zwei Instanzkopplungen (1 und 2) und eine aktive Helfer-Kopplung, die an
    /// Instanzkopplung 1 vermittelt ist. Liefert Pool und Helfer-Kopplung.
    async fn grundlage() -> (SqlitePool, i64) {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO org_einstellungen (org_id, ortung_im_einsatz) VALUES (1, 1) \
             ON CONFLICT (org_id) DO UPDATE SET ortung_im_einsatz = 1",
        )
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
        sqlx::query(
            "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (903, 1, 'Gerät', 'geraet', 'x')",
        )
        .execute(&pool)
        .await
        .unwrap();
        let gk: i64 = sqlx::query_scalar(
            "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
             erstellt_von, laeuft_ab_at, helfer_zustand, vermittelt_an, ferne_kennung, \
             ortung_gewuenscht) \
             VALUES (?, 903, 'helfer', 'Helfer', 903, '2099-01-01 00:00:00', 'aktiv', 1, ?, 1) \
             RETURNING id",
        )
        .bind(einsatz)
        .bind(KENNUNG)
        .fetch_one(&pool)
        .await
        .unwrap();
        crate::instanz::spiegel::kontingent::testhilfe::als_spiegel(&pool, einsatz, 1).await;
        (pool, gk)
    }

    fn position() -> HelferPosition {
        HelferPosition {
            kennung: KENNUNG.into(),
            lat: 50.1,
            lon: 8.6,
            genauigkeit: Some(5.0),
            zeitpunkt: crate::zeit::jetzt(),
        }
    }

    #[tokio::test]
    async fn fremde_kopplung_bekommt_nichts() {
        let (pool, gk) = grundlage().await;
        let eigene = crate::instanz::repo::load_kopplung(&pool, 1).await.unwrap();
        let fremde = crate::instanz::repo::load_kopplung(&pool, 2).await.unwrap();
        let p = position();
        merke(&pool, gk, p.clone());
        let gewuenscht = [KENNUNG.to_owned()];
        assert!(
            beantworte(&pool, &fremde, &gewuenscht)
                .await
                .unwrap()
                .is_empty(),
            "dieselbe Kennung über eine andere Instanzkopplung"
        );
        assert_eq!(
            beantworte(&pool, &eigene, &gewuenscht).await.unwrap(),
            [p],
            "über die Instanzkopplung aus `vermittelt_an`"
        );
        assert!(
            beantworte(&pool, &eigene, &gewuenscht)
                .await
                .unwrap()
                .is_empty(),
            "einmal geliefert"
        );
    }

    /// Fixwelle M1: Eine verfallene Position verlässt den Puffer auch dann, wenn niemand sie
    /// anfragt und keine neue kommt.
    #[tokio::test]
    async fn verfallene_position_verlaesst_den_puffer() {
        let (pool, gk) = grundlage().await;
        let fremde = crate::instanz::repo::load_kopplung(&pool, 2).await.unwrap();
        merke(&pool, gk, position());
        altere_fuer_tests(&pool, gk, 121);
        beantworte(&pool, &fremde, &[]).await.unwrap();
        assert!(!is_gemerkt_fuer_tests(&pool, gk), "verfallen und abgeräumt");
    }
}
