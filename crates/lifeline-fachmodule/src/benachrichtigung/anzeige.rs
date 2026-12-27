//! Die Anzeige einer Benachrichtigungszeile (LLH-2698): für `GET /api/notifications` und den
//! iOS-Push (`ios_push::inhalt`) gleich gebildet.

use crate::auth::Benutzer;
use crate::benachrichtigung;
use crate::benachrichtigung::aufloesung::Leserecht;
use crate::benachrichtigung::repo::Zeile;
use crate::benachrichtigung::{text, BenachrichtigungAnzeige, BenachrichtigungArt, Bezug};
use crate::error::AppError;
use sqlx::SqlitePool;

/// Macht aus einer eigenen Zeile die Anzeige, wenn `benutzer` Einsatz und Bezugsmodul (noch)
/// lesen darf; sonst `None`. Auch der iOS-Push bildet Titel, Detail und Pfad hier
/// (`ios_push::inhalt`), damit sie gleich `GET /api/notifications/{id}` sind.
pub async fn anzeige(
    pool: &SqlitePool,
    recht: &Leserecht,
    benutzer: &Benutzer,
    einsatz_id: i64,
    z: Zeile,
) -> Result<Option<BenachrichtigungAnzeige>, AppError> {
    if !recht.darf_art(benutzer, z.art, z.bezug_typ.modul()) {
        return Ok(None);
    }
    let (mut t, detail_zeitstellen) = text::bilden_mit_stellen(
        pool,
        einsatz_id,
        z.art,
        Bezug::neu(z.bezug_typ, z.bezug_id),
        text::HinweisEinheiten {
            einheit_id: z.einheit_id,
            durch_einheit_id: z.durch_einheit_id,
        },
    )
    .await?;
    if z.art == BenachrichtigungArt::EinsatzleitungNotweg {
        t.detail = Some(text::notweg_detail(pool, z.id).await?);
    }
    Ok(Some(BenachrichtigungAnzeige {
        id: z.id,
        einsatz_id: z.einsatz_id,
        art: z.art,
        stufe: z.stufe,
        bezug_typ: z.bezug_typ,
        bezug_id: z.bezug_id,
        erstellt_at: z.erstellt_at,
        quittiert_at: z.quittiert_at,
        erledigt_at: z.erledigt_at,
        gerufen_at: z.gerufen_at,
        titel: t.titel,
        detail: t.detail,
        detail_zeitstellen: (!detail_zeitstellen.is_empty()).then_some(detail_zeitstellen),
        pfad: t.pfad,
    }))
}

/// Die Anzeige einer Zeile am Adapter (LLH-2026), wenn `benutzer` noch System-Admin seiner Org
/// ist und es den Adapter noch gibt; sonst `None`. Auch der iOS-Push bildet den Text hier
/// (`ios_push::inhalt`, LLH-2077).
pub async fn adapter_anzeige(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    adapter_id: &str,
    z: Zeile,
) -> Result<Option<BenachrichtigungAnzeige>, AppError> {
    if !benachrichtigung::adapter::darf_lesen(pool, benutzer, adapter_id).await? {
        return Ok(None);
    }
    let Some(t) = benachrichtigung::adapter::text(pool, z.art, adapter_id).await? else {
        return Ok(None);
    };
    Ok(Some(BenachrichtigungAnzeige {
        id: z.id,
        einsatz_id: None,
        art: z.art,
        stufe: z.stufe,
        bezug_typ: z.bezug_typ,
        bezug_id: z.bezug_id,
        erstellt_at: z.erstellt_at,
        quittiert_at: z.quittiert_at,
        erledigt_at: z.erledigt_at,
        gerufen_at: z.gerufen_at,
        titel: t.titel,
        detail: t.detail,
        detail_zeitstellen: None,
        pfad: t.pfad,
    }))
}

/// Die Anzeige einer Zeile am Einsatzvorschlag (LLH-1192), wenn `benutzer` in dessen Org weiter
/// Einsätze anlegen darf und es den Vorschlag noch gibt; sonst `None`.
pub async fn einsatzvorschlag_anzeige(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    vorschlag_id: i64,
    z: Zeile,
) -> Result<Option<BenachrichtigungAnzeige>, AppError> {
    if !benachrichtigung::einsatzvorschlag::darf_lesen(pool, benutzer, vorschlag_id).await? {
        return Ok(None);
    }
    let Some(t) = benachrichtigung::einsatzvorschlag::text(pool, z.art, vorschlag_id).await? else {
        return Ok(None);
    };
    Ok(Some(BenachrichtigungAnzeige {
        id: z.id,
        einsatz_id: None,
        art: z.art,
        stufe: z.stufe,
        bezug_typ: z.bezug_typ,
        bezug_id: z.bezug_id,
        erstellt_at: z.erstellt_at,
        quittiert_at: z.quittiert_at,
        erledigt_at: z.erledigt_at,
        gerufen_at: z.gerufen_at,
        titel: t.titel,
        detail: t.detail,
        detail_zeitstellen: None,
        pfad: t.pfad,
    }))
}

/// Die Anzeige einer Zeile ohne Einsatz (Adapter oder Einsatzvorschlag); `None` ohne Recht.
pub async fn anzeige_ohne_einsatz(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    z: Zeile,
) -> Result<Option<BenachrichtigungAnzeige>, AppError> {
    if let Some(adapter_id) = z.adapter_id.clone() {
        return adapter_anzeige(pool, benutzer, &adapter_id, z).await;
    }
    if let Some(vorschlag_id) = z.einsatzvorschlag_id {
        return einsatzvorschlag_anzeige(pool, benutzer, vorschlag_id, z).await;
    }
    Ok(None)
}
