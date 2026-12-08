//! Externe laden ohne Konto in den Dokumenten-Eingang (LLH-2292, ADR-0170):
//! `GET` und `POST /api/external/v1/document-inbox` mit einem Code der QR-Anzeige.
//!
//! Eigenes Testprogramm, nicht im Bündel: die Tests erzeugen Fehlversuche je Quelle, und die
//! Sperrtabellen gelten prozessweit (`src/AGENTS.md`, „Integrationstests in Bündeln“). Jeder Test,
//! der eine Quelle setzt, nimmt seine eigene Adresse.

use std::convert::Infallible;

use axum::body::{to_bytes, Body, Bytes};
use axum::http::{header, HeaderMap, Request, StatusCode};
use lifeline_hub::app::{build_router_mit, RouterOptionen};
use serde_json::Value;
use tokio::sync::oneshot;
use tower::ServiceExt;

mod common;
use common::{
    anfrage, einsatz_anlegen, login_cookie, multipart_senden, setup_mit_optionen,
    system_etb_inhalte, test_state, MINI_JPEG,
};

const EXTERN: &str = "/api/external/v1/document-inbox";
const ABSENDER: &[(&str, &str)] = &[
    ("sender_name", "Max Polizist"),
    ("sender_unit", "PI Musterstadt"),
];

struct Welt {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    admin: String,
    einsatz: i64,
}

impl Welt {
    /// Router mit `--dokument-eingang-allow-http` (`oneshot` hat keine TLS-Verbindung).
    async fn neu() -> Self {
        let (app, pool) = setup_mit_optionen(RouterOptionen {
            dokument_eingang_allow_http: true,
            ..Default::default()
        })
        .await;
        let admin = login_cookie(&app, "admin", "startpw12").await;
        let einsatz = einsatz_anlegen(&app, &admin).await;
        Welt {
            app,
            pool,
            admin,
            einsatz,
        }
    }

    /// Öffnet eine QR-Anzeige und liefert `(anzeige_id, code)`.
    async fn anzeige(&self) -> (i64, String) {
        let (status, json) = anfrage(
            &self.app,
            "POST",
            &format!("/api/incidents/{}/document-inbox/displays", self.einsatz),
            &self.admin,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "{json:?}");
        (
            json["display_id"].as_i64().unwrap(),
            json["code"].as_str().unwrap().to_string(),
        )
    }

    async fn senden(
        &self,
        code: &str,
        quelle: Option<&str>,
        felder: &[(&str, &str)],
    ) -> (StatusCode, HeaderMap, Value) {
        let bearer = format!("Bearer {code}");
        multipart_senden(
            &self.app,
            EXTERN,
            &[("authorization", &bearer)],
            quelle,
            Some(("foto.jpg", MINI_JPEG)),
            felder,
        )
        .await
    }

    async fn pruefen(&self, code: &str) -> (StatusCode, HeaderMap) {
        let resp = self
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(EXTERN)
                    .header(header::AUTHORIZATION, format!("Bearer {code}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        (resp.status(), resp.headers().clone())
    }

    async fn eingaenge(&self) -> Vec<Value> {
        let (status, json) = anfrage(
            &self.app,
            "GET",
            &format!("/api/incidents/{}/document-inbox", self.einsatz),
            &self.admin,
            None,
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{json:?}");
        json["items"].as_array().cloned().unwrap()
    }

    async fn zahl(&self, sql: &str) -> i64 {
        sqlx::query_scalar(sqlx::AssertSqlSafe(sql.to_string()))
            .fetch_one(&self.pool)
            .await
            .unwrap()
    }

    async fn anzeige_post(&self, aid: i64, was: &str) -> StatusCode {
        anfrage(
            &self.app,
            "POST",
            &format!(
                "/api/incidents/{}/document-inbox/displays/{aid}/{was}",
                self.einsatz
            ),
            &self.admin,
            None,
        )
        .await
        .0
    }

    /// Setzt den Ablauf aller Codes in die Vergangenheit.
    async fn codes_ablaufen(&self) {
        sqlx::query("UPDATE dokument_eingang_code SET gueltig_bis = datetime('now', '-1 minute')")
            .execute(&self.pool)
            .await
            .unwrap();
    }
}

/// Ein Upload, dessen Body erst endet, wenn der Test es will: `gelesen` meldet, dass der Handler
/// den Body liest (der Code ist dann geprüft), `weiter` gibt den Rest frei.
struct GehaltenerUpload {
    gelesen: oneshot::Receiver<()>,
    weiter: oneshot::Sender<()>,
    antwort: tokio::task::JoinHandle<StatusCode>,
}

fn gehalten(app: &axum::Router, code: &str) -> GehaltenerUpload {
    let b = "LFHGEHALTEN";
    let mut kopf = String::new();
    for (name, wert) in ABSENDER {
        kopf.push_str(&format!(
            "--{b}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{wert}\r\n"
        ));
    }
    kopf.push_str(&format!(
        "--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"foto.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n"
    ));
    let mut rest = MINI_JPEG.to_vec();
    rest.extend_from_slice(format!("\r\n--{b}--\r\n").as_bytes());

    let (gelesen_tx, gelesen) = oneshot::channel();
    let (weiter, weiter_rx) = oneshot::channel::<()>();
    let teile = futures::stream::unfold(
        (0u8, Some(gelesen_tx), Some(weiter_rx), kopf, rest),
        |(schritt, mut gelesen_tx, mut weiter_rx, kopf, rest)| async move {
            match schritt {
                0 => Some((
                    Ok::<_, Infallible>(Bytes::from(kopf.clone())),
                    (1, gelesen_tx, weiter_rx, kopf, rest),
                )),
                1 => {
                    if let Some(tx) = gelesen_tx.take() {
                        let _ = tx.send(());
                    }
                    if let Some(rx) = weiter_rx.take() {
                        let _ = rx.await;
                    }
                    Some((
                        Ok(Bytes::from(rest.clone())),
                        (2, gelesen_tx, weiter_rx, kopf, rest),
                    ))
                }
                _ => None,
            }
        },
    );
    let req = Request::builder()
        .method("POST")
        .uri(EXTERN)
        .header(header::AUTHORIZATION, format!("Bearer {code}"))
        .header(
            header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={b}"),
        )
        .body(Body::from_stream(teile))
        .unwrap();
    let app = app.clone();
    let antwort = tokio::spawn(async move { app.oneshot(req).await.unwrap().status() });
    GehaltenerUpload {
        gelesen,
        weiter,
        antwort,
    }
}

// ---------- Annahme ----------

#[tokio::test]
async fn foto_landet_im_eingang_nicht_in_den_dokumenten() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    let (status, _) = w.pruefen(&code).await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let mut felder = ABSENDER.to_vec();
    felder.push(("note", "Foto vom Zugang Nord"));
    let (status, _, json) = w.senden(&code, None, &felder).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{json:?}");

    let items = w.eingaenge().await;
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["origin"], "external");
    assert_eq!(items[0]["sender_name"], "Max Polizist");
    assert_eq!(items[0]["sender_unit"], "PI Musterstadt");
    assert_eq!(items[0]["note"], "Foto vom Zugang Nord");
    assert_eq!(items[0]["status"], "open");
    // Das Konto hinter dem Upload ist die Person, die die Anzeige geöffnet hat.
    let admin_id: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&w.pool)
        .await
        .unwrap();
    assert_eq!(items[0]["filed_by_id"], admin_id);

    let (_, dokumente) = anfrage(
        &w.app,
        "GET",
        &format!("/api/incidents/{}/documents", w.einsatz),
        &w.admin,
        None,
    )
    .await;
    assert_eq!(dokumente.as_array().unwrap().len(), 0);

    let geoeffnet: i64 = sqlx::query_scalar(
        "SELECT lfd_nr FROM etb_eintrag WHERE inhalt = 'QR-Eingang für Externe geöffnet'",
    )
    .fetch_one(&w.pool)
    .await
    .unwrap();
    let inhalte = system_etb_inhalte(&w.app, &w.admin, w.einsatz).await;
    let erwartet =
        format!("Dokument von extern in den Eingang gelegt (QR-Anzeige ETB {geoeffnet})");
    assert!(inhalte.contains(&erwartet), "{inhalte:?}");
    assert!(
        inhalte.iter().all(|i| !i.contains("Polizist")
            && !i.contains("PI Musterstadt")
            && !i.contains("foto")),
        "{inhalte:?}"
    );
}

#[tokio::test]
async fn antwort_ohne_daten_und_no_store() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    let (status, kopf) = w.pruefen(&code).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(kopf[header::CACHE_CONTROL], "no-store");
    let resp = w
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(EXTERN)
                .header(header::AUTHORIZATION, format!("Bearer {code}"))
                .header(
                    header::CONTENT_TYPE,
                    "multipart/form-data; boundary=X",
                )
                .body(Body::from(format!(
                    "--X\r\nContent-Disposition: form-data; name=\"sender_name\"\r\n\r\nA\r\n\
                     --X\r\nContent-Disposition: form-data; name=\"sender_unit\"\r\n\r\nB\r\n\
                     --X\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.pdf\"\r\n\r\n%PDF-1.4 x\r\n\
                     --X--\r\n"
                )))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::NO_CONTENT);
    assert_eq!(resp.headers()[header::CACHE_CONTROL], "no-store");
    let body = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
    assert!(body.is_empty());
}

#[tokio::test]
async fn name_und_stelle_pflicht_und_grenzen() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    let lang = "x".repeat(81);
    let hinweis = "x".repeat(501);
    for felder in [
        vec![("sender_unit", "PI Musterstadt")],
        vec![("sender_name", "Max Polizist")],
        vec![("sender_name", " "), ("sender_unit", "PI Musterstadt")],
        vec![
            ("sender_name", lang.as_str()),
            ("sender_unit", "PI Musterstadt"),
        ],
        vec![
            ("sender_name", "Max Polizist"),
            ("sender_unit", lang.as_str()),
        ],
        vec![
            ("sender_name", "Max Polizist"),
            ("sender_unit", "PI Musterstadt"),
            ("note", hinweis.as_str()),
        ],
    ] {
        let (status, _, json) = w.senden(&code, None, &felder).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{felder:?}: {json:?}");
    }
    let genau = "x".repeat(80);
    let (status, _, json) = w
        .senden(
            &code,
            None,
            &[
                ("sender_name", genau.as_str()),
                ("sender_unit", genau.as_str()),
            ],
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{json:?}");
    assert_eq!(w.zahl("SELECT COUNT(*) FROM dokument_eingang").await, 1);
}

// ---------- Gültigkeit ----------

#[tokio::test]
async fn abgelaufener_code_nimmt_nichts_an() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    w.codes_ablaufen().await;
    assert_eq!(w.pruefen(&code).await.0, StatusCode::UNAUTHORIZED);
    let (status, _, _) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(w.zahl("SELECT COUNT(*) FROM dokument_eingang").await, 0);
}

#[tokio::test]
async fn gesperrter_und_geschlossener_code() {
    let w = Welt::neu().await;
    let (aid, code) = w.anzeige().await;
    assert_eq!(w.anzeige_post(aid, "close").await, StatusCode::NO_CONTENT);
    // Geschlossen: der letzte Code gilt bis zu seinem Ablauf.
    let (status, _, json) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{json:?}");
    // Gesperrt: sofort nichts mehr.
    assert_eq!(w.anzeige_post(aid, "lock").await, StatusCode::NO_CONTENT);
    let (status, _, _) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(w.pruefen(&code).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(w.zahl("SELECT COUNT(*) FROM dokument_eingang").await, 1);
}

#[tokio::test]
async fn abgeschlossener_einsatz_und_spiegel_nehmen_nichts_an() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    // Spiegel: die Bedingung schließt ihn aus, auch ohne Sperre der Anzeige.
    let mut tx = w.pool.begin().await.unwrap();
    sqlx::query("INSERT INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES (?1, 'x/' || ?1)")
        .bind(w.einsatz)
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(w.pruefen(&code).await.0, StatusCode::UNAUTHORIZED);

    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    let (status, _) = anfrage(
        &w.app,
        "POST",
        &format!("/api/incidents/{}/close", w.einsatz),
        &w.admin,
        None,
    )
    .await;
    assert!(status.is_success(), "{status}");
    assert_eq!(w.pruefen(&code).await.0, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn upload_vor_ablauf_wird_fertig_angenommen() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    let upload = gehalten(&w.app, &code);
    upload.gelesen.await.unwrap();
    w.codes_ablaufen().await;
    upload.weiter.send(()).unwrap();
    assert_eq!(upload.antwort.await.unwrap(), StatusCode::NO_CONTENT);
    assert_eq!(w.zahl("SELECT COUNT(*) FROM dokument_eingang").await, 1);
    // Ein neuer Upload über denselben Code beginnt nach dem Ablauf und scheitert.
    let (status, _, _) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn sperren_waehrend_des_uploads_nimmt_ihn_nicht_mehr_an() {
    let w = Welt::neu().await;
    let (aid, code) = w.anzeige().await;
    let upload = gehalten(&w.app, &code);
    upload.gelesen.await.unwrap();
    // „Sperren“ heißt sofort: auch ein Upload, dessen Code schon geprüft ist, kommt nicht an.
    assert_eq!(w.anzeige_post(aid, "lock").await, StatusCode::NO_CONTENT);
    upload.weiter.send(()).unwrap();
    assert_eq!(upload.antwort.await.unwrap(), StatusCode::UNAUTHORIZED);
    assert_eq!(w.zahl("SELECT COUNT(*) FROM dokument_eingang").await, 0);
    assert_eq!(w.zahl("SELECT uploads FROM dokument_eingang_code").await, 0);
}

#[tokio::test]
async fn einsatz_abgeschlossen_waehrend_des_uploads_nimmt_ihn_nicht_mehr_an() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    let upload = gehalten(&w.app, &code);
    upload.gelesen.await.unwrap();
    let (status, _) = anfrage(
        &w.app,
        "POST",
        &format!("/api/incidents/{}/close", w.einsatz),
        &w.admin,
        None,
    )
    .await;
    assert!(status.is_success(), "{status}");
    upload.weiter.send(()).unwrap();
    assert_eq!(upload.antwort.await.unwrap(), StatusCode::UNAUTHORIZED);
    assert_eq!(w.zahl("SELECT COUNT(*) FROM dokument_eingang").await, 0);
}

#[tokio::test]
async fn zwanzig_dateien_je_code_und_abgelehnte_zaehlen_nicht() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    sqlx::query("UPDATE dokument_eingang_code SET uploads = 19")
        .execute(&w.pool)
        .await
        .unwrap();
    // Abgelehnt (Name fehlt): zählt nicht.
    let (status, _, _) = w
        .senden(&code, None, &[("sender_unit", "PI Musterstadt")])
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(
        w.zahl("SELECT uploads FROM dokument_eingang_code").await,
        19
    );
    let (status, _, json) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{json:?}");
    assert_eq!(
        w.zahl("SELECT uploads FROM dokument_eingang_code").await,
        20
    );
    let (status, _, _) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(w.zahl("SELECT COUNT(*) FROM dokument_eingang").await, 1);
}

#[tokio::test]
async fn drei_gleichzeitige_uploads_eines_codes_dritter_429() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    let erster = gehalten(&w.app, &code);
    let zweiter = gehalten(&w.app, &code);
    erster.gelesen.await.unwrap();
    zweiter.gelesen.await.unwrap();
    let (status, kopf, json) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{json:?}");
    assert!(kopf.contains_key(header::RETRY_AFTER));
    erster.weiter.send(()).unwrap();
    zweiter.weiter.send(()).unwrap();
    assert_eq!(erster.antwort.await.unwrap(), StatusCode::NO_CONTENT);
    assert_eq!(zweiter.antwort.await.unwrap(), StatusCode::NO_CONTENT);
    // Danach ist wieder Platz.
    let (status, _, _) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

// ---------- Transport und Missbrauch ----------

#[tokio::test]
async fn ohne_tls_403_mit_schalter_204() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    // Dieselbe Datenbank hinter einem Router ohne Schalter und ohne TLS.
    let ohne = build_router_mit(
        test_state(&w.pool, &lifeline_hub::live::LiveHub::new()),
        RouterOptionen::default(),
    );
    let (status, _, json) = multipart_senden(
        &ohne,
        EXTERN,
        &[("authorization", &format!("Bearer {code}"))],
        None,
        Some(("foto.jpg", MINI_JPEG)),
        ABSENDER,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{json:?}");
    let (status, _, _) = w.senden(&code, None, ABSENDER).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
}

#[tokio::test]
async fn unbekannter_code_zaehlt_als_fehlversuch_bekannter_nicht() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    let (_, abgelaufen) = w.anzeige().await;
    sqlx::query(
        "UPDATE dokument_eingang_code SET gueltig_bis = datetime('now', '-1 minute') WHERE hash = ?",
    )
    .bind(lifeline_hub::dokument::eingang::hash(&abgelaufen))
    .execute(&w.pool)
    .await
    .unwrap();

    // Ein bekannter, abgelaufener Code sperrt die Quelle nicht, auch oft nicht.
    let quelle = "198.51.100.71:5000";
    for _ in 0..12 {
        let (status, _, _) = w.senden(&abgelaufen, Some(quelle), ABSENDER).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    let (status, _, json) = w.senden(&code, Some(quelle), ABSENDER).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{json:?}");

    // Zehn erfundene sperren sie für alles ohne gültigen Code; ein gültiger kommt weiter durch,
    // sonst sperrte Unfug vor dem Bildschirm die Handys hinter demselben NAT aus.
    let quelle = "198.51.100.72:5000";
    for _ in 0..10 {
        let erfunden = lifeline_hub::dokument::eingang::neuer_code();
        let (status, _, _) = w.senden(&erfunden, Some(quelle), ABSENDER).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    let erfunden = lifeline_hub::dokument::eingang::neuer_code();
    let (status, _, _) = w.senden(&erfunden, Some(quelle), ABSENDER).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    let (status, _, _) = w.senden(&abgelaufen, Some(quelle), ABSENDER).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    let (status, _, json) = w.senden(&code, Some(quelle), ABSENDER).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{json:?}");
    // Die Anmeldung von Menschen bleibt von dieser Adresse möglich.
    let ip = quelle.parse::<std::net::SocketAddr>().unwrap().ip();
    assert!(!lifeline_hub::auth::rate_limit::ist_gesperrt(ip));
}

#[tokio::test]
async fn code_oeffnet_nichts_anderes() {
    let w = Welt::neu().await;
    let (_, code) = w.anzeige().await;
    for uri in [
        format!("/api/incidents/{}/documents", w.einsatz),
        format!("/api/incidents/{}/document-inbox", w.einsatz),
        format!("/api/incidents/{}", w.einsatz),
    ] {
        let resp = w
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(&uri)
                    .header(header::AUTHORIZATION, format!("Bearer {code}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED, "{uri}");
    }
    // Und eine Sitzung öffnet die externe Route nicht.
    let (status, _) = anfrage(&w.app, "GET", EXTERN, &w.admin, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}
