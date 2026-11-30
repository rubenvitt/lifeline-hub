//! Rechte an Befehlen und Lageberichten (LLH-2198): Die Umstellung beider Module auf die
//! Gate-Extraktoren (ADR-0005) darf keinen Weg öffnen. Diese Tests halten den Stand von vorher
//! fest: Beobachter und Mitarbeit lesen, schreiben aber nicht; ein abgeschlossener Einsatz ist
//! schreibgeschützt; ein Konto einer fremden Org erfährt nichts.

use axum::http::StatusCode;

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einsatz_anlegen, fremde_org_anlegen, login_cookie, rolle_setzen,
    setup_mit_pool,
};

/// (Pfad-Segment, Vorlage) je Dokumentart.
const ARTEN: [(&str, &str); 2] = [
    ("orders", "befehl_lad"),
    ("situation-reports", "lagebericht"),
];

async fn anlegen(app: &axum::Router, cookie: &str, e: i64, seg: &str, vorlage: &str) -> StatusCode {
    let body = format!(r#"{{"vorlage":"{vorlage}","titel":"Probe"}}"#);
    let (s, _) = anfrage(
        app,
        "POST",
        &format!("/api/incidents/{e}/{seg}"),
        cookie,
        Some(&body),
    )
    .await;
    s
}

async fn liste(app: &axum::Router, cookie: &str, e: i64, seg: &str) -> StatusCode {
    anfrage(
        app,
        "GET",
        &format!("/api/incidents/{e}/{seg}"),
        cookie,
        None,
    )
    .await
    .0
}

#[tokio::test]
async fn beobachter_und_mitarbeit_lesen_aber_legen_kein_dokument_an() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let bea = benutzer_anlegen(&app, &admin, "beate", "keine").await;
    let mia = benutzer_anlegen(&app, &admin, "miriam", "keine").await;
    rolle_setzen(&app, &admin, e, bea, "beobachter").await;
    rolle_setzen(&app, &admin, e, mia, "mitarbeit").await;
    let bea = login_cookie(&app, "beate", "beatepw1").await;
    let mia = login_cookie(&app, "miriam", "miriampw1").await;
    for (seg, vorlage) in ARTEN {
        assert_eq!(liste(&app, &bea, e, seg).await, StatusCode::OK, "{seg}");
        assert_eq!(liste(&app, &mia, e, seg).await, StatusCode::OK, "{seg}");
        assert_eq!(
            anlegen(&app, &bea, e, seg, vorlage).await,
            StatusCode::FORBIDDEN,
            "Beobachter legt {seg} an"
        );
        assert_eq!(
            anlegen(&app, &mia, e, seg, vorlage).await,
            StatusCode::FORBIDDEN,
            "Mitarbeit legt {seg} an"
        );
    }
}

#[tokio::test]
async fn am_abgeschlossenen_einsatz_entsteht_kein_dokument() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let (s, _) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    for (seg, vorlage) in ARTEN {
        assert_eq!(
            anlegen(&app, &admin, e, seg, vorlage).await,
            StatusCode::CONFLICT,
            "{seg}"
        );
    }
}

#[tokio::test]
async fn konto_einer_fremden_org_liest_und_schreibt_nichts() {
    let (app, pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    fremde_org_anlegen(&pool, "Fremd", "fritz", "fritzpw12", "keine").await;
    let fritz = login_cookie(&app, "fritz", "fritzpw12").await;
    for (seg, vorlage) in ARTEN {
        assert_eq!(
            liste(&app, &fritz, e, seg).await,
            StatusCode::FORBIDDEN,
            "{seg}"
        );
        assert_eq!(
            anlegen(&app, &fritz, e, seg, vorlage).await,
            StatusCode::FORBIDDEN,
            "{seg}"
        );
    }
}

#[tokio::test]
async fn ohne_modulrecht_kein_dokument() {
    let (app, _pool) = setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let e = einsatz_anlegen(&app, &admin).await;
    let fid = benutzer_anlegen(&app, &admin, "frieda", "keine").await;
    rolle_setzen(&app, &admin, e, fid, "fuehrungspersonal").await;
    let frieda = login_cookie(&app, "frieda", "friedapw1").await;
    for (seg, vorlage, modul) in [
        ("orders", "befehl_lad", "auftraege"),
        ("situation-reports", "lagebericht", "lageberichte"),
    ] {
        let (s, _) = anfrage(
            &app,
            "PUT",
            &format!("/api/incidents/{e}/module-overrides/{modul}"),
            &admin,
            Some(r#"{"sichtbar":false,"benoetigte_rolle":null}"#),
        )
        .await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(
            liste(&app, &frieda, e, seg).await,
            StatusCode::FORBIDDEN,
            "{seg}"
        );
        assert_eq!(
            anlegen(&app, &frieda, e, seg, vorlage).await,
            StatusCode::FORBIDDEN,
            "{seg}"
        );
    }
}
