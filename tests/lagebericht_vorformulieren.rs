//! Abschnitte eines Lagevortrags vorformulieren (LLH-2308, ADR-0178): Verfügbarkeit, Grenzen und
//! Weg zum Modell. Das Modell ist ein Doppel ohne Netz (`Rahmen::sprachmodell`).

use std::sync::{Arc, Mutex};

use axum::http::StatusCode;
use futures::future::BoxFuture;
use lifeline_hub::adapter::art::{Fehlschlag, Verzeichnis};
use lifeline_hub::adapter::geheimnis::{GeheimnisSchluessel, Geheimnisspeicher};
use lifeline_hub::adapter::live::LiveKontext;
use lifeline_hub::adapter::sprachmodell::{Anfrage, Formulierer, Weg};
use lifeline_hub::adapter::sprachmodell_art::SprachmodellArt;
use lifeline_hub::adapter::zustand::AdapterFehler;
use lifeline_hub::adapter::Rahmen;
use serde_json::{json, Value};

use crate::common;
use common::{
    anfrage_json, benutzer_anlegen, einsatz_anlegen, login_cookie, rolle_setzen, setup_mit_state,
};

/// Merkt sich, was ankam, und antwortet nach Skript.
#[derive(Default)]
struct Doppel {
    gesehen: Mutex<Vec<(String, String, String)>>,
    fehler: Mutex<Option<AdapterFehler>>,
}

impl Formulierer for Doppel {
    fn formuliere<'a>(
        &'a self,
        kontext: &'a LiveKontext,
        anfrage: &'a Anfrage<'a>,
        anweisung: &'a str,
    ) -> BoxFuture<'a, Result<String, Fehlschlag>> {
        Box::pin(async move {
            self.gesehen.lock().unwrap().push((
                anfrage.abschnitt.to_string(),
                anfrage.facts.to_string(),
                format!(
                    "{} {}",
                    kontext.einstellung_text("modell").unwrap(),
                    anweisung
                ),
            ));
            match *self.fehler.lock().unwrap() {
                Some(f) => Err(Fehlschlag::new(f)),
                None => Ok("Drei Einheiten sind im Einsatz.".into()),
            }
        })
    }
}

struct Umgebung {
    app: axum::Router,
    admin: String,
    einsatz: i64,
    lid: i64,
    doppel: Arc<Doppel>,
}

const ADAPTER: &str = "/api/admin/adapter";

async fn umgebung(mit_anbindung: bool) -> Umgebung {
    let doppel = Arc::new(Doppel::default());
    let mut rahmen = Rahmen::new(
        Geheimnisspeicher::new(Some(GeheimnisSchluessel::generate())),
        Verzeichnis::new(vec![Arc::new(SprachmodellArt)]),
    );
    rahmen.sprachmodell = Weg(doppel.clone());
    let (app, _pool) = setup_mit_state(|s| s.adapter = rahmen).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    if mit_anbindung {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            ADAPTER,
            &admin,
            Some(&json!({
                "art": "sprachmodell",
                "name": "Modell",
                "intervall_s": 3600,
                "einstellungen": { "adresse": "https://llm.example.org/v1", "modell": "llama3" },
            })),
        )
        .await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, lb) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/situation-reports"),
        &admin,
        Some(&json!({ "vorlage": "lagebericht", "titel": "Lage" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{lb}");
    Umgebung {
        app,
        admin,
        einsatz,
        lid: lb["id"].as_i64().unwrap(),
        doppel,
    }
}

impl Umgebung {
    async fn verfuegbar(&self, cookie: &str) -> (StatusCode, Value) {
        anfrage_json(
            &self.app,
            "GET",
            &format!(
                "/api/incidents/{}/situation-reports/language-model",
                self.einsatz
            ),
            cookie,
            None,
        )
        .await
    }

    async fn draft(&self, cookie: &str, key: &str, facts: &str) -> (StatusCode, Value) {
        anfrage_json(
            &self.app,
            "POST",
            &format!(
                "/api/incidents/{}/situation-reports/{}/sections/{key}/draft",
                self.einsatz, self.lid
            ),
            cookie,
            Some(&json!({ "facts": facts })),
        )
        .await
    }
}

#[tokio::test]
async fn ohne_anbindung_kein_vorformulieren() {
    let u = umgebung(false).await;
    let (s, v) = u.verfuegbar(&u.admin).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v, json!({ "available": false }));
    assert_eq!(
        u.draft(&u.admin, "eigene_lage", "- 3 Einheiten").await.0,
        StatusCode::NOT_FOUND
    );
    assert!(u.doppel.gesehen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn mit_anbindung_kommt_der_text_und_nichts_wird_geschrieben() {
    let u = umgebung(true).await;
    assert_eq!(u.verfuegbar(&u.admin).await.1, json!({ "available": true }));
    let (s, v) = u.draft(&u.admin, "eigene_lage", "- 3 Einheiten").await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v, json!({ "text": "Drei Einheiten sind im Einsatz." }));
    let gesehen = u.doppel.gesehen.lock().unwrap().clone();
    assert_eq!(gesehen.len(), 1);
    assert_eq!(gesehen[0].0, "Eigene Lage");
    assert_eq!(gesehen[0].1, "- 3 Einheiten");
    assert!(gesehen[0].2.starts_with("llama3 "), "{}", gesehen[0].2);
    // Der Bericht bleibt, wie er war.
    let (_, lb) = anfrage_json(
        &u.app,
        "GET",
        &format!("/api/incidents/{}/situation-reports/{}", u.einsatz, u.lid),
        &u.admin,
        None,
    )
    .await;
    assert!(lb["abschnitte"]
        .as_array()
        .unwrap()
        .iter()
        .all(|a| a["text"] == "" && a.get("vorformuliert_at").is_none()));
}

#[tokio::test]
async fn nur_abschnitte_mit_quelle_und_nur_im_entwurf() {
    let u = umgebung(true).await;
    assert_eq!(
        u.draft(&u.admin, "auftrag", "x").await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        u.draft(&u.admin, "gibt_es_nicht", "x").await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    // Freigeben, dann ist es kein Entwurf mehr.
    let (s, v) = anfrage_json(
        &u.app,
        "PATCH",
        &format!("/api/incidents/{}/situation-reports/{}", u.einsatz, u.lid),
        &u.admin,
        Some(
            &json!({ "abschnitte": lifeline_hub::lagebericht::vorlage("lagebericht")
            .unwrap()
            .abschnitte
            .iter()
            .map(|a| json!({ "schluessel": a.schluessel, "text": "Text." }))
            .collect::<Vec<_>>() }),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let (s, v) = anfrage_json(
        &u.app,
        "POST",
        &format!(
            "/api/incidents/{}/situation-reports/{}/release",
            u.einsatz, u.lid
        ),
        &u.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        u.draft(&u.admin, "eigene_lage", "x").await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert!(u.doppel.gesehen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn faktenblatt_leer_oder_zu_gross_ist_400_ohne_ruf() {
    let u = umgebung(true).await;
    assert_eq!(
        u.draft(&u.admin, "eigene_lage", "  ").await.0,
        StatusCode::BAD_REQUEST
    );
    let gross = "x".repeat(8 * 1024 + 1);
    assert_eq!(
        u.draft(&u.admin, "eigene_lage", &gross).await.0,
        StatusCode::BAD_REQUEST
    );
    assert!(u.doppel.gesehen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn beobachter_darf_nicht_vorformulieren() {
    let u = umgebung(true).await;
    let beo = benutzer_anlegen(&u.app, &u.admin, "erika", "keine").await;
    rolle_setzen(&u.app, &u.admin, u.einsatz, beo, "beobachter").await;
    let erika = login_cookie(&u.app, "erika", "erikapw1").await;
    assert_eq!(u.verfuegbar(&erika).await.0, StatusCode::OK);
    assert_eq!(
        u.draft(&erika, "eigene_lage", "x").await.0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn fehler_des_modells_ist_502_mit_code() {
    let u = umgebung(true).await;
    *u.doppel.fehler.lock().unwrap() = Some(AdapterFehler::AntwortUngueltig);
    let (s, v) = u.draft(&u.admin, "eigene_lage", "x").await;
    assert_eq!(s, StatusCode::BAD_GATEWAY);
    assert!(v.to_string().contains("antwort_ungueltig"), "{v}");
}

#[tokio::test]
async fn angehaltene_anbindung_ist_nicht_verfuegbar() {
    let u = umgebung(true).await;
    let (_, liste) = anfrage_json(&u.app, "GET", ADAPTER, &u.admin, None).await;
    let id = liste["adapter"][0]["id"].as_str().unwrap().to_string();
    let (s, v) = anfrage_json(
        &u.app,
        "POST",
        &format!("{ADAPTER}/{id}/pause"),
        &u.admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    assert_eq!(
        u.verfuegbar(&u.admin).await.1,
        json!({ "available": false })
    );
    assert_eq!(
        u.draft(&u.admin, "eigene_lage", "x").await.0,
        StatusCode::CONFLICT
    );
}
