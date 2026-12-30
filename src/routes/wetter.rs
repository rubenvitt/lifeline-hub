//! Route des Wetters am Einsatzort (LFH-633): `GET /api/incidents/{id}/weather`.
//!
//! Gate `EinsatzLesezugriff<WetterPegel>`: ist das Modul ausgeblendet oder gesperrt → 403. Die
//! Pegel-Routen bleiben modul-los.
//!
//! **Ein Quellausfall ist kein HTTP-Fehler:** Warnungen und Vorhersage tragen je einen Zustand
//! (`ok | kein_ort | ausfall`), die Antwort ist 200, damit ein Ausfall nicht den anderen Teil
//! mitreißt. Ohne Koordinate des Einsatzorts kein Abruf. Kein Live-Ereignis; das Frontend fragt
//! alle 5 min.
//!
//! **Verlauf (LLH-2509):** Jede Antwort mit Warnstand schreibt am laufenden, selbst geführten
//! Einsatz den Verlauf fort (`wetter::verlauf`), und `warnungen.abgelaufen` trägt, was während
//! des Einsatzes galt und inzwischen beendet oder aufgehoben ist, auch ohne Abruf.
//!
//! **Für die Einsatzakte (LLH-2621):** `GET /api/incidents/{id}/weather/warnings` liest nur den
//! festgehaltenen Verlauf, alle Fassungen samt Ende-Art, und ruft die Quelle nie ab.

use axum::extract::State;
use axum::Json;

use crate::app::AppState;
use crate::einsatz::kontext::EinsatzLesezugriff;
use crate::einsatz::modul::WetterPegel;
use crate::einsatz::EinsatzStatus;
use crate::error::AppError;
use crate::wetter::{abruf, verlauf, WetterAnzeige, WetterWarnungsverlauf};

/// GET /api/incidents/{id}/weather — Warnungen der Warnzelle des Einsatzorts und Vorhersage der
/// nächsten 24 Stunden. Cache im Nachschlage-Cache mit Rückfall auf den operativen Pool (wie
/// `routes::pegel`).
pub async fn anzeige(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<WetterPegel>,
) -> Result<Json<WetterAnzeige>, AppError> {
    let e = &ctx.einsatz;
    let stand = crate::einsatz::repo::load_ortsstand(&state.pool, e.id).await?;
    let cache = crate::cache_db::cache_pool(&state.karten_dir).await;
    let cache_pool = cache.as_ref().unwrap_or(&state.pool);
    let jetzt = chrono::Utc::now();
    let (mut anzeige, warnstand) =
        abruf::anzeige(&state.fachebenen, cache_pool, e.org_id, stand.ort, jetzt).await;
    anzeige.ort_seit = Some(stand.seit);
    // Verlauf (LLH-2509): fortschreiben nur am laufenden, selbst geführten Einsatz. Ein Fehler
    // dabei kostet den Verlauf einen Stand, nicht die Antwort.
    let laufend = e.status != EinsatzStatus::Abgeschlossen && !e.spiegel.spiegel_ist;
    if let (true, Some(stand)) = (laufend, &warnstand) {
        if let Err(fehler) = verlauf::festhalten(&state.pool, e.id, stand, jetzt).await {
            tracing::warn!(einsatz = e.id, %fehler, "Verlauf der Wetterwarnungen nicht fortgeschrieben");
        }
    }
    let aktuell = anzeige.warnungen.daten.as_deref().unwrap_or_default();
    match verlauf::abgelaufene(&state.pool, e.id, aktuell, jetzt).await {
        Ok(liste) => anzeige.warnungen.abgelaufen = liste,
        Err(fehler) => {
            tracing::warn!(einsatz = e.id, %fehler, "Verlauf der Wetterwarnungen nicht gelesen")
        }
    }
    Ok(Json(anzeige))
}

/// GET /api/incidents/{id}/weather/warnings — alle festgehaltenen Fassungen des Einsatzes für die
/// Einsatzakte (LLH-2621). Liest nur die Tabelle: die Akte eines abgeschlossenen Einsatzes holt
/// nicht das heutige Wetter. Gemessen wird am Abschluss, solange der Einsatz abgeschlossen ist.
pub async fn warnungsverlauf(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<WetterPegel>,
) -> Result<Json<WetterWarnungsverlauf>, AppError> {
    let e = &ctx.einsatz;
    let laufend = e.status != EinsatzStatus::Abgeschlossen;
    let jetzt = chrono::Utc::now();
    let bezug = if laufend {
        jetzt
    } else {
        e.abgeschlossen_at
            .as_deref()
            .and_then(crate::zeit::parse_utc)
            .unwrap_or(jetzt)
    };
    let verlauf = verlauf::alle_fassungen(&state.pool, e.id, bezug, laufend)
        .await
        .map_err(|f| AppError::Internal(format!("Verlauf der Wetterwarnungen: {f}")))?;
    Ok(Json(verlauf))
}
