//! Callback des Threema Gateways (LLH-2159): Zustell- und Lesebestätigungen setzen einen
//! Threema-Versand auf `zugestellt` bzw. merken „gelesen“. Der Test spielt das Gateway: er
//! verschlüsselt als Telefon des Empfängers und signiert mit dem API-Secret.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use crypto_box::aead::generic_array::GenericArray;
use crypto_box::aead::Aead;
use crypto_box::{PublicKey, SalsaBox, SecretKey};
use hmac::{Hmac, KeyInit, Mac};
use lifeline_hub::adapter::threema::krypto::{
    hex_encode, oeffentlicher_schluessel, PrivaterSchluessel,
};
use serde_json::json;
use sha2::Sha256;
use sqlx::SqlitePool;
use tower::ServiceExt;

use crate::adapter_testart;
use crate::common::{anfrage_json, einsatz_anlegen_mit, login_cookie, setup_mit_state};

const SECRET: &str = "geheim";
const GATEWAY: &str = "*LAGE123";
const EMPFAENGER: &str = "ECHOECHO";
const NACHRICHT: &str = "0a1b2c3d4e5f6071";
/// Privater Schlüssel der Anbindung bzw. des Telefons.
const HUB: [u8; 32] = [0x11; 32];
const TELEFON: [u8; 32] = [0x22; 32];

struct Welt {
    app: axum::Router,
    pool: SqlitePool,
    adapter_id: String,
    versand_id: String,
}

fn oeffentlich(p: [u8; 32]) -> [u8; 32] {
    oeffentlicher_schluessel(&PrivaterSchluessel::from_bytes(p))
}

/// Anbindung mit Secret und privatem Schlüssel, ein übergebener Threema-Versand an
/// `EMPFAENGER` mit Teil 0 = `NACHRICHT`, der Schlüssel des Empfängers gemerkt.
async fn welt() -> Welt {
    let (app, pool) = setup_mit_state(|s| s.adapter = adapter_testart::rahmen_threema()).await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let (s, a) = anfrage_json(
        &app,
        "POST",
        "/api/admin/adapter",
        &admin,
        Some(&json!({ "art": "threema", "name": "Threema", "einstellungen": { "gateway_id": GATEWAY } })),
    )
    .await;
    assert!(s.is_success(), "{s}: {a}");
    let adapter_id = a["id"].as_str().unwrap().to_string();
    for (platz, wert) in [
        ("secret", SECRET.to_string()),
        ("privater_schluessel", hex_encode(&HUB)),
    ] {
        let (s, _) = anfrage_json(
            &app,
            "PUT",
            &format!("/api/admin/adapter/{adapter_id}/secrets/{platz}"),
            &admin,
            Some(&json!({ "wert": wert })),
        )
        .await;
        assert!(s.is_success(), "{platz}: {s}");
    }
    let einsatz = einsatz_anlegen_mit(&app, &admin, "Hochwasser").await;
    let org_id: i64 = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
    let versand_id = versand(&pool, org_id, einsatz, "c1", NACHRICHT).await;
    sqlx::query(
        "INSERT INTO org_threema_schluessel (org_id, threema_id, public_key, gemerkt_at) \
         VALUES (?, ?, ?, '2026-12-10T10:00:00Z')",
    )
    .bind(org_id)
    .bind(EMPFAENGER)
    .bind(hex_encode(&oeffentlich(TELEFON)))
    .execute(&pool)
    .await
    .unwrap();
    Welt {
        app,
        pool,
        adapter_id,
        versand_id,
    }
}

async fn versand(
    pool: &SqlitePool,
    org_id: i64,
    einsatz: i64,
    client: &str,
    event_id: &str,
) -> String {
    let id = uuid::Uuid::new_v4().to_string();
    let benutzer: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE org_id = ? LIMIT 1")
        .bind(org_id)
        .fetch_one(pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO ausgang (id, org_id, einsatz_id, client_id, quelle_art, quelle_id, kanal, \
             stelle_bezeichnung, adresse, betreff, inhalt, zustand, uebergeben_at, \
             erstellt_von_id, erstellt_at) \
         VALUES (?, ?, ?, ?, 'lagebericht', 1, 'threema', 'ILS', ?, 'Lage', 'Text', 'uebergeben', \
             '2026-12-10T10:00:00Z', ?, '2026-12-10T10:00:00Z')",
    )
    .bind(&id)
    .bind(org_id)
    .bind(einsatz)
    .bind(client)
    .bind(EMPFAENGER)
    .bind(benutzer)
    .execute(pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO ausgang_teil (versand_id, teil, event_id, gesendet_at) \
         VALUES (?, 0, ?, '2026-12-10T10:00:00Z')",
    )
    .bind(&id)
    .bind(event_id)
    .execute(pool)
    .await
    .unwrap();
    id
}

/// Klartext einer Zustellbestätigung mit Padding.
fn bestaetigung(status: u8, ids: &[&str]) -> Vec<u8> {
    let mut k = vec![0x80, status];
    for id in ids {
        k.extend(lifeline_hub::adapter::threema::krypto::hex_decode(id).unwrap());
    }
    k.extend([3u8; 3]);
    k
}

/// Das Formular, wie das Gateway es schickt: verschlüsselt vom Telefon `von` an den Hub,
/// signiert mit `secret`.
fn formular(klar: &[u8], von: &str, secret: &str) -> String {
    formular_an(klar, von, GATEWAY, secret)
}

/// Wie [`formular`], an die Gateway-ID `to`, mit passender MAC.
fn formular_an(klar: &[u8], von: &str, to: &str, secret: &str) -> String {
    let nonce = [5u8; 24];
    let kiste = SalsaBox::new(
        &PublicKey::from(oeffentlich(HUB)),
        &SecretKey::from(TELEFON),
    );
    let box_ = hex_encode(
        &kiste
            .encrypt(GenericArray::from_slice(&nonce), klar)
            .unwrap(),
    );
    let nonce = hex_encode(&nonce);
    let (message_id, date) = ("1122334455667788", "1765370000");
    let mut m = <Hmac<Sha256> as KeyInit>::new_from_slice(secret.as_bytes()).unwrap();
    m.update(
        [von, to, message_id, date, &nonce, &box_]
            .concat()
            .as_bytes(),
    );
    let mac = hex_encode(&m.finalize().into_bytes());
    form_urlencoded::Serializer::new(String::new())
        .extend_pairs([
            ("from", von),
            ("to", to),
            ("messageId", message_id),
            ("date", date),
            ("nonce", &nonce),
            ("box", &box_),
            ("mac", &mac),
            ("nickname", "Echo"),
        ])
        .finish()
}

/// Wie das Gateway: ohne Cookie, ohne `Origin`, ohne Fetch Metadata.
async fn senden(w: &Welt, adapter_id: &str, body: String) -> StatusCode {
    let req = Request::builder()
        .method("POST")
        .uri(format!("/api/integrations/{adapter_id}/threema-callback"))
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(Body::from(body))
        .unwrap();
    w.app.clone().oneshot(req).await.unwrap().status()
}

async fn zustand(w: &Welt) -> (String, Option<String>, Option<String>) {
    sqlx::query_as("SELECT zustand, zugestellt_at, gelesen_at FROM ausgang WHERE id = ?")
        .bind(&w.versand_id)
        .fetch_one(&w.pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn gueltige_bestaetigung_setzt_zugestellt() {
    let w = welt().await;
    let s = senden(
        &w,
        &w.adapter_id,
        formular(&bestaetigung(1, &[NACHRICHT]), EMPFAENGER, SECRET),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (z, zugestellt, gelesen) = zustand(&w).await;
    assert_eq!(z, "zugestellt");
    assert!(zugestellt.is_some());
    assert_eq!(gelesen, None);
}

#[tokio::test]
async fn lesebestaetigung_setzt_gelesen() {
    let w = welt().await;
    let s = senden(
        &w,
        &w.adapter_id,
        formular(&bestaetigung(2, &[NACHRICHT]), EMPFAENGER, SECRET),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let (z, _, gelesen) = zustand(&w).await;
    assert_eq!(z, "zugestellt");
    assert!(gelesen.is_some());
}

#[tokio::test]
async fn falsche_mac_ist_401_und_aendert_nichts() {
    let w = welt().await;
    let s = senden(
        &w,
        &w.adapter_id,
        formular(&bestaetigung(1, &[NACHRICHT]), EMPFAENGER, "anders"),
    )
    .await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    assert_eq!(zustand(&w).await.0, "uebergeben");
}

/// ADR-0177: die MAC vor dem Entschlüsseln. Ein unlesbares `box` mit falscher MAC ist 401; wer
/// zuerst entschlüsselte, antwortete 400 und verriete, dass er es versucht hat.
#[tokio::test]
async fn falsche_mac_wird_vor_dem_entschluesseln_abgewiesen() {
    let w = welt().await;
    let body = formular(&bestaetigung(1, &[NACHRICHT]), EMPFAENGER, "anders");
    let kaputt: String = body
        .split('&')
        .map(|p| {
            if p.starts_with("box=") {
                format!("box={}", "00".repeat(40))
            } else {
                p.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("&");
    assert_eq!(
        senden(&w, &w.adapter_id, kaputt).await,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn fremde_gateway_id_in_to_ist_401() {
    let w = welt().await;
    // Die MAC stimmt (richtiges Secret), aber die Nachricht ging an eine andere Gateway-ID.
    let body = formular_an(
        &bestaetigung(1, &[NACHRICHT]),
        EMPFAENGER,
        "*ANDERS1",
        SECRET,
    );
    assert_eq!(
        senden(&w, &w.adapter_id, body).await,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(zustand(&w).await.0, "uebergeben");
}

#[tokio::test]
async fn unbekannte_anbindung_ist_404() {
    let w = welt().await;
    let s = senden(
        &w,
        "gibt-es-nicht",
        formular(&bestaetigung(1, &[NACHRICHT]), EMPFAENGER, SECRET),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn absender_ohne_gemerkten_schluessel_ist_404() {
    let w = welt().await;
    let s = senden(
        &w,
        &w.adapter_id,
        formular(&bestaetigung(1, &[NACHRICHT]), "ANDERE01", SECRET),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(zustand(&w).await.0, "uebergeben");
}

#[tokio::test]
async fn unbekannte_nachrichten_id_ist_404() {
    let w = welt().await;
    let s = senden(
        &w,
        &w.adapter_id,
        formular(&bestaetigung(1, &["ffffffffffffffff"]), EMPFAENGER, SECRET),
    )
    .await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(zustand(&w).await.0, "uebergeben");
}

#[tokio::test]
async fn textnachricht_ist_200_ohne_wirkung() {
    let w = welt().await;
    let mut klar = vec![0x01];
    klar.extend(b"Danke, angekommen");
    klar.extend([2u8; 2]);
    let s = senden(&w, &w.adapter_id, formular(&klar, EMPFAENGER, SECRET)).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(zustand(&w).await.0, "uebergeben");
}

#[tokio::test]
async fn fehlendes_feld_ist_400() {
    let w = welt().await;
    let body = formular(&bestaetigung(1, &[NACHRICHT]), EMPFAENGER, SECRET);
    let ohne_mac: String = body
        .split('&')
        .filter(|p| !p.starts_with("mac="))
        .collect::<Vec<_>>()
        .join("&");
    assert_eq!(
        senden(&w, &w.adapter_id, ohne_mac).await,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn zweimal_dieselbe_bestaetigung_ist_200() {
    let w = welt().await;
    let body = formular(&bestaetigung(1, &[NACHRICHT]), EMPFAENGER, SECRET);
    assert_eq!(
        senden(&w, &w.adapter_id, body.clone()).await,
        StatusCode::OK
    );
    let vorher = zustand(&w).await;
    assert_eq!(senden(&w, &w.adapter_id, body).await, StatusCode::OK);
    assert_eq!(zustand(&w).await, vorher);
}

#[tokio::test]
async fn versand_einer_anderen_org_bleibt_unberuehrt() {
    let w = welt().await;
    // Ein Versand derselben Nachrichten-ID an denselben Empfänger, aber in einer zweiten Org.
    let org: i64 =
        sqlx::query_scalar("INSERT INTO organisation (name) VALUES ('Zweite') RETURNING id")
            .fetch_one(&w.pool)
            .await
            .unwrap();
    sqlx::query("INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) VALUES (?, 'B', 'b2', 'x')")
        .bind(org)
        .execute(&w.pool)
        .await
        .unwrap();
    let einsatz: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz (org_id, bezeichnung) VALUES (?, 'Fremd') RETURNING id",
    )
    .bind(org)
    .fetch_one(&w.pool)
    .await
    .unwrap();
    let fremd = versand(&w.pool, org, einsatz, "f1", NACHRICHT).await;
    let s = senden(
        &w,
        &w.adapter_id,
        formular(&bestaetigung(1, &[NACHRICHT]), EMPFAENGER, SECRET),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let z: String = sqlx::query_scalar("SELECT zustand FROM ausgang WHERE id = ?")
        .bind(&fremd)
        .fetch_one(&w.pool)
        .await
        .unwrap();
    assert_eq!(z, "uebergeben");
}
