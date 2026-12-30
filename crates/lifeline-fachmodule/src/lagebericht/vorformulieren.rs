//! Abschnitte eines Lagevortrags vorformulieren lassen (LLH-2308, ADR-0178, Design-Doc
//! `docs/superpowers/specs/2026-12-11-w4b4l8l3-lagebericht-ki-vorformulieren-design.md`).
//!
//! Ins Modell gehen nur der Name des Abschnitts, das Faktenblatt der Übernahme-Quelle, das der
//! Client schickt, und die feste Anweisung hier. Nichts wird geschrieben: der Text geht an den
//! Client, der ihn als Entwurf in den Abschnitt setzt. Faktenblatt und Antwort stehen in keinem
//! Log.

use sqlx::SqlitePool;

use crate::adapter::live::{live_kontext, LiveVerweigert};
use crate::adapter::sprachmodell::Anfrage;
use crate::adapter::sprachmodell_art::CODE;
use crate::adapter::Rahmen;
use crate::error::AppError;

/// Höchstgröße des Faktenblatts in Bytes; mehr ist 400, vor jedem Netzruf.
pub const FAKTEN_MAX: usize = 32 * 1024;

/// Vorlage, deren Abschnitte vorformuliert werden dürfen.
pub const VORLAGE: &str = "lagebericht";

/// Die Abschnitte mit Übernahme-Quelle (`frontend/src/lageberichte/uebernahmen.ts`) und ihr
/// Zweck in einem Satz für die Anweisung.
const ZWECKE: &[(&str, &str)] = &[
    (
        "gefahren_schadenlage",
        "Beschreibe die Gefahren- und Schadenlage: was ist wo betroffen, wie ernst.",
    ),
    (
        "eigene_lage",
        "Beschreibe die eigene Lage: welche Kräfte sind wo eingesetzt, was ist verfügbar.",
    ),
    (
        "lageentwicklung",
        "Beschreibe, wie sich die Lage seit der letzten Lagebesprechung entwickelt hat.",
    ),
    (
        "fuehrungsprobleme",
        "Benenne die besonderen Führungsprobleme knapp und sachlich.",
    ),
];

/// Die feste Anweisung für einen Abschnitt; `None`, wenn er keine Quelle hat.
pub fn anweisung(schluessel: &str) -> Option<String> {
    let zweck = ZWECKE.iter().find(|(k, _)| *k == schluessel)?.1;
    Some(format!(
        "Du formulierst einen Abschnitt eines Lagevortrags im Bevölkerungsschutz. {zweck} \
         Schreibe auf Deutsch in sachlichen, vortragbaren Sätzen, höchstens 120 Wörter, ohne \
         Überschrift und ohne Aufzählung. Verwende nur die gegebenen Fakten; erfinde keine Zahlen, \
         Orte, Zeiten oder Namen. Steht bei einer Angabe „—“, nenne sie als nicht bekannt. \
         Zeitangaben bleiben im gegebenen Format."
    ))
}

/// Ob die Org eine Anbindung `sprachmodell` hat, die nicht angehalten ist.
pub async fn is_verfuegbar(pool: &SqlitePool, org_id: i64) -> Result<bool, AppError> {
    Ok(crate::adapter::repo::load_fuer_org(pool, org_id, CODE)
        .await?
        .is_some_and(|a| !a.is_angehalten()))
}

/// Formuliert den Abschnitt `label` aus `facts` über die Anbindung der Org.
pub async fn formuliere(
    pool: &SqlitePool,
    rahmen: &Rahmen,
    org_id: i64,
    schluessel: &str,
    label: &str,
    facts: &str,
) -> Result<String, AppError> {
    let anweisung = anweisung(schluessel).ok_or_else(|| {
        AppError::UnprocessableEntity("Dieser Abschnitt lässt sich nicht vorformulieren.".into())
    })?;
    if facts.trim().is_empty() || facts.len() > FAKTEN_MAX {
        return Err(AppError::Validation(format!(
            "Das Faktenblatt ist leer oder größer als {} KiB.",
            FAKTEN_MAX / 1024
        )));
    }
    let adapter = crate::adapter::repo::load_fuer_org(pool, org_id, CODE)
        .await?
        .ok_or(AppError::NotFound)?;
    let kontext = live_kontext(pool, rahmen, &rahmen.arten, org_id, &adapter.id, CODE)
        .await
        .map_err(|v| match v {
            LiveVerweigert::Unbekannt => AppError::NotFound,
            LiveVerweigert::Intern => AppError::Internal("Sprachmodell nicht vorbereitet".into()),
            LiveVerweigert::Angehalten => {
                AppError::Conflict("Die Anbindung Sprachmodell ist angehalten.".into())
            }
            LiveVerweigert::BrauchtEingriff => {
                AppError::Conflict("Die Anbindung Sprachmodell braucht einen Eingriff.".into())
            }
            LiveVerweigert::SpeicherGesperrt => {
                AppError::Conflict("Der Server hat keinen Schlüssel für Geheimnisse.".into())
            }
            LiveVerweigert::AmHub => {
                AppError::Conflict("An dieser Instanz läuft keine Anbindung.".into())
            }
        })?;
    let anfrage = Anfrage {
        abschnitt: label,
        facts,
    };
    // Zeitdeckel ist der des Rahmens (`adapter::ziel::ZEITLIMIT`, 20 s): danach `zeitueberschreitung`.
    match rahmen
        .sprachmodell
        .0
        .formuliere(&kontext, &anfrage, &anweisung)
        .await
    {
        Err(f) => {
            // Nur Code und Status, nie Fakten oder Antwort (ADR-0178).
            tracing::warn!(adapter = %adapter.id, "Sprachmodell gescheitert: {:?}", f);
            Err(AppError::BadGateway(f.art.as_str().into()))
        }
        Ok(text) => Ok(text),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nur_abschnitte_mit_quelle_haben_eine_anweisung() {
        for k in [
            "gefahren_schadenlage",
            "eigene_lage",
            "lageentwicklung",
            "fuehrungsprobleme",
        ] {
            let a = anweisung(k).unwrap();
            assert!(a.contains("erfinde keine"), "{a}");
        }
        for k in [
            "auftrag",
            "zusammenfassung",
            "medienlage",
            "antraege_vorschlaege",
            "",
        ] {
            assert!(anweisung(k).is_none(), "{k}");
        }
    }

    #[test]
    fn zwecke_passen_zur_vorlage() {
        let v = super::super::vorlage(VORLAGE).unwrap();
        for (k, _) in ZWECKE {
            assert!(v.abschnitte.iter().any(|a| a.schluessel == *k), "{k}");
        }
    }
}
