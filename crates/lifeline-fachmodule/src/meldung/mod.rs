//! `meldung` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz` weiter
//! (`pub use`) und ergänzt, was Module darüber braucht.

pub use lifeline_einsatz::meldung::*;

/// SSE-Notify: Meldungen des Einsatzes haben sich geändert (Tag `meldung`).
pub fn sse(state: &crate::app_zustand::AppState, einsatz_id: i64) {
    state
        .live
        .publiziere_einsatz(einsatz_id, crate::live::LiveEvent::Meldung);
}

/// SSE-Notify: unübersehbares Sofort-Highlight (Tag `sofortmeldung`, LFH-97). Läuft über
/// dieselbe eine EventSource pro Einsatz; der Client löst Alarm (visuell + Ton) aus.
pub fn sse_sofort(state: &crate::app_zustand::AppState, einsatz_id: i64, meldung_id: i64) {
    state.live.publiziere_objekt(
        einsatz_id,
        crate::live::LiveEvent::Sofortmeldung,
        "meldung_id",
        meldung_id,
    );
}

/// Stellt die offene Auto-Frist-Erinnerung ausnahmslos aus dem persistierten
/// Meldungsstand sicher. Dadurch repariert auch ein Replay nach verlorener/fehlgeschlagener
/// Reminder-Anlage den abgeleiteten Datensatz, ohne geänderte Request-Felder zu übernehmen.
/// Den Titel leitet [`auto_frist_titel`] aus Art und Herkunft der Meldung ab.
pub async fn auto_frist_erinnerung_sicherstellen(
    state: &crate::app_zustand::AppState,
    meldung: &MeldungAnzeige,
    herkunft: AutoFristHerkunft,
) -> Result<(), crate::error::AppError> {
    if meldung.bestaetigung_pflicht && meldung.bestaetigung_frist_at.is_some() {
        crate::erinnerung::repo::stelle_meldung_auto_frist_sicher(
            &state.pool,
            meldung.id,
            &auto_frist_titel(meldung, herkunft),
        )
        .await?;
    }
    Ok(())
}

/// Liefert das Live-Buendel einer persistierten Meldung at-least-once aus. Der DB-Marker wird
/// erst nach ETB-, Meldungs- und ggf. Sofortalarm-Event gesetzt. Ein `client_id`-Replay holt
/// daher einen Crash vor dem Publish nach; bereits markierte Meldungen erzeugen keine Dublette.
///
/// Eine Sofortmeldung alarmiert danach über die Benachrichtigungen (LLH-1209, Spec
/// `benachrichtigungen`, „Sofortmeldung alarmiert“): alle mit dem Modul Meldungen außer dem
/// Erfasser. Wer das Bündel zustellt, meldet außerdem die Benachrichtigung an die
/// Empfängerfunktion ([`benachrichtigung`]). `melden` schreibt selbst, also erst nach dem
/// Commit des Markers und nur, wenn dieser Aufruf ihn gesetzt hat: so genau einmal je Meldung,
/// auch bei einem Replay.
pub async fn live_publikation_sicherstellen(
    state: &crate::app_zustand::AppState,
    meldung: &MeldungAnzeige,
) -> Result<(), crate::error::AppError> {
    let einsatz_id = meldung.einsatz_id;
    let meldung_id = meldung.id;
    let etb_id = meldung.etb_meldung_id;
    let ist_sofort = meldung.ist_sofort();
    let publiziert_at = crate::zeit::jetzt();
    let zugestellt =
        repo::publiziere_live_ausstehend(&state.pool, meldung_id, &publiziert_at, || {
            if let Some(etb_id) = etb_id {
                state.live.publiziere(einsatz_id, etb_id);
            }
            sse(state, einsatz_id);
            if ist_sofort {
                sse_sofort(state, einsatz_id, meldung_id);
            }
        })
        .await?;
    if zugestellt {
        if ist_sofort {
            sofortalarm_melden(state, meldung, meldung.erfasst_von_id).await;
        }
        benachrichtigung::erfasst(&state.pool, &state.live, meldung).await;
    }
    Ok(())
}

/// Der Sofortalarm als Benachrichtigung (Spec `benachrichtigungen`, „Sofortmeldung alarmiert“):
/// alle mit dem Modul Meldungen außer dem Auslöser. Beim Erfassen ist das der Erfasser, beim
/// Heraufstufen der Korrigierende (LLH-1380).
pub async fn sofortalarm_melden(
    state: &crate::app_zustand::AppState,
    meldung: &MeldungAnzeige,
    ausloeser_id: i64,
) {
    use crate::benachrichtigung::{
        melden, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
    };
    melden(
        &state.pool,
        &state.live,
        Anlass::neu(
            meldung.einsatz_id,
            BenachrichtigungArt::Sofortmeldung,
            Bezug::neu(BenachrichtigungBezugTyp::Meldung, meldung.id),
        )
        .von(ausloeser_id)
        .an(Adressat::ModulLeser("meldungen")),
    )
    .await;
}

/// Nach dem Commit einer Korrektur, die eine Meldung erst zur Sofortmeldung machte und ihren
/// Sofortalarm auslöst (`korrektur::Ergebnis::sofortalarm`, LLH-1380): Sofort-Highlight mit Ton,
/// Alarm an die Leser des Moduls und die Auto-Frist-Erinnerung, wie beim Erfassen. Einmal je
/// Meldung trägt der Merker `sofortalarm_at`, den die Korrektur in ihrer Transaktion setzt.
pub async fn sofortalarm_nach_heraufstufung(
    state: &crate::app_zustand::AppState,
    meldung: &MeldungAnzeige,
    ausloeser_id: i64,
) -> Result<(), crate::error::AppError> {
    sse_sofort(state, meldung.einsatz_id, meldung.id);
    sofortalarm_melden(state, meldung, ausloeser_id).await;
    auto_frist_erinnerung_sicherstellen(state, meldung, AutoFristHerkunft::Meldung).await
}
