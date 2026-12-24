use clap::{Parser, Subcommand};
use std::path::PathBuf;

#[derive(Parser, Debug, Clone)]
#[command(version, about = "karten-service — Region-Pack-Build-Service")]
pub struct ServiceConfig {
    #[arg(long, env = "KS_BIND", default_value = "0.0.0.0:8088")]
    pub bind: String,
    /// Bearer-Token der API. Wert nie in `--help` zeigen (LLH-2628): clap druckt sonst
    /// `[env: KS_TOKEN=<Wert>]`, und jeder mit `docker exec` liest ihn mit.
    #[arg(
        long,
        env = "KS_TOKEN",
        default_value = "",
        hide_env_values = true,
        hide_default_value = true
    )]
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
    /// Privater Schlüssel, mit dem der Dienst das Manifest signiert (LLH-2203, ADR-0194), wie ihn
    /// `schluessel-erzeugen` ausgibt. Leer: nur das alte, unsignierte Manifest.
    #[arg(
        long,
        env = "KS_MANIFEST_SCHLUESSEL",
        default_value = "",
        hide_env_values = true,
        hide_default_value = true
    )]
    pub manifest_schluessel: String,
    /// ML-DSA-65-Seed zum Schlüssel aus `KS_MANIFEST_SCHLUESSEL` (LLH-2655, ADR-0194), wie ihn
    /// `schluessel-erzeugen` ausgibt. Gesetzt: der Dienst legt zusätzlich die hybride Hülle ab.
    #[arg(
        long,
        env = "KS_MANIFEST_SCHLUESSEL_PQ",
        default_value = "",
        hide_env_values = true,
        hide_default_value = true
    )]
    pub manifest_schluessel_pq: String,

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
    /// Erzeugt ein hybrides Schlüsselpaar für die Signatur des Manifests (LLH-2203, LLH-2655) und
    /// gibt es aus: die privaten für `KS_MANIFEST_SCHLUESSEL` und `KS_MANIFEST_SCHLUESSEL_PQ`, den
    /// öffentlichen für `crates/karten-katalog/manifest-schluessel.pub`. Mit `--nur-pq` bleibt
    /// der Ed25519-Schlüssel aus `KS_MANIFEST_SCHLUESSEL`, und nur der ML-DSA-Teil ist neu.
    SchluesselErzeugen {
        #[arg(long)]
        nur_pq: bool,
    },
    /// Prüft eine heruntergeladene signierte Hülle (`offline-katalog-manifest.signiert.json`)
    /// gegen einen öffentlichen Schlüssel, ohne Storage.
    ManifestPruefen {
        /// Die Hülle als Datei.
        #[arg(long)]
        datei: PathBuf,
        /// Öffentlicher Schlüssel (Base64url, hybrid `h1.<ed25519>.<ml-dsa-65>`). Ohne Angabe die
        /// einkompilierten.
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

#[cfg(test)]
mod tests {
    use super::ServiceConfig;
    use clap::CommandFactory;

    /// LLH-2628: Geheimnisse aus der Umgebung erscheinen nie in `--help`. Jede Option, deren
    /// Umgebungsvariable nach Geheimnis klingt, muss `hide_env_values` tragen.
    #[test]
    fn geheimnisse_stehen_nie_in_der_hilfe() {
        let cmd = ServiceConfig::command();
        let geheim = [
            "TOKEN",
            "SCHLUESSEL",
            "SECRET",
            "PASSWORT",
            "PASSWORD",
            "KEY",
        ];
        let mut gefunden = 0;
        for arg in cmd.get_arguments() {
            let Some(env) = arg.get_env() else { continue };
            let name = env.to_string_lossy().to_uppercase();
            if geheim.iter().any(|g| name.contains(g)) {
                gefunden += 1;
                assert!(
                    arg.is_hide_env_values_set(),
                    "{name}: Wert stünde in --help, hide_env_values fehlt"
                );
            }
        }
        assert!(gefunden >= 2, "KS_TOKEN und KS_MANIFEST_SCHLUESSEL geprüft");
    }

    #[test]
    fn hilfe_zeigt_den_token_nicht() {
        // clap liest den Wert der Umgebung beim Bau des Kommandos; kein anderer Test liest
        // KS_TOKEN.
        std::env::set_var("KS_TOKEN", "llh-2628-geheim");
        let hilfe = ServiceConfig::command().render_long_help().to_string();
        std::env::remove_var("KS_TOKEN");
        assert!(hilfe.contains("KS_TOKEN"));
        assert!(!hilfe.contains("llh-2628-geheim"), "{hilfe}");
    }
}
