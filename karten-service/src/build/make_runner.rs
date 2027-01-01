use super::{BuildArtefakt, BuildRunner, Resumable};
use async_trait::async_trait;
use karten_katalog::adressindex::ADRESSINDEX_ENDUNG;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::process::Command;

/// Label der Bau-Container des Dienstes (LLH-2769). Der Wert ist das `out/` des Hosts, damit zwei
/// Dienste auf einem Host einander nichts wegräumen.
const LABEL: &str = "lifeline.karten-service";

/// So oft und in diesem Abstand fragt der Runner Docker, bevor er es für nicht erreichbar hält. Ein
/// Neustart des Docker-Dienstes dauert Sekunden und soll keinen laufenden Bau kosten.
const DOCKER_ATTEMPTS: u32 = 30;
const DOCKER_PAUSE: Duration = Duration::from_secs(10);

pub struct MakeRunner {
    karten_build_dir: PathBuf,
    /// Wert des Labels; `None` baut im Vordergrund, ohne dass jemand den Container übernimmt.
    owner: Option<String>,
    docker: PathBuf,
    docker_pause: Duration,
    sqlite3: PathBuf,
}

#[async_trait]
impl BuildRunner for MakeRunner {
    async fn baue(&self, geofabrik_area: &str) -> anyhow::Result<BuildArtefakt> {
        // Ohne Docker gar nicht erst anfangen: sonst scheiterte bei einem Ausfall eine Region nach
        // der anderen.
        self.inspect(geofabrik_area).await?;
        let result_dir = self.karten_build_dir.join("out/result");
        let tmp_dir = self.karten_build_dir.join("out/tmp");
        // LFH-927: Reste früherer Läufe dieser Area und die Arbeitsdaten in `out/tmp/` vorab weg.
        let area = geofabrik_area.to_string();
        let (r, t) = (result_dir.clone(), tmp_dir.clone());
        tokio::task::spawn_blocking(move || {
            raeume_ergebnisse(&r, &area)?;
            leere_verzeichnis(&t)
        })
        .await??;

        // `kill_on_drop`: Verwirft `fahre_build` den Bau nach Ablauf der Frist, stirbt make mit;
        // den Container räumt danach `raeume_ab` (LFH-927).
        let mut make = Command::new("make");
        make.arg("-C")
            .arg(&self.karten_build_dir)
            .arg(format!("AREA={geofabrik_area}"))
            .arg(format!("DOCKER={}", self.docker.display()))
            .kill_on_drop(true);
        let ziel = match &self.owner {
            // Abgekoppelt: der Container überlebt ein Ende des Dienstes (LLH-2769).
            Some(owner) => {
                make.arg(format!("LABEL={LABEL}={owner}"));
                "tiles-start"
            }
            None => "tiles",
        };
        let status = make.arg(ziel).status().await?;
        anyhow::ensure!(
            status.success(),
            "make {ziel} AREA={geofabrik_area} fehlgeschlagen ({status})"
        );
        if self.owner.is_some() {
            self.wait(geofabrik_area, "all").await?;
        }
        self.read_result(geofabrik_area).await
    }

    async fn resumable(&self, geofabrik_area: &str) -> anyhow::Result<Option<Resumable>> {
        let Some(c) = self.inspect(geofabrik_area).await? else {
            return Ok(None);
        };
        if self.owner.as_ref() != Some(&c.owner) {
            return Ok(None);
        }
        Ok(match (c.status.as_str(), c.exit_code) {
            ("running", _) => {
                let seit = chrono::Utc::now().signed_duration_since(c.started_at);
                Some(Resumable::Running(seit.to_std().unwrap_or_default()))
            }
            // Ohne Ergebnisdatei bliebe nur ein Fehler: dann lieber neu bauen. Sie fehlt, wenn der
            // Dienst zwischen Hochladen und Veröffentlichen endete.
            ("exited", 0) => {
                let result_dir = self.karten_build_dir.join("out/result");
                let area = geofabrik_area.to_string();
                let da =
                    tokio::task::spawn_blocking(move || waehle_artefakt(&result_dir, &area)).await;
                matches!(da, Ok(Ok(_))).then_some(Resumable::Finished)
            }
            _ => None,
        })
    }

    async fn resume(&self, geofabrik_area: &str) -> anyhow::Result<BuildArtefakt> {
        self.wait(geofabrik_area, "20").await?;
        self.read_result(geofabrik_area).await
    }

    async fn cleanup_orphans(&self, keep: Option<&str>) {
        let Some(owner) = &self.owner else {
            return;
        };
        let keep = keep.map(container_name);
        let filter = format!("label={LABEL}={owner}");
        let namen = match self
            .docker_patient(&["ps", "--all", "--filter", &filter, "--format", "{{.Names}}"])
            .await
        {
            Ok(n) => n,
            Err(e) => {
                tracing::warn!("Verwaiste Bau-Container nicht ermittelt: {e}");
                return;
            }
        };
        for name in namen.lines().filter(|n| Some(*n) != keep.as_deref()) {
            match self.docker(&["rm", "-f", name]).await {
                Ok(_) => tracing::info!(container = name, "Verwaister Bau-Container entfernt"),
                Err(e) => {
                    tracing::warn!(container = name, "Verwaister Container nicht entfernt: {e}")
                }
            }
        }
    }

    /// Stoppt den Container `ks-<area>` (Name aus dem Makefile) und löscht die Teilartefakte der
    /// Area. Beides darf scheitern, ohne dass es den Worker aufhält.
    async fn raeume_ab(&self, geofabrik_area: &str) {
        let name = container_name(geofabrik_area);
        match self.docker(&["rm", "-f", &name]).await {
            Err(e) if !is_missing(&e) => {
                // Er schreibt womöglich noch; die Dateien räumt der nächste Bau der Region.
                tracing::warn!(container = name, "Bau-Container nicht entfernt: {e}");
                return;
            }
            _ => {}
        }
        let result_dir = self.karten_build_dir.join("out/result");
        let area = geofabrik_area.to_string();
        match tokio::task::spawn_blocking(move || raeume_ergebnisse(&result_dir, &area)).await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => tracing::warn!("Teilartefakte nicht gelöscht: {e}"),
            Err(e) => tracing::warn!("Aufräumen abgebrochen: {e}"),
        }
    }
}

/// Was `docker inspect` über einen Bau-Container sagt.
struct ContainerState {
    status: String,
    exit_code: i64,
    started_at: chrono::DateTime<chrono::Utc>,
    owner: String,
}

impl ContainerState {
    fn parse(text: &str) -> Option<Self> {
        // Der Eigner steht am Ende, weil sein Pfad Leerzeichen enthalten darf.
        let mut teile = text.splitn(4, ' ');
        Some(Self {
            status: teile.next()?.to_string(),
            exit_code: teile.next()?.parse().ok()?,
            started_at: teile.next()?.parse().ok()?,
            owner: teile.next()?.to_string(),
        })
    }
}

/// Sagt Docker, dass es den Container nicht gibt (statt dass es selbst nicht antwortet)?
fn is_missing(e: &anyhow::Error) -> bool {
    e.to_string().to_lowercase().contains("no such container")
}

impl MakeRunner {
    /// Für `build` auf der Kommandozeile: der Container läuft im Vordergrund und endet mit einem
    /// Abbruch (Strg-C).
    pub fn new(karten_build_dir: PathBuf) -> Self {
        Self {
            karten_build_dir,
            owner: None,
            docker: "docker".into(),
            docker_pause: DOCKER_PAUSE,
            sqlite3: "sqlite3".into(),
        }
    }

    /// Für `serve`: der Container läuft abgekoppelt, und ein neuer Dienst übernimmt ihn.
    pub fn for_service(karten_build_dir: PathBuf) -> Self {
        // Derselbe Ordner, den das Makefile an den Container gibt (`HOST_OUT`).
        let out = std::env::var("HOST_OUT").unwrap_or_else(|_| {
            let dir = karten_build_dir
                .canonicalize()
                .unwrap_or_else(|_| karten_build_dir.clone());
            dir.join("out").display().to_string()
        });
        Self {
            owner: Some(out),
            ..Self::new(karten_build_dir)
        }
    }

    /// Kurzer Docker-Aufruf mit Frist; liefert dessen Ausgabe.
    async fn docker(&self, args: &[&str]) -> anyhow::Result<String> {
        let lauf = Command::new(&self.docker)
            .args(args)
            .kill_on_drop(true)
            .output();
        let out = tokio::time::timeout(Duration::from_secs(60), lauf)
            .await
            .map_err(|_| anyhow::anyhow!("docker {} hängt, abgebrochen", args[0]))??;
        anyhow::ensure!(
            out.status.success(),
            "docker {}: {}",
            args[0],
            String::from_utf8_lossy(&out.stderr).trim()
        );
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    /// Wie [`Self::docker`], wartet aber einen kurzen Ausfall von Docker ab. Dass es den Container
    /// nicht gibt, ist eine Antwort und kein Ausfall.
    async fn docker_patient(&self, args: &[&str]) -> anyhow::Result<String> {
        let mut versuch = 1;
        loop {
            match self.docker(args).await {
                Err(e) if versuch < DOCKER_ATTEMPTS && !is_missing(&e) => {
                    tracing::warn!(versuch, "Docker antwortet nicht, neuer Versuch folgt: {e}");
                    versuch += 1;
                    tokio::time::sleep(self.docker_pause).await;
                }
                ergebnis => return ergebnis,
            }
        }
    }

    /// `Ok(None)`, wenn es den Container nicht gibt oder seine Angaben nicht lesbar sind.
    async fn inspect(&self, geofabrik_area: &str) -> anyhow::Result<Option<ContainerState>> {
        let format = format!(
            "{{{{.State.Status}}}} {{{{.State.ExitCode}}}} {{{{.State.StartedAt}}}} \
             {{{{index .Config.Labels \"{LABEL}\"}}}}"
        );
        let name = container_name(geofabrik_area);
        match self
            .docker_patient(&["container", "inspect", "--format", &format, &name])
            .await
        {
            Ok(text) => Ok(ContainerState::parse(&text)),
            Err(e) if is_missing(&e) => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Wartet auf das Ende des Containers. Reißt die Verbindung zu Docker dabei ab, zählt, was
    /// `inspect` danach sagt: läuft er noch, wartet der Dienst weiter.
    async fn wait(&self, geofabrik_area: &str, tail: &str) -> anyhow::Result<()> {
        let name = container_name(geofabrik_area);
        let mut tail = tail;
        let exit_code = loop {
            match self.wait_once(&name, tail).await {
                Ok(code) => break code,
                Err(e) => tracing::warn!(container = name, "Warten auf den Bau abgerissen: {e}"),
            }
            tail = "0";
            match self.inspect(geofabrik_area).await? {
                Some(c) if c.status == "running" => tokio::time::sleep(self.docker_pause).await,
                Some(c) => break c.exit_code,
                None => anyhow::bail!("Bau-Container {name} ist verschwunden"),
            }
        };
        anyhow::ensure!(
            exit_code == 0,
            "Bau-Container {name} endete mit Exit-Code {exit_code}"
        );
        Ok(())
    }

    /// Ein `docker wait`; liefert den Exit-Code. Die Ausgabe des Containers geht währenddessen ins
    /// Log des Dienstes, ab den letzten `tail` Zeilen.
    async fn wait_once(&self, name: &str, tail: &str) -> anyhow::Result<i64> {
        let logs = Command::new(&self.docker)
            .args(["logs", "--follow", "--tail", tail, name])
            .kill_on_drop(true)
            .spawn();
        let out = Command::new(&self.docker)
            .args(["wait", name])
            .kill_on_drop(true)
            .output()
            .await?;
        if let Ok(mut logs) = logs {
            let _ = tokio::time::timeout(Duration::from_secs(5), logs.wait()).await;
        }
        anyhow::ensure!(
            out.status.success(),
            "docker wait: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        );
        Ok(String::from_utf8_lossy(&out.stdout).trim().parse()?)
    }

    /// Liest das Ergebnis eines beendeten Baus und baut den Adressindex dazu.
    async fn read_result(&self, geofabrik_area: &str) -> anyhow::Result<BuildArtefakt> {
        let result_dir = self.karten_build_dir.join("out/result");
        // LFH-927: kein blockierendes std::fs/std::process auf der Laufzeit von axum und Cron.
        let area = geofabrik_area.to_string();
        let datei =
            tokio::task::spawn_blocking(move || waehle_artefakt(&result_dir, &area)).await??;
        let sha256 = match lies_sha256_beilage(&datei).await {
            Some(h) => h,
            None => {
                let d = datei.clone();
                tokio::task::spawn_blocking(move || sha256_datei(&d)).await??
            }
        };
        let bounds = lies_bounds(&self.sqlite3, &datei).await?;
        let adressindex = self.baue_adressindex(geofabrik_area).await;
        Ok(BuildArtefakt {
            datei,
            sha256,
            bounds,
            adressindex,
        })
    }

    /// Baut den Offline-Adressindex (LLH-1119) aus dem Region-Extrakt, den `make tiles` in
    /// `out/sources/` hinterlassen hat, nach `out/result/osm.<area>.adressen.sqlite` (räumt
    /// [`raeume_ergebnisse`] mit). Scheitert er, gibt es `None` und eine Warnung: die Karte geht
    /// trotzdem hinaus (D5 in `/mnt/project-files/llh-1022/llh-1119/design.md`).
    async fn baue_adressindex(&self, geofabrik_area: &str) -> Option<PathBuf> {
        let quellen = self.karten_build_dir.join("out/sources");
        let ziel = self
            .karten_build_dir
            .join("out/result")
            .join(format!("osm.{geofabrik_area}{}", ADRESSINDEX_ENDUNG));
        let q = quellen.clone();
        let pbf = match tokio::task::spawn_blocking(move || waehle_region_pbf(&q)).await {
            Ok(Some(p)) => p,
            _ => {
                tracing::warn!(
                    area = geofabrik_area,
                    "kein Region-Extrakt in {} — Adressindex entfällt",
                    quellen.display()
                );
                return None;
            }
        };
        match crate::adressindex::baue_adressindex(&pbf, &ziel).await {
            Ok(n) => {
                tracing::info!(area = geofabrik_area, adressen = n, "Adressindex gebaut");
                Some(ziel)
            }
            Err(e) => {
                tracing::warn!(area = geofabrik_area, "Adressindex nicht gebaut: {e}");
                let _ = tokio::fs::remove_file(&ziel).await;
                None
            }
        }
    }
}

/// Der Region-Extrakt in `out/sources/`: die jüngste `*.osm.pbf` außer `renumbered.osm.pbf`
/// (LFH-200: das Makefile räumt vor jedem Bau die Extrakte, es liegt also genau der aktuelle da);
/// fehlt sie, die umnummerierte Fassung (dieselben Adressen, nur andere Ids).
fn waehle_region_pbf(quellen: &Path) -> Option<PathBuf> {
    let mut kandidaten: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(quellen)
        .ok()?
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            if !name.ends_with(".osm.pbf") {
                return None;
            }
            Some((e.metadata().and_then(|m| m.modified()).ok()?, e.path()))
        })
        .collect();
    kandidaten.sort();
    let ist_umnummeriert = |p: &PathBuf| p.file_name().is_some_and(|n| n == "renumbered.osm.pbf");
    kandidaten
        .iter()
        .rev()
        .find(|(_, p)| !ist_umnummeriert(p))
        .or_else(|| kandidaten.last())
        .map(|(_, p)| p.clone())
}

/// Name des Bau-Containers, muss zu `--name ks-$(AREA)` in `karten-build/Makefile` passen.
fn container_name(geofabrik_area: &str) -> String {
    format!("ks-{geofabrik_area}")
}

/// Namensanfänge, unter denen das Planetiler-Abbild sein Ergebnis ablegt (LLH-2628): bis Oktober
/// 2026 `osm.<area>.<datum>.mbtiles`, das seit LLH-1546 gepinnte Abbild 2026-11-09 schreibt
/// `osm-vector.<area>.<datum>.mbtiles`. Beide zählen, damit ein Wechsel des Abbilds den Bau nicht
/// still wertlos macht. Der Punkt nach der Area trennt `germany` von `germany-nord`.
fn praefixe(geofabrik_area: &str) -> [String; 2] {
    [
        format!("osm.{geofabrik_area}."),
        format!("osm-vector.{geofabrik_area}."),
    ]
}

/// Gehört der Dateiname zu genau dieser Area?
fn gehoert_zur_area(name: &str, praefixe: &[String; 2]) -> bool {
    praefixe.iter().any(|p| name.starts_with(p.as_str()))
}

/// Löscht alle Ergebnisse der Area in `result_dir` (`osm.<area>.*` und `osm-vector.<area>.*`:
/// Karte, `.sha256`, `.versatiles`), fremde Regionen bleiben. Ein fehlendes Verzeichnis ist kein
/// Fehler.
fn raeume_ergebnisse(result_dir: &Path, geofabrik_area: &str) -> std::io::Result<()> {
    let praefixe = praefixe(geofabrik_area);
    let eintraege = match std::fs::read_dir(result_dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    for e in eintraege {
        let e = e?;
        if e.file_name()
            .to_str()
            .is_some_and(|n| gehoert_zur_area(n, &praefixe))
        {
            std::fs::remove_file(e.path())?;
        }
    }
    Ok(())
}

/// Leert `dir`, behält das Verzeichnis selbst. Ein fehlendes Verzeichnis ist kein Fehler.
fn leere_verzeichnis(dir: &Path) -> std::io::Result<()> {
    let eintraege = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    for e in eintraege {
        let p = e?.path();
        if p.is_dir() {
            std::fs::remove_dir_all(&p)?;
        } else {
            std::fs::remove_file(&p)?;
        }
    }
    Ok(())
}

/// Übernimmt die Prüfsumme, die Planetiler wegen `--checksum` neben die Datei schreibt
/// (`<datei>.sha256`, Hash als erstes Wort). Fehlt sie oder ist sie kein sha256, `None`: dann
/// hasht der Aufrufer selbst im Blocking-Pool.
async fn lies_sha256_beilage(datei: &Path) -> Option<String> {
    let text = tokio::fs::read_to_string(super::beilage(datei, ".sha256"))
        .await
        .ok()?;
    let hash = text.split_whitespace().next()?.to_ascii_lowercase();
    (hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit())).then_some(hash)
}

/// Wählt aus `result_dir` die frisch gebaute `.mbtiles` GENAU der gebauten Region. `out/result/`
/// sammelte früher ALLE Alt-Builds (`osm.<area>.<datum>.mbtiles`; seit LFH-927 wird nach jedem Bau
/// geräumt, Altbestände anderer Regionen können aber liegen); die frühere Auswahl „erste osm*.mbtiles
/// im Verzeichnis" nahm eine FS-reihenfolge-abhängige, beliebige Region → es wurde z. B. germany
/// statt der gebauten Region hochgeladen. Hier: exakt die zur `geofabrik_area` passende Datei, bei
/// mehreren Datumsständen die jüngste (dieser Build). Fehlt sie, ist es ein Fehler (statt still
/// eine fremde Region hochzuladen).
fn waehle_artefakt(result_dir: &Path, geofabrik_area: &str) -> anyhow::Result<PathBuf> {
    let praefixe = praefixe(geofabrik_area);
    std::fs::read_dir(result_dir)?
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.file_name()
                .to_str()
                .is_some_and(|n| gehoert_zur_area(n, &praefixe) && n.ends_with(".mbtiles"))
        })
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())
        .map(|e| e.path())
        .ok_or_else(|| {
            anyhow::anyhow!(
                "keine {}*.mbtiles oder {}*.mbtiles in {}",
                praefixe[0],
                praefixe[1],
                result_dir.display()
            )
        })
}

/// sha256 GESTREAMT in festen 64-KiB-Blöcken — die Multi-GB-Datei nie ganz in den RAM.
/// (sha2/digest 0.11 implementiert kein io::Write mehr — daher manuelle Read-Schleife
/// statt std::io::copy, aber identisches Streaming-Verhalten.)
pub(crate) fn sha256_datei(p: &Path) -> anyhow::Result<String> {
    use std::io::Read;
    let mut f = std::fs::File::open(p)?;
    let mut h = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

async fn lies_bounds(sqlite3: &Path, datei: &Path) -> anyhow::Result<Option<(f64, f64, f64, f64)>> {
    let out = Command::new(sqlite3)
        .arg(datei)
        .arg("select value from metadata where name='bounds';")
        .kill_on_drop(true)
        .output()
        .await?;
    let s = String::from_utf8_lossy(&out.stdout);
    let teile: Vec<f64> = s
        .trim()
        .split(',')
        .filter_map(|x| x.trim().parse().ok())
        .collect();
    Ok(match teile.as_slice() {
        [w, s, o, n] => Some((*w, *s, *o, *n)),
        _ => None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn lege_an(dir: &Path, name: &str) {
        let mut f = std::fs::File::create(dir.join(name)).unwrap();
        f.write_all(b"x").unwrap();
    }

    #[test]
    fn waehlt_die_area_datei_nicht_eine_fremde() {
        // out/result sammelt viele Regionen; nur EINE ist die gerade gebaute.
        let dir = tempfile::tempdir().unwrap();
        for n in [
            "osm.bremen.2026-07-05.mbtiles",
            "osm.germany.2026-07-06.mbtiles",
            "osm.nordrhein-westfalen.2026-07-06.mbtiles",
            "osm.saarland.2026-07-05.mbtiles",
        ] {
            lege_an(dir.path(), n);
        }
        let gewaehlt = waehle_artefakt(dir.path(), "nordrhein-westfalen").unwrap();
        assert_eq!(
            gewaehlt.file_name().unwrap().to_str().unwrap(),
            "osm.nordrhein-westfalen.2026-07-06.mbtiles"
        );
        // Der Bug: germany durfte NIE für NRW gewählt werden.
        assert!(!gewaehlt.to_str().unwrap().contains("germany"));
    }

    #[test]
    fn praefix_matcht_nicht_ueber_den_punkt_hinaus() {
        // `germany` darf nicht `germany-nord` einfangen (Trenner `.` nach der Area).
        let dir = tempfile::tempdir().unwrap();
        lege_an(dir.path(), "osm.germany-nord.2026-07-06.mbtiles");
        assert!(waehle_artefakt(dir.path(), "germany").is_err());
    }

    /// LLH-2628: Das Abbild 2026-11-09 schreibt `osm-vector.<area>.<datum>.mbtiles`; ohne diesen
    /// Namen galt seit dem Pin jeder Bau als gescheitert, obwohl die Karte fertig war.
    #[test]
    fn findet_auch_den_namen_des_neuen_abbilds() {
        let dir = tempfile::tempdir().unwrap();
        for n in [
            "osm-vector.germany.2026-12-21.mbtiles",
            "osm-vector.germany.2026-12-21.mbtiles.sha256",
            "osm-vector.germany-nord.2026-12-21.mbtiles",
            "osm-vector.bremen.2026-12-21.mbtiles",
        ] {
            lege_an(dir.path(), n);
        }
        let gewaehlt = waehle_artefakt(dir.path(), "germany").unwrap();
        assert_eq!(
            gewaehlt.file_name().unwrap().to_str().unwrap(),
            "osm-vector.germany.2026-12-21.mbtiles"
        );
        let fehler = waehle_artefakt(dir.path(), "saarland")
            .unwrap_err()
            .to_string();
        assert!(fehler.contains("osm-vector.saarland."), "{fehler}");
    }

    #[test]
    fn raeumt_auch_ergebnisse_des_neuen_abbilds() {
        let dir = tempfile::tempdir().unwrap();
        for n in [
            "osm-vector.bremen.2026-11-22.mbtiles",
            "osm-vector.bremen.2026-11-22.mbtiles.sha256",
            "osm.bremen.2026-10-01.mbtiles",
            "osm-vector.bremen-nord.2026-11-22.mbtiles",
            "osm-vector.germany.2026-11-22.mbtiles",
        ] {
            lege_an(dir.path(), n);
        }
        raeume_ergebnisse(dir.path(), "bremen").unwrap();
        let mut rest: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        rest.sort();
        assert_eq!(
            rest,
            [
                "osm-vector.bremen-nord.2026-11-22.mbtiles",
                "osm-vector.germany.2026-11-22.mbtiles"
            ]
        );
    }

    #[test]
    fn waehlt_juengsten_datumsstand_derselben_region() {
        let dir = tempfile::tempdir().unwrap();
        lege_an(dir.path(), "osm.germany.2026-07-05.mbtiles");
        std::thread::sleep(std::time::Duration::from_millis(10)); // spätere mtime erzwingen
        lege_an(dir.path(), "osm.germany.2026-07-06.mbtiles");
        let gewaehlt = waehle_artefakt(dir.path(), "germany").unwrap();
        assert_eq!(
            gewaehlt.file_name().unwrap().to_str().unwrap(),
            "osm.germany.2026-07-06.mbtiles"
        );
    }

    #[test]
    fn raeumt_alt_staende_der_area_fremde_bleiben() {
        let dir = tempfile::tempdir().unwrap();
        for n in [
            "osm.bremen.2026-04-01.mbtiles",
            "osm.bremen.2026-04-01.mbtiles.sha256",
            "osm.bremen.2026-04-01.versatiles",
            "osm.bremen.2026-07-01.mbtiles",
            "osm.germany.2026-07-06.mbtiles",
            "osm.bremen-nord.2026-07-06.mbtiles",
        ] {
            lege_an(dir.path(), n);
        }
        raeume_ergebnisse(dir.path(), "bremen").unwrap();
        let mut rest: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        rest.sort();
        assert_eq!(
            rest,
            [
                "osm.bremen-nord.2026-07-06.mbtiles",
                "osm.germany.2026-07-06.mbtiles"
            ]
        );
        // Fehlendes Verzeichnis (Erststart) ist kein Fehler.
        raeume_ergebnisse(&dir.path().join("fehlt"), "bremen").unwrap();
    }

    #[test]
    fn leert_tmp_und_behaelt_das_verzeichnis() {
        let dir = tempfile::tempdir().unwrap();
        lege_an(dir.path(), "teil.bin");
        std::fs::create_dir(dir.path().join("unter")).unwrap();
        lege_an(&dir.path().join("unter"), "x");
        leere_verzeichnis(dir.path()).unwrap();
        assert!(dir.path().is_dir());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        leere_verzeichnis(&dir.path().join("fehlt")).unwrap();
    }

    #[tokio::test]
    async fn uebernimmt_die_pruefsumme_aus_der_beilage() {
        let dir = tempfile::tempdir().unwrap();
        let datei = dir.path().join("osm.bremen.2026-07-06.mbtiles");
        lege_an(dir.path(), "osm.bremen.2026-07-06.mbtiles");
        assert_eq!(lies_sha256_beilage(&datei).await, None, "ohne Beilage");
        let hash = "AB".repeat(32);
        std::fs::write(
            super::super::beilage(&datei, ".sha256"),
            format!("{hash}  osm.bremen.2026-07-06.mbtiles\n"),
        )
        .unwrap();
        assert_eq!(
            lies_sha256_beilage(&datei).await,
            Some(hash.to_ascii_lowercase())
        );
        std::fs::write(super::super::beilage(&datei, ".sha256"), "kaputt").unwrap();
        assert_eq!(lies_sha256_beilage(&datei).await, None, "kein sha256");
    }

    #[test]
    fn container_name_passt_zum_makefile() {
        assert_eq!(container_name("bremen"), "ks-bremen");
        let makefile = include_str!("../../../karten-build/Makefile");
        assert!(makefile.contains("--name ks-$(AREA)"));
        assert!(makefile.contains("$(DOCKER) rm -f ks-$(AREA)"));
    }

    #[test]
    fn region_pbf_ist_der_extrakt_nicht_die_umnummerierte_fassung() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(waehle_region_pbf(&dir.path().join("fehlt")), None);
        assert_eq!(waehle_region_pbf(dir.path()), None);
        lege_an(dir.path(), "renumbered.osm.pbf");
        assert_eq!(
            waehle_region_pbf(dir.path()).unwrap().file_name().unwrap(),
            "renumbered.osm.pbf",
            "ohne Extrakt die umnummerierte Fassung"
        );
        std::thread::sleep(std::time::Duration::from_millis(10));
        lege_an(dir.path(), "bremen-latest.osm.pbf");
        lege_an(dir.path(), "water-polygons.zip");
        std::thread::sleep(std::time::Duration::from_millis(10));
        // Jünger, aber die umnummerierte Fassung: der Extrakt gewinnt.
        lege_an(dir.path(), "renumbered.osm.pbf");
        assert_eq!(
            waehle_region_pbf(dir.path()).unwrap().file_name().unwrap(),
            "bremen-latest.osm.pbf"
        );
    }

    #[test]
    fn fehlende_region_ist_fehler_statt_fremder_datei() {
        // make „erfolgreich", aber kein Output für diese Area → Fehler, NICHT eine fremde Region.
        let dir = tempfile::tempdir().unwrap();
        lege_an(dir.path(), "osm.germany.2026-07-06.mbtiles");
        assert!(waehle_artefakt(dir.path(), "bayern").is_err());
    }

    // ── LLH-2769: laufende Container übernehmen ──

    /// Docker- und sqlite3-Attrappe. `inspect` antwortet mit der Datei `zustand`, `wait` mit
    /// `exit`; `run` legt das Ergebnis an wie Planetiler. Jeder Aufruf steht in `aufrufe`.
    struct Attrappe {
        dir: tempfile::TempDir,
        runner: MakeRunner,
    }

    impl Attrappe {
        fn neu() -> Self {
            use std::os::unix::fs::PermissionsExt as _;
            let dir = tempfile::tempdir().unwrap();
            let d = dir.path();
            std::fs::create_dir_all(d.join("out/result")).unwrap();
            std::fs::write(
                d.join("Makefile"),
                include_str!("../../../karten-build/Makefile"),
            )
            .unwrap();
            for (name, inhalt) in [
                (
                    "docker",
                    r#"#!/bin/sh
cd "$(dirname "$0")"
echo "$*" >> aufrufe
case "$1" in
  container)
    if [ -e docker_weg ]; then mv docker_weg docker_war_weg; echo "Cannot connect to the Docker daemon" >&2; exit 1; fi
    cat zustand 2>/dev/null || { echo "Error response from daemon: No such container: x" >&2; exit 1; } ;;
  run) echo x > out/result/osm-vector.bremen.2027-01-01.mbtiles ;;
  wait)
    if [ -e wait_reisst_ab ]; then mv wait_reisst_ab wait_riss_ab; echo "unexpected EOF" >&2; exit 1; fi
    cat exit ;;
  ps) cat namen 2>/dev/null ;;
esac
exit $?
"#,
                ),
                ("sqlite3", "#!/bin/sh\necho 8.4,53.0,9.0,53.6\n"),
            ] {
                std::fs::write(d.join(name), inhalt).unwrap();
                std::fs::set_permissions(d.join(name), std::fs::Permissions::from_mode(0o755))
                    .unwrap();
            }
            std::fs::write(d.join("exit"), "0\n").unwrap();
            let runner = MakeRunner {
                karten_build_dir: d.into(),
                owner: Some("/host/mein out".into()),
                docker: d.join("docker"),
                docker_pause: Duration::ZERO,
                sqlite3: d.join("sqlite3"),
            };
            Self { dir, runner }
        }
        fn schreibe(&self, name: &str, inhalt: &str) {
            std::fs::write(self.dir.path().join(name), inhalt).unwrap();
        }
        fn aufrufe(&self) -> Vec<String> {
            std::fs::read_to_string(self.dir.path().join("aufrufe"))
                .unwrap_or_default()
                .lines()
                .map(String::from)
                .collect()
        }
        fn lege_ergebnis_an(&self) {
            lege_an(
                &self.dir.path().join("out/result"),
                "osm-vector.bremen.2027-01-01.mbtiles",
            );
        }
    }

    fn vor_einer_stunde() -> String {
        (chrono::Utc::now() - chrono::TimeDelta::hours(1)).to_rfc3339()
    }

    #[tokio::test]
    async fn bau_startet_abgekoppelt_und_wartet_auf_den_container() {
        let a = Attrappe::neu();
        let art = a.runner.baue("bremen").await.unwrap();
        assert!(art.datei.ends_with("osm-vector.bremen.2027-01-01.mbtiles"));
        assert_eq!(art.bounds, Some((8.4, 53.0, 9.0, 53.6)));
        let aufrufe = a.aufrufe();
        let start = aufrufe.iter().find(|a| a.starts_with("run")).unwrap();
        assert!(
            start.contains("--label lifeline.karten-service=/host/mein out "),
            "{start}"
        );
        assert!(aufrufe.iter().any(|a| a == "wait ks-bremen"));
    }

    #[tokio::test]
    async fn exit_code_des_containers_ist_der_fehler() {
        let a = Attrappe::neu();
        a.schreibe("exit", "137\n");
        let fehler = a.runner.baue("bremen").await.err().unwrap().to_string();
        assert!(fehler.contains("Exit-Code 137"), "{fehler}");
    }

    #[tokio::test]
    async fn laufender_container_wird_mit_seinem_alter_uebernommen() {
        let a = Attrappe::neu();
        a.schreibe(
            "zustand",
            &format!("running 0 {} /host/mein out\n", vor_einer_stunde()),
        );
        let seit = match a.runner.resumable("bremen").await.unwrap() {
            Some(Resumable::Running(seit)) => seit,
            anders => panic!("läuft noch, war {anders:?}"),
        };
        assert!((3600..3700).contains(&seit.as_secs()), "{seit:?}");
        a.lege_ergebnis_an();
        a.runner.resume("bremen").await.unwrap();
        assert!(
            !a.aufrufe().iter().any(|a| a.starts_with("run")),
            "kein zweiter Container"
        );
    }

    #[tokio::test]
    async fn fertiger_container_wird_nur_mit_ergebnis_uebernommen() {
        let a = Attrappe::neu();
        let zustand = format!("exited 0 {} /host/mein out\n", vor_einer_stunde());
        a.schreibe("zustand", &zustand);
        assert_eq!(
            a.runner.resumable("bremen").await.unwrap(),
            None,
            "Datei fehlt"
        );
        a.lege_ergebnis_an();
        assert_eq!(
            a.runner.resumable("bremen").await.unwrap(),
            Some(Resumable::Finished)
        );
    }

    #[tokio::test]
    async fn alles_andere_wird_neu_gebaut() {
        let a = Attrappe::neu();
        a.lege_ergebnis_an();
        assert_eq!(
            a.runner.resumable("bremen").await.unwrap(),
            None,
            "kein Container"
        );
        let t = vor_einer_stunde();
        for zustand in [
            format!("exited 1 {t} /host/mein out"),
            // Der Dienst endete zwischen Anlegen und Start: Exit-Code 0, aber nie gelaufen.
            "created 0 0001-01-01T00:00:00Z /host/mein out".to_string(),
            format!("running 0 {t} /host/fremd"),
            format!("running 0 {t} "),
        ] {
            a.schreibe("zustand", &zustand);
            assert_eq!(
                a.runner.resumable("bremen").await.unwrap(),
                None,
                "{zustand}"
            );
        }
    }

    /// Ein kurzer Ausfall von Docker ist kein fehlender Container: der laufende Bau bleibt.
    #[tokio::test]
    async fn docker_ausfall_kostet_den_laufenden_bau_nicht() {
        let a = Attrappe::neu();
        a.schreibe(
            "zustand",
            &format!("running 0 {} /host/mein out\n", vor_einer_stunde()),
        );
        a.schreibe("docker_weg", "");
        let stand = a.runner.resumable("bremen").await.unwrap();
        assert!(matches!(stand, Some(Resumable::Running(_))), "{stand:?}");

        // Auch wenn die Verbindung erst beim Warten abreißt.
        a.schreibe("docker_weg", "");
        a.schreibe("wait_reisst_ab", "");
        a.lege_ergebnis_an();
        a.runner.resume("bremen").await.unwrap();
        let wartet = |a: &String| a.starts_with("wait");
        assert_eq!(a.aufrufe().iter().filter(|a| wartet(a)).count(), 2);
    }

    #[tokio::test]
    async fn bau_auf_der_kommandozeile_bleibt_im_vordergrund() {
        let mut a = Attrappe::neu();
        a.runner.owner = None;
        a.runner.baue("bremen").await.unwrap();
        a.runner.cleanup_orphans(None).await;
        let aufrufe = a.aufrufe();
        let start = aufrufe.iter().find(|a| a.starts_with("run")).unwrap();
        assert!(start.contains("--rm"), "{start}");
        assert!(!aufrufe
            .iter()
            .any(|a| a.starts_with("wait") || a.starts_with("ps")));
    }

    #[tokio::test]
    async fn verwaiste_container_gehen_weg_der_unterbrochene_bau_bleibt() {
        let a = Attrappe::neu();
        a.schreibe("namen", "ks-bremen\nks-hessen\n");
        a.lege_ergebnis_an();
        a.runner.cleanup_orphans(Some("bremen")).await;
        let aufrufe = a.aufrufe();
        assert!(aufrufe[0].contains("--filter label=lifeline.karten-service=/host/mein out"));
        assert_eq!(aufrufe[1..], ["rm -f ks-hessen"]);
        assert!(
            waehle_artefakt(&a.dir.path().join("out/result"), "bremen").is_ok(),
            "Dateien bleiben liegen"
        );
    }
}
