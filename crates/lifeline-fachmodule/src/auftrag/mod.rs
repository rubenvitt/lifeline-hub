//! `auftrag` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz` weiter
//! (`pub use`) und ergänzt, was Module darüber braucht.

pub use lifeline_einsatz::auftrag::*;
pub mod quittung;
pub mod zeile;

/// Nach dem Commit eines neu erteilten Auftrags (LLH-1085, design.md D9): Auto-Frist-Erinnerung
/// bei gesetzter Quittierfrist (LFH-118), ETB-Live der Anordnung, Benachrichtigung `erteilt` und
/// Live `auftrag`. Gemeinsam für `POST …/tasks` und den Abruf aus dem Bereitstellungsraum.
pub async fn nach_erteilung(
    state: &crate::app_zustand::AppState,
    einsatz_id: i64,
    auftrag_id: i64,
    benutzer_id: i64,
    now: &str,
) -> Result<(), crate::error::AppError> {
    let (lfd_nr, frist_at, erledigungsfrist_at, etb_anordnung_id): (
        Option<i64>,
        Option<String>,
        Option<String>,
        Option<i64>,
    ) = sqlx::query_as(
        "SELECT lfd_nr, frist_at, erledigungsfrist_at, etb_anordnung_id FROM auftrag \
         WHERE id = ? AND einsatz_id = ?",
    )
    .bind(auftrag_id)
    .bind(einsatz_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or(crate::error::AppError::NotFound)?;
    // Nachfass/Eskalation (LFH-118): bei gesetzter Quittierfrist eine Auto-Frist-Erinnerung
    // anlegen (idempotent, quelle='auto_frist', bezug_typ='auftrag'). Der Scheduler-Tick feuert
    // bei Fristablauf `erinnerung` mit Diskriminator → In-App-Alarm; Quittieren aller Empfänger
    // schließt sie wieder.
    if let Some(frist) = frist_at.as_deref() {
        let titel = quittierfrist_titel(lfd_nr);
        crate::erinnerung::repo::anlegen_aus_frist(
            &state.pool,
            einsatz_id,
            benutzer_id,
            crate::kommunikation::OBJEKT_AUFTRAG,
            auftrag_id,
            &titel,
            frist,
            now,
        )
        .await?;
    }
    // Zweite Frist (LLH-2743): „Erledigen bis“ mahnt über einen eigenen Bezug, weil je Bezug nur
    // eine Auto-Frist offen sein kann. Vollzug und Aufheben schließen sie.
    if let Some(frist) = erledigungsfrist_at.as_deref() {
        crate::erinnerung::repo::anlegen_aus_frist(
            &state.pool,
            einsatz_id,
            benutzer_id,
            crate::kommunikation::OBJEKT_AUFTRAG_ERLEDIGUNG,
            auftrag_id,
            &crate::auftrag::erledigungsfrist_titel(lfd_nr),
            frist,
            now,
        )
        .await?;
    }
    // ETB-Anordnung entstand im selben Commit → ETB-Live-Event mitschicken.
    if let Some(etb_id) = etb_anordnung_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    benachrichtigung::erteilt(
        &state.pool,
        &state.live,
        einsatz_id,
        auftrag_id,
        benutzer_id,
    )
    .await;
    state
        .live
        .publiziere_einsatz(einsatz_id, crate::live::LiveEvent::Auftrag);
    // Helfer-App Stufe 2 (ADR-0111): an die Helfer-Apps der Empfänger.
    crate::helfer::pager::deliver(&state.pool, &state.live, einsatz_id, auftrag_id).await;
    Ok(())
}
