use lifeline_hub::app::{build_router_mit, AppState, RouterOptionen};
use lifeline_hub::backup;
use lifeline_hub::config::{ArchivBefehl, Command, Config};
use lifeline_hub::db;
use lifeline_hub::live::LiveHub;
use lifeline_hub::verbindung;
use std::path::Path;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Nicht blockierend (LFH-925): ein eigener Thread schreibt auf stdout, die Tokio-Worker legen
    // Zeilen nur in einen Puffer. Ist er voll (journald staut), fallen Zeilen weg, statt dass ein
    // Worker im `write` hängt und mit ihm der Server samt Alarmierung. Der Puffer fasst 16 Ki Zeilen
    // (Vorgabe 128 Ki, auf dem Pi zu viel Speicher). Der Wächter leert ihn beim Ende von `main` und
    // muss bis dahin leben.
    let (ausgabe, _log_waechter) = tracing_appender::non_blocking::NonBlockingBuilder::default()
        .buffered_lines_limit(16 * 1024)
        .lossy(true)
        .finish(std::io::stdout());
    // Die Config zuerst: sie trägt Log-Format und Collector (LLH-2522). Ohne
    // `OTEL_EXPORTER_OTLP_ENDPOINT` ist es dasselbe Log wie bisher, ohne Traces. Der Wächter
    // schickt offene Spans beim Ende von `main`, vor dem Log-Wächter.
    let config = Config::lesen();
    let _telemetrie = lifeline_telemetry::init(
        &lifeline_telemetry::Settings {
            otlp_endpoint: config.otel_exporter_otlp_endpoint.clone(),
            service_name: config.otel_service_name.clone(),
            log_format: config.log_format,
            span_targets: &["lifeline_hub"],
        },
        ausgabe,
    );
    // Netz unter den ausdrücklichen Rechten (LLH-2189, `owner_only`): Was der Server sonst anlegt,
    // bekommt nur Besitzerrechte. Vor dem ersten Thread, der Dateien schreibt.
    lifeline_hub::owner_only::restrict_umask();
    // Kennung ausgehender Abrufe (LLH-1547): vor dem ersten HTTP-Client setzen.
    lifeline_hub::ausgehend::set_betreiber_kontakt(config.betreiber_kontakt()?);
    // LLH-2680: Ohne Internet verträgt sich kein Dienst, der nur über das Internet geht.
    config.pruefe_ohne_internet()?;
    // Sicherungsschlüssel einer Sorte (LLH-2638): ein Mischfall bricht vor jedem Befehl ab.
    for warnung in config.pruefe_backup_empfaenger()? {
        tracing::warn!("{warnung}");
    }
    // LLH-2616: nur die e2e-Suite sperrt das Außennetz; ein Release-Binary startet damit nicht
    // (wie `--wetter-doppel`). Vor dem ersten HTTP-Client, sonst trüge er die Sackgasse nicht.
    if config.ohne_aussennetz {
        if lifeline_hub::ausgehend::aussennetz_sperren().is_err() {
            eprintln!("--ohne-aussennetz gibt es nur in Debug-Builds.");
            std::process::exit(2);
        }
        tracing::warn!(
            "Außennetz gesperrt (--ohne-aussennetz): jeder Abruf an ein nicht-lokales Ziel \
             scheitert sofort, Loopback bleibt erreichbar"
        );
    }

    match config.command.clone() {
        Some(Command::Backup {
            out,
            unverschluesselt,
        }) => {
            let empfaenger = if unverschluesselt {
                backup::Empfaenger::default()
            } else {
                backup::Empfaenger::neu(config.backup_empfaenger.clone())
            };
            cmd_backup(&config.db_path, &out, &empfaenger).await
        }
        Some(Command::Restore {
            from,
            force,
            server_gestoppt,
            identitaet,
        }) => {
            cmd_restore(
                &config.db_path,
                &from,
                force,
                server_gestoppt,
                identitaet.as_deref(),
            )
            .await
        }
        Some(Command::SqliteVersion) => cmd_sqlite_version().await,
        Some(Command::AdminZugangZuruecksetzen { benutzername }) => {
            cmd_admin_zugang_zuruecksetzen(&config.db_path, &benutzername).await
        }
        Some(Command::AdminRolleVergeben { benutzername }) => {
            cmd_admin_rolle(&config.db_path, &benutzername, true).await
        }
        Some(Command::AdminRolleEntziehen { benutzername }) => {
            cmd_admin_rolle(&config.db_path, &benutzername, false).await
        }
        Some(Command::InstanzIdentitaetErneuern { server_gestoppt }) => {
            cmd_instanz_identitaet_erneuern(&config.db_path, server_gestoppt).await
        }
        Some(Command::Archiv {
            befehl:
                ArchivBefehl::Einspielen {
                    datei,
                    identitaet,
                    org,
                },
        }) => cmd_archiv_einspielen(&config.db_path, &datei, &identitaet, org).await,
        Some(Command::Archiv {
            befehl:
                ArchivBefehl::Loeschersuchen {
                    identitaet,
                    einsatz,
                    org,
                },
        }) => cmd_archiv_loeschersuchen(&config.db_path, &identitaet, einsatz, org).await,
        Some(Command::Archiv {
            befehl:
                ArchivBefehl::Personen {
                    einsatz,
                    identitaet,
                    suche,
                },
        }) => cmd_archiv_personen(&config.db_path, einsatz, &identitaet, &suche).await,
        Some(Command::Archiv {
            befehl:
                ArchivBefehl::Umschluesseln {
                    identitaet,
                    einsatz,
                    org,
                },
        }) => cmd_archiv_umschluesseln(&config.db_path, &identitaet, einsatz, org).await,
        Some(Command::Zugang(befehl)) => {
            lifeline_hub::public_api::kommando::ausfuehren(befehl).await
        }
        Some(Command::Lizenz) => {
            print!("{}", lifeline_hub::lizenz::TEXT);
            Ok(())
        }
        None => run_server(config).await,
    }
}

/// LFH-725, vor dem ersten Request: einen nach einem Absturz liegengebliebenen WAL
/// zurückschreiben (er kann den Vorzustand einer Schwärzung tragen) und den Altbestand aus der
/// Zeit vor `secure_delete` einmal per `VACUUM` neu aufbauen. Fehler halten den Start nicht auf;
/// der Neuaufbau wird dann beim nächsten Start erneut versucht.
async fn physisch_bereinigen(pool: &sqlx::SqlitePool) {
    match db::wal_zurueckschreiben(pool).await {
        Ok(true) => {}
        // Den Rest holt der erste Purge-Tick nach.
        Ok(false) => {
            tracing::warn!("Start: WAL-Rückschrieb von einer anderen Verbindung blockiert")
        }
        Err(e) => tracing::error!("Start: WAL-Rückschrieb fehlgeschlagen: {e}"),
    }

    let beginn = std::time::Instant::now();
    match db::bereinige_altbestand_einmalig(pool).await {
        Ok(true) => tracing::info!(
            dauer_ms = beginn.elapsed().as_millis() as u64,
            "Altbestand einmalig neu aufgebaut (VACUUM, LFH-725)"
        ),
        Ok(false) => {}
        Err(e) => tracing::error!(
            dauer_ms = beginn.elapsed().as_millis() as u64,
            "Einmaliger Neuaufbau des Altbestands (VACUUM, LFH-725) fehlgeschlagen, nächster \
             Start versucht es erneut. Braucht freien Platz bis zur doppelten \
             Datenbankgröße: {e}"
        ),
    }
}

/// Startet den HTTP-Server (Standardlauf ohne Subkommando).
async fn run_server(config: Config) -> anyhow::Result<()> {
    tracing::info!(db_path = %config.db_path, bind = %config.bind, "Starte lifeline-hub");
    tracing::info!("{}", lifeline_hub::lizenz::hinweis_kurz());

    // Schlüssel des Geheimnisspeichers (LLH-2017/LLH-2025) vor allem anderen: eine falsche
    // Schlüsseldatei bricht ab, bevor Datenbank, Bootstrap oder Hintergrundläufe etwas tun.
    let (speicher, warnungen) = config
        .load_geheimnisspeicher()
        .map_err(|e| anyhow::anyhow!(e))?;
    for warnung in warnungen {
        tracing::warn!("{warnung}");
    }
    // Rechte einer vorhandenen Datenbank setzt der Betreiber; der Start sagt nur, wenn sie offen
    // sind (LLH-2189). Vor `connect`, das `-wal`/`-shm` mit denselben Rechten anlegt.
    for pfad in [
        config.db_path.clone(),
        format!("{}-wal", config.db_path),
        format!("{}-shm", config.db_path),
    ] {
        if let Some(warnung) =
            lifeline_hub::owner_only::open_mode_warning(Path::new(&pfad), "Datenbank")
        {
            tracing::warn!("{warnung}");
        }
    }
    let pool = db::connect(&config.db_path).await?;
    db::migrate(&pool).await?;
    // Das Referenzschema des Spiegels kostet eine eigene Migrationskette: vorab, nicht in der
    // ersten Meldung eines Gegenübers (LLH-2351).
    lifeline_hub::instanz::spiegel::schema::vorwaermen();
    // Zähler des Stammdaten-Logs auf die Uhr (LLH-1853, D3): Nach dem Zurückspielen einer
    // Sicherung liegt jede neue Änderung über dem, was ein gekoppelter ELW schon übernommen hat.
    lifeline_hub::instanz::stammdaten::liefern::raise_log_stand(
        &pool,
        chrono::Utc::now().timestamp(),
    )
    .await?;
    // Versionsstand der Instanz: Versionswechsel erkennen, bevor Anfragen kommen (Spec `versionsstand`).
    lifeline_hub::versionsstand::repo::beim_start(
        &pool,
        lifeline_hub::routes::versionsstand::LAUFENDE_VERSION,
    )
    .await?;
    physisch_bereinigen(&pool).await;

    // Die Installation verlangt die Annahme der Lizenz (LLH-1447), vor dem Bootstrap: ohne
    // Schalter entsteht weder Organisation noch Admin. Der dev-seeds-Build ist nie eine
    // Installation.
    if !config.lizenz_akzeptiert
        && !cfg!(feature = "dev-seeds")
        && lifeline_hub::auth::bootstrap::ist_erster_start(&pool).await?
    {
        eprintln!("{}", lifeline_hub::lizenz::kasten());
        anyhow::bail!(
            "Lizenz nicht angenommen. Der erste Start verlangt --lizenz-akzeptiert oder \
             LIFELINE_LIZENZ_AKZEPTIERT=true; der Text steht oben und in `lifeline-hub lizenz`."
        );
    }

    // `bootstrap_admin` läuft ZUERST: es legt auf leerer DB Organisation, Admin und
    // Default-Kataloge an. Nach `dev_seed` gäbe es schon Benutzer, und der Bootstrap wäre ein
    // No-op ohne Kataloge.
    let ergebnis = lifeline_hub::auth::bootstrap::bootstrap_admin(
        &pool,
        &config.org_name,
        &config.admin_user,
        config.admin_password.as_ref().map(|p| p.als_str()),
    )
    .await?;
    if ergebnis.admin_angelegt {
        // Erster Start auf leerer DB, also die Installation (LLH-1446): der volle Lizenztext
        // gerahmt auf stderr, an Log-Filter und verlustbehaftetem Log-Puffer vorbei.
        eprintln!("{}", lifeline_hub::lizenz::kasten());
        tracing::info!("Admin-Konto '{}' angelegt", config.admin_user);
        // Im dev-seeds-Build setzt `dev_seed` das Admin-Passwort auf das Dev-Passwort zurück — ein
        // generiertes Passwort also nicht bewerben.
        #[cfg(not(feature = "dev-seeds"))]
        if let Some(pw) = &ergebnis.generiertes_passwort {
            tracing::warn!(
                "Initiales Admin-Passwort (gilt nur für die erste Anmeldung, danach ein eigenes festlegen): {pw}"
            );
        }
    }

    // Dev-only, nach `bootstrap_admin`: setzt die Seed-Benutzer (inkl. Admin) auf das bekannte
    // Dev-Passwort für den Login-Picker.
    #[cfg(feature = "dev-seeds")]
    {
        lifeline_hub::dev::seed::dev_seed(&pool, &config.admin_user).await?;
        tracing::warn!(
            "dev-seeds AKTIV: Testdaten geseedet, /api/dev/users verfügbar — NIEMALS in Production!"
        );
    }

    // Offline-Karten-Verzeichnis aus dem DB-Pfad ableiten und anlegen; die Tile-Auslieferung löst
    // relative Pfade dagegen auf.
    let karten_dir = lifeline_hub::config::default_karten_dir(&config.db_path);
    std::fs::create_dir_all(&karten_dir)?;
    // Eingebettete Welt-Übersicht einmalig extrahieren, bevor Tiles ausgeliefert werden; ohne Asset
    // ein No-op.
    lifeline_hub::karte::assets::extrahiere_welt_uebersicht(&karten_dir);

    // Crash-Recovery: hängende Downloads auf 'fehler' setzen, danach jede `.part` löschen — auch
    // die eines abgebrochenen In-Place-Reloads, dessen Zeile `bereit` blieb (LFH-934).
    lifeline_hub::karte::download::raeume_nach_neustart(&pool, &karten_dir).await;
    // Crash-Recovery der Sicherungen (LFH-926): Teildateien eines abgebrochenen Laufs und
    // Download-Kopien neben der DB wegräumen.
    if let Some(verzeichnis) = &config.backup_verzeichnis {
        backup::scheduler::raeume_teildateien(Path::new(verzeichnis));
    }
    match backup::db_verzeichnis(&pool).await {
        Ok(Some(verzeichnis)) => {
            let anzahl = backup::raeume_download_reste(&verzeichnis);
            if anzahl > 0 {
                tracing::info!(anzahl, "Reste abgebrochener Sicherungs-Downloads entfernt");
            }
        }
        Ok(None) => {}
        Err(e) => tracing::warn!("Download-Reste nicht geprüft: {e}"),
    }

    let live = LiveHub::new();
    // Web Push nur mit Schalter (LLH-1223, design.md D1): Schlüssel laden oder erzeugen.
    if let Some(kontakt) = config.web_push_kontakt()? {
        let web_push = lifeline_hub::web_push::WebPush::einrichten(&pool, kontakt).await?;
        tracing::warn!(
            "Web Push AKTIV: Benachrichtigungen gehen auch an die Push-Dienste der Browser \
             (Google, Apple, Mozilla, Microsoft)"
        );
        live.web_push_einrichten(web_push);
    }
    // iOS-Push nur mit Schalter; verbunden wird erst beim ersten Versand.
    if let Some(relais) = config.ios_push_relais()? {
        let ios_push = lifeline_hub::ios_push::IosPush::einrichten(
            pool.clone(),
            relais,
            config.betreiber_kontakt()?,
        )?;
        // Sperrt das Relais diesen Server, fragt er alle 15 Minuten nach (LLH-2338, ADR-0163).
        ios_push.start_sperre_check();
        tracing::warn!(
            "iOS-Push AKTIV: verschlüsselte Benachrichtigungen gehen über das Relais an Apple"
        );
        live.ios_push_einrichten(ios_push);
    }
    // Live-Kanäle ohne Empfänger nach der Replay-Karenz abräumen (LFH-918).
    live.starte_kanal_sweep();
    live.starte_praesenz_sweep();
    // Zeitbasierte Erinnerungen: Hintergrund-Scheduler starten (nur im Server-Lauf).
    lifeline_hub::erinnerung::scheduler::starte_scheduler(pool.clone(), live.clone());
    // Instanzkopplung (LLH-1490): Identität beim ersten Start erzeugen, Name und Melde-Abstand
    // setzen, Hintergrund-Task starten. Ohne Kopplung baut er keine Verbindung auf.
    let identitaet = lifeline_hub::instanz::identitaet::load_or_create(&pool).await?;
    tracing::info!(
        kennung = %identitaet.kennung,
        fingerabdruck = %identitaet.fingerabdruck(),
        "Instanzidentität"
    );
    // Browserspeicher an Instanz und Konto binden (LLH-2205, LLH-2378): `/me` liefert die
    // Speicherkennung, der Kopf `X-Offline-Queue-Instanz` wird gegen sie geprüft.
    lifeline_hub::instanz::set_instanz_kennung(identitaet.kennung.clone());
    lifeline_hub::instanz::set_name(config.instanz_anzeigename());
    // Stammdaten-Verteilung (LLH-1493): ob Kontogeheimnisse hierher dürfen, sagt die bestätigte
    // Datenträgerverschlüsselung; der Live-Verteiler meldet übernommene Stammdaten.
    lifeline_hub::instanz::stammdaten::geheimnis::save_datentraeger_bestaetigt(
        &pool,
        config.datentraeger_verschluesselung_extern,
    )
    .await?;
    lifeline_hub::instanz::stammdaten::set_live(live.clone());
    // Führung je Einsatz (LLH-1491): Schalter in die DB, Schreibsperre danach ausrichten.
    if config.fuehrung {
        tracing::warn!(
            "Führung je Einsatz ist an (--fuehrung): gekoppelte Instanzen können Einsätze übernehmen"
        );
    }
    lifeline_hub::instanz::fuehrung::save_schalter(&pool, config.fuehrung).await?;
    // Fingerabdruck des eigenen TLS-Zertifikats (LLH-1497, design.md D3): erst leeren, unter
    // `--tls` setzt ihn die Cert-Beschaffung unten neu. Ohne TLS bleibt keine alte Beglaubigung.
    lifeline_hub::instanz::identitaet::save_tls_zertifikat(&pool, None).await?;
    let tls_pool = pool.clone();
    // LAN-Entdeckung (LLH-1497, design.md D6): nur mit Schalter, TLS und ohne Loopback-Bind. Ein
    // Fehler beim Start hält den Server nicht auf; die Adresse von Hand geht immer.
    lifeline_hub::instanz::entdeckung::save_an(&pool, false).await?;
    match lifeline_hub::instanz::entdeckung::startbedingung(
        config.lan_entdeckung,
        config.tls,
        &config.bind,
    ) {
        Ok(port) => {
            let i = lifeline_hub::instanz::identitaet::load_or_create(&pool).await?;
            let ankuendigung = lifeline_hub::instanz::entdeckung::Ankuendigung {
                kennung: i.kennung.clone(),
                name: lifeline_hub::instanz::name().to_string(),
                fingerabdruck: i.fingerabdruck(),
                protokoll: lifeline_hub::instanz::PROTOKOLL,
            };
            match lifeline_hub::instanz::entdeckung::starte(&pool, &ankuendigung, i, port).await {
                // Sicherheitsrelevanter Schalter (docs/betrieb/env-registry.md): sichtbar im LAN.
                Ok(()) => {
                    tracing::warn!("LAN-Entdeckung an: Instanz per mDNS angekündigt (Port {port})")
                }
                Err(e) => tracing::warn!("LAN-Entdeckung nicht gestartet: {e}"),
            }
        }
        Err(lifeline_hub::instanz::entdeckung::NichtGestartet::Aus) => {}
        Err(grund) => tracing::warn!("{}", grund.text()),
    }
    lifeline_hub::instanz::melden::set_abstand(config.instanz_melden_sekunden);
    lifeline_hub::instanz::melden::start(pool.clone());
    // Das Referenzschema des Spiegels einmal vorab lesen (LLH-2186): es migriert eine eigene
    // In-Memory-Datenbank, und das soll nicht der erste Abgleich in seiner Schreibtransaktion tun.
    tokio::spawn(async {
        if let Err(e) = lifeline_hub::instanz::spiegel::schema::schema().await {
            tracing::error!("Spiegel: Referenzschema nicht lesbar: {e}");
        }
    });
    // Spiegel (LLH-1492): Abgleich der Einsätze mit gekoppelten Instanzen, eigener Takt.
    lifeline_hub::instanz::spiegel::takt::set_abstand(config.instanz_spiegel_sekunden);
    lifeline_hub::instanz::spiegel::kontingent::set(
        config.instanz_spiegel_einsaetze_max,
        config.instanz_spiegel_inhalt_gib_max,
    );
    // Der Takt startet, sobald der Router steht (er führt Anträge darüber aus, D11).
    // Purge-Scheduler (Soft-Delete + PII-Schwärzung).
    lifeline_hub::einsatz::purge_scheduler::starte_purge_scheduler(pool.clone(), live.clone());
    // Automatische Sicherungen; No-op ohne `--backup-verzeichnis`. Das Stoppsignal setzt der
    // Shutdown-Handler, das Handle wartet am Ende von `run_server` (LFH-926).
    let (stopp, stopp_empfang) = tokio::sync::watch::channel(false);
    // LFH-1002: an diese Schlüssel verschlüsseln automatische Sicherung und Download.
    let backup_empfaenger = backup::Empfaenger::neu(config.backup_empfaenger.clone());
    if backup_empfaenger.ist_leer() {
        tracing::warn!(
            "Sicherungen werden UNVERSCHLÜSSELT geschrieben (automatische Sicherung, Download): \
             --backup-empfaenger setzen, damit sie verschlüsselt das Gerät verlassen"
        );
    } else {
        tracing::info!(
            empfaenger = backup_empfaenger.anzahl(),
            "Sicherungen werden verschlüsselt"
        );
    }
    let backup_task = lifeline_hub::backup::scheduler::starte_backup_scheduler(
        pool.clone(),
        lifeline_hub::backup::scheduler::BackupConfig {
            verzeichnis: config
                .backup_verzeichnis
                .as_ref()
                .map(std::path::PathBuf::from),
            intervall: std::time::Duration::from_secs(config.backup_intervall_minuten * 60),
            behalten: config.backup_behalten,
            empfaenger: backup_empfaenger.clone(),
        },
        stopp_empfang.clone(),
    );
    // Webhooks (LLH-1656): stellt die Ausgangsereignisse an Fremdsysteme zu. Ohne Webhook ist
    // jeder Durchgang eine leere Abfrage; das Stoppsignal teilt er mit der Sicherung.
    let webhook_task =
        lifeline_hub::public_api::webhook::lauf::start(pool.clone(), stopp_empfang.clone());
    // Adapter (LLH-2017): Geheimnisspeicher (oben geladen), Abrufe im
    // Hintergrund. Ohne Schlüssel läuft der Server; Adapter mit Geheimnissen melden das selbst.
    // Zuschaltungen der Drohnenquellen (LLH-2105) stehen, bevor der Lauf Abrufe beginnt.
    let drohne = std::sync::Arc::new(lifeline_hub::drohne::Store::new());
    drohne.load(&pool).await;
    // Matrix-Clients (LLH-2094): einer je Anbindung, geteilt von Lauf und Ausgangskorb; die
    // Schlüsselspeicher liegen neben der Datenbank.
    let matrix = std::sync::Arc::new(lifeline_hub::adapter::matrix::Clients::new(
        lifeline_hub::config::default_matrix_dir(&config.db_path),
    ));
    let mut arten =
        lifeline_hub::adapter::art::Verzeichnis::produktiv(drohne.clone(), matrix.clone());
    // Neben den Test-Zustellern prüfen Faxzugang und Threema-Gateway (LLH-2096) ohne Netz (sonst 401 auf das Token der
    // e2e-Suite, und der Zugang stünde still); nur in Debug-Builds, wie die Zusteller.
    if config.ausgang_testzusteller {
        match (
            lifeline_hub::adapter::sipgate_fax_art::SipgateFaxArt::ohne_netz(),
            lifeline_hub::adapter::threema_art::ThreemaArt::ohne_netz(),
        ) {
            (Some(fax), Some(threema)) => {
                arten = arten
                    .ersetzt(std::sync::Arc::new(fax))
                    .ersetzt(std::sync::Arc::new(threema))
            }
            _ => {
                eprintln!("--ausgang-testzusteller gibt es nur in Debug-Builds.");
                std::process::exit(2);
            }
        }
    }
    let adapter_rahmen = lifeline_hub::adapter::Rahmen::mit_matrix(speicher, arten, matrix);
    // Schlüsselwechsel (LLH-2025): mit altem Schlüssel vor allem anderen umschlüsseln, damit Lauf
    // und Verwaltung schon den neuen Stand sehen. Scheitert es, liest der Speicher mit beiden.
    if let Some(alt) = adapter_rahmen.speicher.fingerabdruck_alt() {
        let neu = adapter_rahmen.speicher.fingerabdruck().unwrap_or_default();
        match lifeline_hub::adapter::lauf::umschluesseln(&pool, &adapter_rahmen.speicher).await {
            Ok(n) if n.uebrig == 0 => tracing::info!(
                alt,
                neu,
                anzahl = n.umgeschluesselt,
                "Geheimnisse der Adapter auf den neuen Schlüssel umgeschlüsselt; \
                 LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT kann entfernt werden"
            ),
            Ok(n) => tracing::warn!(
                alt,
                neu,
                anzahl = n.umgeschluesselt,
                uebrig = n.uebrig,
                unlesbar = n.unlesbar,
                "Nicht alle Geheimnisse der Adapter liegen am neuen Schlüssel; der alte öffnet sie \
                 nicht: LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT prüfen und nicht wegwerfen, sonst in \
                 der Verwaltung neu setzen"
            ),
            Err(e) => tracing::warn!(
                alt,
                neu,
                "Umschlüsseln der Adapter-Geheimnisse fehlgeschlagen, der Server liest mit \
                 beiden Schlüsseln: {e}"
            ),
        }
    }
    // Ohne Schlüssel warnt der Start nur, wenn Geheimnisse liegen; mit Schlüssel, wenn welche
    // nicht zu ihm passen (Wiederherstellung auf einem anderen Rechner). Nie ein Wert im Log.
    let fp = adapter_rahmen.speicher.fingerabdruck();
    let fremde = lifeline_hub::adapter::repo::count_fremde_chiffrate(&pool, fp)
        .await
        .unwrap_or(0);
    match fp {
        Some(fp) if fremde > 0 => tracing::warn!(
            fingerabdruck = fp,
            anzahl = fremde,
            "Geheimnisse von Adapter-Anbindungen passen nicht zum Schlüssel \
             (LIFELINE_GEHEIMNIS_SCHLUESSEL): in der Verwaltung neu setzen"
        ),
        Some(fp) => tracing::info!(fingerabdruck = fp, "Geheimnisspeicher der Adapter bereit"),
        None if fremde > 0 => tracing::warn!(
            anzahl = fremde,
            "Kein Schlüssel für den Geheimnisspeicher der Adapter \
             (--geheimnis-schluessel / LIFELINE_GEHEIMNIS_SCHLUESSEL): Adapter mit Geheimnis \
             halten an"
        ),
        None => tracing::info!(
            "Geheimnisspeicher der Adapter ohne Schlüssel (LIFELINE_GEHEIMNIS_SCHLUESSEL): \
             Geheimnisse lassen sich nicht speichern"
        ),
    }
    let adapter_task = lifeline_hub::adapter::lauf::start(
        pool.clone(),
        adapter_rahmen.clone(),
        live.clone(),
        stopp_empfang,
    );

    // Ausgang per E-Mail (LLH-2093): der Lauf des Ausgangskorbs neben dem der Adapter; die
    // Routen wecken ihn über `AppState::ausgang_wecker`.
    let ausgang_wecker = std::sync::Arc::new(tokio::sync::Notify::new());
    // Nur die e2e-Suite schaltet das aufzeichnende Doppel zu (`--ausgang-testzusteller`); ein
    // Release-Binary startet damit nicht.
    // Beide Doppel (Mail und Fax, LLH-2095) hängen am selben Schalter.
    let ausgang_zusteller = if config.ausgang_testzusteller {
        match (
            lifeline_hub::ausgang::zusteller::testzusteller(),
            lifeline_hub::ausgang::zusteller::testfaxzusteller(),
        ) {
            (Some(mail), Some(fax)) => {
                tracing::warn!(
                    "Ausgang: Test-Zusteller aktiv (--ausgang-testzusteller), es wird nichts \
                     versendet, weder Mail noch Fax."
                );
                lifeline_hub::ausgang::zusteller::Zustellwege { mail, fax }
            }
            _ => {
                eprintln!("--ausgang-testzusteller gibt es nur in Debug-Builds.");
                std::process::exit(2);
            }
        }
    } else {
        lifeline_hub::ausgang::zusteller::Zustellwege {
            // Je Kanal sein Zusteller; eine Matrix-Zeile erreicht nie den SMTP-Zusteller, ein Fax
            // geht nur über sipgate.
            mail: std::sync::Arc::new(lifeline_hub::ausgang::lauf::Zustellerwahl::produktiv(
                adapter_rahmen.matrix.clone(),
            )),
            fax: std::sync::Arc::new(lifeline_hub::ausgang::zusteller::SipgateZusteller),
        }
    };
    let _ausgang_task = lifeline_hub::ausgang::lauf::start(
        pool.clone(),
        adapter_rahmen.clone(),
        live.clone(),
        ausgang_zusteller,
        ausgang_wecker.clone(),
    );

    // Datenträgerprüfung (LFH-1100): sofort im Hintergrund, danach stündlich; der Start wartet
    // nicht, und kein Ergebnis hält den Betrieb an.
    if config.datentraeger_verschluesselung_extern {
        tracing::warn!(
            "Datenträgerverschlüsselung laut --datentraeger-verschluesselung-extern \
             (LIFELINE_DATENTRAEGER_VERSCHLUESSELUNG_EXTERN) außerhalb der Sicht des Servers: \
             ein nicht prüfbarer Datenträger löst keine Warnung aus"
        );
    }
    let datentraeger =
        lifeline_hub::datentraeger::Stand::neu(config.datentraeger_verschluesselung_extern);
    lifeline_hub::datentraeger::starte(
        datentraeger.clone(),
        lifeline_hub::datentraeger::Eingabe::aus_config(
            &config.db_path,
            config.backup_verzeichnis.as_deref(),
        ),
    );

    // AV-Scan-Konfiguration prozessweit setzen (nicht in `AppState`, wegen der
    // Test-Konstruktionen).
    for meldung in config.clamav_startup_messages() {
        match meldung {
            lifeline_hub::config::StartupMessage::Warning(text) => tracing::warn!("{text}"),
            lifeline_hub::config::StartupMessage::Info(text) => tracing::info!("{text}"),
        }
    }
    lifeline_hub::anhang::init_scan_config(lifeline_hub::anhang::ScanConfig {
        clamd_addr: config.clamav_addr.clone(),
        fail_open: config.clamav_fail_open,
        timeout: std::time::Duration::from_secs(config.clamav_timeout_secs),
    });

    // Karten-Schalter prozessweit setzen; beide schwächen bzw. verbiegen eine Vertrauensgrenze und
    // gehören deshalb ins Log.
    if config.download_allow_loopback {
        tracing::warn!(
            "SSRF-Schutz ist abgeschwächt: --download-allow-loopback \
             (LIFELINE_DOWNLOAD_ALLOW_LOOPBACK) ist AKTIV — Karten-Downloads zu \
             Loopback-Adressen sind erlaubt, auch über http und auch auf dem öffentlichen \
             Style-/Tile-Proxy-Pfad. Das ist ein reiner Dev-Schalter für einen lokalen \
             Object-Store; in einer erreichbaren Umgebung gehört er ausgeschaltet."
        );
    }
    if let Some(url) = &config.offline_katalog_manifest_url {
        tracing::warn!(
            "Offline-Katalog nutzt eine ÜBERSCHRIEBENE Manifest-Quelle: {url} — statt des \
             einkompilierten Pins. Diese URL bestimmt, welchen Kartendaten das System vertraut."
        );
    }
    // LLH-2203: ein unlesbarer Schlüssel hält den Start an, statt still weniger zu vertrauen.
    let offline_katalog_schluessel = karten_katalog::signatur::schluesselliste_lesen(
        &config.offline_katalog_schluessel.join(","),
    )
    .map_err(|e| anyhow::anyhow!("--offline-katalog-schluessel: {e}"))?;
    if !offline_katalog_schluessel.is_empty() {
        tracing::warn!(
            "Offline-Katalog vertraut zusätzlich {} konfigurierten Schlüssel(n) \
             (--offline-katalog-schluessel). Sie bestimmen, welchen Kartendaten das System vertraut.",
            offline_katalog_schluessel.len()
        );
    }
    lifeline_hub::karte::init_karte_config(lifeline_hub::karte::KarteConfig {
        download_allow_loopback: config.download_allow_loopback,
        offline_katalog_manifest_url: config.offline_katalog_manifest_url.clone(),
        offline_katalog_schluessel,
    });

    // KRITIS-Import; nach `init_karte_config`, weil die URL-Prüfung den Loopback-Schalter von dort
    // liest.
    lifeline_hub::karte::kritis::scheduler::starte(
        karten_dir.clone(),
        lifeline_hub::karte::kritis::scheduler::KritisExtraktConfig {
            aktiv: config.kritis_extrakt,
            url: config.kritis_extrakt_url.clone(),
            intervall: std::time::Duration::from_secs(
                config.kritis_extrakt_intervall_stunden * 3600,
            ),
        },
    );

    // OIDC-Konfiguriertheit setzen — reine Config-Ableitung ohne Netz (Discovery ist lazy). Alle
    // vier Werte inkl. `oidc_redirect_url` gehören zur Bedingung, weil `oidc_client()` die
    // Redirect-URL verlangt: der Provider soll nur gelistet sein, wenn ein Login gelingen kann.
    lifeline_hub::auth::provider::registry::set_oidc_konfiguriert(
        config.oidc_issuer.is_some()
            && config.oidc_client_id.is_some()
            && config.oidc_client_secret.is_some()
            && config.oidc_redirect_url.is_some(),
    );
    // OIDC-Einstellungen prozessweit ablegen (s. `auth::oidc::OidcSettings`).
    lifeline_hub::auth::oidc::init_oidc_settings(lifeline_hub::auth::oidc::OidcSettings::from(
        &config,
    ));

    // WebAuthn: eager Bau und Validierung schon beim Start (lokal, ohne Netz). Nur bei `Ok` wird
    // der Provider gelistet und das `Webauthn` gehalten; sonst bleibt er ungelistet, statt einen
    // Knopf zu zeigen, der erst beim Klick scheitert.
    if let (Some(rp_id), Some(rp_origin)) = (&config.webauthn_rp_id, &config.webauthn_rp_origin) {
        match lifeline_hub::auth::webauthn::baue(rp_id, rp_origin) {
            Ok(webauthn) => {
                lifeline_hub::auth::webauthn::set_webauthn(webauthn);
                // Unterschriftsschlüssel der Instanzkopplung tragen RP-ID und Herkunft (LLH-1490).
                lifeline_hub::auth::unterschrift::set_rp(rp_id.clone(), rp_origin.clone());
                lifeline_hub::auth::provider::registry::set_webauthn_konfiguriert(true);
            }
            Err(e) => {
                tracing::warn!(
                    error = %e,
                    "WebAuthn-Konfiguration ungültig (rp_id muss ein Hostname sein, keine IP) \
                     — Passkey-Provider wird NICHT gelistet"
                );
            }
        }
    }

    // `Secure` für alle Sitzungs- und Anmelde-Cookies erzwingen: bei eigenem TLS und mit
    // `--cookie-secure` (LFH-603). Hinter einem TLS-Proxy mit `X-Forwarded-Proto` entscheidet
    // ohnehin jede Anfrage selbst (`session::SichererTransport`). Vor beiden Serve-Zweigen.
    lifeline_hub::auth::session::set_cookie_secure(config.cookies_secure());

    // Vertrauenswürdige Proxys (LFH-604): verschieben, wer die Quell-IP für Login-Sperre und
    // Anmelde-Protokoll bestimmt, und gehören deshalb ins Log.
    if !config.trusted_proxies.is_empty() {
        let liste = config
            .trusted_proxies
            .iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>()
            .join(", ");
        tracing::warn!(
            "Vertrauenswürdige Proxys gesetzt: --trusted-proxies (LIFELINE_TRUSTED_PROXIES) = \
             {liste} — von diesen Gegenstellen gilt die Client-Adresse aus X-Forwarded-For. \
             Nur die Adressen des Reverse-Proxys eintragen; der Server darf an ihm vorbei nicht \
             erreichbar sein."
        );
    }
    lifeline_hub::extract::init_vertraute_proxys(config.trusted_proxies.clone());
    let cdn = config.cdn_proxies_checked()?;
    if !cdn.is_empty() {
        let liste = cdn
            .iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>()
            .join(", ");
        tracing::warn!(
            "CDN vor dem Proxy: --cdn-proxies (LIFELINE_CDN_PROXIES) = {liste} — ein Eintrag \
             daraus in X-Forwarded-For wird einmal übersprungen (LLH-2080)."
        );
    }
    lifeline_hub::extract::init_cdn_proxys(cdn.to_vec());

    // Notausgang der App-CSP (LLH-2234): sichtbar im Log, damit er kein Dauerzustand wird.
    if config.csp_nur_bericht {
        tracing::warn!(
            "--csp-nur-bericht (LIFELINE_CSP_NUR_BERICHT): die App-CSP gilt nur als Bericht. \
             Notausgang, kein Dauerzustand; Verstöße stehen im Log unter target=csp."
        );
    }
    // HSTS (LLH-2191) wirkt nur unter `--tls`; ohne steht der Schalter wirkungslos herum.
    if config.hsts && !config.tls {
        tracing::warn!(
            "--hsts (LIFELINE_HSTS) wirkt nur unter --tls; der Server sendet kein \
             Strict-Transport-Security."
        );
    }
    // Einwurf ohne TLS (ADR-0023): der Schalter nimmt Schlüssel und Alarmtext im Klartext an und
    // steht deshalb im Log. Unter `--tls` kommt ohnehin nichts unverschlüsselt an.
    if config.einwurf_allow_http && !config.tls {
        tracing::warn!(
            "Einwürfe werden auch ohne TLS angenommen: --einwurf-allow-http \
             (LIFELINE_EINWURF_ALLOW_HTTP). Der Schlüssel eines Einwurf-Zugangs steht in der \
             URL; nur in einem Netz setzen, das selbst verschlüsselt."
        );
    }

    // Dokumenten-Eingang ohne TLS (LLH-2292, ADR-0173): Externe senden Dateien und ihren Namen im
    // Klartext; deshalb im Log.
    if config.dokument_eingang_allow_http && !config.tls {
        tracing::warn!(
            "Uploads von Externen in den Dokumenten-Eingang werden auch ohne TLS angenommen: \
             --dokument-eingang-allow-http (LIFELINE_DOKUMENT_EINGANG_ALLOW_HTTP). Nur in einem \
             Netz setzen, das selbst verschlüsselt."
        );
    }

    // Demo-Daten: der Schalter reist als Router-Option. Er öffnet einen harten Löschweg und steht
    // deshalb im Log.
    if config.demo_daten {
        tracing::warn!(
            "Demo-Daten sind freigeschaltet: --demo-daten (LIFELINE_DEMO_DATEN) ist AKTIV — \
             der System-Admin kann über /api/demo-data einen Übungseinsatz samt Stammdaten \
             importieren, und der harte Löschweg für Demo-Daten ist erreichbar. In einer \
             Einsatzumgebung gehört der Schalter ausgeschaltet."
        );
    }
    // HEIC-Decoder (LFH-1000): ein ersetzter Decoder ist fremder Code im Browser jedes
    // Clients, deshalb steht er im Log. Ein Tippfehler im Pfad bricht den Start ab, statt still
    // die eingebettete Fassung zu liefern.
    if let Some(verzeichnis) = &config.heic_decoder_verzeichnis {
        if !verzeichnis.is_dir() {
            anyhow::bail!(
                "--heic-decoder-verzeichnis ist kein Verzeichnis: {}",
                verzeichnis.display()
            );
        }
        tracing::warn!(
            "HEIC-Decoder: Dateien aus {} ersetzen die eingebettete libheif",
            verzeichnis.display()
        );
    }
    // LFH-993: Wächter der Offline-Karten; die Vorgabe gilt, solange in der Verwaltung nichts
    // gespeichert ist.
    let auto_vorgabe = lifeline_hub::karte::auto_aktualisierung::Einstellung {
        // LLH-2680: Ohne Internet folgt die Vorgabe dem Schalter.
        automatisch: config.karten_auto_aktualisierung && config.internet,
        intervall_stunden: config.karten_auto_aktualisierung_intervall_stunden,
    };
    tracing::info!(
        automatisch = auto_vorgabe.automatisch,
        intervall_stunden = auto_vorgabe.intervall_stunden,
        "Offline-Karten: Vorgabe der automatischen Aktualisierung (gilt, solange in der \
         Verwaltung nichts gespeichert ist)"
    );
    let mut fachebenen = lifeline_hub::karte::FachebenenState::neu();
    if !config.nina {
        // LLH-2104: MoWaS-Auflage „nicht gewerblich“; der Betreiber hat die Ebene abgeschaltet.
        fachebenen = fachebenen.mit_abgeschaltet(&["nina"]);
        tracing::info!(
            "Fachebene NINA abgeschaltet (--nina false): kein Abruf bei warnung.bund.de"
        );
    }
    if !config.internet {
        // LLH-2680: Server ohne Internet; Wetter, Pegel und die Fachebenen aus dem Netz fragen
        // keine Quelle.
        fachebenen = fachebenen.ohne_internet();
        tracing::info!(
            "Ohne Internet (--internet false): kein Abruf von Wetter, Pegel und Fachebenen aus \
             dem Netz"
        );
    }
    // LLH-2523: nur die e2e-Suite schaltet das Wetter-Doppel zu; ein Release-Binary startet damit
    // nicht (wie `--ausgang-testzusteller`).
    if config.wetter_doppel {
        match fachebenen.mit_wetter_doppel() {
            Some(fe) => {
                fachebenen = fe;
                tracing::warn!(
                    "Wetter: Doppel aktiv (--wetter-doppel), kein Abruf bei Bright Sky, keine \
                     amtlichen Warnungen"
                );
            }
            None => {
                eprintln!("--wetter-doppel gibt es nur in Debug-Builds.");
                std::process::exit(2);
            }
        }
    }
    // Der kurz getimeboxte Fachebenen-Client holt auch das Katalog-Manifest (wie `offline_katalog`).
    let mut auto_aktualisierung = lifeline_hub::karte::auto_aktualisierung::AutoAktualisierung::neu(
        auto_vorgabe,
        fachebenen.client.clone(),
    );
    // LLH-2738: Ohne Internet gilt der Vorgabe-Katalog im Internet als abgeschaltet; eine eigene
    // Katalogadresse kann im eigenen Netz liegen und bleibt.
    let eigene_katalogadresse = config
        .offline_katalog_manifest_url
        .as_deref()
        .is_some_and(|u| !u.trim().is_empty());
    if !config.internet && !eigene_katalogadresse {
        auto_aktualisierung = auto_aktualisierung.ohne_vorgabe_katalog();
        tracing::info!(
            "Ohne Internet: Offline-Katalog und automatische Kartenaktualisierung abgeschaltet, \
             Online-Grundkarten aus"
        );
    }
    // LLH-2222: ein ungültiger Name in `--betreiber` bricht den Start ab.
    let betreiber = lifeline_hub::auth::betreiber::Betreiber::aus_namen(&config.betreiber)
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    lifeline_hub::auth::betreiber::melde_beim_start(&pool, &betreiber).await;
    // LLH-2284, ADR-0167: Online-Stufe der Leckprüfung neuer Passwörter, Vorgabe aus.
    let passwort_leckpruefung = if config.passwort_leckpruefung {
        tracing::info!("Leckprüfung neuer Passwörter an (api.pwnedpasswords.com)");
        lifeline_hub::auth::passwort_pruefung::Leckpruefung::an()
    } else {
        lifeline_hub::auth::passwort_pruefung::Leckpruefung::default()
    };
    // LLH-2405, ADR-0158: ein Code in falscher Form bricht den Start ab (die Meldung nennt ihn
    // nicht). Der Schalter verschiebt eine Vertrauensgrenze und steht deshalb im Log.
    let review_zugang = lifeline_hub::helfer::review_zugang::Schalter::aus_code(
        config
            .review_zugang_code
            .as_ref()
            .map(lifeline_hub::config::GeheimesPasswort::als_str),
    )
    .map_err(|e| anyhow::anyhow!("{e}"))?;
    if review_zugang.is_an() {
        tracing::warn!(
            "Review-Zugang aktiv: --review-zugang-code (LIFELINE_REVIEW_ZUGANG_CODE) ist \
             gesetzt — Anmeldungen über die Review-Einladung werden ohne Einsatzverwaltung \
             bestätigt. Nur auf einem Testserver setzen."
        );
    }
    let pool_fuer_ende = pool.clone();
    let state = AppState {
        pool,
        live,
        fachebenen,
        karten_dir,
        download_client: lifeline_hub::karte::download::download_client(),
        download_fortschritt: lifeline_hub::karte::download::neue_fortschritt_map(),
        karten_service_url: config.karten_service_url.clone(),
        karten_service_token: config
            .karten_service_token
            .as_ref()
            .map(|t| t.als_str().to_string()),
        auto_aktualisierung,
        backup_download: Default::default(),
        einsatzakte_bau: Default::default(),
        backup_empfaenger,
        datentraeger: datentraeger.clone(),
        adapter: adapter_rahmen.clone(),
        ausgang_wecker: ausgang_wecker.clone(),
        fremdebene_abrufer: Default::default(),
        drohne,
        speicher: lifeline_hub::speicher::Speichergrenzen::aus_config(
            &config.db_path,
            config.upload_mindestplatz_mib,
            config.einsatz_speicher_hinweis_mib,
        ),
        geocoder: if config.internet {
            Default::default()
        } else {
            lifeline_hub::geocoding::Geocoder::default().ohne_internet()
        },
        betreiber,
        review_zugang,
        passwort_leckpruefung,
    };
    // LFH-993: Wächter der Offline-Karten (erste Prüfung 60 s nach dem Start).
    lifeline_hub::karte::auto_aktualisierung::starte_waechter(state.clone());
    // LLH-2405, ADR-0158: Review-Zugang einrichten (mit Schalter) oder eine übrig gebliebene
    // Review-Einladung widerrufen (ohne), danach mit Schalter der Takt.
    lifeline_hub::helfer::review_zugang::start(&state).await;
    let spiegel_pool = state.pool.clone();
    let regie_state = state.clone();
    let app = build_router_mit(
        state,
        RouterOptionen {
            demo_daten: config.demo_daten,
            zulassungs_budget: None,
            heic_decoder_verzeichnis: config.heic_decoder_verzeichnis.clone(),
            tls: config.tls,
            einwurf_allow_http: config.einwurf_allow_http,
            dokument_eingang_allow_http: config.dokument_eingang_allow_http,
            upload_durchsatz: None,
            hsts: config.hsts_aktiv(),
            csp_mode: config.csp_mode(),
        },
    );
    lifeline_hub::instanz::spiegel::takt::start(spiegel_pool, app.clone());
    // Regie der Übungen (LLH-2717): fällige digitale Einlagen und gespielte Stellen.
    lifeline_hub::uebung::takt::start(regie_state, app.clone());

    let ergebnis = if config.tls {
        // rustls 0.23 wählt bei genau einem kompilierten Provider-Feature dessen Default
        // automatisch;
        // deshalb keine hartkodierte Provider-Zeile.

        // SANs: localhost + Bind-IP + optionaler Hostname.
        let bind_ip = config
            .bind
            .split(':')
            .next()
            .unwrap_or("127.0.0.1")
            .to_string();
        let mut sans = vec!["localhost".to_string(), "127.0.0.1".to_string()];
        if bind_ip != "127.0.0.1" && bind_ip != "localhost" && !bind_ip.is_empty() {
            sans.push(bind_ip.clone());
        }
        if let Some(h) = &config.tls_hostname {
            sans.push(h.clone());
        }

        if (bind_ip == "0.0.0.0" || bind_ip == "::" || bind_ip.is_empty())
            && config.tls_hostname.is_none()
        {
            tracing::warn!(
                "TLS bind ist {} ohne --tls-hostname: das Zertifikat deckt keine erreichbare LAN-Adresse ab. \
                 Für Zugriff von anderen Geräten --tls-hostname <server-hostname/IP> setzen.",
                bind_ip
            );
        }

        let (cert_pfad, key_pfad) = lifeline_hub::tls::beschaffe_cert(
            config.tls_cert.as_deref(),
            config.tls_key.as_deref(),
            &config.db_path,
            config.tls_mkcert_install,
            sans,
        )
        .await?;
        let fingerabdruck = std::fs::read(&cert_pfad)
            .ok()
            .and_then(|pem| lifeline_hub::instanz::identitaet::tls_fingerabdruck_pem(&pem));
        lifeline_hub::instanz::identitaet::save_tls_zertifikat(&tls_pool, fingerabdruck.as_deref())
            .await?;
        let tls_config =
            axum_server::tls_rustls::RustlsConfig::from_pem_file(&cert_pfad, &key_pfad).await?;

        // Anders als `TcpListener::bind` erwartet axum-server eine `SocketAddr`: unter `--tls` muss
        // `--bind` IP:Port sein (Hostnamen gehen nur im HTTP-Modus).
        let addr: std::net::SocketAddr = config.bind.parse().map_err(|e| {
            anyhow::anyhow!("--bind muss unter --tls IP:Port sein (kein Hostname): {e}")
        })?;
        tracing::info!("Server (HTTPS) lauscht auf {}", addr);

        let handle = graceful_handle(stopp.clone());
        // Slow-Loris-Schutz (LFH-231). Der innere Akzeptor läuft vor dem TLS-Handshake, das
        // Verbindungs-Permit deckt ihn mit ab.
        let mut server = axum_server::bind_rustls(addr, tls_config)
            .map(|a| a.acceptor(verbindung::SemaphorAkzeptor::default()));
        verbindung::zeitschranken_setzen(&mut server, verbindung::Fristen::default());
        // `with_connect_info`: ohne ist die Peer-Adresse im Handler nicht verfügbar — Audit-Spur
        // ohne
        // Quell-IP, Rate-Limit wirkungslos. Muss auf BEIDEN Serve-Pfaden stehen.
        server
            .handle(handle)
            .serve(app.into_make_service_with_connect_info::<std::net::SocketAddr>())
            .await
    } else {
        // `axum::serve` gibt keinen Zugriff auf die hyper-Parameter; ohne Header-Lese-Timeout wäre
        // der
        // HTTP-Pfad gegen Slow Loris ungeschützt. Deshalb läuft er über `axum-server` wie der
        // TLS-Pfad. Gebunden wird weiter über `TcpListener::bind`, damit Hostnamen aufgelöst
        // werden.
        let listener = tokio::net::TcpListener::bind(&config.bind).await?;
        tracing::info!("Server lauscht auf {}", config.bind);

        let handle = graceful_handle(stopp.clone());
        // `from_tcp` liefert ein `io::Result` (die Konvertierung nach tokio kann scheitern).
        let mut server = axum_server::from_tcp(listener.into_std()?)?
            .acceptor(verbindung::SemaphorAkzeptor::default());
        verbindung::zeitschranken_setzen(&mut server, verbindung::Fristen::default());
        server
            .handle(handle)
            .serve(app.into_make_service_with_connect_info::<std::net::SocketAddr>())
            .await
    };

    herunterfahren(
        &stopp,
        backup_task,
        webhook_task,
        adapter_task,
        pool_fuer_ende,
    )
    .await;
    ergebnis?;
    Ok(())
}

/// Frist, die eine beim Herunterfahren laufende Sicherung noch bekommt. Zusammen mit den 10 s
/// des Graceful Shutdown bleibt das unter den 90 s, nach denen systemd per Vorgabe SIGKILL
/// schickt; was länger dauert, räumt der nächste Start als Teildatei weg.
const BACKUP_ENDE_FRIST: std::time::Duration = std::time::Duration::from_secs(45);

/// Wie lange das Herunterfahren auf eine laufende Webhook-Zustellung wartet: ihr Zeitlimit und
/// etwas Luft für das Festhalten des Ergebnisses.
const WEBHOOK_ENDE_FRIST: std::time::Duration = std::time::Duration::from_secs(20);

/// Wie lange das Herunterfahren auf einen laufenden Adapter-Abruf wartet: sein Zeitlimit und
/// etwas Luft für das Festhalten des Ergebnisses.
const ADAPTER_ENDE_FRIST: std::time::Duration = std::time::Duration::from_secs(25);

/// Nach dem Serve (LFH-926): Sicherungs-Task stoppen und begrenzt abwarten, dann den Pool
/// schließen, damit SQLite den WAL zurückschreibt und keine Verbindung mitten im Schreiben
/// abreißt.
async fn herunterfahren(
    stopp: &tokio::sync::watch::Sender<bool>,
    backup_task: Option<tokio::task::JoinHandle<()>>,
    webhook_task: tokio::task::JoinHandle<()>,
    adapter_task: tokio::task::JoinHandle<()>,
    pool: sqlx::SqlitePool,
) {
    let _ = stopp.send(true);
    if let Some(task) = backup_task {
        backup::scheduler::auf_ende_warten(task, BACKUP_ENDE_FRIST).await;
    }
    // Der Lauf beginnt keine Zustellung mehr und wartet auf die laufenden; jede endet spätestens
    // nach ihrem Zeitlimit. Was danach noch läuft, wird abgebrochen und beim nächsten Start
    // wiederholt (mindestens einmal).
    let mut webhook_task = webhook_task;
    if tokio::time::timeout(WEBHOOK_ENDE_FRIST, &mut webhook_task)
        .await
        .is_err()
    {
        webhook_task.abort();
        tracing::warn!("Webhook-Zustellung beim Herunterfahren abgebrochen");
    }
    // Adapter (LLH-2017): wie die Webhooks; ein abgebrochener Abruf läuft beim nächsten Start.
    let mut adapter_task = adapter_task;
    if tokio::time::timeout(ADAPTER_ENDE_FRIST, &mut adapter_task)
        .await
        .is_err()
    {
        adapter_task.abort();
        tracing::warn!("Adapter-Abruf beim Herunterfahren abgebrochen");
    }
    // Zugangsspur (LLH-2629): wartende Einträge bekommen vor dem Schließen einen letzten
    // Versuch; was dabei scheitert, meldet sich als verloren.
    lifeline_hub::auth::spur_nachholen::zum_ende(lifeline_hub::auth::spur_nachholen::ENDE_FRIST)
        .await;
    if tokio::time::timeout(std::time::Duration::from_secs(10), pool.close())
        .await
        .is_err()
    {
        tracing::warn!("Datenbank-Pool beim Herunterfahren nicht rechtzeitig geschlossen");
    }
}

/// Subkommando `sqlite-version`: die einkompilierte SQLite-Version ausgeben (LFH-233). Fragt die
/// tatsächlich geladene Bibliothek statt einer Konstante. `build-release.sh` legt die Ausgabe
/// neben den SBOM.
async fn cmd_sqlite_version() -> anyhow::Result<()> {
    let pool = sqlx::SqlitePool::connect("sqlite::memory:").await?;
    let version: String = sqlx::query_scalar("SELECT sqlite_version()")
        .fetch_one(&pool)
        .await?;
    println!("{version}");
    Ok(())
}

/// Subkommando `admin-zugang-zuruecksetzen` (LLH-1493): Einmalpasswort für einen Admin ohne
/// Passkey. Das Passwort steht nur hier am Terminal.
async fn cmd_admin_zugang_zuruecksetzen(db_path: &str, benutzername: &str) -> anyhow::Result<()> {
    if !Path::new(db_path).exists() {
        anyhow::bail!("Datenbank nicht gefunden: {db_path} — Server wurde noch nicht gestartet?");
    }
    let pool = db::connect(db_path).await?;
    let ergebnis =
        lifeline_hub::auth::notfall::admin_zugang_zuruecksetzen(&pool, benutzername).await;
    pool.close().await;
    let z = ergebnis.map_err(|e| anyhow::anyhow!("{e}"))?;
    println!(
        "Zugang zurückgesetzt: {} Passkey(s) entfernt, Sitzungen beendet.",
        z.passkeys_entfernt
    );
    println!(
        "Einmalpasswort (nach der Anmeldung zu ändern): {}",
        z.einmalpasswort
    );
    Ok(())
}

/// Subkommandos `admin-rolle-vergeben` und `admin-rolle-entziehen` (LLH-2358, ADR-0140).
async fn cmd_admin_rolle(db_path: &str, benutzername: &str, vergeben: bool) -> anyhow::Result<()> {
    use lifeline_hub::auth::admin_rolle;
    if !Path::new(db_path).exists() {
        anyhow::bail!("Datenbank nicht gefunden: {db_path} — Server wurde noch nicht gestartet?");
    }
    let pool = db::connect(db_path).await?;
    let ergebnis = if vergeben {
        admin_rolle::admin_rolle_vergeben(&pool, benutzername).await
    } else {
        admin_rolle::admin_rolle_entziehen(&pool, benutzername).await
    };
    pool.close().await;
    let e = ergebnis.map_err(|e| anyhow::anyhow!("{e}"))?;
    let org = e.organisation;
    match (vergeben, e.unveraendert) {
        (true, false) => println!("„{benutzername}“ ist jetzt Admin der Organisation „{org}“."),
        (true, true) => println!("„{benutzername}“ war schon Admin der Organisation „{org}“."),
        (false, false) => {
            println!("„{benutzername}“ ist nicht mehr Admin der Organisation „{org}“.")
        }
        (false, true) => println!("„{benutzername}“ war kein Admin der Organisation „{org}“."),
    }
    if vergeben {
        println!("Lieferungen vom Hub ändern diese Rolle nicht mehr.");
    } else {
        println!("Über die Rolle entscheidet wieder der Hub, sofern das Konto von dort kommt.");
    }
    Ok(())
}

/// Subkommando `instanz-identitaet-erneuern` (LLH-2378, ADR-0179): eine Kopie der Datenbank
/// bekommt eine eigene Instanzidentität.
async fn cmd_instanz_identitaet_erneuern(
    db_path: &str,
    server_gestoppt: bool,
) -> anyhow::Result<()> {
    if !server_gestoppt {
        anyhow::bail!(
            "Gibt der Datenbank {db_path} eine neue Instanzidentität und beendet alle Sitzungen. \
             Nur an einer Kopie ausführen, nie am Original. Den Server vorher stoppen und mit \
             --server-gestoppt bestätigen."
        );
    }
    if !Path::new(db_path).exists() {
        anyhow::bail!("Datenbank nicht gefunden: {db_path} — Server wurde noch nicht gestartet?");
    }
    let pool = db::connect(db_path).await?;
    if let Some(abweichung) = db::stand_abweichung(&pool).await? {
        pool.close().await;
        anyhow::bail!(
            "Die Datenbank passt nicht zu dieser Version ({abweichung}). Erst den Server dieser \
             Version einmal starten und stoppen, dann erneuern."
        );
    }
    let ergebnis = lifeline_hub::instanz::identitaet::erneuern_fuer_kopie(&pool).await;
    pool.close().await;
    let e = ergebnis?;
    println!(
        "Neue Instanzidentität: Fingerabdruck {} (vorher {}).",
        e.fingerabdruck, e.fingerabdruck_vorher
    );
    println!(
        "{} {} beendet; alle melden sich neu an.",
        e.sitzungen_beendet,
        if e.sitzungen_beendet == 1 {
            "Sitzung"
        } else {
            "Sitzungen"
        }
    );
    if e.kopplungen > 0 {
        println!(
            "{} {} zu anderen Instanzen bleiben stehen, kennen aber nur die alte Identität: \
             in der Verwaltung widerrufen und neu koppeln.",
            e.kopplungen,
            if e.kopplungen == 1 {
                "Kopplung"
            } else {
                "Kopplungen"
            }
        );
    }
    Ok(())
}

/// Subkommando `archiv einspielen` (LLH-1494, design.md D10): einen Archivblock als
/// schreibgeschützten Einsatz einspielen, der bis zu 7 Tage bleibt.
async fn cmd_archiv_einspielen(
    db_path: &str,
    datei: &str,
    identitaet: &str,
    org: Option<i64>,
) -> anyhow::Result<()> {
    if !Path::new(db_path).exists() {
        anyhow::bail!("Datenbank nicht gefunden: {db_path} — Server wurde noch nicht gestartet?");
    }
    let schluessel = identitaet_laden(identitaet)?;
    let pool = db::connect(db_path).await?;
    // Der Server darf laufen: der Befehl migriert die Datenbank nicht selbst, sondern verlangt
    // denselben Stand wie diese Version.
    if let Some(abweichung) = db::stand_abweichung(&pool).await? {
        pool.close().await;
        anyhow::bail!(
            "Die Datenbank passt nicht zu dieser Version ({abweichung}). Mit der Version \
             einspielen, mit der der Server läuft."
        );
    }
    // Ein Abbruch (Strg+C, SIGTERM) lässt das Einspielen fallen: so läuft `Drop` der
    // entschlüsselten Zwischendatei, statt dass sie im Klartext neben der Datenbank liegen bleibt.
    // Eine schon übernommene, unvollständige Kopie räumt der Purge-Lauf ab (`FERTIG_MINUTEN`).
    let ergebnis = tokio::select! {
        e = lifeline_hub::einsatz::archiv::einspielen::einspielen(
            &pool,
            Path::new(datei),
            schluessel,
            org.map_or(
                lifeline_hub::einsatz::archiv::einspielen::Ziel::AusArchiv,
                lifeline_hub::einsatz::archiv::einspielen::Ziel::Org,
            ),
            lifeline_hub::einsatz::archiv::einspielen::Akteur::Befehl,
            chrono::Utc::now(),
        ) => Some(e),
        () = shutdown_signal() => None,
    };
    pool.close().await;
    let Some(ergebnis) = ergebnis else {
        anyhow::bail!(
            "Abgebrochen. Die entschlüsselte Zwischendatei ist gelöscht; eine schon übernommene \
             Kopie räumt der Purge-Lauf nach {} Minuten ab.",
            lifeline_hub::einsatz::archiv::einspielen::FERTIG_MINUTEN
        );
    };
    let e = ergebnis.map_err(|e| anyhow::anyhow!("{e}"))?;
    println!(
        "Eingespielt: {} ({}) in {}, Einsatz {} mit {} Inhalten. Schreibgeschützt bis {} (UTC), \
         danach gelöscht.",
        e.einsatznummer.as_deref().unwrap_or("ohne Nummer"),
        e.bezeichnung,
        e.org_name,
        e.einsatz_id,
        e.inhalte,
        e.loeschen_at
    );
    for h in &e.hinweise {
        println!("Hinweis: {h}");
    }
    Ok(())
}

/// Öffnet die Datenbank für einen Archiv-Befehl neben dem laufenden Server: sie muss den Stand
/// dieser Version haben, migriert wird nicht.
async fn archiv_db(db_path: &str) -> anyhow::Result<sqlx::SqlitePool> {
    if !Path::new(db_path).exists() {
        anyhow::bail!("Datenbank nicht gefunden: {db_path} — Server wurde noch nicht gestartet?");
    }
    let pool = db::connect(db_path).await?;
    if let Some(abweichung) = db::stand_abweichung(&pool).await? {
        pool.close().await;
        anyhow::bail!(
            "Die Datenbank passt nicht zu dieser Version ({abweichung}). Mit der Version \
             aufrufen, mit der der Server läuft."
        );
    }
    Ok(pool)
}

/// Subkommando `archiv loeschersuchen` (LLH-1712, design.md D1/D2): fällige Löschersuchen für
/// Personen an archivierten Einsätzen in allen Blöcken vollziehen. Ein Fehler an einem Einsatz
/// hält die übrigen nicht auf; der Befehl endet dann mit einem Fehler.
async fn cmd_archiv_loeschersuchen(
    db_path: &str,
    identitaet: &str,
    einsatz: Option<i64>,
    org: Option<i64>,
) -> anyhow::Result<()> {
    use lifeline_hub::einsatz::archiv::loeschersuchen;
    let schluessel = identitaet_laden(identitaet)?;
    let pool = archiv_db(db_path).await?;
    if let Some(org) = org {
        let bekannt: bool =
            sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM organisation WHERE id = ?)")
                .bind(org)
                .fetch_one(&pool)
                .await?;
        if !bekannt {
            pool.close().await;
            anyhow::bail!("Organisation {org} gibt es hier nicht.");
        }
    }
    let ids = match einsatz {
        Some(id) => vec![id],
        None => loeschersuchen::faellige_einsaetze(&pool, chrono::Utc::now(), org)
            .await
            .map_err(|e| anyhow::anyhow!("{e}"))?,
    };
    if ids.is_empty() {
        pool.close().await;
        match org {
            Some(org) => println!(
                "Keine fälligen Löschersuchen für Personen im Archiv der Organisation {org}."
            ),
            None => println!("Keine fälligen Löschersuchen für Personen im Archiv."),
        }
        return Ok(());
    }
    // Das Signal einmal abonniert, über alle Einsätze: ein Strg+C oder SIGTERM während einer
    // Ablage geht sonst verloren (tokio hat den Handler da schon übernommen, und ein später
    // abonniertes Signal sieht es nicht mehr).
    let abbruch = shutdown_signal();
    tokio::pin!(abbruch);
    let mut abgebrochen = false;
    let mut fehler = 0;
    let mut vollzogen = 0;
    let anzahl = ids.len();
    for (nr, id) in ids.into_iter().enumerate() {
        // Abbrechbar ist nur das Bauen: ein Abbruch lässt es fallen, `Drop` löscht die
        // entschlüsselten Zwischendateien, und an diesem Einsatz ist nichts geändert. Die Ablage
        // ist eine Transaktion und läuft zu Ende; ein Abbruch während ihr wirkt danach.
        if abgebrochen {
            // Das Signal kam während der vorigen Ablage; die ist vollzogen und gemeldet.
            pool.close().await;
            anyhow::bail!(
                "Abgebrochen nach der Ablage von {vollzogen} Einsatz/Einsätzen; {} nicht \
                 bearbeitet, ab Einsatz {id}.{}",
                anzahl - nr,
                if fehler > 0 {
                    format!(" {fehler} Einsatz/Einsätze vorher nicht vollzogen.")
                } else {
                    String::new()
                }
            );
        }
        let gebaut = tokio::select! {
            b = loeschersuchen::neu_bauen(&pool, id, &schluessel, chrono::Utc::now()) => Some(b),
            () = &mut abbruch => None,
        };
        let ergebnis = match gebaut {
            None => {
                pool.close().await;
                anyhow::bail!(
                    "Abgebrochen. Die entschlüsselten Zwischendateien sind gelöscht; an Einsatz \
                     {id} ist nichts geändert{}.",
                    if vollzogen > 0 {
                        ", die zuvor gemeldeten Einsätze bleiben vollzogen"
                    } else {
                        ""
                    }
                );
            }
            Some(Ok(Some(bau))) => {
                let ablage = loeschersuchen::ablegen(&pool, bau);
                tokio::pin!(ablage);
                // Die Ablage läuft zu Ende; ein Signal währenddessen merkt sich der Befehl.
                loop {
                    tokio::select! {
                        r = &mut ablage => break r,
                        () = &mut abbruch, if !abgebrochen => abgebrochen = true,
                    }
                }
            }
            Some(Ok(None)) => Ok(None),
            Some(Err(e)) => Err(e),
        };
        match ergebnis {
            Ok(Some(v)) => {
                vollzogen += 1;
                println!(
                    "Einsatz {} (ID {}): {} in {} {} des Archivs geschwärzt.",
                    v.einsatz_kennung,
                    v.einsatz_id,
                    v.personen.join(", "),
                    v.bloecke,
                    if v.bloecke == 1 { "Block" } else { "Blöcken" }
                )
            }
            Ok(None) => println!(
                "Einsatz {id}: kein fälliger Antrag mit Archiv, oder Antrag bzw. Archiv haben \
                 sich während des Laufs geändert; nichts geändert."
            ),
            Err(e) => {
                eprintln!("Einsatz {id}: {e}");
                fehler += 1;
            }
        }
    }
    // Ein Signal während der letzten Ablage beendet nichts mehr: alles ist bearbeitet.
    let mehrere_orgs: bool = org.is_none()
        && einsatz.is_none()
        && sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM organisation")
            .fetch_one(&pool)
            .await?
            > 1;
    pool.close().await;
    if fehler > 0 {
        anyhow::bail!(
            "{fehler} Einsatz/Einsätze nicht vollzogen; dort ist nichts geändert.{}",
            if mehrere_orgs {
                " Gehören sie zu einer anderen Organisation, mit --org eingrenzen."
            } else {
                ""
            }
        );
    }
    Ok(())
}

/// Subkommando `archiv umschluesseln` (LLH-2638, ADR-0190): Blöcke, die noch an anderen als den
/// geprüften Archiv-Schlüsseln liegen (vor allem klassischen nach dem ersten pq-Schlüssel), mit
/// einem bisherigen privaten Schlüssel öffnen und an die geprüften neu verschlüsseln. Ablauf und
/// Abbruch wie `archiv loeschersuchen`.
async fn cmd_archiv_umschluesseln(
    db_path: &str,
    identitaet: &str,
    einsatz: Option<i64>,
    org: Option<i64>,
) -> anyhow::Result<()> {
    use lifeline_hub::einsatz::archiv::umschluesseln;
    let schluessel = identitaet_laden(identitaet)?;
    let pool = archiv_db(db_path).await?;
    if let Some(org) = org {
        let bekannt: bool =
            sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM organisation WHERE id = ?)")
                .bind(org)
                .fetch_one(&pool)
                .await?;
        if !bekannt {
            pool.close().await;
            anyhow::bail!("Organisation {org} gibt es hier nicht.");
        }
    }
    let ids = match einsatz {
        Some(id) => vec![id],
        None => umschluesseln::kandidaten(&pool, org, None)
            .await
            .map_err(|e| anyhow::anyhow!("{e}"))?,
    };
    if ids.is_empty() {
        pool.close().await;
        match org {
            Some(org) => println!(
                "Alle Archive der Organisation {org} liegen an ihren geprüften Archiv-Schlüsseln."
            ),
            None => println!("Alle Archive liegen an den geprüften Archiv-Schlüsseln."),
        }
        return Ok(());
    }
    // Das Signal einmal abonniert, über alle Einsätze (wie `archiv loeschersuchen`).
    let abbruch = shutdown_signal();
    tokio::pin!(abbruch);
    let mut abgebrochen = false;
    let mut fehler = 0;
    let mut erledigt = 0;
    let anzahl = ids.len();
    for (nr, id) in ids.into_iter().enumerate() {
        // Abbrechbar ist nur das Bauen; die Ablage ist eine Transaktion und läuft zu Ende.
        if abgebrochen {
            pool.close().await;
            anyhow::bail!(
                "Abgebrochen nach der Ablage von {erledigt} Einsatz/Einsätzen; {} nicht \
                 bearbeitet, ab Einsatz {id}.{}",
                anzahl - nr,
                if fehler > 0 {
                    format!(" {fehler} Einsatz/Einsätze vorher nicht umgeschlüsselt.")
                } else {
                    String::new()
                }
            );
        }
        let gebaut = tokio::select! {
            b = umschluesseln::neu_bauen(&pool, id, &schluessel) => Some(b),
            () = &mut abbruch => None,
        };
        let ergebnis = match gebaut {
            None => {
                pool.close().await;
                anyhow::bail!(
                    "Abgebrochen. Die entschlüsselten Zwischendateien sind gelöscht; an Einsatz \
                     {id} ist nichts geändert{}.",
                    if erledigt > 0 {
                        ", die zuvor gemeldeten Einsätze bleiben umgeschlüsselt"
                    } else {
                        ""
                    }
                );
            }
            Some(Ok(Some(bau))) => {
                let ablage = umschluesseln::ablegen(&pool, bau);
                tokio::pin!(ablage);
                loop {
                    tokio::select! {
                        r = &mut ablage => break r,
                        () = &mut abbruch, if !abgebrochen => abgebrochen = true,
                    }
                }
            }
            Some(Ok(None)) => Ok(None),
            Some(Err(e)) => Err(e),
        };
        match ergebnis {
            Ok(Some(u)) => {
                erledigt += 1;
                println!(
                    "Einsatz {} (ID {}): {} {} an die geprüften Archiv-Schlüssel neu \
                     verschlüsselt.",
                    u.einsatz_kennung,
                    u.einsatz_id,
                    u.bloecke,
                    if u.bloecke == 1 { "Block" } else { "Blöcke" }
                )
            }
            Ok(None) => println!(
                "Einsatz {id}: kein Block an anderen Schlüsseln, oder das Archiv hat sich während \
                 des Laufs geändert; nichts geändert."
            ),
            Err(e) => {
                eprintln!("Einsatz {id}: {e}");
                fehler += 1;
            }
        }
    }
    let mehrere_orgs: bool = org.is_none()
        && einsatz.is_none()
        && sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM organisation")
            .fetch_one(&pool)
            .await?
            > 1;
    pool.close().await;
    if fehler > 0 {
        anyhow::bail!(
            "{fehler} Einsatz/Einsätze nicht umgeschlüsselt; dort ist nichts geändert.{}",
            if mehrere_orgs {
                " Gehören sie zu einer anderen Organisation, mit --org eingrenzen."
            } else {
                ""
            }
        );
    }
    Ok(())
}

/// Subkommando `archiv personen` (LLH-1712, design.md D6): im gültigen Block eines archivierten
/// Einsatzes nach einer Person suchen. Den Suchtext schreibt der Befehl in kein Log.
async fn cmd_archiv_personen(
    db_path: &str,
    einsatz: i64,
    identitaet: &str,
    suche: &str,
) -> anyhow::Result<()> {
    let schluessel = identitaet_laden(identitaet)?;
    let pool = archiv_db(db_path).await?;
    let ergebnis = tokio::select! {
        e = lifeline_hub::einsatz::archiv::personen::suchen(
            &pool, einsatz, &schluessel, suche, chrono::Utc::now(),
        ) => Some(e),
        () = shutdown_signal() => None,
    };
    pool.close().await;
    let Some(ergebnis) = ergebnis else {
        anyhow::bail!("Abgebrochen. Die entschlüsselte Zwischendatei ist gelöscht.");
    };
    let treffer = ergebnis.map_err(|e| anyhow::anyhow!("{e}"))?;
    if treffer.is_empty() {
        println!("Keine Treffer.");
    }
    for t in treffer {
        println!(
            "{}\t{}\terfasst {} (UTC)\t{}",
            t.kennung,
            t.art.bezeichnung(),
            t.erfasst_at,
            if t.name.is_empty() {
                "(Name geschwärzt)"
            } else {
                t.name.as_str()
            }
        );
    }
    Ok(())
}

/// Subkommando `backup`: konsistente Sicherung in `out` schreiben, mit Empfängern verschlüsselt
/// (LFH-1002). Fehlt dann die Endung `.age`, wird sie angehängt, damit niemand die Datei für
/// eine lesbare Datenbank hält.
async fn cmd_backup(
    db_path: &str,
    out: &str,
    empfaenger: &backup::Empfaenger,
) -> anyhow::Result<()> {
    if !Path::new(db_path).exists() {
        anyhow::bail!("Datenbank nicht gefunden: {db_path} — Server wurde noch nicht gestartet?");
    }
    let out = if !empfaenger.ist_leer() && !out.ends_with(backup::verschluesselung::AGE_ENDUNG) {
        format!("{out}{}", backup::verschluesselung::AGE_ENDUNG)
    } else {
        out.to_owned()
    };
    let ziel = Path::new(&out);
    if ziel.exists() {
        anyhow::bail!("Zieldatei existiert bereits: {out} (VACUUM INTO überschreibt nicht)");
    }
    let pool = db::connect(db_path).await?;
    let groesse = backup::erzeuge_sicherung_mit(&pool, ziel, empfaenger).await?;
    pool.close().await;
    if empfaenger.ist_leer() {
        println!("Sicherung erstellt: {out} ({groesse} Bytes, unverschlüsselt)");
    } else {
        println!("Sicherung erstellt: {out} ({groesse} Bytes, verschlüsselt)");
    }
    Ok(())
}

/// Subkommando `restore`: Sicherung `from` an Stelle von `db_path` einspielen.
///
/// Eine verschlüsselte Sicherung braucht `identitaet` (LFH-1002): eine `age`-Identitätsdatei oder
/// `-` für stdin. Ist die Datei mit einer Passphrase geschützt, kommt diese von stdin.
async fn cmd_restore(
    db_path: &str,
    from: &str,
    force: bool,
    server_gestoppt: bool,
    identitaet: Option<&str>,
) -> anyhow::Result<()> {
    if !force {
        anyhow::bail!(
            "Restore überschreibt die Datenbank {db_path}. Zum Bestätigen --force angeben \
             (Server vorher stoppen!)."
        );
    }
    let schluessel = match identitaet {
        None => None,
        Some(quelle) => Some(identitaet_laden(quelle)?),
    };
    backup::restore::restore_aus_datei_mit(
        Path::new(from),
        Path::new(db_path),
        server_gestoppt,
        schluessel.as_ref(),
    )
    .await?;
    println!("Sicherung {from} wurde nach {db_path} eingespielt.");
    Ok(())
}

/// Liest die Identität für `restore --identitaet`: aus der Datei oder bei `-` von stdin. Eine mit
/// Passphrase geschützte Datei entsperrt die erste Zeile von stdin; kommt schon die Identität von
/// stdin, bleibt dafür nichts, und es bricht ab.
fn identitaet_laden(quelle: &str) -> anyhow::Result<backup::verschluesselung::Schluessel> {
    use std::io::{BufRead, Read};
    let (inhalt, name) = if quelle == "-" {
        let mut inhalt = Vec::new();
        std::io::stdin().lock().read_to_end(&mut inhalt)?;
        (inhalt, None)
    } else {
        let inhalt = std::fs::read(quelle)
            .map_err(|e| anyhow::anyhow!("Identitätsdatei {quelle} nicht lesbar: {e}"))?;
        (inhalt, Some(quelle.to_owned()))
    };
    let von_stdin = name.is_none();
    let schluessel = backup::verschluesselung::Schluessel::laden(inhalt, name, || {
        if von_stdin {
            return Err(std::io::Error::other(
                "die Identität kam schon über stdin; eine geschützte Identität als Datei angeben",
            ));
        }
        eprintln!("Passphrase der Identitätsdatei (eine Zeile auf stdin):");
        let mut zeile = String::new();
        std::io::stdin().lock().read_line(&mut zeile)?;
        Ok(zeile)
    })?;
    Ok(schluessel)
}

/// `Handle` für den Graceful Shutdown mit 10-Sekunden-Frist für beide Serve-Pfade — eine
/// SSE-Verbindung hielte den Shutdown sonst beliebig offen. `SocketAddr`, weil beide Pfade auf
/// IP binden (`Handle<A: Address>` kann auch Unix-Sockets tragen). Das Signal stoppt zugleich die
/// automatische Sicherung, damit während der Frist keine neue beginnt (LFH-926).
fn graceful_handle(
    stopp: tokio::sync::watch::Sender<bool>,
) -> axum_server::Handle<std::net::SocketAddr> {
    let handle = axum_server::Handle::new();
    let h2 = handle.clone();
    tokio::spawn(async move {
        shutdown_signal().await;
        let _ = stopp.send(true);
        h2.graceful_shutdown(Some(std::time::Duration::from_secs(10)));
    });
    handle
}

/// Wartet auf ein Shutdown-Signal (SIGINT/Ctrl+C oder SIGTERM) für einen sauberen Shutdown.
async fn shutdown_signal() {
    let ctrl_c = async {
        if let Err(err) = tokio::signal::ctrl_c().await {
            tracing::warn!("Ctrl+C-Handler konnte nicht installiert werden: {err}");
            std::future::pending::<()>().await;
        }
    };

    #[cfg(unix)]
    let terminate = async {
        use tokio::signal::unix::{signal, SignalKind};
        match signal(SignalKind::terminate()) {
            Ok(mut stream) => {
                stream.recv().await;
            }
            Err(err) => {
                tracing::warn!("SIGTERM-Handler konnte nicht installiert werden: {err}");
                std::future::pending::<()>().await;
            }
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }

    tracing::info!("Shutdown-Signal empfangen, fahre herunter");
}
