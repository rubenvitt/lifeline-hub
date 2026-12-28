//! Die Seite des Hubs (LLH-2392, ADR-0153): Ein Helfergerät meldet sich an seiner Heimat für
//! einen Spiegel an, und die Heimat vermittelt die Kopplung an das ELW, das den Einsatz führt.
//!
//! - [`is_vermittelbar`]: ob ein Spiegel über eine Standardkopplung läuft, deren ELW die
//!   Fähigkeit `helfer_vermittlung` nennt. Sonst bleibt `join` 409 `relay_unsupported`.
//! - Die vermittelte Kopplung lebt am Hub wie eine lokale (Gerätekonto, Sitzung, Push); Ziel-IDs
//!   sind die des Spiegels. Jede Handlung des Geräts geht zusätzlich als Meldung in den Ausgang
//!   ([`super::ausgang`]), Verweise über [`super::abbildung`].
//! - [`wende_entscheide_an`]: Was die Leitung am ELW entscheidet (bestätigen, ablehnen, Ziel,
//!   Ortungsgerät, verlängern, beenden), kommt als Stand im Abgleich und landet an der
//!   vermittelten Kopplung; die App sieht es wie bisher über `GET /api/devices/me`.
//! - [`hole_nach`]: Ziel oder Person eines schon übernommenen Entscheids, die beim Anwenden noch
//!   nicht gespiegelt waren, tragen spätere Runden nach (LLH-2409).
//! - [`beende_vermittelte_tx`]: Wechselt die Führung (der Hub führt selbst oder ein anderes
//!   Gegenüber), enden die vermittelten Kopplungen des Einsatzes mit `lead_changed`.
//! - [`beende_verwaiste`]: Der Takt (`geraet::ablauf`) beendet, was keine Instanzkopplung mehr
//!   trägt, an beiden Seiten.

use super::abbildung::{self, Verweis};
use super::{EntscheidArt, EntscheidStand, HelferEntscheid};
use crate::error::AppError;
use crate::geraet::repo::{self as geraet_repo, HelferZielSpalte, KopplungEreignis};
use crate::helfer::anmeldung::{qualifikationen_liste, HelferEndeGrund, Profil};
use crate::helfer::HelferStatus;
use crate::instanz::repo::KopplungZeile;
use serde::{Deserialize, Serialize};
use sqlx::{SqliteConnection, SqlitePool};
use std::collections::HashMap;

/// Kennung einer Instanzkopplung (`instanz_kopplung.id`).
pub type InstanzKopplungId = i64;

/// Bedingung in SQL über die Instanzkopplung `ik`: Sie trägt die Vermittlung. Eine aktive
/// Standardkopplung, in der diese Instanz die erreichte Seite ist und das ELW beim letzten Melden
/// die Fähigkeit genannt hat. Eine Direktkopplung vermittelt nie.
pub const KOPPLUNG_VERMITTELT_SQL: &str = "(ik.art = 'standard' AND ik.richtung = 'wird_gemeldet' \
     AND ik.zustand = 'aktiv' AND ik.gegenueber_helfer_vermittlung = 1)";

/// Bedingung in SQL: Der Einsatz `einsatz` (Spalte oder Wert) ist ein laufender Spiegel der
/// Instanzkopplung `kopplung`, über eine unwiderrufene Org-Zuordnung einer aktiven Kopplung. Nur
/// solange trägt das ELW dieser Kopplung den Einsatz; der Hub stellt ihm sonst weder Meldungen
/// noch Positionen zu, und der Takt beendet die vermittelten Kopplungen ([`beende_verwaiste`]).
/// Ein Widerruf löscht die Kopplung nicht, er setzt `widerrufen_at`, `beendet_at` und `zustand`.
pub fn spiegel_traegt_sql(einsatz: &str, kopplung: &str) -> String {
    format!(
        "EXISTS (SELECT 1 FROM einsatz_spiegel es \
         JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         JOIN instanz_kopplung ik ON ik.id = iko.kopplung_id \
         WHERE es.einsatz_id = {einsatz} AND iko.kopplung_id = {kopplung} \
           AND es.beendet_at IS NULL AND iko.widerrufen_at IS NULL AND ik.zustand = 'aktiv')"
    )
}

/// Die Instanzkopplung, über die der Einsatz vermittelt wird, wenn er ein laufender Spiegel ist,
/// dessen Org-Zuordnung zu einer Standardkopplung mit Richtung `WirdGemeldet` gehört, deren ELW
/// die Fähigkeit `helfer_vermittlung` nennt. `None` für einen lokalen Einsatz, einen
/// eingefrorenen Spiegel, eine Direktkopplung, ein ELW ohne die Fähigkeit und, solange diese
/// Instanz die Vermittlung selbst nicht kennt ([`super::is_aktiv`]).
pub async fn is_vermittelbar(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<InstanzKopplungId>, AppError> {
    if !super::is_aktiv() {
        return Ok(None);
    }
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT ik.id FROM einsatz e \
         JOIN einsatz_spiegel es ON es.einsatz_id = e.id \
         JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         JOIN instanz_kopplung ik ON ik.id = iko.kopplung_id \
         WHERE e.id = ? AND e.spiegel <> 0 AND es.beendet_at IS NULL \
           AND iko.widerrufen_at IS NULL AND {KOPPLUNG_VERMITTELT_SQL}"
    )))
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Die Instanzkopplung, an die die Helfer-Kopplung vermittelt ist (`vermittelt_an`); `None` für
/// eine lokale. 404 für eine unbekannte Kopplung.
pub async fn load_vermittelt_an(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Option<InstanzKopplungId>, AppError> {
    let zeile: Option<Option<i64>> =
        sqlx::query_scalar("SELECT vermittelt_an FROM geraet_kopplung WHERE id = ?")
            .bind(kopplung_id)
            .fetch_optional(&mut *conn)
            .await?;
    zeile.ok_or(AppError::NotFound)
}

/// Der Verweis auf ein Ziel des Spiegels für das ELW.
pub async fn ziel_verweis(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: HelferZielSpalte,
) -> Result<Verweis, AppError> {
    let (tabelle, id) = match ziel {
        HelferZielSpalte::Einheit(id) => ("einheit", id),
        HelferZielSpalte::Fahrzeug(id) => ("fahrzeug", id),
    };
    abbildung::nach_aussen(conn, einsatz_id, tabelle, id).await
}

/// `daten` der Meldung `angemeldet`: Profil, Wunschziel und Ortungswunsch, wie das ELW die ferne
/// Kopplung anlegt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AngemeldetDaten {
    pub name: String,
    #[serde(default)]
    pub qualifikationen: Vec<String>,
    #[serde(default)]
    pub telefon: Option<String>,
    #[serde(default)]
    pub ziel: Option<Verweis>,
    #[serde(default)]
    pub ortung_gewuenscht: bool,
    #[serde(default)]
    pub person_gewuenscht: bool,
    /// Ablauf der Kopplung am Hub (`zeit::FORMAT`, UTC).
    pub laeuft_ab_at: String,
}

/// `daten` der Meldung `angemeldet` als JSON ([`AngemeldetDaten`]).
pub fn angemeldet_daten(
    profil: &Profil,
    ziel: Option<Verweis>,
    ortung_gewuenscht: bool,
    person_gewuenscht: bool,
    laeuft_ab_at: &str,
) -> serde_json::Value {
    serde_json::json!(AngemeldetDaten {
        name: profil.name.clone(),
        qualifikationen: qualifikationen_liste(profil.qualifikationen.as_deref()),
        telefon: profil.telefon.clone(),
        ziel,
        ortung_gewuenscht,
        person_gewuenscht,
        laeuft_ab_at: laeuft_ab_at.to_owned(),
    })
}

/// Was ein Entscheid am Hub bewirkt hat.
#[derive(Debug, Default)]
struct Wirkung {
    /// Kopplungen, deren Stand sich geändert hat (die App liest ihn neu).
    geaendert: Vec<i64>,
    /// Die Kopplung ist mit diesem Entscheid beendet worden (ihre Live-Ströme enden).
    beendet: Option<i64>,
}

/// Ein angewendeter Entscheid (auch einer ohne Wirkung); der Hub quittiert ihn.
#[derive(Debug, Default)]
struct Angewendet {
    einsatz_id: i64,
    wirkung: Wirkung,
}

/// Die vermittelte Kopplung zu einer Kennung, wie ein Entscheid sie braucht.
#[derive(Debug, sqlx::FromRow)]
struct VermittelteZeile {
    id: i64,
    einsatz_id: i64,
    beendet: bool,
    letztes_ereignis: Option<String>,
    laeuft_ab_at: String,
}

/// `art` für das Log: nur ein bekannter Wire-Wert, nie der Text des ELW.
fn art_text(e: &HelferEntscheid) -> &'static str {
    EntscheidArt::parse(&e.art).map_or("unbekannt", |a| a.as_str())
}

/// Wie ein Entscheid am Hub ausgegangen ist.
enum Ergebnis {
    /// Angewendet oder ohne Wirkung verworfen.
    Angewendet,
    /// Fachlich abgewiesen ([`super::is_fachlich_abgelehnt`]); ein erneuter Versuch hilft nicht.
    Abgewiesen,
    /// Technisch gescheitert (Datenbank, Constraint, Spiegelschutz); ein späterer Versuch kann
    /// gelingen.
    Gescheitert,
}

/// Wendet die Entscheide des ELW auf die vermittelten Kopplungen an (Entscheidung 3) und liefert
/// die Kennungen, die der Hub quittiert. In `handle_abgleich` **nach** dem Übernehmen der
/// Spiegeldaten, damit ein Ziel aus demselben Paket schon übersetzbar ist.
///
/// - Jeder Entscheid läuft in einer eigenen Schreibtransaktion auf `conn` (der Aufrufer hält
///   keine); die App erfährt eine Änderung nach deren Commit (Live-Meldung der Kopplung).
/// - Erst alle Entscheide ohne Ortungsgerät, dann die mit: wechselt das Ortungsgerät eines Ziels
///   in einem Paket, ist der alte Halter frei, bevor der neue es wird (`ux_helfer_ortung_*`).
/// - Quittiert wird, was ein erneuter Versuch nicht ändert: angewendet, schon so, unbekannte
///   Kennung, unlesbarer Stand, fachlich abgelehnt ([`super::is_fachlich_abgelehnt`]). Offen
///   bleibt nur ein Entscheid, an dem die Datenbank scheitert, auch an einem Constraint oder am
///   Schreibschutz des Spiegels (LLH-2409); das ELW schickt ihn mit der nächsten Runde erneut.
/// - Ein Entscheid `aktiv`, dessen Ziel oder Person hier noch nicht gespiegelt ist, gilt sofort
///   für Zustand, Ablauf und Ortungsrolle (LLH-2409, Entscheidung Ruben 04.12.2026); Ziel und
///   Person bleiben leer statt falsch, und [`hole_nach`] trägt sie nach, sobald die Spiegelzeile
///   da ist. Sonst liefe die Kopplung am Hub nach der Frist einer unbestätigten ab, obwohl das
///   ELW sie aktiv führt.
/// - Geschrieben wird nur `geraet_kopplung` (nicht gespiegelt) und der Ausgang, nie der Spiegel:
///   kein ETB, keine Kraft, keine Person. `person_id` verweist nur auf die Spiegelzeile, damit
///   Aufträge an die Person die App erreichen (`helfer::auftraege::EIGENE_ZEILE`).
pub async fn wende_entscheide_an(
    conn: &mut SqliteConnection,
    kopplung: &KopplungZeile,
    entscheide: &[HelferEntscheid],
) -> Result<Vec<String>, AppError> {
    let ergebnisse = wende_an(conn, kopplung, entscheide).await;
    let quittungen: Vec<String> = ergebnisse
        .iter()
        .filter(|(_, e)| !matches!(e, Ergebnis::Gescheitert))
        .map(|(k, _)| k.clone())
        .collect();
    tracing::debug!(
        kopplung_id = kopplung.id,
        quittiert = quittungen.len(),
        offen = ergebnisse.len() - quittungen.len(),
        "Vermittlung: Entscheide des ELW"
    );
    Ok(quittungen)
}

/// Holt nach, was ein schon quittierter Entscheid `aktiv` offen gelassen hat (LLH-2409): Ziel
/// oder Person, die beim Anwenden noch nicht gespiegelt waren. Den Stand hält die vermittelte
/// Kopplung dafür in `vermittlung_quittiert`, nur solange etwas offen ist; jeder Abgleich mit
/// dieser Instanzkopplung wendet ihn nach dem Übernehmen erneut an. Ist alles abbildbar, leert
/// [`schreibe_entscheid`] die Spalte; ein neuer Stand des ELW ersetzt sie. Eine fachliche
/// Ablehnung leert sie auch, sonst versuchte es jede Runde bis zum Ablauf. Liefert die Zahl der
/// nachgeholten Stände.
pub async fn hole_nach(
    conn: &mut SqliteConnection,
    kopplung: &KopplungZeile,
) -> Result<usize, AppError> {
    let zeilen: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT id, ferne_kennung, vermittlung_quittiert FROM geraet_kopplung \
         WHERE vermittelt_an = ? AND ansicht = 'helfer' AND ferne_kennung IS NOT NULL \
           AND vermittlung_quittiert IS NOT NULL AND widerrufen_at IS NULL \
           AND laeuft_ab_at > datetime('now') \
         ORDER BY id LIMIT ?",
    )
    .bind(kopplung.id)
    .bind(i64::try_from(super::HELFER_ENTSCHEIDE_MAX).unwrap_or(i64::MAX))
    .fetch_all(&mut *conn)
    .await?;
    if zeilen.is_empty() {
        return Ok(0);
    }
    let mut ids = HashMap::new();
    let mut entscheide = Vec::with_capacity(zeilen.len());
    for (id, kennung, stand) in zeilen {
        let Ok(daten) = serde_json::from_str::<serde_json::Value>(&stand) else {
            set_offener_stand(conn, id, None).await?;
            continue;
        };
        ids.insert(kennung.clone(), id);
        entscheide.push(HelferEntscheid {
            kennung,
            art: EntscheidArt::Bestaetigt.as_str().to_owned(),
            daten,
        });
    }
    let ergebnisse = wende_an(conn, kopplung, &entscheide).await;
    for (kennung, e) in &ergebnisse {
        if let (Ergebnis::Abgewiesen, Some(&id)) = (e, ids.get(kennung)) {
            set_offener_stand(conn, id, None).await?;
        }
    }
    Ok(ergebnisse.len())
}

/// Die Entscheide in ihrer Reihenfolge (ohne Ortungsgerät zuerst), je mit ihrem Ergebnis.
async fn wende_an(
    conn: &mut SqliteConnection,
    kopplung: &KopplungZeile,
    entscheide: &[HelferEntscheid],
) -> Vec<(String, Ergebnis)> {
    let mut reihe: Vec<(&HelferEntscheid, Option<EntscheidStand>)> = entscheide
        .iter()
        .map(|e| (e, serde_json::from_value(e.daten.clone()).ok()))
        .collect();
    // Stabil: innerhalb beider Gruppen bleibt die Reihenfolge des ELW.
    reihe.sort_by_key(|(_, s)| s.as_ref().is_some_and(|s| s.ortungsgeraet));
    let mut ergebnisse = Vec::with_capacity(reihe.len());
    for (e, stand) in reihe {
        let ergebnis = match wende_einen_an(conn, kopplung.id, &e.kennung, stand.as_ref()).await {
            Ok(a) => {
                melde_live(a.einsatz_id, &a.wirkung);
                Ergebnis::Angewendet
            }
            Err(err) if super::is_fachlich_abgelehnt(&err) => {
                tracing::info!(
                    kopplung_id = kopplung.id,
                    art = art_text(e),
                    status = err.status().as_u16(),
                    "Vermittlung: Entscheid abgewiesen"
                );
                Ergebnis::Abgewiesen
            }
            Err(err) => {
                tracing::warn!(
                    kopplung_id = kopplung.id,
                    art = art_text(e),
                    status = err.status().as_u16(),
                    "Vermittlung: Entscheid vorerst nicht angewendet"
                );
                Ergebnis::Gescheitert
            }
        };
        ergebnisse.push((e.kennung.clone(), ergebnis));
    }
    ergebnisse
}

/// Live nach dem Commit: Die Übersicht der Leitung und die App der Kopplung laden neu; eine
/// beendete Kopplung beendet ihre Live-Ströme.
fn melde_live(einsatz_id: i64, wirkung: &Wirkung) {
    let Some(live) = crate::instanz::stammdaten::live() else {
        return;
    };
    if let Some(id) = wirkung.beendet {
        live.melde_kopplung_ende(id);
    }
    for id in &wirkung.geaendert {
        live.publiziere_helfer(einsatz_id, *id);
    }
}

/// Ein Entscheid in einer eigenen Schreibtransaktion (`BEGIN IMMEDIATE`, Wiederholung bei
/// `SQLITE_BUSY` wie `write_retry!`).
async fn wende_einen_an(
    conn: &mut SqliteConnection,
    kopplung_id: InstanzKopplungId,
    kennung: &str,
    stand: Option<&EntscheidStand>,
) -> Result<Angewendet, AppError> {
    use crate::tx::{backoff, ist_busy, MAX_VERSUCHE};
    use sqlx::Connection;
    let mut versuch = 0u32;
    loop {
        versuch += 1;
        let mut tx = match conn.begin_with("BEGIN IMMEDIATE").await {
            Ok(tx) => tx,
            Err(e) if ist_busy(&e) && versuch < MAX_VERSUCHE => {
                backoff(versuch).await;
                continue;
            }
            Err(e) => return Err(e.into()),
        };
        // Ein Fehler rollt zurück (`tx` fällt aus dem Scope).
        let angewendet = schreibe_entscheid(&mut tx, kopplung_id, kennung, stand).await?;
        match tx.commit().await {
            Ok(()) => return Ok(angewendet),
            Err(e) if ist_busy(&e) && versuch < MAX_VERSUCHE => backoff(versuch).await,
            Err(e) => return Err(e.into()),
        }
    }
}

/// Das eigene Ziel zu einem Verweis des ELW. `Ok(None)`: noch nicht gespiegelt. 400 für einen
/// Verweis, der weder Einheit noch Fahrzeug nennt.
async fn ziel_innen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    v: &Verweis,
) -> Result<Option<HelferZielSpalte>, AppError> {
    let spalte: fn(i64) -> HelferZielSpalte = match v.tabelle.as_str() {
        "einheit" => HelferZielSpalte::Einheit,
        "fahrzeug" => HelferZielSpalte::Fahrzeug,
        _ => {
            return Err(AppError::Validation(
                "Ziel eines Entscheids ist weder Einheit noch Fahrzeug".into(),
            ))
        }
    };
    Ok(abbildung::nach_innen(conn, einsatz_id, v)
        .await?
        .map(spalte))
}

/// Ein Ablauf des ELW, wenn er ein gültiger Zeitpunkt ist, gekappt auf
/// [`HOECHSTENS_STUNDEN`](crate::geraet::HOECHSTENS_STUNDEN) ab jetzt.
fn ablauf(laeuft_ab_at: &str) -> Option<String> {
    let ende = crate::zeit::parse_utc(laeuft_ab_at)?;
    let hoechstens =
        chrono::Utc::now() + chrono::Duration::hours(crate::geraet::HOECHSTENS_STUNDEN);
    Some(crate::zeit::formatiere_utc(ende.min(hoechstens)))
}

/// Merkt an der vermittelten Kopplung `id` den quittierten Stand, dessen Ziel oder Person noch
/// offen ist (`Some`), oder leert den Merker (`None`); [`hole_nach`] liest ihn.
async fn set_offener_stand(
    conn: &mut SqliteConnection,
    id: i64,
    stand: Option<&EntscheidStand>,
) -> Result<(), AppError> {
    let json = stand
        .map(serde_json::to_string)
        .transpose()
        .map_err(|e| AppError::Internal(e.to_string()))?;
    sqlx::query("UPDATE geraet_kopplung SET vermittlung_quittiert = ? WHERE id = ?")
        .bind(json)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Ob die vermittelte Kopplung `id` am Hub eine Abmeldung (`raus` oder `abgemeldet`) im Ausgang
/// hat.
async fn has_abmeldung_im_ausgang(conn: &mut SqliteConnection, id: i64) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM helfer_vermittlung_ausgang \
         WHERE kopplung_id = ? AND art IN ('raus', 'abgemeldet'))",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Ein Schritt der Transaktion: der Stand eines Entscheids an der vermittelten Kopplung.
async fn schreibe_entscheid(
    conn: &mut SqliteConnection,
    kopplung_id: InstanzKopplungId,
    kennung: &str,
    stand: Option<&EntscheidStand>,
) -> Result<Angewendet, AppError> {
    // Unlesbarer Stand oder unbekannter Zustand (neueres ELW): quittieren und verwerfen.
    let Some((s, zustand)) = stand.and_then(|s| HelferStatus::parse(&s.zustand).map(|z| (s, z)))
    else {
        return Ok(Angewendet::default());
    };
    let zeile: Option<VermittelteZeile> = sqlx::query_as(
        "SELECT gk.id, gk.einsatz_id, gk.widerrufen_at IS NOT NULL AS beendet, \
                (SELECT ereignis FROM geraet_kopplung_ereignis \
                 WHERE kopplung_id = gk.id ORDER BY id DESC LIMIT 1) AS letztes_ereignis, \
                gk.laeuft_ab_at \
         FROM geraet_kopplung gk \
         WHERE gk.vermittelt_an = ? AND gk.ferne_kennung = ? AND gk.ansicht = 'helfer'",
    )
    .bind(kopplung_id)
    .bind(kennung)
    .fetch_optional(&mut *conn)
    .await?;
    // Unbekannte Kennung (hier schon abgeräumt, fremd): quittieren.
    let Some(z) = zeile else {
        return Ok(Angewendet::default());
    };
    let mut wirkung = Wirkung::default();
    match zustand {
        HelferStatus::Abgelehnt | HelferStatus::Beendet => {
            let grund = s.grund.as_deref().and_then(HelferEndeGrund::parse);
            let art = match (zustand, grund) {
                (HelferStatus::Abgelehnt, _) => KopplungEreignis::Abgelehnt,
                (_, Some(HelferEndeGrund::Abgemeldet)) => KopplungEreignis::Abgemeldet,
                _ => KopplungEreignis::Widerrufen,
            };
            let beendet = (zustand == HelferStatus::Abgelehnt
                && geraet_repo::helfer_ablehnen_durch(conn, z.id, None).await?)
                || geraet_repo::beenden(conn, z.id, None, art).await?;
            if beendet {
                if grund == Some(HelferEndeGrund::LeadChanged) {
                    geraet_repo::set_ende_grund(conn, z.id, HelferEndeGrund::LeadChanged).await?;
                }
                wirkung.beendet = Some(z.id);
                wirkung.geaendert.push(z.id);
            }
            // Was noch im Ausgang liegt, trifft am ELW eine beendete Kopplung.
            super::ausgang::delete_fuer_kopplung(conn, z.id).await?;
        }
        // Hier schon beendet (etwa „Ich bin raus“ unterwegs): das ELW erfährt es über die Meldung.
        // Hat das Gerät sie selbst beendet (letztes Ereignis `abgemeldet`) und steht keine
        // Abmeldung mehr im Ausgang (am ELW abgewiesen, verloren), hielte das ELW die Kraft bis zu
        // ihrem Ablauf; dann geht `abgemeldet` neu hinaus, auch über der Grenze des Ausgangs. Nie
        // `raus`: ob die Kraft gehen wollte, weiß der Hub nicht mehr. Eine andere offene Meldung
        // (Ziel, Pause, Quittung) hält das nicht auf, sie erreicht am ELW eine laufende Kopplung
        // (LLH-2409). Hat der Hub sie aus einem anderen Grund beendet (Widerruf, verwaist,
        // Führungswechsel), schweigt er: Das ELW beendet seine ferne Kopplung dann selbst, und
        // ein `abgemeldet` schriebe dort den falschen Grund ins ETB.
        HelferStatus::Unbestaetigt | HelferStatus::Aktiv if z.beendet => {
            let vom_geraet =
                z.letztes_ereignis.as_deref() == Some(KopplungEreignis::Abgemeldet.as_str());
            if vom_geraet && !has_abmeldung_im_ausgang(conn, z.id).await? {
                super::ausgang::einreihen(
                    conn,
                    z.id,
                    super::MeldungArt::Abgemeldet,
                    serde_json::json!({}),
                )
                .await?;
                tracing::info!(
                    kopplung_id = z.id,
                    "Vermittlung: Abmeldung einer beendeten Kopplung neu eingereiht"
                );
            }
        }
        // Ein unbestätigter Stand ändert hier nichts: Vor der Bestätigung ändert am ELW nur das
        // Gerät selbst das Ziel (Meldung `ziel_geaendert`), die Leitung setzt ein anderes erst
        // mit dem Bestätigen, und das kommt als `aktiv`. Das ELW schickt einen unbestätigten
        // Stand deshalb nicht (`fern::sammle_entscheide`, LLH-2409); ein anderes ELW wird
        // quittiert, ohne dass der Wunsch des Geräts überschrieben wird.
        HelferStatus::Unbestaetigt => {}
        HelferStatus::Aktiv => {
            // Ziel und Person: noch nicht gespiegelt heißt leer, nie ein falsches; nachgeholt
            // über `vermittlung_quittiert` ([`hole_nach`]). Ein älteres ELW nennt die Person
            // nicht; dann bleibt die Kopplung ohne Person.
            let (ziel, ziel_offen) = match &s.ziel {
                Some(v) => match ziel_innen(conn, z.einsatz_id, v).await? {
                    Some(ziel) => (Some(ziel), false),
                    None => (None, true),
                },
                None => (None, false),
            };
            let (person, person_offen) = match &s.person_verweis {
                Some(v) if v.tabelle != "person" => {
                    return Err(AppError::Validation(
                        "Person eines Entscheids ist keine Person".into(),
                    ))
                }
                Some(v) => match abbildung::nach_innen(conn, z.einsatz_id, v).await? {
                    Some(id) => (Some(id), false),
                    None => (None, true),
                },
                None => (None, false),
            };
            // Erst das Ende: an einer abgelaufenen Kopplung scheitert es mit 409, dann bleibt
            // alles, wie es ist.
            if let Some(ab) = s.laeuft_ab_at.as_deref().and_then(ablauf) {
                if ab != z.laeuft_ab_at {
                    geraet_repo::verlaengern_durch(conn, z.id, &ab, None).await?;
                    wirkung.geaendert.push(z.id);
                }
            }
            for id in geraet_repo::helfer_vermittelt_bestaetigen(
                conn,
                z.id,
                ziel,
                person,
                s.ortungsgeraet,
            )
            .await?
            {
                if !wirkung.geaendert.contains(&id) {
                    wirkung.geaendert.push(id);
                }
            }
            let offen = ziel_offen || person_offen;
            set_offener_stand(conn, z.id, offen.then_some(s)).await?;
        }
    }
    Ok(Angewendet {
        einsatz_id: z.einsatz_id,
        wirkung,
    })
}

/// Beendet beim Führungswechsel jede offene vermittelte Kopplung des Einsatzes mit dem Grund
/// `lead_changed` und löscht die Meldungen aller vermittelten Kopplungen des Einsatzes aus dem
/// Ausgang: Das bisherige ELW führt nicht mehr und hat seine fernen Kopplungen schon selbst
/// beendet (`helfer::ende::beende_alle_im_einsatz`). Aufrufer ist
/// `instanz::spiegel::fuehrung::richte_aus`, in dessen Transaktion; die App erfährt das Ende mit
/// ihrer nächsten Anfrage (401). Liefert die Zahl der beendeten Kopplungen.
pub async fn beende_vermittelte_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<u64, AppError> {
    let kopplungen: Vec<(i64, bool)> = sqlx::query_as(
        "SELECT id, widerrufen_at IS NULL FROM geraet_kopplung \
         WHERE einsatz_id = ? AND ansicht = 'helfer' AND vermittelt_an IS NOT NULL ORDER BY id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut beendet = 0;
    for (id, offen) in kopplungen {
        if offen && geraet_repo::beenden(conn, id, None, KopplungEreignis::Widerrufen).await? {
            geraet_repo::set_ende_grund(conn, id, HelferEndeGrund::LeadChanged).await?;
            beendet += 1;
        }
        super::ausgang::delete_fuer_kopplung(conn, id).await?;
    }
    Ok(beendet)
}

/// Offene Helfer-Kopplungen ohne Gegenstelle (Alias `gk`). Beide Arten tragen `ferne_kennung`,
/// eine lokale nie.
///
/// - Am Hub eine vermittelte, deren Instanzkopplung gelöscht ist (`vermittelt_an` NULL) oder deren
///   Einsatz kein laufender Spiegel dieser Instanzkopplung mehr ist ([`spiegel_traegt_sql`]:
///   Org-Zuordnung widerrufen, Spiegel beendet, Kopplung nicht mehr aktiv).
/// - Am ELW eine ferne, deren Instanzkopplung gelöscht ist (`instanz_kopplung_id` NULL), nicht
///   mehr aktiv ist oder an der die Org des Einsatzes keine unwiderrufene Zuordnung mehr hat.
fn verwaiste_sql() -> String {
    format!(
        "SELECT gk.id, gk.einsatz_id FROM geraet_kopplung gk \
         WHERE gk.ansicht = 'helfer' AND gk.ferne_kennung IS NOT NULL \
           AND gk.widerrufen_at IS NULL AND gk.laeuft_ab_at > datetime('now') \
           AND ((gk.vermittelt_an IS NULL AND gk.instanz_kopplung_id IS NULL) \
                OR (gk.vermittelt_an IS NOT NULL AND NOT {hub}) \
                OR (gk.instanz_kopplung_id IS NOT NULL AND NOT EXISTS ( \
                      SELECT 1 FROM instanz_kopplung ik \
                      JOIN instanz_kopplung_org o ON o.kopplung_id = ik.id \
                      JOIN einsatz e ON e.org_id = o.org_id \
                      WHERE ik.id = gk.instanz_kopplung_id AND e.id = gk.einsatz_id \
                        AND ik.zustand = 'aktiv' AND o.widerrufen_at IS NULL))) \
         ORDER BY gk.id",
        hub = spiegel_traegt_sql("gk.einsatz_id", "gk.vermittelt_an")
    )
}

/// Beendet verwaiste vermittelte und ferne Kopplungen ([`verwaiste_sql`]) ohne handelnde Person
/// und löscht ihre Meldungen aus dem Ausgang; Live-Meldung nach dem Commit. Aufrufer ist der
/// Takt in `geraet::ablauf`. Liefert die Zahl der beendeten Kopplungen.
pub async fn beende_verwaiste(pool: &SqlitePool) -> Result<u64, AppError> {
    let sql = verwaiste_sql();
    let beendet: Vec<(i64, i64)> = crate::write_retry!(pool, |conn| {
        let zeilen: Vec<(i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(sql.as_str()))
            .fetch_all(&mut *conn)
            .await?;
        let mut beendet = Vec::new();
        for (id, einsatz_id) in zeilen {
            if geraet_repo::beenden(conn, id, None, KopplungEreignis::Widerrufen).await? {
                beendet.push((id, einsatz_id));
            }
            super::ausgang::delete_fuer_kopplung(conn, id).await?;
        }
        Ok(beendet)
    })?;
    for (id, einsatz_id) in &beendet {
        melde_live(
            *einsatz_id,
            &Wirkung {
                geaendert: vec![*id],
                beendet: Some(*id),
            },
        );
    }
    Ok(beendet.len() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn angemeldet_daten_tragen_profil_und_ziel() {
        let profil = Profil {
            name: "Max M.".into(),
            qualifikationen: Some("Sanitäter,Gruppenführer".into()),
            telefon: None,
        };
        let ziel = Verweis {
            tabelle: "einheit".into(),
            schluessel: "3".into(),
            gegen: Some("9".into()),
        };
        let daten = angemeldet_daten(
            &profil,
            Some(ziel.clone()),
            true,
            false,
            "2026-12-03 10:00:00",
        );
        assert_eq!(daten["name"], "Max M.");
        assert_eq!(
            daten["qualifikationen"],
            serde_json::json!(["Sanitäter", "Gruppenführer"])
        );
        assert!(daten["telefon"].is_null());
        assert_eq!(daten["ortung_gewuenscht"], true);
        assert_eq!(daten["person_gewuenscht"], false);
        let zurueck: AngemeldetDaten = serde_json::from_value(daten).unwrap();
        assert_eq!(zurueck.ziel, Some(ziel));
        assert_eq!(zurueck.laeuft_ab_at, "2026-12-03 10:00:00");
    }
}
