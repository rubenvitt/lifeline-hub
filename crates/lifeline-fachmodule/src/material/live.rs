//! Live-Meldung eines Materialpostens (LLH-2698), für Routen und Fachmodule.

use crate::app_zustand::AppState;
use crate::live::LiveEvent;

/// SSE-Notify (Lage-Karte/Meldebild): Material-Disposition hat sich geändert.
/// Wird unbedingt nach jeder Mutation gesendet — auch bei reinen Bemerkungs-/
/// UHS-Zuordnungs-Änderungen, die keinen ETB-Eintrag schreiben (LFH-66).
pub fn sse_material(state: &AppState, einsatz_id: i64, em_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Material, "material_id", em_id);
}
