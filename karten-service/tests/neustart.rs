//! LLH-2769: Ein Kartenlauf übersteht den Neustart des Dienstes und einen einmaligen Fehler.
use karten_service::build::{BuildArtefakt, BuildRunner, Resumable};
use karten_service::jobs::{JobStatus, Registry};
use karten_service::storage::FakeStorage;
use karten_service::worker::{run, tick, tick_at, WorkerState};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const LAUF: [&str; 3] = ["bremen", "saarland", "hamburg"];

/// Der Docker-Host: überlebt den Dienst. Ein Bau startet einen Container und wartet, bis der Test
/// ihn fertig meldet.
#[derive(Default)]
struct Host {
    container: Mutex<Option<String>>,
    fertig: tokio::sync::Notify,
    aufrufe: Mutex<Vec<String>>,
    scheitert_einmal: Mutex<Option<String>>,
}

struct HostRunner {
    host: Arc<Host>,
    dir: PathBuf,
    /// Dieser Bau wartet auf `fertig`, alle anderen enden sofort.
    haengt: Option<&'static str>,
}

impl HostRunner {
    fn ergebnis(&self, area: &str) -> anyhow::Result<BuildArtefakt> {
        let datei = self.dir.join(format!("osm.{area}.mbtiles"));
        std::fs::write(&datei, area)?;
        Ok(BuildArtefakt {
            datei,
            sha256: "a".repeat(64),
            // Mitte Deutschlands, passt für jede deutsche Region.
            bounds: Some((9.5, 50.0, 10.5, 51.0)),
            adressindex: None,
        })
    }
    fn notiere(&self, was: &str, area: &str) {
        self.host
            .aufrufe
            .lock()
            .unwrap()
            .push(format!("{was} {area}"));
    }
}

#[async_trait::async_trait]
impl BuildRunner for HostRunner {
    async fn baue(&self, area: &str) -> anyhow::Result<BuildArtefakt> {
        self.notiere("baue", area);
        if self
            .host
            .scheitert_einmal
            .lock()
            .unwrap()
            .take_if(|a| a == area)
            .is_some()
        {
            anyhow::bail!("Abruf gescheitert");
        }
        *self.host.container.lock().unwrap() = Some(area.into());
        if self.haengt == Some(area) {
            self.host.fertig.notified().await;
        }
        self.ergebnis(area)
    }
    async fn raeume_ab(&self, _area: &str) {
        *self.host.container.lock().unwrap() = None;
    }
    async fn resumable(&self, area: &str) -> anyhow::Result<Option<Resumable>> {
        let laeuft = self.host.container.lock().unwrap().as_deref() == Some(area);
        Ok(laeuft.then_some(Resumable::Running(Duration::ZERO)))
    }
    async fn resume(&self, area: &str) -> anyhow::Result<BuildArtefakt> {
        self.notiere("übernimm", area);
        self.host.fertig.notified().await;
        self.ergebnis(area)
    }
    async fn cleanup_orphans(&self, keep: Option<&str>) {
        self.host
            .container
            .lock()
            .unwrap()
            .take_if(|a| Some(a.as_str()) != keep);
    }
}

/// Ein Dienst, wie ihn `serve` aufbaut: Warteschlange aus der Datei, sonst nichts Gemerktes.
fn dienst(dir: &Path, host: &Arc<Host>, haengt: Option<&'static str>) -> WorkerState {
    WorkerState {
        registry: Registry::open(10, &dir.join("out/auftraege.json")),
        runner: Arc::new(HostRunner {
            host: host.clone(),
            dir: dir.to_path_buf(),
            haengt,
        }),
        storage: Arc::new(FakeStorage::neu("https://cdn.example/maps")),
        bestand: Arc::default(),
        signierer: None,
    }
}

/// Der Worker wie in `serve`, bis nichts mehr wartet.
async fn arbeite_ab(st: &WorkerState) {
    let worker = tokio::spawn(run(st.clone()));
    tokio::time::timeout(Duration::from_secs(10), async {
        // Einmal Luft holen, damit der Worker auch ohne Aufträge angelaufen ist.
        tokio::time::sleep(Duration::from_millis(50)).await;
        let offen = |s: &JobStatus| !matches!(s, JobStatus::Done | JobStatus::Failed(_));
        while st.registry.alle().iter().any(|j| offen(&j.status)) {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("Warteschlange abgearbeitet");
    worker.abort();
}

fn status(st: &WorkerState) -> Vec<(String, bool)> {
    st.registry
        .alle()
        .into_iter()
        .map(|j| (j.slug, matches!(j.status, JobStatus::Done)))
        .collect()
}

#[tokio::test]
async fn neustart_mitten_im_lauf_veroeffentlicht_trotzdem_alle_regionen() {
    let dir = tempfile::tempdir().unwrap();
    let host = Arc::new(Host::default());
    let alt = dienst(dir.path(), &host, Some("saarland"));
    for slug in LAUF {
        alt.registry.enqueue_scheduled(slug).unwrap();
    }
    assert!(tick(&alt).await, "bremen");
    // Der zweite Bau läuft, da endet der Dienst.
    tokio::time::timeout(Duration::from_millis(200), tick(&alt))
        .await
        .expect_err("saarland ist noch im Bau");
    assert_eq!(host.container.lock().unwrap().as_deref(), Some("saarland"));
    drop(alt);

    let neu = dienst(dir.path(), &host, None);
    host.fertig.notify_one();
    arbeite_ab(&neu).await;
    assert_eq!(
        *host.aufrufe.lock().unwrap(),
        [
            "baue bremen",
            "baue saarland",
            "übernimm saarland",
            "baue hamburg"
        ]
    );
    assert_eq!(
        status(&neu),
        LAUF.map(|s| (s.to_string(), true)),
        "alle veröffentlicht, keine doppelt"
    );
}

#[tokio::test]
async fn einmaliger_fehler_laesst_keine_region_ausfallen() {
    let dir = tempfile::tempdir().unwrap();
    let host = Arc::new(Host::default());
    *host.scheitert_einmal.lock().unwrap() = Some("saarland".into());
    let st = dienst(dir.path(), &host, None);
    for slug in LAUF {
        st.registry.enqueue_scheduled(slug).unwrap();
    }
    while tick(&st).await {}
    assert_eq!(
        status(&st),
        [
            ("bremen".into(), true),
            ("saarland".into(), false),
            ("hamburg".into(), true)
        ]
    );
    let spaeter = chrono::Utc::now() + chrono::TimeDelta::minutes(61);
    assert!(tick_at(&st, spaeter).await);
    assert_eq!(status(&st).last().unwrap(), &("saarland".into(), true));
}

#[tokio::test]
async fn container_ohne_auftrag_geht_beim_start_weg() {
    let dir = tempfile::tempdir().unwrap();
    let host = Arc::new(Host::default());
    *host.container.lock().unwrap() = Some("hessen".into());
    let st = dienst(dir.path(), &host, None);
    arbeite_ab(&st).await;
    assert!(host.container.lock().unwrap().is_none());
}
