use clap::Parser;
use karten_katalog::signatur::{self, Signierer};
use karten_service::{
    api, build,
    config::{Command, ServiceConfig},
    jobs::{JobStatus, Registry},
    regions, scheduler,
    storage::{s3::S3Storage, Storage},
    worker,
};
use std::sync::{Arc, Mutex};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cfg = ServiceConfig::parse();
    // Log wie bisher; Traces nur mit `OTEL_EXPORTER_OTLP_ENDPOINT` (LLH-2522). Der Wächter
    // schickt offene Spans beim Ende von `main`.
    let _telemetrie = lifeline_telemetry::init(
        &lifeline_telemetry::Settings {
            otlp_endpoint: cfg.otel_exporter_otlp_endpoint.clone(),
            service_name: cfg.otel_service_name.clone(),
            log_format: cfg.log_format,
            span_targets: &["karten_service"],
        },
        std::io::stdout,
    );
    // Braucht weder Storage noch Manifest — vor deren Aufbau.
    if let Command::Adressindex { pbf, out } = &cfg.command {
        let n = karten_service::adressindex::baue_adressindex(pbf, out).await?;
        tracing::info!(adressen = n, ziel = %out.display(), "Adressindex gebaut");
        return Ok(());
    }
    match &cfg.command {
        Command::SchluesselErzeugen { nur_pq } => {
            return schluessel_erzeugen(nur_pq.then_some(cfg.manifest_schluessel.as_str()));
        }
        Command::ManifestPruefen { datei, schluessel } => {
            return manifest_pruefen(datei, schluessel.as_deref());
        }
        _ => {}
    }
    let signierer = signierer_aus(&cfg.manifest_schluessel, &cfg.manifest_schluessel_pq)?;

    let storage: Arc<dyn Storage> = Arc::new(S3Storage::neu(&cfg.storage_bucket, &cfg.base_url)?);
    let runner: Arc<dyn build::BuildRunner> = Arc::new(build::make_runner::MakeRunner::new(
        cfg.karten_build_dir.clone(),
        match &cfg.command {
            Command::Serve => "serve",
            _ => "build",
        },
    ));
    // Nur der Dienst merkt sich seine Aufträge (LLH-2769); `build` arbeitet seine Liste ab und endet.
    let registry = match &cfg.command {
        Command::Serve => Registry::open(
            scheduler::offene_cap(),
            &cfg.karten_build_dir.join("out/auftraege.json"),
        ),
        _ => Registry::neu(scheduler::offene_cap()),
    };
    // Seed gilt für BEIDE Modi (serve UND build) — ein einzelner `build --slug` darf den
    // Vorbestand der übrigen Regionen im Manifest nicht durch einen leeren Bestand ersetzen.
    // Ein Storage-Lesefehler oder korruptes Manifest propagiert per `?` und bricht ab, statt
    // (durch einen fälschlich leeren Bestand) den Katalog beim nächsten Build zu wipen.
    let bestand = Arc::new(Mutex::new(
        build::seed_bestand(storage.as_ref(), signierer.as_deref()).await?,
    ));

    match cfg.command.clone() {
        Command::Serve => {
            let listener = tokio::net::TcpListener::bind(&cfg.bind).await?;
            scheduler::catch_up(&registry, chrono::Utc::now());
            let ws = worker::WorkerState {
                registry: registry.clone(),
                runner: runner.clone(),
                storage: storage.clone(),
                bestand: bestand.clone(),
                signierer: signierer.clone(),
            };
            tokio::spawn(worker::run(ws));

            let reg_for_cron = registry.clone();
            // Finding (Task 11/13): benannt binden und über die gesamte serve-Dauer halten —
            // `let _ = ...` würde den JobScheduler sofort droppen und den Cron stoppen.
            // LFH-993: Scheduler + Job-ID wandern zusätzlich in den AppState (`GET /zeitplan`); die
            // Bindung hier hält ihn trotzdem über die ganze serve-Dauer.
            let (cron_scheduler, cron_job) = scheduler::starte(&cfg.schedule, move || {
                // Je Cron-Lauf ein eigener Trace (LLH-2522).
                tracing::info_span!(parent: None, "lauf", otel.name = "Cron-Lauf")
                    .in_scope(|| scheduler::cron_lauf(&reg_for_cron));
            })
            .await?;
            tokio::spawn(scheduler::track_next_run(
                cron_scheduler.clone(),
                cron_job,
                registry.clone(),
            ));

            let state = api::AppState {
                token: cfg.token.clone(),
                registry,
                storage,
                runner,
                bestand,
                zeitplan: api::ZeitplanQuelle {
                    cron: cfg.schedule.clone(),
                    scheduler: Some((cron_scheduler.clone(), cron_job)),
                },
            };
            axum::serve(listener, api::router(state)).await?;
            Ok(())
        }
        Command::Build { slug, all } => {
            build_lokal(slug, all, &registry, runner, storage, bestand, signierer).await
        }
        Command::Adressindex { .. }
        | Command::SchluesselErzeugen { .. }
        | Command::ManifestPruefen { .. } => unreachable!("oben behandelt"),
    }
}

/// `build --slug <x>` / `--all`: baut ohne HTTP-Server, sequenziell je Slug direkt über
/// `build::fahre_build` — kein Worker/Scheduler nötig, da hier niemand parallel enqueued.
async fn build_lokal(
    slug: Option<String>,
    all: bool,
    registry: &Registry,
    runner: Arc<dyn build::BuildRunner>,
    storage: Arc<dyn Storage>,
    bestand: Arc<Mutex<Vec<karten_service::manifest::PublishedVersion>>>,
    signierer: Option<Arc<Signierer>>,
) -> anyhow::Result<()> {
    let slugs = regions::fuer_build(slug.as_deref(), all)?;

    let mut fehlgeschlagen = Vec::new();
    for slug in slugs {
        let reg = regions::finde(slug).expect("slug stammt aus regions::fuer_build");
        let id = registry
            .enqueue(slug)
            .map_err(|_| anyhow::anyhow!("Queue voll für {slug}"))?;
        build::fahre_build(
            reg,
            id,
            registry,
            runner.clone(),
            storage.clone(),
            bestand.clone(),
            signierer.clone(),
        )
        .await;
        match registry.get(id).map(|j| j.status) {
            Some(JobStatus::Failed(fehler)) => {
                tracing::error!(slug, fehler, "Build fehlgeschlagen");
                fehlgeschlagen.push(format!("{slug}: {fehler}"));
            }
            _ => tracing::info!(slug, "Build ok"),
        }
    }

    if !fehlgeschlagen.is_empty() {
        anyhow::bail!("Builds fehlgeschlagen:\n{}", fehlgeschlagen.join("\n"));
    }
    Ok(())
}

/// `KS_MANIFEST_SCHLUESSEL` und `KS_MANIFEST_SCHLUESSEL_PQ` lesen (LLH-2203, LLH-2655). Leer: kein
/// Signieren, mit Warnung; unlesbar: Abbruch, damit ein Tippfehler nicht still ein unsigniertes
/// Manifest veröffentlicht. Ein ML-DSA-Seed ohne Ed25519-Schlüssel bricht ebenso ab.
fn signierer_aus(text: &str, pq: &str) -> anyhow::Result<Option<Arc<Signierer>>> {
    if text.trim().is_empty() {
        if !pq.trim().is_empty() {
            anyhow::bail!("KS_MANIFEST_SCHLUESSEL_PQ ohne KS_MANIFEST_SCHLUESSEL");
        }
        tracing::warn!(
            "KS_MANIFEST_SCHLUESSEL fehlt: das Manifest wird nicht signiert (ADR-0194, Runbook)"
        );
        return Ok(None);
    }
    let mut s =
        Signierer::aus_text(text).map_err(|e| anyhow::anyhow!("KS_MANIFEST_SCHLUESSEL: {e}"))?;
    if pq.trim().is_empty() {
        tracing::warn!(
            "KS_MANIFEST_SCHLUESSEL_PQ fehlt: das Manifest wird nur mit Ed25519 signiert (ADR-0194)"
        );
    } else {
        s = s
            .mit_pq_text(pq)
            .map_err(|e| anyhow::anyhow!("KS_MANIFEST_SCHLUESSEL_PQ: {e}"))?;
    }
    tracing::info!(
        schluessel = %signatur::schluessel_text(&s.oeffentlich()),
        hybrid = s.geheim_text_pq().is_some(),
        "Manifest wird signiert"
    );
    Ok(Some(Arc::new(s)))
}

/// `schluessel-erzeugen`: neues Schlüsselpaar aus dem Zufall des Systems. Mit `vorhanden` (dem
/// Ed25519-Schlüssel aus `KS_MANIFEST_SCHLUESSEL`) bleibt er, und nur der ML-DSA-Teil ist neu.
fn schluessel_erzeugen(vorhanden: Option<&str>) -> anyhow::Result<()> {
    let zufall = || {
        let mut b = [0u8; 32];
        getrandom::fill(&mut b).expect("Zufallsquelle des Systems");
        b
    };
    let s = match vorhanden {
        Some(text) => Signierer::aus_text(text)
            .map_err(|e| anyhow::anyhow!("--nur-pq braucht KS_MANIFEST_SCHLUESSEL: {e}"))?,
        None => Signierer::aus_bytes(zufall()),
    }
    .mit_pq(zufall());
    println!("Private Schlüssel (nur in die Umgebung des karten-service):");
    if vorhanden.is_none() {
        println!("KS_MANIFEST_SCHLUESSEL={}", s.geheim_text());
    }
    println!(
        "KS_MANIFEST_SCHLUESSEL_PQ={}",
        s.geheim_text_pq().unwrap_or_default()
    );
    println!();
    println!(
        "Öffentlicher Schlüssel (in crates/karten-katalog/manifest-schluessel.pub eintragen):"
    );
    println!("{}", s.vertraut().text());
    Ok(())
}

/// `manifest-pruefen`: eine Hülle gegen einen Schlüssel prüfen.
fn manifest_pruefen(datei: &std::path::Path, schluessel: Option<&str>) -> anyhow::Result<()> {
    let vertraut = match schluessel {
        Some(t) => vec![signatur::vertraut_lesen(t).map_err(anyhow::Error::msg)?],
        None => signatur::einkompilierte_schluessel(),
    };
    if vertraut.is_empty() {
        anyhow::bail!("kein Schlüssel: --schluessel angeben oder manifest-schluessel.pub füllen");
    }
    let js = std::fs::read(datei)?;
    let huelle: signatur::SignierterKatalog = serde_json::from_slice(&js)?;
    let eintraege = huelle.pruefe(&vertraut)?;
    println!(
        "Signatur gültig (format {}, Schlüssel {}), {} Einträge",
        huelle.format,
        huelle.schluessel,
        eintraege.len()
    );
    Ok(())
}
