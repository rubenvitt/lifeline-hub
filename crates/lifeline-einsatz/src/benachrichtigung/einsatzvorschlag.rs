//! Benachrichtigungen am Ort Einsatzvorschlag (LLH-1192, Design-Doc
//! `docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md`, D10): ein neuer
//! Vorschlag erreicht alle, die in seiner Org Einsätze anlegen dürfen, ohne Einsatz.
//!
//! Hier stehen Empfänger, Leserecht und Text dieses Orts, nach dem Muster von [`super::adapter`].
//! Die Detailzeile nennt Stichwort und Quelle, nie den Text der Meldung.

use super::aufloesung::{abgeschaltet_fuer, org_nutzer, Aufgeloest};
use super::text::{titel, Text};
use super::{Anlass, BenachrichtigungStufe};
use crate::auth::Benutzer;
use crate::error::AppError;
use sqlx::SqlitePool;
use std::collections::BTreeSet;

/// Ob `benutzer` die Vorschläge der Org `org_id` bekommt und lesen darf: aktiv, aus dieser Org
/// und berechtigt, Einsätze anzulegen (System-Admin oder Führungskraft). Dieselbe Regel wie die
/// Routen (`routes::einsatzvorschlag`).
pub fn ist_zustaendig(benutzer: &Benutzer, org_id: i64) -> bool {
    benutzer.aktiv && benutzer.org_id == org_id && benutzer.darf_einsatz_anlegen()
}

/// Die Empfänger: die Anlegeberechtigten der Org ohne Gerätekonten. Wer die Art abgeschaltet hat,
/// bekommt sie still.
pub async fn empfaenger(
    pool: &SqlitePool,
    org_id: i64,
    anlass: &Anlass,
) -> Result<Aufgeloest, AppError> {
    let kandidaten: Vec<i64> = org_nutzer(pool, org_id)
        .await?
        .into_iter()
        .filter(|b| ist_zustaendig(b, org_id) && Some(b.id) != anlass.ausloeser)
        .map(|b| b.id)
        .collect();
    let abgeschaltet =
        if anlass.art.stufe() == BenachrichtigungStufe::Hinweis && !kandidaten.is_empty() {
            abgeschaltet_fuer(pool, &kandidaten, anlass.art).await?
        } else {
            BTreeSet::new()
        };
    let (still_ids, benutzer_ids) = kandidaten
        .into_iter()
        .partition(|id| abgeschaltet.contains(id));
    Ok(Aufgeloest {
        org_id,
        benutzer_ids,
        still_ids,
    })
}

/// Ob `benutzer` einen Hinweis zu diesem Vorschlag (noch) lesen darf: der Vorschlag besteht, und
/// er ist in dessen Org weiter anlegeberechtigt.
pub async fn darf_lesen(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    vorschlag_id: i64,
) -> Result<bool, AppError> {
    Ok(crate::alarmuebernahme::repo::org_von(pool, vorschlag_id)
        .await?
        .is_some_and(|org_id| ist_zustaendig(benutzer, org_id)))
}

/// Sprungziel: die Seite „Einsätze“ mit geöffnetem Vorschlag.
pub fn pfad(vorschlag_id: i64) -> String {
    format!("/einsaetze?vorschlag={vorschlag_id}")
}

/// Titel, Detailzeile und Pfad; `None`, wenn es den Vorschlag nicht mehr gibt.
pub async fn text(
    pool: &SqlitePool,
    art: super::BenachrichtigungArt,
    vorschlag_id: i64,
) -> Result<Option<Text>, AppError> {
    let zeile: Option<(Option<String>, String)> =
        sqlx::query_as("SELECT stichwort, quelle_name FROM einsatzvorschlag WHERE id = ?")
            .bind(vorschlag_id)
            .fetch_optional(pool)
            .await?;
    let Some((stichwort, quelle)) = zeile else {
        return Ok(None);
    };
    let detail = match stichwort {
        Some(s) => format!("{s} · {quelle}"),
        None => quelle,
    };
    Ok(Some(Text {
        titel: titel(art).to_string(),
        detail: Some(detail),
        pfad: pfad(vorschlag_id),
    }))
}
