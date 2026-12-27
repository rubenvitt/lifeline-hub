//! Live-Meldungen der Ablösung (LLH-2698): Listen-Refresh und die Folgen einer Kopplung, für
//! Routen und Fachmodule.

use crate::app_zustand::AppState;
use crate::live::LiveEvent;

/// Listen-Refresh für Ablösungs-Leser. Ohne `art` — nur der Scheduler setzt `art` und löst
/// damit den Hinweis in der AlarmZentrale aus (Muster wie `erinnerung`).
pub fn sse(state: &AppState, einsatz_id: i64) {
    state
        .live
        .publiziere_einsatz(einsatz_id, LiveEvent::Abloesung);
}

/// Nach einem Schreibweg der Kräfte-Zeitachse, dessen Kopplung die Ablösung geändert hat
/// (LLH-1128: Schicht mit dem Eintreffen begonnen, mit der Entlassung beendet, nach gestrichener
/// Entlassung wieder laufend; LLH-1131: Planung der ablösenden Einheit entfallen): Kurzruf je
/// ETB-Eintrag und Listen-Refresh, wie beim Beginnen von Hand. Danach die Hinweise zur
/// ablösenden Einheit (`abloesung::hinweis`) über `benachrichtigung::melden`; ein Fehler dort
/// lässt den Schreibweg nicht scheitern. Ohne beides nichts.
pub async fn publish_kopplung(
    state: &AppState,
    einsatz_id: i64,
    etb_ids: &[i64],
    hinweise: &[crate::benachrichtigung::Anlass],
) {
    if !etb_ids.is_empty() {
        for etb_id in etb_ids {
            state.live.publiziere(einsatz_id, *etb_id);
        }
        sse(state, einsatz_id);
    }
    for anlass in hinweise {
        crate::benachrichtigung::melden(&state.pool, &state.live, anlass.clone()).await;
    }
}
