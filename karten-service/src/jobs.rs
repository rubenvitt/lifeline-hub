use crate::queue_file::{QueueFile, StoredJob, StoredQueue};
use chrono::{DateTime, TimeDelta, Utc};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

// LFH-323: Wire-Typen leben jetzt im geteilten Crate `karten-katalog` (Cross-Service-Vertrag durch
// den Typ-Codegen). Re-Export, damit `crate::jobs::{BuildJob, JobStatus}` als Pfad erhalten bleibt.
pub use karten_katalog::{BuildJob, JobStatus};

#[derive(Debug)]
pub enum EnqueueError {
    Voll,
}

/// So viele abgeschlossene Aufträge behält der Verlauf (LFH-929). Ohne Grenze wächst er über
/// Monate `serve` und geht bei jedem 2-s-Poll der Admin-Ansicht komplett über die Leitung.
pub const VERLAUF_MAX: usize = 100;

/// Abstände, in denen eine gescheiterte Region des Quartalslaufs nachgeholt wird (LLH-2769). Eine
/// Stunde, weil die Schweiz am 22.12.2026 an einem 404 von Geofabrik während der dortigen
/// Veröffentlichung scheiterte; ein sofortiger zweiter Versuch hätte denselben Fehler bekommen.
pub const RETRY_DELAYS: [TimeDelta; 2] = [TimeDelta::hours(1), TimeDelta::hours(24)];

/// Nach so vielen Neustarts mitten in demselben Auftrag gilt er als gescheitert. Sonst blockierte
/// ein Bau, der den Dienst selbst abstürzen lässt, die Warteschlange für immer. Läuft der Container
/// beim Neustart noch, zählt der Neustart nicht ([`Registry::reset_interruptions`]).
pub const MAX_INTERRUPTIONS: u32 = 20;

#[derive(Clone)]
pub struct Registry {
    inner: Arc<Mutex<StoredQueue>>,
    /// Ohne Datei (`build` auf der Kommandozeile, Tests) lebt die Warteschlange nur im Speicher.
    file: Option<QueueFile>,
    building: Arc<AtomicBool>,
    offene_cap: usize,
    verlauf_max: usize,
}
pub struct BuildGuard(Arc<AtomicBool>);
impl Drop for BuildGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl Registry {
    pub fn neu(offene_cap: usize) -> Self {
        Self {
            inner: Arc::new(Mutex::new(StoredQueue::default())),
            file: None,
            building: Arc::new(AtomicBool::new(false)),
            offene_cap,
            verlauf_max: VERLAUF_MAX,
        }
    }
    /// Öffnet die Warteschlange aus `path` und schreibt ab jetzt jede Änderung dorthin (LLH-2769).
    /// Ein Auftrag, den der letzte Neustart mitten im Bau traf, wartet wieder und geht vor.
    pub fn open(offene_cap: usize, path: &Path) -> Self {
        let file = QueueFile::new(path);
        let mut stand = file.load();
        let now = Utc::now();
        for j in &mut stand.jobs {
            if matches!(
                j.job.status,
                JobStatus::Building | JobStatus::Uploading | JobStatus::Publishing
            ) {
                j.interruptions += 1;
                if j.interruptions > MAX_INTERRUPTIONS {
                    fail(
                        j,
                        format!("{MAX_INTERRUPTIONS} Neustarts während dieses Baus"),
                        now,
                    );
                } else {
                    j.job.status = JobStatus::Queued;
                    j.interrupted = true;
                }
            }
        }
        let registry = Self {
            inner: Arc::new(Mutex::new(stand)),
            file: Some(file),
            ..Self::neu(offene_cap)
        };
        registry.save(&registry.inner.lock().unwrap());
        registry
    }
    /// Andere Verlaufsgrenze, für Tests.
    pub fn mit_verlauf_max(mut self, n: usize) -> Self {
        self.verlauf_max = n;
        self
    }
    /// Schreibt den Stand. Scheitert das, arbeitet der Dienst weiter: die Warteschlange im Speicher
    /// stimmt, nur ein Neustart würde sie jetzt verlieren.
    fn save(&self, stand: &StoredQueue) {
        if let Some(f) = &self.file {
            if let Err(e) = f.save(stand) {
                tracing::warn!("Warteschlange nicht gespeichert, ein Neustart verlöre sie: {e}");
            }
        }
    }
    pub fn enqueue(&self, slug: &str) -> Result<u64, EnqueueError> {
        let mut v = self.inner.lock().unwrap();
        self.check_cap(&v)?;
        let id = push(&mut v, slug, false, 0);
        self.save(&v);
        Ok(id)
    }
    /// Reiht eine Region für den Quartalslauf ein. Wartet sie schon, zählt dieser Auftrag: ein
    /// nachgeholter Lauf soll nicht doppelt bauen, was vom unterbrochenen noch offen ist.
    pub fn enqueue_scheduled(&self, slug: &str) -> Result<u64, EnqueueError> {
        let mut v = self.inner.lock().unwrap();
        let wartend = v.jobs.iter_mut().find(|j| {
            j.job.slug == slug && matches!(j.job.status, JobStatus::Queued) && !j.interrupted
        });
        let id = if let Some(j) = wartend {
            j.scheduled = true;
            j.retries = 0;
            j.job.id
        } else {
            self.check_cap(&v)?;
            push(&mut v, slug, true, 0)
        };
        self.save(&v);
        Ok(id)
    }
    fn check_cap(&self, v: &StoredQueue) -> Result<(), EnqueueError> {
        let wartend = v
            .jobs
            .iter()
            .filter(|j| matches!(j.job.status, JobStatus::Queued))
            .count();
        if wartend >= self.offene_cap {
            return Err(EnqueueError::Voll);
        }
        Ok(())
    }
    /// Reiht die gescheiterten Regionen des Quartalslaufs ein, deren Wartezeit um ist. Jeder
    /// Versuch ist ein eigener Auftrag, der gescheiterte bleibt im Verlauf. Die Grenze der
    /// offenen Aufträge gilt hier nicht: die Region hatte ihren Platz schon.
    ///
    /// Gibt es einen neueren Auftrag der Region, entscheidet der: gebaut oder aus einem neueren
    /// Lauf, dann entfällt das Nachholen; noch offen, dann wartet es auf dessen Ausgang.
    pub fn enqueue_due_retries(&self, now: DateTime<Utc>) {
        let mut v = self.inner.lock().unwrap();
        let faellig: Vec<(u64, String, usize)> = v
            .jobs
            .iter()
            .filter(|j| j.retry_at.is_some_and(|t| t <= now))
            .map(|j| (j.job.id, j.job.slug.clone(), j.retries))
            .collect();
        let mut geaendert = false;
        for (id, slug, retries) in faellig {
            let neuere = || {
                v.jobs
                    .iter()
                    .filter(|j| j.job.slug == slug && j.job.id > id)
            };
            let ueberholt =
                neuere().any(|j| j.scheduled || matches!(j.job.status, JobStatus::Done));
            if !ueberholt && neuere().any(|j| !abgeschlossen(&j.job.status)) {
                continue;
            }
            if !ueberholt {
                let neu = push(&mut v, &slug, true, retries + 1);
                tracing::info!(slug, auftrag = neu, "Gescheiterte Region wird nachgeholt");
            }
            if let Some(j) = v.jobs.iter_mut().find(|j| j.job.id == id) {
                j.retry_at = None;
            }
            geaendert = true;
        }
        if geaendert {
            self.save(&v);
        }
    }
    /// Der Auftrag, den der letzte Neustart mitten im Bau traf.
    pub fn interrupted(&self) -> Option<(u64, String)> {
        let v = self.inner.lock().unwrap();
        v.jobs
            .iter()
            .find(|j| j.interrupted)
            .map(|j| (j.job.id, j.job.slug.clone()))
    }
    /// Der Bau lief über den Neustart hinweg weiter, die Zählung beginnt neu.
    pub fn reset_interruptions(&self, id: u64) {
        let mut v = self.inner.lock().unwrap();
        if let Some(j) = v.jobs.iter_mut().find(|j| j.job.id == id) {
            j.interruptions = 0;
            self.save(&v);
        }
    }
    pub fn is_interrupted(&self, id: u64) -> bool {
        self.interrupted().is_some_and(|(i, _)| i == id)
    }
    pub fn next_run(&self) -> Option<DateTime<Utc>> {
        self.inner.lock().unwrap().next_run
    }
    pub fn set_next_run(&self, t: Option<DateTime<Utc>>) {
        let mut v = self.inner.lock().unwrap();
        if v.next_run != t {
            v.next_run = t;
            self.save(&v);
        }
    }
    pub fn get(&self, id: u64) -> Option<BuildJob> {
        let v = self.inner.lock().unwrap();
        v.jobs
            .iter()
            .find(|j| j.job.id == id)
            .map(|j| j.job.clone())
    }
    pub fn alle(&self) -> Vec<BuildJob> {
        let v = self.inner.lock().unwrap();
        v.jobs.iter().map(|j| j.job.clone()).collect()
    }
    pub fn set_status(&self, id: u64, s: JobStatus) {
        let mut v = self.inner.lock().unwrap();
        let Some(j) = v.jobs.iter_mut().find(|j| j.job.id == id) else {
            return;
        };
        j.interrupted = false;
        let fertig = abgeschlossen(&s);
        match s {
            JobStatus::Failed(fehler) => fail(j, fehler, Utc::now()),
            s => {
                if fertig {
                    j.job.beendet = Some(now_iso());
                }
                j.job.status = s;
            }
        }
        if fertig {
            kappe_verlauf(&mut v.jobs, self.verlauf_max);
        }
        self.save(&v);
    }
    /// Nächster Auftrag für den Worker: zuerst der unterbrochene, sonst der älteste wartende.
    pub fn naechster_queued(&self) -> Option<(u64, String)> {
        self.interrupted().or_else(|| {
            let v = self.inner.lock().unwrap();
            v.jobs
                .iter()
                .find(|j| matches!(j.job.status, JobStatus::Queued))
                .map(|j| (j.job.id, j.job.slug.clone()))
        })
    }
    pub fn try_lock_build(&self) -> Option<BuildGuard> {
        if self
            .building
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            Some(BuildGuard(self.building.clone()))
        } else {
            None
        }
    }
}

fn push(v: &mut StoredQueue, slug: &str, scheduled: bool, retries: usize) -> u64 {
    let id = v.next_id;
    v.next_id += 1;
    v.jobs.push(StoredJob {
        job: BuildJob {
            id,
            slug: slug.into(),
            status: JobStatus::Queued,
            gestartet: now_iso(),
            beendet: None,
        },
        scheduled,
        retries,
        retry_at: None,
        interrupted: false,
        interruptions: 0,
    });
    id
}

/// Schließt den Auftrag als gescheitert ab und merkt das Nachholen vor.
fn fail(j: &mut StoredJob, fehler: String, now: DateTime<Utc>) {
    j.job.status = JobStatus::Failed(fehler);
    j.job.beendet = Some(now.to_rfc3339());
    j.interrupted = false;
    if j.scheduled {
        j.retry_at = RETRY_DELAYS.get(j.retries).map(|d| now + *d);
    }
}

fn abgeschlossen(s: &JobStatus) -> bool {
    matches!(s, JobStatus::Done | JobStatus::Failed(_))
}

/// Kappt die abgeschlossenen Aufträge auf `max`. Offene (`Queued`, laufend) und solche, deren
/// Region noch nachgeholt wird, bleiben immer. Von den übrigen bleibt zuerst der neueste je Slug —
/// `neuesterJob` und die Verkettung „bauen → fertig → laden“ im `OfflineRegionPicker` lesen ihn —,
/// der Rest füllt nach Alter (höchste id zuerst) bis `max` auf.
fn kappe_verlauf(v: &mut Vec<StoredJob>, max: usize) {
    let kappbar = |j: &StoredJob| abgeschlossen(&j.job.status) && j.retry_at.is_none();
    if v.iter().filter(|j| kappbar(j)).count() <= max {
        return;
    }
    let mut fertig: Vec<&BuildJob> = v.iter().filter(|j| kappbar(j)).map(|j| &j.job).collect();
    fertig.sort_by_key(|j| std::cmp::Reverse(j.id));
    let mut behalten = std::collections::HashSet::new();
    let mut slugs = std::collections::HashSet::new();
    for j in &fertig {
        if slugs.insert(j.slug.as_str()) {
            behalten.insert(j.id);
        }
    }
    for j in &fertig {
        if behalten.len() >= max {
            break;
        }
        behalten.insert(j.id);
    }
    v.retain(|j| !kappbar(j) || behalten.contains(&j.job.id));
}

fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nur_ein_build_guard_gleichzeitig() {
        let r = Registry::neu(4);
        let g1 = r.try_lock_build();
        assert!(g1.is_some());
        assert!(r.try_lock_build().is_none());
        drop(g1);
        assert!(r.try_lock_build().is_some());
    }
    #[test]
    fn naechster_queued_ist_fifo_und_ueberspringt_nicht_queued() {
        let r = Registry::neu(4);
        let a = r.enqueue("bayern").unwrap();
        let _b = r.enqueue("germany").unwrap();
        assert_eq!(r.naechster_queued().unwrap().0, a, "ältester queued zuerst");
        r.set_status(a, JobStatus::Building);
        assert_eq!(
            r.naechster_queued().unwrap().1,
            "germany",
            "Building wird übersprungen"
        );
    }
    #[test]
    fn verlauf_bleibt_begrenzt_und_behaelt_neuesten_je_slug() {
        let r = Registry::neu(100).mit_verlauf_max(3);
        // Ältester Auftrag einer Region, die danach nie wieder gebaut wird.
        let bremen = r.enqueue("bremen").unwrap();
        r.set_status(bremen, JobStatus::Failed("alt".into()));
        let offen = r.enqueue("saarland").unwrap();
        let mut letzter_bayern = 0;
        for i in 0..10 {
            let id = r.enqueue("bayern").unwrap();
            let s = if i % 2 == 0 {
                JobStatus::Done
            } else {
                JobStatus::Failed("x".into())
            };
            r.set_status(id, s);
            letzter_bayern = id;
        }
        let alle = r.alle();
        let fertig = alle.iter().filter(|j| abgeschlossen(&j.status)).count();
        let offene = alle.len() - fertig;
        assert!(
            alle.len() <= 3 + offene,
            "höchstens N abgeschlossene + offene"
        );
        assert!(r.get(offen).is_some(), "Queued wird nie verworfen");
        assert!(
            r.get(bremen).is_some(),
            "neuester je Slug bleibt, auch wenn alt"
        );
        assert!(r.get(letzter_bayern).is_some());
        assert_eq!(r.naechster_queued().unwrap().0, offen);
    }
    #[test]
    fn laufender_auftrag_wird_nie_gekappt() {
        let r = Registry::neu(100).mit_verlauf_max(1);
        let laeuft = r.enqueue("germany").unwrap();
        r.set_status(laeuft, JobStatus::Building);
        for _ in 0..5 {
            let id = r.enqueue("bayern").unwrap();
            r.set_status(id, JobStatus::Done);
        }
        assert!(matches!(r.get(laeuft).unwrap().status, JobStatus::Building));
        assert_eq!(r.alle().len(), 2);
    }
    #[test]
    fn queue_cap_greift() {
        let r = Registry::neu(1);
        r.enqueue("bayern").unwrap();
        assert!(matches!(r.enqueue("germany"), Err(EnqueueError::Voll)));
    }

    // ── LLH-2769: Aufträge überleben den Neustart ──

    fn stunden(n: i64) -> TimeDelta {
        TimeDelta::hours(n)
    }

    #[test]
    fn neustart_behaelt_reihenfolge_und_zaehlt_nummern_weiter() {
        let dir = tempfile::tempdir().unwrap();
        // `out/` entsteht erst mit dem ersten Bau.
        let datei = dir.path().join("out/auftraege.json");
        let r = Registry::open(4, &datei);
        let a = r.enqueue("bremen").unwrap();
        let b = r.enqueue("bayern").unwrap();
        let c = r.enqueue("saarland").unwrap();
        r.set_status(a, JobStatus::Done);
        r.set_status(b, JobStatus::Building);
        drop(r);

        let r = Registry::open(4, &datei);
        assert!(matches!(r.get(a).unwrap().status, JobStatus::Done));
        assert!(matches!(r.get(b).unwrap().status, JobStatus::Queued));
        assert!(r.is_interrupted(b));
        assert!(!r.is_interrupted(c));
        let d = r.enqueue("hessen").unwrap();
        assert!(d > c, "keine Nummer doppelt, der Hub sucht danach");
        for (id, slug) in [(b, "bayern"), (c, "saarland"), (d, "hessen")] {
            assert_eq!(r.naechster_queued().unwrap(), (id, slug.to_string()));
            r.set_status(id, JobStatus::Building);
            assert!(!r.is_interrupted(id));
            r.set_status(id, JobStatus::Done);
        }
    }

    #[test]
    fn unterbrochener_auftrag_geht_vor_aelteren_wartenden() {
        let dir = tempfile::tempdir().unwrap();
        let datei = dir.path().join("auftraege.json");
        let r = Registry::open(4, &datei);
        let _alt = r.enqueue("bremen").unwrap();
        let laeuft = r.enqueue("bayern").unwrap();
        r.set_status(laeuft, JobStatus::Publishing);
        let r = Registry::open(4, &datei);
        assert_eq!(r.naechster_queued().unwrap().0, laeuft);
        // Ein zweiter Neustart, bevor der Worker ihn nimmt, ändert daran nichts.
        let r = Registry::open(4, &datei);
        assert_eq!(r.naechster_queued().unwrap().0, laeuft);
    }

    #[test]
    fn unlesbare_datei_wird_beiseitegelegt() {
        let dir = tempfile::tempdir().unwrap();
        let datei = dir.path().join("auftraege.json");
        std::fs::write(&datei, "{halb").unwrap();
        let r = Registry::open(4, &datei);
        assert!(r.alle().is_empty());
        let defekt = dir.path().join("auftraege.json.defekt");
        assert_eq!(std::fs::read_to_string(defekt).unwrap(), "{halb");
        r.enqueue("bremen").unwrap();
        let jobs = Registry::open(4, &datei).alle();
        assert_eq!(jobs.len(), 1);
        assert!(
            jobs[0].id > 1_700_000_000,
            "keine Nummer, die der Hub von früher kennen könnte"
        );
    }

    #[test]
    fn ohne_schreibrecht_laeuft_die_warteschlange_im_speicher_weiter() {
        let dir = tempfile::tempdir().unwrap();
        // Ein Verzeichnis unter dem Dateinamen: weder lesbar noch ersetzbar, auch für root.
        let blockiert = dir.path().join("datei");
        std::fs::write(&blockiert, "x").unwrap();
        let r = Registry::open(4, &blockiert.join("auftraege.json"));
        r.enqueue("bremen").unwrap();
        assert_eq!(r.naechster_queued().unwrap().1, "bremen");
    }

    #[test]
    fn bau_der_den_dienst_immer_wieder_beendet_blockiert_nicht_fuer_immer() {
        let dir = tempfile::tempdir().unwrap();
        let datei = dir.path().join("auftraege.json");
        let r = Registry::open(4, &datei);
        let schlimm = r.enqueue("bayern").unwrap();
        let danach = r.enqueue("bremen").unwrap();
        r.set_status(schlimm, JobStatus::Building);
        for _ in 0..MAX_INTERRUPTIONS {
            let r = Registry::open(4, &datei);
            assert_eq!(r.naechster_queued().unwrap().0, schlimm);
            r.set_status(schlimm, JobStatus::Building);
        }
        let r = Registry::open(4, &datei);
        assert!(matches!(
            r.get(schlimm).unwrap().status,
            JobStatus::Failed(_)
        ));
        assert_eq!(r.naechster_queued().unwrap().0, danach);
    }

    #[test]
    fn bau_der_weiterlaeuft_uebersteht_beliebig_viele_neustarts() {
        let dir = tempfile::tempdir().unwrap();
        let datei = dir.path().join("auftraege.json");
        let welt = Registry::open(4, &datei).enqueue("planet").unwrap();
        for _ in 0..2 * MAX_INTERRUPTIONS {
            let r = Registry::open(4, &datei);
            assert_eq!(r.naechster_queued().unwrap().0, welt);
            r.set_status(welt, JobStatus::Building);
            r.reset_interruptions(welt);
        }
    }

    #[test]
    fn region_des_laufs_wird_zweimal_nachgeholt() {
        let dir = tempfile::tempdir().unwrap();
        let datei = dir.path().join("auftraege.json");
        // Die Warteschlange ist voll: das Nachholen darf daran nicht scheitern.
        let r = Registry::open(1, &datei);
        let erster = r.enqueue_scheduled("switzerland").unwrap();
        r.set_status(erster, JobStatus::Failed("404".into()));
        r.enqueue("bremen").unwrap();
        let jetzt = Utc::now();
        r.enqueue_due_retries(jetzt + TimeDelta::minutes(59));
        assert_eq!(r.alle().len(), 2, "noch nicht fällig");
        // Auch das Vormerken übersteht den Neustart.
        let r = Registry::open(1, &datei);
        r.enqueue_due_retries(jetzt + stunden(1) + TimeDelta::minutes(1));
        let zweiter = r.alle().last().unwrap().clone();
        assert_eq!(zweiter.slug, "switzerland");
        assert!(zweiter.id > erster);
        assert!(matches!(
            r.get(erster).unwrap().status,
            JobStatus::Failed(_)
        ));
        r.set_status(zweiter.id, JobStatus::Failed("404".into()));
        r.enqueue_due_retries(jetzt + stunden(23));
        assert_eq!(r.alle().len(), 3, "zweites Mal erst nach einem Tag");
        r.enqueue_due_retries(jetzt + stunden(25));
        let dritter = r.alle().last().unwrap().id;
        assert!(dritter > zweiter.id);
        r.set_status(dritter, JobStatus::Failed("404".into()));
        r.enqueue_due_retries(jetzt + stunden(1000));
        assert_eq!(r.alle().len(), 4, "danach erst wieder im nächsten Quartal");
    }

    #[test]
    fn auftrag_von_hand_wird_nicht_nachgeholt() {
        let r = Registry::neu(4);
        let id = r.enqueue("bremen").unwrap();
        r.set_status(id, JobStatus::Failed("x".into()));
        r.enqueue_due_retries(Utc::now() + stunden(1000));
        assert_eq!(r.alle().len(), 1);
    }

    #[test]
    fn nachholen_richtet_sich_nach_dem_neueren_auftrag() {
        let spaeter = Utc::now() + stunden(2);
        // Von Hand gebaut: entfällt.
        let r = Registry::neu(4);
        let alt = r.enqueue_scheduled("bremen").unwrap();
        r.set_status(alt, JobStatus::Failed("x".into()));
        let hand = r.enqueue("bremen").unwrap();
        r.enqueue_due_retries(spaeter);
        assert_eq!(r.alle().len(), 2, "wartet auf den Ausgang des offenen Baus");
        r.set_status(hand, JobStatus::Done);
        r.enqueue_due_retries(spaeter);
        assert_eq!(r.alle().len(), 2, "inzwischen gebaut");
        // Auch der Bau von Hand scheitert: das Nachholen gilt weiter.
        let r = Registry::neu(4);
        let alt = r.enqueue_scheduled("bremen").unwrap();
        r.set_status(alt, JobStatus::Failed("x".into()));
        let hand = r.enqueue("bremen").unwrap();
        r.set_status(hand, JobStatus::Failed("x".into()));
        r.enqueue_due_retries(spaeter);
        assert_eq!(r.alle().len(), 3);
    }

    #[test]
    fn neuer_lauf_nutzt_wartende_auftraege_mit() {
        let r = Registry::neu(1);
        let wartend = r.enqueue("bremen").unwrap();
        assert_eq!(r.enqueue_scheduled("bremen").unwrap(), wartend);
        r.set_status(wartend, JobStatus::Failed("x".into()));
        r.enqueue_due_retries(Utc::now() + stunden(2));
        assert_eq!(r.alle().len(), 2, "zählt jetzt zum Lauf");
    }

    #[test]
    fn vorgemerktes_nachholen_wird_nie_gekappt() {
        let r = Registry::neu(100).mit_verlauf_max(1);
        let id = r.enqueue_scheduled("bremen").unwrap();
        r.set_status(id, JobStatus::Failed("x".into()));
        for _ in 0..3 {
            let b = r.enqueue("bremen").unwrap();
            r.set_status(b, JobStatus::Failed("x".into()));
        }
        assert!(r.get(id).is_some());
    }
}
