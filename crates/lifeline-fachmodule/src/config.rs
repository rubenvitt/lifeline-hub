use clap::parser::ValueSource;
use clap::{CommandFactory, FromArgMatches, Parser, Subcommand};
use ipnet::IpNet;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use utoipa::ToSchema;

// Teil in Fach A (LLH-2699, ADR-0204).
pub use lifeline_einsatz::config::GeheimesPasswort;

/// Typ eines Online-Views: Vektor-Style-JSON (URL direkt an MapLibre) oder
/// Raster-Tile-Template (`{z}/{y}/{x}`, das das Frontend in einen Raster-Style verpackt).
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, Default, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum OnlineStyleTyp {
    #[default]
    Vektor,
    Raster,
}

/// Ein benannter Online-Basemap-View. `attribution` ist die config-autoritative
/// Pflicht-Attribution, die das Frontend per `customAttribution` anzeigt.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
pub struct OnlineStyle {
    pub name: String,
    pub url: String,
    /// `#[schema(required)]` (LFH-265): `typ` wird IMMER serialisiert — `#[serde(default)]`
    /// betrifft nur die Eingaberichtung (Katalog-Manifeste ohne `typ`), täuschte utoipa aber
    /// Optionalität vor. `skip_serializing_if` ist hier NICHT anwendbar (kein `Option<T>`);
    /// es würde `typ` beim Default `vektor` weglassen — eine echte Wire-Verschlechterung.
    #[serde(default)]
    #[schema(required)]
    pub typ: OnlineStyleTyp,
    /// LFH-265: absent statt present-null, damit der generierte `attribution?` ehrlich ist.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attribution: Option<String>,
    /// Betreiberhinweis eines KATALOG-Eintrags (LFH-616), z. B. eine Lizenzauflage. Ein Eintrag
    /// mit Hinweis wird im Admin-Katalog sichtbar gewarnt und INAKTIV übernommen — er soll
    /// nicht mit einem Klick zur Grundlage aller werden. In `/api/map/config` immer absent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hinweis: Option<String>,
    /// Die Grundlage ist dunkel (LLH-1486): die Lagekarte rastert ihre taktischen Zeichen dann mit
    /// dem Render-Theme `dark`, sonst ohne. Eine Online-Karte gilt als hell, solange sie nicht so
    /// markiert ist; deshalb absent statt `false` (`dunkel?` im generierten Typ), wie `hinweis`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub dunkel: bool,
}

/// Eingebaute, schlüsselfreie Vorschlagsliste (`GET /api/map/online-sources/catalog`), kein
/// Seed — die DB-Registry startet leer. Die ersten fünf sind behördlich/kommerziell nutzbar.
///
/// **Ausnahme „Satellit (Esri)“** (LFH-616): ein kostenloses, hochauflösendes Luftbild mit
/// sauberer Lizenz für ganz Deutschland gibt es nicht (Landes-DOP je Land verschieden, teils nur
/// WMS; Sentinel-2 zu grob). Esri World Imagery ist ohne Schlüssel abrufbar, verlangt im
/// **Produktivbetrieb** aber ein ArcGIS-Konto — die Übernahme ist deshalb eine bewusste
/// Betreiberentscheidung. Übernommen läuft sie über den Proxy (`proxy: true`). Offline ist
/// Satellit ausgenommen, weil Luftbildkacheln um Größenordnungen schwerer sind.
pub fn default_online_styles() -> Vec<OnlineStyle> {
    vec![
        OnlineStyle {
            name: "OpenFreeMap Liberty".into(),
            url: "https://tiles.openfreemap.org/styles/liberty".into(),
            typ: OnlineStyleTyp::Vektor,
            attribution: Some("© OpenMapTiles © OpenStreetMap-Mitwirkende".into()),
            hinweis: None,
            dunkel: false,
        },
        OnlineStyle {
            name: "basemap.de Farbe".into(),
            url: "https://sgx.geodatenzentrum.de/gdz_basemapde_vektor/styles/bm_web_col.json".into(),
            typ: OnlineStyleTyp::Vektor,
            attribution: Some("© GeoBasis-DE / BKG (2026) CC BY 4.0".into()),
            hinweis: None,
            dunkel: false,
        },
        OnlineStyle {
            name: "basemap.de Grau".into(),
            url: "https://sgx.geodatenzentrum.de/gdz_basemapde_vektor/styles/bm_web_gry.json".into(),
            typ: OnlineStyleTyp::Vektor,
            attribution: Some("© GeoBasis-DE / BKG (2026) CC BY 4.0".into()),
            hinweis: None,
            dunkel: false,
        },
        OnlineStyle {
            name: "OpenFreeMap Dark".into(),
            url: "https://tiles.openfreemap.org/styles/dark".into(),
            typ: OnlineStyleTyp::Vektor,
            attribution: Some("© OpenMapTiles © OpenStreetMap-Mitwirkende".into()),
            hinweis: None,
            dunkel: true,
        },
        OnlineStyle {
            name: "TopPlusOpen (Topographie)".into(),
            url: "https://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web/default/WEBMERCATOR/{z}/{y}/{x}.png".into(),
            typ: OnlineStyleTyp::Raster,
            attribution: Some("© GeoBasis-DE / BKG (2026), TopPlusOpen".into()),
            hinweis: None,
            dunkel: false,
        },
        OnlineStyle {
            name: "Satellit (Esri)".into(),
            url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}".into(),
            typ: OnlineStyleTyp::Raster,
            attribution: Some(
                "Powered by Esri · Esri, Maxar, Earthstar Geographics, GIS User Community".into(),
            ),
            hinweis: Some(
                "Esri-Nutzungsbedingungen: Der Produktivbetrieb verlangt ein ArcGIS-Konto. \
                 Über den Proxy werden Kacheln serverseitig zwischengespeichert — prüfen, ob \
                 die eigene Lizenz das erlaubt. Wird inaktiv übernommen."
                    .into(),
            ),
            dunkel: false,
        },
    ]
}

/// Offline-Katalog-Typ und Merge-/Validierungslogik aus dem Workspace-Crate `karten-katalog`.
pub use karten_katalog::{
    eintrag_ist_lieferbar, merge_offline_katalog, remote_eintrag_ist_gueltig, OfflineKatalogEintrag,
};

/// Kuratierter Offline-Karten-Katalog (`GET /api/map/offline-maps/catalog`): Eigenbau
/// (`karten-build`, Planetiler-Shortbread, z0–14, ODbL), vom `karten-service` des Projekts unter
/// [`crate::karte::katalog::KARTEN_BASIS_URL`] veröffentlicht.
pub fn default_offline_katalog() -> Vec<OfflineKatalogEintrag> {
    // Einkompiliert ist nur die Baseline (Name, Region, Gruppe, grobe Größe) ohne `sha256`: sie
    // ist nie ladbar (`eintrag_ist_lieferbar`). Die gebauten Stände mit Prüfsumme liefert das
    // Manifest unter `OFFLINE_KATALOG_MANIFEST_URL` und überschreibt per `name` (LLH-1546).
    //
    // `gruppe` steuert die geführte Auswahl. Neue Region = Zeile ergänzen (Slug =
    // karten-build-Dateiname).
    fn platzhalter(
        name: &str,
        region: &str,
        gruppe: &str,
        slug: &str,
        ca_gb: i64,
    ) -> OfflineKatalogEintrag {
        OfflineKatalogEintrag {
            name: name.into(),
            url: format!(
                "{}/{slug}.shortbread.mbtiles",
                crate::karte::katalog::KARTEN_BASIS_URL
            ),
            region: region.into(),
            groesse: ca_gb * 1024 * 1024 * 1024, // grobe Schätzung, nach Bau durch Messung ersetzen
            lizenz: "© OpenStreetMap contributors (ODbL)".into(),
            kachel_schema: "shortbread".into(),
            quelle: "Eigenbau (karten-build, Planetiler-Shortbread)".into(),
            sha256: None,
            gruppe: Some(gruppe.into()),
            adressindex: None,
        }
    }
    // Deckungsgleich mit dem Regionssatz des karten-service (`karten-service/src/regions.rs`): DE,
    // alle 16 Bundesländer, alle 9 Nachbarländer. Nur Erststart-Baseline — jeder echte Pin aus dem
    // Remote-Manifest überschreibt per `name`. `ca_gb` ist eine grobe Schätzung.
    vec![
        platzhalter(
            "Deutschland (Shortbread)",
            "DE",
            "Deutschland",
            "germany",
            3,
        ),
        // Bundesländer (ISO 3166-2:DE)
        platzhalter(
            "Baden-Württemberg",
            "DE-BW",
            "Bundesländer",
            "baden-wuerttemberg",
            1,
        ),
        platzhalter("Bayern", "DE-BY", "Bundesländer", "bayern", 2),
        platzhalter("Berlin", "DE-BE", "Bundesländer", "berlin", 1),
        platzhalter("Brandenburg", "DE-BB", "Bundesländer", "brandenburg", 1),
        platzhalter("Bremen", "DE-HB", "Bundesländer", "bremen", 1),
        platzhalter("Hamburg", "DE-HH", "Bundesländer", "hamburg", 1),
        platzhalter("Hessen", "DE-HE", "Bundesländer", "hessen", 1),
        platzhalter(
            "Mecklenburg-Vorpommern",
            "DE-MV",
            "Bundesländer",
            "mecklenburg-vorpommern",
            1,
        ),
        platzhalter("Niedersachsen", "DE-NI", "Bundesländer", "niedersachsen", 1),
        platzhalter(
            "Nordrhein-Westfalen",
            "DE-NW",
            "Bundesländer",
            "nordrhein-westfalen",
            2,
        ),
        platzhalter(
            "Rheinland-Pfalz",
            "DE-RP",
            "Bundesländer",
            "rheinland-pfalz",
            1,
        ),
        platzhalter("Saarland", "DE-SL", "Bundesländer", "saarland", 1),
        platzhalter("Sachsen", "DE-SN", "Bundesländer", "sachsen", 1),
        platzhalter(
            "Sachsen-Anhalt",
            "DE-ST",
            "Bundesländer",
            "sachsen-anhalt",
            1,
        ),
        platzhalter(
            "Schleswig-Holstein",
            "DE-SH",
            "Bundesländer",
            "schleswig-holstein",
            1,
        ),
        platzhalter("Thüringen", "DE-TH", "Bundesländer", "thueringen", 1),
        // Nachbarländer Deutschlands
        platzhalter("Österreich", "AT", "Nachbarländer", "austria", 1),
        platzhalter("Belgien", "BE", "Nachbarländer", "belgium", 1),
        platzhalter("Tschechien", "CZ", "Nachbarländer", "czech-republic", 1),
        platzhalter("Dänemark", "DK", "Nachbarländer", "denmark", 1),
        platzhalter("Frankreich", "FR", "Nachbarländer", "france", 4),
        platzhalter("Luxemburg", "LU", "Nachbarländer", "luxembourg", 1),
        platzhalter("Niederlande", "NL", "Nachbarländer", "netherlands", 1),
        platzhalter("Polen", "PL", "Nachbarländer", "poland", 2),
        platzhalter("Schweiz", "CH", "Nachbarländer", "switzerland", 1),
        // Ganze Welt, Voll-Detail — wählbare Option, sehr groß.
        platzhalter("Ganze Welt (Voll-Detail)", "WORLD", "Welt", "planet", 80),
    ]
}

/// Lokales Verzeichnis für Offline-Karten: `<Verzeichnis von db_path>/karten`. Keine eigene
/// Option — der Pfad folgt dem DB-Pfad; angelegt wird er beim Serverstart.
pub fn default_karten_dir(db_path: &str) -> std::path::PathBuf {
    std::path::Path::new(db_path)
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| std::path::Path::new("."))
        .join("karten")
}

/// Verzeichnis der Matrix-Schlüsselspeicher (LLH-2094): `<Verzeichnis von db_path>/matrix`, je
/// Anbindung ein Unterverzeichnis. Keine eigene Option, nicht in der Sicherung.
pub fn default_matrix_dir(db_path: &str) -> std::path::PathBuf {
    std::path::Path::new(db_path)
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| std::path::Path::new("."))
        .join("matrix")
}

/// Obergrenze von `--backup-intervall-minuten`: ein Jahr. Ein beliebig großer Wert liefe beim
/// Umrechnen in Sekunden oder beim Addieren auf einen `Instant` über und brächte den
/// Scheduler-Task zum Absturz wie die 0 (LFH-926).
pub const MAX_BACKUP_INTERVALL_MINUTEN: u64 = 365 * 24 * 60;

/// Laufzeit-Konfiguration für den lifeline-hub-Server.
#[derive(Parser, Debug, Clone)]
#[command(
    version,
    about = "lifeline-hub Server",
    after_help = crate::lizenz::hinweis_kurz()
)]
pub struct Config {
    /// Pfad zur SQLite-Datenbankdatei.
    #[arg(long, env = "LIFELINE_DB_PATH", default_value = "lifeline.db")]
    pub db_path: String,

    /// Adresse, auf der der Server lauscht (Host:Port).
    #[arg(long, env = "LIFELINE_BIND", default_value = "127.0.0.1:8080")]
    pub bind: String,

    /// Name der Organisation, die beim ersten Start angelegt wird.
    #[arg(long, env = "LIFELINE_ORG_NAME", default_value = "Meine Organisation")]
    pub org_name: String,

    /// Benutzername des initialen Admin-Kontos (erster Start).
    #[arg(long, env = "LIFELINE_ADMIN_USER", default_value = "admin")]
    pub admin_user: String,

    /// Startpasswort des initialen Admin-Kontos (8–128 Zeichen). Fehlt es, wird beim ersten
    /// Start ein Zufalls-Passwort erzeugt und ins Log geschrieben. Bei der ersten Anmeldung legt
    /// der Admin ein eigenes fest.
    #[arg(long, env = "LIFELINE_ADMIN_PASSWORD")]
    pub admin_password: Option<GeheimesPasswort>,

    /// Benutzernamen der Betreiber (LLH-2222, ADR-0135): nur sie verwalten, was für den ganzen
    /// Server gilt (Sicherungs-Download, Datenträger, Anmeldewege, Karten-Registry), und nur,
    /// solange das Konto aktiver System-Admin ist. Mehrere als Komma-Liste.
    ///
    /// **Ohne Angabe** ist an einer Instanz mit einer Organisation jeder System-Admin Betreiber;
    /// trägt sie mehrere, ist es niemand. Ein leerer Name bricht den Start ab.
    #[arg(long, env = "LIFELINE_BETREIBER", value_delimiter = ',')]
    pub betreiber: Vec<String>,

    /// Review-Zugang der Helfer-App (LLH-2405, ADR-0158): der Code einer Helfer-Einladung, die
    /// der Server selbst hält. Gesetzt heißt eingeschaltet: der Server legt einen Einsatz
    /// „App-Review (Testzugang)“ mit dieser Einladung ohne Ablauf an und **bestätigt Anmeldungen
    /// darüber ohne Einsatzverwaltung**. Nur für einen Testserver, den die Prüfer der App-Stores
    /// erreichen. Ohne den Schalter widerruft der Start eine solche Einladung. Der Wert muss die
    /// Form eines Einladungscodes haben (8 Zeichen), sonst bricht der Start ab.
    #[arg(long, env = "LIFELINE_REVIEW_ZUGANG_CODE", hide_env_values = true)]
    pub review_zugang_code: Option<GeheimesPasswort>,

    /// Optionales Subkommando. Ohne Subkommando wird der Server gestartet.
    #[command(subcommand)]
    pub command: Option<Command>,

    /// Basis-URL des zentralen karten-service (LFH-203). Fehlt sie, ist der Region-Bau
    /// (Admin-Trigger für Kartenbau) deaktiviert — `KarteConfigAntwort.karten_bau_verfuegbar`
    /// meldet dann `false`.
    #[arg(long, env = "LIFELINE_KARTEN_SERVICE_URL")]
    pub karten_service_url: Option<String>,

    /// Bearer-Token für den karten-service. Bleibt server-side (nie im Browser); ohne Token ist
    /// der Region-Bau deaktiviert. `GeheimesPasswort` maskiert es im `Debug` (wie `admin_password`),
    /// damit es nicht versehentlich via `{config:?}` ins Log gelangt.
    #[arg(long, env = "LIFELINE_KARTEN_SERVICE_TOKEN")]
    pub karten_service_token: Option<GeheimesPasswort>,

    /// Basisadresse eines OpenTelemetry-Collectors, OTLP über HTTP (LLH-2522, z. B.
    /// `http://otel-gateway:4318`). Gesetzt, gehen Traces an `<adresse>/v1/traces`; ohne Angabe
    /// sendet der Server nichts. Name nach dem OpenTelemetry-Standard, darum ohne `LIFELINE_`.
    #[arg(long, env = "OTEL_EXPORTER_OTLP_ENDPOINT")]
    pub otel_exporter_otlp_endpoint: Option<String>,

    /// Name des Dienstes in den Traces (LLH-2522).
    #[arg(long, env = "OTEL_SERVICE_NAME", default_value = "lifeline-hub")]
    pub otel_service_name: String,

    /// Form der Logzeilen: `text` (Vorgabe) oder `json`, eine JSON-Zeile je Ereignis mit
    /// `trace_id`, sobald ein Trace läuft (LLH-2522, `docs/betrieb/observability.md`).
    #[arg(long, env = "LIFELINE_LOG_FORMAT", default_value = "text")]
    pub log_format: lifeline_telemetry::LogFormat,

    /// clamd-Adresse für den Upload-Virenscan (LFH-114): TCP `host:port` oder Unix-Socket
    /// `unix:/pfad`. Fehlt sie, sind Uploads UNGESCANNT (No-op-Seam). Der echte Scan ist
    /// zusätzlich hinter dem Cargo-Feature `clamav` (der Default-Build bleibt single-binary).
    #[arg(long, env = "LIFELINE_CLAMAV_ADDR")]
    pub clamav_addr: Option<String>,

    /// Verhalten, wenn clamd nicht erreichbar ist: standardmäßig fail-closed (Upload mit 503
    /// ablehnen). `--clamav-fail-open` lässt Uploads im Offline-/Feldbetrieb durch, wenn der
    /// Scanner fehlt (bewusster Verfügbarkeits-vs-Sicherheits-Kompromiss). Greift nur bei
    /// gesetzter `--clamav-addr` + `clamav`-Feature.
    #[arg(long, env = "LIFELINE_CLAMAV_FAIL_OPEN", default_value_t = false)]
    pub clamav_fail_open: bool,

    /// Timeout (Sekunden) für den clamd-Scan. Nach Ablauf gilt der Scanner als nicht
    /// erreichbar (fail-open/closed greift), damit ein hängender clamd den Upload-Request
    /// nicht unbegrenzt blockiert.
    #[arg(long, env = "LIFELINE_CLAMAV_TIMEOUT_SECS", default_value_t = 30)]
    pub clamav_timeout_secs: u64,

    /// So viel Platz (MiB) muss im Verzeichnis der Datenbank nach einem Upload frei bleiben
    /// (LLH-2188). Darunter nimmt der Server keinen Upload an (503 mit Grund): ein voller
    /// Datenträger stoppte sonst jeden Schreiber, auch die Datenbank selbst.
    #[arg(long, env = "LIFELINE_UPLOAD_MINDESTPLATZ_MIB", default_value_t = crate::speicher::MINDESTPLATZ_MIB_VORGABE)]
    pub upload_mindestplatz_mib: u64,

    /// Ab so vielen MiB Dateien je Einsatz bekommt die Einsatzleitung einen Hinweis „Viel
    /// Speicher belegt“ (LLH-2188). Uploads gehen weiter.
    #[arg(long, env = "LIFELINE_EINSATZ_SPEICHER_HINWEIS_MIB", default_value_t = crate::speicher::EINSATZ_HINWEIS_MIB_VORGABE)]
    pub einsatz_speicher_hinweis_mib: u64,

    /// **Dev-Escape, schwächt den SSRF-Schutz:** erlaubt Karten-Downloads von
    /// Loopback-Adressen (lokaler Dev-Object-Store, auch über http). Default AUS.
    /// Gilt für den gesamten Download-Pfad einschließlich des öffentlichen Style-/
    /// Tile-Proxys — nur lokal setzen, niemals in einer erreichbaren Umgebung.
    /// Ein aktiver Escape wird beim Serverstart mit einer Warnung protokolliert
    /// (LFH-239/F18: vorher lief der Schalter am Config-System vorbei und war
    /// weder in `--help` noch im Log sichtbar).
    #[arg(
        long,
        env = "LIFELINE_DOWNLOAD_ALLOW_LOOPBACK",
        default_value_t = false
    )]
    pub download_allow_loopback: bool,

    /// Zielverzeichnis für automatische Sicherungen (LFH-251/F31). **Ohne Angabe findet
    /// keine automatische Sicherung statt** — dasselbe No-op-Muster wie `--clamav-addr`.
    ///
    /// Bewusst opt-in: jede Sicherung schreibt eine Datei in Datenbankgröße (die DB trägt
    /// Anhänge als BLOBs), was auf einem Einsatz-Notebook Plattenplatz und I/O spürbar
    /// belastet. Ein separates Medium (USB/Netzlaufwerk) schützt zusätzlich gegen
    /// Plattendefekt — ein Verzeichnis neben der Datenbank nur gegen Bedienfehler.
    #[arg(long, env = "LIFELINE_BACKUP_VERZEICHNIS")]
    pub backup_verzeichnis: Option<String>,

    /// Abstand zwischen automatischen Sicherungen in Minuten (1 bis 525600, ein Jahr). Greift
    /// nur mit `--backup-verzeichnis`. `0` heißt nicht „aus“, sondern bricht den Start ab
    /// (LFH-926); abgeschaltet wird die Automatik durch Weglassen von `--backup-verzeichnis`.
    #[arg(
        long,
        env = "LIFELINE_BACKUP_INTERVALL_MINUTEN",
        default_value_t = 360,
        value_parser = clap::value_parser!(u64).range(1..=MAX_BACKUP_INTERVALL_MINUTEN)
    )]
    pub backup_intervall_minuten: u64,

    /// Wie viele automatische Sicherungen aufgehoben werden (mindestens 1); ältere werden
    /// rotiert. `0` bricht den Start ab (LFH-926); abgeschaltet wird die Automatik durch
    /// Weglassen von `--backup-verzeichnis`.
    #[arg(
        long,
        env = "LIFELINE_BACKUP_BEHALTEN",
        default_value_t = 7,
        value_parser = clap::builder::RangedU64ValueParser::<usize>::new().range(1..)
    )]
    pub backup_behalten: usize,

    /// Öffentliche `age`-Schlüssel (`age1pq1…`, aus `age-keygen -pq`), an die jede Sicherung
    /// verschlüsselt wird (LFH-1002): automatische Sicherung, `backup` und der Admin-Download.
    /// Mehrere erlaubt (Komma-Liste), etwa Haupt- und Notfallschlüssel; jeder entschlüsselt für
    /// sich. Der private Schlüssel gehört NICHT auf den Server. Alle von einer Sorte: klassische
    /// (`age1…`, nicht quantensicher) nimmt der Server bis 1.0.0 noch an und warnt, gemischt mit
    /// pq-Schlüsseln bricht der Start ab (LLH-2638).
    ///
    /// **Ohne Angabe** bleiben Sicherungen Klartext wie bisher, und der Start warnt einmal.
    /// Ein ungültiger Schlüssel bricht den Start ab.
    #[arg(
        long,
        env = "LIFELINE_BACKUP_EMPFAENGER",
        value_delimiter = ',',
        value_parser = BackupEmpfaengerParser
    )]
    pub backup_empfaenger: Vec<crate::age_schluessel::Empfaenger>,

    /// Privater `age`-Schlüssel (`AGE-SECRET-KEY-PQ-1…`, aus `age-keygen -pq`; klassisch
    /// `AGE-SECRET-KEY-1…` bis 1.0.0, LLH-2638) des Geheimnisspeichers der Adapter (LLH-2017,
    /// ADR-0077): Accesskeys und Passwörter von Anbindungen liegen nur verschlüsselt an diesen
    /// Schlüssel in der Datenbank. Getrennt von der Datenbank sichern;
    /// ohne ihn sind die gespeicherten Geheimnisse wertlos und müssen neu gesetzt werden.
    ///
    /// **Ohne Angabe** startet der Server; Adapter mit Geheimnissen melden „Geheimnisspeicher
    /// gesperrt“, und Geheimnisse lassen sich nicht speichern. Ein ungültiger Wert bricht den
    /// Start ab, ohne ihn zu nennen. `Debug` zeigt ihn nie.
    /// Statt des Werts: eine Datei mit dem Schlüssel (`--geheimnis-schluessel-datei`,
    /// LLH-2025), etwa ein Docker-Secret oder `LoadCredential=`, damit er nicht in Unit- oder
    /// Compose-Datei steht. Mit `-o` aus `age-keygen` geschrieben passt das Format.
    #[arg(
        long,
        env = "LIFELINE_GEHEIMNIS_SCHLUESSEL",
        hide_env_values = true,
        value_parser = GeheimnisSchluesselParser::NEU
    )]
    pub geheimnis_schluessel: Option<crate::adapter::geheimnis::GeheimnisSchluessel>,

    /// Pfad zu einer Datei mit dem Schlüssel des Geheimnisspeichers (LLH-2025), statt
    /// `LIFELINE_GEHEIMNIS_SCHLUESSEL`; beides zugleich bricht den Start ab. Format wie
    /// `age-keygen -o`: Kommentarzeilen (`#`) zählen nicht, genau eine Zeile ist der Schlüssel.
    /// Gelesen nur beim Serverstart; dürfen Gruppe oder andere die Datei lesen, warnt er.
    #[arg(
        long,
        env = "LIFELINE_GEHEIMNIS_SCHLUESSEL_DATEI",
        conflicts_with = "geheimnis_schluessel"
    )]
    pub geheimnis_schluessel_datei: Option<std::path::PathBuf>,

    /// Der bisherige Schlüssel des Geheimnisspeichers, nur für einen Schlüsselwechsel
    /// (LLH-2025, ADR-0077): Der Start schlüsselt alle Geheimnisse, die an ihn verschlüsselt sind,
    /// auf den neuen um; danach kann er weg (das Log sagt es). Braucht einen neuen Schlüssel und
    /// darf nicht derselbe sein. Ein ungültiger Wert bricht den Start ab, ohne ihn zu nennen.
    #[arg(
        long,
        env = "LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT",
        hide_env_values = true,
        value_parser = GeheimnisSchluesselParser::ALT
    )]
    pub geheimnis_schluessel_alt: Option<crate::adapter::geheimnis::GeheimnisSchluessel>,

    /// Pfad zu einer Datei mit dem bisherigen Schlüssel (LLH-2025), statt
    /// `LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT`; Format und Prüfung wie bei
    /// `LIFELINE_GEHEIMNIS_SCHLUESSEL_DATEI`.
    #[arg(
        long,
        env = "LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT_DATEI",
        conflicts_with = "geheimnis_schluessel_alt"
    )]
    pub geheimnis_schluessel_alt_datei: Option<std::path::PathBuf>,

    /// Zusicherung des Betreibers, dass der Datenträger außerhalb der Sicht des Servers
    /// verschlüsselt ist (LFH-1100), etwa LUKS auf dem Docker-Host. Dann warnt die
    /// Datenträgerprüfung bei „unbekannt“ nicht mehr; ein erkannter unverschlüsselter Datenträger
    /// warnt weiter. Steht beim Start im Log.
    #[arg(
        long,
        env = "LIFELINE_DATENTRAEGER_VERSCHLUESSELUNG_EXTERN",
        default_value_t = false
    )]
    pub datentraeger_verschluesselung_extern: bool,

    /// KRITIS-Fachebene aus dem Deutschland-OSM-Extrakt periodisch importieren (LFH-83).
    /// **Vorgabe aus** (LLH-1546): Jeder Lauf lädt rund 4–5 GB, sobald der Extrakt neu ist,
    /// und das soll keine Installation ungefragt tun. Einschalten mit `--kritis-extrakt true`
    /// bzw. `LIFELINE_KRITIS_EXTRAKT=true`, bei vielen Instanzen besser mit eigenem Spiegel
    /// (`--kritis-extrakt-url`). Abgeschaltet und ohne früheren Bestand meldet die Ebene
    /// `offline`; ein vorhandener Bestand bleibt gültig.
    #[arg(
        long,
        env = "LIFELINE_KRITIS_EXTRAKT",
        default_value_t = false,
        action = clap::ArgAction::Set
    )]
    pub kritis_extrakt: bool,

    /// Fachebene „Amtliche Warnungen (NINA)“ aus MoWaS (warnung.bund.de, LLH-2104). **Vorgabe
    /// an.** Auflage des BBK: MoWaS-Meldungen dürfen nur inhaltlich unverändert und nicht zu
    /// gewerblichen Zwecken verwendet werden. Hilfsorganisationen, Behörden und BOS betrifft das
    /// nicht; ein gewerblicher Betreiber (etwa ein privater Sanitätsdienst) schaltet die Ebene mit
    /// `--nina false` bzw. `LIFELINE_NINA=false` ab. Dann ruft die Instanz warnung.bund.de nie
    /// ab, die Route der Ebene antwortet 404 und die Lagekarte zeigt sie nicht. Die
    /// Umgebungsvariable nimmt nur `true`/`false`.
    #[arg(
        long,
        env = "LIFELINE_NINA",
        default_value_t = true,
        action = clap::ArgAction::Set
    )]
    pub nina: bool,

    /// Server ohne Internet (LLH-2680). **Vorgabe an.** Mit `--internet false` bzw.
    /// `LIFELINE_INTERNET=false` ruft der Server keinen öffentlichen Dienst ab, den die Software
    /// von sich aus nutzt: kein Wetter am Einsatzort (Bright Sky), keine Pegel (Pegelonline),
    /// keine Fachebenen der Lagekarte aus dem Netz (DWD, Pegel, NINA, Hochwasser, Autobahn,
    /// Luftqualität, ODL, Energie, Copernicus), keine Online-Grundkarten über den Kachel-Proxy und
    /// ohne eigene Katalogadresse weder den Offline-Karten-Katalog noch dessen automatische
    /// Aktualisierung (LLH-2738). Die Oberfläche sagt dann „hier nicht verfügbar“ statt eine
    /// Störung zu zeigen. Eingerichtete Ziele (OIDC, Adapter, Webhooks, Instanzkopplung, eigener
    /// karten-service, eigene Katalogadresse) bleiben, sie können im eigenen Netz liegen.
    /// Zusammen mit einem eingeschalteten Internetdienst (`--kritis-extrakt true`, `--web-push`,
    /// `--ios-push`, `--passwort-leckpruefung`) startet der Server nicht. Die Umgebungsvariable
    /// nimmt nur `true`/`false`.
    #[arg(
        long,
        env = "LIFELINE_INTERNET",
        default_value_t = true,
        action = clap::ArgAction::Set
    )]
    pub internet: bool,

    /// Internetdienste mit Vorgabe an, die beim Start ausdrücklich eingeschaltet wurden (Flag
    /// oder Umgebung), als Schalter geschrieben (LLH-2680). Füllt [`Config::lesen`]; ein
    /// Widerspruch zu `--internet false` bricht den Start ab.
    #[arg(skip)]
    pub ausdruecklich_an: Vec<&'static str>,

    /// Vorgabe der automatischen Aktualisierung der Offline-Karten (LFH-993): lädt neuere
    /// Katalog-Stände heruntergeladener Karten ohne Klick. **Vorgabe, solange in der
    /// Verwaltung nichts gespeichert ist** — dort schaltet ein Admin sie ohne Neustart um.
    #[arg(
        long,
        env = "LIFELINE_KARTEN_AUTO_AKTUALISIERUNG",
        default_value_t = true,
        action = clap::ArgAction::Set
    )]
    pub karten_auto_aktualisierung: bool,

    /// Vorgabe des Prüfabstands der automatischen Aktualisierung in Stunden (1…168, LFH-993).
    /// Gilt, solange in der Verwaltung nichts gespeichert ist.
    #[arg(
        long,
        env = "LIFELINE_KARTEN_AUTO_AKTUALISIERUNG_INTERVALL_STUNDEN",
        default_value_t = 6,
        value_parser = clap::value_parser!(u64).range(1..=168)
    )]
    pub karten_auto_aktualisierung_intervall_stunden: u64,

    /// Quelle des KRITIS-Extrakts (eine `.osm.pbf`, nur https). Ein eigener Spiegel nimmt
    /// Geofabrik die Last, wenn viele Instanzen laufen.
    #[arg(
        long,
        env = "LIFELINE_KRITIS_EXTRAKT_URL",
        default_value = "https://download.geofabrik.de/europe/germany-latest.osm.pbf"
    )]
    pub kritis_extrakt_url: String,

    /// Abstand zwischen zwei KRITIS-Importen in Stunden (Vorgabe: eine Woche).
    #[arg(
        long,
        env = "LIFELINE_KRITIS_EXTRAKT_INTERVALL_STUNDEN",
        default_value_t = 168
    )]
    pub kritis_extrakt_intervall_stunden: u64,

    /// Ops-/Dev-Override der Trust-Quelle des Offline-Karten-Katalogs. Ohne Angabe gilt
    /// der einkompilierte Pin (LFH-199). Nimmt Ops die Rebuild-Reibung, wenn das Manifest
    /// woanders liegt (LFH-204) — verbiegt aber die Quelle, der das System vertraut,
    /// und wird deshalb beim Start protokolliert.
    #[arg(long, env = "LIFELINE_OFFLINE_KATALOG_MANIFEST_URL")]
    pub offline_katalog_manifest_url: Option<String>,

    /// Zusätzliche öffentliche Schlüssel (Base64url, kommagetrennt), denen der Hub beim signierten
    /// Manifest des Offline-Katalogs vertraut (LLH-2203, LLH-2655, ADR-0194), etwa für einen
    /// eigenen karten-service. Die Schlüssel des Projekts sind einkompiliert. Vertraut der Hub
    /// einem Schlüssel, gilt nur noch ein signiertes Manifest, und einem hybriden Paar
    /// (`h1.<ed25519>.<ml-dsa-65>`, wie `karten-service schluessel-erzeugen` es ausgibt), nur
    /// noch die hybride Hülle.
    #[arg(
        long,
        env = "LIFELINE_OFFLINE_KATALOG_SCHLUESSEL",
        value_delimiter = ','
    )]
    pub offline_katalog_schluessel: Vec<String>,

    /// Austauschverzeichnis für den HEIC-Decoder (LFH-1000). Liegt darin `libheif.js` oder
    /// `libheif.wasm`, liefert der Server diese Datei unter `/bibliotheken/libheif/` statt der
    /// eingebetteten aus; eine fehlende Datei bleibt die eingebettete. So lässt sich die
    /// LGPL-Bibliothek ersetzen, ohne das Binary neu zu bauen (`frontend/src/heic/LIESMICH.md`).
    /// Ohne Angabe gilt die eingebettete Fassung. Ein Pfad, der kein Verzeichnis ist, bricht
    /// den Start ab. Unter der scharfen App-CSP (ADR-0127) muss ein Austausch-Decoder ohne
    /// dynamische Codeerzeugung gebaut sein (Emscripten `-sDYNAMIC_EXECUTION=0`), sonst bricht die
    /// HEIC-Vorschau; Ausweg ist `--csp-nur-bericht`.
    #[arg(long, env = "LIFELINE_HEIC_DECODER_VERZEICHNIS")]
    pub heic_decoder_verzeichnis: Option<std::path::PathBuf>,

    /// HTTPS statt HTTP bedienen. Ohne Flag bleibt der bestehende HTTP-Bind aktiv
    /// (Dev/localhost). Mit `--tls` wird ein Server-Cert in Präzedenz beschafft
    /// (BYO → Cache → mkcert → rcgen) und `Secure`-Cookies aktiviert.
    #[arg(long, env = "LIFELINE_TLS", default_value_t = false)]
    pub tls: bool,

    /// `Strict-Transport-Security` senden (LLH-2191, ADR-0127). **Default aus**, wirkt nur unter
    /// `--tls`. Nur setzen, wenn jedes Gerät dem Zertifikat traut, weil es öffentlich gültig ist:
    /// mit mkcert oder einer eigenen CA im Einsatz-LAN könnte ein Gerät ohne deren Root-CA den
    /// Zertifikatsfehler danach ein Jahr lang nicht mehr wegklicken. Hinter einem TLS-Proxy setzt
    /// der Proxy den Kopf. Die Env nimmt nur `true`/`false`.
    #[arg(long, env = "LIFELINE_HSTS", default_value_t = false)]
    pub hsts: bool,

    /// Notausgang der App-CSP (LLH-2234, ADR-0127): die volle Policy nur als
    /// `Content-Security-Policy-Report-Only` senden, scharf bleibt nur der Rahmenschutz. **Default
    /// aus.** Nur setzen, wenn eine Hülle oder ein Browser unter der scharfen Policy bricht; die
    /// Verstöße stehen im Log (`target=csp`). Installierte Service Worker holen die Seite danach
    /// über den Hinweis „Aktualisierung verfügbar“ neu. Die Env nimmt nur `true`/`false`.
    #[arg(long, env = "LIFELINE_CSP_NUR_BERICHT", default_value_t = false)]
    pub csp_nur_bericht: bool,

    /// Sitzungs- und Anmelde-Cookies immer `Secure` markieren, obwohl die App selbst kein TLS
    /// bedient (LFH-603). Hinter einem TLS-Proxy, der `X-Forwarded-Proto: https` setzt (Traefik
    /// tut das), ist der Schalter nicht nötig: dort entscheidet jede Anfrage selbst
    /// (`auth::session::SichererTransport`). Er ist der Zwang für Proxys ohne diesen Kopf; mit
    /// `--tls` ist `Secure` ohnehin an. **Default aus**, damit direkter HTTP-Betrieb (LAN, Dev)
    /// funktioniert — ein Browser legt ein `Secure`-Cookie über http nicht ab. Die Env nimmt nur
    /// `true`/`false`.
    #[arg(long, env = "LIFELINE_COOKIE_SECURE", default_value_t = false)]
    pub cookie_secure: bool,

    /// Einwürfe (`/api/v1/intake/…`, ADR-0023) auch ohne TLS annehmen. **Default aus:** Der
    /// Schlüssel eines Einwurf-Zugangs steht in der URL, und der Einwurf verlangt deshalb TLS
    /// (`--tls`, oder `X-Forwarded-Proto: https` von einem Proxy aus `--trusted-proxies`). Der
    /// Schalter ist nur für ein Netz gedacht, das selbst verschlüsselt (Tailnet, WireGuard); ohne
    /// `--tls` warnt die Seite „Anbindungen“, solange er gesetzt ist. Die Env nimmt nur
    /// `true`/`false`.
    #[arg(long, env = "LIFELINE_EINWURF_ALLOW_HTTP", default_value_t = false)]
    pub einwurf_allow_http: bool,

    /// Uploads von Externen in den Dokumenten-Eingang (QR-Code, LLH-2292, ADR-0173) auch ohne TLS
    /// annehmen. **Default aus:** Externe senden Dateien, Namen und Stelle; ohne TLS (`--tls`, oder
    /// `X-Forwarded-Proto: https` von einem Proxy aus `--trusted-proxies`) ist „QR-Code für
    /// Externe“ gesperrt. Nur für ein Netz, das selbst verschlüsselt. Die Env nimmt nur
    /// `true`/`false`.
    #[arg(
        long,
        env = "LIFELINE_DOKUMENT_EINGANG_ALLOW_HTTP",
        default_value_t = false
    )]
    pub dokument_eingang_allow_http: bool,

    /// Nur für die e2e-Suite (LLH-2093): der Ausgangskorb stellt Mails nicht über SMTP zu,
    /// sondern nimmt sie mit einem aufzeichnenden Doppel an. Gilt **nur in Debug-Builds**; ein
    /// Release-Binary weigert sich zu starten, wenn er gesetzt ist. Keine Umgebungsvariable.
    #[arg(long, hide = true, default_value_t = false)]
    pub ausgang_testzusteller: bool,

    /// Nur für die e2e-Suite (LLH-2523): das Wetter am Einsatzort kommt nicht von Bright Sky,
    /// sondern fest aus dem Wetter-Doppel (keine Warnung, ruhige Vorhersage). Sonst hinge die
    /// Suite am Wetter des Tages. Gilt **nur in Debug-Builds**; ein Release-Binary weigert sich
    /// zu starten, wenn er gesetzt ist. Keine Umgebungsvariable.
    #[arg(long, hide = true, default_value_t = false)]
    pub wetter_doppel: bool,

    /// Nur für die e2e-Suite (LLH-2616): kein Abruf des Servers geht an ein nicht-lokales Ziel;
    /// jeder scheitert sofort wie ohne Netz (`crate::ausgehend::aussennetz_sperren`). Loopback
    /// bleibt erreichbar. Sonst hinge die Suite an Tagesdaten (Pegelonline, NINA,
    /// Katalog-Manifest …). Gilt **nur in Debug-Builds**; ein Release-Binary weigert sich zu
    /// starten, wenn er gesetzt ist. Keine Umgebungsvariable.
    #[arg(long, hide = true, default_value_t = false)]
    pub ohne_aussennetz: bool,

    /// Demo-Daten zur Laufzeit importieren und entfernen (LFH-690). **Default AUS.** Nur mit
    /// diesem Schalter werden die Routen unter `/api/demo-data` überhaupt registriert; ohne
    /// ihn antworten sie wie ein unbekannter Pfad (404). Sie öffnen einen harten Löschweg für
    /// die Demo-Daten und stehen dann nur dem System-Admin offen. Ein aktiver Schalter wird
    /// beim Serverstart mit einer Warnung protokolliert. Die Umgebungsvariable nimmt nur
    /// `true`/`false`; `1` bricht den Start ab, statt still als „aus“ zu gelten.
    #[arg(long, env = "LIFELINE_DEMO_DATEN", default_value_t = false)]
    pub demo_daten: bool,

    /// Die Lizenz (`LICENSE`, `lifeline-hub lizenz`) annehmen (LLH-1447). Nur der erste Start
    /// auf leerer Datenbank verlangt ihn: ohne Schalter zeigt der Server dort den Lizenztext und
    /// bricht ab, bevor er etwas anlegt. Eine bestehende Installation startet ohne. Die
    /// Umgebungsvariable nimmt nur `true`/`false`.
    #[arg(long, env = "LIFELINE_LIZENZ_AKZEPTIERT", default_value_t = false)]
    pub lizenz_akzeptiert: bool,

    /// Web Push bei geschlossenem Tab (LLH-1223, Spec `web-push`). **Vorgabe AUS.** Push läuft
    /// immer über den Dienst des Browser-Herstellers (Google, Apple, Mozilla, Microsoft) im
    /// Internet; erst mit diesem Schalter baut der Server Verbindungen dorthin auf. Verlangt
    /// `--web-push-kontakt`. Die Umgebungsvariable nimmt nur `true`/`false`.
    #[arg(long, env = "LIFELINE_WEB_PUSH", default_value_t = false)]
    pub web_push: bool,

    /// Kontakt für die Push-Dienste im VAPID-Token (`mailto:betrieb@example.org` oder
    /// `https://…`). Pflicht mit `--web-push`; Apple lehnt Pushes ohne gültigen Kontakt ab.
    #[arg(long, env = "LIFELINE_WEB_PUSH_KONTAKT")]
    pub web_push_kontakt: Option<String>,

    /// iOS-Push über das Relais (APNs, Spec `ios-apns-alarme`). **Vorgabe AUS.** Mit dem
    /// Schalter meldet sich der Server beim ersten Versand am Relais an und schickt ihm
    /// verschlüsselte Nutzlasten für iOS-Geräte; das Relais reicht sie an Apple weiter und
    /// kann sie nicht lesen. Ohne Schalter keine ausgehende Verbindung. Die Umgebungsvariable
    /// nimmt nur `true`/`false`.
    #[arg(long, env = "LIFELINE_IOS_PUSH", default_value_t = false)]
    pub ios_push: bool,

    /// Leckprüfung neuer Passwörter (LLH-2284, ADR-0167). **Vorgabe AUS.** Mit dem Schalter
    /// fragt der Server bei einem selbst gewählten neuen Passwort den Leckdienst
    /// `api.pwnedpasswords.com`; hinaus gehen nur die ersten fünf Zeichen des SHA-1-Hashes. Ist
    /// der Dienst nicht erreichbar, gilt das Passwort als angenommen. Die eingebettete Liste
    /// häufiger Passwörter gilt immer. Die Umgebungsvariable nimmt nur `true`/`false`.
    #[arg(long, env = "LIFELINE_PASSWORT_LECKPRUEFUNG", default_value_t = false)]
    pub passwort_leckpruefung: bool,

    /// Adresse des Push-Relais für `--ios-push` (nur `https`). Standard ist das Relais des
    /// Projekts; wer ein eigenes Relais betreibt (`push-relais/`), trägt es hier ein.
    #[arg(
        long,
        env = "LIFELINE_IOS_PUSH_RELAIS",
        default_value = "https://push.rubeen.dev"
    )]
    pub ios_push_relais: String,

    /// Kontakt des Betreibers dieser Installation (LLH-1547), z. B. `betrieb@example.org`. Steht
    /// in der Kennung (`User-Agent`) jedes ausgehenden Abrufs, damit ein Dienst wie der
    /// öffentliche Nominatim bei zu vielen Anfragen den Betreiber erreicht, statt die Kennung
    /// aller Installationen zu sperren. Ohne Angabe nur Projektadresse und Softwarestand.
    #[arg(long, env = "LIFELINE_BETREIBER_KONTAKT")]
    pub betreiber_kontakt: Option<String>,

    /// Name dieser Instanz, wie gekoppelte Instanzen sie anzeigen (LLH-1490, Spec
    /// `instanz-kopplung`), z. B. „ELW 1 DRK Nord“ oder „Hub DRK Landesverband“. Ohne Angabe die
    /// WebAuthn-RP-ID, sonst „Lifeline Hub“.
    #[arg(long, env = "LIFELINE_INSTANZ_NAME")]
    pub instanz_name: Option<String>,

    /// Abstand in Sekunden, in dem sich eine gekoppelte Instanz beim Gegenüber meldet (LLH-1490,
    /// design.md D4). Bei Fehlern verdoppelt er sich bis zehn Minuten.
    #[arg(
        long,
        env = "LIFELINE_INSTANZ_MELDEN_SEKUNDEN",
        default_value_t = 60,
        value_parser = clap::value_parser!(u64).range(10..=3600)
    )]
    pub instanz_melden_sekunden: u64,

    /// Führung je Einsatz zwischen gekoppelten Instanzen (LLH-1491, Spec `instanz-fuehrung`).
    /// **Vorgabe AUS**, bis Einsatzinhalte zwischen den Instanzen fließen (LLH-1492): ohne
    /// Inhaltsspiegel führte eine Übergabe zu einer leeren Hülle. Mit dem Schalter tauscht die
    /// Instanz Führungsakten aus und sperrt Einsätze, die eine andere führt. Die
    /// Umgebungsvariable nimmt nur `true`/`false`.
    #[arg(long, env = "LIFELINE_FUEHRUNG", default_value_t = false)]
    pub fuehrung: bool,

    /// LAN-Entdeckung für die Direktkopplung vor Ort (LLH-1497, Spec `instanz-entdeckung`):
    /// kündigt die Instanz per mDNS/DNS-SD als `_lifeline-hub._tcp` an und sucht andere im
    /// lokalen Netz. **Vorgabe AUS**; wirkt nur mit `--tls` und nie auf einem Loopback-Bind. Ohne
    /// den Schalter sendet die Instanz kein Multicast. Die Umgebungsvariable nimmt nur
    /// `true`/`false`.
    #[arg(long, env = "LIFELINE_LAN_ENTDECKUNG", default_value_t = false)]
    pub lan_entdeckung: bool,

    /// Abstand in Sekunden des Abgleichs gespiegelter Einsätze, solange an einer Kopplung ein
    /// Einsatz aktiv ist oder etwas aussteht (LLH-1492, design.md D12); sonst gilt der Abstand der
    /// Meldung. Bei Fehlern verdoppelt er sich bis zehn Minuten.
    #[arg(
        long,
        env = "LIFELINE_INSTANZ_SPIEGEL_SEKUNDEN",
        default_value_t = 5,
        value_parser = clap::value_parser!(u64).range(2..=600)
    )]
    pub instanz_spiegel_sekunden: u64,

    /// Höchstzahl Spiegel-Einsätze je Kopplung (LLH-2184): Darüber legt der Abgleich keinen neuen
    /// Spiegel an, bestehende gleichen weiter ab, und die Kopplung zeigt einen Hinweis.
    #[arg(
        long,
        env = "LIFELINE_INSTANZ_SPIEGEL_EINSAETZE_MAX",
        default_value_t = crate::instanz::spiegel::kontingent::EINSAETZE_VORGABE,
        value_parser = clap::value_parser!(u64).range(1..=1_000_000)
    )]
    pub instanz_spiegel_einsaetze_max: u64,

    /// Höchstens so viele GiB Inhalte (Anhänge, Pläne, Karten) holt der Abgleich je Kopplung
    /// (LLH-2184); begonnene laufen zu Ende, die Kopplung zeigt einen Hinweis.
    #[arg(
        long,
        env = "LIFELINE_INSTANZ_SPIEGEL_INHALT_GIB_MAX",
        default_value_t = crate::instanz::spiegel::kontingent::GIB_VORGABE,
        value_parser = clap::value_parser!(u64).range(1..=100_000)
    )]
    pub instanz_spiegel_inhalt_gib_max: u64,

    /// BYO-Zertifikat (PEM). Nur zusammen mit `--tls-key`. Gesetzt → höchste Präzedenz;
    /// fehlend/ungültig → fail-fast (kein stiller Fallback bei explizitem BYO).
    #[arg(long, env = "LIFELINE_TLS_CERT")]
    pub tls_cert: Option<String>,

    /// BYO-Private-Key (PEM), Partner von `--tls-cert`.
    #[arg(long, env = "LIFELINE_TLS_KEY")]
    pub tls_key: Option<String>,

    /// Bei mkcert-Nutzung die lokale CA per `mkcert -install` sicherstellen
    /// (mutiert den System-/Browser-Trust-Store, ggf. sudo). Default an, abschaltbar.
    #[arg(long, env = "LIFELINE_TLS_MKCERT_INSTALL", default_value_t = true)]
    pub tls_mkcert_install: bool,

    /// Optionaler zusätzlicher Hostname als SAN im generierten Cert (mkcert/rcgen),
    /// z.B. der DNS-/mDNS-Name des ELW-Servers. localhost + Bind-IP sind immer dabei.
    #[arg(long, env = "LIFELINE_TLS_HOSTNAME")]
    pub tls_hostname: Option<String>,

    /// OIDC-Issuer-URL des Identity-Providers (LFH-41, Inc. 3 SSO-Fundament). Discovery
    /// läuft NICHT beim Serverstart (Lazy, erst bei erster OIDC-Nutzung, dann gecacht) —
    /// dieses Feld ist reine Config, sein Setzen berührt kein Netz.
    #[arg(long, env = "LIFELINE_OIDC_ISSUER")]
    pub oidc_issuer: Option<String>,

    /// OIDC-Client-ID, mit der sich lifeline-hub beim IdP registriert hat (LFH-41).
    #[arg(long, env = "LIFELINE_OIDC_CLIENT_ID")]
    pub oidc_client_id: Option<String>,

    /// OIDC-Client-Secret (LFH-41). `GeheimesPasswort` maskiert es im `Debug` (wie
    /// `admin_password`/`karten_service_token`), damit es nicht versehentlich via
    /// `{config:?}` ins Log gelangt. Bleibt ausschließlich in der Config (nie in DB/API).
    #[arg(long, env = "LIFELINE_OIDC_CLIENT_SECRET")]
    pub oidc_client_secret: Option<GeheimesPasswort>,

    /// OIDC-Redirect-/Callback-URL, die beim IdP als Redirect-URI registriert ist (LFH-41).
    #[arg(long, env = "LIFELINE_OIDC_REDIRECT_URL")]
    pub oidc_redirect_url: Option<String>,

    /// WebAuthn-Relying-Party-ID (LFH-275, Increment 4): MUSS ein Hostname sein (keine IP) —
    /// `WebauthnBuilder` verlangt, dass `rp_id` eine effektive Domain von `rp_origin` ist.
    /// Fehlt sie/ist der Bau fehlerhaft, wird der Provider NICHT gelistet (eager Boot-
    /// Validierung, `main::run_server`). LAN-Deployment braucht einen Hostnamen (mDNS/DNS) +
    /// ein Cert, das ihn abdeckt (`--tls-hostname`).
    #[arg(long, env = "LIFELINE_WEBAUTHN_RP_ID")]
    pub webauthn_rp_id: Option<String>,

    /// WebAuthn-Relying-Party-Origin (LFH-275), z.B. `https://elw.local:8443`. Partner von
    /// `--webauthn-rp-id`.
    #[arg(long, env = "LIFELINE_WEBAUTHN_RP_ORIGIN")]
    pub webauthn_rp_origin: Option<String>,

    /// Vertrauenswürdige Reverse-Proxys (LFH-604), Komma-Liste aus Netzen und einzelnen
    /// Adressen, z. B. `172.16.0.0/12,10.0.0.7`. Nur wenn die TCP-Gegenstelle darin liegt, gilt
    /// die Client-Adresse aus `X-Forwarded-For` (von rechts, erster nicht vertrauenswürdiger
    /// Eintrag) — für die Anmelde-Bremse und `auth_audit`. **Ohne Angabe** gilt die
    /// Gegenstelle, und der Header wird nie gelesen.
    ///
    /// Verschiebt eine Vertrauensgrenze: wer aus einem gelisteten Netz verbindet, bestimmt die
    /// Quell-IP selbst. Nur die Adressen des Proxys eintragen, und den Port des Servers nicht
    /// zusätzlich an ihm vorbei erreichbar machen.
    #[arg(
        long,
        env = "LIFELINE_TRUSTED_PROXIES",
        value_delimiter = ',',
        value_parser = proxy_netz_parsen
    )]
    pub trusted_proxies: Vec<IpNet>,

    /// Bereiche eines CDN vor dem Reverse-Proxy (LLH-2080), z. B. die von Cloudflare; nur
    /// zusammen mit `--trusted-proxies`. Ein Eintrag daraus in `X-Forwarded-For` wird höchstens
    /// einmal übersprungen, der nächste ist der Client. Die CDN-Bereiche gehören hierher, nicht
    /// in `--trusted-proxies`: dort übersprungen, wählte ein eigener Worker im CDN seine Adresse
    /// frei.
    #[arg(
        long,
        env = "LIFELINE_CDN_PROXIES",
        value_delimiter = ',',
        value_parser = proxy_netz_parsen
    )]
    pub cdn_proxies: Vec<IpNet>,
}

/// Ein Eintrag der Proxy-Liste: Netz in CIDR-Form oder einzelne Adresse (dann `/32` bzw.
/// `/128`). Ein Hostname ist ein Fehler, damit ein Tippfehler den Start abbricht, statt still
/// jedem Proxy zu misstrauen; ebenso ein leerer Eintrag (leer gesetzte Variable, Komma am Ende).
///
/// IPv4-gemappte Netze (`::ffff:…`) sind ein Fehler: `extract::client_ip` vergleicht solche
/// Adressen als IPv4, der Eintrag griffe also nie.
fn proxy_netz_parsen(eintrag: &str) -> Result<IpNet, String> {
    let eintrag = eintrag.trim();
    let netz = eintrag
        .parse::<IpNet>()
        .or_else(|_| eintrag.parse::<IpAddr>().map(IpNet::from))
        .map(|netz| netz.trunc())
        .map_err(|_| format!("'{eintrag}' ist weder ein Netz (CIDR) noch eine IP-Adresse"))?;
    if let IpNet::V6(v6) = netz {
        if v6.addr().to_ipv4_mapped().is_some() {
            return Err(format!(
                "'{eintrag}' ist IPv4-gemappt — das Netz als IPv4 angeben (z. B. 172.16.0.0/12)"
            ));
        }
    }
    Ok(netz)
}

/// Der private Schlüssel des Geheimnisspeichers (LLH-2017), neu oder alt (LLH-2025). Ein eigener
/// Parser, weil clap den Wert sonst in die Fehlermeldung schriebe: ein Tippfehler im Schlüssel
/// landete im Log.
#[derive(Clone)]
struct GeheimnisSchluesselParser {
    flag: &'static str,
    env: &'static str,
}

impl GeheimnisSchluesselParser {
    const NEU: Self = GeheimnisSchluesselParser {
        flag: "--geheimnis-schluessel",
        env: "LIFELINE_GEHEIMNIS_SCHLUESSEL",
    };
    const ALT: Self = GeheimnisSchluesselParser {
        flag: "--geheimnis-schluessel-alt",
        env: "LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT",
    };
}

impl clap::builder::TypedValueParser for GeheimnisSchluesselParser {
    type Value = crate::adapter::geheimnis::GeheimnisSchluessel;

    fn parse_ref(
        &self,
        cmd: &clap::Command,
        _arg: Option<&clap::Arg>,
        wert: &std::ffi::OsStr,
    ) -> Result<Self::Value, clap::Error> {
        let fehler = |grund: &str| {
            clap::Error::raw(
                clap::error::ErrorKind::ValueValidation,
                format!("{} ({}): {grund}\n", self.flag, self.env),
            )
            .with_cmd(cmd)
        };
        wert.to_str()
            .ok_or_else(|| fehler("kein gültiges UTF-8"))?
            .parse()
            .map_err(|f: crate::adapter::geheimnis::SchluesselFehler| fehler(f.0))
    }
}

/// Eine Zeile für das Start-Log: `Warning` als `warn`, `Info` als `info`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartupMessage {
    Warning(String),
    Info(String),
}

impl Config {
    /// Was der Start zum Upload-Virenscan sagt (LLH-2189, QUER-07): ohne Scanner einmal einen
    /// Hinweis, `--clamav-fail-open` immer als Warnung (er verschiebt eine Vertrauensgrenze,
    /// `docs/betrieb/env-registry.md`), ebenso eine Adresse ohne das Feature `clamav`.
    pub fn clamav_startup_messages(&self) -> Vec<StartupMessage> {
        let mut meldungen = Vec::new();
        match &self.clamav_addr {
            None => meldungen.push(StartupMessage::Info(
                "Kein Virenscanner eingerichtet (--clamav-addr, LIFELINE_CLAMAV_ADDR): Uploads \
                 werden nicht gescannt"
                    .into(),
            )),
            Some(_) if !cfg!(feature = "clamav") => meldungen.push(StartupMessage::Warning(
                "LIFELINE_CLAMAV_ADDR ist gesetzt, aber die Binary wurde mit \
                 `--no-default-features` OHNE das (default-aktive) `clamav`-Feature gebaut — \
                 Uploads werden NICHT gescannt und je nach --clamav-fail-open abgelehnt \
                 (fail-closed, Default) oder ungeprüft durchgelassen. Für echtes Scannen den \
                 Default-Build verwenden (clamav ist an)."
                    .into(),
            )),
            Some(_) => {}
        }
        if self.clamav_fail_open {
            let wirkung = if self.clamav_addr.is_some() {
                "ist der Virenscanner nicht erreichbar, werden Uploads ungescannt angenommen \
                 statt mit 503 abgelehnt"
            } else {
                "wirkt ohne --clamav-addr nicht; mit Scanner würden Uploads bei dessen Ausfall \
                 ungescannt angenommen"
            };
            meldungen.push(StartupMessage::Warning(format!(
                "--clamav-fail-open (LIFELINE_CLAMAV_FAIL_OPEN) ist gesetzt: {wirkung}"
            )));
        }
        meldungen
    }

    /// Der Geheimnisspeicher der Adapter aus Wert oder Datei, neu und optional alt (LLH-2025).
    /// Liefert dazu Warnungen fürs Log (Schlüsseldatei für Gruppe oder andere lesbar). Ein
    /// Fehler bricht den Start ab und nennt Rolle und Pfad, nie einen Schlüssel. Nur beim
    /// Serverstart aufrufen: Subkommandos lesen keine Schlüsseldatei.
    pub fn load_geheimnisspeicher(
        &self,
    ) -> Result<(crate::adapter::geheimnis::Geheimnisspeicher, Vec<String>), String> {
        use crate::adapter::geheimnis::{self, Geheimnisspeicher};
        let mut warnungen = Vec::new();
        let mut aus = |wert: &Option<geheimnis::GeheimnisSchluessel>,
                       datei: &Option<std::path::PathBuf>,
                       flag: &str,
                       env: &str|
         -> Result<Option<geheimnis::GeheimnisSchluessel>, String> {
            if let Some(s) = wert {
                return Ok(Some(s.clone()));
            }
            let Some(pfad) = datei else {
                return Ok(None);
            };
            let s = geheimnis::read_schluesseldatei(pfad)
                .map_err(|f| format!("{flag} ({env}): {}: {f}", pfad.display()))?;
            if let Some(modus) = geheimnis::offener_modus(pfad) {
                warnungen.push(format!(
                    "Schlüsseldatei {} ist für Gruppe oder andere lesbar (Modus {modus:o}): \
                     chmod 600",
                    pfad.display()
                ));
            }
            Ok(Some(s))
        };
        let neu = aus(
            &self.geheimnis_schluessel,
            &self.geheimnis_schluessel_datei,
            "--geheimnis-schluessel-datei",
            "LIFELINE_GEHEIMNIS_SCHLUESSEL_DATEI",
        )?;
        let alt = aus(
            &self.geheimnis_schluessel_alt,
            &self.geheimnis_schluessel_alt_datei,
            "--geheimnis-schluessel-alt-datei",
            "LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT_DATEI",
        )?;
        if neu
            .as_ref()
            .is_some_and(|s| s.sorte() == crate::age_schluessel::Sorte::Klassisch)
        {
            warnungen.push(
                "Schlüssel des Geheimnisspeichers ist klassisch (AGE-SECRET-KEY-1…), nicht \
                 quantensicher; ab 1.0.0 nicht mehr angenommen. Wechsel: neuen mit \
                 age-keygen -pq erzeugen, bisherigen als LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT \
                 mitgeben (LLH-2638)"
                    .to_string(),
            );
        }
        let speicher = match (neu, alt) {
            (neu, None) => Geheimnisspeicher::new(neu),
            (None, Some(_)) => {
                return Err("alter Schlüssel des Geheimnisspeichers ohne neuen: erst \
                            LIFELINE_GEHEIMNIS_SCHLUESSEL oder \
                            LIFELINE_GEHEIMNIS_SCHLUESSEL_DATEI setzen"
                    .to_string())
            }
            (Some(neu), Some(alt)) => Geheimnisspeicher::new_wechsel(neu, alt)
                .map_err(|f| format!("LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT: {f}"))?,
        };
        Ok((speicher, warnungen))
    }
}

/// Ein Eintrag der Empfänger-Liste: ein öffentlicher X25519-Schlüssel von `age`. Ein leerer
/// Eintrag (leer gesetzte Variable, Komma am Ende) ist ein Fehler, wie bei `--trusted-proxies`:
/// sonst hielte jemand seine Sicherungen für verschlüsselt, die es nicht sind.
///
/// Ein eigener Parser statt einer Funktion, weil clap den Wert sonst in die Fehlermeldung
/// schreibt: steht dort versehentlich der PRIVATE Schlüssel, landete er im Log.
#[derive(Clone)]
struct BackupEmpfaengerParser;

impl clap::builder::TypedValueParser for BackupEmpfaengerParser {
    type Value = crate::age_schluessel::Empfaenger;

    fn parse_ref(
        &self,
        cmd: &clap::Command,
        _arg: Option<&clap::Arg>,
        wert: &std::ffi::OsStr,
    ) -> Result<Self::Value, clap::Error> {
        let fehler = |grund: &str| {
            clap::Error::raw(
                clap::error::ErrorKind::ValueValidation,
                format!("--backup-empfaenger (LIFELINE_BACKUP_EMPFAENGER): {grund}\n"),
            )
            .with_cmd(cmd)
        };
        let eintrag = wert
            .to_str()
            .ok_or_else(|| fehler("kein gültiges UTF-8"))?
            .trim();
        if eintrag.to_ascii_uppercase().starts_with("AGE-SECRET-KEY-") {
            return Err(fehler(
                "ein PRIVATER age-Schlüssel gehört nicht auf den Server; hier steht der \
                 öffentliche (age1pq1…)",
            ));
        }
        eintrag.parse().map_err(|_| {
            fehler(&format!(
                "'{eintrag}' ist kein öffentlicher age-Schlüssel (age1pq1…, aus age-keygen -pq)"
            ))
        })
    }
}

impl Config {
    /// Name dieser Instanz für gekoppelte Instanzen (LLH-1490): `--instanz-name`, sonst die
    /// WebAuthn-RP-ID, sonst „Lifeline Hub“.
    pub fn instanz_anzeigename(&self) -> String {
        [self.instanz_name.as_deref(), self.webauthn_rp_id.as_deref()]
            .into_iter()
            .flatten()
            .map(str::trim)
            .find(|n| !n.is_empty())
            .unwrap_or("Lifeline Hub")
            .chars()
            .take(120)
            .collect()
    }

    /// Der Kontakt für Web Push, wenn `--web-push` an ist (LLH-1223, design.md D1); `None` ohne
    /// Schalter. Mit Schalter ohne gültigen Kontakt bricht der Start mit Text ab.
    pub fn web_push_kontakt(&self) -> anyhow::Result<Option<String>> {
        if !self.web_push {
            return Ok(None);
        }
        let kontakt = self
            .web_push_kontakt
            .as_deref()
            .map(str::trim)
            .unwrap_or("");
        if kontakt.is_empty() {
            anyhow::bail!(
                "--web-push verlangt --web-push-kontakt (LIFELINE_WEB_PUSH_KONTAKT), \
                 etwa mailto:betrieb@example.org"
            );
        }
        crate::web_push::kontakt_pruefen(kontakt).map_err(anyhow::Error::msg)?;
        Ok(Some(kontakt.to_owned()))
    }

    /// Die CDN-Liste (`--cdn-proxies`, LLH-2080). Ohne `--trusted-proxies` bricht der Start ab:
    /// ohne vertrauten Proxy wird `X-Forwarded-For` nie gelesen, die Liste wirkte still nicht.
    pub fn cdn_proxies_checked(&self) -> anyhow::Result<&[IpNet]> {
        if !self.cdn_proxies.is_empty() && self.trusted_proxies.is_empty() {
            anyhow::bail!(
                "--cdn-proxies (LIFELINE_CDN_PROXIES) verlangt --trusted-proxies \
                 (LIFELINE_TRUSTED_PROXIES), die Adresse des Reverse-Proxys hinter dem CDN"
            );
        }
        Ok(&self.cdn_proxies)
    }

    /// Die Relais-Adresse für iOS-Push, wenn `--ios-push` an ist; `None` ohne Schalter. Nur
    /// `https` mit Host; sonst bricht der Start mit Text ab.
    pub fn ios_push_relais(&self) -> anyhow::Result<Option<reqwest::Url>> {
        if !self.ios_push {
            return Ok(None);
        }
        let text = self.ios_push_relais.trim();
        let url = reqwest::Url::parse(text)
            .map_err(|e| anyhow::anyhow!("--ios-push-relais ist keine Adresse: {e}"))?;
        if url.scheme() != "https" || url.host_str().is_none() {
            anyhow::bail!("--ios-push-relais muss eine https://-Adresse sein");
        }
        Ok(Some(url))
    }

    /// Der Betreiberkontakt für die Kennung ausgehender Abrufe (LLH-1547); `None` ohne Angabe
    /// oder bei leerer Angabe. Ein unzulässiger Kontakt bricht den Start mit Text ab.
    /// Prüft die Sicherungsschlüssel als Ganzes (LLH-2638, ADR-0190): eine Liste aus pq- und
    /// klassischen Schlüsseln bricht ab, weil age eine Datei nur an eine Sorte verschlüsselt.
    /// Liefert je klassischem Schlüssel eine Warnung (nicht quantensicher, ab 1.0.0 abgelehnt).
    pub fn pruefe_backup_empfaenger(&self) -> anyhow::Result<Vec<String>> {
        crate::age_schluessel::einheitlich(&self.backup_empfaenger).map_err(|grund| {
            anyhow::anyhow!("--backup-empfaenger (LIFELINE_BACKUP_EMPFAENGER): {grund}")
        })?;
        Ok(self
            .backup_empfaenger
            .iter()
            .filter(|e| !e.ist_pq())
            .map(|e| {
                format!(
                    "Sicherungsschlüssel {} ist klassisch (age1…), nicht quantensicher; ab 1.0.0 \
                     nicht mehr angenommen. Neuen mit age-keygen -pq erzeugen (LLH-2638)",
                    crate::adapter::geheimnis::fingerabdruck_von(e)
                )
            })
            .collect())
    }

    /// Liest die Konfiguration wie `Config::parse()` und merkt dazu, welche Internetdienste mit
    /// Vorgabe an ausdrücklich eingeschaltet sind ([`Self::ausdruecklich_an`], LLH-2680).
    pub fn lesen() -> Self {
        Self::aus_matches(Self::command().get_matches())
    }

    fn aus_matches(matches: clap::ArgMatches) -> Self {
        let mut config = Self::from_arg_matches(&matches).unwrap_or_else(|e| e.exit());
        let ausdruecklich = |id: &str| {
            matches!(
                matches.value_source(id),
                Some(ValueSource::CommandLine | ValueSource::EnvVariable)
            )
        };
        config.ausdruecklich_an = [
            (config.nina && ausdruecklich("nina"), "--nina"),
            (
                config.karten_auto_aktualisierung && ausdruecklich("karten_auto_aktualisierung"),
                "--karten-auto-aktualisierung",
            ),
        ]
        .into_iter()
        .filter_map(|(an, name)| an.then_some(name))
        .collect();
        config
    }

    /// Ohne Internet (`--internet false`, LLH-2680) darf kein Dienst eingeschaltet sein, der nur
    /// über das Internet geht. Ein Widerspruch bricht den Start ab; die Meldung nennt die Schalter.
    /// NINA und die Karten-Aktualisierung (Vorgabe an) folgen dem Schalter, solange sie niemand
    /// ausdrücklich einschaltet.
    pub fn pruefe_ohne_internet(&self) -> anyhow::Result<()> {
        if self.internet {
            return Ok(());
        }
        let an: Vec<&str> = [
            (self.kritis_extrakt, "--kritis-extrakt"),
            (self.web_push, "--web-push"),
            (self.ios_push, "--ios-push"),
            (self.passwort_leckpruefung, "--passwort-leckpruefung"),
        ]
        .into_iter()
        .filter_map(|(an, name)| an.then_some(name))
        .chain(self.ausdruecklich_an.iter().copied())
        .collect();
        if an.is_empty() {
            return Ok(());
        }
        anyhow::bail!(
            "--internet false (LIFELINE_INTERNET) verträgt sich nicht mit {}: Diese Dienste gehen nur \
             über das Internet.",
            an.join(", ")
        )
    }

    pub fn betreiber_kontakt(&self) -> anyhow::Result<Option<String>> {
        match self.betreiber_kontakt.as_deref().map(str::trim) {
            None | Some("") => Ok(None),
            Some(kontakt) => crate::ausgehend::kontakt_pruefen(kontakt)
                .map(Some)
                .map_err(anyhow::Error::msg),
        }
    }

    /// Ob Cookies prozessweit `Secure` tragen (LFH-603): bei eigenem TLS oder mit
    /// `--cookie-secure`. Eine Quelle für den Serverstart, statt `Secure` am TLS-Zweig zu hängen;
    /// hinter einem Proxy kommt die Erkennung je Anfrage dazu (`auth::session::SichererTransport`).
    pub fn cookies_secure(&self) -> bool {
        self.tls || self.cookie_secure
    }

    /// Ob Antworten `Strict-Transport-Security` tragen (LLH-2191): nur mit `--hsts` unter `--tls`.
    pub fn hsts_aktiv(&self) -> bool {
        self.tls && self.hsts
    }

    /// Wie das eingebettete Frontend die App-CSP trägt (`--csp-nur-bericht`, LLH-2234).
    pub fn csp_mode(&self) -> crate::schutzkoepfe::CspMode {
        if self.csp_nur_bericht {
            crate::schutzkoepfe::CspMode::ReportOnly
        } else {
            crate::schutzkoepfe::CspMode::Enforce
        }
    }
}

/// Subkommandos der lifeline-hub-Binary (neben dem Server-Standardlauf).
#[derive(Subcommand, Debug, Clone)]
pub enum Command {
    /// Konsistente Sicherung der Datenbank erstellen (auch im laufenden Betrieb).
    ///
    /// Mit `--backup-empfaenger` verschlüsselt (`.age` wird an `--out` angehängt, falls es
    /// fehlt).
    Backup {
        /// Zielpfad der Sicherungsdatei (darf noch nicht existieren).
        #[arg(long)]
        out: String,
        /// Trotz `--backup-empfaenger` eine Klartext-Sicherung schreiben (LFH-1002).
        #[arg(long)]
        unverschluesselt: bool,
    },
    /// Sicherung zurückspielen — ersetzt die aktuelle Datenbank.
    Restore {
        /// Pfad zur Sicherungsdatei.
        #[arg(long)]
        from: String,
        /// Ohne Rückfrage überschreiben.
        #[arg(long)]
        force: bool,
        /// Zusichern, dass kein Server mehr auf der Ziel-Datenbank verbunden ist.
        ///
        /// Nötig, wenn `-wal`/`-shm` neben der Ziel-DB liegen. Die sind das einzige
        /// verlässliche Indiz für eine offene Verbindung — nach einem Serverabsturz
        /// bleiben sie aber verwaist zurück, und genau dann will man restaurieren.
        /// Diese Unterscheidung kann nur ein Mensch treffen (LFH-251/F31).
        #[arg(long)]
        server_gestoppt: bool,
        /// `age`-Identitätsdatei mit dem privaten Schlüssel (`AGE-SECRET-KEY-PQ-1…`, klassisch
        /// `AGE-SECRET-KEY-1…`) für eine verschlüsselte Sicherung; `-` liest sie von stdin. Ist die Datei selbst mit einer
        /// Passphrase geschützt (`age -p`), wird die Passphrase von stdin gelesen (LFH-1002).
        #[arg(long)]
        identitaet: Option<String>,
    },
    /// Die ins Binary einkompilierte SQLite-Version ausgeben (LFH-233/G02).
    ///
    /// SQLite steckt als C-Amalgamation im Binary und wird von keinem System-Update
    /// erreicht — im Fall einer SQLite-CVE ist das die Zahl, die man braucht, um
    /// Betroffenheit zu beurteilen. Bewusst ein CLI-Subkommando und nicht `/api/health`:
    /// die Angabe geht Operatoren etwas an, nicht jeden, der den Port erreicht.
    SqliteVersion,
    /// Den Lizenztext ausgeben (LLH-1446, Quelle: `LICENSE`).
    Lizenz,
    /// Notfall: einem System-Admin, der seinen Passkey verloren hat, wieder Zugang geben
    /// (LLH-1493, ADR-0120).
    ///
    /// Entfernt seine Anmelde-Passkeys, setzt ein Einmalpasswort mit Wechselpflicht und beendet
    /// seine Sitzungen; die Admin-Spur hält es fest. Für den Fall, dass kein anderer Admin ihm in
    /// der Benutzerverwaltung ein Einmalpasswort geben kann.
    AdminZugangZuruecksetzen {
        /// Benutzername des Admins.
        benutzername: String,
    },
    /// Ein aktives Konto zum System-Admin seiner Organisation machen (LLH-2358, ADR-0140).
    ///
    /// Auch an einer Instanz mit mehreren Organisationen, wo die Benutzerverwaltung die Rolle nicht
    /// vergibt. Lieferungen vom Hub ändern die Rolle danach nicht mehr, bis ein Admin der
    /// Organisation sie in der Benutzerverwaltung ändert; die Admin-Spur hält es fest.
    AdminRolleVergeben {
        /// Benutzername des Kontos.
        benutzername: String,
    },
    /// Einem Konto die System-Rolle Admin nehmen, die `admin-rolle-vergeben` gesetzt hat
    /// (LLH-2358, ADR-0140).
    ///
    /// Danach entscheidet wieder der Hub über die Rolle. Der letzte aktive Admin einer
    /// Organisation bleibt; die Admin-Spur hält es fest.
    AdminRolleEntziehen {
        /// Benutzername des Kontos.
        benutzername: String,
    },
    /// Einer Kopie der Datenbank, die als zweite Instanz laufen soll, eine eigene Identität geben
    /// (LLH-2378, ADR-0179).
    ///
    /// Neue Kennung und neues Schlüsselpaar, alle Sitzungen beendet; die Admin-Spur jeder
    /// Organisation hält es fest. Kopplungen zu anderen Instanzen bleiben stehen und müssen neu
    /// gekoppelt werden: die Gegenstellen kennen nur den alten Schlüssel. Nie am Original
    /// ausführen, nur an der Kopie.
    InstanzIdentitaetErneuern {
        /// Zusichern, dass kein Server auf dieser Datenbank läuft: er hielte die alte Identität
        /// bis zum Neustart.
        #[arg(long)]
        server_gestoppt: bool,
    },
    /// Archiv eines Einsatzes (LLH-1494).
    Archiv {
        #[command(subcommand)]
        befehl: ArchivBefehl,
    },
    /// Ein Fremdsystem an einen Lifeline Hub anbinden (Maschinenzugang, LLH-1652). Für
    /// Betreiber eines Fremdsystems; der Hub selbst braucht dieses Kommando nicht.
    #[command(subcommand)]
    Zugang(ZugangCommand),
}

/// Befehle zum Archiv.
#[derive(Subcommand, Debug, Clone)]
pub enum ArchivBefehl {
    /// Einen Archivblock einspielen: der Einsatz erscheint bis zu 7 Tage lang schreibgeschützt.
    ///
    /// Der Block (`.age`, aus der Archivakte) wird mit einem privaten Archiv-Schlüssel der
    /// Organisation geöffnet, auf den Stand dieser Version gebracht und als Einsatz „aus dem
    /// Archiv“ übernommen. Die Admin-Spur hält es fest. Geht auch bei laufendem Server, mit
    /// dessen Version.
    Einspielen {
        /// Der Archivblock.
        #[arg(long)]
        datei: String,
        /// `age`-Identitätsdatei mit einem privaten Archiv-Schlüssel (`AGE-SECRET-KEY-PQ-1…`,
        /// klassisch `AGE-SECRET-KEY-1…`); `-` liest sie von stdin. Eine mit Passphrase
        /// geschützte Datei (`age -p`) fragt die Passphrase auf stdin ab.
        #[arg(long)]
        identitaet: String,
        /// Ziel-Organisation (ID); ohne Angabe die Organisation des Einsatzes.
        #[arg(long)]
        org: Option<i64>,
    },
    /// Fällige Löschersuchen für Personen an archivierten Einsätzen vollziehen (LLH-1712).
    ///
    /// Jeder Block des Archivs wird mit einem privaten Archiv-Schlüssel geöffnet, die Person darin
    /// geschwärzt und der Block an die geprüften Archiv-Schlüssel der Organisation neu
    /// verschlüsselt. Ältere Downloads lassen sich danach hier nicht mehr einspielen. Geht auch bei
    /// laufendem Server, mit dessen Version.
    Loeschersuchen {
        /// `age`-Identitätsdatei mit einem privaten Archiv-Schlüssel (`AGE-SECRET-KEY-PQ-1…`,
        /// klassisch `AGE-SECRET-KEY-1…`); `-` liest sie von stdin. Eine mit Passphrase
        /// geschützte Datei (`age -p`) fragt die Passphrase auf stdin ab.
        #[arg(long)]
        identitaet: String,
        /// Nur diesen Einsatz (ID); ohne Angabe alle mit fälligen Anträgen.
        #[arg(long)]
        einsatz: Option<i64>,
        /// Nur Einsätze dieser Organisation (ID). Ein Archiv-Schlüssel öffnet nur die Blöcke
        /// seiner Organisation; an einer Installation mit mehreren gehört die Angabe dazu.
        #[arg(long, conflicts_with = "einsatz")]
        org: Option<i64>,
    },
    /// Im Archiv eines Einsatzes nach einer Person suchen, um ihre Kennung für ein Löschersuchen
    /// zu finden (LLH-1712).
    ///
    /// Sucht im gültigen Block nach Name oder Kontakt, wie die Personensuche der Archivakte, und
    /// nennt Kennung und Namen nur hier im Terminal. Die Admin-Spur hält die Suche ohne Suchtext
    /// fest.
    Personen {
        /// Der archivierte Einsatz (ID, wie in der Adresse der Archivakte).
        #[arg(long)]
        einsatz: i64,
        /// `age`-Identitätsdatei mit einem privaten Archiv-Schlüssel; `-` liest sie von stdin.
        #[arg(long)]
        identitaet: String,
        /// Name oder Kontakt, mindestens 3 Zeichen.
        #[arg(long)]
        suche: String,
    },
    /// Archive an die geprüften Archiv-Schlüssel der Organisation neu verschlüsseln (LLH-2638).
    ///
    /// Nach dem Eintragen eines quantensicheren Schlüssels (`age1pq1…`) liegen ältere Blöcke noch
    /// an den bisherigen. Jeder solche Block wird mit einem privaten bisherigen Schlüssel
    /// geöffnet und unverändert an die geprüften Schlüssel neu verschlüsselt. Ältere Downloads
    /// lassen sich danach hier nicht mehr einspielen. Geht auch bei laufendem Server, mit dessen
    /// Version.
    Umschluesseln {
        /// `age`-Identitätsdatei mit einem privaten bisherigen Archiv-Schlüssel
        /// (`AGE-SECRET-KEY-1…` oder `AGE-SECRET-KEY-PQ-1…`); `-` liest sie von stdin. Eine mit
        /// Passphrase geschützte Datei (`age -p`) fragt die Passphrase auf stdin ab.
        #[arg(long)]
        identitaet: String,
        /// Nur diesen Einsatz (ID); ohne Angabe alle mit Blöcken an anderen Schlüsseln.
        #[arg(long)]
        einsatz: Option<i64>,
        /// Nur Einsätze dieser Organisation (ID). Ein Archiv-Schlüssel öffnet nur die Blöcke
        /// seiner Organisation; an einer Installation mit mehreren gehört die Angabe dazu.
        #[arg(long, conflicts_with = "einsatz")]
        org: Option<i64>,
    },
}

/// Unterkommandos von `lifeline-hub zugang`.
#[derive(Subcommand, Debug, Clone)]
pub enum ZugangCommand {
    /// Einmal-Code einlösen: erzeugt ein Schlüsselpaar, bindet es an den Zugang und legt die
    /// Schlüsseldatei ab (nur für den Besitzer lesbar, wird nie überschrieben).
    Redeem {
        /// Basisadresse des Hubs, z. B. `https://hub.example`.
        url: String,
        /// Einmal-Code von der Seite „Anbindungen“, z. B. `ABCD-EFGH-JKMN-PQRS`.
        code: String,
        /// Pfad der Schlüsseldatei.
        #[arg(long, default_value = "lifeline-zugang.json")]
        out: String,
    },
    /// Prüfroute `GET /api/v1/me` signiert aufrufen: zeigt Zugang, Org, Scopes und
    /// Uhrabweichung.
    Me {
        /// Pfad der Schlüsseldatei aus `redeem`.
        datei: String,
    },
    /// Lage `GET /api/v1/situation` signiert aufrufen (Recht „Lage lesen“): zeigt den Einsatz, den
    /// die Einsatzleitung für den Zugang freigegeben hat, oder `einsatz: null`.
    Lage {
        /// Pfad der Schlüsseldatei aus `redeem`.
        datei: String,
        /// Auch die Lagekarte ausgeben (GeoJSON); ohne den Schalter bleibt sie weg.
        #[arg(long)]
        karte: bool,
    },
    /// Laufende Einsätze der Org `GET /api/v1/organization/incidents` signiert aufrufen (Recht
    /// „Laufende Einsätze auflisten“): zeigt ihren Kopf, ohne Freigabe.
    Einsaetze {
        /// Pfad der Schlüsseldatei aus `redeem`.
        datei: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Serialisiert die Env-Manipulation in [`parse_hermetisch`]; `remove_var`/`set_var` wirken
    /// prozessweit.
    static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    /// Parst die Config so, als stünde **keine** `LIFELINE_*`- oder `OTEL_*`-Variable in der Umgebung.
    ///
    /// Jedes Feld mit `#[arg(env = "…")]` machte einen Default-Test sonst vom Prozess-Env abhängig,
    /// und über `mise.local.toml`/`.env` (auch aus Elternverzeichnissen) ist dort viel gesetzt. Die
    /// Isolation steht im Test statt im Gate-Wrapper, damit auch ein direkter `cargo test` grün
    /// bleibt.
    fn parse_hermetisch<I, T>(args: I) -> Config
    where
        I: IntoIterator<Item = T>,
        T: Into<std::ffi::OsString> + Clone,
    {
        // Ein vergifteter Mutex ist hier harmlos: der Guard schützt nur die Reihenfolge.
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let gesichert: Vec<(String, String)> = std::env::vars()
            .filter(|(k, _)| k.starts_with("LIFELINE_") || k.starts_with("OTEL_"))
            .collect();
        for (k, _) in &gesichert {
            std::env::remove_var(k);
        }
        let config = Config::aus_matches(Config::command().get_matches_from(args));
        for (k, v) in gesichert {
            std::env::set_var(k, v);
        }
        config
    }

    /// Wie [`parse_hermetisch`], aber mit genau EINER gesetzten Variablen.
    fn parse_mit_env(k: &str, v: &str, args: &[&str]) -> Config {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let gesichert: Vec<(String, String)> = std::env::vars()
            .filter(|(k, _)| k.starts_with("LIFELINE_") || k.starts_with("OTEL_"))
            .collect();
        for (k, _) in &gesichert {
            std::env::remove_var(k);
        }
        std::env::set_var(k, v);
        let config = Config::aus_matches(Config::command().get_matches_from(args));
        std::env::remove_var(k);
        for (k, v) in gesichert {
            std::env::set_var(k, v);
        }
        config
    }

    /// Wie [`parse_mit_env`], aber über `try_parse_from`: ein Parse-Fehler kommt als `Err` zurück,
    /// statt per `process::exit` das Test-Binary zu beenden. Die Umgebung wird auch im Fehlerfall
    /// wiederhergestellt.
    fn try_parse_mit_env(k: &str, v: &str, args: &[&str]) -> Result<Config, clap::Error> {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let gesichert: Vec<(String, String)> = std::env::vars()
            .filter(|(k, _)| k.starts_with("LIFELINE_") || k.starts_with("OTEL_"))
            .collect();
        for (k, _) in &gesichert {
            std::env::remove_var(k);
        }
        std::env::set_var(k, v);
        let ergebnis = Config::try_parse_from(args);
        std::env::remove_var(k);
        for (k, v) in gesichert {
            std::env::set_var(k, v);
        }
        ergebnis
    }

    /// Jeder Parse in diesen Tests läuft über die drei Helfer oben, also unter `ENV_LOCK`. Ein
    /// direkter `Config::parse_from` liest das Env ohne Sperre; setzt ein paralleler Test gerade
    /// `LIFELINE_DEMO_DATEN=1` (ungültig), beendet clap per `process::exit(2)` das ganze
    /// Test-Binary.
    #[test]
    fn parse_nur_ueber_die_gesperrten_helfer() {
        let quelle = include_str!("config.rs");
        let tests = &quelle[quelle.find("mod tests").expect("Testmodul vorhanden")..];
        // Die Muster zusammengesetzt, sonst zählte der Test seine eigenen Literale mit.
        let direkt = tests.matches(concat!("Config::", "parse_from(")).count()
            + tests
                .matches(concat!("Config::", "try_parse_from("))
                .count()
            + tests
                .matches(concat!("command().", "get_matches_from("))
                .count();
        assert_eq!(
            direkt, 3,
            "nur parse_hermetisch/parse_mit_env/try_parse_mit_env dürfen Config parsen — \
             neue Tests nehmen parse_hermetisch"
        );
    }

    /// NINA-Fachebene (LLH-2104): Vorgabe an; Flag und Umgebungsvariable schalten sie ab.
    #[test]
    fn nina_ist_vorgabe_an_und_abschaltbar() {
        assert!(parse_hermetisch(["lifeline-hub"]).nina);
        assert!(!parse_hermetisch(["lifeline-hub", "--nina", "false"]).nina);
        assert!(!parse_mit_env("LIFELINE_NINA", "false", &["lifeline-hub"]).nina);
        assert!(parse_mit_env("LIFELINE_NINA", "true", &["lifeline-hub"]).nina);
    }

    /// Server ohne Internet (LLH-2680): Vorgabe an, per Flag oder Umgebung abschaltbar.
    #[test]
    fn internet_ist_vorgabe_an_und_abschaltbar() {
        assert!(parse_hermetisch(["lifeline-hub"]).internet);
        assert!(!parse_hermetisch(["lifeline-hub", "--internet", "false"]).internet);
        assert!(!parse_mit_env("LIFELINE_INTERNET", "false", &["lifeline-hub"]).internet);
        assert!(parse_mit_env("LIFELINE_INTERNET", "true", &["lifeline-hub"]).internet);
    }

    /// Ohne Internet startet kein Dienst, der nur über das Internet geht (LLH-2680); NINA und die
    /// Karten-Aktualisierung (Vorgabe an) folgen dem Schalter und stören nur, wenn sie jemand
    /// ausdrücklich einschaltet.
    #[test]
    fn ohne_internet_verweigert_internetdienste() {
        assert!(parse_hermetisch(["lifeline-hub", "--internet", "false"])
            .pruefe_ohne_internet()
            .is_ok());
        assert!(parse_hermetisch(["lifeline-hub", "--web-push"])
            .pruefe_ohne_internet()
            .is_ok());
        for schalter in [
            &["--kritis-extrakt", "true"][..],
            &["--web-push"][..],
            &["--ios-push"][..],
            &["--passwort-leckpruefung"][..],
            &["--nina", "true"][..],
            &["--karten-auto-aktualisierung", "true"][..],
        ] {
            let mut args = vec!["lifeline-hub", "--internet", "false"];
            args.extend_from_slice(schalter);
            let fehler = parse_hermetisch(args)
                .pruefe_ohne_internet()
                .expect_err("Widerspruch bricht ab")
                .to_string();
            assert!(fehler.contains(schalter[0]), "{fehler}");
        }
        let fehler = parse_mit_env(
            "LIFELINE_NINA",
            "true",
            &["lifeline-hub", "--internet", "false"],
        )
        .pruefe_ohne_internet()
        .expect_err("auch aus der Umgebung");
        assert!(fehler.to_string().contains("--nina"), "{fehler}");
        assert!(parse_mit_env(
            "LIFELINE_NINA",
            "false",
            &["lifeline-hub", "--internet", "false"]
        )
        .pruefe_ohne_internet()
        .is_ok());
    }

    /// Instanzkopplung (LLH-1490): ohne Angabe meldet sich eine Instanz alle 60 s; unter zehn
    /// Sekunden ist kein gültiger Wert.
    #[test]
    fn instanz_melden_vorgabe_und_untergrenze() {
        let c = parse_hermetisch(["lifeline-hub"]);
        assert_eq!(c.instanz_melden_sekunden, 60);
        assert_eq!(c.instanz_name, None);
        assert_eq!(c.instanz_anzeigename(), "Lifeline Hub");
        let c = parse_hermetisch(["lifeline-hub", "--webauthn-rp-id", "hub.example.org"]);
        assert_eq!(c.instanz_anzeigename(), "hub.example.org");
        let c = parse_hermetisch(["lifeline-hub", "--instanz-name", "  ELW 1  "]);
        assert_eq!(c.instanz_anzeigename(), "ELW 1");
        assert!(
            try_parse_mit_env("LIFELINE_INSTANZ_MELDEN_SEKUNDEN", "9", &["lifeline-hub"]).is_err()
        );
        let c =
            try_parse_mit_env("LIFELINE_INSTANZ_MELDEN_SEKUNDEN", "10", &["lifeline-hub"]).unwrap();
        assert_eq!(c.instanz_melden_sekunden, 10);
    }

    /// Führung je Einsatz ist per Vorgabe aus (LLH-1491); Schalter und Umgebungsvariable.
    #[test]
    fn fuehrung_ist_vorgabe_aus() {
        assert!(!parse_hermetisch(["lifeline-hub"]).fuehrung);
        assert!(parse_hermetisch(["lifeline-hub", "--fuehrung"]).fuehrung);
        assert!(
            try_parse_mit_env("LIFELINE_FUEHRUNG", "true", &["lifeline-hub"])
                .unwrap()
                .fuehrung
        );
        assert!(try_parse_mit_env("LIFELINE_FUEHRUNG", "ja", &["lifeline-hub"]).is_err());
    }

    /// Der Abgleich der Einsätze läuft per Vorgabe alle 5 s (LLH-1492, D12), höchstens alle 2 s.
    #[test]
    fn instanz_spiegel_vorgabe_und_grenzen() {
        let c = parse_hermetisch(["lifeline-hub"]);
        assert_eq!(c.instanz_spiegel_sekunden, 5);
        assert!(
            try_parse_mit_env("LIFELINE_INSTANZ_SPIEGEL_SEKUNDEN", "1", &["lifeline-hub"]).is_err()
        );
        assert!(try_parse_mit_env(
            "LIFELINE_INSTANZ_SPIEGEL_SEKUNDEN",
            "601",
            &["lifeline-hub"]
        )
        .is_err());
        let c =
            try_parse_mit_env("LIFELINE_INSTANZ_SPIEGEL_SEKUNDEN", "2", &["lifeline-hub"]).unwrap();
        assert_eq!(c.instanz_spiegel_sekunden, 2);
    }

    /// Kontingent je Kopplung (LLH-2184): Vorgaben 2000 Spiegel-Einsätze und 20 GiB Inhalte,
    /// 0 ist kein gültiger Wert.
    #[test]
    fn instanz_spiegel_kontingent_vorgabe_und_grenzen() {
        let c = parse_hermetisch(["lifeline-hub"]);
        assert_eq!(c.instanz_spiegel_einsaetze_max, 2000);
        assert_eq!(c.instanz_spiegel_inhalt_gib_max, 20);
        assert!(try_parse_mit_env(
            "LIFELINE_INSTANZ_SPIEGEL_EINSAETZE_MAX",
            "0",
            &["lifeline-hub"]
        )
        .is_err());
        assert!(try_parse_mit_env(
            "LIFELINE_INSTANZ_SPIEGEL_INHALT_GIB_MAX",
            "0",
            &["lifeline-hub"]
        )
        .is_err());
        let c = try_parse_mit_env(
            "LIFELINE_INSTANZ_SPIEGEL_EINSAETZE_MAX",
            "5000",
            &["lifeline-hub"],
        )
        .unwrap();
        assert_eq!(c.instanz_spiegel_einsaetze_max, 5000);
        let c = parse_hermetisch(["lifeline-hub", "--instanz-spiegel-inhalt-gib-max", "50"]);
        assert_eq!(c.instanz_spiegel_inhalt_gib_max, 50);
    }

    /// Die Leckprüfung neuer Passwörter ist per Vorgabe aus (LLH-2284); die Env nimmt `true`.
    #[test]
    fn passwort_leckpruefung_vorgabe_aus() {
        assert!(!parse_hermetisch(["lifeline-hub"]).passwort_leckpruefung);
        assert!(
            parse_hermetisch(["lifeline-hub", "--passwort-leckpruefung"]).passwort_leckpruefung
        );
        assert!(
            parse_mit_env("LIFELINE_PASSWORT_LECKPRUEFUNG", "true", &["lifeline-hub"])
                .passwort_leckpruefung
        );
    }

    /// Web Push ist per Vorgabe aus (LLH-1223); mit Schalter ist der Kontakt Pflicht und muss
    /// `mailto:` oder `https://` sein.
    #[test]
    fn web_push_vorgabe_aus_und_mit_schalter_kontakt_pflicht() {
        let aus = parse_hermetisch(["lifeline-hub"]);
        assert!(!aus.web_push);
        assert_eq!(aus.web_push_kontakt().unwrap(), None);

        let ohne = parse_hermetisch(["lifeline-hub", "--web-push"]);
        let fehler = ohne.web_push_kontakt().unwrap_err().to_string();
        assert!(fehler.contains("--web-push-kontakt"), "{fehler}");

        let falsch = parse_hermetisch([
            "lifeline-hub",
            "--web-push",
            "--web-push-kontakt",
            "betrieb@example.org",
        ]);
        assert!(falsch.web_push_kontakt().is_err());
        let http = parse_hermetisch([
            "lifeline-hub",
            "--web-push",
            "--web-push-kontakt",
            "http://example.org",
        ]);
        assert!(http.web_push_kontakt().is_err());

        for gut in ["mailto:betrieb@example.org", "https://elw.example.org"] {
            let c = parse_hermetisch(["lifeline-hub", "--web-push", "--web-push-kontakt", gut]);
            assert_eq!(c.web_push_kontakt().unwrap().as_deref(), Some(gut));
        }
        assert!(parse_mit_env("LIFELINE_WEB_PUSH", "true", &["lifeline-hub"]).web_push);
        assert!(try_parse_mit_env("LIFELINE_WEB_PUSH", "1", &["lifeline-hub"]).is_err());
    }

    /// Der Betreiberkontakt ist optional (LLH-1547); gesetzt wird er getrimmt übernommen, ein
    /// unzulässiger Kontakt bricht den Start ab.
    #[test]
    fn betreiber_kontakt_optional_und_geprueft() {
        assert_eq!(
            parse_hermetisch(["lifeline-hub"])
                .betreiber_kontakt()
                .unwrap(),
            None
        );
        assert_eq!(
            parse_hermetisch(["lifeline-hub", "--betreiber-kontakt", "  "])
                .betreiber_kontakt()
                .unwrap(),
            None
        );
        let c = parse_mit_env(
            "LIFELINE_BETREIBER_KONTAKT",
            " betrieb@example.org ",
            &["lifeline-hub"],
        );
        assert_eq!(
            c.betreiber_kontakt().unwrap().as_deref(),
            Some("betrieb@example.org")
        );
        let falsch = parse_hermetisch(["lifeline-hub", "--betreiber-kontakt", "a (b)"]);
        let fehler = falsch.betreiber_kontakt().unwrap_err().to_string();
        assert!(fehler.contains("--betreiber-kontakt"), "{fehler}");
    }

    /// Der Demo-Import ist per Vorgabe aus und über Flag oder Env zuschaltbar. Die Env nimmt nur
    /// `true`/`false` — `1` bricht den Start laut ab (wie `LIFELINE_TLS`).
    #[test]
    fn demo_daten_vorgabe_aus_und_zuschaltbar() {
        assert!(!parse_hermetisch(["lifeline-hub"]).demo_daten);
        assert!(parse_hermetisch(["lifeline-hub", "--demo-daten"]).demo_daten);
        assert!(parse_mit_env("LIFELINE_DEMO_DATEN", "true", &["lifeline-hub"]).demo_daten);
        assert!(!parse_mit_env("LIFELINE_DEMO_DATEN", "false", &["lifeline-hub"]).demo_daten);
        assert!(
            try_parse_mit_env("LIFELINE_DEMO_DATEN", "1", &["lifeline-hub"]).is_err(),
            "LIFELINE_DEMO_DATEN=1 muss ein Parse-Fehler sein, kein stilles Aus"
        );
    }

    /// Die Lizenz gilt ohne Angabe als nicht angenommen (LLH-1447); die Env nimmt nur
    /// `true`/`false`.
    #[test]
    fn lizenz_vorgabe_nicht_angenommen_und_zuschaltbar() {
        assert!(!parse_hermetisch(["lifeline-hub"]).lizenz_akzeptiert);
        assert!(parse_hermetisch(["lifeline-hub", "--lizenz-akzeptiert"]).lizenz_akzeptiert);
        assert!(
            parse_mit_env("LIFELINE_LIZENZ_AKZEPTIERT", "true", &["lifeline-hub"])
                .lizenz_akzeptiert
        );
        assert!(
            try_parse_mit_env("LIFELINE_LIZENZ_AKZEPTIERT", "ja", &["lifeline-hub"]).is_err(),
            "LIFELINE_LIZENZ_AKZEPTIERT=ja muss ein Parse-Fehler sein, kein stilles Nein"
        );
    }

    /// CDN-Liste (LLH-2080): leer ohne Angabe, sonst wie die Proxy-Liste; nur mit ihr.
    #[test]
    fn cdn_proxies_vorgabe_leer_und_als_liste_setzbar() {
        let c = parse_hermetisch(["lifeline-hub"]);
        assert!(c.cdn_proxies.is_empty());
        assert!(c.cdn_proxies_checked().unwrap().is_empty());
        let c = try_parse_mit_env(
            "LIFELINE_CDN_PROXIES",
            "173.245.48.0/20,2a06:98c0::/29",
            &["lifeline-hub", "--trusted-proxies", "10.0.1.0/24"],
        )
        .unwrap();
        let erwartet: Vec<IpNet> = vec![
            "173.245.48.0/20".parse().unwrap(),
            "2a06:98c0::/29".parse().unwrap(),
        ];
        assert_eq!(c.cdn_proxies_checked().unwrap(), erwartet.as_slice());
        assert!(
            try_parse_mit_env("LIFELINE_CDN_PROXIES", "cloudflare", &["lifeline-hub"]).is_err()
        );
    }

    #[test]
    fn cdn_ohne_trusted_proxies_bricht_ab() {
        let c = try_parse_mit_env("LIFELINE_CDN_PROXIES", "173.245.48.0/20", &["lifeline-hub"])
            .unwrap();
        let fehler = c.cdn_proxies_checked().unwrap_err().to_string();
        assert!(fehler.contains("LIFELINE_TRUSTED_PROXIES"), "{fehler}");
    }

    /// Ohne Angabe ist die Proxy-Liste leer: dann bleibt die Gegenstelle die Quell-IP (LFH-604).
    /// Die Env nimmt eine Komma-Liste aus Netzen und einzelnen Adressen, Leerzeichen erlaubt.
    #[test]
    fn trusted_proxies_vorgabe_leer_und_als_liste_setzbar() {
        assert!(parse_hermetisch(["lifeline-hub"])
            .trusted_proxies
            .is_empty());

        let c = parse_mit_env(
            "LIFELINE_TRUSTED_PROXIES",
            "172.16.0.0/12, 10.0.0.7,fd00::/64",
            &["lifeline-hub"],
        );
        let erwartet: Vec<ipnet::IpNet> = ["172.16.0.0/12", "10.0.0.7/32", "fd00::/64"]
            .iter()
            .map(|n| n.parse().unwrap())
            .collect();
        assert_eq!(c.trusted_proxies, erwartet);

        let c = parse_hermetisch(["lifeline-hub", "--trusted-proxies", "192.0.2.1"]);
        assert_eq!(c.trusted_proxies, vec!["192.0.2.1/32".parse().unwrap()]);

        assert!(
            try_parse_mit_env("LIFELINE_TRUSTED_PROXIES", "traefik", &["lifeline-hub"]).is_err(),
            "ein Hostname ist kein Netz: laut abbrechen statt still alles zu misstrauen"
        );
        assert!(
            try_parse_mit_env("LIFELINE_TRUSTED_PROXIES", "", &["lifeline-hub"]).is_err(),
            "leer gesetzt bricht ab — wer keine Liste will, lässt die Variable weg"
        );
        assert!(
            try_parse_mit_env("LIFELINE_TRUSTED_PROXIES", "10.0.0.7,", &["lifeline-hub"]).is_err(),
            "ein Komma am Ende ist ein leerer Eintrag"
        );
        assert!(
            try_parse_mit_env(
                "LIFELINE_TRUSTED_PROXIES",
                "::ffff:172.16.0.0/108",
                &["lifeline-hub"]
            )
            .is_err(),
            "ein IPv4-gemapptes Netz griffe nie und wird abgewiesen"
        );
    }

    /// Der KRITIS-Import ist per Vorgabe an und auf beiden Wegen abschaltbar.
    #[test]
    fn kritis_extrakt_default_aus_und_einschaltbar() {
        let c = parse_hermetisch(["lifeline-hub"]);
        assert!(!c.kritis_extrakt);
        assert_eq!(
            c.kritis_extrakt_url,
            "https://download.geofabrik.de/europe/germany-latest.osm.pbf"
        );
        assert_eq!(c.kritis_extrakt_intervall_stunden, 168);
        assert!(parse_hermetisch(["lifeline-hub", "--kritis-extrakt", "true"]).kritis_extrakt);
        assert!(parse_mit_env("LIFELINE_KRITIS_EXTRAKT", "true", &["lifeline-hub"]).kritis_extrakt);
        assert!(!parse_hermetisch(["lifeline-hub", "--kritis-extrakt", "false"]).kritis_extrakt);
        let c = parse_mit_env(
            "LIFELINE_KRITIS_EXTRAKT_INTERVALL_STUNDEN",
            "24",
            &["lifeline-hub"],
        );
        assert_eq!(c.kritis_extrakt_intervall_stunden, 24);
    }

    /// LFH-993: Die Automatik der Offline-Karten ist per Vorgabe an (alle 6 h), auf beiden Wegen
    /// abschaltbar, und der Prüfabstand bleibt in 1…168 Stunden.
    /// LLH-2522: ohne Variable kein Collector, Text-Log und der Standardname; der Endpunkt kommt
    /// aus der Standardvariable von OpenTelemetry.
    #[test]
    fn telemetrie_vorgabe_aus_und_endpunkt_aus_der_umgebung() {
        let c = parse_hermetisch(["lifeline-hub"]);
        assert_eq!(c.otel_exporter_otlp_endpoint, None);
        assert_eq!(c.otel_service_name, "lifeline-hub");
        assert_eq!(c.log_format, lifeline_telemetry::LogFormat::Text);
        let c = parse_mit_env(
            "OTEL_EXPORTER_OTLP_ENDPOINT",
            "http://otel-gateway:4318",
            &["lifeline-hub", "--log-format", "json"],
        );
        assert_eq!(
            c.otel_exporter_otlp_endpoint.as_deref(),
            Some("http://otel-gateway:4318")
        );
        assert_eq!(c.log_format, lifeline_telemetry::LogFormat::Json);
        assert!(try_parse_mit_env("LIFELINE_LOG_FORMAT", "logfmt", &["lifeline-hub"]).is_err());
    }

    #[test]
    fn karten_auto_aktualisierung_vorgabe_an_und_abschaltbar() {
        let c = parse_hermetisch(["lifeline-hub"]);
        assert!(c.karten_auto_aktualisierung);
        assert_eq!(c.karten_auto_aktualisierung_intervall_stunden, 6);
        assert!(
            !parse_hermetisch(["lifeline-hub", "--karten-auto-aktualisierung", "false"])
                .karten_auto_aktualisierung
        );
        assert!(
            !parse_mit_env(
                "LIFELINE_KARTEN_AUTO_AKTUALISIERUNG",
                "false",
                &["lifeline-hub"]
            )
            .karten_auto_aktualisierung
        );
        let c = parse_mit_env(
            "LIFELINE_KARTEN_AUTO_AKTUALISIERUNG_INTERVALL_STUNDEN",
            "24",
            &["lifeline-hub"],
        );
        assert_eq!(c.karten_auto_aktualisierung_intervall_stunden, 24);
        for falsch in ["0", "169"] {
            assert!(
                try_parse_mit_env(
                    "LIFELINE_KARTEN_AUTO_AKTUALISIERUNG_INTERVALL_STUNDEN",
                    falsch,
                    &["lifeline-hub"]
                )
                .is_err(),
                "Prüfabstand {falsch} h liegt außerhalb 1…168"
            );
        }
    }

    /// LFH-1100: die Zusicherung externer Verschlüsselung ist aus, bis Flag oder Env sie setzen.
    #[test]
    fn datentraeger_verschluesselung_extern() {
        assert!(!parse_hermetisch(["lifeline-hub"]).datentraeger_verschluesselung_extern);
        assert!(
            parse_hermetisch(["lifeline-hub", "--datentraeger-verschluesselung-extern"])
                .datentraeger_verschluesselung_extern
        );
        assert!(
            parse_mit_env(
                "LIFELINE_DATENTRAEGER_VERSCHLUESSELUNG_EXTERN",
                "true",
                &["lifeline-hub"]
            )
            .datentraeger_verschluesselung_extern
        );
    }

    #[test]
    fn defaults_are_applied() {
        let config = parse_hermetisch(["lifeline-hub"]);
        assert_eq!(config.db_path, "lifeline.db");
        assert_eq!(config.bind, "127.0.0.1:8080");
    }

    /// LFH-1000: ohne Angabe gilt der eingebettete HEIC-Decoder; Flag und Env setzen das
    /// Austauschverzeichnis.
    #[test]
    fn heic_decoder_verzeichnis() {
        assert!(parse_hermetisch(["lifeline-hub"])
            .heic_decoder_verzeichnis
            .is_none());
        let c = parse_hermetisch(["lifeline-hub", "--heic-decoder-verzeichnis", "/opt/libheif"]);
        assert_eq!(
            c.heic_decoder_verzeichnis.as_deref(),
            Some(std::path::Path::new("/opt/libheif"))
        );
        let c = parse_mit_env(
            "LIFELINE_HEIC_DECODER_VERZEICHNIS",
            "/srv/libheif",
            &["lifeline-hub"],
        );
        assert_eq!(
            c.heic_decoder_verzeichnis.as_deref(),
            Some(std::path::Path::new("/srv/libheif"))
        );
    }

    #[test]
    fn cli_flags_override_defaults() {
        let config = parse_hermetisch(["lifeline-hub", "--bind", "0.0.0.0:9000"]);
        assert_eq!(config.bind, "0.0.0.0:9000");
    }

    #[test]
    fn db_path_flag_overrides_default() {
        let config = parse_hermetisch(["lifeline-hub", "--db-path", "/tmp/test.db"]);
        assert_eq!(config.db_path, "/tmp/test.db");
    }

    #[test]
    fn tls_defaults_und_flags() {
        let c = parse_hermetisch(["lifeline-hub"]);
        assert!(!c.tls, "TLS ist per Default aus (HTTP-Bestand)");
        assert!(c.tls_mkcert_install, "mkcert-install Default an");
        assert!(c.tls_cert.is_none() && c.tls_key.is_none());

        let c = parse_hermetisch([
            "lifeline-hub",
            "--tls",
            "--tls-cert",
            "/c.pem",
            "--tls-key",
            "/k.pem",
            "--tls-hostname",
            "elw.local",
        ]);
        assert!(c.tls);
        assert_eq!(c.tls_cert.as_deref(), Some("/c.pem"));
        assert_eq!(c.tls_key.as_deref(), Some("/k.pem"));
        assert_eq!(c.tls_hostname.as_deref(), Some("elw.local"));
    }

    /// Das Test-Doppel des Ausgangs (LLH-2093) ist aus und nur per Flag zuschaltbar, nie per Umgebung.
    #[test]
    fn ausgang_testzusteller_vorgabe_aus_und_nur_per_flag() {
        assert!(!parse_hermetisch(["lifeline-hub"]).ausgang_testzusteller);
        assert!(
            parse_hermetisch(["lifeline-hub", "--ausgang-testzusteller"]).ausgang_testzusteller
        );
    }

    /// Das Wetter-Doppel (LLH-2523) ist aus und nur per Flag zuschaltbar, nie per Umgebung.
    #[test]
    fn wetter_doppel_vorgabe_aus_und_nur_per_flag() {
        assert!(!parse_hermetisch(["lifeline-hub"]).wetter_doppel);
        assert!(parse_hermetisch(["lifeline-hub", "--wetter-doppel"]).wetter_doppel);
    }

    #[test]
    fn ohne_aussennetz_vorgabe_aus_und_nur_per_flag() {
        assert!(!parse_hermetisch(["lifeline-hub"]).ohne_aussennetz);
        assert!(parse_hermetisch(["lifeline-hub", "--ohne-aussennetz"]).ohne_aussennetz);
    }

    /// Die App-CSP gilt scharf; `--csp-nur-bericht` ist der Notausgang (LLH-2234, ADR-0127).
    #[test]
    fn csp_nur_bericht_vorgabe_aus() {
        use crate::schutzkoepfe::CspMode;
        assert_eq!(
            parse_hermetisch(["lifeline-hub"]).csp_mode(),
            CspMode::Enforce
        );
        assert_eq!(
            parse_hermetisch(["lifeline-hub", "--csp-nur-bericht"]).csp_mode(),
            CspMode::ReportOnly
        );
        assert_eq!(
            parse_mit_env("LIFELINE_CSP_NUR_BERICHT", "true", &["lifeline-hub"]).csp_mode(),
            CspMode::ReportOnly
        );
    }

    /// HSTS nur auf Wunsch (LLH-2191, ADR-0127): `--hsts` wirkt nur unter `--tls`, Vorgabe aus.
    #[test]
    fn hsts_aktiv_nur_mit_tls() {
        assert!(!parse_hermetisch(["lifeline-hub"]).hsts_aktiv());
        assert!(!parse_hermetisch(["lifeline-hub", "--hsts"]).hsts_aktiv());
        assert!(!parse_hermetisch(["lifeline-hub", "--tls"]).hsts_aktiv());
        assert!(parse_hermetisch(["lifeline-hub", "--tls", "--hsts"]).hsts_aktiv());
        assert!(parse_mit_env("LIFELINE_HSTS", "true", &["lifeline-hub", "--tls"]).hsts_aktiv());
    }

    /// Einwurf ohne TLS (ADR-0023): Vorgabe aus, per Flag und per Umgebung an.
    #[test]
    fn einwurf_allow_http_vorgabe_aus_und_zuschaltbar() {
        assert!(!parse_hermetisch(["lifeline-hub"]).einwurf_allow_http);
        assert!(parse_hermetisch(["lifeline-hub", "--einwurf-allow-http"]).einwurf_allow_http);
        assert!(
            parse_mit_env("LIFELINE_EINWURF_ALLOW_HTTP", "true", &["lifeline-hub"])
                .einwurf_allow_http
        );
        assert!(
            !parse_mit_env("LIFELINE_EINWURF_ALLOW_HTTP", "false", &["lifeline-hub"])
                .einwurf_allow_http
        );
    }

    /// Dokumenten-Eingang ohne TLS (ADR-0173): Vorgabe aus, per Flag und per Umgebung an.
    #[test]
    fn dokument_eingang_allow_http_vorgabe_aus_und_zuschaltbar() {
        assert!(!parse_hermetisch(["lifeline-hub"]).dokument_eingang_allow_http);
        assert!(
            parse_hermetisch(["lifeline-hub", "--dokument-eingang-allow-http"])
                .dokument_eingang_allow_http
        );
        assert!(
            parse_mit_env(
                "LIFELINE_DOKUMENT_EINGANG_ALLOW_HTTP",
                "true",
                &["lifeline-hub"]
            )
            .dokument_eingang_allow_http
        );
    }

    /// LFH-603: `Secure` ohne eigenes TLS (hinter einem TLS-Proxy). Vorgabe aus, damit der lokale
    /// HTTP-Betrieb unverändert bleibt; die Env nimmt nur `true`/`false` (wie `LIFELINE_TLS`).
    #[test]
    fn cookie_secure_vorgabe_aus_und_zuschaltbar() {
        assert!(!parse_hermetisch(["lifeline-hub"]).cookie_secure);
        assert!(parse_hermetisch(["lifeline-hub", "--cookie-secure"]).cookie_secure);
        assert!(parse_mit_env("LIFELINE_COOKIE_SECURE", "true", &["lifeline-hub"]).cookie_secure);
        assert!(!parse_mit_env("LIFELINE_COOKIE_SECURE", "false", &["lifeline-hub"]).cookie_secure);
        assert!(
            try_parse_mit_env("LIFELINE_COOKIE_SECURE", "1", &["lifeline-hub"]).is_err(),
            "LIFELINE_COOKIE_SECURE=1 muss ein Parse-Fehler sein, kein stilles Aus"
        );
    }

    /// Eigenes TLS oder der Proxy-Schalter machen die Cookies `Secure`, sonst bleiben sie es nicht.
    #[test]
    fn cookies_secure_folgt_tls_oder_schalter() {
        assert!(!parse_hermetisch(["lifeline-hub"]).cookies_secure());
        assert!(parse_hermetisch(["lifeline-hub", "--tls"]).cookies_secure());
        assert!(parse_hermetisch(["lifeline-hub", "--cookie-secure"]).cookies_secure());
    }

    #[test]
    fn offline_katalog_ist_shortbread_de() {
        let katalog = default_offline_katalog();
        assert!(!katalog.is_empty());
        for e in &katalog {
            assert!(e.url.starts_with("https://"), "nur https: {}", e.url);
            assert_eq!(e.kachel_schema, "shortbread", "nur Shortbread-Schema");
            assert!(!e.lizenz.is_empty(), "Attribution Pflicht: {}", e.name);
            assert!(e.groesse > 0, "Größe für Plattenplatz-Check: {}", e.name);
        }
        assert!(katalog.iter().any(|e| e.region.starts_with("DE")));
    }

    #[test]
    fn katalog_ohne_unbaubares_dach() {
        let k = default_offline_katalog();
        assert!(
            !k.iter().any(|e| e.url.contains("dach")),
            "DACH ist kein einzelner Extrakt (v1)"
        );
        assert!(!k
            .iter()
            .any(|e| e.region == "DACH" || e.gruppe.as_deref() == Some("DACH")));
    }

    #[test]
    fn katalog_eintrag_sha256_pin_konsistent_und_serialisiert() {
        // Pin-Konsistenz (LLH-1546): die einkompilierte Baseline ist ungepinnt (sha256 None) und
        // zeigt auf den Vorgabe-Bucket, nie auf einen TODO-Platzhalter. Ladbar wird ein Eintrag
        // nur über das Manifest mit Prüfsumme.
        for e in default_offline_katalog() {
            assert!(
                e.url
                    .starts_with(&format!("{}/", crate::karte::katalog::KARTEN_BASIS_URL)),
                "Baseline-URL außerhalb des Vorgabe-Buckets: {} ({})",
                e.name,
                e.url
            );
            assert!(!e.url.contains("TODO"), "TODO-Platzhalter: {}", e.name);
            assert!(
                !crate::config::eintrag_ist_lieferbar(&e),
                "Baseline ohne Manifest-Pin darf nicht ladbar sein: {}",
                e.name
            );
            if let Some(h) = &e.sha256 {
                assert_eq!(h.len(), 64, "sha256 muss 64 hex sein: {}", e.name);
                assert!(
                    h.chars()
                        .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()),
                    "sha256 lowercase-hex: {}",
                    e.name
                );
            }
        }
        // Mit gesetztem Pin landet der Hash im JSON (Frontend-Kontrakt).
        let mit_pin = OfflineKatalogEintrag {
            name: "x".into(),
            url: "https://e/x.mbtiles".into(),
            region: "DE".into(),
            groesse: 1,
            lizenz: "l".into(),
            kachel_schema: "shortbread".into(),
            quelle: "q".into(),
            sha256: Some("abc123".into()),
            gruppe: None,
            adressindex: None,
        };
        let j = serde_json::to_string(&mit_pin).unwrap();
        assert!(j.contains("\"sha256\":\"abc123\""), "sha256 im JSON: {j}");
    }

    // Test-Helfer für die Merge-Tests.
    fn eintrag(name: &str, url: &str, sha256: Option<String>) -> OfflineKatalogEintrag {
        OfflineKatalogEintrag {
            name: name.into(),
            url: url.into(),
            region: "DE".into(),
            groesse: 1_000,
            lizenz: "© OSM (ODbL)".into(),
            kachel_schema: "shortbread".into(),
            quelle: "test".into(),
            sha256,
            gruppe: None,
            adressindex: None,
        }
    }

    #[test]
    fn merge_katalog_override_ergaenzt_und_verwirft_ungueltige() {
        let compiled = vec![
            eintrag(
                "Deutschland (Shortbread)",
                "https://TODO-x/de.mbtiles",
                None,
            ),
            eintrag("Bayern", "https://TODO-x/by.mbtiles", None),
        ];
        let remote = vec![
            // Override „Deutschland": echter Pin ersetzt den Platzhalter.
            eintrag(
                "Deutschland (Shortbread)",
                "https://mirror.example/de.mbtiles",
                Some("a".repeat(64)),
            ),
            // Neuer Eintrag: wird angehängt.
            eintrag(
                "DACH",
                "https://mirror.example/dach.mbtiles",
                Some("b".repeat(64)),
            ),
            // Ungültig (halb-gepinnt: echte URL ohne sha256) → verworfen.
            eintrag("Sachsen", "https://mirror.example/sn.mbtiles", None),
        ];
        let out = merge_offline_katalog(compiled, Some(remote));
        let de = out
            .iter()
            .find(|e| e.name == "Deutschland (Shortbread)")
            .unwrap();
        assert_eq!(
            de.url, "https://mirror.example/de.mbtiles",
            "Remote-Pin überschreibt Platzhalter"
        );
        assert!(
            out.iter().any(|e| e.name == "DACH"),
            "neuer Remote-Eintrag ergänzt"
        );
        assert!(
            out.iter().any(|e| e.name == "Bayern"),
            "compiled-in bleibt erhalten"
        );
        assert!(
            !out.iter().any(|e| e.name == "Sachsen"),
            "halb-gepinnter Remote-Eintrag verworfen"
        );
    }

    #[test]
    fn merge_katalog_ohne_remote_ist_identisch() {
        let compiled = vec![eintrag("Bayern", "https://TODO-x/by.mbtiles", None)];
        assert_eq!(
            merge_offline_katalog(compiled.clone(), None).len(),
            compiled.len()
        );
    }

    #[test]
    fn offline_katalog_ist_kuratiert_und_gruppiert() {
        let k = default_offline_katalog();
        assert!(
            k.len() >= 3,
            "kuratierter Katalog mit mehreren Regionen: {}",
            k.len()
        );
        assert!(
            k.iter().all(|e| e.gruppe.is_some()),
            "jeder Eintrag hat eine UX-Gruppe"
        );
        assert!(k
            .iter()
            .any(|e| e.region == "DE" && e.name.contains("Deutschland")));
    }

    #[test]
    fn bootstrap_defaults_und_optionales_passwort() {
        let config = parse_hermetisch(["lifeline-hub"]);
        assert_eq!(config.org_name, "Meine Organisation");
        assert_eq!(config.admin_user, "admin");
        assert!(config.admin_password.is_none());

        let config = parse_hermetisch(["lifeline-hub", "--admin-password", "geheim123"]);
        assert_eq!(
            config.admin_password.as_ref().map(|p| p.als_str()),
            Some("geheim123")
        );
    }

    #[test]
    fn admin_password_wird_im_debug_maskiert() {
        let config = parse_hermetisch(["lifeline-hub", "--admin-password", "geheim123"]);
        let ausgabe = format!("{config:?}");
        assert!(
            !ausgabe.contains("geheim123"),
            "Passwort darf nicht im Debug stehen"
        );
        assert!(ausgabe.contains("***"));
    }

    #[test]
    fn karten_service_token_wird_im_debug_maskiert() {
        let config =
            parse_hermetisch(["lifeline-hub", "--karten-service-token", "svc-token-geheim"]);
        let ausgabe = format!("{config:?}");
        assert!(
            !ausgabe.contains("svc-token-geheim"),
            "Service-Token darf nicht im Debug stehen"
        );
        assert!(ausgabe.contains("***"));
    }

    #[test]
    fn oidc_config_defaults_sind_none() {
        let config = parse_hermetisch(["lifeline-hub"]);
        assert!(config.oidc_issuer.is_none());
        assert!(config.oidc_client_id.is_none());
        assert!(config.oidc_client_secret.is_none());
        assert!(config.oidc_redirect_url.is_none());
    }

    #[test]
    fn oidc_client_secret_wird_im_debug_maskiert() {
        let config = parse_hermetisch([
            "lifeline-hub",
            "--oidc-issuer",
            "https://idp.example",
            "--oidc-client-id",
            "cid",
            "--oidc-client-secret",
            "geheimes-oidc-secret",
            "--oidc-redirect-url",
            "https://hub.example/api/auth/oidc/callback",
        ]);
        assert_eq!(config.oidc_issuer.as_deref(), Some("https://idp.example"));
        assert_eq!(config.oidc_client_id.as_deref(), Some("cid"));
        assert_eq!(
            config.oidc_redirect_url.as_deref(),
            Some("https://hub.example/api/auth/oidc/callback")
        );
        let ausgabe = format!("{config:?}");
        assert!(
            !ausgabe.contains("geheimes-oidc-secret"),
            "Client-Secret darf nicht im Debug stehen"
        );
        assert!(ausgabe.contains("***"));
    }

    /// LLH-2222: Betreiber als Komma-Liste über Flag oder Variable; ohne Angabe leer.
    #[test]
    fn betreiber_als_liste_setzbar() {
        assert!(parse_hermetisch(["lifeline-hub"]).betreiber.is_empty());
        let c = parse_hermetisch(["lifeline-hub", "--betreiber", "technik,notfall"]);
        assert_eq!(c.betreiber, vec!["technik", "notfall"]);
    }

    /// LFH-1002: Empfänger als Komma-Liste über Flag oder Variable; ohne Angabe leer.
    #[test]
    fn backup_empfaenger_als_liste_setzbar() {
        let haupt = crate::age_schluessel::neue_identitaet()
            .to_public()
            .to_string();
        let notfall = crate::age_schluessel::neue_identitaet()
            .to_public()
            .to_string();

        assert!(parse_hermetisch(["lifeline-hub"])
            .backup_empfaenger
            .is_empty());

        let c = parse_hermetisch([
            "lifeline-hub",
            "--backup-empfaenger",
            &format!("{haupt},{notfall}"),
        ]);
        assert_eq!(c.backup_empfaenger.len(), 2);
        assert_eq!(c.backup_empfaenger[0].to_string(), haupt);

        let c = parse_mit_env(
            "LIFELINE_BACKUP_EMPFAENGER",
            &format!("{haupt}, {notfall}"),
            &["lifeline-hub"],
        );
        assert_eq!(c.backup_empfaenger[1].to_string(), notfall);
    }

    /// Ein Tippfehler oder ein leerer Eintrag bricht den Start ab, statt still Klartext zu
    /// sichern.
    #[test]
    fn ungueltiger_backup_empfaenger_bricht_den_start_ab() {
        let oeffentlich = crate::age_schluessel::neue_identitaet()
            .to_public()
            .to_string();
        for (fall, wert) in [
            ("Tippfehler", "age1kaputt".to_owned()),
            ("leer", String::new()),
            ("Komma am Ende", format!("{oeffentlich},")),
        ] {
            assert!(
                try_parse_mit_env("LIFELINE_BACKUP_EMPFAENGER", &wert, &["lifeline-hub"]).is_err(),
                "{fall} muss den Start abbrechen"
            );
        }
    }

    /// Ein privater Schlüssel an der Stelle des öffentlichen bricht den Start ab, ohne dass die
    /// Fehlermeldung (und damit das Log) ihn wiederholt.
    #[test]
    fn privater_schluessel_als_empfaenger_steht_nicht_im_fehler() {
        let privat = {
            use age::secrecy::ExposeSecret;
            crate::age_schluessel::neue_identitaet()
                .to_string()
                .expose_secret()
                .to_owned()
        };
        let fehler = try_parse_mit_env("LIFELINE_BACKUP_EMPFAENGER", &privat, &["lifeline-hub"])
            .err()
            .expect("ein privater Schlüssel muss den Start abbrechen")
            .to_string();
        let geheim_im_fehler = fehler.contains(&privat[16..]);
        assert!(
            !geheim_im_fehler,
            "die Meldung darf den Schlüssel nicht nennen"
        );
        assert!(fehler.contains("PRIVATER"));
    }

    fn geheimnis_text(s: &crate::adapter::geheimnis::GeheimnisSchluessel) -> String {
        use age::secrecy::ExposeSecret;
        s.to_secret_string().expose_secret().to_owned()
    }

    /// Eine Schlüsseldatei mit Modus `modus` in einem eigenen Verzeichnis.
    fn schluesseldatei(
        s: &crate::adapter::geheimnis::GeheimnisSchluessel,
        modus: u32,
    ) -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let pfad = dir.path().join("geheimnis.key");
        std::fs::write(&pfad, format!("# public key: x\n{}\n", geheimnis_text(s))).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&pfad, std::fs::Permissions::from_mode(modus)).unwrap();
        }
        #[cfg(not(unix))]
        let _ = modus;
        let pfad = pfad.to_str().unwrap().to_owned();
        (dir, pfad)
    }

    fn fp(s: &crate::adapter::geheimnis::GeheimnisSchluessel) -> String {
        crate::adapter::geheimnis::Geheimnisspeicher::new(Some(s.clone()))
            .fingerabdruck()
            .unwrap()
            .to_owned()
    }

    /// Eine falsche Schlüsseldatei bricht den Start ab, bevor Datenbank, Bootstrap oder ein
    /// Hintergrundlauf etwas tun (Review LLH-2025): sonst liefen sie in jeder Runde einer
    /// Neustartschleife an.
    #[test]
    fn geheimnisspeicher_laedt_vor_der_datenbank() {
        let main = include_str!("../../../src/main.rs");
        let server = &main[main.find("async fn run_server").expect("run_server")..];
        let laden = server
            .find("load_geheimnisspeicher()")
            .expect("lädt den Speicher");
        let db = server.find("db::connect(").expect("öffnet die Datenbank");
        assert!(
            laden < db,
            "load_geheimnisspeicher muss vor db::connect stehen"
        );
    }

    #[test]
    fn geheimnis_schluessel_aus_datei() {
        let s = crate::adapter::geheimnis::GeheimnisSchluessel::generate();
        let (_dir, pfad) = schluesseldatei(&s, 0o600);
        let config = parse_hermetisch(["lifeline-hub", "--geheimnis-schluessel-datei", &pfad]);
        let (speicher, warnungen) = config.load_geheimnisspeicher().unwrap();
        assert_eq!(speicher.fingerabdruck(), Some(fp(&s).as_str()));
        assert_eq!(speicher.fingerabdruck_alt(), None);
        assert!(warnungen.is_empty(), "{warnungen:?}");
    }

    #[cfg(unix)]
    #[test]
    fn offene_schluesseldatei_warnt() {
        let s = crate::adapter::geheimnis::GeheimnisSchluessel::generate();
        let (_dir, pfad) = schluesseldatei(&s, 0o644);
        let config = parse_hermetisch(["lifeline-hub", "--geheimnis-schluessel-datei", &pfad]);
        let (speicher, warnungen) = config.load_geheimnisspeicher().unwrap();
        assert!(speicher.has_schluessel());
        assert_eq!(warnungen.len(), 1, "{warnungen:?}");
        assert!(warnungen[0].contains(&pfad) && warnungen[0].contains("644"));
        assert!(!warnungen[0].contains(&geheimnis_text(&s)));
    }

    #[test]
    fn wert_und_datei_zugleich_ist_fehler() {
        let s = crate::adapter::geheimnis::GeheimnisSchluessel::generate();
        let text = geheimnis_text(&s);
        let (_dir, pfad) = schluesseldatei(&s, 0o600);
        for (env, flag) in [
            (
                "LIFELINE_GEHEIMNIS_SCHLUESSEL",
                "--geheimnis-schluessel-datei",
            ),
            (
                "LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT",
                "--geheimnis-schluessel-alt-datei",
            ),
        ] {
            let fehler = try_parse_mit_env(env, &text, &["lifeline-hub", flag, &pfad])
                .err()
                .unwrap_or_else(|| panic!("{env} und {flag} zugleich müssen scheitern"))
                .to_string();
            assert!(!fehler.contains(&text[16..]), "{fehler}");
        }
    }

    #[test]
    fn alter_ohne_neuen_ist_fehler() {
        let alt = crate::adapter::geheimnis::GeheimnisSchluessel::generate();
        let text = geheimnis_text(&alt);
        let config = parse_hermetisch(["lifeline-hub", "--geheimnis-schluessel-alt", &text]);
        let fehler = config.load_geheimnisspeicher().err().unwrap();
        assert!(fehler.contains("ohne neuen"), "{fehler}");
        assert!(!fehler.contains(&text[16..]));
    }

    #[test]
    fn alter_gleich_neuem_ist_fehler() {
        let s = crate::adapter::geheimnis::GeheimnisSchluessel::generate();
        let text = geheimnis_text(&s);
        let config = parse_hermetisch([
            "lifeline-hub",
            "--geheimnis-schluessel",
            &text,
            "--geheimnis-schluessel-alt",
            &text,
        ]);
        let fehler = config.load_geheimnisspeicher().err().unwrap();
        assert!(fehler.contains("derselbe"), "{fehler}");
        assert!(!fehler.contains(&text[16..]));
    }

    #[test]
    fn fehlende_schluesseldatei_nennt_pfad() {
        let dir = tempfile::tempdir().unwrap();
        let pfad = dir.path().join("fehlt.key");
        let pfad = pfad.to_str().unwrap();
        let config = parse_hermetisch(["lifeline-hub", "--geheimnis-schluessel-datei", pfad]);
        let fehler = config.load_geheimnisspeicher().err().unwrap();
        assert!(
            fehler.contains(pfad) && fehler.contains("nicht lesbar"),
            "{fehler}"
        );
        assert!(
            fehler.contains("LIFELINE_GEHEIMNIS_SCHLUESSEL_DATEI"),
            "{fehler}"
        );
    }

    #[test]
    fn wechsel_aus_env_und_datei() {
        let neu = crate::adapter::geheimnis::GeheimnisSchluessel::generate();
        let alt = crate::adapter::geheimnis::GeheimnisSchluessel::generate();
        let (_dir, pfad) = schluesseldatei(&neu, 0o600);
        let alt_text = geheimnis_text(&alt);
        let config = parse_hermetisch([
            "lifeline-hub",
            "--geheimnis-schluessel-datei",
            &pfad,
            "--geheimnis-schluessel-alt",
            &alt_text,
        ]);
        let (speicher, _) = config.load_geheimnisspeicher().unwrap();
        assert_eq!(speicher.fingerabdruck(), Some(fp(&neu).as_str()));
        assert_eq!(speicher.fingerabdruck_alt(), Some(fp(&alt).as_str()));
        assert!(!format!("{config:?}").contains(&alt_text));
    }

    #[test]
    fn leerer_alter_schluessel_wie_leerer_neuer() {
        let neu = try_parse_mit_env("LIFELINE_GEHEIMNIS_SCHLUESSEL", "", &["lifeline-hub"]);
        let alt = try_parse_mit_env("LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT", "", &["lifeline-hub"]);
        assert_eq!(neu.is_ok(), alt.is_ok());
        if let Ok(c) = alt {
            assert!(c.geheimnis_schluessel_alt.is_none());
        }
    }

    #[test]
    fn kaputter_alter_schluessel_steht_nicht_im_fehler() {
        let fehler = try_parse_mit_env(
            "LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT",
            "AGE-SECRET-KEY-1kaputt",
            &["lifeline-hub"],
        )
        .err()
        .expect("ein kaputter alter Schlüssel bricht den Start ab")
        .to_string();
        assert!(
            fehler.contains("--geheimnis-schluessel-alt (LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT)"),
            "{fehler}"
        );
        assert!(!fehler.contains("kaputt"), "{fehler}");
    }

    #[test]
    fn ohne_subkommando_ist_kein_command() {
        let config = parse_hermetisch(["lifeline-hub"]);
        assert!(config.command.is_none());
    }

    #[test]
    fn backup_subkommando_wird_geparst() {
        let config = parse_hermetisch(["lifeline-hub", "backup", "--out", "/mnt/usb/b.sqlite"]);
        match config.command {
            Some(Command::Backup { out, .. }) => assert_eq!(out, "/mnt/usb/b.sqlite"),
            andere => panic!("erwartete Backup, fand {andere:?}"),
        }
    }

    /// LFH-926: `0` ist kein „aus“. Ein Intervall von 0 ließ den Scheduler-Task panicken, ein
    /// `behalten` von 0 rotierte die frische Sicherung gleich wieder weg — beide Male bei
    /// „Sicherung aktiv“ im Log. Der Start bricht stattdessen laut ab, über Env und Flag.
    #[test]
    fn backup_werte_null_brechen_den_start_ab() {
        for (env, flag) in [
            (
                "LIFELINE_BACKUP_INTERVALL_MINUTEN",
                "--backup-intervall-minuten",
            ),
            ("LIFELINE_BACKUP_BEHALTEN", "--backup-behalten"),
        ] {
            assert!(
                try_parse_mit_env(env, "0", &["lifeline-hub"]).is_err(),
                "{env}=0 muss den Start abbrechen"
            );
            assert!(
                try_parse_mit_env(env, "1", &["lifeline-hub", flag, "0"]).is_err(),
                "{flag} 0 muss den Start abbrechen"
            );
            assert!(
                try_parse_mit_env(env, "1", &["lifeline-hub"]).is_ok(),
                "{env}=1 ist gültig"
            );
        }
    }

    /// Ein Intervall, dessen Sekunden nicht mehr in einen Zeitpunkt passen, ließe den Scheduler
    /// genauso panicken wie die 0; die Obergrenze ist ein Jahr.
    #[test]
    fn backup_intervall_hat_eine_obergrenze() {
        let ein_jahr = (365 * 24 * 60).to_string();
        let darueber = (365 * 24 * 60 + 1).to_string();
        assert!(try_parse_mit_env(
            "LIFELINE_BACKUP_INTERVALL_MINUTEN",
            &ein_jahr,
            &["lifeline-hub"]
        )
        .is_ok());
        assert!(try_parse_mit_env(
            "LIFELINE_BACKUP_INTERVALL_MINUTEN",
            &darueber,
            &["lifeline-hub"]
        )
        .is_err());
    }

    #[test]
    fn restore_subkommando_mit_force_wird_geparst() {
        let config = parse_hermetisch([
            "lifeline-hub",
            "restore",
            "--from",
            "/mnt/usb/b.sqlite",
            "--force",
        ]);
        match config.command {
            Some(Command::Restore {
                from,
                force,
                server_gestoppt,
                ..
            }) => {
                assert_eq!(from, "/mnt/usb/b.sqlite");
                assert!(force);
                assert!(
                    !server_gestoppt,
                    "--server-gestoppt ist eine bewusste Zusicherung und darf nie \
                     implizit gelten (LFH-251/F31)"
                );
            }
            andere => panic!("erwartete Restore, fand {andere:?}"),
        }
    }

    #[test]
    fn server_flags_funktionieren_weiter_mit_subkommando() {
        let config = parse_hermetisch([
            "lifeline-hub",
            "--db-path",
            "/tmp/x.db",
            "backup",
            "--out",
            "/tmp/b.sqlite",
        ]);
        assert_eq!(config.db_path, "/tmp/x.db");
        assert!(matches!(config.command, Some(Command::Backup { .. })));
    }

    #[test]
    fn default_matrix_dir_folgt_db_pfad() {
        assert_eq!(
            default_matrix_dir("/var/lib/lifeline/lifeline.db"),
            std::path::PathBuf::from("/var/lib/lifeline/matrix")
        );
        assert_eq!(
            default_matrix_dir("lifeline.db"),
            std::path::Path::new(".").join("matrix")
        );
    }

    #[test]
    fn default_karten_dir_folgt_db_pfad() {
        assert_eq!(
            default_karten_dir("/var/lib/lifeline/lifeline.db"),
            std::path::PathBuf::from("/var/lib/lifeline/karten")
        );
        // Ohne Verzeichnis-Anteil (relativer Default-DB-Name) → ./karten.
        assert_eq!(
            default_karten_dir("lifeline.db"),
            std::path::Path::new(".").join("karten")
        );
    }

    #[test]
    fn default_online_styles_hat_raster_und_durchgaengige_attribution() {
        let styles = default_online_styles();
        assert!(styles.len() >= 2, "Katalog sollte mehrere Views haben");
        assert!(
            styles.iter().any(|s| s.typ == OnlineStyleTyp::Raster),
            "mind. ein Raster-View"
        );
        assert!(
            styles.iter().all(|s| s.attribution.is_some()),
            "jeder Katalog-View trägt eine Pflicht-Attribution"
        );
    }

    /// Der Umschalter „Satellit“ braucht eine Raster-Quelle, die der Proxy annimmt — nur
    /// `{z}`/`{x}`/`{y}`, kein WMS-bbox.
    #[test]
    fn katalog_bietet_satellit_als_proxy_taugliches_raster() {
        let styles = default_online_styles();
        let s = styles
            .iter()
            .find(|s| s.name.starts_with("Satellit"))
            .expect("Satellit-Eintrag im Katalog");
        assert_eq!(s.typ, OnlineStyleTyp::Raster);
        assert!(s.url.starts_with("https://"));
        assert!(
            crate::karte::proxy::unbekannte_platzhalter(&s.url).is_empty(),
            "nur Platzhalter, die der Proxy kennt"
        );
        assert!(s.attribution.as_deref().unwrap_or("").contains("Esri"));
        // Die Lizenzauflage steht am Eintrag, und nur dort — ein Hinweis an jedem Eintrag wäre
        // keiner
        // mehr.
        assert!(s.hinweis.as_deref().unwrap_or("").contains("ArcGIS"));
        assert_eq!(styles.iter().filter(|s| s.hinweis.is_some()).count(), 1);
    }

    #[test]
    fn online_style_deserialisiert_mit_default_typ_vektor() {
        let s: OnlineStyle =
            serde_json::from_str(r#"{"name":"A","url":"https://x/s.json"}"#).unwrap();
        assert_eq!(s.name, "A");
        assert_eq!(s.url, "https://x/s.json");
        assert_eq!(s.typ, OnlineStyleTyp::Vektor); // typ fehlt → Default
        assert_eq!(s.attribution, None);
    }

    #[test]
    fn online_style_deserialisiert_raster_mit_attribution() {
        let s: OnlineStyle = serde_json::from_str(
            r#"{"name":"Top","url":"https://x/{z}/{y}/{x}.png","typ":"raster","attribution":"© BKG"}"#,
        )
        .unwrap();
        assert_eq!(s.typ, OnlineStyleTyp::Raster);
        assert_eq!(s.attribution.as_deref(), Some("© BKG"));
    }

    /// Wire-Vertrag der Serialisierungsrichtung. `attribution: None` ist an der API heute
    /// unbeobachtbar (Katalog liefert immer `Some`, der DB-Pfad erzwingt Attribution), deshalb ist
    /// dieser Unit-Test der einzige Beleg. `contains_key` statt `== Value::Null`: ein fehlender Key
    /// liefert beim Index-Zugriff ebenfalls `Null`.
    #[test]
    fn online_style_serialisiert_attribution_absent_und_typ_immer() {
        let v = serde_json::to_value(OnlineStyle {
            name: "A".into(),
            url: "https://x/s.json".into(),
            typ: OnlineStyleTyp::Vektor,
            attribution: None,
            hinweis: None,
            dunkel: false,
        })
        .unwrap();
        let o = v.as_object().unwrap();
        assert!(
            !o.contains_key("attribution"),
            "attribution muss ABSENT sein, nicht present-null"
        );
        // `typ` wird trotz `#[serde(default)]` immer serialisiert, auch beim Default `vektor` —
        // deckt
        // `#[schema(required)]` ab.
        assert_eq!(o.get("typ").and_then(|t| t.as_str()), Some("vektor"));
    }

    /// LLH-1486: `dunkel` fehlt bei einer hellen Grundlage und steht nur, wenn sie dunkel ist.
    #[test]
    fn online_style_serialisiert_dunkel_nur_wenn_gesetzt() {
        let mut stil = default_online_styles()
            .into_iter()
            .find(|s| s.name == "OpenFreeMap Dark")
            .expect("Katalog trägt OpenFreeMap Dark");
        let v = serde_json::to_value(&stil).unwrap();
        assert_eq!(v.get("dunkel"), Some(&serde_json::Value::Bool(true)));
        stil.dunkel = false;
        let v = serde_json::to_value(&stil).unwrap();
        assert!(!v.as_object().unwrap().contains_key("dunkel"));
        let dunkle = default_online_styles()
            .into_iter()
            .filter(|s| s.dunkel)
            .map(|s| s.name)
            .collect::<Vec<_>>();
        assert_eq!(
            dunkle,
            vec!["OpenFreeMap Dark".to_string()],
            "nur ein dunkler Eintrag"
        );
    }

    /// LLH-2638: `archiv umschluesseln` mit `--einsatz` oder `--org`, nicht beidem.
    #[test]
    fn archiv_umschluesseln() {
        let c = parse_hermetisch([
            "lifeline-hub",
            "archiv",
            "umschluesseln",
            "--identitaet",
            "-",
            "--org",
            "2",
        ]);
        match c.command {
            Some(Command::Archiv {
                befehl:
                    ArchivBefehl::Umschluesseln {
                        identitaet,
                        einsatz,
                        org,
                    },
            }) => assert_eq!((identitaet.as_str(), einsatz, org), ("-", None, Some(2))),
            andere => panic!("{andere:?}"),
        }
        assert!(try_parse_mit_env(
            "LIFELINE_UNBENUTZT",
            "x",
            &[
                "lifeline-hub",
                "archiv",
                "umschluesseln",
                "--identitaet",
                "-",
                "--einsatz",
                "7",
                "--org",
                "2"
            ]
        )
        .is_err());
    }

    /// LLH-1712: die Befehle für das Löschersuchen und die Suche im Archiv.
    #[test]
    fn archiv_loeschersuchen_und_personen() {
        let c = parse_hermetisch([
            "lifeline-hub",
            "archiv",
            "loeschersuchen",
            "--identitaet",
            "-",
            "--einsatz",
            "7",
        ]);
        match c.command {
            Some(Command::Archiv {
                befehl:
                    ArchivBefehl::Loeschersuchen {
                        identitaet,
                        einsatz,
                        org,
                    },
            }) => assert_eq!((identitaet.as_str(), einsatz, org), ("-", Some(7), None)),
            andere => panic!("{andere:?}"),
        }
        let c = parse_hermetisch([
            "lifeline-hub",
            "archiv",
            "loeschersuchen",
            "--identitaet",
            "k.txt",
            "--org",
            "2",
        ]);
        assert!(matches!(
            c.command,
            Some(Command::Archiv {
                befehl: ArchivBefehl::Loeschersuchen {
                    einsatz: None,
                    org: Some(2),
                    ..
                }
            })
        ));
        let c = parse_hermetisch([
            "lifeline-hub",
            "archiv",
            "personen",
            "--einsatz",
            "7",
            "--identitaet",
            "k.txt",
            "--suche",
            "Mustermann",
        ]);
        match c.command {
            Some(Command::Archiv {
                befehl:
                    ArchivBefehl::Personen {
                        einsatz,
                        identitaet,
                        suche,
                    },
            }) => assert_eq!(
                (einsatz, identitaet.as_str(), suche.as_str()),
                (7, "k.txt", "Mustermann")
            ),
            andere => panic!("{andere:?}"),
        }
        // `--org` grenzt nur die Suche nach fälligen Einsätzen ein; mit `--einsatz` zusammen wäre
        // sie still wirkungslos.
        assert!(try_parse_mit_env(
            "LIFELINE_UNBENUTZT",
            "x",
            &[
                "lifeline-hub",
                "archiv",
                "loeschersuchen",
                "--identitaet",
                "-",
                "--einsatz",
                "7",
                "--org",
                "2"
            ]
        )
        .is_err());
        // Ohne Schlüssel und Suchtext kein Befehl (die Variable ist für den Befehl ohne Belang).
        assert!(try_parse_mit_env(
            "LIFELINE_UNBENUTZT",
            "x",
            &["lifeline-hub", "archiv", "personen", "--einsatz", "7"]
        )
        .is_err());
    }

    /// iOS-Push ist per Vorgabe aus (LLH, Spec `ios-apns-alarme`); die Relais-Adresse hat eine
    /// Vorgabe und muss `https` sein.
    #[test]
    fn ios_push_vorgabe_aus_und_relais_standard() {
        let aus = parse_hermetisch(["lifeline-hub"]);
        assert!(!aus.ios_push);
        assert_eq!(aus.ios_push_relais, "https://push.rubeen.dev");
        assert_eq!(aus.ios_push_relais().unwrap(), None);

        let an = parse_hermetisch(["lifeline-hub", "--ios-push"]);
        assert_eq!(
            an.ios_push_relais().unwrap().unwrap().as_str(),
            "https://push.rubeen.dev/"
        );
        let eigen = parse_hermetisch([
            "lifeline-hub",
            "--ios-push",
            "--ios-push-relais",
            "https://relais.example.org",
        ]);
        assert_eq!(
            eigen.ios_push_relais().unwrap().unwrap().host_str(),
            Some("relais.example.org")
        );
        let http = parse_hermetisch([
            "lifeline-hub",
            "--ios-push",
            "--ios-push-relais",
            "http://relais.example.org",
        ]);
        assert!(http.ios_push_relais().is_err());
        assert!(parse_mit_env("LIFELINE_IOS_PUSH", "true", &["lifeline-hub"]).ios_push);
        assert!(try_parse_mit_env("LIFELINE_IOS_PUSH", "1", &["lifeline-hub"]).is_err());
    }

    fn warnings(meldungen: &[StartupMessage]) -> Vec<&str> {
        meldungen
            .iter()
            .filter_map(|m| match m {
                StartupMessage::Warning(t) => Some(t.as_str()),
                StartupMessage::Info(_) => None,
            })
            .collect()
    }

    fn infos(meldungen: &[StartupMessage]) -> Vec<&str> {
        meldungen
            .iter()
            .filter_map(|m| match m {
                StartupMessage::Info(t) => Some(t.as_str()),
                StartupMessage::Warning(_) => None,
            })
            .collect()
    }

    /// LLH-2189 (QUER-07): Ohne Scanner sagt der Start einmal, dass Uploads ungescannt bleiben,
    /// ohne zu warnen: ein Betrieb ohne ClamAV ist ein gewöhnlicher Betrieb.
    #[test]
    fn ohne_scanner_meldet_der_start_einen_hinweis_und_warnt_nicht() {
        let cfg = parse_hermetisch(["lifeline-hub"]);
        let meldungen = cfg.clamav_startup_messages();
        assert!(warnings(&meldungen).is_empty(), "{meldungen:?}");
        let infos = infos(&meldungen);
        assert_eq!(infos.len(), 1, "{meldungen:?}");
        assert!(infos[0].contains("nicht gescannt"), "{}", infos[0]);
    }

    /// LLH-2189 (QUER-07): `--clamav-fail-open` verschiebt eine Vertrauensgrenze und steht als
    /// WARN im Start-Log.
    #[test]
    fn fail_open_mit_scanner_warnt_beim_start() {
        let cfg = parse_hermetisch([
            "lifeline-hub",
            "--clamav-addr",
            "127.0.0.1:3310",
            "--clamav-fail-open",
        ]);
        let meldungen = cfg.clamav_startup_messages();
        assert!(
            warnings(&meldungen)
                .iter()
                .any(|w| w.contains("--clamav-fail-open") && w.contains("ungescannt")),
            "{meldungen:?}"
        );
    }

    /// LLH-2189: Ohne `--clamav-addr` wirkt der Schalter nicht; der Start warnt trotzdem und
    /// sagt es dazu, damit niemand ihn für wirksam hält.
    #[test]
    fn fail_open_ohne_scanner_warnt_und_nennt_die_wirkungslosigkeit() {
        let cfg = parse_mit_env("LIFELINE_CLAMAV_FAIL_OPEN", "true", &["lifeline-hub"]);
        let meldungen = cfg.clamav_startup_messages();
        assert!(
            warnings(&meldungen)
                .iter()
                .any(|w| w.contains("--clamav-fail-open") && w.contains("ohne --clamav-addr")),
            "{meldungen:?}"
        );
    }

    /// LLH-2189: Ein eingerichteter Scanner im Default-Build, fail-closed, ist der sichere
    /// Normalfall und bleibt still.
    #[cfg(feature = "clamav")]
    #[test]
    fn scanner_ohne_fail_open_bleibt_still() {
        let cfg = parse_hermetisch(["lifeline-hub", "--clamav-addr", "127.0.0.1:3310"]);
        assert!(cfg.clamav_startup_messages().is_empty());
    }

    /// `--help` druckt den Wert einer gesetzten Variablen hinter `[env: …]`; der Code des
    /// Review-Zugangs ist ein Geheimnis (ADR-0158).
    #[test]
    fn hilfe_nennt_den_wert_des_review_zugangs_nicht() {
        use clap::CommandFactory;
        let cmd = Config::command();
        let arg = cmd
            .get_arguments()
            .find(|a| a.get_id() == "review_zugang_code")
            .expect("Argument review_zugang_code");
        assert!(arg.is_hide_env_values_set());
    }
}

/// OIDC-Einstellungen aus der Startkonfiguration; `OidcSettings` liegt in Fach A
/// (`auth::oidc`), `Config` hier (LLH-2699, ADR-0204).
impl From<&Config> for crate::auth::oidc::OidcSettings {
    fn from(cfg: &Config) -> Self {
        Self {
            issuer: cfg.oidc_issuer.clone(),
            client_id: cfg.oidc_client_id.clone(),
            client_secret: cfg.oidc_client_secret.clone(),
            redirect_url: cfg.oidc_redirect_url.clone(),
        }
    }
}
