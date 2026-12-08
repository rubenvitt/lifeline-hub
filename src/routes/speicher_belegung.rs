//! Speicherbelegung eines Einsatzes (LLH-2459): `GET /api/incidents/{id}/storage` für die
//! Sektion „Speicher“ der Einsatz-Einstellungen. Lesen darf, wer den Einsatz lesen darf; Namen
//! und Besitzer der größten Dateien nur mit Leserecht auf das Modul der Ablage.
//!
//! Entwurf: `docs/superpowers/specs/2026-12-05-zxsgyyag-speicherbelegung-einsatz-design.md`.

use std::collections::HashMap;

use axum::extract::State;
use axum::Json;

use crate::app::AppState;
use crate::einsatz::kontext::EinsatzLesezugriff;
use crate::error::AppError;
use crate::speicher_belegung::{
    load_areas, load_largest, IncidentStorage, StorageArea, StorageFile,
};

/// So viele Dateien zeigt die Liste der größten.
const GROESSTE: i64 = 10;

pub async fn load_speicher_belegung(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<IncidentStorage>, AppError> {
    let pool = &state.pool;
    let einsatz_id = ctx.einsatz.id;
    // Am Spiegel gilt die Grenze der führenden Instanz; aufgeräumt wird dort (Entscheidung 5).
    let mirror_of = ctx.einsatz.spiegel.anzeige().map(|s| s.gegenstelle);
    let notice_threshold_bytes = match mirror_of {
        Some(_) => None,
        None => Some(i64::try_from(state.speicher.einsatz_hinweis_ab).unwrap_or(i64::MAX)),
    };
    let used_bytes = crate::speicher::einsatz_belegt(pool, einsatz_id).await?;
    let areas = load_areas(pool, einsatz_id).await?;

    let mut darf: HashMap<&'static str, bool> = HashMap::new();
    let mut largest_files = Vec::new();
    for datei in load_largest(pool, einsatz_id, GROESSTE).await? {
        // Chat-Dateien nie mit Namen: wer sie sehen darf, regelt der Kanal, nicht das Modul.
        let lesbar = match datei.area.modul_key() {
            Some(key) if datei.area != StorageArea::Chat => match darf.get(key) {
                Some(&d) => d,
                None => {
                    // Leseweg: Dateinamen in der Antwort.
                    let d = ctx.darf_modul(pool, key).await?;
                    darf.insert(key, d);
                    d
                }
            },
            _ => false,
        };
        largest_files.push(StorageFile {
            area: datei.area,
            name: lesbar.then_some(datei.name),
            bytes: datei.bytes,
            created_at: datei.created_at,
            owner_id: datei.owner_id.filter(|_| lesbar && !datei.is_storniert),
        });
    }

    Ok(Json(IncidentStorage {
        used_bytes,
        notice_threshold_bytes,
        mirror_of,
        areas,
        largest_files,
    }))
}
