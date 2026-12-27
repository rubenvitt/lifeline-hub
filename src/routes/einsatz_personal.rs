use crate::app::AppState;
use crate::einheit::mitglied_repo::{self, Platzierung};
use crate::einsatz::einstellungen::etb_startwert;
use crate::einsatz::kontext::{EinsatzLesezugriff, EinsatzSchreibzugriff};
use crate::einsatz::modul::{
    Einheiten, Einsatzabschnitte, Fahrzeuge, Lagekarte, Personal, Unfallhilfsstellen,
};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::kraefte_disposition;
use crate::live::LiveEvent;
use crate::personal::disposition_repo::{self, AdhocDaten, DispositionPatch};
use crate::personal::status_repo;
use crate::personal::{
    EinsatzPersonalAnzeige, FuehrungskraftKarte, PersonalEntlassungAntwort,
    PersonalEntlassungRuecknahmeAntwort, PersonalEntlassungVorzustand, PersonalPatchAntwort,
};
use crate::personal::{ADHOC_TEXT_MAX, BEMERKUNG_MAX, EINSATZFUNKTION_MAX};
use crate::routes::support::{
    deserialize_optional_field, optional_max, optional_max_tri, parse_enum, parse_flag,
    pflicht_max, pruefe_koordinate, trimme, trimme_tri,
};
use crate::staerke::StaerkePosition;
use crate::status_ruecknahme::HandStatusRuecknahmeBeleg;
use crate::zeitachse::repo as zeitachse_repo;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;

/// SSE-Notify: die Disposition einer Einsatzkraft hat sich geändert (Tag `personal`).
/// Eigenes Tag seit F01/LFH-227: `person` trägt BETROFFENE Personen (Modul `personen`),
/// hier geht es um disponiertes Personal (Modul `personal`) — die ID-Räume sind disjunkt,
/// und nur getrennte Tags lassen sich getrennt gaten.
pub(crate) fn sse_personal(state: &AppState, einsatz_id: i64, ep_id: i64) {
    state
        .live
        .publiziere_objekt(einsatz_id, LiveEvent::Personal, "personal_id", ep_id);
}

/// Validiert eine optionale Stärke-Position gegen das Enum (leer/None erlaubt).
fn pruefe_position(p: &Option<String>) -> Result<(), AppError> {
    if let Some(s) = p.as_deref() {
        parse_enum(StaerkePosition::parse, s, "Ungültige Stärke-Position")?;
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct ListeParams {
    /// `1` = statt der aktiven die entlassenen Kräfte (LLH-1079, Nachweis).
    #[serde(default)]
    entlassene: Option<String>,
}

/// GET /api/incidents/{id}/personnel — aktives Personal (aufgelöst), mit `?entlassene=1` das
/// entlassene (Spec `kraefte-entlassung`). Stornierte liefert keine der beiden. Nur Lesezugriff.
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Personal>,
    Query(params): Query<ListeParams>,
) -> Result<Json<Vec<EinsatzPersonalAnzeige>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let aktiv = ctx.einsatz.ist_aktiv();
    Ok(Json(
        if parse_flag(params.entlassene.as_deref(), "entlassene")? {
            disposition_repo::list_entlassene(&state.pool, einsatz_id, aktiv).await?
        } else {
            disposition_repo::liste(&state.pool, einsatz_id, aktiv).await?
        },
    ))
}

#[derive(Debug, Deserialize)]
pub struct AdhocBody {
    pub name: String,
    pub funktion: Option<String>,
    pub traegerorganisation: Option<String>,
    pub staerke_position: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct DisponierenBody {
    pub personal_id: Option<i64>,
    pub staerke_position: Option<String>,
    pub adhoc: Option<AdhocBody>,
}

/// POST /api/incidents/{id}/personnel — Stamm-Person disponieren ODER Ad-hoc anlegen.
/// Schreibberechtigt + aktiver Einsatz. Schreibt ETB-Eintrag.
pub async fn disponieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    JsonBody(body): JsonBody<DisponierenBody>,
) -> Result<(StatusCode, Json<EinsatzPersonalAnzeige>), AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Validierung + Aufbereitung VOR der Tx (der Tx-Body kann wiederholt laufen).
    enum Vorbereitet {
        Stamm(i64),
        Adhoc {
            name: String,
            funktion: Option<String>,
            traeger: Option<String>,
            position: Option<String>,
        },
    }
    let vorbereitet = match (body.personal_id, body.adhoc) {
        (Some(personal_id), None) => {
            pruefe_position(&body.staerke_position)?;
            Vorbereitet::Stamm(personal_id)
        }
        (None, Some(adhoc)) => {
            // Grenzen wie beim Ändern (LLH-1067): die Texte gelangen ins ETB.
            let name = pflicht_max(&adhoc.name, "Name", ADHOC_TEXT_MAX)?;
            let funktion = optional_max(adhoc.funktion, "Qualifikation", ADHOC_TEXT_MAX)?;
            let traeger = optional_max(
                adhoc.traegerorganisation,
                "Trägerorganisation",
                ADHOC_TEXT_MAX,
            )?;
            pruefe_position(&adhoc.staerke_position)?;
            Vorbereitet::Adhoc {
                name,
                funktion,
                traeger,
                position: trimme(adhoc.staerke_position),
            }
        }
        (None, None) => {
            return Err(AppError::Validation(
                "Entweder personal_id (Stamm) oder adhoc angeben".into(),
            ))
        }
        (Some(_), Some(_)) => {
            return Err(AppError::Validation(
                "Entweder personal_id (Stamm) oder adhoc angeben, nicht beides".into(),
            ))
        }
    };

    // LFH-552: Disposition und die Zeitachse des Initialstatus (Marke) in EINER Tx. Eine Stamm-
    // Person läuft über den Baustein der Sammel-Disposition (LLH-1100) mit einer ID; eine
    // entlassene wird dabei wieder aufgenommen (LLH-1079, design.md D7), die Fehler bleiben die
    // des Einzelwegs (`als_einzelfehler`).
    let kontext = kraefte_disposition::Kontext {
        einsatz_id,
        org_id: ctx.einsatz.org_id,
        benutzer_id: ctx.benutzer.id,
    };
    let disponiert = crate::write_retry!(&state.pool, |conn| {
        let disponiert = match &vorbereitet {
            Vorbereitet::Stamm(personal_id) => {
                let wahl = [kraefte_disposition::PersonalWahl {
                    personal_id: *personal_id,
                    staerke_position: body.staerke_position.clone(),
                }];
                let ergebnis = kraefte_disposition::disponiere_personal_tx(
                    conn,
                    kontext,
                    &wahl,
                    kraefte_disposition::Ziel::default(),
                    kraefte_disposition::Regeln::EINZEL,
                )
                .await
                .map_err(kraefte_disposition::als_einzelfehler)?;
                let kraft = &ergebnis.kraefte[0];
                disposition_repo::Disponiert {
                    id: kraft.ep_id,
                    reaktiviert: kraft.reaktiviert,
                }
            }
            Vorbereitet::Adhoc {
                name,
                funktion,
                traeger,
                position,
            } => {
                let id = disposition_repo::disponieren_adhoc_tx(
                    conn,
                    einsatz_id,
                    ctx.einsatz.org_id,
                    AdhocDaten {
                        name,
                        funktion: funktion.as_deref(),
                        traegerorganisation: traeger.as_deref(),
                        staerke_position: position.as_deref(),
                    },
                    ctx.benutzer.id,
                )
                .await?;
                disposition_repo::start_zeitachse_tx(conn, einsatz_id, ctx.benutzer.id, id).await?;
                disposition_repo::Disponiert {
                    id,
                    reaktiviert: false,
                }
            }
        };
        Ok(disponiert)
    })?;
    let ep_id = disponiert.id;

    let anzeige = disposition_repo::load_anzeige(&state.pool, einsatz_id, ep_id, true).await?;
    let text = if disponiert.reaktiviert {
        crate::personal::etb_text_erneut_disponiert(&anzeige.name, anzeige.funktion_text())
    } else {
        crate::personal::etb_text_disponiert(&anzeige.name, anzeige.funktion_text())
    };
    super::etb_system_degradiert(&state, einsatz_id, ctx.benutzer.id, &text).await;
    sse_personal(&state, einsatz_id, ep_id);
    Ok((StatusCode::CREATED, Json(anzeige)))
}

#[derive(Debug, Deserialize)]
/// Body der Personal-Sammelroute. Achtung, zwei ID-Räume: `personal_ids` sind Stamm-IDs
/// (`personal.id`), `fahrzeug_id` dagegen ist die Einsatzzeile (`einsatz_fahrzeug.id`), anders
/// als `fahrzeug_ids` im Fahrzeug-Body (`routes::einsatz_fahrzeug::SammelBody`).
pub struct SammelBody {
    /// Stamm-IDs (`personal.id`), höchstens `kraefte_disposition::SAMMEL_MAX` vor dem Entdoppeln.
    pub personal_ids: Vec<i64>,
    /// Ziel-Einheit (`einsatz_einheit.id`).
    pub einheit_id: Option<i64>,
    /// Ziel-Fahrzeug als Einsatzzeile (`einsatz_fahrzeug.id`), keine Stamm-ID.
    pub fahrzeug_id: Option<i64>,
}

/// POST /api/incidents/{id}/personnel/bulk — mehrere Stamm-Personen in einem Schritt
/// disponieren und optional Einheit und Fahrzeug zuordnen (LLH-1100, Spec
/// `kraefte-disposition`). Alles oder nichts: eine nicht disponierbare Person → 422 mit Gründen
/// je Zeile. Mit Einheit gilt auch das Recht am Modul Einheiten, mit Fahrzeug das am Modul
/// Fahrzeuge (403 vor jedem Schreiben). Genau ein ETB-Sammeleintrag in der Transaktion,
/// Ereignisse nach dem Commit. Liefert die disponierten Kräfte.
pub async fn sammel_disponieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    JsonBody(body): JsonBody<SammelBody>,
) -> Result<(StatusCode, Json<Vec<EinsatzPersonalAnzeige>>), AppError> {
    if body.einheit_id.is_some() {
        ctx.fordere_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?;
    }
    if body.fahrzeug_id.is_some() {
        ctx.fordere_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
            .await?;
    }
    let wahl: Vec<kraefte_disposition::PersonalWahl> =
        kraefte_disposition::check_ids(&body.personal_ids)?
            .into_iter()
            .map(|personal_id| kraefte_disposition::PersonalWahl {
                personal_id,
                staerke_position: None,
            })
            .collect();
    let einsatz_id = ctx.einsatz.id;
    let kontext = kraefte_disposition::Kontext {
        einsatz_id,
        org_id: ctx.einsatz.org_id,
        benutzer_id: ctx.benutzer.id,
    };
    let ziel = kraefte_disposition::Ziel {
        einheit_id: body.einheit_id,
        fahrzeug_id: body.fahrzeug_id,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (ergebnis, etb_id, anzeigen) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis = kraefte_disposition::disponiere_personal_tx(
            conn,
            kontext,
            &wahl,
            ziel,
            kraefte_disposition::Regeln::SAMMEL,
        )
        .await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &kraefte_disposition::etb_text_personal(&ergebnis),
        )
        .await?;
        let mut anzeigen = Vec::with_capacity(ergebnis.kraefte.len());
        for k in &ergebnis.kraefte {
            anzeigen
                .push(disposition_repo::load_anzeige_tx(conn, einsatz_id, k.ep_id, true).await?);
        }
        Ok((ergebnis, etb_id, anzeigen))
    })?;
    // Das ETB-Ereignis gehört dazu: die Modul-Ereignisse frischen das Einsatztagebuch nicht auf.
    state.live.publiziere(einsatz_id, etb_id);
    for k in &ergebnis.kraefte {
        sse_personal(&state, einsatz_id, k.ep_id);
    }
    if let Some(e) = &ergebnis.einheit {
        super::einsatz_einheit::sse_einheit(&state, einsatz_id, e.id);
    }
    if let Some(f) = &ergebnis.fahrzeug {
        super::einsatz_fahrzeug::sse_fahrzeug(&state, einsatz_id, f.id);
    }
    Ok((StatusCode::CREATED, Json(anzeigen)))
}

#[derive(Debug, Deserialize)]
pub struct DispoPatchBody {
    pub status_id: Option<i64>,
    /// Tri-State (LFH-4): fehlend = unverändert, `null` = Override entfernen, Wert = setzen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub staerke_position: Option<Option<String>>,
    /// Tri-State (F12-c/LFH-266): fehlend = unverändert, `null`/`""` = leeren, Wert = setzen.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bemerkung: Option<Option<String>>,
    /// Einsatzfunktion (LLH-1067), Tri-State wie `bemerkung`; für Stamm und Ad-hoc.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub einsatzfunktion: Option<Option<String>>,
    /// Ad-hoc-Angaben (LLH-1067, design.md D3), symmetrisch zum POST-Body; an einer Stamm-Person
    /// 422. `name` ist Pflicht: `null` oder leer → 400. `funktion` ist die Qualifikation.
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub name: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub funktion: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub traegerorganisation: Option<Option<String>>,
    /// Feld-CAS (LLH-1945, Spec `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche
    /// Änderung“): je Feld der Wert beim Öffnen; fehlt = kein Vergleich, `null` = leer erwartet.
    pub erwartet: Option<DispoErwartet>,
}

/// Altwerte der Disposition, dreiwertig wie [`DispoPatchBody`]. Die Stärke-Position vergleicht
/// den wirksamen Wert (Override, sonst der des Stamms): ihn zeigt die Oberfläche, und ihn hat sie
/// beim Öffnen gesehen (wie die Soll-Stärke der Einheit, `src/AGENTS.md`). Der Status trägt
/// keinen: ein Wechsel ist eine Handlung mit eigenem ETB-Eintrag.
#[derive(Debug, Default, Deserialize)]
pub struct DispoErwartet {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub staerke_position: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub bemerkung: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub einsatzfunktion: Option<Option<String>>,
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub funktion: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub traegerorganisation: Option<Option<String>>,
}

/// Wirksame Stärke-Position einer Dispositionszeile als fester SQL-Ausdruck (Feld-CAS): der
/// Override, sonst die Position der Stamm-Person; Spiegel von `disposition_repo::zu_anzeige`.
const WIRKSAME_POSITION: &str = "COALESCE(staerke_position, (SELECT p.staerke_position \
     FROM personal p WHERE p.id = einsatz_personal.personal_id))";

/// Der Statuswechsel einer Person in der Transaktion, nachdem `update_tx` geschrieben hat:
/// Zeitachse (LFH-552), das gemerkte Ereignis für „Rückgängig“ (LLH-1986) und der System-ETB.
/// Ohne Wechsel nichts. Geteilt von [`update`] und [`status_setzen_intern`].
#[allow(clippy::too_many_arguments)]
async fn status_wechsel_tx(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ep_id: i64,
    startwert: i64,
    jetzt: &str,
    vorher: &EinsatzPersonalAnzeige,
    nachher: &EinsatzPersonalAnzeige,
) -> Result<Option<i64>, AppError> {
    let mut etb_id = None;
    if vorher.status_id != nachher.status_id {
        // LFH-552: ein markierter Status schreibt die Zeitachse mit; ein Verstoß gegen die
        // Perioden-Regeln wird verschluckt, der Statuswechsel gelingt immer.
        if let Some(sid) = nachher.status_id {
            // Das Ereignis merkt sich die Zeile für „Rückgängig“ (LLH-1986).
            if let Some(ereignis) = zeitachse_repo::aus_personalstatus_id_tx(
                conn,
                einsatz_id,
                benutzer_id,
                ep_id,
                sid,
                jetzt,
            )
            .await?
            {
                disposition_repo::merke_status_ereignis_tx(conn, einsatz_id, ep_id, ereignis)
                    .await?;
            }
        }
        let alt = vorher.status_label.as_deref().unwrap_or("—");
        let neu = nachher.status_label.as_deref().unwrap_or("—");
        etb_id = Some(
            crate::etb::system_audit_tx(
                conn,
                einsatz_id,
                benutzer_id,
                startwert,
                &format!("Person «{}»: Status «{}» → «{}»", nachher.name, alt, neu),
            )
            .await?,
        );
    }
    Ok(etb_id)
}

/// Setzt den Status einer Person ohne weitere Angaben, mit allem, was [`update`] bei einem
/// Wechsel tut (ETB, Zeitachse, Live-Meldung). Für die Statusfolge der Helfer-App (LLH-2154,
/// `helfer::status_folgt`). Liefert, ob sich der Status geändert hat.
pub(crate) async fn status_setzen_intern(
    state: &AppState,
    einsatz_id: i64,
    ep_id: i64,
    status_id: i64,
    benutzer_id: i64,
) -> Result<bool, AppError> {
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let keine = crate::feld_cas::ExpectedValues::new();
    let (geaendert, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let patch = DispositionPatch {
            status_id: Some(status_id),
            staerke_position: None,
            bemerkung: None,
            einsatzfunktion: None,
            name: None,
            funktion: None,
            traegerorganisation: None,
            gesetzt_von: Some(benutzer_id),
            gesetzt_at: Some(&jetzt),
        };
        disposition_repo::update_tx(conn, einsatz_id, ep_id, patch, &keine).await?;
        let nachher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let etb_id = status_wechsel_tx(
            conn,
            einsatz_id,
            benutzer_id,
            ep_id,
            startwert,
            &jetzt,
            &vorher,
            &nachher,
        )
        .await?;
        Ok((vorher.status_id != nachher.status_id, etb_id))
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    if geaendert {
        sse_personal(state, einsatz_id, ep_id);
    }
    Ok(geaendert)
}

/// PATCH /api/incidents/{id}/personnel/{ep_id} — Status, Stärke-Position, Bemerkung,
/// Einsatzfunktion und bei Ad-hoc-Personen Name, Qualifikation und Träger (LLH-1067).
/// Ein Statuswechsel schreibt seinen ETB-Eintrag, geänderte Personenangaben schreiben zusammen
/// einen weiteren. Grenzen (400) vor dem Zusammenhang (422 an einer Stamm-Person).
pub async fn update(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_eid, ep_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<DispoPatchBody>,
) -> Result<Json<PersonalPatchAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    if let Some(sid) = body.status_id {
        if !status_repo::ist_in_org(&state.pool, ctx.einsatz.org_id, sid).await? {
            return Err(AppError::Validation("Unbekannter Status".into()));
        }
    }
    // staerke_position ist Tri-State; nur ein konkret gesetzter Wert wird validiert.
    if let Some(Some(pos)) = &body.staerke_position {
        parse_enum(StaerkePosition::parse, pos, "Ungültige Stärke-Position")?;
    }

    // Freitexte als Tri-State (F12-c/LFH-266): absent = unverändert, `null` oder ""/Whitespace
    // = leeren (Spalte auf NULL), Wert = setzen. Trimmen, Leer-Kollabieren und Grenzen passieren
    // hier in der Route, das Repo bleibt dumm — wie bei `staerke_position`.
    let bemerkung = optional_max_tri(body.bemerkung, "Bemerkung", BEMERKUNG_MAX)?;
    let einsatzfunktion =
        optional_max_tri(body.einsatzfunktion, "Einsatzfunktion", EINSATZFUNKTION_MAX)?;
    let name = body
        .name
        .map(|n| pflicht_max(n.as_deref().unwrap_or(""), "Name", ADHOC_TEXT_MAX))
        .transpose()?;
    let funktion = optional_max_tri(body.funktion, "Qualifikation", ADHOC_TEXT_MAX)?;
    let traeger = optional_max_tri(
        body.traegerorganisation,
        "Trägerorganisation",
        ADHOC_TEXT_MAX,
    )?;
    fn tri(w: &Option<Option<String>>) -> Option<Option<&str>> {
        w.as_ref().map(|o| o.as_deref())
    }

    // Feld-CAS (LLH-1945): Altwert nur mit Änderung desselben Felds (422), nach allen 400; Formen
    // wie der Patch (getrimmt, leer = ohne Angabe).
    let erwartet = body.erwartet.unwrap_or_default();
    crate::feld_cas::pruefe_felder(
        &[
            (
                "staerke_position",
                erwartet.staerke_position.is_some(),
                body.staerke_position.is_some(),
            ),
            (
                "bemerkung",
                erwartet.bemerkung.is_some(),
                bemerkung.is_some(),
            ),
            (
                "einsatzfunktion",
                erwartet.einsatzfunktion.is_some(),
                einsatzfunktion.is_some(),
            ),
            ("name", erwartet.name.is_some(), name.is_some()),
            ("funktion", erwartet.funktion.is_some(), funktion.is_some()),
            (
                "traegerorganisation",
                erwartet.traegerorganisation.is_some(),
                traeger.is_some(),
            ),
        ],
        &[],
    )?;
    let erwartet_position = trimme_tri(erwartet.staerke_position);
    let erwartet_bemerkung = trimme_tri(erwartet.bemerkung);
    let erwartet_einsatzfunktion = trimme_tri(erwartet.einsatzfunktion);
    let erwartet_name = erwartet.name.as_deref().map(str::trim);
    let erwartet_funktion = trimme_tri(erwartet.funktion);
    let erwartet_traeger = trimme_tri(erwartet.traegerorganisation);
    let altwerte = {
        use crate::feld_cas::ExpectedValue::Text;
        fn text(v: &Option<Option<String>>) -> Option<crate::feld_cas::ExpectedValue<'_>> {
            v.as_ref().map(|v| Text(v.as_deref()))
        }
        let mut w = crate::feld_cas::ExpectedValues::new();
        w.push(WIRKSAME_POSITION, text(&erwartet_position));
        w.push("bemerkung", text(&erwartet_bemerkung));
        w.push("einsatzfunktion", text(&erwartet_einsatzfunktion));
        w.push("snap_name", erwartet_name.map(|n| Text(Some(n))));
        w.push("snap_funktion", text(&erwartet_funktion));
        w.push("snap_traegerorganisation", text(&erwartet_traeger));
        w
    };

    let jetzt = crate::zeit::jetzt();
    let patch = DispositionPatch {
        status_id: body.status_id,
        staerke_position: tri(&body.staerke_position),
        bemerkung: tri(&bemerkung),
        einsatzfunktion: tri(&einsatzfunktion),
        name: name.as_deref(),
        funktion: tri(&funktion),
        traegerorganisation: tri(&traeger),
        gesetzt_von: Some(ctx.benutzer.id),
        gesetzt_at: Some(&jetzt),
    };

    // F06/LFH-244 Tier-A: Dispo-UPDATE und die System-ETB-Einträge (Statuswechsel, geänderte
    // Angaben) atomar in EINER Tx (BEGIN IMMEDIATE + Retry). Vor- und Nachzustand liest die Tx
    // selbst; der Reload liefert die frische, aufgelöste Anzeige für die ETB-Texte UND die
    // Response; SSE erst nach dem Commit.
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (vorher, nachher, betroffen, etb_ids) = crate::write_retry!(&state.pool, |conn| {
        let mut etb_ids = Vec::new();
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        disposition_repo::update_tx(conn, einsatz_id, ep_id, patch, &altwerte).await?;
        let nachher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        etb_ids.extend(
            status_wechsel_tx(
                conn,
                einsatz_id,
                ctx.benutzer.id,
                ep_id,
                startwert,
                &jetzt,
                &vorher,
                &nachher,
            )
            .await?,
        );
        // LLH-1067, design.md D4: ein Eintrag für alle geänderten Personenangaben.
        if let Some(text) = crate::personal::etb_text_angaben(&vorher, &nachher) {
            etb_ids.push(
                crate::etb::system_audit_tx(conn, einsatz_id, ctx.benutzer.id, startwert, &text)
                    .await?,
            );
        }
        // D5: Name und Funktionstext lesen andere Ansichten live mit.
        let name_geaendert = vorher.name != nachher.name;
        let betroffen = if name_geaendert
            || vorher.funktion != nachher.funktion
            || vorher.einsatzfunktion != nachher.einsatzfunktion
        {
            Some(Betroffen::load_angaben_tx(conn, einsatz_id, ep_id, name_geaendert).await?)
        } else {
            None
        };
        Ok((vorher, nachher, betroffen, etb_ids))
    })?;
    // `personal` frischt das Einsatztagebuch nicht auf, jeder Eintrag geht eigens hinaus
    // (LLH-1952).
    for etb_id in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
    sse_personal(&state, einsatz_id, ep_id);
    if let Some(betroffen) = &betroffen {
        betroffen.melden(&state, einsatz_id).await;
    } else if vorher.staerke_position != nachher.staerke_position {
        // Die wirksame Stärke-Position zeigt die Mitgliederliste der Einheit, und die UHS zählt
        // ihre Kräfte nach ihr (LFH-1045); `personal` erreicht deren Leser ohne Personalrecht
        // nicht (LLH-1182). Status und Bemerkung zeigen beide Ansichten nicht. Mit geänderten
        // Angaben meldet `betroffen` Einheit und UHS schon.
        if let Some(einheit_id) = nachher.einheit_id {
            super::einsatz_einheit::sse_einheit(&state, einsatz_id, einheit_id);
        }
        if let Some(uhs_id) = nachher.uhs_id {
            super::einsatz_uhs::sse_uhs(&state, einsatz_id, uhs_id);
        }
    }
    // Beleg für „Rückgängig“ (LLH-1986), nur bei einem echten Wechsel.
    let status_ruecknahme = if vorher.status_id != nachher.status_id {
        Some(HandStatusRuecknahmeBeleg {
            vorher_status_id: vorher.status_id,
            status_id: nachher.status_id,
            gesetzt_at: jetzt.clone(),
        })
    } else {
        None
    };
    Ok(Json(PersonalPatchAntwort {
        personal: nachher,
        status_ruecknahme,
    }))
}

/// POST /api/incidents/{id}/personnel/{ep_id}/status/undo — „Rückgängig“ nach einem
/// Statuswechsel (LLH-1986, Regel `frontend/src/kraefte/AGENTS.md`, „Quittung und Rücknahme eines
/// Statuswechsels“). Body ist der Beleg aus der Antwort des PATCH. Status inzwischen anders →
/// 409 `veraltet`; andere Person, abgelaufene Frist oder eine Zeitachse, die das Streichen nicht
/// trägt → 409 mit Grund. Ein ETB-Eintrag, Live-Meldungen wie beim Wechsel.
pub async fn status_zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_eid, ep_id)): PfadParam<(i64, i64)>,
    JsonBody(beleg): JsonBody<HandStatusRuecknahmeBeleg>,
) -> Result<Json<EinsatzPersonalAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (beruehrt, anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let beruehrt = disposition_repo::status_zuruecknehmen_tx(
            conn,
            einsatz_id,
            ep_id,
            ctx.benutzer.id,
            &jetzt,
            &beleg,
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::personal::etb_text_statuswechsel_zurueckgenommen(
                &anzeige.name,
                anzeige.status_label.as_deref(),
                vorher.status_label.as_deref(),
            ),
        )
        .await?;
        Ok((beruehrt, anzeige, etb_id))
    })?;
    super::etb_verteilen(&state, einsatz_id, [etb_id]);
    sse_personal(&state, einsatz_id, ep_id);
    for weitere in beruehrt.personen.iter().filter(|p| **p != ep_id) {
        sse_personal(&state, einsatz_id, *weitere);
    }
    super::abloesung::publish_kopplung(&state, einsatz_id, &beruehrt.abloesung, &beruehrt.hinweise)
        .await;
    Ok(Json(anzeige))
}

/// POST /api/incidents/{id}/personnel/{ep_id}/stand-down — aus dem Einsatz entlassen (LLH-1079,
/// Spec `kraefte-entlassung`): die Zeile bleibt, Bindungen gehen, Historie bleibt, die
/// Zeitachse bekommt die Entlassung. Ohne Rückfrage; der Rückweg „Rückgängig“ ist
/// `…/stand-down/undo` mit dem gelieferten Vorzustand (LLH-1922), der Block „Entlassen“
/// nimmt `…/reactivate`. Schreibt ETB-Eintrag; eine beendete Kraft → 409. Liefert die
/// entlassene Kraft und ihren Vorzustand.
pub async fn entlassen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_eid, ep_id)): PfadParam<(i64, i64)>,
) -> Result<Json<PersonalEntlassungAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    // F06/LFH-244 Tier-A: Bindungen lösen, Endzustand, Zeitachse und System-ETB atomar in EINER
    // Tx. Was die Person außerhalb des Personalmoduls trug, fragt die Tx vor dem Lösen; SSE erst
    // nach dem Commit.
    let (betroffen, anzeige, vorzustand, etb_id) = crate::write_retry!(&state.pool, |conn| {
        disposition_repo::require_aktiv_tx(conn, einsatz_id, ep_id).await?;
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let betroffen =
            Betroffen::load_entlassen_tx(conn, einsatz_id, ep_id, vorher.fahrzeug_id).await?;
        let ergebnis =
            disposition_repo::entlassen_tx(conn, einsatz_id, ep_id, ctx.benutzer.id, &jetzt)
                .await?;
        // Der Rückweg steht die ganze Frist an der Zeile (LLH-2325), nicht nur im Hinweis.
        let vorzustand = ergebnis.vorzustand(&jetzt);
        crate::entlassung::merke_vorzustand_tx(
            conn,
            crate::entlassung::VorzustandTabelle::Personal,
            einsatz_id,
            ep_id,
            &vorzustand,
        )
        .await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::personal::etb_text_entlassen(
                &vorher.name,
                vorher.funktion_text(),
                ergebnis.einheit_name.as_deref(),
            ),
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        Ok((betroffen, anzeige, vorzustand, etb_id))
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    sse_personal(&state, einsatz_id, ep_id);
    betroffen.melden(&state, einsatz_id).await;
    Ok(Json(PersonalEntlassungAntwort {
        personal: anzeige,
        vorzustand,
    }))
}

/// POST /api/incidents/{id}/personnel/{ep_id}/stand-down/undo — „Rückgängig“ nach dem
/// Entlassen (LLH-1922, Spec `kraefte-entlassung`, „Entlassung einer Person zurücknehmen“): den
/// Vorzustand hält die Zeile seit dem Entlassen (LLH-2325), der Body (Vorzustand aus der Antwort
/// von `…/stand-down`) ist optional und gilt nur ohne gemerkten. Nur die entlassende Person, nur dieses
/// Entlassen, höchstens [`crate::entlassung::RUECKNAHME_FRIST_MINUTEN`] danach, und nur, solange
/// die Zeitachse seitdem unberichtigt ist; sonst 409. Was inzwischen anders gebunden ist oder
/// wofür das Modulrecht fehlt, bleibt aus und steht in `ausgelassen`. Ein ETB-Eintrag,
/// Live-Meldungen wie beim Entlassen, keine Benachrichtigung.
pub async fn zuruecknehmen(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_eid, ep_id)): PfadParam<(i64, i64)>,
    body: Option<JsonBody<PersonalEntlassungVorzustand>>,
) -> Result<Json<PersonalEntlassungRuecknahmeAntwort>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    // Der gemerkte Vorzustand geht vor (LLH-2325); ohne ihn der Body (Hinweis eines Clients vor
    // LLH-2325), ohne beides ein leerer, an dem der Riegel mit 409 ablehnt.
    let mut vorzustand = crate::entlassung::gemerkter_vorzustand(
        &state.pool,
        crate::entlassung::VorzustandTabelle::Personal,
        einsatz_id,
        ep_id,
    )
    .await?
    .or(body.map(|JsonBody(v)| v))
    .unwrap_or_default();
    // Listen von außen: gedeckelt vor dem Entdoppeln, dann entdoppelt (`src/AGENTS.md`,
    // „Eingabegrenzen“).
    for (feld, liste) in [
        ("Geführte Einheiten", &mut vorzustand.gefuehrte_einheiten),
        ("Geleitete Abschnitte", &mut vorzustand.geleitete_abschnitte),
    ] {
        if liste.len() > crate::personal::RUECKNAHME_LISTE_MAX {
            return Err(AppError::Validation(format!(
                "{feld} darf höchstens {} Einträge haben",
                crate::personal::RUECKNAHME_LISTE_MAX
            )));
        }
        liste.sort_unstable();
        liste.dedup();
    }
    if let Some(name) = &vorzustand.einsatzleiter_name {
        crate::routes::support::hoechstens(
            name,
            "Name des Einsatzleiters",
            crate::personal::RUECKNAHME_NAME_MAX,
        )?;
    }
    let rechte = crate::personal::ruecknahme::RuecknahmeRechte {
        // Wie das Gate der Führungsstelle (`EinsatzVerwaltungszugriff`), design.md D5.
        einsatzdaten: ctx
            .fordere_recht_oder_admin(crate::einsatz::recht::EinsatzRecht::Edit)
            .is_ok(),
        einheiten: ctx
            .darf_zielmodul_schreiben::<Einheiten>(&state.pool)
            .await?,
        fahrzeuge: ctx
            .darf_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
            .await?,
        unfallhilfsstellen: ctx
            .darf_zielmodul_schreiben::<Unfallhilfsstellen>(&state.pool)
            .await?,
        einsatzabschnitte: ctx
            .darf_zielmodul_schreiben::<Einsatzabschnitte>(&state.pool)
            .await?,
    };
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let (ergebnis, anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let ergebnis = crate::personal::ruecknahme::zuruecknehmen_tx(
            conn,
            einsatz_id,
            ep_id,
            ctx.benutzer.id,
            &jetzt,
            &vorzustand,
            rechte,
        )
        .await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::personal::etb_text_entlassung_zurueckgenommen(
                &anzeige.name,
                anzeige.funktion_text(),
                &ergebnis.ausgelassen,
            ),
        )
        .await?;
        Ok((ergebnis, anzeige, etb_id))
    })?;
    // Live wie beim Entlassen: dieselben Leser, nur für das, was zurückkam. Das Ereignis
    // `personal` frischt das Einsatztagebuch nicht auf, der Eintrag geht eigens hinaus.
    state.live.publiziere(einsatz_id, etb_id);
    melde_ruecknahme(&state, einsatz_id, ep_id, &ergebnis).await;
    Ok(Json(PersonalEntlassungRuecknahmeAntwort {
        personal: anzeige,
        ausgelassen: ergebnis.ausgelassen,
    }))
}

/// Live nach dem Entlassen einer Person auf einem anderen Weg als `entlassen` (Entlassen einer
/// ganzen Einheit, LLH-2541): dieselben Leser, aus dem Vorzustand, den das Entlassen gemerkt hat.
pub(crate) async fn melde_entlassen(
    state: &AppState,
    einsatz_id: i64,
    ep_id: i64,
    vorzustand: &PersonalEntlassungVorzustand,
) {
    sse_personal(state, einsatz_id, ep_id);
    let mut einheiten: Vec<i64> = vorzustand
        .einheit_id
        .into_iter()
        .chain(vorzustand.gefuehrte_einheiten.iter().copied())
        .collect();
    einheiten.sort_unstable();
    einheiten.dedup();
    Betroffen {
        einsatzleiter: vorzustand.einsatzleiter_name.is_some(),
        einheiten,
        abschnitte: vorzustand.geleitete_abschnitte.clone(),
        uhs: vorzustand.uhs_id,
        fahrzeug: vorzustand.fahrzeug_id,
        schaeden: Vec::new(),
    }
    .melden(state, einsatz_id)
    .await;
}

/// Live nach der Rücknahme eines Entlassens (`zuruecknehmen`, auch aus der Rücknahme einer ganzen
/// Einheit, LLH-2541): die Person und was zurückkam.
pub(crate) async fn melde_ruecknahme(
    state: &AppState,
    einsatz_id: i64,
    ep_id: i64,
    ergebnis: &crate::personal::ruecknahme::Ruecknahme,
) {
    sse_personal(state, einsatz_id, ep_id);
    Betroffen {
        einsatzleiter: ergebnis.einsatzleiter,
        einheiten: ergebnis.einheiten.clone(),
        abschnitte: ergebnis.abschnitte.clone(),
        uhs: ergebnis.uhs_id,
        fahrzeug: ergebnis.fahrzeug_id,
        schaeden: Vec::new(),
    }
    .melden(state, einsatz_id)
    .await;
}

/// POST /api/incidents/{id}/personnel/{ep_id}/annul — Fehldisposition stornieren (LLH-1079,
/// design.md D3): nur ohne Bindung und Spur und in den ersten 15 Minuten, sonst 422 mit dem
/// Grund; eine beendete Kraft → 409. Streicht die Ereignisse aus der Disposition. ETB-Eintrag.
pub async fn stornieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_eid, ep_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        disposition_repo::require_aktiv_tx(conn, einsatz_id, ep_id).await?;
        let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        disposition_repo::stornieren_tx(conn, einsatz_id, ep_id, ctx.benutzer.id, &jetzt).await?;
        crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::personal::etb_text_storniert(&vorher.name, vorher.funktion_text()),
        )
        .await
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    sse_personal(&state, einsatz_id, ep_id);
    Ok(StatusCode::NO_CONTENT)
}

/// POST /api/incidents/{id}/personnel/{ep_id}/reactivate — eine entlassene oder stornierte
/// Kraft erneut disponieren (LLH-1079, design.md D7): Block „Entlassen“ und Rückgängig nach dem
/// Entlassen. Initialstatus und Zeitachse neu, Stärke-Position bleibt. Aktiv → 409. ETB-Eintrag.
pub async fn reaktivieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_eid, ep_id)): PfadParam<(i64, i64)>,
) -> Result<Json<EinsatzPersonalAnzeige>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (anzeige, etb_id) = crate::write_retry!(&state.pool, |conn| {
        disposition_repo::reaktivieren_tx(
            conn,
            einsatz_id,
            ctx.einsatz.org_id,
            ep_id,
            None,
            ctx.benutzer.id,
        )
        .await?;
        disposition_repo::start_zeitachse_tx(conn, einsatz_id, ctx.benutzer.id, ep_id).await?;
        let anzeige = disposition_repo::load_anzeige_tx(conn, einsatz_id, ep_id, true).await?;
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &crate::personal::etb_text_erneut_disponiert(&anzeige.name, anzeige.funktion_text()),
        )
        .await?;
        Ok((anzeige, etb_id))
    })?;
    state.live.publiziere(einsatz_id, etb_id);
    sse_personal(&state, einsatz_id, ep_id);
    Ok(Json(anzeige))
}

/// Was eine Kraft außerhalb des Personalmoduls trägt, in der Transaktion gefragt; jede Ansicht
/// bekommt nach dem Commit ihr eigenes Ereignis. `personal` erreicht nur Leser mit Personal- oder
/// Kartenrecht; die anderen Ansichten haben ihr eigenes Gate (LLH-1164, LLH-1178, LLH-1182).
/// Fan-out für das Entlassen (LLH-1079) und das Ändern der Angaben (LLH-1067, design.md D5).
#[derive(Debug, Default)]
pub(crate) struct Betroffen {
    /// Den Vermerk „nicht mehr disponiert“ liest die Führungsstelle; sie hängt an `einsatz`
    /// (wie das getragene Fahrzeug in LFH-1106). Ihren Namen friert sie selbst ein, ein
    /// geänderter Name erreicht sie nicht.
    einsatzleiter: bool,
    /// Einheiten (Mitglieder mit Name und Funktion, Führer mit Name).
    einheiten: Vec<i64>,
    /// Abschnitte, die die Kraft leitet (Name).
    abschnitte: Vec<i64>,
    /// UHS, an der die Kraft arbeitet (Stärke, Name, Funktion).
    uhs: Option<i64>,
    /// Fahrzeug, dessen Besatzung die Kraft ist (Stärke).
    fahrzeug: Option<i64>,
    /// Schäden, die die Kraft als Geschädigte tragen (Name).
    schaeden: Vec<i64>,
}

impl Betroffen {
    /// Beim Entlassen vor dem Lösen gefragt. Schadensbezug, Auftrag und Bestätigungen bleiben
    /// unverändert und melden nichts.
    pub(crate) async fn load_entlassen_tx(
        conn: &mut sqlx::SqliteConnection,
        einsatz_id: i64,
        ep_id: i64,
        fahrzeug: Option<i64>,
    ) -> Result<Self, AppError> {
        Ok(Self {
            einsatzleiter: crate::einsatz::fuehrungsstelle::is_einsatzleiter_tx(
                conn, einsatz_id, ep_id,
            )
            .await?,
            einheiten: crate::einheit::mitglied_repo::load_betroffene_einheiten_tx(
                conn, einsatz_id, ep_id,
            )
            .await?,
            abschnitte: crate::einsatzabschnitt::repo::load_geleitete_abschnitte_tx(
                conn, einsatz_id, ep_id,
            )
            .await?,
            uhs: crate::uhs::kraefte::uhs_der_kraft_tx(conn, einsatz_id, ep_id).await?,
            fahrzeug,
            schaeden: Vec::new(),
        })
    }

    /// Nach geänderten Angaben: Name und Funktion lesen Einheit und UHS live, den Namen allein
    /// auch Abschnitt und Schaden.
    async fn load_angaben_tx(
        conn: &mut sqlx::SqliteConnection,
        einsatz_id: i64,
        ep_id: i64,
        name_geaendert: bool,
    ) -> Result<Self, AppError> {
        let mut betroffen = Self {
            einheiten: crate::einheit::mitglied_repo::load_betroffene_einheiten_tx(
                conn, einsatz_id, ep_id,
            )
            .await?,
            uhs: crate::uhs::kraefte::uhs_der_kraft_tx(conn, einsatz_id, ep_id).await?,
            ..Self::default()
        };
        if name_geaendert {
            betroffen.abschnitte = crate::einsatzabschnitt::repo::load_geleitete_abschnitte_tx(
                conn, einsatz_id, ep_id,
            )
            .await?;
            betroffen.schaeden =
                crate::schaden::repo::load_geschaedigt_durch_tx(conn, einsatz_id, ep_id).await?;
        }
        Ok(betroffen)
    }

    /// Nach dem Commit: je betroffene Ansicht ihr Ereignis.
    pub(crate) async fn melden(&self, state: &AppState, einsatz_id: i64) {
        if self.einsatzleiter {
            crate::routes::einsatz::kopf_geaendert(state, einsatz_id).await;
        }
        for einheit_id in &self.einheiten {
            super::einsatz_einheit::sse_einheit(state, einsatz_id, *einheit_id);
        }
        for abschnitt_id in &self.abschnitte {
            super::einsatzabschnitt::sse_abschnitt(state, einsatz_id, *abschnitt_id);
        }
        if let Some(uhs_id) = self.uhs {
            super::einsatz_uhs::sse_uhs(state, einsatz_id, uhs_id);
        }
        if let Some(ef_id) = self.fahrzeug {
            super::einsatz_fahrzeug::sse_fahrzeug(state, einsatz_id, ef_id);
        }
        for schaden_id in &self.schaeden {
            super::einsatz_schaden::sse_schaden(state, einsatz_id, *schaden_id);
        }
    }
}

/// Body von `PUT …/personnel/{ep_id}/placement` (LLH-2541). `unit_id` ist Pflicht (`null` = aus
/// der Einheit lösen, auch vom Fahrzeug); `vehicle_id` fehlt = die Person bleibt auf ihrem
/// Fahrzeug, wenn es der Ziel-Einheit gehört, sonst steigt sie ab; `null` = ohne Fahrzeug, auch
/// in derselben Einheit (Rückgängig nach „aufs Fahrzeug“). `expected` ist der
/// Stand beim Öffnen, mit beiden Feldern; fehlt es, wird ohne Vergleich geschrieben.
#[derive(Debug, Deserialize)]
pub struct PlatzierungBody {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub unit_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub vehicle_id: Option<Option<i64>>,
    #[serde(default)]
    pub expected: Option<PlatzierungErwartet>,
}

/// `expected` von [`PlatzierungBody`]: beide Felder Pflicht, `null` = ohne.
#[derive(Debug, Deserialize)]
pub struct PlatzierungErwartet {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub unit_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub vehicle_id: Option<Option<i64>>,
}

impl PlatzierungErwartet {
    pub fn platzierung(self) -> Result<Platzierung, AppError> {
        match (self.unit_id, self.vehicle_id) {
            (Some(einheit_id), Some(fahrzeug_id)) => Ok(Platzierung {
                einheit_id,
                fahrzeug_id,
            }),
            _ => Err(AppError::Validation(
                "expected braucht unit_id und vehicle_id".into(),
            )),
        }
    }
}

/// PUT /api/incidents/{id}/personnel/{ep_id}/placement — Person in einem Schritt in Einheit und
/// Fahrzeug setzen (LLH-2541, Umgliedern auf der Kräfte-Tafel; Regeln an
/// [`mitglied_repo::platziere_personal_tx`]). Eine System-ETB-Zeile je wirksamem Schritt, in
/// derselben Transaktion; gleicher Stand schreibt und meldet nichts. Ändert sich das Fahrzeug,
/// schreibt der Weg die Besatzung, die sonst das Modul Fahrzeuge schreibt: dann braucht er auch
/// dessen Schreibrecht (403, `src/AGENTS.md`, „Querwege prüfen das Zielrecht“). Gemeldet werden
/// wie bei `personal_zuordnen` die neue, die vorige und jede Einheit, deren Führung endet, die
/// Person und das alte und neue Fahrzeug.
pub async fn platzieren(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Einheiten>,
    PfadParam((_eid, ep_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PlatzierungBody>,
) -> Result<StatusCode, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let ziel = Platzierung {
        einheit_id: body
            .unit_id
            .ok_or_else(|| AppError::Validation("unit_id fehlt".into()))?,
        fahrzeug_id: body.vehicle_id.flatten(),
    };
    let fahrzeug_behalten = body.vehicle_id.is_none();
    let erwartet = body
        .expected
        .map(PlatzierungErwartet::platzierung)
        .transpose()?;
    // Ob sich das Fahrzeug ändert, weiß erst die Transaktion; das Recht steht vorher fest.
    let darf_fahrzeuge = ctx
        .darf_zielmodul_schreiben::<Fahrzeuge>(&state.pool)
        .await?;
    let startwert = etb_startwert(&state.pool, einsatz_id).await?;
    let (ergebnis, etb_id) = crate::write_retry!(&state.pool, |conn| {
        let e = mitglied_repo::platziere_personal_tx(
            conn,
            einsatz_id,
            ep_id,
            ziel,
            fahrzeug_behalten,
            erwartet,
            Some(ctx.benutzer.id),
        )
        .await?;
        if !e.is_changed() {
            return Ok((e, None));
        }
        if e.fahrzeug_geaendert() && !darf_fahrzeuge {
            // Fehler in der Closure: die Transaktion rollt zurück, nichts bleibt geschrieben.
            return Err(AppError::ForbiddenMit(
                "Das Fahrzeug einer Person zu ändern braucht das Schreibrecht Fahrzeuge".into(),
            ));
        }
        let etb_id = crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            ctx.benutzer.id,
            startwert,
            &e.etb_text(),
        )
        .await?;
        Ok((e, Some(etb_id)))
    })?;
    super::etb_verteilen(&state, einsatz_id, etb_id);
    if ergebnis.is_changed() {
        let mut einheiten: Vec<i64> = [ergebnis.vorher.einheit_id, ergebnis.nachher.einheit_id]
            .into_iter()
            .flatten()
            .chain(ergebnis.fuehrung_endet.iter().map(|(id, _)| *id))
            .collect();
        einheiten.sort_unstable();
        einheiten.dedup();
        for eid in einheiten {
            super::einsatz_einheit::sse_einheit(&state, einsatz_id, eid);
        }
        if ergebnis.fahrzeug_geaendert() {
            for ef_id in [ergebnis.vorher.fahrzeug_id, ergebnis.nachher.fahrzeug_id]
                .into_iter()
                .flatten()
            {
                super::einsatz_fahrzeug::sse_fahrzeug(&state, einsatz_id, ef_id);
            }
        }
        sse_personal(&state, einsatz_id, ep_id);
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize)]
pub struct PositionBody {
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub lon: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub tz_fachaufgabe: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub tz_organisation: Option<Option<String>>,
    /// Feld-CAS (LLH-1945): je Feld der Wert zu Beginn der Handlung; fehlt = kein Vergleich.
    pub erwartet: Option<crate::routes::support::LageErwartet>,
}

/// PATCH /api/incidents/{id}/personnel/{ep_id}/position — reine Lage-Pflege, KEIN ETB.
/// Liefert die Karten-Sicht; jede aktive Person des Einsatzes ist verortbar (LFH-276).
pub async fn position(
    State(state): State<AppState>,
    ctx: EinsatzSchreibzugriff<Personal>,
    PfadParam((_eid, ep_id)): PfadParam<(i64, i64)>,
    JsonBody(body): JsonBody<PositionBody>,
) -> Result<Json<FuehrungskraftKarte>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    let erwartet = body.erwartet.unwrap_or_default();
    let altwerte = erwartet.altwerte(&[
        ("lat", body.lat.is_some()),
        ("lon", body.lon.is_some()),
        ("tz_fachaufgabe", body.tz_fachaufgabe.is_some()),
        ("tz_organisation", body.tz_organisation.is_some()),
    ])?;
    // Eine beendete Kraft ist nicht mehr verortbar (409, LLH-1079); fremd → 404.
    {
        let mut conn = state.pool.acquire().await?;
        disposition_repo::require_aktiv_tx(&mut conn, einsatz_id, ep_id).await?;
    }
    // Effektivzustand für die Paar-Validierung: vorhandene lat/lon.
    let vorher: (Option<f64>, Option<f64>) =
        sqlx::query_as("SELECT lat, lon FROM einsatz_personal WHERE id = ? AND einsatz_id = ?")
            .bind(ep_id)
            .bind(einsatz_id)
            .fetch_optional(&state.pool)
            .await?
            .ok_or(AppError::NotFound)?;
    let eff_lat = body.lat.unwrap_or(vorher.0);
    let eff_lon = body.lon.unwrap_or(vorher.1);
    pruefe_koordinate(eff_lat, eff_lon, "lat", "lon")?;

    let nachher = disposition_repo::update_position(
        &state.pool,
        einsatz_id,
        ep_id,
        disposition_repo::PositionPatch {
            lat: body.lat,
            lon: body.lon,
            tz_fachaufgabe: body.tz_fachaufgabe.as_ref().map(|o| o.as_deref()),
            tz_organisation: body.tz_organisation.as_ref().map(|o| o.as_deref()),
        },
        &altwerte,
    )
    .await?;
    sse_personal(&state, einsatz_id, ep_id);
    Ok(Json(nachher))
}

/// GET /api/incidents/{id}/map/commanders — alle aktiven Personen des Einsatzes
/// (Führung via `ist_einheitsfuehrer`/`ist_abschnittsleiter`-Flags kenntlich, LFH-276).
pub async fn karte_fuehrungskraefte(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff<Lagekarte>,
) -> Result<Json<Vec<FuehrungskraftKarte>>, AppError> {
    let einsatz_id = ctx.einsatz.id;
    Ok(Json(
        disposition_repo::liste_fuehrungskraefte(&state.pool, einsatz_id).await?,
    ))
}
