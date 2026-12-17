//! LLH-2397 (ADR-0180): Unter TLS heißt das Sitzungs-Cookie `__Host-lifeline_sid`. Ohne TLS bleibt
//! `lifeline_sid`. Ein Cookie ohne Präfix gilt unter TLS als keins (Cookie Tossing einer
//! Nachbar-Subdomain), außer eine Sitzung von vor dem Update kommt im Übergang
//! (`auth::cookie_uebergang`, Migration 0460).
//!
//! TLS heißt hier `X-Forwarded-Proto: https` wie hinter Traefik (`SichererTransport`).

use axum::body::Body;
use axum::http::{header, HeaderValue, Request, StatusCode};
use tower::ServiceExt;

use crate::common;
use common::setup_mit_pool;

const ALT: &str = "lifeline_sid";
const NEU: &str = "__Host-lifeline_sid";

/// Anmelden als Seed-Admin; liefert den Token und die `Set-Cookie`-Zeile des Sitzungs-Cookies.
async fn anmelden(app: &axum::Router, tls: bool, cookie: Option<&str>) -> (String, String) {
    let mut req = Request::builder()
        .method("POST")
        .uri("/api/auth/login")
        .header(header::CONTENT_TYPE, "application/json");
    if tls {
        req = req.header("x-forwarded-proto", "https");
    }
    if let Some(c) = cookie {
        req = req.header(header::COOKIE, c);
    }
    let resp = app
        .clone()
        .oneshot(
            req.body(Body::from(
                r#"{"benutzername":"admin","passwort":"startpw12"}"#,
            ))
            .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let zeilen = set_cookies(&resp);
    let name = if tls { NEU } else { ALT };
    let gleichnamig = zeilen
        .iter()
        .filter(|z| z.starts_with(&format!("{name}=")))
        .count();
    assert_eq!(gleichnamig, 1, "genau ein Sitzungs-Cookie: {zeilen:?}");
    let zeile = zeilen
        .iter()
        .find(|z| z.starts_with(&format!("{name}=")))
        .unwrap_or_else(|| panic!("Set-Cookie {name} erwartet: {zeilen:?}"))
        .clone();
    let token = zeile
        .split(';')
        .next()
        .unwrap()
        .split_once('=')
        .unwrap()
        .1
        .to_string();
    (token, zeile)
}

fn set_cookies(resp: &axum::response::Response) -> Vec<String> {
    resp.headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .map(|v| v.to_str().unwrap().to_string())
        .collect()
}

/// `GET /api/auth/me` mit einem rohen `Cookie`-Kopf; liefert Status und `Set-Cookie`-Zeilen.
async fn me(app: &axum::Router, tls: bool, cookie: HeaderValue) -> (StatusCode, Vec<String>) {
    let mut req = Request::builder()
        .uri("/api/auth/me")
        .header(header::COOKIE, cookie);
    if tls {
        req = req.header("x-forwarded-proto", "https");
    }
    let resp = app
        .clone()
        .oneshot(req.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let zeilen = set_cookies(&resp);
    (resp.status(), zeilen)
}

fn kopf(s: &str) -> HeaderValue {
    HeaderValue::from_str(s).unwrap()
}

/// Simuliert Migration 0460 für eine Sitzung: sie stammt von vor dem Update.
async fn als_bestand(pool: &sqlx::SqlitePool, token: &str) {
    sqlx::query("UPDATE session SET alter_name_bis = '9999-12-31 23:59:59' WHERE token_hash = ?")
        .bind(lifeline_hub::auth::session::hash_token(token))
        .execute(pool)
        .await
        .unwrap();
}

async fn alter_name_bis(pool: &sqlx::SqlitePool, token: &str) -> Option<String> {
    sqlx::query_scalar("SELECT alter_name_bis FROM session WHERE token_hash = ?")
        .bind(lifeline_hub::auth::session::hash_token(token))
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Akzeptanz: unter TLS trägt das Sitzungs-Cookie das Präfix, mit allem, was der Browser dafür
/// verlangt (`Secure`, `Path=/`, kein `Domain`). Ohne TLS bleibt der alte Name.
#[tokio::test]
async fn login_setzt_unter_tls_host_cookie_ohne_tls_das_alte() {
    let (app, _pool) = setup_mit_pool().await;
    let (_, zeile) = anmelden(&app, true, None).await;
    let klein = zeile.to_lowercase();
    assert!(klein.contains("; secure"), "{zeile}");
    assert!(klein.contains("; path=/"), "{zeile}");
    assert!(klein.contains("; httponly"), "{zeile}");
    assert!(!klein.contains("domain="), "{zeile}");

    let (_, zeile) = anmelden(&app, false, None).await;
    assert!(zeile.starts_with("lifeline_sid="), "{zeile}");
    assert!(!zeile.to_lowercase().contains("; secure"), "{zeile}");
}

/// Akzeptanz: ein gleichnamiges Cookie ohne Präfix (so setzt es eine Nachbar-Subdomain) nimmt der
/// Server unter TLS nicht an, auch nicht mit dem Token einer gültigen neuen Sitzung. Ohne TLS gilt
/// umgekehrt nur der alte Name.
#[tokio::test]
async fn unter_tls_zaehlt_nur_der_name_mit_praefix() {
    let (app, _pool) = setup_mit_pool().await;
    let (token, _) = anmelden(&app, true, None).await;

    let (status, _) = me(&app, true, kopf(&format!("{NEU}={token}"))).await;
    assert_eq!(status, StatusCode::OK);
    let (status, zeilen) = me(&app, true, kopf(&format!("{ALT}={token}"))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(
        zeilen.is_empty(),
        "neue Sitzung wird nicht umgeschrieben: {zeilen:?}"
    );

    let (token, _) = anmelden(&app, false, None).await;
    let (status, _) = me(&app, false, kopf(&format!("{ALT}={token}"))).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = me(&app, false, kopf(&format!("{NEU}={token}"))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

/// Cookie Tossing: der Browser schickt neben dem eigenen `__Host-`-Cookie ein zugeworfenes
/// `lifeline_sid` mit (einer anderen, gültigen Sitzung). Es gilt die eigene Sitzung.
#[tokio::test]
async fn zugeworfenes_altes_cookie_neben_dem_eigenen_bleibt_wirkungslos() {
    let (app, pool) = setup_mit_pool().await;
    let (eigen, _) = anmelden(&app, true, None).await;
    let (fremd, _) = anmelden(&app, false, None).await;
    als_bestand(&pool, &fremd).await;
    for reihenfolge in [
        format!("{ALT}={fremd}; {NEU}={eigen}"),
        format!("{NEU}={eigen}; {ALT}={fremd}"),
    ] {
        let (status, zeilen) = me(&app, true, kopf(&reihenfolge)).await;
        assert_eq!(status, StatusCode::OK, "{reihenfolge}");
        assert!(zeilen.is_empty(), "nichts umgeschrieben: {zeilen:?}");
    }
    // Die zugeworfene Bestandssitzung wurde nicht angefasst.
    assert_eq!(
        alter_name_bis(&pool, &fremd).await.as_deref(),
        Some("9999-12-31 23:59:59")
    );
}

/// Umgehung aus „Cookie Chaos“ (PortSwigger): ein Name mit Unicode-Leerzeichen vor `__Host-`
/// darf der Browser mit `Domain` setzen. Der Server liest ihn nicht als `__Host-lifeline_sid`.
#[tokio::test]
async fn unicode_leerzeichen_vor_dem_praefix_gilt_nicht() {
    let (app, _pool) = setup_mit_pool().await;
    let (token, _) = anmelden(&app, true, None).await;
    for vorsatz in ["\u{2000}", "\u{00a0}", "\u{3000}"] {
        let roh = format!("{vorsatz}{NEU}={token}");
        let (status, _) = me(&app, true, HeaderValue::from_bytes(roh.as_bytes()).unwrap()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{vorsatz:?}");
    }
}

/// LLH-2590: Eine Nachbar-Subdomain wirft ein Cookie mit Nicht-ASCII im Namen oder Wert zu. Früher
/// verwarf `axum_extra` damit den ganzen `Cookie`-Kopf und die Person war abgemeldet. Jetzt
/// verliert nur das kaputte Paar sich selbst, vor wie hinter dem Sitzungs-Cookie, mit und ohne TLS.
#[tokio::test]
async fn zugeworfenes_nicht_ascii_cookie_meldet_niemanden_ab() {
    let (app, _pool) = setup_mit_pool().await;
    for tls in [true, false] {
        let (token, _) = anmelden(&app, tls, None).await;
        let name = if tls { NEU } else { ALT };
        for roh in [
            format!("zugeworfen=a\u{2000}b; {name}={token}"),
            format!("{name}={token}; zugeworfen=\u{00a0}"),
            format!("gr\u{00fc}\u{00df}e=1; {name}={token}; \u{3000}x=2"),
        ] {
            let (status, _) = me(&app, tls, HeaderValue::from_bytes(roh.as_bytes()).unwrap()).await;
            assert_eq!(status, StatusCode::OK, "tls={tls} {roh:?}");
        }
    }
}

/// LLH-2590: Auch Routen, die den `CookieJar` selbst ziehen, lesen den gesäuberten Kopf. Abmelden
/// mit zugeworfenem Nicht-ASCII-Cookie beendet die Sitzung wirklich.
#[tokio::test]
async fn abmelden_trotz_nicht_ascii_cookie_beendet_die_sitzung() {
    let (app, _pool) = setup_mit_pool().await;
    let (token, _) = anmelden(&app, true, None).await;
    let roh = format!("zugeworfen=\u{2000}; {NEU}={token}");
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/logout")
                .header("x-forwarded-proto", "https")
                .header(
                    header::COOKIE,
                    HeaderValue::from_bytes(roh.as_bytes()).unwrap(),
                )
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(resp.status().is_success(), "{}", resp.status());
    let geraeumt = set_cookies(&resp)
        .iter()
        .any(|z| z.starts_with(&format!("{NEU}=;")));
    assert!(
        geraeumt,
        "Sitzungs-Cookie geräumt: {:?}",
        set_cookies(&resp)
    );
    let (status, _) = me(&app, true, kopf(&format!("{NEU}={token}"))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

/// Übergang (Variante A): eine Sitzung von vor dem Update kommt unter TLS mit dem alten Namen,
/// geht durch und bekommt dieselbe Sitzung als `__Host-` zurück; das alte Cookie wird gelöscht.
/// Parallele Anfragen gehen im Fenster noch durch, danach zählt nur der neue Name.
#[tokio::test]
async fn bestandssitzung_wird_einmal_umgeschrieben() {
    let (app, pool) = setup_mit_pool().await;
    let (token, _) = anmelden(&app, false, None).await;
    als_bestand(&pool, &token).await;

    let (status, zeilen) = me(&app, true, kopf(&format!("{ALT}={token}"))).await;
    assert_eq!(status, StatusCode::OK);
    let neu = zeilen
        .iter()
        .find(|z| z.starts_with(&format!("{NEU}={token};")))
        .unwrap_or_else(|| panic!("neues Cookie mit demselben Token erwartet: {zeilen:?}"));
    let klein = neu.to_lowercase();
    assert!(
        klein.contains("; secure") && klein.contains("; path=/"),
        "{neu}"
    );
    assert!(!klein.contains("domain="), "{neu}");
    assert!(klein.contains("max-age="), "{neu}");
    let alt = zeilen
        .iter()
        .find(|z| z.starts_with(&format!("{ALT}=;")))
        .unwrap_or_else(|| panic!("Löschen des alten Cookies erwartet: {zeilen:?}"));
    assert!(alt.contains("Max-Age=0"), "{alt}");

    // Fenster: die Frist ist herangerückt, eine parallele Anfrage geht noch durch.
    let bis = alter_name_bis(&pool, &token).await.expect("Frist gesetzt");
    assert!(bis.as_str() < "9999", "{bis}");
    let (status, _) = me(&app, true, kopf(&format!("{ALT}={token}"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        alter_name_bis(&pool, &token).await,
        Some(bis),
        "nicht verlängert"
    );

    // Nach dem Fenster: nur noch der neue Name.
    sqlx::query(
        "UPDATE session SET alter_name_bis = datetime('now', '-1 second') WHERE token_hash = ?",
    )
    .bind(lifeline_hub::auth::session::hash_token(&token))
    .execute(&pool)
    .await
    .unwrap();
    let (status, zeilen) = me(&app, true, kopf(&format!("{ALT}={token}"))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(zeilen.is_empty(), "{zeilen:?}");
    let (status, _) = me(&app, true, kopf(&format!("{NEU}={token}"))).await;
    assert_eq!(status, StatusCode::OK);
}

/// Ohne TLS schreibt der Übergang nichts um, auch nicht für eine Bestandssitzung.
#[tokio::test]
async fn ohne_tls_kein_umschreiben() {
    let (app, pool) = setup_mit_pool().await;
    let (token, _) = anmelden(&app, false, None).await;
    als_bestand(&pool, &token).await;
    let (status, zeilen) = me(&app, false, kopf(&format!("{ALT}={token}"))).await;
    assert_eq!(status, StatusCode::OK);
    assert!(zeilen.is_empty(), "{zeilen:?}");
    assert_eq!(
        alter_name_bis(&pool, &token).await.as_deref(),
        Some("9999-12-31 23:59:59")
    );
}

/// Eine neue Anmeldung im Übergang setzt ihr eigenes Cookie; der Übergang hängt nichts an, und die
/// alte Sitzung derselben Person endet wie sonst beim Anmelden (LLH-2322, D10).
#[tokio::test]
async fn anmelden_im_uebergang_setzt_nur_das_neue_cookie() {
    let (app, pool) = setup_mit_pool().await;
    let (alt_token, _) = anmelden(&app, false, None).await;
    als_bestand(&pool, &alt_token).await;
    let (neu_token, _) = anmelden(&app, true, Some(&format!("{ALT}={alt_token}"))).await;
    assert_ne!(neu_token, alt_token);
    let (status, _) = me(&app, true, kopf(&format!("{NEU}={alt_token}"))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "alte Sitzung beendet");
    let (status, _) = me(&app, true, kopf(&format!("{NEU}={neu_token}"))).await;
    assert_eq!(status, StatusCode::OK);
}

/// Abmelden unter TLS räumt beide Namen (ein übrig gebliebenes altes Cookie geht mit); das Löschen
/// von `__Host-` trägt selbst `Secure` und `Path=/`, sonst verwürfe der Browser es.
#[tokio::test]
async fn abmelden_unter_tls_raeumt_beide_namen() {
    let (app, _pool) = setup_mit_pool().await;
    let (token, _) = anmelden(&app, true, None).await;
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/logout")
                .header("x-forwarded-proto", "https")
                .header(header::COOKIE, format!("{NEU}={token}; {ALT}=uebrig"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::NO_CONTENT);
    let zeilen = set_cookies(&resp);
    let neu = zeilen
        .iter()
        .find(|z| z.starts_with(&format!("{NEU}=;")))
        .unwrap_or_else(|| panic!("{zeilen:?}"));
    assert!(
        neu.contains("Max-Age=0") && neu.contains("Secure") && neu.contains("Path=/"),
        "{neu}"
    );
    assert!(
        zeilen.iter().any(|z| z.starts_with(&format!("{ALT}=;"))),
        "{zeilen:?}"
    );
    let (status, _) = me(&app, true, kopf(&format!("{NEU}={token}"))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}
