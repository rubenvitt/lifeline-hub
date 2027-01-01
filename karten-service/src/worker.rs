use crate::build::{fahre_build, BuildRunner};
use crate::jobs::{JobStatus, Registry};
use crate::manifest::PublishedVersion;
use crate::{regions, storage::Storage};
use chrono::{DateTime, Utc};
use karten_katalog::signatur::Signierer;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tracing::Instrument as _;

#[derive(Clone)]
pub struct WorkerState {
    pub registry: Registry,
    pub runner: Arc<dyn BuildRunner>,
    pub storage: Arc<dyn Storage>,
    pub bestand: Arc<Mutex<Vec<PublishedVersion>>>,
    /// Signiert das Manifest (LLH-2203); `None` ohne `KS_MANIFEST_SCHLUESSEL`.
    pub signierer: Option<Arc<Signierer>>,
}

/// Nimmt — wenn der Build-Slot frei ist — genau den ältesten queued Job und fährt ihn zu Ende.
/// `true`, wenn gearbeitet wurde.
pub async fn tick(st: &WorkerState) -> bool {
    tick_at(st, Utc::now()).await
}

/// [`tick`] zu einer gegebenen Uhrzeit; nach ihr richtet sich, was nachgeholt wird.
pub async fn tick_at(st: &WorkerState, now: DateTime<Utc>) -> bool {
    let Some(_guard) = st.registry.try_lock_build() else {
        return false;
    };
    st.registry.enqueue_due_retries(now);
    let Some((id, slug)) = st.registry.naechster_queued() else {
        return false;
    };
    // Je Bau ein eigener Trace (LLH-2522); der Auftrag kam über `POST /builds`, dessen Trace
    // nur das Einreihen umfasst.
    let span = tracing::info_span!(parent: None, "lauf", otel.name = "Bau", slug = %slug);
    match regions::finde(&slug) {
        Some(reg) => {
            fahre_build(
                reg,
                id,
                &st.registry,
                st.runner.clone(),
                st.storage.clone(),
                st.bestand.clone(),
                st.signierer.clone(),
            )
            .instrument(span)
            .await
        }
        None => st
            .registry
            .set_status(id, JobStatus::Failed(format!("unbekannter slug {slug}"))),
    }
    true
}

/// Räumt vor dem ersten Bau Container weg, deren Auftrag es nicht mehr gibt; der des
/// unterbrochenen Auftrags bleibt, ihn übernimmt der erste [`tick`] (LLH-2769).
async fn cleanup(st: &WorkerState) {
    let keep = st
        .registry
        .interrupted()
        .and_then(|(_, slug)| regions::finde(&slug))
        .map(|r| r.geofabrik_area);
    st.runner.cleanup_orphans(keep).await;
}

/// Endlos-Loop: solange Jobs queued sind, sofort weiterarbeiten; sonst kurz pollen.
pub async fn run(st: WorkerState) {
    cleanup(&st).await;
    loop {
        if !tick(&st).await {
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        build::{BuildArtefakt, BuildRunner},
        jobs::Registry,
        manifest::PublishedVersion,
        regions,
        storage::FakeStorage,
    };
    use std::io::Write;
    use std::sync::{Arc, Mutex};
    struct OkRunner(std::path::PathBuf);
    #[async_trait::async_trait]
    impl BuildRunner for OkRunner {
        async fn baue(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
            Ok(BuildArtefakt {
                datei: self.0.clone(),
                sha256: "c".repeat(64),
                bounds: Some((8.9, 47.2, 13.9, 50.6)),
                adressindex: None,
            })
        }
    }
    struct HaengtRunner;
    #[async_trait::async_trait]
    impl BuildRunner for HaengtRunner {
        async fn baue(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
            std::future::pending().await
        }
    }
    /// LFH-927: Ein hängender Bau gibt nach seiner Frist den Bauplatz frei, der nächste Auftrag
    /// läuft ohne Neustart an.
    #[tokio::test(start_paused = true)]
    async fn haengender_bau_gibt_den_bauplatz_frei() {
        let reg = Registry::neu(4);
        let st = WorkerState {
            registry: reg.clone(),
            runner: Arc::new(HaengtRunner),
            storage: Arc::new(FakeStorage::neu("https://cdn.example/maps")),
            bestand: Arc::new(Mutex::new(Vec::<PublishedVersion>::new())),
            signierer: None,
        };
        let a = reg.enqueue("bayern").unwrap();
        let b = reg.enqueue("bremen").unwrap();
        assert!(tick(&st).await);
        assert!(matches!(
            reg.get(a).unwrap().status,
            crate::jobs::JobStatus::Failed(_)
        ));
        assert!(reg.try_lock_build().is_some(), "Guard freigegeben");
        assert_eq!(reg.naechster_queued().unwrap().0, b);
        assert!(tick(&st).await, "nächster Auftrag läuft an");
    }
    #[tokio::test]
    async fn tick_faehrt_queued_job() {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        f.write_all(&[7; 5]).unwrap();
        let reg = Registry::neu(4);
        let st = WorkerState {
            registry: reg.clone(),
            runner: Arc::new(OkRunner(f.path().into())),
            storage: Arc::new(FakeStorage::neu("https://cdn.example/maps")),
            bestand: Arc::new(Mutex::new(Vec::<PublishedVersion>::new())),
            signierer: None,
        };
        let id = reg.enqueue("bayern").unwrap();
        assert!(tick(&st).await, "hat gearbeitet");
        assert!(matches!(
            reg.get(id).unwrap().status,
            crate::jobs::JobStatus::Done
        ));
        assert!(!tick(&st).await, "nichts mehr queued");
        let _ = regions::finde("bayern");
    }
}
