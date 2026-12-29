//! HTTP-Routen für Lage-Snapshots (LFH-321, Inkrement C). Modul-gegatet auf `lagekarte`
//! (typisierte `EinsatzLesezugriff`/`EinsatzSchreibzugriff<Lagekarte>`-Extraktoren), Sub-IDs
//! über `PfadParam`, Bodies über `JsonBody`. Anlegen braucht Schreibrecht, Löschen (Dokumenten-
//! Vernichtung) die Einsatzleitung. `daten`/`stand_at`/`erstellt_*` sind unveränderlich.

use crate::app::AppState;
use crate::einsatz::kontext::{EinsatzKontext, EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::Lagekarte;
use crate::einsatz::recht::EinsatzRecht;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};
use crate::lage_snapshot::{repo, LageSnapshotAnzeige, LageSnapshotDokument};
use crate::live::LiveEvent;
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;

/// SSE-Notify (Lage-Karte): ein Snapshot wurde angelegt/geändert/gelöscht. Wire-Tag
/// `lage_snapshot` — das Frontend filtert exakt darauf und invalidiert die Snapshot-Liste.
fn sse_snapshot(state: &AppState, einsatz_id: i64, snapshot_id: i64) {
    state.live.publiziere_objekt(
        einsatz_id,
        LiveEvent::LageSnapshot,
        "snapshot_id",
        snapshot_id,
    );
}

/// GET /api/incidents/{id}/situation-snapshots — Metadaten-Liste (neueste zuerst, ohne `daten`).
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lagekarte>,
) -> Result<Json<Vec<LageSnapshotAnzeige>>, AppError> {
    let liste = repo::liste_metadaten(&state.pool, ctx.einsatz.id).await?;
    Ok(Json(liste))
}

/// POST /api/incidents/{id}/situation-snapshots — „Stand sichern": friert das volle Lagebild ein.
/// Die Antwort trägt `daten` und wird wie das GET redigiert (s. [`redigiere_nach_modulrechten`]).
pub async fn erzeugen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagekarte>,
    PfadParam(_id): PfadParam<i64>,
    JsonBody(req): JsonBody<repo::NeuerLageSnapshot>,
) -> Result<(StatusCode, Json<LageSnapshotDokument>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    let mut dok = repo::erzeuge(
        &state.pool,
        einsatz_id,
        ctx.benutzer.id,
        req.bezeichnung.as_deref(),
        req.notiz.as_deref(),
    )
    .await?;
    sse_snapshot(&state, einsatz_id, dok.id);
    redigiere_nach_modulrechten(&state, &ctx, &mut dok).await?;
    Ok((StatusCode::CREATED, Json(dok)))
}

/// Datenquellen im Snapshot-Dokument, deren LIVE-Endpunkte auf ein EIGENES Modul (≠ `lagekarte`)
/// gegatet sind: (`daten`-Feld, Modul-Key). Ein Leser, der das jeweilige Modul nicht sehen darf,
/// bekommt das Feld auf `[]` redigiert — sonst umginge der Snapshot die Sub-Modul-Gates (LFH-227:
/// Gate-Key = Datenobjekt, nicht die Route). `fuehrungskraefte`/`zonen`/`freie_zeichen`/`bilder`/
/// `ansichten`/`einsatz`/`org_default` sind lagekarte-nativ und bleiben.
const REDIGIERBARE_MODUL_FELDER: &[(&str, &str)] = &[
    ("schaeden", "schaeden"),
    ("uhs", "unfallhilfsstellen"),
    ("einheiten", "einheiten"),
    ("fahrzeuge", "fahrzeuge"),
    ("abschnitte", "einsatzabschnitte"),
    ("gefahrengebiete", "gefahrenzonen"),
    ("lagemeldungen", "lagemeldungen"),
    // LFH-673: Stellen hängen am Modul Betreuung (`EinsatzLesezugriff<Betreuung>`), Bezirke seit
    // LLH-1034 am Modul Evakuierung (`EinsatzLesezugriff<Evakuierung>`).
    ("betreuungsstellen", "betreuung"),
    ("evakuierungsbezirke", "evakuierung"),
    // LLH-1107: Räume hängen am Modul Bereitstellungsräume (`EinsatzLesezugriff<…>` der Liste).
    ("bereitstellungsraeume", "bereitstellungsraeume"),
    // LLH-1123: Tiere hängen am Modul Tiere.
    ("tiere", "tiere"),
];

/// Redigiert das eingefrorene `daten`-Dokument auf die Per-Layer-Autorisierung des Lesers —
/// spiegelbildlich zur stillen Layer-Degradierung der Live-Karte. Nur bei `Forbidden` wird das
/// Feld geleert; echte Fehler (DB) werden propagiert. Gilt für jede Antwort, die `daten` trägt
/// (GET, POST, PATCH), daher am gemeinsamen Kontext statt am Lese-Extraktor.
async fn redigiere_nach_modulrechten(
    state: &AppState,
    ctx: &EinsatzKontext,
    dok: &mut LageSnapshotDokument,
) -> Result<(), AppError> {
    let Some(obj) = dok.daten.as_object_mut() else {
        return Ok(());
    };
    // Stände von vor LLH-2694 tragen noch die Namen der Besatzung; keine Karte zeigt sie.
    if let Some(serde_json::Value::Array(einheiten)) = obj.get_mut("einheiten") {
        einheiten.iter_mut().for_each(ohne_personennamen);
    }
    for (feld, modul) in REDIGIERBARE_MODUL_FELDER {
        // Leseweg: Felder der Antwort nach Freigabe leeren.
        match ctx.fordere_modul_zugriff(&state.pool, modul).await {
            Ok(()) => {}
            Err(AppError::Forbidden) => {
                obj.insert((*feld).to_string(), serde_json::Value::Array(Vec::new()));
            }
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

/// Nimmt aus einer eingefrorenen Einheit die Namen der Personen heraus, wie
/// [`crate::einheit::EinheitAnzeige::ohne_personennamen`] an einer frisch eingefrorenen (LLH-2694,
/// ADR-0206): an der Besatzung und an der letzten Besetzung. Die Einträge bleiben.
fn ohne_personennamen(einheit: &mut serde_json::Value) {
    for pfad in ["/personal_mitglieder", "/letzte_besetzung/personal"] {
        if let Some(serde_json::Value::Array(liste)) = einheit.pointer_mut(pfad) {
            for p in liste {
                if let Some(o) = p.as_object_mut() {
                    o.remove("name");
                }
            }
        }
    }
}

/// GET /api/incidents/{id}/situation-snapshots/{sid} — Volldokument eines Standes (inkl. `daten`).
/// Das Dokument wird vor der Rückgabe auf die Modul-Rechte des Lesers redigiert (s.
/// [`redigiere_nach_modulrechten`]).
pub async fn einzeln(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lagekarte>,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
) -> Result<Json<LageSnapshotDokument>, AppError> {
    let mut dok = repo::lade_dokument(&state.pool, ctx.einsatz.id, sid)
        .await?
        .ok_or(AppError::NotFound)?;
    redigiere_nach_modulrechten(&state, &ctx, &mut dok).await?;
    Ok(Json(dok))
}

/// PATCH /api/incidents/{id}/situation-snapshots/{sid} — NUR `bezeichnung`/`notiz` (unveränderliches
/// Dokument; `daten`/`stand_at`/`erstellt_*` sind im DTO strukturell nicht enthalten). Die
/// Antwort trägt `daten` und wird wie das GET redigiert.
pub async fn patch(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagekarte>,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
    JsonBody(req): JsonBody<repo::PatchLageSnapshot>,
) -> Result<Json<LageSnapshotDokument>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    repo::patche_meta(
        &state.pool,
        einsatz_id,
        sid,
        req.bezeichnung.as_ref().map(|o| o.as_deref()),
        req.notiz.as_ref().map(|o| o.as_deref()),
    )
    .await?;
    let mut dok = repo::lade_dokument(&state.pool, einsatz_id, sid)
        .await?
        .ok_or(AppError::NotFound)?;
    sse_snapshot(&state, einsatz_id, sid);
    redigiere_nach_modulrechten(&state, &ctx, &mut dok).await?;
    Ok(Json(dok))
}

/// DELETE /api/incidents/{id}/situation-snapshots/{sid} — Dokumenten-Vernichtung. Über das
/// Schreib-Gate hinaus `incident:privacy` (LLH-2282, Entwurf §1; bei den mitgelieferten Rollen
/// nur die Einsatzleitung). Unbekannte id → 404.
pub async fn loeschen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Lagekarte>,
    PfadParam((_id, sid)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    ctx.fordere_recht(EinsatzRecht::Privacy)?;
    let einsatz_id = ctx.einsatz.id;
    if !repo::loesche(&state.pool, einsatz_id, sid).await? {
        return Err(AppError::NotFound);
    }
    sse_snapshot(&state, einsatz_id, sid);
    Ok(StatusCode::NO_CONTENT)
}

/// `Cache-Control` eines eingefrorenen Inhalts: er ändert sich unter seinem Hash nie.
const STAND_FREMDEBENE_CACHE_CONTROL: &str = "private, max-age=31536000, immutable";

/// GET /api/incidents/{id}/situation-snapshots/{sid}/foreign-layers/{sha256}/data — der
/// eingefrorene Inhalt einer Fremdebene des Stands (LLH-2130). Adressiert über den Hash: er ist
/// über Instanzen und das Löschen der Ebene hinweg stabil. 404, wenn der Stand den Hash nicht
/// nennt. `ETag` und 304 wie die Live-Route.
pub async fn fremdebene_daten(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lagekarte>,
    PfadParam((_id, sid, sha)): PfadParam<(i64, i64, String)>,
    req_headers: axum::http::HeaderMap,
) -> Result<axum::response::Response, AppError> {
    use axum::http::{header, HeaderValue};
    use axum::response::IntoResponse;
    if sha.len() != 64 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::NotFound);
    }
    let geojson = crate::lage_snapshot::fremdebene::laden(&state.pool, ctx.einsatz.id, sid, &sha)
        .await?
        .ok_or(AppError::NotFound)?;
    let etag = crate::routes::support::etag_von(&sha);
    let mut headers = axum::http::HeaderMap::new();
    headers.insert(
        header::ETAG,
        HeaderValue::from_str(&etag)
            .map_err(|e| AppError::Internal(format!("Ungültiger ETag: {e}")))?,
    );
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(STAND_FREMDEBENE_CACHE_CONTROL),
    );
    if crate::routes::support::if_none_match_matcht(&req_headers, &etag) {
        return Ok((StatusCode::NOT_MODIFIED, headers).into_response());
    }
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/geo+json"),
    );
    Ok((headers, geojson).into_response())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    /// Ein Stand von vor LLH-2694 verliert beim Lesen die Namen der Besatzung, sonst nichts.
    #[test]
    fn alter_stand_verliert_die_namen_der_besatzung() {
        let mut einheit = json!({
            "name": "Florian 1",
            "fuehrer_name": "Anna",
            "personal_mitglieder": [{ "ep_id": 1, "name": "Anna", "ist_fuehrer": true }],
            "letzte_besetzung": { "personal": [{ "ep_id": 2, "name": "Ben", "ist_fuehrer": false }] },
        });
        super::ohne_personennamen(&mut einheit);
        assert_eq!(
            einheit,
            json!({
                "name": "Florian 1",
                "fuehrer_name": "Anna",
                "personal_mitglieder": [{ "ep_id": 1, "ist_fuehrer": true }],
                "letzte_besetzung": { "personal": [{ "ep_id": 2, "ist_fuehrer": false }] },
            })
        );
    }
}
