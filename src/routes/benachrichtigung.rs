//! HTTP-Routen der Benachrichtigungen (LLH-1207, design.md D2).
//!
//! GET  /api/notifications                    — eigene der letzten 12 h (`?offen=true`:
//!                                                    nur unquittierte, `?einsatz_id=`)
//! GET  /api/notifications/{id}               — eine eigene samt Text
//! POST /api/notifications/{id}/acknowledge    — quittieren, Ereignis an die eigenen Tabs
//! GET  /api/incidents/{id}/notifications     — Verlauf samt Zahl der ungelesenen Eingänge
//!                                                    (LLH-1143, design.md D3)
//! POST /api/incidents/{id}/notifications/read — „alle gelesen“ bis `bis_id` (D4)
//! GET  /api/incidents/{id}/alarms            — offene Alarme, auch gesehene, ohne Fenster
//! GET  /api/incidents/{id}/notification-defaults — Vorgabe je Funktion (LLH-1421, D4)
//! PUT  /api/incidents/{id}/notification-defaults/{art} — Vorgabe einer Art setzen
//!
//! **Berechtigung ist die Empfängerzeile:** die `benutzer_id` stammt aus der Sitzung; eine
//! fremde oder unbekannte Benachrichtigung ist 404, nie 403 (kein Hinweis, dass es sie gibt).
//! Beim Lesen gilt das Recht am Einsatz und am Modul des Bezugs erneut
//! ([`aufloesung::Leserecht`]): wer es seit dem Melden verloren hat, bekommt 404 bzw. sieht sie
//! nicht in der Liste. Gekoppelte Geräte erreichen die Routen nicht (keine Routenliste).

use crate::app::AppState;
use crate::auth::session::CurrentUser;
use crate::auth::Benutzer;
use crate::benachrichtigung;
use crate::benachrichtigung::alarm::{ends_when_seen, is_vorbei_am_spiegel, load_uebernehmbar};
use crate::benachrichtigung::aufloesung::Leserecht;
use crate::benachrichtigung::repo::{self, Zeile};
use crate::benachrichtigung::vorgabe::{
    self, BenachrichtigungVorgabeArt, BenachrichtigungVorgaben, VorgabeFunktion,
};
use crate::benachrichtigung::{
    text, BenachrichtigungAnzeige, BenachrichtigungArt, BenachrichtigungEreignis,
    BenachrichtigungStufe, BenachrichtigungVerlauf, Bezug, OpenAlarm, OpenAlarms,
};
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzVerwaltungszugriff};
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::Deserialize;
use sqlx::SqlitePool;
use std::collections::hash_map::Entry;
use std::collections::{BTreeSet, HashMap, HashSet};
use utoipa::ToSchema;

/// Filter der Liste.
#[derive(Debug, Deserialize)]
pub struct ListeParams {
    /// `true`: nur unquittierte (das Nachreichen nach `lagged` und beim Öffnen eines Einsatzes).
    #[serde(default)]
    pub offen: bool,
    /// Nur die Benachrichtigungen dieses Einsatzes.
    pub einsatz_id: Option<i64>,
}

/// Macht aus einer eigenen Zeile die Anzeige, wenn `benutzer` Einsatz und Bezugsmodul (noch)
/// lesen darf; sonst `None`. Auch der iOS-Push bildet Titel, Detail und Pfad hier
/// (`ios_push::inhalt`), damit sie gleich `GET /api/notifications/{id}` sind.
pub(crate) async fn anzeige(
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
pub(crate) async fn adapter_anzeige(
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
pub(crate) async fn einsatzvorschlag_anzeige(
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
pub(crate) async fn anzeige_ohne_einsatz(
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

/// Die Rechte eines Einsatzes; ein verschwundener Einsatz zählt als nicht lesbar.
async fn leserecht(pool: &SqlitePool, einsatz_id: i64) -> Result<Option<Leserecht>, AppError> {
    match Leserecht::laden(pool, einsatz_id).await {
        Ok(r) => Ok(Some(r)),
        Err(AppError::NotFound) => Ok(None),
        Err(e) => Err(e),
    }
}

/// GET /api/notifications — die eigenen Benachrichtigungen der letzten 12 h, jüngste
/// zuerst, mit Text; ohne die, deren Einsatz oder Modul der Nutzer nicht (mehr) lesen darf.
pub async fn liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<BenachrichtigungAnzeige>>, AppError> {
    let zeilen = repo::liste(
        &state.pool,
        benutzer.id,
        params.offen,
        params.einsatz_id,
        chrono::Utc::now(),
    )
    .await?;
    let mut rechte: HashMap<i64, Option<Leserecht>> = HashMap::new();
    let mut aus = Vec::with_capacity(zeilen.len());
    for z in zeilen {
        let Some(einsatz_id) = z.einsatz_id else {
            if let Some(a) = anzeige_ohne_einsatz(&state.pool, &benutzer, z).await? {
                aus.push(a);
            }
            continue;
        };
        if !rechte.contains_key(&einsatz_id) {
            rechte.insert(einsatz_id, leserecht(&state.pool, einsatz_id).await?);
        }
        let Some(Some(recht)) = rechte.get(&einsatz_id) else {
            continue;
        };
        if let Some(a) = anzeige(&state.pool, recht, &benutzer, einsatz_id, z).await? {
            aus.push(a);
        }
    }
    Ok(Json(aus))
}

/// GET /api/notifications/{id} — eine eigene Benachrichtigung samt Text. Fremd, unbekannt
/// oder ohne Recht am Einsatz bzw. am Modul des Bezugs: 404.
pub async fn lesen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<BenachrichtigungAnzeige>, AppError> {
    let z = repo::laden_eigene(&state.pool, id, benutzer.id)
        .await?
        .ok_or(AppError::NotFound)?;
    let Some(einsatz_id) = z.einsatz_id else {
        return anzeige_ohne_einsatz(&state.pool, &benutzer, z)
            .await?
            .map(Json)
            .ok_or(AppError::NotFound);
    };
    let recht = leserecht(&state.pool, einsatz_id)
        .await?
        .ok_or(AppError::NotFound)?;
    anzeige(&state.pool, &recht, &benutzer, einsatz_id, z)
        .await?
        .map(Json)
        .ok_or(AppError::NotFound)
}

/// POST /api/notifications/{id}/acknowledge — quittiert eine eigene Benachrichtigung
/// (idempotent, 204). Beim ersten Quittieren geht dasselbe Ereignis mit `quittiert: true` an
/// alle Verbindungen des Nutzers, damit der Toast überall verschwindet. Fremd: 404.
///
/// Ohne Netz vorgemerkt (LLH-1477) sendet der Abgleich den erwarteten Benutzer mit
/// (`x-offline-queue-benutzer-id`); weicht er von der Sitzung ab, ist es 412 und nichts ändert
/// sich.
pub async fn quittieren(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    headers: HeaderMap,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    crate::routes::support::fordere_offline_queue_benutzer(&headers, &benutzer)?;
    let jetzt_quittiert = repo::quittieren(&state.pool, id, benutzer.id)
        .await?
        .ok_or(AppError::NotFound)?;
    if jetzt_quittiert {
        if let Some(z) = repo::laden_eigene(&state.pool, id, benutzer.id).await? {
            let org_id: Option<i64> = match (&z.einsatz_id, &z.adapter_id, z.einsatzvorschlag_id) {
                (Some(einsatz_id), _, _) => {
                    sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
                        .bind(einsatz_id)
                        .fetch_optional(&state.pool)
                        .await?
                }
                (None, Some(adapter_id), _) => {
                    benachrichtigung::adapter::org_von(&state.pool, adapter_id).await?
                }
                (None, None, Some(vorschlag_id)) => {
                    crate::alarmuebernahme::repo::org_von(&state.pool, vorschlag_id).await?
                }
                (None, None, None) => None,
            };
            if let Some(org_id) = org_id {
                crate::benachrichtigung::zustellen(
                    &state.live,
                    org_id,
                    z.einsatz_id,
                    z.art,
                    &[(
                        benutzer.id,
                        BenachrichtigungEreignis {
                            einsatz_id: z.einsatz_id,
                            benachrichtigung_id: z.id,
                            art: z.art,
                            stufe: z.stufe,
                            bezug_typ: z.bezug_typ,
                            bezug_id: z.bezug_id,
                            quittiert: true,
                            gelesen_bis: None,
                            gerufen_at: z.gerufen_at.clone(),
                        },
                    )],
                );
            }
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/incidents/{id}/notifications — der Verlauf des Nutzers in diesem Einsatz
/// (LLH-1143, design.md D3): seine jüngsten Benachrichtigungen samt Text und die Zahl der
/// ungelesenen Eingänge darunter. Nur wer den Einsatz lesen darf (sonst 404); ein Eintrag, dessen
/// Modul der Nutzer nicht (mehr) lesen darf, fehlt und zählt nicht.
pub async fn verlauf(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<BenachrichtigungVerlauf>, AppError> {
    let ctx = ctx.0;
    let zeilen = repo::verlauf(&state.pool, ctx.benutzer.id, ctx.einsatz.id).await?;
    let mut eintraege = Vec::with_capacity(zeilen.len());
    if !zeilen.is_empty() {
        let recht = Leserecht::laden(&state.pool, ctx.einsatz.id).await?;
        for z in zeilen {
            if let Some(a) = anzeige(&state.pool, &recht, &ctx.benutzer, ctx.einsatz.id, z).await? {
                eintraege.push(a);
            }
        }
    }
    let ungelesen = eintraege
        .iter()
        .filter(|a| a.stufe == BenachrichtigungStufe::Hinweis && a.quittiert_at.is_none())
        .count() as i64;
    Ok(Json(BenachrichtigungVerlauf {
        eintraege,
        ungelesen,
    }))
}

/// GET /api/incidents/{id}/alarms — die offenen Alarme des Nutzers in diesem Einsatz (Spec
/// Lebenslinie, Regel 22), je Sache einer, auch die schon gesehenen: Verlauf und Nachreichen enden
/// nach 200 Zeilen bzw. 12 h, ein Alarm dahinter verschwände still. Ein eigenes Zeitfenster hat die
/// Abfrage nicht; es begrenzt sie nur [`repo::aufraeumen`], das den nicht erledigten Alarm einer
/// übernehmbaren Sache im laufenden, hier geführten Einsatz stehen lässt und alles andere nach 24 h
/// abräumt, also auch am Spiegel. Dort entscheidet der gelieferte Stand, ob ein Alarm vorbei ist
/// ([`is_vorbei_am_spiegel`]). Was der Nutzer nicht (mehr) lesen darf, fehlt und zählt nicht.
pub async fn offene_alarme(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<OpenAlarms>, AppError> {
    let ctx = ctx.0;
    let mut zeilen =
        repo::nicht_erledigte_alarme(&state.pool, ctx.benutzer.id, ctx.einsatz.id).await?;
    zeilen.retain(|z| z.quittiert_at.is_none() || !ends_when_seen(z.art, &ctx.einsatz));
    if zeilen.is_empty() {
        return Ok(Json(OpenAlarms {
            entries: Vec::new(),
            total: 0,
            unseen: 0,
        }));
    }
    let recht = Leserecht::laden(&state.pool, ctx.einsatz.id).await?;
    // Je Sache die jüngste Zeile und die ungesehenen früheren.
    let mut sachen: Vec<(Zeile, Vec<i64>)> = Vec::new();
    let mut stelle = HashMap::new();
    let mut vorbei = HashSet::new();
    for z in zeilen {
        if vorbei.contains(&(z.bezug_typ, z.bezug_id)) {
            continue;
        }
        if !recht.darf_art(&ctx.benutzer, z.art, z.bezug_typ.modul()) {
            continue;
        }
        match stelle.entry((z.bezug_typ, z.bezug_id)) {
            Entry::Vacant(e) => {
                if is_vorbei_am_spiegel(&state.pool, &ctx.einsatz, z.bezug_typ, z.bezug_id).await? {
                    vorbei.insert(*e.key());
                    continue;
                }
                e.insert(sachen.len());
                sachen.push((z, Vec::new()));
            }
            Entry::Occupied(e) if z.quittiert_at.is_none() => sachen[*e.get()].1.push(z.id),
            Entry::Occupied(_) => {}
        }
    }
    let is_gesehen =
        |(z, fruehere): &(Zeile, Vec<i64>)| z.quittiert_at.is_some() && fruehere.is_empty();
    let total = sachen.len() as i64;
    let unseen = sachen.iter().filter(|s| !is_gesehen(s)).count() as i64;
    sachen.sort_by_key(is_gesehen);
    sachen.truncate(repo::OFFENE_ALARME_MAX);
    let mut entries = Vec::with_capacity(sachen.len());
    for (z, older_unseen_ids) in sachen {
        let (art, typ, bezug_id) = (z.art, z.bezug_typ, z.bezug_id);
        let Some(notification) =
            anzeige(&state.pool, &recht, &ctx.benutzer, ctx.einsatz.id, z).await?
        else {
            continue;
        };
        entries.push(OpenAlarm {
            notification,
            older_unseen_ids,
            takeover_references: load_uebernehmbar(&state.pool, ctx.einsatz.id, typ, bezug_id)
                .await?,
            ends_when_seen: ends_when_seen(art, &ctx.einsatz),
        });
    }
    Ok(Json(OpenAlarms {
        entries,
        total,
        unseen,
    }))
}

/// Body von `POST …/notifications/read`.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct GelesenEingabe {
    /// Die jüngste gelesene Benachrichtigung: alles bis einschließlich ihr gilt als gelesen.
    pub bis_id: i64,
}

/// POST /api/incidents/{id}/notifications/read — „alle gelesen“ (LLH-1143, design.md
/// D4): quittiert die eigenen Eingänge (und Stilles) dieses Einsatzes bis `bis_id`, nie einen
/// Alarm, und meldet es den eigenen Verbindungen mit einem Ereignis. Idempotent, 204. Ein
/// persönlicher Lesestand, deshalb Lese- statt Schreibrecht und auch am abgeschlossenen Einsatz.
/// Den Kopf des erwarteten Benutzers prüft es wie [`quittieren`] (LLH-1477).
pub async fn gelesen(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
    headers: HeaderMap,
    JsonBody(eingabe): JsonBody<GelesenEingabe>,
) -> Result<StatusCode, AppError> {
    let ctx = ctx.0;
    crate::routes::support::fordere_offline_queue_benutzer(&headers, &ctx.benutzer)?;
    crate::benachrichtigung::gelesen_bis(
        &state.pool,
        &state.live,
        ctx.einsatz.org_id,
        ctx.einsatz.id,
        ctx.benutzer.id,
        eingabe.bis_id,
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/incidents/{id}/notification-defaults — die wirksame Vorgabe je Funktion für jede
/// einstellbare Art (LLH-1421, design.md D4): gespeicherte Zeile, sonst Katalog. Lesen darf, wer
/// den Einsatz lesen darf, auch am abgeschlossenen Einsatz.
pub async fn vorgaben_laden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<BenachrichtigungVorgaben>, AppError> {
    let ctx = ctx.0;
    let karte = labelkarte(&state.pool, ctx.einsatz.org_id).await?;
    Ok(Json(
        vorgabe::laden(&state.pool, ctx.einsatz.id, &karte).await?,
    ))
}

/// Body von `PUT …/notification-defaults/{art}`.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct VorgabeEingabe {
    /// Die Funktionen, für die die Art still ist (Wire-Werte von `VorgabeFunktion`); alle
    /// übrigen bekommen sie als Eingang. Leer = für niemanden still.
    pub still: Vec<String>,
}

/// PUT /api/incidents/{id}/notification-defaults/{art} — setzt die Vorgabe einer Art: eine
/// Zeile je Funktion, ersetzt den Stand der Art; 200 mit dem neuen Stand (LLH-1421, design.md
/// D4). Recht wie die übrigen Einstellungen (`EinsatzVerwaltungszugriff`: Schreibrolle oder
/// System-Admin der Einsatz-Org, abgeschlossen 409). Unbekannte Art oder Funktion, mehr Einträge
/// als Funktionen: 400 (das Feld für sich, `src/AGENTS.md`, Statuscode-Konvention); Alarm,
/// Org-Art und Unwetter: 422 (gültige Art, hier nicht einstellbar).
pub async fn vorgabe_setzen(
    State(state): State<AppState>,
    ctx: EinsatzVerwaltungszugriff,
    PfadParam((_eid, art)): PfadParam<(i64, String)>,
    JsonBody(eingabe): JsonBody<VorgabeEingabe>,
) -> Result<Json<BenachrichtigungVorgabeArt>, AppError> {
    let art = BenachrichtigungArt::parse(&art)
        .ok_or_else(|| AppError::Validation(format!("Unbekannte Benachrichtigungsart '{art}'")))?;
    if eingabe.still.len() > vorgabe::STILL_MAX {
        return Err(AppError::Validation(format!(
            "still darf höchstens {} Funktionen nennen",
            vorgabe::STILL_MAX
        )));
    }
    let still = eingabe
        .still
        .iter()
        .map(|f| {
            VorgabeFunktion::parse(f)
                .ok_or_else(|| AppError::Validation(format!("Unbekannte Funktion '{f}'")))
        })
        .collect::<Result<BTreeSet<_>, _>>()?;
    if !art.vorgabe_einstellbar() {
        return Err(AppError::UnprocessableEntity(format!(
            "Die Benachrichtigungsart '{}' ist am Einsatz nicht einstellbar",
            art.as_str()
        )));
    }
    let karte = labelkarte(&state.pool, ctx.einsatz.org_id).await?;
    let stand = vorgabe::setzen(
        &state.pool,
        ctx.einsatz.id,
        art,
        &still,
        ctx.benutzer.id,
        &karte,
    )
    .await?;
    // Live wie der Kopf (design.md D4): das `einsatz`-Ereignis frischt die Sektion bei allen auf.
    crate::routes::einsatz::kopf_geaendert(&state, ctx.einsatz.id).await;
    Ok(Json(stand))
}

/// Labels und S7-Schalter der Organisation des Einsatzes.
async fn labelkarte(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<crate::fuehrung::Labelkarte, AppError> {
    let mut conn = pool.acquire().await?;
    crate::fuehrung::repo::labelkarte(&mut conn, org_id).await
}
