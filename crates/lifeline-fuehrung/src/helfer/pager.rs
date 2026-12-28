//! Zustellung von Aufträgen an die Helfer-App (Stufe 2, Spec
//! `docs/superpowers/specs/2026-11-25-c19brpvf-helfer-pager-design.md`, ADR-0111).
//!
//! - [`resolve`] bestimmt die Pager-Empfänger eines Auftrags frisch: bestätigte, nicht beendete
//!   Helfer-Kopplungen des aktiven Einsatzes mit einer eigenen Empfängerzeile
//!   ([`crate::helfer::auftraege::PAGER_EMPFAENGER`], [`crate::helfer::auftraege::EIGENE_ZEILE`]).
//! - [`deliver`] (nach dem Erteilen und nach einer Berichtigung) zählt die noch nicht
//!   ausgelieferten Zeilen (`helfer_gesendet IS NULL`), meldet allen Zielen live und schickt den
//!   Zielen, für die der Auftrag neu ist, einen iOS-Push über das Relais.
//! - [`deliver_vermittelt`] (LLH-2392) stellt am Spiegel des Hubs einen Auftrag, dessen
//!   Empfängerzeilen ein Abgleich eben eingefügt hat, den vermittelten Helfer-Kopplungen zu, ohne
//!   `helfer_gesendet` zu setzen.
//! - [`notify_changed`] (Quittung, Aufhebung) meldet nur live; am Spiegel des Hubs tut das
//!   [`notify_vermittelt_changed`] für die vermittelten Helfer-Kopplungen nach einem Abgleich.
//! - [`erinnern`] (LLH-2157) schickt den iOS-Push nach [`ERINNERUNG_NACH_S`] erneut an die
//!   Ziele, für die der Auftrag noch offen ist (keine eigene Zeile quittiert, nicht aufgehoben,
//!   Kopplung bestätigt). Nur im Speicher: ein Neustart des Servers lässt ausstehende
//!   Erinnerungen fallen (keine Warteschlange, ADR-0111).
//!
//! Die Zustellung lässt das Erteilen nie scheitern: Fehler werden ohne Token und Nutzlast geloggt.

use crate::app_zustand::AppState;
use crate::error::AppError;
use crate::helfer::auftraege::{EIGENE_ZEILE, PAGER_EMPFAENGER};
use crate::live::LiveHub;
use serde::Serialize;
use sqlx::SqlitePool;
use std::collections::BTreeMap;
use std::time::Duration;

/// Bundle-ID der Helfer-App; geht als `thema` an das Relais (`apns-topic`).
pub const HELFER_BUNDLE_ID: &str = "dev.rubeen.lifeline.helfer";

/// Größte Länge des Auftragstexts in der Nutzlast (Zeichen); der Umschlag muss in
/// [`crate::ios_push::UMSCHLAG_MAX`] passen.
pub const TEXT_MAX_ZEICHEN: usize = 600;

/// Sekunden nach dem Erteilen, zu denen der Pager an einen offenen Auftrag erinnert (Stufe 1, 2);
/// gemeinsame Fälle `src-tauri/faelle/helfer-auftrag.json`, Abschnitt `erinnerung`.
pub const ERINNERUNG_NACH_S: [u64; 2] = [120, 300];

/// Eine Helfer-Kopplung, an die ein Auftrag geht.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PagerZiel {
    pub kopplung_id: i64,
    /// Die eigenen Empfängerzeilen des Auftrags.
    pub empfaenger_ids: Vec<i64>,
    /// Alle eigenen Zeilen sind noch nicht ausgeliefert: der Auftrag ist für diese Kopplung neu.
    pub is_new: bool,
    /// Mindestens eine eigene Zeile ist noch nicht quittiert (wie `isOffen` in den Apps).
    pub offen: bool,
    /// Anzeige der ersten eigenen Zeile (Titel der Mitteilung).
    pub titel: String,
}

#[derive(sqlx::FromRow)]
struct Treffer {
    kopplung_id: i64,
    empfaenger_id: i64,
    neu: bool,
    quittiert: bool,
    empfaenger_typ: String,
    snap_anzeige: String,
}

/// Die Pager-Empfänger des Auftrags, frisch aus der Datenbank; leer nach Einsatzende, Widerruf
/// oder Ablauf.
pub async fn resolve(
    pool: &SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
) -> Result<Vec<PagerZiel>, AppError> {
    let treffer: Vec<Treffer> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT gk.id AS kopplung_id, ae.id AS empfaenger_id, \
                ae.helfer_gesendet IS NULL AS neu, \
                ae.quittiert_at IS NOT NULL AS quittiert, ae.empfaenger_typ, ae.snap_anzeige \
         FROM auftrag a \
         JOIN einsatz e ON e.id = a.einsatz_id \
         JOIN geraet_kopplung gk ON gk.einsatz_id = a.einsatz_id \
         JOIN auftrag_empfaenger ae ON ae.auftrag_id = a.id \
         WHERE a.id = ? AND a.einsatz_id = ? AND a.aufgehoben_at IS NULL \
           AND {PAGER_EMPFAENGER} AND {EIGENE_ZEILE} \
         ORDER BY gk.id, ae.id"
    )))
    .bind(auftrag_id)
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut ziele: BTreeMap<i64, PagerZiel> = BTreeMap::new();
    for t in treffer {
        let titel = if t.empfaenger_typ == "person" {
            "An dich".to_string()
        } else {
            t.snap_anzeige
        };
        let z = ziele.entry(t.kopplung_id).or_insert_with(|| PagerZiel {
            kopplung_id: t.kopplung_id,
            empfaenger_ids: Vec::new(),
            is_new: true,
            offen: false,
            titel,
        });
        z.empfaenger_ids.push(t.empfaenger_id);
        z.is_new &= t.neu;
        z.offen |= !t.quittiert;
    }
    Ok(ziele.into_values().collect())
}

/// Der Klartext eines Auftrags für den Mitteilungsdienst der Helfer-App. Kurze Feldnamen wie
/// [`crate::ios_push::inhalt::Klartext`]; Testvektor in `src-tauri/faelle/helfer-auftrag.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PagerKlartext {
    pub v: u8,
    /// Anzeigename dieser Instanz.
    pub s: String,
    pub art: &'static str,
    /// Einsatz.
    pub e: i64,
    /// Auftrag.
    pub t: i64,
    pub titel: String,
    pub text: String,
    /// Stufe einer Erinnerung (1, 2); fehlt beim ersten Push.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub w: Option<u8>,
}

/// Kürzt `text` auf höchstens `max` Zeichen, mit `…` am Ende.
pub fn kuerzen(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    let mut k: String = text.chars().take(max.saturating_sub(1)).collect();
    k.push('…');
    k
}

async fn zaehle_neue_zeilen(
    pool: &SqlitePool,
    auftrag_id: i64,
    ziele: &[PagerZiel],
) -> Result<(), AppError> {
    let mut je_zeile: BTreeMap<i64, i64> = BTreeMap::new();
    for z in ziele {
        for e in &z.empfaenger_ids {
            *je_zeile.entry(*e).or_default() += 1;
        }
    }
    let zaehlung =
        serde_json::to_string(&je_zeile).map_err(|e| AppError::Internal(e.to_string()))?;
    // Nur Zeilen der Typen, die ein Helfer empfangen kann; ohne Treffer 0.
    sqlx::query(
        "UPDATE auftrag_empfaenger \
         SET helfer_gesendet = COALESCE((SELECT value FROM json_each(?1) \
                                          WHERE key = CAST(auftrag_empfaenger.id AS TEXT)), 0) \
         WHERE auftrag_id = ?2 AND helfer_gesendet IS NULL \
           AND empfaenger_typ IN ('einheit', 'fahrzeug', 'person')",
    )
    .bind(zaehlung)
    .bind(auftrag_id)
    .execute(pool)
    .await?;
    Ok(())
}

async fn deliver_mit_inner(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
) -> Result<(), AppError> {
    let ziele = resolve(pool, einsatz_id, auftrag_id).await?;
    zaehle_neue_zeilen(pool, auftrag_id, &ziele).await?;
    melde_und_pushe(pool, live, einsatz_id, auftrag_id, &ziele).await
}

/// Meldet allen `ziele` live und schickt denen, für die der Auftrag neu ist, den iOS-Push samt
/// Erinnerungen.
async fn melde_und_pushe(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    ziele: &[PagerZiel],
) -> Result<(), AppError> {
    live.melde_helfer_auftrag(ziele.iter().map(|z| z.kopplung_id).collect(), auftrag_id);
    let neu: Vec<&PagerZiel> = ziele.iter().filter(|z| z.is_new).collect();
    if neu.is_empty() || live.ios_push().is_none() {
        return Ok(());
    }
    push_an(pool, live, einsatz_id, auftrag_id, &neu, None).await?;
    let kopplungen: Vec<i64> = neu.iter().map(|z| z.kopplung_id).collect();
    let abstaende = erinnerung_abstaende(&ERINNERUNG_NACH_S);
    tokio::spawn(erinnern(
        pool.clone(),
        live.clone(),
        einsatz_id,
        auftrag_id,
        kopplungen,
        abstaende,
    ));
    Ok(())
}

/// Die Ziele eines Auftrags am Spiegel, an die der Hub ihn vermittelt zustellt: vermittelte,
/// bestätigte Kopplungen, deren eigene Zeilen eine aus `neue_zeilen` enthalten. Neu
/// (`is_new`, Push) ist der Auftrag für ein Ziel, wenn alle seine eigenen Zeilen neu sind, wie
/// `helfer_gesendet IS NULL` bei [`deliver`].
async fn vermittelte_ziele(
    pool: &SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
    neue_zeilen: &[i64],
) -> Result<Vec<PagerZiel>, AppError> {
    let vermittelt: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM geraet_kopplung \
         WHERE einsatz_id = ? AND vermittelt_an IS NOT NULL AND helfer_zustand = 'aktiv'",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    if vermittelt.is_empty() {
        return Ok(Vec::new());
    }
    Ok(resolve(pool, einsatz_id, auftrag_id)
        .await?
        .into_iter()
        .filter(|z| {
            vermittelt.contains(&z.kopplung_id)
                && z.empfaenger_ids.iter().any(|e| neue_zeilen.contains(e))
        })
        .map(|mut z| {
            z.is_new = z.empfaenger_ids.iter().all(|e| neue_zeilen.contains(e));
            z
        })
        .collect())
}

/// Schickt den iOS-Push des Auftrags an die Anmeldungen der Ziele (`w`: Stufe einer Erinnerung).
async fn push_an(
    pool: &SqlitePool,
    live: &crate::live::LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    ziele: &[&PagerZiel],
    w: Option<u8>,
) -> Result<(), AppError> {
    let Some(ios) = crate::ios_push::IosPush::am_live(live) else {
        return Ok(());
    };
    if ziele.is_empty() {
        return Ok(());
    }
    let text: String = sqlx::query_scalar("SELECT auftrag_text FROM auftrag WHERE id = ?")
        .bind(auftrag_id)
        .fetch_one(pool)
        .await?;
    let ids: Vec<i64> = ziele.iter().map(|z| z.kopplung_id).collect();
    let anmeldungen = crate::helfer::push::load_registrations(pool, &ids).await?;
    let sendungen: Vec<_> = anmeldungen
        .into_iter()
        .filter_map(|a| {
            let z = ziele.iter().find(|z| z.kopplung_id == a.kopplung_id)?;
            Some((
                a,
                PagerKlartext {
                    v: 1,
                    s: crate::instanz::name().to_owned(),
                    art: "auftrag",
                    e: einsatz_id,
                    t: auftrag_id,
                    titel: z.titel.clone(),
                    text: kuerzen(&text, TEXT_MAX_ZEICHEN),
                    w,
                },
            ))
        })
        .collect();
    if !sendungen.is_empty() {
        ios.versenden_helfer(auftrag_id, sendungen);
    }
    Ok(())
}

/// Wartezeiten zwischen den Erinnerungen aus den Zeitpunkten nach dem Erteilen: je Stufe
/// (1, 2, …) die Zeit seit der vorigen.
pub fn erinnerung_abstaende(nach_s: &[u64]) -> Vec<(u8, Duration)> {
    let mut vorher = 0;
    nach_s
        .iter()
        .enumerate()
        .map(|(i, &n)| {
            let warte = Duration::from_secs(n.saturating_sub(vorher));
            vorher = n;
            (u8::try_from(i + 1).unwrap_or(u8::MAX), warte)
        })
        .collect()
}

/// Die Ziele einer Erinnerung: aus `kopplungen` (die den Auftrag beim Erteilen neu bekamen) die,
/// für die er jetzt noch offen ist. Ein beendetes Ziel fehlt in `ziele` ([`resolve`]).
pub fn erinnerung_ziele<'a>(ziele: &'a [PagerZiel], kopplungen: &[i64]) -> Vec<&'a PagerZiel> {
    ziele
        .iter()
        .filter(|z| z.offen && kopplungen.contains(&z.kopplung_id))
        .collect()
}

/// Erinnert an einen offenen Auftrag (LLH-2157): wartet je Stufe, löst die Ziele frisch auf und
/// schickt den iOS-Push mit `w` = Stufe erneut an die, für die er noch offen ist. Endet, sobald
/// keines mehr offen ist. Fehler loggt es nur.
pub async fn erinnern(
    pool: SqlitePool,
    live: crate::live::LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    kopplungen: Vec<i64>,
    abstaende: Vec<(u8, Duration)>,
) {
    for (stufe, warte) in abstaende {
        tokio::time::sleep(warte).await;
        let ergebnis = async {
            let ziele = resolve(&pool, einsatz_id, auftrag_id).await?;
            let offen = erinnerung_ziele(&ziele, &kopplungen);
            if offen.is_empty() {
                return Ok::<bool, AppError>(false);
            }
            push_an(&pool, &live, einsatz_id, auftrag_id, &offen, Some(stufe)).await?;
            Ok(true)
        }
        .await;
        match ergebnis {
            Ok(true) => {}
            Ok(false) => return,
            Err(e) => {
                tracing::warn!(einsatz_id, auftrag_id, stufe, fehler = %e, "Erinnerung an Helfer-Apps fehlgeschlagen");
                return;
            }
        }
    }
}

/// Stellt einen erteilten oder berichtigten Auftrag zu: zählt neue Zeilen, meldet live, schickt
/// iOS-Push an die Ziele, für die er neu ist. Fehler loggt es nur.
pub async fn deliver(state: &AppState, einsatz_id: i64, auftrag_id: i64) {
    deliver_mit(&state.pool, &state.live, einsatz_id, auftrag_id).await;
}

/// Kern von [`deliver`], ohne `AppState`.
pub async fn deliver_mit(pool: &SqlitePool, live: &LiveHub, einsatz_id: i64, auftrag_id: i64) {
    if let Err(e) = deliver_mit_inner(pool, live, einsatz_id, auftrag_id).await {
        tracing::warn!(einsatz_id, auftrag_id, fehler = %e, "Zustellung an Helfer-Apps fehlgeschlagen");
    }
}

/// Stellt einen Auftrag am Spiegel den vermittelten Helfer-Apps zu (LLH-2392, Entscheidung 9),
/// nach dem Commit eines Abgleichs, der seine Empfängerzeilen `neue_zeilen` eben eingefügt hat:
/// live an jedes Ziel, das eine davon trifft, iOS-Push wie bei [`deliver`]. Setzt
/// `helfer_gesendet` nicht: Am Spiegel sperrt der Schutz-Auslöser das UPDATE, und nur das
/// Übernehmen schreibt dort. Doppelt geht nichts hinaus, weil eine Zeile nur einmal neu eingefügt
/// wird. Liefert die Kopplungen, denen er den Auftrag gemeldet hat. Fehler loggt es nur.
pub async fn deliver_vermittelt(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    neue_zeilen: &[i64],
) -> Vec<i64> {
    let ergebnis = async {
        let ziele = vermittelte_ziele(pool, einsatz_id, auftrag_id, neue_zeilen).await?;
        melde_und_pushe(pool, live, einsatz_id, auftrag_id, &ziele).await?;
        Ok::<_, AppError>(ziele.into_iter().map(|z| z.kopplung_id).collect())
    }
    .await;
    ergebnis.unwrap_or_else(|e| {
        tracing::warn!(einsatz_id, auftrag_id, fehler = %e, "Vermittelte Zustellung an Helfer-Apps fehlgeschlagen");
        Vec::new()
    })
}

/// Die vermittelten Kopplungen, denen am Spiegel eine Änderung des Auftrags gilt: bestätigt,
/// mit eigener Zeile wie bei [`kopplungen`] (auch bei aufgehobenem Auftrag), und mit `zeilen`
/// nur die, deren eigene Zeilen eine davon enthalten. `None` heißt: der Auftrag selbst ist
/// geändert, er gilt allen.
async fn vermittelte_kopplungen(
    pool: &SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
    zeilen: Option<&[i64]>,
) -> Result<Vec<i64>, AppError> {
    let treffer: Vec<(i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT gk.id, ae.id FROM auftrag a \
         JOIN einsatz e ON e.id = a.einsatz_id \
         JOIN geraet_kopplung gk ON gk.einsatz_id = a.einsatz_id \
         JOIN auftrag_empfaenger ae ON ae.auftrag_id = a.id \
         WHERE a.id = ? AND a.einsatz_id = ? AND gk.vermittelt_an IS NOT NULL \
           AND {PAGER_EMPFAENGER} AND {EIGENE_ZEILE} \
         ORDER BY gk.id"
    )))
    .bind(auftrag_id)
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut ids: Vec<i64> = treffer
        .into_iter()
        .filter(|(_, zeile)| zeilen.is_none_or(|z| z.contains(zeile)))
        .map(|(kopplung, _)| kopplung)
        .collect();
    ids.dedup();
    Ok(ids)
}

/// Meldet am Spiegel eine Änderung eines Auftrags, die ein Abgleich eben übernommen hat
/// (Aufhebung, Berichtigung, Quittung am ELW), den vermittelten Helfer-Apps, deren Ziel sie trifft
/// (LLH-2392): wie [`notify_changed`] nur live, ohne Push und ohne `helfer_gesendet`
/// (Entscheidung 9). `zeilen`: die geänderten Empfängerzeilen; `None`, wenn der Auftrag selbst
/// geändert ist. `ausser`: Kopplungen, denen [`deliver_vermittelt`] ihn in diesem Abgleich schon
/// gemeldet hat. Fehler loggt es nur.
pub async fn notify_vermittelt_changed(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    zeilen: Option<&[i64]>,
    ausser: &[i64],
) {
    match vermittelte_kopplungen(pool, einsatz_id, auftrag_id, zeilen).await {
        Ok(mut ids) => {
            ids.retain(|id| !ausser.contains(id));
            if !ids.is_empty() {
                live.melde_helfer_auftrag(ids, auftrag_id);
            }
        }
        Err(e) => {
            tracing::warn!(einsatz_id, auftrag_id, fehler = %e, "Vermittelte Helfer-Apps nicht gemeldet");
        }
    }
}

/// Die Helfer-Kopplungen, denen der Auftrag gerade gehört (Pager-Empfänger mit eigener Zeile,
/// auch bei aufgehobenem Auftrag).
pub async fn kopplungen(
    pool: &SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
) -> Result<Vec<i64>, AppError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT gk.id FROM auftrag a \
         JOIN einsatz e ON e.id = a.einsatz_id \
         JOIN geraet_kopplung gk ON gk.einsatz_id = a.einsatz_id \
         JOIN auftrag_empfaenger ae ON ae.auftrag_id = a.id \
         WHERE a.id = ? AND a.einsatz_id = ? AND {PAGER_EMPFAENGER} AND {EIGENE_ZEILE} \
         ORDER BY gk.id"
    )))
    .bind(auftrag_id)
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

/// Meldet den Helfer-Apps eines Auftrags eine Änderung (Quittung, Aufhebung), nur live.
pub async fn notify_changed(state: &AppState, einsatz_id: i64, auftrag_id: i64) {
    match kopplungen(&state.pool, einsatz_id, auftrag_id).await {
        Ok(ids) => state.live.melde_helfer_auftrag(ids, auftrag_id),
        Err(e) => tracing::warn!(einsatz_id, auftrag_id, fehler = %e, "Helfer-Apps nicht gemeldet"),
    }
}

/// Meldet Kopplungen, die den Auftrag bis eben hatten (eine Berichtigung hat ihre Zeile entfernt),
/// damit offene Apps neu laden. `vorher` stammt aus [`kopplungen`] vor der Änderung.
pub fn notify_removed(state: &AppState, vorher: Vec<i64>, auftrag_id: i64) {
    state.live.melde_helfer_auftrag(vorher, auftrag_id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kuerzen_haengt_auslassung_an() {
        assert_eq!(kuerzen("Zelt 3", 10), "Zelt 3");
        assert_eq!(kuerzen("Verletzte Person", 6), "Verle…");
        assert_eq!(kuerzen("Ääääää", 3), "Ää…");
    }

    fn faelle() -> serde_json::Value {
        let pfad = concat!(
            concat!(env!("CARGO_MANIFEST_DIR"), "/../.."),
            "/src-tauri/faelle/helfer-auftrag.json"
        );
        serde_json::from_str(&std::fs::read_to_string(pfad).unwrap()).unwrap()
    }

    #[test]
    fn erinnerung_folgt_den_gemeinsamen_faellen() {
        let nach: Vec<u64> = faelle()["erinnerung"]["nach_s"]
            .as_array()
            .unwrap()
            .iter()
            .map(|n| n.as_u64().unwrap())
            .collect();
        assert_eq!(nach, ERINNERUNG_NACH_S);
    }

    #[test]
    fn abstaende_zaehlen_ab_der_vorigen_stufe() {
        assert_eq!(
            erinnerung_abstaende(&[120, 300]),
            vec![(1, Duration::from_secs(120)), (2, Duration::from_secs(180))]
        );
        assert!(erinnerung_abstaende(&[]).is_empty());
    }

    fn ziel(kopplung_id: i64, offen: bool) -> PagerZiel {
        PagerZiel {
            kopplung_id,
            empfaenger_ids: vec![kopplung_id * 10],
            is_new: false,
            offen,
            titel: "San-Trupp 2".into(),
        }
    }

    #[test]
    fn erinnert_nur_offene_ziele_vom_erteilen() {
        let ziele = vec![ziel(1, true), ziel(2, false), ziel(3, true)];
        let ids: Vec<i64> = erinnerung_ziele(&ziele, &[1, 2])
            .iter()
            .map(|z| z.kopplung_id)
            .collect();
        assert_eq!(ids, vec![1]);
    }
}
