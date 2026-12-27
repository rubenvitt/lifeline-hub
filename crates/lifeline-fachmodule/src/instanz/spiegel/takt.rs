//! Takt des Abgleichs an der meldenden Seite (design.md D12): je Kopplung ein eigener Zeitpunkt.
//! Kurz, solange ein Einsatz der Kopplung aktiv ist oder etwas aussteht, sonst im Takt der
//! Meldung; Fehler verdoppeln den Abstand bis zehn Minuten. Ein neuer Antrag oder eine
//! Anforderung weckt den Lauf sofort ([`wecken`]).

use super::abgleich;
use crate::error::AppError;
use crate::instanz::melden::{self, SendError};
use crate::instanz::repo::{self, KopplungZeile};
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

static ABSTAND_S: OnceLock<u64> = OnceLock::new();
static WECKER: tokio::sync::Notify = tokio::sync::Notify::const_new();
static PLAN: Mutex<Option<HashMap<i64, Plan>>> = Mutex::new(None);

#[derive(Debug, Clone, Copy)]
struct Plan {
    naechster: Instant,
    fehlversuche: u32,
}

/// Setzt den kurzen Abstand einmal beim Start (`--instanz-spiegel-sekunden`).
pub fn set_abstand(sekunden: u64) {
    let _ = ABSTAND_S.set(sekunden);
}

fn abstand_s() -> u64 {
    ABSTAND_S.get().copied().unwrap_or(5)
}

/// Der Plan; nach einer Panik unter der Sperre gilt er weiter, statt verloren zu gehen
/// (LLH-2184).
fn plan_lock() -> MutexGuard<'static, Option<HashMap<i64, Plan>>> {
    PLAN.lock().unwrap_or_else(|e| e.into_inner())
}

/// Weckt den Lauf: alle Kopplungen gleichen beim nächsten Durchlauf ab.
pub fn wecken() {
    if let Some(p) = plan_lock().as_mut() {
        for plan in p.values_mut() {
            plan.naechster = Instant::now();
        }
    }
    WECKER.notify_one();
}

/// Ob an einer Kopplung etwas läuft: ein aktiver geführter oder gespiegelter Einsatz einer
/// zugeordneten Org (D12). Der Review-Einsatz zählt nicht: er ist dauerhaft aktiv und verlässt
/// die Instanz nie (ADR-0158).
pub async fn ist_aktiv(pool: &SqlitePool, kopplung_id: i64) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(concat!(
        "SELECT EXISTS (SELECT 1 FROM einsatz e JOIN instanz_kopplung_org o ON o.org_id = e.org_id \
            WHERE o.kopplung_id = ?1 AND o.widerrufen_at IS NULL AND e.status = 'aktiv' \
            AND e.spiegel = 0 AND NOT ",
        crate::helfer::review_zugang::review_einsatz_sql!(),
        ") \
         OR EXISTS (SELECT 1 FROM einsatz_spiegel s JOIN einsatz e ON e.id = s.einsatz_id \
            JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
            WHERE o.kopplung_id = ?1 AND s.beendet_at IS NULL AND e.status = 'aktiv') \
         OR EXISTS (SELECT 1 FROM spiegel_anhang a JOIN einsatz_spiegel s ON s.einsatz_id = a.einsatz_id \
            JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
            WHERE o.kopplung_id = ?1 AND o.widerrufen_at IS NULL AND s.beendet_at IS NULL \
            AND a.fertig_at IS NULL AND a.angefordert_at IS NOT NULL) \
         OR EXISTS (SELECT 1 FROM spiegel_antrag a JOIN einsatz_spiegel s ON s.einsatz_id = a.einsatz_id \
            JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
            WHERE o.kopplung_id = ?1 AND a.zustand IN ('ausstehend', 'zugestellt')) \
         OR EXISTS (SELECT 1 FROM spiegel_antrag_eingang WHERE kopplung_id = ?1 AND gemeldet_at IS NULL) \
         OR EXISTS (SELECT 1 FROM spiegel_anhang a JOIN einsatz_fuehrung f ON f.einsatz_id = a.einsatz_id \
            WHERE f.herkunft_kopplung_id = ?1 AND a.fertig_at IS NULL AND a.angefordert_at IS NOT NULL) \
         OR EXISTS (SELECT 1 FROM einsatz_spiegel s JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
            WHERE o.kopplung_id = ?1 AND s.bruch_offen = 1) \
         OR EXISTS (SELECT 1 FROM hinweis_ausgang h JOIN instanz_kopplung_org o ON o.id = h.kopplung_org_id \
            WHERE o.kopplung_id = ?1 AND o.widerrufen_at IS NULL) \
         OR EXISTS (SELECT 1 FROM mitarbeit_nachtrag n JOIN einsatz_spiegel s ON s.einsatz_id = n.einsatz_id \
            WHERE n.kopplung_id = ?1 AND s.beendet_at IS NULL)"
    ))
    .bind(kopplung_id)
    .fetch_one(pool)
    .await?)
}

/// Abstand bis zum nächsten Abgleich (D12): kurz bei Aktivität, sonst der Takt der Meldung;
/// Fehler verdoppeln ihn bis zehn Minuten.
pub fn plan_abstand(aktiv: bool, fehlversuche: u32, kurz: u64, melden: u64) -> u64 {
    melden::next_abstand(if aktiv { kurz } else { melden }, fehlversuche)
}

/// Ein Durchlauf: gleicht mit jeder fälligen Kopplung ab, deren Gegenüber den Abgleich kennt.
/// `immer` übergeht den Plan (Tests).
pub async fn durchlauf(
    pool: &SqlitePool,
    router: Option<&axum::Router>,
    immer: bool,
) -> Result<(), AppError> {
    durchlauf_mit(pool, router, immer, |pool, router, k| async move {
        abgleich::abgleich_einmal(&pool, router.as_ref(), &k).await
    })
    .await
}

/// Wie [`durchlauf`] mit dem Abgleich je Kopplung als Parameter (Tests). Jede Kopplung gleicht in
/// einem eigenen Task ab (LLH-2184): Eine Panik zählt wie ein Fehler als Fehlversuch dieser
/// Kopplung, die übrigen gleichen weiter ab.
async fn durchlauf_mit<F, Fut>(
    pool: &SqlitePool,
    router: Option<&axum::Router>,
    immer: bool,
    gleiche_ab: F,
) -> Result<(), AppError>
where
    F: Fn(SqlitePool, Option<axum::Router>, KopplungZeile) -> Fut,
    Fut: std::future::Future<Output = Result<(), SendError>> + Send + 'static,
{
    let jetzt = Instant::now();
    if let Err(e) = super::antrag::aufraeumen(pool).await {
        tracing::warn!(error = %e, "Spiegel: Anträge nicht aufgeräumt");
    }
    // Anträge eines früheren Spiegels, der jetzt führt (LLH-1641, E5).
    if let Some(router) = router {
        match super::antrag::fuehre_eigene_aus(pool, router).await {
            Ok(einsaetze) if !einsaetze.is_empty() => {
                abgleich::melde_live(
                    pool,
                    &abgleich::Uebernommen {
                        einsaetze,
                        ..Default::default()
                    },
                )
                .await;
            }
            Ok(_) => {}
            Err(e) => tracing::warn!(error = %e, "Spiegel: eigene Anträge nicht ausgeführt"),
        }
    }
    for k in repo::list_meldend_aktiv(pool).await? {
        if !abgleich::kann_spiegeln(&k) {
            continue;
        }
        let plan = plan_lock().as_ref().and_then(|p| p.get(&k.id).copied());
        if !immer && plan.is_some_and(|p| p.naechster > jetzt) {
            continue;
        }
        let ergebnis =
            match tokio::spawn(gleiche_ab(pool.clone(), router.cloned(), k.clone())).await {
                Ok(e) => e,
                Err(j) => {
                    tracing::error!(kopplung = k.id, error = %j, "Spiegel: Abgleich in Panik");
                    Err(SendError::Netz(melden::MELDUNG_ABGEBROCHEN.into()))
                }
            };
        // Ein Lesefehler hier lässt die übrigen Kopplungen nicht aus: dann gilt der kurze Takt.
        let aktiv = ist_aktiv(pool, k.id).await.unwrap_or_else(|e| {
            tracing::warn!(kopplung = k.id, error = %e, "Spiegel: Takt nicht bestimmbar");
            true
        });
        let fehlversuche = match &ergebnis {
            Ok(()) => 0,
            Err(f) => {
                tracing::warn!(kopplung = k.id, fehler = %f, "Abgleich der Einsätze gescheitert");
                plan.map_or(1, |p| p.fehlversuche + 1)
            }
        };
        let abstand = plan_abstand(aktiv, fehlversuche, abstand_s(), melden::abstand_s());
        plan_lock().get_or_insert_with(HashMap::new).insert(
            k.id,
            Plan {
                naechster: Instant::now() + Duration::from_secs(abstand),
                fehlversuche,
            },
        );
    }
    // Ketten der Bruchstelle (LLH-1657, K1): Einträge einer nachgereichten Person, die jetzt
    // zurück ist, gehen als Antrag; nach dem Abgleich, damit eine eben angekommene Person zählt.
    match super::bruchstelle::ketten_fortsetzen(pool).await {
        Ok(einsaetze) if !einsaetze.is_empty() => {
            abgleich::melde_live(
                pool,
                &abgleich::Uebernommen {
                    einsaetze,
                    ..Default::default()
                },
            )
            .await;
        }
        Ok(_) => {}
        Err(e) => tracing::warn!(error = %e, "Spiegel: Ketten der Bruchstelle nicht fortgesetzt"),
    }
    Ok(())
}

/// Startet den Hintergrund-Task: jede Sekunde ein Durchlauf, sofort nach [`wecken`], jeder in
/// einem eigenen Task, damit eine Panik den Takt nicht beendet (LLH-2184). Ohne Kopplung baut er
/// nie eine Verbindung auf.
pub fn start(pool: SqlitePool, router: axum::Router) {
    tokio::spawn(async move {
        let mut takt = tokio::time::interval(Duration::from_secs(1));
        takt.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                _ = takt.tick() => {}
                _ = WECKER.notified() => {}
            }
            let (p, r) = (pool.clone(), router.clone());
            match tokio::spawn(async move { durchlauf(&p, Some(&r), false).await }).await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => tracing::warn!(error = %e, "Spiegel: Durchlauf gescheitert"),
                Err(j) => tracing::error!(error = %j, "Spiegel: Durchlauf in Panik"),
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kurzer_takt_nur_bei_aktivitaet_und_fehler_verdoppeln() {
        assert_eq!(plan_abstand(true, 0, 5, 60), 5);
        assert_eq!(
            plan_abstand(false, 0, 5, 60),
            60,
            "ruhige Kopplung im Takt der Meldung"
        );
        assert_eq!(plan_abstand(true, 2, 5, 60), 20);
        assert_eq!(plan_abstand(false, 9, 5, 60), 600, "höchstens zehn Minuten");
    }

    #[tokio::test]
    async fn aktiv_ist_eine_kopplung_mit_aktivem_einsatz_einer_zugeordneten_org() {
        let pool = crate::db::test_pool().await;
        for sql in [
            "INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Org')",
            "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, zustand, gegenueber_adresse) \
             VALUES (1, 'g', 'x', 'G', 'meldet_sich', 'aktiv', 'https://h')",
            "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name) VALUES (1, 1, 1, 'h/1', 'Org')",
        ] {
            sqlx::query(sql).execute(&pool).await.unwrap();
        }
        assert!(!ist_aktiv(&pool, 1).await.unwrap());
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert!(ist_aktiv(&pool, 1).await.unwrap());
        sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
        assert!(!ist_aktiv(&pool, 1).await.unwrap());
    }

    #[tokio::test]
    async fn wecken_macht_jede_kopplung_faellig() {
        plan_lock().get_or_insert_with(HashMap::new).insert(
            4242,
            Plan {
                naechster: Instant::now() + Duration::from_secs(600),
                fehlversuche: 0,
            },
        );
        wecken();
        let plan = plan_lock().as_ref().unwrap()[&4242];
        assert!(plan.naechster <= Instant::now());
    }

    /// LLH-2184 (INST-06): Gerät der Abgleich einer Kopplung in Panik, zählt das als Fehlversuch
    /// dieser Kopplung, und die nächste gleicht trotzdem ab.
    #[tokio::test]
    async fn eine_panik_im_abgleich_zaehlt_als_fehlversuch_und_die_naechste_kopplung_laeuft() {
        let pool = crate::db::test_pool().await;
        for id in [7101, 7102] {
            sqlx::query(
                "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
                 gegenueber_name, richtung, zustand, gegenueber_adresse, gegenueber_protokoll) \
                 VALUES (?, ?, 'x', 'G', 'meldet_sich', 'aktiv', 'https://h', ?)",
            )
            .bind(id)
            .bind(format!("g{id}"))
            .bind(i64::from(crate::instanz::PROTOKOLL_SPIEGEL))
            .execute(&pool)
            .await
            .unwrap();
        }
        let gerufen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let g = gerufen.clone();
        durchlauf_mit(&pool, None, true, move |_pool, _router, k| {
            let g = g.clone();
            async move {
                assert_ne!(k.id, 7101, "Attrappe: Panik in Kopplung 7101");
                g.lock().unwrap().push(k.id);
                Ok(())
            }
        })
        .await
        .unwrap();
        assert_eq!(*gerufen.lock().unwrap(), vec![7102]);
        let plan = plan_lock().as_ref().unwrap()[&7101];
        assert_eq!(plan.fehlversuche, 1);
    }
}
