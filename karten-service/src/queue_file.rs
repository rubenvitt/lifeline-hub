//! Gespeicherte Warteschlange (LLH-2769): Ein Neustart des Dienstes, etwa durch den Pull-Agent,
//! darf keinen Auftrag verlieren. Die Datei liegt im Volume `out/` neben den Ergebnissen.
use crate::jobs::BuildJob;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::io::Write as _;
use std::path::{Path, PathBuf};

/// Ein Auftrag samt dem, was die Schnittstelle zum Hub nicht zeigt.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StoredJob {
    pub job: BuildJob,
    /// Aus dem Quartalslauf; nur solche Aufträge holt der Dienst nach einem Fehler nach.
    #[serde(default)]
    pub scheduled: bool,
    /// So oft wurde die Region in diesem Lauf schon nachgeholt.
    #[serde(default)]
    pub retries: usize,
    /// Ab wann der gescheiterte Auftrag nachgeholt wird.
    #[serde(default)]
    pub retry_at: Option<DateTime<Utc>>,
    /// Ein Neustart hat den Bau unterbrochen, er geht vor allen wartenden weiter.
    #[serde(default)]
    pub interrupted: bool,
    /// So viele Neustarts hat dieser Auftrag schon erlebt.
    #[serde(default)]
    pub interruptions: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StoredQueue {
    pub jobs: Vec<StoredJob>,
    pub next_id: u64,
    /// Nächster Termin des Quartalslaufs; liegt er beim Start in der Vergangenheit, fiel er aus.
    #[serde(default)]
    pub next_run: Option<DateTime<Utc>>,
}

impl Default for StoredQueue {
    fn default() -> Self {
        Self {
            jobs: Vec::new(),
            next_id: 1,
            next_run: None,
        }
    }
}

impl StoredQueue {
    fn fresh() -> Self {
        Self {
            next_id: Utc::now().timestamp().max(1) as u64,
            ..Self::default()
        }
    }
}

#[derive(Clone, Debug)]
pub struct QueueFile(PathBuf);

impl QueueFile {
    pub fn new(path: &Path) -> Self {
        Self(path.to_path_buf())
    }

    /// Liest den Stand. Eine unlesbare Datei hält den Dienst nicht an: sie wandert nach
    /// `<datei>.defekt`, und der Dienst beginnt mit leerer Warteschlange.
    ///
    /// Ohne lesbaren Stand beginnen die Nummern bei der Unixzeit statt bei 1: der Hub sucht einen
    /// Auftrag nur über die Nummer und träfe sonst den einer anderen Region.
    pub fn load(&self) -> StoredQueue {
        let fehler = match std::fs::read(&self.0) {
            Ok(bytes) => match serde_json::from_slice(&bytes) {
                Ok(stand) => return stand,
                Err(e) => e.to_string(),
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return StoredQueue::fresh(),
            Err(e) => e.to_string(),
        };
        let defekt = self.sibling(".defekt");
        tracing::warn!(
            datei = %self.0.display(),
            beiseite = %defekt.display(),
            "Warteschlange nicht lesbar, Start ohne Aufträge: {fehler}"
        );
        if let Err(e) = std::fs::rename(&self.0, &defekt) {
            tracing::warn!("Unlesbare Warteschlange nicht beiseitegelegt: {e}");
        }
        StoredQueue::fresh()
    }

    /// Schreibt erst in eine Nebendatei und benennt dann um, damit ein Abbruch mittendrin den
    /// letzten Stand stehen lässt.
    pub fn save(&self, stand: &StoredQueue) -> std::io::Result<()> {
        if let Some(dir) = self.0.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let neu = self.sibling(".neu");
        let mut f = std::fs::File::create(&neu)?;
        f.write_all(&serde_json::to_vec_pretty(stand)?)?;
        f.sync_all()?;
        std::fs::rename(&neu, &self.0)
    }

    fn sibling(&self, endung: &str) -> PathBuf {
        crate::build::beilage(&self.0, endung)
    }
}
