//! `einsatz::zaehler` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz`
//! weiter (`pub use`) und ergänzt, was Module darüber braucht.

use crate::auth::Benutzer;
use crate::error::AppError;
pub use lifeline_einsatz::einsatz::zaehler::*;
use sqlx::SqlitePool;
use std::collections::HashSet;

/// Berechnet die Zähler aller Module in `erlaubt`; alle anderen Felder bleiben `None`.
/// `sichtbar` sind die Module, die die Person in der Navigation sieht: Nur dort steht eine
/// automatische Frist am Bezug (LLH-1908); ein System-Admin erreicht auch ausgeblendete Module.
pub async fn berechne(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer: &Benutzer,
    erlaubt: &HashSet<&'static str>,
    sichtbar: &HashSet<&'static str>,
    jetzt: &str,
) -> Result<ModulZaehlerAnzeige, AppError> {
    let mut z = ModulZaehlerAnzeige::default();

    if erlaubt.contains("etb") {
        z.etb = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("personen") {
        // Dasselbe Prädikat wie `person::repo::liste`: stornierte zählen nicht.
        z.personen = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM einsatz_person WHERE einsatz_id = ? AND storniert_at IS NULL",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("einheiten") {
        z.einheiten = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM einsatz_einheit \
                 WHERE einsatz_id = ? AND aufgeloest_at IS NULL",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("einsatzabschnitte") {
        z.einsatzabschnitte = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM einsatzabschnitt WHERE einsatz_id = ?",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("meldungen") {
        z.meldungen = Some(crate::meldung::repo::zaehlen(pool, einsatz_id, jetzt).await?);
    }
    if erlaubt.contains("auftraege") {
        z.auftraege = Some(crate::auftrag::repo::zaehlen(pool, einsatz_id, jetzt).await?);
    }
    if erlaubt.contains("erinnerungen") {
        z.erinnerungen = Some(ErinnerungsZaehler {
            // Automatische Fristen zählen am offenen Bezug, wenn die Person dessen Modul sieht
            // (LLH-1908, `src/AGENTS.md`, „Automatische Fristen stehen am Bezug“).
            faellig: crate::erinnerung::repo::faellige_offene(
                pool,
                einsatz_id,
                jetzt,
                &crate::erinnerung::am_bezug_getragen(|m| {
                    erlaubt.contains(m) && sichtbar.contains(m)
                }),
            )
            .await?,
        });
    }
    if erlaubt.contains("chat") {
        // Rein lesend, ohne das Anlegen des Standardkanals: dieser Abruf läuft bei jedem gezählten
        // Live-Ereignis und darf keine Schreibsperre nehmen.
        z.chat = Some(ChatZaehler {
            ungelesen: crate::chat::repo::ungelesen_gesamt(pool, einsatz_id, benutzer.id).await?,
        });
    }
    if erlaubt.contains("dokumente") {
        // Dasselbe Prädikat wie `dokument::repo::liste`: gelöschte zählen nicht. Den Join auf
        // `anhang` braucht die Zahl nicht — `anhang_id` ist NOT NULL mit ON DELETE CASCADE.
        z.dokumente = Some(
            menge(
                pool,
                "SELECT COUNT(*) FROM einsatz_dokument \
                 WHERE einsatz_id = ? AND geloescht_at IS NULL",
                einsatz_id,
            )
            .await?,
        );
    }
    if erlaubt.contains("lagemeldungen") {
        z.lagemeldungen = Some(LagemeldungsZaehler {
            neu: crate::meldung::repo::count_lage_neu(pool, einsatz_id).await?,
        });
    }
    if erlaubt.contains("nachforderungen") {
        z.nachforderungen =
            Some(crate::nachforderung::repo::zaehlen(pool, einsatz_id, jetzt).await?);
    }
    Ok(z)
}
