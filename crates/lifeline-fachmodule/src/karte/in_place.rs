//! In-Place-Aktualisierung einer heruntergeladenen Offline-Karte (LFH-993, LLH-2698): für
//! „Jetzt aktualisieren“ und den Wächter der Automatik gemeinsam.

use crate::app_zustand::AppState;
use crate::config::OfflineKatalogEintrag;
use crate::error::AppError;
use crate::karte::auto_aktualisierung::LadeFehler;
use crate::karte::download::{self, Fortschritt};
use crate::karte::registry::repo::{self, OfflineKarte};
use std::path::Path as FsPath;
use std::sync::Arc;

/// GET /api/map/offline-maps — alle Offline-Karten. Lesen: admin ODER Führungskraft (read-only).
/// Ein passender Katalog-Eintrag für ein Update: gleicher `name`, andere (neuere) `url` — und
/// **vollständig gepinnt/lieferbar** (echte URL + sha256). Ein ungebauter Platzhalter (TODO-URL)
/// wird NIE als Update angeboten, sonst liefe „Aktualisieren" auf eine nicht-ladbare URL
/// (LFH-206-Bugfix). Karten ohne `quell_url` (z. B. per eigener URL registriert) gelten als aktuell.
///
/// LFH-993: Auch bei GLEICHER URL ist ein Eintrag neuer, wenn sein Pin von der Prüfsumme der
/// installierten Datei abweicht — die Dateinamen tragen nur das Datum, ein zweiter Bau am selben
/// Tag behält die URL. Ohne installierte Prüfsumme lässt sich das nicht belegen → aktuell.
pub fn finde_update_eintrag<'a>(
    name: &str,
    quell_url: Option<&str>,
    sha256_installiert: Option<&str>,
    katalog: &'a [OfflineKatalogEintrag],
) -> Option<&'a OfflineKatalogEintrag> {
    let qu = quell_url?;
    katalog.iter().find(|e| {
        let neuer_pin = matches!(
            (e.sha256.as_deref(), sha256_installiert),
            (Some(pin), Some(ist)) if pin != ist
        );
        e.name == name && (e.url != qu || neuer_pin) && crate::config::eintrag_ist_lieferbar(e)
    })
}

/// Finalisiert einen In-Place-Hot-Swap (B3, LFH-187): benennt die fertige `.part`-Datei atomar über
/// die weiterhin aktive Datei `karte-{id}.mbtiles`, aktualisiert die Metadaten DERSELBEN Zeile
/// (Größe/sha256/geaendert_at → neuer Cache-Bust-Token) und verwirft den Reader-Cache. Die Zeile
/// bleibt durchgehend `bereit`+aktiv → die Live-Karte serviert bis zum atomaren Swap die alte
/// Datei, danach die neue. Fehler werden zurückgegeben; die `.part` räumt der Aufrufer auf.
pub async fn finalisiere_in_place_download(
    pool: &sqlx::SqlitePool,
    karten_dir: &FsPath,
    id: i64,
    groesse: i64,
    sha256: &str,
    neue_quell_url: &str,
) -> Result<(), String> {
    let dateiname = format!("karte-{id}.mbtiles");
    let part = karten_dir.join(format!("{dateiname}.part"));
    let ziel = karten_dir.join(&dateiname);
    // Atomarer Swap: POSIX-rename ersetzt die Zieldatei in-place; die alte Inode bleibt für bereits
    // geöffnete Reader gültig, bis der gecachte Pool dieses Pfads verworfen wird.
    tokio::fs::rename(&part, &ziel)
        .await
        .map_err(|e| format!("Rename: {e}"))?;
    // Reader-Cache VOR dem DB-Update verwerfen: die Datei hat eine neue Inode, der gecachte Pool
    // (per Pfad gekeyt) hält sonst das alte Handle → würde die alte Datei weiterservieren. Nur
    // dieser Pfad; die übrigen Regionen behalten ihren Pool (LFH-934).
    crate::karte::mbtiles::invalidate_reader_fuer(&ziel);
    repo::markiere_bereit(pool, id, &dateiname, groesse, sha256)
        .await
        .map_err(|e| format!("markiere_bereit: {e}"))?;
    // quell_url auf die neue (Katalog-)URL setzen — sonst bliebe die Update-Erkennung
    // (quell_url != katalog.url) dauerhaft „Update verfügbar" und das „Stand"-Datum veraltet.
    repo::aktualisiere_quell_url(pool, id, neue_quell_url)
        .await
        .map_err(|e| format!("quell_url: {e}"))?;
    Ok(())
}

/// Verarbeitet das Download-Ergebnis eines In-Place-Reloads (B3): bei Erfolg atomarer Swap +
/// Metadaten-Update; bei Fehler NUR `.part`-Cleanup — bewusst KEIN `status='fehler'`, denn die alte
/// Datei ist intakt und bleibt aktiv+ausgeliefert (ein Downgrade würde die Live-Karte grundlos
/// abschalten). In den Handler-Task ausgelagert, damit der Fehlerpfad ohne AppState testbar ist.
///
/// LFH-993: Das Ergebnis geht an den Wächter (`AutoAktualisierung::melde_ergebnis`), damit ein
/// Fehler an der Karte sichtbar wird. Prüfsummenfehler und Abbruch sperren die Kombination.
pub async fn verarbeite_in_place_ergebnis(
    pool: &sqlx::SqlitePool,
    karten_dir: &FsPath,
    id: i64,
    neue_quell_url: &str,
    ergebnis: Result<download::DownloadErgebnis, download::DownloadFehler>,
) -> Result<(), LadeFehler> {
    let part = karten_dir.join(format!("karte-{id}.mbtiles.part"));
    match ergebnis {
        Ok(erg) => match finalisiere_in_place_download(
            pool,
            karten_dir,
            id,
            erg.groesse,
            &erg.sha256,
            neue_quell_url,
        )
        .await
        {
            Ok(()) => {
                tracing::info!(
                    "Offline-Karte {id}: In-Place-Reload fertig ({} Bytes)",
                    erg.groesse
                );
                Ok(())
            }
            Err(e) => {
                tracing::error!("In-Place-Swap {id} fehlgeschlagen: {e}");
                // .part aufräumen (bei erfolgtem Rename ein No-op); alte Karte bleibt aktiv.
                let _ = tokio::fs::remove_file(&part).await;
                Err(LadeFehler {
                    text: format!("Tausch fehlgeschlagen: {e}"),
                    sperren: false,
                })
            }
        },
        Err(fehler) => {
            tracing::warn!("In-Place-Reload der Karte {id} fehlgeschlagen: {fehler}");
            let _ = tokio::fs::remove_file(&part).await;
            let sperren = matches!(
                fehler,
                download::DownloadFehler::HashMismatch { .. }
                    | download::DownloadFehler::Abgebrochen
            );
            Err(LadeFehler {
                text: fehler.to_string(),
                sperren,
            })
        }
    }
}

/// Nur unsere gemanagten Downloads (`karte-{id}.mbtiles`) dürfen in-place ersetzt werden —
/// extern registrierte Karten (beliebiger admin-gelieferter Pfad) verwalten wir nicht.
pub fn ist_gemanagt(karte: &OfflineKarte) -> bool {
    karte.pfad == format!("karte-{}.mbtiles", karte.id)
}

pub fn pruefe_gemanagt(karte: &OfflineKarte) -> Result<(), AppError> {
    if ist_gemanagt(karte) {
        Ok(())
    } else {
        Err(AppError::UnprocessableEntity(
            "In-Place-Aktualisierung nur für heruntergeladene Karten (nicht extern registrierte)"
                .into(),
        ))
    }
}

/// Gemeinsamer In-Place-Start (D3, LFH-993) für „Jetzt aktualisieren“ und den Wächter: Plattenplatz prüfen, Fortschritts-Slot atomar reservieren, Download im Hintergrund,
/// danach Tausch oder Aufräumen und Meldung an den Wächter. Die `url` ist bereits geprüft
/// (`validiere_download_url`). `422` bei registrierter Karte, zu wenig Platz oder laufendem
/// Download; `404`, wenn die Karte inzwischen gelöscht ist.
pub async fn starte_in_place_reload(
    state: &AppState,
    karte: &OfflineKarte,
    url: reqwest::Url,
    sha256_erwartet: Option<String>,
    groesse_erwartet: Option<i64>,
) -> Result<(), AppError> {
    pruefe_gemanagt(karte)?;
    let id = karte.id;
    // Sofortiger Plattenplatz-Check bei bekannter Größe (der Per-URL-Content-Length-Check in
    // lade_datei bleibt der Backstop).
    if let Some(erwartet) = groesse_erwartet.filter(|g| *g > 0) {
        if let Ok(frei) = fs4::available_space(&state.karten_dir) {
            if !download::genug_platz(frei, erwartet as u64) {
                let benoetigt = (erwartet as u64).saturating_add(erwartet as u64 / 10);
                return Err(AppError::UnprocessableEntity(format!(
                    "Nicht genug Speicherplatz im Kartenverzeichnis: {frei} Bytes frei, \
                     ~{benoetigt} Bytes benötigt"
                )));
            }
        }
    }

    // Atomare Slot-Reservierung (Check+Insert unter EINEM write-Lock) — verhindert das TOCTOU zweier
    // paralleler In-Place-Reloads auf dieselbe id, die sonst denselben `.part` truncaten/interleaven
    // und eine korrupte Datei über die Live-Karte swappen würden (der sha256-Pin fängt das NICHT,
    // da lade_datei den eigenen Stream hasht, nicht die Datei auf Platte).
    let fortschritt = Arc::new(Fortschritt::default());
    if !download::reserviere_fortschritt(&state.download_fortschritt, id, fortschritt.clone()) {
        return Err(AppError::UnprocessableEntity(
            "Für diese Karte läuft bereits ein Download".into(),
        ));
    }
    // LFH-934: Zwischen dem Lesen der Zeile und der Reservierung kann ein Löschen gelaufen sein
    // (der Katalogabruf davor dauert). Ohne Zeile lüde der Reload eine verwaiste Datei.
    match repo::finde_offline_karte(&state.pool, id).await {
        Ok(Some(_)) => {}
        weg => {
            download::schreibe_fortschritt(&state.download_fortschritt).remove(&id);
            weg?;
            return Err(AppError::NotFound);
        }
    }

    let pool = state.pool.clone();
    let client = state.download_client.clone();
    let karten_dir = state.karten_dir.clone();
    let fortschritt_map = state.download_fortschritt.clone();
    let auto = state.auto_aktualisierung.clone();
    let neue_quell_url = url.to_string();
    tokio::spawn(async move {
        let part = karten_dir.join(format!("karte-{id}.mbtiles.part"));
        tracing::info!(
            "Offline-Karte {id}: In-Place-Reload startet von {}",
            download::host_fuer_log(&url)
        );
        let ergebnis = download::lade_datei(
            &client,
            url,
            &part,
            &fortschritt,
            sha256_erwartet.as_deref(),
            download::MAX_DOWNLOAD_BYTES,
        )
        .await;
        let ausgang =
            verarbeite_in_place_ergebnis(&pool, &karten_dir, id, &neue_quell_url, ergebnis).await;
        // LLH-1119: Adressindex des neuen Stands, solange der Slot noch belegt ist.
        if ausgang.is_ok() {
            crate::karte::adressindex::lade_zur_karte(&client, &karten_dir, id, &neue_quell_url)
                .await;
        }
        download::schreibe_fortschritt(&fortschritt_map).remove(&id);
        auto.melde_ergebnis(id, &neue_quell_url, sha256_erwartet.as_deref(), ausgang);
    });
    Ok(())
}
