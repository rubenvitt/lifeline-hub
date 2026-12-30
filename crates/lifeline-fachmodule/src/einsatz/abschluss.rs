//! `einsatz::abschluss` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz`
//! weiter (`pub use`) und ergänzt, was Module darüber braucht.

use crate::error::AppError;
pub use lifeline_einsatz::einsatz::abschluss::*;
use sqlx::SqlitePool;

/// Statustext einer Einheit: der eine Status, bei gemischten Fahrzeugen die Verteilung.
pub fn einheit_status_text(status: &crate::einheit::EinheitStatus) -> Option<String> {
    if let Some(s) = &status.status {
        return Some(s.label.clone());
    }
    let teile: Vec<String> = status
        .verteilung
        .iter()
        .map(|a| match &a.status {
            Some(s) => format!("{} ×{}", s.label, a.anzahl),
            None => format!("ohne Status ×{}", a.anzahl),
        })
        .collect();
    (!teile.is_empty()).then(|| teile.join(", "))
}

pub async fn load_kraefte(
    pool: &SqlitePool,
    einsatz_id: i64,
    lesbar: &Lesbar,
) -> Result<AbschlussKraefte, AppError> {
    // Aktiv heißt: Einheit nicht aufgelöst, Fahrzeug weder entlassen noch storniert (LLH-1079);
    // beides filtern die Listen der Module.
    let einheiten = crate::einheit::repo::liste(pool, einsatz_id).await?;
    let fahrzeuge = crate::fahrzeug::disposition_repo::liste(pool, einsatz_id, true).await?;
    let mut alle: Vec<AbschlussKraft> = einheiten
        .iter()
        .map(|e| AbschlussKraft {
            art: AbschlussKraftArt::Einheit,
            id: e.id,
            bezeichnung: e.name.clone(),
            status: einheit_status_text(&e.status),
        })
        .collect();
    alle.extend(
        fahrzeuge
            .into_iter()
            .filter(|f| {
                f.einheit_id
                    .is_none_or(|eid| !einheiten.iter().any(|e| e.id == eid))
            })
            .map(|f| AbschlussKraft {
                art: AbschlussKraftArt::Fahrzeug,
                id: f.id,
                bezeichnung: f.funkrufname,
                status: f.status_label,
            }),
    );
    let personal: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM einsatz_personal WHERE einsatz_id = ? AND beendet_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_one(pool)
    .await?;
    let anzahl = i64::try_from(alle.len()).unwrap_or(i64::MAX);
    alle.retain(|k| {
        lesbar.contains(match k.art {
            AbschlussKraftArt::Einheit => "einheiten",
            AbschlussKraftArt::Fahrzeug => "fahrzeuge",
        })
    });
    let (_, eintraege) = kurzliste(alle);
    Ok(AbschlussKraefte {
        anzahl: anzahl + personal,
        eintraege,
        personal,
    })
}

/// Die offenen Punkte eines Einsatzes vor dem Abschluss. Prüft keine Rechte: das tut die Route
/// (`EinsatzLeitungszugriff`) und nennt in `lesbar` die Module, deren Einträge die Person sehen
/// darf. `jetzt` im SQLite-Format, wie der Modulzähler es bindet.
pub async fn load_pruefung(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: &str,
    lesbar: &Lesbar,
) -> Result<AbschlussPruefung, AppError> {
    let max = i64::try_from(KURZLISTE_MAX).unwrap_or(5);
    let kurz = |modul: &str| lesbar.contains(modul);
    let auftraege = gruppe(
        crate::auftrag::repo::zaehlen(pool, einsatz_id, jetzt)
            .await?
            .offen,
        if kurz("auftraege") {
            crate::auftrag::repo::offene_kurzliste(pool, einsatz_id, max).await?
        } else {
            Vec::new()
        },
    );
    let meldungen = gruppe(
        crate::meldung::repo::zaehlen(pool, einsatz_id, jetzt)
            .await?
            .offen,
        if kurz("meldungen") {
            crate::meldung::repo::offene_kurzliste(pool, einsatz_id, max).await?
        } else {
            Vec::new()
        },
    );
    let nachforderungen = gruppe(
        crate::nachforderung::repo::zaehlen(pool, einsatz_id, jetzt)
            .await?
            .offen,
        if kurz("nachforderungen") {
            crate::nachforderung::repo::offene_kurzliste(pool, einsatz_id, max).await?
        } else {
            Vec::new()
        },
    );
    Ok(AbschlussPruefung {
        kraefte: load_kraefte(pool, einsatz_id, lesbar).await?,
        auftraege,
        meldungen,
        nachforderungen,
        betroffene: load_betroffene(pool, einsatz_id, lesbar).await?,
        aufbewahrung: load_aufbewahrung(pool, einsatz_id).await?,
    })
}
