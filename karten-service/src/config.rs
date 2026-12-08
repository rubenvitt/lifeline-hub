use clap::{Parser, Subcommand};
use std::path::PathBuf;

#[derive(Parser, Debug, Clone)]
#[command(version, about = "karten-service — Region-Pack-Build-Service")]
pub struct ServiceConfig {
    #[arg(long, env = "KS_BIND", default_value = "0.0.0.0:8088")]
    pub bind: String,
    #[arg(long, env = "KS_TOKEN", default_value = "")]
    pub token: String,
    /// Öffentliche Basis-URL des Object-Storage (ohne End-Slash), z. B. https://cdn.example/maps
    #[arg(long, env = "KS_BASE_URL", default_value = "")]
    pub base_url: String,
    #[arg(long, env = "KS_KARTEN_BUILD_DIR", default_value = "karten-build")]
    pub karten_build_dir: PathBuf,
    /// Cron-Expression (6 Felder). Default: quartalsweise 03:00 am 1. (Jan/Apr/Jul/Okt).
    #[arg(long, env = "KS_SCHEDULE", default_value = "0 0 3 1 1,4,7,10 *")]
    pub schedule: String,
    #[arg(long, env = "KS_STORAGE_BUCKET", default_value = "")]
    pub storage_bucket: String,
    /// Privater Schlüssel, mit dem der Dienst das Manifest signiert (LLH-2203, ADR-0121), wie ihn
    /// `schluessel-erzeugen` ausgibt. Leer: nur das alte, unsignierte Manifest.
    #[arg(
        long,
        env = "KS_MANIFEST_SCHLUESSEL",
        default_value = "",
        hide_env_values = true,
        hide_default_value = true
    )]
    pub manifest_schluessel: String,

    /// Basisadresse eines OpenTelemetry-Collectors, OTLP über HTTP (LLH-2522, z. B.
    /// `http://otel-gateway:4318`). Gesetzt, gehen Traces an `<adresse>/v1/traces`; ohne Angabe
    /// sendet der Dienst nichts.
    #[arg(long, env = "OTEL_EXPORTER_OTLP_ENDPOINT")]
    pub otel_exporter_otlp_endpoint: Option<String>,

    /// Name des Dienstes in den Traces (LLH-2522).
    #[arg(
        long,
        env = "OTEL_SERVICE_NAME",
        default_value = "lifeline-karten-service"
    )]
    pub otel_service_name: String,

    /// Form der Logzeilen: `text` (Vorgabe) oder `json` mit `trace_id` (LLH-2522).
    #[arg(long, env = "KS_LOG_FORMAT", default_value = "text")]
    pub log_format: lifeline_telemetry::LogFormat,

    /// Subkommando: `serve` (Dauerbetrieb) oder `build` (einmaliger lokaler Bau ohne HTTP).
    #[command(subcommand)]
    pub command: Command,
}

/// Subkommandos der karten-service-Binary.
#[derive(Subcommand, Debug, Clone)]
pub enum Command {
    /// Seedet den Bestand aus dem Manifest, startet Worker + Cron-Scheduler + HTTP-API.
    Serve,
    /// Baut eine einzelne Region (`--slug`) oder alle Regionen (`--all`) lokal, ohne HTTP-Server.
    Build {
        /// Slug einer einzelnen Region (siehe `regions::alle()`). Schließt `--all` aus.
        #[arg(long, conflicts_with = "all")]
        slug: Option<String>,
        /// Alle Regionen nacheinander bauen.
        #[arg(long)]
        all: bool,
    },
    /// Erzeugt ein Schlüsselpaar für die Signatur des Manifests (LLH-2203) und gibt beide aus:
    /// den privaten für `KS_MANIFEST_SCHLUESSEL`, den öffentlichen für
    /// `crates/karten-katalog/manifest-schluessel.pub`.
    SchluesselErzeugen,
    /// Prüft eine heruntergeladene signierte Hülle (`offline-katalog-manifest.signiert.json`)
    /// gegen einen öffentlichen Schlüssel, ohne Storage.
    ManifestPruefen {
        /// Die Hülle als Datei.
        #[arg(long)]
        datei: PathBuf,
        /// Öffentlicher Schlüssel (Base64url). Ohne Angabe die einkompilierten.
        #[arg(long)]
        schluessel: Option<String>,
    },
    /// Baut nur den Offline-Adressindex (LLH-1119) aus einem OSM-Extrakt, ohne Storage und ohne
    /// Karte (`make adressen` in `karten-build/`).
    Adressindex {
        /// Region-Extrakt (`.osm.pbf`).
        #[arg(long)]
        pbf: PathBuf,
        /// Zieldatei (`<region>.adressen.sqlite`); eine vorhandene wird ersetzt.
        #[arg(long)]
        out: PathBuf,
    },
}
