//! HTTP-Routen für die org-weiten Einstellungen.
//!
//! GET  /api/org-settings — Lesen: system_rolle=admin ODER org_rolle=fuehrungskraft.
//! PUT  /api/org-settings — Schreiben: nur system_rolle=admin (sonst 403).
//! PUT  /api/org-settings/foreign-layers/lan — nur der LAN-Schalter der Fremdebenen, je Instanz
//!      (LLH-2131): nur system_rolle=admin, auch wenn der Hub die übrigen Einstellungen liefert.
//! PUT  /api/org-settings/geocoder — nur die Geocoder-URL, je Instanz (LLH-2183): nur
//!      system_rolle=admin, auch wenn der Hub die übrigen Einstellungen liefert.
//!
//! GET  /api/org-module-settings — Lesen: admin ODER fuehrungskraft.
//! PUT  /api/org-module-settings/:modul_key — Schreiben: nur system_rolle=admin (sonst 403).
//!
//! `org_id` stammt stets aus dem eingeloggten Benutzer, nie aus dem Body (Org-Isolation).

use crate::app::AppState;
use crate::auth::admin_audit::{schreibe, AdminAktion, AdminEintrag, Ziel};
use crate::auth::session::{AdminUser, CurrentUser};
use crate::einsatz::einstellungen::{
    ist_gueltige_frist_min, ist_gueltige_geocoder_url, ist_gueltige_retention_dauer,
    ist_gueltige_skelett_dauer, ist_gueltige_zeitdarstellung, ist_gueltige_zeitzone,
    ist_gueltiges_einheiten_system, ist_gueltiges_koordinatenformat, ist_gueltiges_nummer_praefix,
};
use crate::einsatz::modul::{
    ist_ausblendbar, ist_gueltige_benoetigte_rolle, ist_gueltiger_modul_key, BENOETIGTE_ROLLEN,
};
use crate::error::AppError;
use crate::extract::PfadParam;
use crate::extract::{JsonBody, PeerIp};
use crate::org::aufbewahrung_kategorie::{self, KategorieVorgabeEingabe};
use crate::org::einstellungen::{self, OrgEinstellungenAnzeige, OrgEinstellungenDaten};
use crate::org::modul_einstellung::{self, OrgModulEinstellung};
use axum::extract::State;
use axum::Json;
use serde::Deserialize;
use std::collections::HashMap;

/// PUT-Body für org-weite Einstellungen. Felder spiegeln `EinstellungenUpdate` (Einsatz)
/// ohne einsatzspezifische Felder (kein standard_modul, basemap_modus, karten_zoom_start,
/// fachebenen_sichtbar, keine Nummern-Startwerte).
#[derive(Debug, Deserialize)]
pub struct OrgEinstellungenUpdate {
    pub zeitzone: Option<String>,
    pub zeitdarstellung: Option<String>,
    pub einheiten: Option<String>,
    pub koordinatenformat: Option<String>,
    /// Kennung der PZC-Liste (`GET /api/pzc-lists`); `null` = die Vorgabe gilt. Unbekannt → 400.
    #[serde(default)]
    pub pzc_liste: Option<String>,
    /// Vorsichtungsverfahren für die Helfer-App (LLH-2449); `null` = keine Vorgabe. Unbekannt → 400.
    #[serde(default)]
    pub vorsichtung_verfahren: Option<String>,
    // Aufbewahrung.
    pub retention_dauer_tage: Option<i64>,
    /// Skelett-Frist in Tagen ab Abschluss (LFH-750); `None` = das Skelett bleibt unbegrenzt.
    pub skelett_dauer_tage: Option<i64>,
    /// Bestätigt das erstmalige Setzen oder Verkürzen der Skelett-Frist; ohne → 409.
    #[serde(default)]
    pub skelett_dauer_bestaetigt: bool,
    /// Nachbereitung in Tagen ab Abschluss (LLH-1494); `None` = keine Nachbereitungsfrist.
    pub nachbereitung_tage: Option<i64>,
    /// Dauer und Rechtsgrundlage je Datenkategorie (LFH-749). Fehlt das Feld, bleiben die
    /// Vorgaben unverändert; eine Liste ersetzt sie (fehlende Kategorie = keine eigene Frist).
    pub aufbewahrung_kategorien: Option<Vec<KategorieVorgabeEingabe>>,
    // Nummernkreis-Präfixe (display-only).
    pub etb_nummer_praefix: Option<String>,
    pub meldung_nummer_praefix: Option<String>,
    pub auftrag_nummer_praefix: Option<String>,
    /// Präfix der Einsatznummer — wird beim Anlegen in die Nummer eingefroren.
    pub einsatz_nummer_praefix: Option<String>,
    // Default-Fristen.
    pub meldung_bestaetigung_frist_min: Option<i64>,
    pub auftrag_quittierung_frist_min: Option<i64>,
    pub rueckmeldung_frist_min: Option<i64>,
    /// Schwelle „wartet lange“ im Bereitstellungsraum (LLH-2277); 1–10080 min oder null.
    #[serde(default)]
    pub br_wartezeit_schwelle_min: Option<i64>,
    /// Auto-ETB: `false` schaltet ab (gespeichert als 0), `true`/fehlend = an. Wie
    /// `EinstellungenUpdate.auto_etb_eintraege`: bool auf dem Draht, i64 intern.
    pub auto_etb_eintraege: Option<bool>,
    /// „Ortung im Einsatz“ (Helfer-App). Fehlt das Feld, bleibt der Schalter, wie er ist: ein
    /// älterer Client schaltet die Ortung nicht still ab. Der Wechsel von aus auf an gilt als
    /// Bestätigung von Einwilligung bzw. Betriebsvereinbarung (der Dialog im Client).
    pub ortung_im_einsatz: Option<bool>,
    /// „Auch Personen orten“; nur zusammen mit `ortung_im_einsatz` (sonst 422). Fehlt das Feld,
    /// bleibt der Wert, außer die Ortung geht aus: dann geht er mit aus.
    pub ortung_personen: Option<bool>,
    /// Trainingsmodus (LLH-2715, ADR-0205): `false` schaltet ihn für die Organisation ab. Fehlt
    /// das Feld, bleibt er, wie er ist (ein älterer Client schaltet ihn nicht still ab).
    #[serde(default)]
    pub trainingsmodus: Option<bool>,
}

/// GET /api/org-settings — Org-weite Einstellungen lesen.
/// Berechtigung: system_rolle=admin ODER org_rolle=fuehrungskraft.
pub async fn lesen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<OrgEinstellungenAnzeige>, AppError> {
    if !benutzer.darf_admin_bereich() {
        return Err(AppError::Forbidden);
    }
    let einst = einstellungen::laden_oder_default(&state.pool, benutzer.org_id).await?;
    let kategorien = aufbewahrung_kategorie::laden(&state.pool, benutzer.org_id).await?;
    Ok(Json(einst.anzeige(kategorien)))
}

/// PUT /api/org-settings — Org-weite Einstellungen setzen (Vollersatz).
/// Berechtigung: nur system_rolle=admin (fuehrungskraft → 403).
pub async fn setzen(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(req): JsonBody<OrgEinstellungenUpdate>,
) -> Result<Json<OrgEinstellungenAnzeige>, AppError> {
    // Anzeige-Konventionen: bereinigen + Whitelist (400 bei Fehler).
    let zeitzone = bereinige(req.zeitzone);
    if let Some(z) = zeitzone.as_deref() {
        if !ist_gueltige_zeitzone(z) {
            return Err(AppError::Validation("Ungültige zeitzone".into()));
        }
    }
    let zeitdarstellung = bereinige(req.zeitdarstellung);
    if let Some(f) = zeitdarstellung.as_deref() {
        if !ist_gueltige_zeitdarstellung(f) {
            return Err(AppError::Validation("Ungültige zeitdarstellung".into()));
        }
    }
    let einheiten = bereinige(req.einheiten);
    if let Some(e) = einheiten.as_deref() {
        if !ist_gueltiges_einheiten_system(e) {
            return Err(AppError::Validation("Ungültiges einheiten-System".into()));
        }
    }
    let koordinatenformat = bereinige(req.koordinatenformat);
    if let Some(k) = koordinatenformat.as_deref() {
        if !ist_gueltiges_koordinatenformat(k) {
            return Err(AppError::Validation("Ungültiges koordinatenformat".into()));
        }
    }
    let pzc_liste = bereinige(req.pzc_liste);
    if let Some(k) = pzc_liste.as_deref() {
        if !crate::person::pzc::ist_gueltige_pzc_liste(k) {
            return Err(AppError::Validation("Unbekannte pzc_liste".into()));
        }
    }

    let vorsichtung_verfahren = bereinige(req.vorsichtung_verfahren);
    if let Some(k) = vorsichtung_verfahren.as_deref() {
        if !crate::helfer::vorsichtung::ist_gueltiges_verfahren(k) {
            return Err(AppError::Validation(
                "Unbekanntes vorsichtung_verfahren".into(),
            ));
        }
    }

    // Nummernkreis-Präfixe: bereinigen + Whitelist.
    let etb_nummer_praefix = bereinige(req.etb_nummer_praefix);
    let meldung_nummer_praefix = bereinige(req.meldung_nummer_praefix);
    let auftrag_nummer_praefix = bereinige(req.auftrag_nummer_praefix);
    let einsatz_nummer_praefix = bereinige(req.einsatz_nummer_praefix);
    for p in [
        &etb_nummer_praefix,
        &meldung_nummer_praefix,
        &auftrag_nummer_praefix,
        &einsatz_nummer_praefix,
    ] {
        if let Some(v) = p.as_deref() {
            if !ist_gueltiges_nummer_praefix(v) {
                return Err(AppError::Validation(
                    "Ungültiges Nummern-Präfix (max. 8 Zeichen, nur A-Z a-z 0-9 - _ / Leerzeichen)"
                        .into(),
                ));
            }
        }
    }

    // Default-Fristen validieren (400).
    for f in [
        req.meldung_bestaetigung_frist_min,
        req.auftrag_quittierung_frist_min,
        req.rueckmeldung_frist_min,
        req.br_wartezeit_schwelle_min,
    ] {
        if let Some(v) = f {
            if !ist_gueltige_frist_min(v) {
                return Err(AppError::Validation(
                    "Frist muss zwischen 1 und 10080 Minuten liegen".into(),
                ));
            }
        }
    }

    // Aufbewahrungs-Dauer validieren (400): nur ein gesetzter Wert; None = keine Politik.
    if let Some(v) = req.retention_dauer_tage {
        if !ist_gueltige_retention_dauer(v) {
            return Err(AppError::Validation(
                "Aufbewahrungs-Dauer muss zwischen 1 und 3650 Tagen liegen".into(),
            ));
        }
    }

    // Skelett-Frist (LFH-750, Spec `aufbewahrung`, „Frist für die endgültige Löschung“):
    // 400 außerhalb des Bereichs; erstmaliges Setzen oder Verkürzen nur bestätigt, sonst 409 —
    // wie die Verkürzung der Einsatzfrist. Eine kürzere Frist löscht im nächsten Purge-Lauf
    // (≤ 10 min) unumkehrbar jedes Skelett, dessen Frist danach abgelaufen ist.
    if let Some(v) = req.skelett_dauer_tage {
        if !ist_gueltige_skelett_dauer(v) {
            return Err(AppError::Validation(
                "Skelett-Frist muss zwischen 1 und 36500 Tagen liegen".into(),
            ));
        }
        let alt = einstellungen::laden_oder_default(&state.pool, benutzer.org_id)
            .await?
            .skelett_dauer_tage;
        let verkuerzt = alt.is_none_or(|a| v < a);
        if verkuerzt && !req.skelett_dauer_bestaetigt {
            return Err(AppError::Conflict(
                "Eine neue oder kürzere Skelett-Frist löscht Skelette endgültig und muss \
                 bestätigt werden"
                    .into(),
            ));
        }
    }
    // Nachbereitung (LLH-1494): Grenzen wie die Aufbewahrungs-Dauer. Kein Bestätigungsschritt,
    // ihr Ende löscht nichts, was nicht verwahrt ist.
    if let Some(v) = req.nachbereitung_tage {
        if !ist_gueltige_retention_dauer(v) {
            return Err(AppError::Validation(
                "Nachbereitung muss zwischen 1 und 3650 Tagen liegen".into(),
            ));
        }
    }
    // Kategorie-Vorgaben (LFH-749): 400 je Feld, auch bei fehlender Rechtsgrundlage (Pflichtfeld
    // jedes Eintrags).
    let kategorien = req
        .aufbewahrung_kategorien
        .map(aufbewahrung_kategorie::pruefe)
        .transpose()?;

    // Ortung (Helfer-App): „Personen orten“ ohne „Ortung im Einsatz“ ist ein Zusammenhang,
    // kein kaputtes Feld (422, `src/AGENTS.md`, Statuscode-Konvention).
    let (ortung_im_einsatz, ortung_personen) =
        if req.ortung_im_einsatz.is_some() || req.ortung_personen.is_some() {
            let alt = einstellungen::ortung_der_org(&state.pool, benutzer.org_id).await?;
            let im = req.ortung_im_einsatz.unwrap_or(alt.im_einsatz);
            let personen = match req.ortung_personen {
                Some(true) if !im => {
                    return Err(AppError::UnprocessableEntity(
                        "„Auch Personen orten“ geht nur mit „Ortung im Einsatz“".into(),
                    ));
                }
                Some(p) => p,
                None => im && alt.personen,
            };
            (Some(im), Some(personen))
        } else {
            (None, None)
        };

    let gespeichert = einstellungen::speichern(
        &state.pool,
        benutzer.org_id,
        benutzer.id,
        OrgEinstellungenDaten {
            zeitzone: zeitzone.as_deref(),
            zeitdarstellung: zeitdarstellung.as_deref(),
            einheiten: einheiten.as_deref(),
            koordinatenformat: koordinatenformat.as_deref(),
            pzc_liste: pzc_liste.as_deref(),
            vorsichtung_verfahren: vorsichtung_verfahren.as_deref(),
            retention_dauer_tage: req.retention_dauer_tage,
            skelett_dauer_tage: req.skelett_dauer_tage,
            nachbereitung_tage: req.nachbereitung_tage,
            etb_nummer_praefix: etb_nummer_praefix.as_deref(),
            meldung_nummer_praefix: meldung_nummer_praefix.as_deref(),
            auftrag_nummer_praefix: auftrag_nummer_praefix.as_deref(),
            einsatz_nummer_praefix: einsatz_nummer_praefix.as_deref(),
            meldung_bestaetigung_frist_min: req.meldung_bestaetigung_frist_min,
            auftrag_quittierung_frist_min: req.auftrag_quittierung_frist_min,
            rueckmeldung_frist_min: req.rueckmeldung_frist_min,
            br_wartezeit_schwelle_min: req.br_wartezeit_schwelle_min,
            // bool → 0/1; None bleibt None (= Default an).
            auto_etb_eintraege: req.auto_etb_eintraege.map(i64::from),
            ortung_im_einsatz,
            ortung_personen,
            trainingsmodus: req.trainingsmodus,
            aufbewahrung_kategorien: kategorien.as_deref(),
        },
    )
    .await?;
    // Ortung (LLH-2120) und Fristen (LLH-2140): jeder echte Wechsel steht in der Admin-Spur, die
    // Fristen mit altem und neuem Wert. Ein fehlendes Fristfeld leert die Frist (Vollersatz) und
    // zählt mit. Vor allem eine kürzere Skelett-Frist löscht im nächsten Purge-Lauf unumkehrbar,
    // die Spur hält fest, wer sie gesetzt hat. Dieselben Einträge schreibt der Spiegel, wenn er
    // die Werte vom Hub übernimmt (LLH-2161, `instanz::melden`).
    for w in einstellungen::spur_wechsel(
        gespeichert.fristen_vorher,
        gespeichert.ortung_vorher,
        &gespeichert.einstellungen,
    ) {
        schreibe(
            &state.pool,
            AdminEintrag {
                aktion: w.aktion,
                akteur: &benutzer,
                ziel: Ziel::Org(w.ziel),
                angaben: w.angaben,
                peer_ip,
            },
        )
        .await;
    }
    for (einsatz_id, person_id) in gespeichert.personen_geloescht {
        crate::ortung::publiziere(
            &state.live,
            einsatz_id,
            crate::ortung::Ortungsziel::Person(person_id),
        );
    }
    let kategorien = aufbewahrung_kategorie::laden(&state.pool, benutzer.org_id).await?;
    Ok(Json(gespeichert.einstellungen.anzeige(kategorien)))
}

/// PUT-Body für die Geocoder-URL (LLH-2183).
#[derive(Debug, Deserialize)]
pub struct GeocoderUpdate {
    /// Basis-URL des Geocoders (nur http/https); leer oder `null` = die Vorgabe gilt.
    pub url: Option<String>,
}

/// PUT /api/org-settings/geocoder — Geocoder-URL für Ortssuche und Ort-Vorschau (LLH-2183). Sie
/// gilt je Instanz und wird nie verteilt, deshalb geht das auch auf einer Instanz, deren übrige
/// Org-Einstellungen ein Hub liefert. Berechtigung: nur system_rolle=admin.
pub async fn set_geocoder(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    JsonBody(req): JsonBody<GeocoderUpdate>,
) -> Result<Json<OrgEinstellungenAnzeige>, AppError> {
    // 400: nur http/https zulässig.
    let url = bereinige(req.url);
    if let Some(u) = url.as_deref() {
        if !ist_gueltige_geocoder_url(u) {
            return Err(AppError::Validation(
                "Ungültige Geocoder-URL (nur http/https)".into(),
            ));
        }
    }
    let einst =
        einstellungen::save_geocoder(&state.pool, benutzer.org_id, benutzer.id, url.as_deref())
            .await?;
    let kategorien = aufbewahrung_kategorie::laden(&state.pool, benutzer.org_id).await?;
    Ok(Json(einst.anzeige(kategorien)))
}

/// PUT-Body für den LAN-Schalter der Fremdebenen (LLH-2131).
#[derive(Debug, Deserialize)]
pub struct FremdebenenLanUpdate {
    /// Fremdebenen der Lagekarte dürfen Ziele im eigenen Netz dieser Instanz abrufen.
    pub allowed: bool,
}

/// PUT /api/org-settings/foreign-layers/lan — „Fremdebenen dürfen das eigene Netz abrufen“
/// (LLH-2099, LLH-2131). Der Schalter gilt je Instanz und wird nie verteilt, deshalb geht das auch
/// auf einer Instanz, deren übrige Org-Einstellungen ein Hub liefert. Ein Wechsel steht in der
/// Admin-Spur, derselbe Wert nicht. Berechtigung: nur system_rolle=admin.
pub async fn set_fremdebenen_lan(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(req): JsonBody<FremdebenenLanUpdate>,
) -> Result<Json<OrgEinstellungenAnzeige>, AppError> {
    let gespeichert =
        einstellungen::save_fremdebenen_lan(&state.pool, benutzer.org_id, benutzer.id, req.allowed)
            .await?;
    if req.allowed != gespeichert.vorher {
        schreibe(
            &state.pool,
            AdminEintrag {
                aktion: if req.allowed {
                    AdminAktion::FremdebenenLanErlaubt
                } else {
                    AdminAktion::FremdebenenLanEntzogen
                },
                akteur: &benutzer,
                ziel: Ziel::Org("fremdebenen_lan"),
                angaben: None,
                peer_ip,
            },
        )
        .await;
    }
    let kategorien = aufbewahrung_kategorie::laden(&state.pool, benutzer.org_id).await?;
    Ok(Json(gespeichert.einstellungen.anzeige(kategorien)))
}

/// Trimmt und filtert leere Strings (None bei leerem Wert).
fn bereinige(feld: Option<String>) -> Option<String> {
    feld.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

// ── Modul-Vorgaben (Rolle, Sichtbarkeit) ───────────────────────────────────

/// PUT-Body für die Vorgabe eines Moduls. Die beiden Felder verhalten sich beim Weglassen bewusst
/// verschieden: eine fehlende Rolle heißt „frei“ (wie vor LLH-1179), eine fehlende Sichtbarkeit
/// „unverändert“. Der eigene Client schickt immer beide.
#[derive(Debug, serde::Deserialize)]
pub struct ModulRolleUpdate {
    /// `None` (auch fehlend) = freier Zugang (keine Rolle erforderlich), `Some(rolle)` =
    /// Pflichtrolle.
    pub benoetigte_rolle: Option<String>,
    /// LLH-1179: `false` blendet das Modul für alle Einsätze ohne eigenen Wert aus, `true` nimmt das
    /// zurück. Fehlt das Feld, bleibt die gespeicherte Sichtbarkeit unverändert — ein Aufrufer, der
    /// nur die Rolle setzt, hebt keine Ausblendung auf (design.md D3 der Change
    /// `archive/2026-10-13-ivtkmf43-org-modul-sichtbarkeit`).
    #[serde(default)]
    pub sichtbar: Option<bool>,
}

/// GET /api/org-module-settings — Alle Modul-Vorgaben lesen.
/// Berechtigung: system_rolle=admin ODER org_rolle=fuehrungskraft.
/// Antwort: `{ <modul_key>: { benoetigte_rolle, sichtbar } }` — sparse (nur Keys mit Zeile).
pub async fn modul_einstellungen_lesen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<HashMap<String, OrgModulEinstellung>>, AppError> {
    if !benutzer.darf_admin_bereich() {
        return Err(AppError::Forbidden);
    }
    let map = modul_einstellung::laden_alle(&state.pool, benutzer.org_id).await?;
    Ok(Json(
        map.into_iter()
            .map(|(key, vorgabe)| (key, vorgabe.into()))
            .collect(),
    ))
}

/// PUT /api/org-module-settings/:modul_key — Vorgabe für ein Modul setzen.
/// Berechtigung: nur system_rolle=admin (fuehrungskraft → 403).
/// Validierung: modul_key muss bekannt sein; benoetigte_rolle None (frei) oder gültige Rolle;
/// `sichtbar: false` nur für ausblendbare Module (Selbst-Aussperr-Schutz).
pub async fn modul_einstellung_setzen(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PfadParam(modul_key): PfadParam<String>,
    JsonBody(req): JsonBody<ModulRolleUpdate>,
) -> Result<(), AppError> {
    // Modul-Key validieren (400 bei unbekanntem Key).
    if !ist_gueltiger_modul_key(&modul_key) {
        return Err(AppError::Validation(format!(
            "Unbekannter modul_key '{modul_key}'"
        )));
    }

    // Rolle bereinigen (Leerstring → None = frei) und validieren.
    let rolle = bereinige(req.benoetigte_rolle);
    if let Some(r) = rolle.as_deref() {
        if !ist_gueltige_benoetigte_rolle(r) {
            return Err(AppError::Validation(format!(
                "Ungültige benoetigte_rolle '{r}' (erlaubt: {})",
                BENOETIGTE_ROLLEN.join(", ")
            )));
        }
    }

    if req.sichtbar == Some(false) && !ist_ausblendbar(&modul_key) {
        return Err(AppError::Validation(
            "Dieses Modul kann nicht ausgeblendet werden".into(),
        ));
    }

    modul_einstellung::setzen(
        &state.pool,
        benutzer.org_id,
        &modul_key,
        rolle.as_deref(),
        req.sichtbar,
        benutzer.id,
    )
    .await?;
    Ok(())
}
