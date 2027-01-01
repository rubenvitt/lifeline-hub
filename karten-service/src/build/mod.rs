pub mod make_runner;
pub mod validate;
use crate::jobs::{JobStatus, Registry};
use crate::manifest::{
    adressindex_key, datei_key, published_aus_eintrag, veroeffentliche, PublishedVersion,
};
use crate::regions::Region;
use crate::storage::Storage;
use anyhow::Context as _;
use async_trait::async_trait;
use chrono::NaiveDate;
use karten_katalog::signatur::{
    Signierer, SignierterKatalog, Vertraut, HUELLE_DATEI, HUELLE_HYBRID_DATEI, MANIFEST_DATEI,
};
use karten_katalog::{AdressindexEintrag, OfflineKatalogEintrag};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub struct BuildArtefakt {
    pub datei: PathBuf,
    pub sha256: String,
    pub bounds: Option<(f64, f64, f64, f64)>,
    /// Offline-Adressindex aus demselben Extrakt (LLH-1119); `None`, wenn sein Bau scheiterte.
    pub adressindex: Option<PathBuf>,
}

/// Bau eines früheren Dienstes, den der neue übernehmen kann (LLH-2769).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Resumable {
    /// Der Container läuft seit dieser Zeit.
    Running(Duration),
    /// Der Container endete erfolgreich, sein Ergebnis liegt da.
    Finished,
}

#[async_trait]
pub trait BuildRunner: Send + Sync {
    async fn baue(&self, geofabrik_area: &str) -> anyhow::Result<BuildArtefakt>;
    /// Räumt nach einem gescheiterten oder abgebrochenen Bau auf: Container stoppen,
    /// Teilartefakte löschen (LFH-927). Default: nichts zu tun.
    async fn raeume_ab(&self, _geofabrik_area: &str) {}
    /// Hat ein früherer Dienst für diese Area einen Bau gestartet, der noch läuft oder fertig
    /// daliegt (LLH-2769)? `None` heißt neu bauen; ein Fehler, dass es sich nicht klären ließ.
    async fn resumable(&self, _geofabrik_area: &str) -> anyhow::Result<Option<Resumable>> {
        Ok(None)
    }
    /// Führt den Bau zu Ende, den [`Self::resumable`] gemeldet hat.
    async fn resume(&self, geofabrik_area: &str) -> anyhow::Result<BuildArtefakt> {
        self.baue(geofabrik_area).await
    }
    /// Entfernt beim Start die eigenen Bau-Container, zu denen kein Auftrag mehr gehört; der von
    /// `keep` bleibt. Dateien löscht das nicht.
    async fn cleanup_orphans(&self, _keep: Option<&str>) {}
}

/// Baut, prüft und lädt die Datei einer Region hoch. Die lokale Ergebnisdatei samt Beilagen wird
/// danach in jedem Fall gelöscht — nach dem Upload wird sie nicht mehr gebraucht, nach einem
/// Fehlschlag ist sie unbrauchbar; sonst füllt `out/result/` Quartal für Quartal die Platte
/// (LFH-927). Den Bestand ändert das nicht: der wird erst nach dem Manifest-Upload gesetzt.
///
/// Mit `resumable` führt er den Bau eines früheren Dienstes zu Ende, statt neu zu beginnen
/// (LLH-2769).
pub async fn build_region(
    reg: &Region,
    resumable: Option<Resumable>,
    heute: NaiveDate,
    runner: &dyn BuildRunner,
    storage: &dyn Storage,
    bestand: &[PublishedVersion],
) -> anyhow::Result<Vec<PublishedVersion>> {
    // LFH-927: Ein hängender make-/docker-Lauf darf den einzigen Bauplatz nicht dauerhaft belegen.
    // Die Frist gilt nur für den Bau: Läuft sie ab, wird der Future verworfen (make stirbt über
    // `kill_on_drop`). Den Upload deckt sie bewusst nicht ab — ein mitten im Multipart-Upload
    // verworfener Future hinterließe einen unvollständigen Upload im Bucket; der Upload hat die
    // Zeitschranken des object_store-Clients.
    // Ein übernommener Bau hat einen Teil der Frist schon verbraucht, sonst verlängerte jeder
    // Neustart sie.
    let frist = reg.max_dauer();
    let bau = match resumable {
        Some(r) => {
            tracing::info!(slug = reg.slug, stand = ?r, "Bau übernommen");
            let verbraucht = match r {
                Resumable::Running(seit) => seit,
                Resumable::Finished => Duration::ZERO,
            };
            let rest = frist.saturating_sub(verbraucht);
            tokio::time::timeout(rest, runner.resume(reg.geofabrik_area)).await
        }
        None => tokio::time::timeout(frist, runner.baue(reg.geofabrik_area)).await,
    };
    let art = bau.map_err(|_| {
        anyhow::anyhow!(
            "Zeitüberschreitung: Bau länger als {} h",
            frist.as_secs() / 3600
        )
    })??;
    let ergebnis = lade_hoch(reg, heute, &art, storage, bestand).await;
    entferne_artefakt(&art.datei).await;
    if let Some(index) = &art.adressindex {
        entferne_datei(index).await;
    }
    ergebnis
}

async fn lade_hoch(
    reg: &Region,
    heute: NaiveDate,
    art: &BuildArtefakt,
    storage: &dyn Storage,
    bestand: &[PublishedVersion],
) -> anyhow::Result<Vec<PublishedVersion>> {
    let erwartet = validate::erwartete_box(reg.region)
        .ok_or_else(|| anyhow::anyhow!("keine Erwartungs-Box für {}", reg.region))?;
    if !validate::bounds_passen(art.bounds, erwartet) {
        anyhow::bail!(
            "Falschregion: bounds {:?} passen nicht zu {}",
            art.bounds,
            reg.region
        );
    }
    let key = datei_key(reg.slug, heute);
    let groesse = tokio::fs::metadata(&art.datei).await?.len() as i64;
    storage.put_datei(&key, &art.datei).await?; // gestreamt, nie in den RAM
    let mut out: Vec<PublishedVersion> = bestand
        .iter()
        .filter(|v| v.slug != reg.slug)
        .cloned()
        .collect();
    // LLH-1119 (D5): Der Adressindex geht nach der Karte hoch; scheitert er, erscheint die Region
    // ohne Index im Manifest, die Karte wird trotzdem veröffentlicht.
    let adressindex = match &art.adressindex {
        Some(datei) => match lade_adressindex_hoch(reg, heute, datei, storage).await {
            Ok(e) => Some(e),
            Err(e) => {
                tracing::warn!(slug = reg.slug, "Adressindex nicht veröffentlicht: {e}");
                None
            }
        },
        None => None,
    };
    out.push(PublishedVersion {
        slug: reg.slug.into(),
        url: storage.public_url(&key),
        groesse,
        sha256: art.sha256.clone(),
        adressindex,
    });
    Ok(out)
}

async fn lade_adressindex_hoch(
    reg: &Region,
    heute: NaiveDate,
    datei: &Path,
    storage: &dyn Storage,
) -> anyhow::Result<AdressindexEintrag> {
    let key = adressindex_key(reg.slug, heute);
    let groesse = tokio::fs::metadata(datei).await?.len() as i64;
    let d = datei.to_path_buf();
    let sha256 = tokio::task::spawn_blocking(move || make_runner::sha256_datei(&d)).await??;
    storage.put_datei(&key, datei).await?;
    Ok(AdressindexEintrag {
        url: storage.public_url(&key),
        groesse,
        sha256,
    })
}

/// Löscht die Ergebnisdatei und ihre Beilagen (`.sha256` aus `--checksum`, die ungenutzte
/// `.versatiles`). Fehlt eine, ist das kein Fehler.
async fn entferne_artefakt(datei: &Path) {
    let mut pfade = vec![datei.to_path_buf(), beilage(datei, ".sha256")];
    let versatiles = datei.with_extension("versatiles");
    pfade.push(beilage(&versatiles, ".sha256"));
    pfade.push(versatiles);
    for p in pfade {
        entferne_datei(&p).await;
    }
}

async fn entferne_datei(p: &Path) {
    match tokio::fs::remove_file(p).await {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => tracing::warn!(pfad = %p.display(), "Ergebnisdatei nicht gelöscht: {e}"),
    }
}

/// `<datei><endung>`, etwa `osm.bayern.2026-07-06.mbtiles.sha256`.
pub(crate) fn beilage(datei: &Path, endung: &str) -> PathBuf {
    let mut s = datei.as_os_str().to_owned();
    s.push(endung);
    PathBuf::from(s)
}

/// Fährt einen kompletten Build-Job: Status-FSM Building→Publishing→Done/Failed. Der geteilte
/// `bestand` (alle publizierten Regionen) wird erst NACH erfolgreichem Manifest-Upload
/// aktualisiert — bei jedem Fehlerzweig bleibt der Vorbestand unangetastet (atomarer Publish).
/// Mit `signierer` liegt neben dem Manifest die signierte Hülle (LLH-2203).
pub async fn fahre_build(
    reg: &Region,
    job_id: u64,
    registry: &Registry,
    runner: Arc<dyn BuildRunner>,
    storage: Arc<dyn Storage>,
    bestand: Arc<Mutex<Vec<PublishedVersion>>>,
    signierer: Option<Arc<Signierer>>,
) {
    let interrupted = registry.is_interrupted(job_id);
    registry.set_status(job_id, JobStatus::Building);
    let heute = chrono::Utc::now().date_naive();
    let snapshot = bestand.lock().unwrap().clone();
    let resumable = if interrupted {
        runner.resumable(reg.geofabrik_area).await
    } else {
        Ok(None)
    };
    if let Ok(Some(Resumable::Running(_))) = resumable {
        // Der Bau kommt voran, der Neustart zählt nicht als Abbruch im Kreis.
        registry.reset_interruptions(job_id);
    }
    let gebaut = match resumable {
        Ok(r) => build_region(reg, r, heute, runner.as_ref(), storage.as_ref(), &snapshot).await,
        Err(e) => Err(e),
    };
    match gebaut {
        Ok(neu) => {
            registry.set_status(job_id, JobStatus::Publishing);
            match veroeffentliche(storage.as_ref(), &neu, signierer.as_deref()).await {
                Ok(()) => {
                    *bestand.lock().unwrap() = neu;
                    registry.set_status(job_id, JobStatus::Done);
                }
                Err(e) => registry.set_status(job_id, JobStatus::Failed(format!("{e:#}"))),
            }
        }
        Err(e) => registry.set_status(job_id, JobStatus::Failed(e.to_string())),
    }
    // Der Runner räumt Container und Teilartefakte ab, nach einem Fehlschlag oder einer
    // Zeitüberschreitung (LFH-927) wie nach dem Veröffentlichen. Erst nach dem Status (LLH-2769):
    // endet der Dienst dazwischen, ist der Container verwaist und geht beim nächsten Start weg;
    // andersherum begänne ein fertiger Bau von vorn. Der Aufrufer gibt den Guard danach frei.
    runner.raeume_ab(reg.geofabrik_area).await;
}

/// Beim Start: den aktuellen Manifest-Stand aus dem Storage laden, damit ein einzelner Rebuild
/// nicht die anderen Regionen aus dem Manifest wirft. Nur ein fehlendes Objekt (`Ok(None)`,
/// legitimer Erststart ohne Manifest) liefert einen leeren Bestand — ein Storage-Lesefehler
/// oder ein korruptes Manifest wird propagiert statt still als "kein Manifest" behandelt zu
/// werden, sonst würde ein transienter Lesefehler den nächsten Build dazu bringen, alle
/// anderen Regionen aus dem publizierten Manifest zu werfen.
///
/// Mit `signierer` (LLH-2203, ADR-0194) gilt die signierte Hülle: ihr Bestand, geprüft gegen den
/// eigenen Schlüssel. Sonst signierte der nächste Bau, was ein Schreiber des Buckets ins alte
/// Manifest gelegt hat. Eine Hülle mit anderem Schlüssel oder falscher Signatur bricht den Start
/// ab (Schlüsselwechsel: Hülle im Bucket löschen, Runbook). Fehlt die Hülle, ist das der erste
/// Start mit Schlüssel: der Bestand kommt einmalig aus dem alten Manifest, und die Hülle wird
/// sofort geschrieben.
pub async fn seed_bestand(
    storage: &dyn Storage,
    signierer: Option<&Signierer>,
) -> anyhow::Result<Vec<PublishedVersion>> {
    let Some(s) = signierer else {
        return seed_aus_altem_manifest(storage).await;
    };
    match storage.get_bytes(HUELLE_DATEI).await {
        Ok(Some(js)) => {
            let huelle: SignierterKatalog = serde_json::from_slice(&js)
                .map_err(|e| anyhow::anyhow!("Signierte Hülle nicht lesbar: {e}"))?;
            let eintraege = huelle
                .pruefe(&[Vertraut::Ed25519(s.oeffentlich())])
                .map_err(|e| {
                    anyhow::anyhow!(
                    "Signierte Hülle {HUELLE_DATEI} nicht mit dem eigenen Schlüssel geprüft ({e}). \
                     Nach einem Schlüsselwechsel die Hülle im Bucket löschen."
                )
                })?;
            let bestand: Vec<_> = eintraege.iter().filter_map(published_aus_eintrag).collect();
            // LLH-2655: ein neu dazugekommener ML-DSA-Schlüssel schreibt die hybride Hülle sofort,
            // nicht erst mit dem nächsten Bau (sonst fänden Hubs mit dem Paar bis dahin nichts).
            if s.geheim_text_pq().is_some()
                && !bestand.is_empty()
                && storage
                    .get_bytes(HUELLE_HYBRID_DATEI)
                    .await
                    .context("Lesefehler der hybriden Hülle beim Seed des Bestands")?
                    .is_none()
            {
                veroeffentliche(storage, &bestand, Some(s)).await?;
                tracing::info!(
                    regionen = bestand.len(),
                    "Hybride Hülle erstmals aus der signierten Hülle geschrieben"
                );
            }
            Ok(bestand)
        }
        Ok(None) => {
            let bestand = seed_aus_altem_manifest(storage).await?;
            if !bestand.is_empty() {
                veroeffentliche(storage, &bestand, Some(s)).await?;
                tracing::info!(
                    regionen = bestand.len(),
                    "Signierte Hülle erstmals aus dem bestehenden Manifest geschrieben"
                );
            }
            Ok(bestand)
        }
        Err(e) => Err(e.context("Lesefehler der signierten Hülle beim Seed des Bestands")),
    }
}

async fn seed_aus_altem_manifest(storage: &dyn Storage) -> anyhow::Result<Vec<PublishedVersion>> {
    let js = match storage.get_bytes(MANIFEST_DATEI).await {
        Ok(Some(js)) => js,
        Ok(None) => return Ok(vec![]),
        Err(e) => return Err(e.context("Manifest-Lesefehler beim Seed des Bestands")),
    };
    let eintraege: Vec<OfflineKatalogEintrag> = serde_json::from_slice(&js)
        .map_err(|e| anyhow::anyhow!("Manifest-Parse-Fehler beim Seed des Bestands: {e}"))?;
    Ok(eintraege.iter().filter_map(published_aus_eintrag).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{regions, storage::FakeStorage};
    use std::io::Write;

    fn tempdatei(bytes: &[u8]) -> tempfile::NamedTempFile {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        f.write_all(bytes).unwrap();
        f
    }
    struct OkRunner(std::path::PathBuf);
    #[async_trait::async_trait]
    impl BuildRunner for OkRunner {
        async fn baue(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
            Ok(BuildArtefakt {
                datei: self.0.clone(),
                sha256: "a".repeat(64),
                bounds: Some((8.9, 47.2, 13.9, 50.6)),
                adressindex: None,
            })
        }
    }
    struct FalschRunner(std::path::PathBuf);
    #[async_trait::async_trait]
    impl BuildRunner for FalschRunner {
        async fn baue(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
            // Abweichung vom Brief: (5.8,47.2,15.1,55.1) ist die DE-weite Box, die
            // erwartete_box("DE-BY") wegen der spec-gewollt groben DE-*-Fallback-Zuordnung
            // (progress.md Task 5+6) selbst zurückgibt — bounds_passen hätte das nie erkannt.
            // Stattdessen: Bounds eines Nachbarlands (AT), das eindeutig außerhalb der
            // DE-Box liegt und so die Falschregion-Erkennung real auslöst.
            Ok(BuildArtefakt {
                datei: self.0.clone(),
                sha256: "a".repeat(64),
                bounds: Some((9.5, 46.3, 17.2, 49.1)),
                adressindex: None,
            })
        }
    }
    #[tokio::test]
    async fn build_region_laedt_hoch_und_pinnt() {
        let f = tempdatei(&[9; 10]);
        let s = FakeStorage::neu("https://cdn.example/maps");
        let d = chrono::NaiveDate::from_ymd_opt(2026, 7, 5).unwrap();
        let by = regions::finde("bayern").unwrap();
        let neu = build_region(by, None, d, &OkRunner(f.path().into()), &s, &[])
            .await
            .unwrap();
        let v = neu.iter().find(|v| v.slug == "bayern").unwrap();
        assert_eq!(
            v.url,
            "https://cdn.example/maps/bayern.20260705.shortbread.mbtiles"
        );
        assert_eq!(v.groesse, 10);
        assert!(s.inhalt("bayern.20260705.shortbread.mbtiles").is_some());
    }
    /// Legt wie Planetiler eine Ergebnisdatei samt Beilagen in `dir` an.
    struct DateiRunner {
        dir: std::path::PathBuf,
        bounds: (f64, f64, f64, f64),
    }
    #[async_trait::async_trait]
    impl BuildRunner for DateiRunner {
        async fn baue(&self, a: &str) -> anyhow::Result<BuildArtefakt> {
            let datei = self.dir.join(format!("osm.{a}.2026-07-05.mbtiles"));
            std::fs::write(&datei, [9; 10])?;
            std::fs::write(beilage(&datei, ".sha256"), "a".repeat(64))?;
            std::fs::write(datei.with_extension("versatiles"), [1])?;
            Ok(BuildArtefakt {
                datei,
                sha256: "a".repeat(64),
                bounds: Some(self.bounds),
                adressindex: None,
            })
        }
    }
    fn dateien(dir: &std::path::Path) -> Vec<String> {
        std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect()
    }
    #[tokio::test]
    async fn ergebnisdateien_sind_nach_upload_weg() {
        let dir = tempfile::tempdir().unwrap();
        let runner = DateiRunner {
            dir: dir.path().into(),
            bounds: (8.9, 47.2, 13.9, 50.6),
        };
        let s = FakeStorage::neu("https://cdn.example/maps");
        let d = chrono::NaiveDate::from_ymd_opt(2026, 7, 5).unwrap();
        let by = regions::finde("bayern").unwrap();
        build_region(by, None, d, &runner, &s, &[]).await.unwrap();
        assert!(s.inhalt("bayern.20260705.shortbread.mbtiles").is_some());
        assert_eq!(dateien(dir.path()), Vec::<String>::new());
    }
    #[tokio::test]
    async fn ergebnisdateien_sind_nach_fehlschlag_weg() {
        let dir = tempfile::tempdir().unwrap();
        // Bounds von AT: Falschregion für Bayern, wie im FalschRunner.
        let runner = DateiRunner {
            dir: dir.path().into(),
            bounds: (9.5, 46.3, 17.2, 49.1),
        };
        let s = FakeStorage::neu("https://cdn.example/maps");
        let d = chrono::NaiveDate::from_ymd_opt(2026, 7, 5).unwrap();
        let by = regions::finde("bayern").unwrap();
        assert!(build_region(by, None, d, &runner, &s, &[]).await.is_err());
        assert_eq!(dateien(dir.path()), Vec::<String>::new());
    }
    /// LLH-1119: Der Adressindex geht neben der Karte hoch und steht mit Größe und Prüfsumme im
    /// Bestand; danach ist er lokal weg.
    #[tokio::test]
    async fn adressindex_geht_mit_hoch() {
        let dir = tempfile::tempdir().unwrap();
        let karte = dir.path().join("osm.bayern.2026-07-05.mbtiles");
        std::fs::write(&karte, [9; 10]).unwrap();
        let index = dir.path().join("osm.bayern.adressen.sqlite");
        std::fs::write(&index, b"abc").unwrap();
        struct MitIndex(std::path::PathBuf, std::path::PathBuf);
        #[async_trait::async_trait]
        impl BuildRunner for MitIndex {
            async fn baue(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
                Ok(BuildArtefakt {
                    datei: self.0.clone(),
                    sha256: "a".repeat(64),
                    bounds: Some((8.9, 47.2, 13.9, 50.6)),
                    adressindex: Some(self.1.clone()),
                })
            }
        }
        let s = FakeStorage::neu("https://cdn.example/maps");
        let d = chrono::NaiveDate::from_ymd_opt(2026, 7, 5).unwrap();
        let by = regions::finde("bayern").unwrap();
        let neu = build_region(by, None, d, &MitIndex(karte, index), &s, &[])
            .await
            .unwrap();
        let v = neu.iter().find(|v| v.slug == "bayern").unwrap();
        let a = v.adressindex.as_ref().expect("Adressindex im Bestand");
        assert_eq!(
            a.url,
            "https://cdn.example/maps/bayern.20260705.adressen.sqlite"
        );
        assert_eq!(a.groesse, 3);
        // sha256("abc")
        assert_eq!(
            a.sha256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            s.inhalt("bayern.20260705.adressen.sqlite").as_deref(),
            Some(&b"abc"[..])
        );
        assert_eq!(dateien(dir.path()), Vec::<String>::new());
    }

    /// LLH-1119 (D5): Ein unbrauchbarer Index hält die Karte nicht auf.
    #[tokio::test]
    async fn fehlender_adressindex_haelt_die_karte_nicht_auf() {
        let f = tempdatei(&[9; 10]);
        struct KaputterIndex(std::path::PathBuf);
        #[async_trait::async_trait]
        impl BuildRunner for KaputterIndex {
            async fn baue(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
                Ok(BuildArtefakt {
                    datei: self.0.clone(),
                    sha256: "a".repeat(64),
                    bounds: Some((8.9, 47.2, 13.9, 50.6)),
                    adressindex: Some("/gibt/es/nicht.adressen.sqlite".into()),
                })
            }
        }
        let s = FakeStorage::neu("https://cdn.example/maps");
        let d = chrono::NaiveDate::from_ymd_opt(2026, 7, 5).unwrap();
        let by = regions::finde("bayern").unwrap();
        let neu = build_region(by, None, d, &KaputterIndex(f.path().into()), &s, &[])
            .await
            .unwrap();
        let v = neu.iter().find(|v| v.slug == "bayern").unwrap();
        assert!(v.adressindex.is_none());
        assert!(s.inhalt("bayern.20260705.shortbread.mbtiles").is_some());
    }

    #[tokio::test]
    async fn falschregion_bricht_ab_ohne_upload() {
        let f = tempdatei(&[9; 10]);
        let s = FakeStorage::neu("https://cdn.example/maps");
        let d = chrono::NaiveDate::from_ymd_opt(2026, 7, 5).unwrap();
        let by = regions::finde("bayern").unwrap();
        assert!(
            build_region(by, None, d, &FalschRunner(f.path().into()), &s, &[])
                .await
                .is_err()
        );
        assert!(s.inhalt("bayern.20260705.shortbread.mbtiles").is_none());
    }
}

#[cfg(test)]
mod fahrt_tests {
    use super::*;
    use crate::{jobs::Registry, manifest::PublishedVersion, regions, storage::FakeStorage};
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
    #[tokio::test]
    async fn fahrt_done_und_seed_bewahrt_andere_regionen() {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        f.write_all(&[7; 5]).unwrap();
        let s = Arc::new(FakeStorage::neu("https://cdn.example/maps"));
        // Vorbestand: germany bereits publiziert
        let bestand = Arc::new(Mutex::new(vec![PublishedVersion {
            slug: "germany".into(),
            url: "https://cdn.example/maps/germany.20260101.shortbread.mbtiles".into(),
            groesse: 3,
            sha256: "d".repeat(64),
            adressindex: None,
        }]));
        let id = {
            let r = Registry::neu(4);
            let id = r.enqueue("bayern").unwrap();
            fahre_build(
                regions::finde("bayern").unwrap(),
                id,
                &r,
                Arc::new(OkRunner(f.path().into())),
                s.clone(),
                bestand.clone(),
                None,
            )
            .await;
            assert!(matches!(
                r.get(id).unwrap().status,
                crate::jobs::JobStatus::Done
            ));
            id
        };
        let _ = id;
        // Manifest enthält BEIDE Regionen (germany bewahrt + bayern neu)
        let m: Vec<karten_katalog::OfflineKatalogEintrag> =
            serde_json::from_slice(&s.inhalt("offline-katalog-manifest.json").unwrap()).unwrap();
        assert!(m.iter().any(|e| e.name == "Deutschland (Shortbread)"));
        assert!(m.iter().any(|e| e.name == "Bayern"));
        // seed_bestand liest das Manifest zurück (2 Einträge)
        assert_eq!(seed_bestand(s.as_ref(), None).await.unwrap().len(), 2);
        // Ohne Schlüssel keine Hülle.
        assert!(s.inhalt(HUELLE_DATEI).is_none());
    }

    fn signierer() -> Arc<Signierer> {
        Arc::new(Signierer::aus_bytes([9; 32]))
    }

    /// LLH-2203: mit Schlüssel schreibt ein Bau die Hülle neben das alte Manifest, und beide
    /// tragen denselben Stand.
    #[tokio::test]
    async fn fahrt_mit_schluessel_schreibt_signierte_huelle() {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        f.write_all(&[7; 5]).unwrap();
        let s = Arc::new(FakeStorage::neu("https://cdn.example/maps"));
        let bestand = Arc::new(Mutex::new(Vec::<PublishedVersion>::new()));
        let sig = signierer();
        let r = Registry::neu(4);
        let id = r.enqueue("bayern").unwrap();
        fahre_build(
            regions::finde("bayern").unwrap(),
            id,
            &r,
            Arc::new(OkRunner(f.path().into())),
            s.clone(),
            bestand.clone(),
            Some(sig.clone()),
        )
        .await;
        assert!(matches!(r.get(id).unwrap().status, JobStatus::Done));
        let huelle: SignierterKatalog =
            serde_json::from_slice(&s.inhalt(HUELLE_DATEI).unwrap()).unwrap();
        let geprueft = huelle.pruefe(&[sig.vertraut()]).unwrap();
        assert_eq!(geprueft.len(), 1);
        assert_eq!(
            huelle.manifest.as_bytes(),
            s.inhalt(MANIFEST_DATEI).unwrap().as_slice(),
            "Hülle und altes Manifest tragen dieselben Bytes"
        );
        // Der nächste Start liest den Bestand aus der Hülle.
        assert_eq!(seed_bestand(s.as_ref(), Some(&sig)).await.unwrap().len(), 1);
    }

    fn version(slug: &str, sha: char) -> PublishedVersion {
        PublishedVersion {
            slug: slug.into(),
            url: format!("https://cdn.example/maps/{slug}.20260101.shortbread.mbtiles"),
            groesse: 3,
            sha256: sha.to_string().repeat(64),
            adressindex: None,
        }
    }

    /// Erster Start mit Schlüssel: Bestand aus dem alten Manifest, Hülle sofort geschrieben.
    #[tokio::test]
    async fn erster_start_mit_schluessel_schreibt_die_huelle() {
        let s = FakeStorage::neu("https://cdn.example/maps");
        veroeffentliche(&s, &[version("germany", 'd')], None)
            .await
            .unwrap();
        let sig = signierer();
        assert_eq!(seed_bestand(&s, Some(&sig)).await.unwrap().len(), 1);
        let huelle: SignierterKatalog =
            serde_json::from_slice(&s.inhalt(HUELLE_DATEI).unwrap()).unwrap();
        assert_eq!(huelle.pruefe(&[sig.vertraut()]).unwrap().len(), 1);
    }

    /// LLH-2655: mit ML-DSA schreibt ein Bau die hybride Hülle neben beide älteren Formate, und
    /// ein Start mit neu dazugekommenem ML-DSA-Schlüssel holt sie sofort nach.
    #[tokio::test]
    async fn hybrider_signierer_schreibt_die_hybride_huelle() {
        let s = FakeStorage::neu("https://cdn.example/maps");
        veroeffentliche(&s, &[version("germany", 'd')], Some(&signierer()))
            .await
            .unwrap();
        assert!(s.inhalt(HUELLE_HYBRID_DATEI).is_none());
        let sig = Signierer::aus_bytes([9; 32]).mit_pq([7; 32]);
        assert_eq!(seed_bestand(&s, Some(&sig)).await.unwrap().len(), 1);
        let hybrid: SignierterKatalog =
            serde_json::from_slice(&s.inhalt(HUELLE_HYBRID_DATEI).unwrap()).unwrap();
        assert_eq!(hybrid.pruefe(&[sig.vertraut()]).unwrap().len(), 1);
        let alt: SignierterKatalog =
            serde_json::from_slice(&s.inhalt(HUELLE_DATEI).unwrap()).unwrap();
        assert_eq!(hybrid.manifest, alt.manifest);
        assert_eq!(
            alt.pruefe(&[Vertraut::Ed25519(sig.oeffentlich())])
                .unwrap()
                .len(),
            1
        );
    }

    /// Liegt eine Hülle vor, zählt ein danach verändertes altes Manifest nicht: der Bestand kommt
    /// aus der Hülle, der nächste Bau signiert die fremde Region also nicht mit.
    #[tokio::test]
    async fn seed_mit_schluessel_ignoriert_ein_veraendertes_altes_manifest() {
        let s = FakeStorage::neu("https://cdn.example/maps");
        let sig = signierer();
        veroeffentliche(&s, &[version("germany", 'd')], Some(&sig))
            .await
            .unwrap();
        // Ein Schreiber des Buckets ändert das alte Manifest.
        let boese = serde_json::to_vec(&crate::manifest::baue_manifest(&[
            version("germany", 'e'),
            version("bayern", 'f'),
        ]))
        .unwrap();
        s.put_bytes(MANIFEST_DATEI, boese).await.unwrap();
        let bestand = seed_bestand(&s, Some(&sig)).await.unwrap();
        assert_eq!(bestand.len(), 1);
        assert_eq!(bestand[0].sha256, "d".repeat(64));
    }

    /// Eine Hülle mit fremdem Schlüssel hält den Start an, statt still aufs alte Manifest
    /// zurückzufallen.
    #[tokio::test]
    async fn seed_mit_fremder_huelle_scheitert() {
        let s = FakeStorage::neu("https://cdn.example/maps");
        let fremd = Signierer::aus_bytes([1; 32]);
        veroeffentliche(&s, &[version("germany", 'd')], Some(&fremd))
            .await
            .unwrap();
        let fehler = seed_bestand(&s, Some(&signierer()))
            .await
            .err()
            .expect("Start scheitert");
        assert!(
            format!("{fehler:#}").contains("Schlüsselwechsel"),
            "{fehler:#}"
        );
    }

    /// Bau, der nie fertig wird (hängender Download, hängender Docker-Daemon).
    #[derive(Default)]
    struct HaengtRunner {
        abgeraeumt: std::sync::Mutex<Vec<String>>,
    }
    #[async_trait::async_trait]
    impl BuildRunner for HaengtRunner {
        async fn baue(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
            std::future::pending().await
        }
        async fn raeume_ab(&self, a: &str) {
            self.abgeraeumt.lock().unwrap().push(a.into());
        }
    }
    #[tokio::test(start_paused = true)]
    async fn frist_beendet_haengenden_bau_ohne_bestand_zu_aendern() {
        let s = Arc::new(FakeStorage::neu("https://cdn.example/maps"));
        let bestand = Arc::new(Mutex::new(Vec::<PublishedVersion>::new()));
        let runner = Arc::new(HaengtRunner::default());
        let r = Registry::neu(4);
        let id = r.enqueue("bayern").unwrap();
        let frist = regions::finde("bayern").unwrap().max_dauer();
        let start = tokio::time::Instant::now();
        // Äußere Grenze, damit ein Bau ohne Frist den Test rot macht statt ihn hängen zu lassen.
        tokio::time::timeout(
            frist * 2,
            fahre_build(
                regions::finde("bayern").unwrap(),
                id,
                &r,
                runner.clone(),
                s.clone(),
                bestand.clone(),
                None,
            ),
        )
        .await
        .expect("fahre_build endet an der Frist der Region");
        match r.get(id).unwrap().status {
            crate::jobs::JobStatus::Failed(f) => {
                assert!(f.starts_with("Zeitüberschreitung"), "{f}")
            }
            anders => panic!("erwartet Failed, war {anders:?}"),
        }
        assert_eq!(
            start.elapsed(),
            regions::finde("bayern").unwrap().max_dauer()
        );
        assert_eq!(*runner.abgeraeumt.lock().unwrap(), ["bayern"]);
        assert!(bestand.lock().unwrap().is_empty());
        assert!(s.inhalt("offline-katalog-manifest.json").is_none());
    }

    /// LLH-2769: Ein Neustart verlängert die Frist nicht, sie zählt ab Start des Containers.
    #[tokio::test(start_paused = true)]
    async fn uebernommener_bau_behaelt_seine_frist() {
        struct Uebernommen;
        #[async_trait::async_trait]
        impl BuildRunner for Uebernommen {
            async fn baue(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
                panic!("wird übernommen, nicht neu gebaut")
            }
            async fn resume(&self, _a: &str) -> anyhow::Result<BuildArtefakt> {
                std::future::pending().await
            }
        }
        let by = regions::finde("bayern").unwrap();
        let stunden = |n: u64| Duration::from_secs(n * 3600);
        let start = tokio::time::Instant::now();
        let ergebnis = build_region(
            by,
            Some(Resumable::Running(stunden(5))),
            chrono::NaiveDate::from_ymd_opt(2027, 1, 1).unwrap(),
            &Uebernommen,
            &FakeStorage::neu("https://cdn.example/maps"),
            &[],
        )
        .await;
        assert!(ergebnis.is_err());
        assert_eq!(start.elapsed(), by.max_dauer() - stunden(5));
    }

    #[tokio::test]
    async fn seed_bestand_ohne_manifest_liefert_leeren_bestand_kein_fehler() {
        // Erststart: Storage kennt "offline-katalog-manifest.json" nicht (Ok(None)) — das ist
        // ein legitimer Zustand, kein Fehler, also Ok(vec![]) statt Err.
        let s = FakeStorage::neu("https://cdn.example/maps");
        assert!(seed_bestand(&s, None).await.unwrap().is_empty());
        // Auch mit Schlüssel: ohne Manifest keine Hülle.
        assert!(seed_bestand(&s, Some(&signierer()))
            .await
            .unwrap()
            .is_empty());
        assert!(s.inhalt(HUELLE_DATEI).is_none());
    }

    #[tokio::test]
    async fn seed_bestand_bei_korruptem_manifest_scheitert_statt_leer_zu_wipen() {
        // Vorhandenes, aber kaputtes Manifest (z.B. durch einen halb geschriebenen Upload)
        // darf NICHT wie "kein Manifest" behandelt werden — sonst würde ein Folge-Build den
        // publizierten Katalog auf die eine neu gebaute Region reduzieren.
        let s = FakeStorage::neu("https://cdn.example/maps");
        s.put_bytes("offline-katalog-manifest.json", b"{ not json".to_vec())
            .await
            .unwrap();
        assert!(seed_bestand(&s, None).await.is_err());
    }
}
