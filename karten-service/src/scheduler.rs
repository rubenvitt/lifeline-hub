use crate::{jobs::Registry, regions};
use chrono::{DateTime, Utc};
use std::sync::{Arc, Mutex};
use tokio_cron_scheduler::{Job, JobScheduler};

/// Platz in der Warteschlange über einen vollen Cron-Lauf hinaus, für Aufträge aus der
/// Admin-Ansicht und für planet (LFH-929).
pub const MANUELLE_RESERVE: usize = 5;

/// Grenze der offenen Aufträge: ein ganzer Cron-Lauf plus [`MANUELLE_RESERVE`].
pub fn offene_cap() -> usize {
    regions::fuer_cron().count() + MANUELLE_RESERVE
}

/// Ein Cron-Lauf: reiht alle Regionen außer der Welt ein (LFH-929). Ein volles Enqueue geht nicht
/// still verloren, sondern landet als `warn` im Log (LFH-927). Gibt die Zahl der verworfenen
/// Regionen zurück.
pub fn cron_lauf(registry: &Registry) -> usize {
    let mut verworfen = 0;
    for r in regions::fuer_cron() {
        if let Err(e) = registry.enqueue_scheduled(r.slug) {
            tracing::warn!(slug = r.slug, fehler = ?e, "Cron-Lauf: Region nicht eingereiht");
            verworfen += 1;
        }
    }
    // Der Termin ist abgearbeitet; den nächsten trägt `track_next_run` ein.
    registry.set_next_run(None);
    verworfen
}

/// Holt einen Lauf nach, dessen Termin in die Ausfallzeit des Dienstes fiel (LLH-2769). `true`,
/// wenn es einen gab.
fn catch_up(registry: &Registry, now: DateTime<Utc>) -> bool {
    let Some(termin) = registry.next_run().filter(|t| *t <= now) else {
        return false;
    };
    tracing::info!(%termin, "Cron-Lauf fiel in die Ausfallzeit, wird nachgeholt");
    cron_lauf(registry);
    true
}

/// Startet den Quartalslauf für `serve`: Cron, verpasster Termin, Vormerken des nächsten. Erst der
/// Cron, dann das Nachholen, damit kein Termin in die Lücke dazwischen fällt.
pub async fn start_cron_lauf(
    cron: &str,
    registry: &Registry,
) -> anyhow::Result<(JobScheduler, uuid::Uuid)> {
    let r = registry.clone();
    let (sched, id) = starte(cron, move || {
        // Je Cron-Lauf ein eigener Trace (LLH-2522).
        tracing::info_span!(parent: None, "lauf", otel.name = "Cron-Lauf")
            .in_scope(|| cron_lauf(&r));
    })
    .await?;
    catch_up(registry, Utc::now());
    tokio::spawn(track_next_run(sched.clone(), id, registry.clone()));
    Ok((sched, id))
}

/// Hält den nächsten Termin in der Warteschlange fest, damit [`catch_up`] ihn nach einem Neustart
/// vermissen kann. Ein Termin, der gerade auslöst, steht noch kurz als nächster da und zählt nicht.
async fn track_next_run(mut sched: JobScheduler, id: uuid::Uuid, registry: Registry) {
    loop {
        match sched.next_tick_for_job(id).await {
            Ok(Some(t)) if t > Utc::now() => registry.set_next_run(Some(t)),
            Ok(_) => {}
            Err(e) => tracing::warn!("Nächster Cron-Lauf nicht ermittelt: {e}"),
        }
        tokio::time::sleep(std::time::Duration::from_secs(60)).await;
    }
}

/// Startet einen Cron-Scheduler, der `enqueue_all` nach dem `cron`-Ausdruck (6 Felder inkl.
/// Sekunden) auslöst. Abweichung von der Skizze im Brief: die reale 0.15-API verlangt für
/// `Job::new_async` einen `FnMut(Uuid, JobsSchedulerLocked) -> Pin<Box<dyn Future<...> + Send>>
/// + Send + Sync + 'static` — `Sync` ist mit einem bloß `Send`-`FnMut` (wie hier via `impl FnMut()
/// + Send + 'static` gefordert) nicht automatisch erfüllt, weil eine Closure nur dann `Sync` ist,
/// wenn ihr gesamtes gefangenes Environment `Sync` ist. Deshalb `enqueue_all` in `Arc<Mutex<_>>`
/// kapseln (macht es unabhängig von `F: Sync` zu `Sync`, solange `F: Send`) und pro Tick sperren.
///
/// Gibt neben dem Scheduler die Job-ID zurück: `JobScheduler::next_tick_for_job` braucht sie für
/// `GET /zeitplan` (LFH-993). Der Cron läuft in UTC (`Job::new_async` = `new_async_tz(…, Utc, …)`).
pub async fn starte<F>(cron: &str, enqueue_all: F) -> anyhow::Result<(JobScheduler, uuid::Uuid)>
where
    F: FnMut() + Send + 'static,
{
    let enqueue_all = Arc::new(Mutex::new(enqueue_all));
    let sched = JobScheduler::new().await?;
    let job = Job::new_async(cron, move |_id, _lock| {
        let enqueue_all = enqueue_all.clone();
        Box::pin(async move {
            // Poisoning-Fix (Task-11-Finding): ein einmaliger Panic in `enqueue_all` soll den
            // Scheduler nicht dauerhaft lahmlegen — `.unwrap()` würde bei vergiftetem Mutex
            // selbst erneut panicken. `unwrap_or_else(|e| e.into_inner())` holt den Guard auch
            // nach einem Panic im Tick heraus; künftige Ticks bleiben funktionsfähig.
            (enqueue_all.lock().unwrap_or_else(|e| e.into_inner()))();
        })
    })?;
    let id = sched.add(job).await?;
    sched.start().await?;
    Ok((sched, id))
}

#[cfg(test)]
mod tests {
    use crate::jobs::Registry;

    #[test]
    fn cron_lauf_reiht_alles_ausser_der_welt_ein() {
        let r = Registry::neu(super::offene_cap());
        assert_eq!(super::cron_lauf(&r), 0);
        let jobs = r.alle();
        assert!(jobs.iter().all(|j| j.slug != "planet"));
        assert_eq!(jobs.len(), crate::regions::fuer_cron().count());
        // Nach einem vollen Cron-Lauf passt noch ein Auftrag von Hand hinein.
        assert!(r.enqueue("planet").is_ok());
    }

    /// LLH-2769: Fiel der Termin in die Ausfallzeit, startet der Lauf beim Hochfahren, einmal.
    #[test]
    fn verpasster_termin_wird_genau_einmal_nachgeholt() {
        let dir = tempfile::tempdir().unwrap();
        let datei = dir.path().join("auftraege.json");
        let termin = chrono::Utc::now();
        let vorher = termin - chrono::TimeDelta::minutes(1);
        let nachher = termin + chrono::TimeDelta::minutes(1);
        let oeffne = || Registry::open(super::offene_cap(), &datei);
        assert!(!super::catch_up(&oeffne(), nachher), "erster Start");
        oeffne().set_next_run(Some(termin));
        assert!(!super::catch_up(&oeffne(), vorher), "liegt noch vor uns");
        assert!(super::catch_up(&oeffne(), nachher));
        let r = oeffne();
        assert_eq!(r.alle().len(), crate::regions::fuer_cron().count());
        assert!(!super::catch_up(&r, nachher), "schon nachgeholt");
    }

    /// Ein nachgeholter Lauf trifft auf einen halb abgearbeiteten: nichts doppelt, nichts verworfen.
    #[test]
    fn neuer_lauf_auf_voller_warteschlange_verwirft_nichts() {
        let r = Registry::neu(super::offene_cap());
        super::cron_lauf(&r);
        assert_eq!(super::cron_lauf(&r), 0);
        assert_eq!(r.alle().len(), crate::regions::fuer_cron().count());
    }

    #[tokio::test]
    async fn start_holt_verpassten_lauf_nach_und_merkt_den_naechsten_vor() {
        let r = Registry::neu(super::offene_cap());
        r.set_next_run(Some(chrono::Utc::now() - chrono::TimeDelta::hours(1)));
        let (mut sched, _) = super::start_cron_lauf("0 0 3 1 1,4,7,10 *", &r)
            .await
            .unwrap();
        assert_eq!(r.alle().len(), crate::regions::fuer_cron().count());
        tokio::time::timeout(std::time::Duration::from_secs(10), async {
            while r.next_run().is_none() {
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("Termin eingetragen");
        assert!(r.next_run().unwrap() > chrono::Utc::now());
        sched.shutdown().await.unwrap();
    }

    #[test]
    fn cron_lauf_zaehlt_verworfene_regionen() {
        let r = Registry::neu(2);
        assert_eq!(
            super::cron_lauf(&r),
            crate::regions::fuer_cron().count() - 2
        );
    }

    /// LFH-993: Die Job-ID bleibt erhalten, damit `GET /zeitplan` den nächsten Lauf nennen kann.
    #[tokio::test]
    async fn naechster_tick_liegt_in_der_zukunft() {
        let (mut sched, id) = super::starte("0 0 3 1 1,4,7,10 *", || {}).await.unwrap();
        let naechster = sched.next_tick_for_job(id).await.unwrap();
        let naechster = naechster.expect("ein quartalsweiser Ausdruck hat einen nächsten Lauf");
        assert!(naechster > chrono::Utc::now());
        sched.shutdown().await.unwrap();
    }
}
