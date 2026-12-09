//! Direktkopplung vor Ort (LLH-1497, Change `t10a7luh-elw-lan-direktkopplung`, Specs
//! `instanz-kopplung`, `instanz-fuehrung`, `stammdaten-verteilung`, `einsatz-spiegel`,
//! `spiegel-antraege`): zwei ELW im selben Netz, einer mit selbstsigniertem Zertifikat. Je
//! Instanz eigene DB und eigener Server auf Loopback (`tests/instanz_hilfen`).

mod common;
mod instanz_hilfen;

use axum::http::StatusCode;
use instanz_hilfen::*;
use lifeline_hub::auth::unterschrift::pruefen::test_authenticator::SoftwarePasskey;
use lifeline_hub::instanz::spiegel::paket::KontoAngabe;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

async fn kopplungen(i: &Instanz) -> Vec<Value> {
    let (s, v) = common::anfrage(&i.app, "GET", "/api/admin/instance", &i.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["kopplungen"].as_array().cloned().unwrap_or_default()
}

async fn aktionen(i: &Instanz) -> Vec<String> {
    sqlx::query_scalar("SELECT aktion FROM admin_audit ORDER BY id")
        .fetch_all(&i.pool)
        .await
        .unwrap()
}

/// Ein Vermittler mit eigenem selbstsigniertem Zertifikat, der jede Anfrage unverändert an
/// `ziel` weiterreicht (Angreifer in der Mitte, der die TLS-Verbindung aufbricht). Liefert seine
/// Adresse und die Pfade, die er gesehen hat.
async fn vermittler(ziel: &str) -> (String, Arc<Mutex<Vec<String>>>) {
    let pfade = Arc::new(Mutex::new(Vec::new()));
    let (cert, key) =
        lifeline_hub::tls::rcgen_pem(&["localhost".into(), "127.0.0.1".into()]).unwrap();
    let config =
        axum_server::tls_rustls::RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes())
            .await
            .unwrap();
    let client = lifeline_hub::instanz::zertifikat::build_client(None).unwrap();
    let ziel = ziel.to_string();
    let gesehen = pfade.clone();
    let app = axum::Router::new().fallback(move |req: axum::extract::Request| {
        let client = client.clone();
        let ziel = ziel.clone();
        let gesehen = gesehen.clone();
        async move {
            let (teile, body) = req.into_parts();
            gesehen.lock().unwrap().push(teile.uri.path().to_string());
            let body = axum::body::to_bytes(body, 8 << 20).await.unwrap();
            let mut weiter = client.request(teile.method.clone(), format!("{ziel}{}", teile.uri));
            for (k, v) in &teile.headers {
                if k != axum::http::header::HOST {
                    weiter = weiter.header(k, v);
                }
            }
            let resp = weiter.body(body).send().await.unwrap();
            let mut aus = axum::http::Response::builder().status(resp.status().as_u16());
            for (k, v) in resp.headers() {
                aus = aus.header(k, v);
            }
            aus.body(axum::body::Body::from(resp.bytes().await.unwrap()))
                .unwrap()
        }
    });
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let adresse = format!("https://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        axum_server::from_tcp_rustls(listener, config)
            .unwrap()
            .serve(app.into_make_service())
            .await
            .unwrap();
    });
    (adresse, pfade)
}

// ── Art der Kopplung (D1) ────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn zwei_elw_koppeln_vor_ort_mit_selbstsigniertem_zertifikat() {
    let (elw1, elw2) = vor_ort().await;
    let k2 = kopplungen(&elw2).await;
    assert_eq!(k2.len(), 1);
    assert_eq!(k2[0]["art"], "vor_ort");
    assert_eq!(k2[0]["richtung"], "meldet_sich");
    assert_eq!(k2[0]["zertifikat"], "bestaetigt");
    assert_eq!(k2[0]["zustand"], "aktiv");
    // Die erste Meldung lief gleich beim Einlösen: ELW 1 kennt die Kopplung aktiv und bestätigt.
    let k1 = kopplungen(&elw1).await;
    assert_eq!(k1[0]["art"], "vor_ort");
    assert_eq!(k1[0]["zustand"], "aktiv");
    assert_eq!(k1[0]["zertifikat"], "bestaetigt");
    let pin: String = eine(&elw2.pool, "SELECT tls_zertifikat FROM instanz_kopplung").await;
    let eigen: String = eine(&elw1.pool, "SELECT tls_zertifikat FROM instanz_identitaet").await;
    assert_eq!(pin, eigen);
    let art: String = eine(&elw1.pool, "SELECT art FROM instanz_kopplungscode").await;
    assert_eq!(art, "vor_ort");
    // Die Spur nennt die Art an beiden Seiten.
    let ziel = |i: &Instanz, aktion: &'static str| {
        let pool = i.pool.clone();
        async move {
            eine::<String>(
                &pool,
                &format!("SELECT ziel FROM admin_audit WHERE aktion = '{aktion}'"),
            )
            .await
        }
    };
    assert_eq!(
        ziel(&elw1, "instanz_code_ausgestellt").await,
        "Kopplungscode (vor Ort)"
    );
    assert!(ziel(&elw1, "instanz_code_eingeloest")
        .await
        .ends_with("(vor Ort)"));
    assert!(ziel(&elw2, "instanz_gekoppelt")
        .await
        .ends_with("(vor Ort)"));
}

#[tokio::test]
async fn ein_elw_ist_beim_hub_standard_und_vor_ort_gekoppelt() {
    let hub = instanz().await;
    let (elw1, elw2) = vor_ort().await;
    schluessel(&hub).await;
    koppeln(&hub, &elw2).await;
    let mut arten: Vec<(String, String)> = kopplungen(&elw2)
        .await
        .iter()
        .map(|k| {
            (
                k["gegenueber_kennung"].as_str().unwrap().to_string(),
                k["art"].as_str().unwrap().to_string(),
            )
        })
        .collect();
    arten.sort();
    let kennung = |i: &Instanz| {
        let pool = i.pool.clone();
        async move { eine::<String>(&pool, "SELECT kennung FROM instanz_identitaet").await }
    };
    let mut erwartet = vec![
        (kennung(&hub).await, "standard".to_string()),
        (kennung(&elw1).await, "vor_ort".to_string()),
    ];
    erwartet.sort();
    assert_eq!(arten, erwartet);
    let k = kopplungen(&elw2).await;
    let standard = k.iter().find(|k| k["art"] == "standard").unwrap();
    assert!(standard.get("zertifikat").is_none(), "{standard}");
    let pin: Option<String> = eine(
        &elw2.pool,
        "SELECT tls_zertifikat FROM instanz_kopplung WHERE art = 'standard'",
    )
    .await;
    assert_eq!(pin, None, "Standardkopplungen pinnen nichts");
}

#[tokio::test]
async fn ein_code_anderer_art_scheitert_mit_409_und_aendert_nichts() {
    // Eine Standardkopplung über Loopback; die ausstellende Seite gibt sich danach TLS, damit sie
    // einen Code „vor Ort“ ausstellen darf.
    let (hub, elw) = gekoppelt().await;
    lifeline_hub::instanz::identitaet::save_tls_zertifikat(&hub.pool, Some("ab"))
        .await
        .unwrap();
    let code = code_vor_ort(&hub).await;
    let (s, v) = einloesen(&elw, &hub, &code).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(
        v["error"]
            .as_str()
            .unwrap()
            .contains("schon eine Standardkopplung"),
        "{v}"
    );
    let art: String = eine(&elw.pool, "SELECT art FROM instanz_kopplung").await;
    assert_eq!(art, "standard");
    let offen: i64 = eine(
        &hub.pool,
        "SELECT COUNT(*) FROM instanz_kopplungscode WHERE art = 'vor_ort' AND eingeloest_at IS NULL",
    )
    .await;
    assert_eq!(offen, 1, "der Code bleibt einlösbar");
}

#[tokio::test]
async fn ein_standardcode_ueber_selbstsigniertes_zertifikat_scheitert_ohne_verbrauch() {
    let elw1 = instanz_tls().await;
    let elw2 = instanz().await;
    schluessel(&elw1).await;
    let (s, v) = common::anfrage_json(
        &elw1.app,
        "POST",
        "/api/admin/instance/codes",
        &elw1.admin,
        Some(&json!({"adresse": elw1.adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert_eq!(v["art"], "standard");
    let (s, v) = einloesen(&elw2, &elw1, v["code"].as_str().unwrap()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(v["error"].as_str().unwrap().contains("vor Ort"), "{v}");
    let offen: i64 = eine(
        &elw1.pool,
        "SELECT COUNT(*) FROM instanz_kopplungscode WHERE eingeloest_at IS NULL",
    )
    .await;
    assert_eq!(offen, 1);
    assert!(kopplungen(&elw2).await.is_empty());
}

#[tokio::test]
async fn ausstellen_vor_ort_ohne_eigenes_tls_endet_mit_409() {
    let i = instanz().await;
    schluessel(&i).await;
    let (s, v) = common::anfrage_json(
        &i.app,
        "POST",
        "/api/admin/instance/codes",
        &i.admin,
        Some(&json!({"art": "vor_ort"})),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(v["error"].as_str().unwrap().contains("--tls"), "{v}");
}

/// LLH-2233: Ein Code „vor Ort“ bindet keine Adresse, auch wenn eine mitkommt; das gepinnte
/// Zertifikat trägt die Kopplung (ADR-0029).
#[tokio::test]
async fn code_vor_ort_ignoriert_die_adresse() {
    let elw1 = instanz_tls().await;
    schluessel(&elw1).await;
    let (s, v) = common::anfrage_json(
        &elw1.app,
        "POST",
        "/api/admin/instance/codes",
        &elw1.admin,
        Some(&json!({"art": "vor_ort", "adresse": "https://x.example"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    assert!(v["adresse"].is_null(), "{v}");
    let gespeichert: Option<String> =
        sqlx::query_scalar("SELECT adresse FROM instanz_kopplungscode")
            .fetch_one(&elw1.pool)
            .await
            .unwrap();
    assert_eq!(gespeichert, None);
}

#[tokio::test]
async fn eine_einloesende_seite_mit_protokoll_2_bekommt_426_und_der_code_bleibt() {
    use lifeline_hub::instanz::code as kcode;
    use lifeline_hub::instanz::identitaet::Identitaet;
    let elw1 = instanz_tls().await;
    schluessel(&elw1).await;
    let code = kcode::normalize(&code_vor_ort(&elw1).await).unwrap();
    let a = kcode::derive(&code);
    let ich = Identitaet::create();
    let (kennung, schluessel, jti) = (
        ich.kennung.clone(),
        ich.oeffentlich_b64(),
        "jti-alt".to_string(),
    );
    let org = ("alt/1".to_string(), "Alt".to_string());
    let t =
        kcode::transkript_einloeser(&a.suche, &kennung, &schluessel, &org.0, &org.1, "Alt", &jti);
    let anfrage = json!({
        "suche": a.suche, "jti": jti, "protokoll": 2, "kennung": kennung,
        "schluessel": schluessel, "name": "Alt", "softwarestand": "0.1",
        "org": {"kennung": org.0, "name": org.1},
        "pruefwert": kcode::pruefwert(&a.k_einloeser, &t),
    });
    let antwort = lifeline_hub::instanz::zertifikat::build_client(None)
        .unwrap()
        .post(format!("{}/api/instance/pair", elw1.adresse))
        .json(&anfrage)
        .send()
        .await
        .unwrap();
    assert_eq!(antwort.status().as_u16(), 426);
    let offen: i64 = eine(
        &elw1.pool,
        "SELECT COUNT(*) FROM instanz_kopplungscode WHERE eingeloest_at IS NULL",
    )
    .await;
    assert_eq!(offen, 1, "nicht verbraucht");
    let n: i64 = eine(&elw1.pool, "SELECT COUNT(*) FROM instanz_kopplung").await;
    assert_eq!(n, 0, "keine angebahnte Kopplung");
    // Derselbe Code geht danach an eine aktuelle Instanz.
    let elw2 = instanz().await;
    let (s, v) = einloesen(&elw2, &elw1, &code).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

// ── Beglaubigtes Zertifikat (D3) ─────────────────────────────────────────────────────────────

#[tokio::test]
async fn ein_angreifer_mit_eigenem_zertifikat_scheitert_beim_koppeln() {
    let elw1 = instanz_tls().await;
    let elw2 = instanz().await;
    schluessel(&elw1).await;
    let code = code_vor_ort(&elw1).await;
    let (adresse, pfade) = vermittler(&elw1.adresse).await;
    let (s, v) = common::anfrage_json(
        &elw2.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw2.admin,
        Some(&json!({"adresse": adresse, "code": code})),
    )
    .await;
    assert_eq!(s, StatusCode::BAD_GATEWAY, "{v}");
    assert!(
        v["error"]
            .as_str()
            .unwrap()
            .contains("Zertifikat passt nicht"),
        "{v}"
    );
    assert!(pfade
        .lock()
        .unwrap()
        .contains(&"/api/instance/pair".to_string()));
    assert!(kopplungen(&elw2).await.is_empty(), "ELW 2 speichert nichts");
    let zustand: String = eine(&elw1.pool, "SELECT zustand FROM instanz_kopplung").await;
    assert_eq!(zustand, "angebahnt", "verfällt nach 15 Minuten");
}

#[tokio::test]
async fn ein_neues_zertifikat_wird_signiert_bestaetigt_und_die_meldung_laeuft_weiter() {
    let (elw1, elw2) = vor_ort().await;
    let neu = zertifikat_neu(&elw1).await;
    assert_eq!(
        kopplungen(&elw1).await[0]["zertifikat"],
        "gegenstelle_kennt_aelteres"
    );
    melden(&elw2).await;
    let k2 = &kopplungen(&elw2).await[0];
    assert_eq!(k2["zertifikat"], "bestaetigt", "{k2}");
    assert!(k2.get("letzter_fehler").is_none(), "{k2}");
    let pin: String = eine(&elw2.pool, "SELECT tls_zertifikat FROM instanz_kopplung").await;
    assert_eq!(pin, neu);
    assert!(aktionen(&elw2)
        .await
        .contains(&"instanz_zertifikat_gewechselt".to_string()));
    // Die Meldung, die den Wechsel auslöste, nannte noch den alten Pin; die nächste den neuen.
    melden(&elw2).await;
    assert_eq!(kopplungen(&elw1).await[0]["zertifikat"], "bestaetigt");
}

#[tokio::test]
async fn unter_fremdem_zertifikat_geht_nur_die_leere_rueckfrage_hinaus() {
    let (elw1, elw2) = vor_ort().await;
    let (adresse, pfade) = vermittler(&elw1.adresse).await;
    exec(
        &elw2.pool,
        &format!("UPDATE instanz_kopplung SET gegenueber_adresse = '{adresse}'"),
    )
    .await;
    let vorher: Option<String> = eine(
        &elw1.pool,
        "SELECT zuletzt_gesehen_at FROM instanz_kopplung",
    )
    .await;
    melden(&elw2).await;
    let k2 = &kopplungen(&elw2).await[0];
    assert_eq!(k2["zertifikat"], "passt_nicht", "{k2}");
    assert_eq!(k2["letzter_fehler"], "Zertifikat passt nicht");
    assert_eq!(
        *pfade.lock().unwrap(),
        vec!["/api/instance/certificate".to_string()],
        "keine Meldung, kein Abgleich"
    );
    let nachher: Option<String> = eine(
        &elw1.pool,
        "SELECT zuletzt_gesehen_at FROM instanz_kopplung",
    )
    .await;
    assert_eq!(vorher, nachher);
    assert!(!aktionen(&elw2)
        .await
        .contains(&"instanz_zertifikat_gewechselt".to_string()));
}

// ── Nebenwirkungen der Richtung (D2) ─────────────────────────────────────────────────────────

async fn kennung_von(i: &Instanz) -> String {
    eine(&i.pool, "SELECT kennung FROM instanz_identitaet").await
}

async fn abgleichen(i: &Instanz) {
    lifeline_hub::instanz::spiegel::takt::durchlauf(&i.pool, Some(&i.app), true)
        .await
        .unwrap();
}

#[tokio::test]
async fn erst_vor_ort_dann_hub_die_stammdaten_kommen_nur_vom_hub() {
    let (elw1, elw2) = vor_ort().await;
    konto(&elw1, "nurelwa").await;
    melden(&elw2).await;
    let hub = instanz().await;
    schluessel(&hub).await;
    konto(&hub, "vomhub").await;
    koppeln(&hub, &elw2).await;
    melden(&elw2).await;
    let namen: Vec<String> = sqlx::query_scalar("SELECT benutzername FROM benutzer ORDER BY id")
        .fetch_all(&elw2.pool)
        .await
        .unwrap();
    assert!(namen.contains(&"vomhub".to_string()), "{namen:?}");
    assert!(!namen.contains(&"nurelwa".to_string()), "{namen:?}");
    let quelle: i64 = eine(
        &elw2.pool,
        "SELECT COUNT(*) FROM stammdaten_herkunft h JOIN instanz_kopplung_org o \
         ON o.id = h.kopplung_org_id JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE k.art = 'vor_ort'",
    )
    .await;
    assert_eq!(quelle, 0, "nichts über die Direktkopplung übernommen");
}

#[tokio::test]
async fn vor_ort_macht_die_org_nicht_verteilend_und_kennt_kein_elw_verloren() {
    use lifeline_hub::instanz::stammdaten::geheimnis::is_org_verteilend;
    let (elw1, _elw2) = vor_ort().await;
    assert!(!is_org_verteilend(&elw1.pool, 1).await.unwrap());
    let id = kopplungen(&elw1).await[0]["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &elw1.app,
        "POST",
        &format!("/api/admin/instance/pairings/{id}/lost"),
        &elw1.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    // Gegenprobe: eine Standardkopplung macht verteilend.
    let (hub, _elw) = gekoppelt().await;
    assert!(is_org_verteilend(&hub.pool, 1).await.unwrap());
}

async fn archiv_einspielen_verfuegbar(i: &Instanz) -> bool {
    let (s, v) = common::anfrage(&i.app, "GET", "/api/admin/archive/import", &i.admin, None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v["verfuegbar"].as_bool().unwrap()
}

/// LLH-1888 (Spec `aufbewahrung-archiv`, „Direktkopplung vor Ort“): Wer einem zweiten ELW den
/// Code ausgestellt hat, ist kein Hub und spielt weiter Archive ein; die einlösende Seite ebenso.
#[tokio::test]
async fn eine_direktkopplung_vor_ort_sperrt_das_archiv_einspielen_nicht() {
    let (elw1, elw2) = vor_ort().await;
    assert_eq!(kopplungen(&elw1).await[0]["richtung"], "wird_gemeldet");
    assert!(
        archiv_einspielen_verfuegbar(&elw1).await,
        "ausstellende Seite"
    );
    assert!(
        archiv_einspielen_verfuegbar(&elw2).await,
        "einlösende Seite"
    );
    // Gegenprobe: am Hub einer Standardkopplung bleibt es gesperrt.
    let (hub, elw) = gekoppelt().await;
    assert!(!archiv_einspielen_verfuegbar(&hub).await);
    assert!(archiv_einspielen_verfuegbar(&elw).await);
}

async fn abschliessen_und_nachbereitung_vorbei(i: &Instanz, einsatz: i64) {
    let (s, v) = common::anfrage(
        &i.app,
        "POST",
        &format!("/api/incidents/{einsatz}/close"),
        &i.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    abgleichen(i).await;
    exec(
        &i.pool,
        &format!(
            "UPDATE einsatz SET nachbereitung_bis = '2000-01-01 00:00:00' WHERE id = {einsatz}"
        ),
    )
    .await;
}

#[tokio::test]
async fn nur_vor_ort_gekoppelt_wird_nichts_verwahrt() {
    let (elw1, elw2) = vor_ort().await;
    let e = common::einsatz_anlegen_mit(&elw2.app, &elw2.admin, "Brand").await;
    abgleichen(&elw2).await;
    let k: String = eine(
        &elw2.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    let spiegel: bool = eine(
        &elw1.pool,
        &format!("SELECT spiegel FROM einsatz WHERE kennung = '{k}'"),
    )
    .await;
    assert!(spiegel, "ELW 1 spiegelt über die Direktkopplung");
    abschliessen_und_nachbereitung_vorbei(&elw2, e).await;
    for _ in 0..3 {
        abgleichen(&elw2).await;
    }
    let spiegel: bool = eine(
        &elw1.pool,
        &format!("SELECT spiegel FROM einsatz WHERE kennung = '{k}'"),
    )
    .await;
    assert!(spiegel, "kein eigener Einsatz aus dem Spiegel");
    let n: i64 = eine(
        &elw2.pool,
        &format!("SELECT COUNT(*) FROM einsatz WHERE id = {e}"),
    )
    .await;
    assert_eq!(n, 1, "ELW 2 behält den Einsatz");
}

#[tokio::test]
async fn mit_hub_und_vor_ort_geht_die_verwahrung_nur_an_den_hub() {
    let (elw1, elw2) = vor_ort().await;
    let hub = instanz().await;
    schluessel(&hub).await;
    koppeln(&hub, &elw2).await;
    melden(&elw2).await;
    let e = common::einsatz_anlegen_mit(&elw2.app, &elw2.admin, "Brand").await;
    abgleichen(&elw2).await;
    let k: String = eine(
        &elw2.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    abschliessen_und_nachbereitung_vorbei(&elw2, e).await;
    for _ in 0..3 {
        abgleichen(&elw2).await;
    }
    let am_hub: bool = eine(
        &hub.pool,
        &format!("SELECT spiegel FROM einsatz WHERE kennung = '{k}'"),
    )
    .await;
    assert!(!am_hub, "der Hub verwahrt");
    let am_elw1: i64 = eine(
        &elw1.pool,
        &format!("SELECT COUNT(*) FROM einsatz WHERE kennung = '{k}' AND spiegel = 0"),
    )
    .await;
    assert_eq!(am_elw1, 0, "ELW 1 nicht");
}

// ── Führung über eine Direktkopplung (D4) ────────────────────────────────────────────────────

async fn fuehrung_an(instanzen: &[&Instanz]) {
    for i in instanzen {
        lifeline_hub::instanz::fuehrung::save_schalter(&i.pool, true)
            .await
            .unwrap();
    }
}

async fn fuehrer(i: &Instanz, kennung: &str) -> String {
    eine(
        &i.pool,
        &format!("SELECT fuehrer_kennung FROM einsatz_fuehrung WHERE kennung = '{kennung}'"),
    )
    .await
}

// ── Führungswechsel vor Ort (LLH-1678, Change `gwcf2shk-fuehrungswechsel-vor-ort`) ──────────

/// Unterschriftsschlüssel von Admin B, registriert an ELW 2 (eigener Passkey).
fn passkey_b() -> SoftwarePasskey {
    SoftwarePasskey::new("b", [2u8; 32])
}

async fn schluessel_b(i: &Instanz) {
    let p = passkey_b();
    let oeff = p.oeffentlich();
    let mut conn = i.pool.acquire().await.unwrap();
    lifeline_hub::auth::unterschrift::repo::create_lokal(
        &mut conn,
        &lifeline_hub::auth::unterschrift::repo::NeuerSchluessel {
            org_id: 1,
            benutzer_id: 1,
            benutzer_name: "Admin B",
            credential_id: &p.credential_id,
            schluessel: &oeff,
            rp_id: RP,
            origin: ORIGIN,
            bezeichnung: "Stick B",
        },
    )
    .await
    .unwrap();
}

/// Ein Admin bestätigt den nachgelieferten Schlüssel von B (wie mit dem Fingerabdruck).
async fn bestaetige_b(i: &Instanz) {
    exec(
        &i.pool,
        &format!(
            "UPDATE unterschrift_schluessel SET zustand = 'gueltig' WHERE credential_id = '{}' \
             AND zustand = 'wartet_auf_bestaetigung'",
            passkey_b().credential_id
        ),
    )
    .await;
}

/// Ob die Instanz den Schlüssel von Admin B als gültig führt.
async fn kennt_b_gueltig(i: &Instanz) -> bool {
    let n: i64 = eine(
        &i.pool,
        &format!(
            "SELECT COUNT(*) FROM unterschrift_schluessel WHERE credential_id = '{}' \
             AND zustand = 'gueltig'",
            passkey_b().credential_id
        ),
    )
    .await;
    n > 0
}

async fn benachrichtigungen(i: &Instanz) -> Vec<String> {
    sqlx::query_scalar("SELECT art FROM benachrichtigung ORDER BY id")
        .fetch_all(&i.pool)
        .await
        .unwrap()
}

async fn post(i: &Instanz, pfad: &str, body: Value) -> (StatusCode, Value) {
    common::anfrage_json(&i.app, "POST", pfad, &i.admin, Some(&body)).await
}

async fn fuehrung(i: &Instanz, einsatz: i64) -> Value {
    let (s, v) = common::anfrage(
        &i.app,
        "GET",
        &format!("/api/incidents/{einsatz}/command"),
        &i.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

/// ELW 1 führt einen Einsatz, den ELW 2 vor Ort spiegelt (ELW 2 hat den Code von ELW 1
/// eingelöst): Kennung, Einsatz an ELW 1, Spiegel an ELW 2.
struct VorOrtEinsatz {
    elw1: Instanz,
    elw2: Instanz,
    kennung: String,
    e1: i64,
    e2: i64,
    ich1: String,
    ich2: String,
}

async fn vor_ort_mit_einsatz() -> VorOrtEinsatz {
    let (elw1, elw2) = vor_ort().await;
    fuehrung_an(&[&elw1, &elw2]).await;
    let e1 = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Unwetter").await;
    for _ in 0..2 {
        melden(&elw2).await;
        abgleichen(&elw2).await;
        abgleichen(&elw1).await;
    }
    let kennung: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e1}"),
    )
    .await;
    let e2: i64 = eine(
        &elw2.pool,
        &format!("SELECT id FROM einsatz WHERE kennung = '{kennung}'"),
    )
    .await;
    let ich1 = kennung_von(&elw1).await;
    let ich2 = kennung_von(&elw2).await;
    assert_eq!(fuehrer(&elw2, &kennung).await, ich1);
    VorOrtEinsatz {
        elw1,
        elw2,
        kennung,
        e1,
        e2,
        ich1,
        ich2,
    }
}

/// ELW 2 meldet sich bei ELW 1, beide gleichen ab.
async fn runde(v: &VorOrtEinsatz) {
    melden(&v.elw2).await;
    abgleichen(&v.elw2).await;
    abgleichen(&v.elw1).await;
}

/// Notübernahme an ELW 2 mit der Unterschrift von Admin B.
async fn elw2_uebernimmt_mit_unterschrift(v: &VorOrtEinsatz, grund: &str) {
    let (s, start) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/emergency-takeover/start", v.e2),
        json!({"grund": grund}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{start}");
    let assertion = passkey_b().sign(start["erklaerung"].as_str().unwrap(), ORIGIN, RP, 0x05);
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/emergency-takeover/finish", v.e2),
        json!({"zeremonie": start["zeremonie"], "assertion": assertion}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
}

#[tokio::test]
async fn mit_einer_gegenstelle_vor_protokoll_4_bleibt_der_wechsel_gesperrt() {
    let v = vor_ort_mit_einsatz().await;
    exec(
        &v.elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_protokoll = 3",
    )
    .await;
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/request", v.e2),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{r}");
    assert!(
        r["error"]
            .as_str()
            .unwrap()
            .contains("braucht ein Update für den Führungswechsel vor Ort"),
        "{r}"
    );
    let f = fuehrung(&v.elw2, v.e2).await;
    assert_eq!(f["gegenueber"][0]["wechsel"], "gesperrt", "{f}");
    assert!(f["gegenueber"][0]["wechsel_grund"]
        .as_str()
        .unwrap()
        .contains("braucht ein Update"));
}

#[tokio::test]
async fn vor_ort_geht_die_uebergabe_in_beide_richtungen() {
    let v = vor_ort_mit_einsatz().await;
    let f = fuehrung(&v.elw1, v.e1).await;
    assert_eq!(f["gegenueber"][0]["wechsel"], "gleichrangig", "{f}");
    // Die erreichte Seite übergibt an die meldende.
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/hand-over", v.e1),
        json!({"an": v.ich2}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich2);
    assert_eq!(fuehrer(&v.elw1, &v.kennung).await, v.ich2);
    // Und zurück: die meldende Seite übergibt an die erreichte, sobald diese alles hat.
    runde(&v).await;
    runde(&v).await;
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/hand-over", v.e2),
        json!({"an": v.ich1}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    assert_eq!(fuehrer(&v.elw1, &v.kennung).await, v.ich1);
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich1);
}

#[tokio::test]
async fn vor_ort_braucht_die_notuebernahme_einen_beweis() {
    let v = vor_ort_mit_einsatz().await;
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/emergency-takeover", v.e2),
        json!({"grund": "ELW 1 antwortet nicht"}),
    )
    .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY, "{r}");
    assert!(
        r["error"]
            .as_str()
            .unwrap()
            .contains("Unterschrift oder einen"),
        "{r}"
    );
    // ELW 2 behauptet trotzdem eine höhere Epoche mit sich als Führer, ohne Erklärung.
    let ich2 = &v.ich2;
    let k = &v.kennung;
    exec(
        &v.elw2.pool,
        "UPDATE instanz_identitaet SET fuehrung_stand = fuehrung_stand + 1",
    )
    .await;
    exec(
        &v.elw2.pool,
        &format!(
            "UPDATE einsatz_fuehrung SET epoche_zaehler = epoche_zaehler + 5, \
             epoche_instanz = '{ich2}', fuehrer_kennung = '{ich2}', fuehrer_name = 'ELW 2', \
             stand = (SELECT fuehrung_stand FROM instanz_identitaet) WHERE kennung = '{k}'"
        ),
    )
    .await;
    melden(&v.elw2).await;
    assert_eq!(fuehrer(&v.elw1, k).await, v.ich1, "ELW 1 führt weiter");
    let hinweis = kopplungen(&v.elw1).await[0]["hinweis"].clone();
    assert!(
        hinweis
            .as_str()
            .unwrap_or_default()
            .contains("ungültige Übernahme"),
        "{hinweis}"
    );
    assert!(benachrichtigungen(&v.elw1)
        .await
        .contains(&"fuehrung_ungueltig".to_string()));
    assert!(aktionen(&v.elw1)
        .await
        .contains(&"fuehrung_verworfen".to_string()));
}

#[tokio::test]
async fn vor_ort_wartet_die_notuebernahme_auf_die_abgebende_seite() {
    let v = vor_ort_mit_einsatz().await;
    // B kommt nach der ersten Meldung von ELW 2: An ELW 1 wartet er, bis ein Admin bestätigt.
    schluessel_b(&v.elw2).await;
    runde(&v).await;
    assert!(!kennt_b_gueltig(&v.elw1).await, "B wartet an ELW 1");
    bestaetige_b(&v.elw1).await;
    assert!(kennt_b_gueltig(&v.elw1).await, "ELW 1 kennt B");
    elw2_uebernimmt_mit_unterschrift(&v, "ELW 1 ausgefallen").await;
    assert_eq!(
        fuehrer(&v.elw2, &v.kennung).await,
        v.ich2,
        "ELW 2 führt sofort"
    );
    runde(&v).await;
    assert_eq!(
        fuehrer(&v.elw1, &v.kennung).await,
        v.ich1,
        "ELW 1 schreibt weiter, bis die Einsatzleitung entscheidet"
    );
    let f = fuehrung(&v.elw1, v.e1).await;
    assert_eq!(f["offen"]["grund"], "ELW 1 ausgefallen", "{f}");
    assert_eq!(f["offen"]["konflikt"], false, "{f}");
    assert!(benachrichtigungen(&v.elw1)
        .await
        .contains(&"fuehrung_uebernommen".to_string()));
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/confirm", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    assert_eq!(fuehrer(&v.elw1, &v.kennung).await, v.ich2);
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich2);
    let art: String = eine(
        &v.elw2.pool,
        &format!(
            "SELECT art FROM einsatz_fuehrung WHERE kennung = '{}'",
            v.kennung
        ),
    )
    .await;
    assert_eq!(art, "bestaetigt", "ELW 2 trägt die Bestätigung nach");
}

#[tokio::test]
async fn ein_widerspruch_vor_ort_gibt_die_fuehrung_ohne_hin_und_her_zurueck() {
    let v = vor_ort_mit_einsatz().await;
    schluessel_b(&v.elw2).await;
    runde(&v).await;
    bestaetige_b(&v.elw1).await;
    elw2_uebernimmt_mit_unterschrift(&v, "ELW 1 ausgefallen").await;
    // ELW 2 führt jetzt selbst: Admin B ist dort Einsatzleitung und bekommt den Alarm.
    exec(
        &v.elw2.pool,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES ({}, 1, 'einsatzleitung') ON CONFLICT DO UPDATE SET \
             einsatz_rolle = 'einsatzleitung'",
            v.e2
        ),
    )
    .await;
    runde(&v).await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/object", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    for _ in 0..3 {
        runde(&v).await;
    }
    assert_eq!(fuehrer(&v.elw1, &v.kennung).await, v.ich1);
    assert_eq!(
        fuehrer(&v.elw2, &v.kennung).await,
        v.ich1,
        "ELW 2 gibt zurück"
    );
    assert!(benachrichtigungen(&v.elw2)
        .await
        .contains(&"fuehrung_ungueltig".to_string()));
    assert!(aktionen(&v.elw2)
        .await
        .contains(&"fuehrung_widerspruch".to_string()));
    let hinweis = kopplungen(&v.elw2).await[0]["hinweis"].clone();
    assert!(
        hinweis
            .as_str()
            .unwrap_or_default()
            .contains("hat der Notübernahme widersprochen"),
        "{hinweis}"
    );
    assert!(
        !benachrichtigungen(&v.elw1)
            .await
            .contains(&"fuehrung_ungueltig".to_string()),
        "kein Alarm an ELW 1: kein Hin und Her"
    );
}

#[tokio::test]
async fn vor_ort_gibt_auch_die_erreichte_seite_per_code_ab() {
    let v = vor_ort_mit_einsatz().await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/code", v.e1),
        json!({"an": v.ich2}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let code = r["code"].as_str().unwrap().to_string();
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/emergency-takeover/code", v.e2),
        json!({"grund": "Code per Funk", "code": code}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    assert_eq!(fuehrer(&v.elw1, &v.kennung).await, v.ich2);
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich2);
    assert!(
        !benachrichtigungen(&v.elw1)
            .await
            .contains(&"fuehrung_ungueltig".to_string()),
        "der Code trägt"
    );
}

#[tokio::test]
async fn eine_anfrage_vor_ort_entscheidet_die_einsatzleitung() {
    let v = vor_ort_mit_einsatz().await;
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/request", v.e2),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    for _ in 0..3 {
        runde(&v).await;
    }
    assert_eq!(
        fuehrer(&v.elw1, &v.kennung).await,
        v.ich1,
        "nicht von selbst"
    );
    let f = fuehrung(&v.elw1, v.e1).await;
    assert_eq!(f["anfrage_eingang"]["kennung"], v.ich2, "{f}");
    let angefragt = |b: Vec<String>| b.iter().filter(|a| *a == "fuehrung_angefragt").count();
    assert_eq!(angefragt(benachrichtigungen(&v.elw1).await), 1);
    // Ablehnen: ELW 2 sieht „abgelehnt“, der Eingang verschwindet.
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/request/decline", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    runde(&v).await;
    let f2 = fuehrung(&v.elw2, v.e2).await;
    assert_eq!(f2["anfrage_abgelehnt"], true, "{f2}");
    assert_eq!(f2["anfrage_offen"], false, "{f2}");
    let f = fuehrung(&v.elw1, v.e1).await;
    assert!(f.get("anfrage_eingang").is_none(), "{f}");
    // Ohne wartende Anfrage gibt es nichts abzulehnen.
    let (s, _) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/request/decline", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT);
    // Eine neue Anfrage zeigt sich wieder; „Übergeben“ ist die reguläre Übergabe.
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/request", v.e2),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(fuehrung(&v.elw2, v.e2).await["anfrage_abgelehnt"], false);
    runde(&v).await;
    assert_eq!(
        fuehrung(&v.elw1, v.e1).await["anfrage_eingang"]["kennung"],
        v.ich2
    );
    assert_eq!(angefragt(benachrichtigungen(&v.elw1).await), 2);
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/hand-over", v.e1),
        json!({"an": v.ich2}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich2);
    assert!(fuehrung(&v.elw1, v.e1)
        .await
        .get("anfrage_eingang")
        .is_none());
}

/// LLH-2528: Kennt die anfragende Gegenstelle eigene Einsatzrollen nicht, während hier eine
/// vergeben ist, kann die Führung nicht zu ihr (LLH-2282, Entwurf §7). Die wartende Anfrage nennt
/// dann den Grund, statt stumm zu warten.
#[tokio::test]
async fn wartende_anfrage_nennt_die_sperre_durch_eigene_rollen() {
    let v = vor_ort_mit_einsatz().await;
    let (s, r) = post(
        &v.elw1,
        "/api/incident-roles",
        json!({ "name": "S2 Lage", "permissions": common::mit_lesen(&["module:lagekarte:write"]) }),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    let rolle = r["id"].as_i64().unwrap();
    let (s, r) = post(
        &v.elw1,
        "/api/users",
        json!({"anzeigename": "Erika", "benutzername": "erika",
               "passwort": "erika-pw-12345", "org_rolle": "keine"}),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    let erika = r["id"].as_i64().unwrap();
    let (s, r) = common::anfrage_json(
        &v.elw1.app,
        "PUT",
        &format!("/api/incidents/{}/members/{erika}", v.e1),
        &v.elw1.admin,
        Some(&json!({ "rolle_id": rolle })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/request", v.e2),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    let f = fuehrung(&v.elw1, v.e1).await;
    assert_eq!(f["anfrage_eingang"]["kennung"], v.ich2, "{f}");
    assert!(f["anfrage_eingang"].get("grund").is_none(), "{f}");

    // ELW 2 gilt als älter: es hat `rollen_rechte` nicht gemeldet.
    sqlx::query("UPDATE instanz_kopplung SET gegenueber_rollen_rechte = 0")
        .execute(&v.elw1.pool)
        .await
        .unwrap();
    let f = fuehrung(&v.elw1, v.e1).await;
    assert_eq!(
        f["anfrage_eingang"]["grund"],
        "Eigene Rollen vergeben; die andere Installation kennt sie nicht",
        "{f}"
    );
}

/// Hub, ELW 1 und ELW 2 (beide beim Hub, ELW 2 vor Ort bei ELW 1) mit einem Einsatz von ELW 1,
/// den Hub und ELW 2 spiegeln.
async fn hub_mit_einsatz_von_elw1() -> (Instanz, VorOrtEinsatz) {
    let (hub, elw1, elw2) = hub_und_zwei_elw().await;
    fuehrung_an(&[&hub, &elw1, &elw2]).await;
    let e1 = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Unwetter").await;
    for _ in 0..2 {
        melden(&elw1).await;
        abgleichen(&elw1).await;
        abgleichen(&hub).await;
        melden(&elw2).await;
        abgleichen(&elw2).await;
    }
    let kennung: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e1}"),
    )
    .await;
    let e2: i64 = eine(
        &elw2.pool,
        &format!("SELECT id FROM einsatz WHERE kennung = '{kennung}'"),
    )
    .await;
    let ich1 = kennung_von(&elw1).await;
    let ich2 = kennung_von(&elw2).await;
    assert_eq!(fuehrer(&hub, &kennung).await, ich1);
    (
        hub,
        VorOrtEinsatz {
            elw1,
            elw2,
            kennung,
            e1,
            e2,
            ich1,
            ich2,
        },
    )
}

/// ELW 1 fällt aus: ELW 2 erreicht es nicht mehr.
async fn elw1_faellt_aus(v: &VorOrtEinsatz) {
    exec(
        &v.elw2.pool,
        &format!(
            "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:1' \
             WHERE gegenueber_kennung = '{}'",
            v.ich1
        ),
    )
    .await;
}

#[tokio::test]
async fn der_hub_zieht_eine_uebergabe_zwischen_zwei_elw_nach_dem_zeugnis_nach() {
    let (hub, v) = hub_mit_einsatz_von_elw1().await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/hand-over", v.e1),
        json!({"an": v.ich2}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    melden(&v.elw2).await;
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich2);
    // ELW 2 meldet sich beim Hub, bevor ELW 1 es tut: Die Führung liegt dort noch bei ELW 1.
    assert_eq!(fuehrer(&hub, &v.kennung).await, v.ich1);
    // ELW 1, der bisherige Führer, bezeugt die Abgabe.
    melden(&v.elw1).await;
    assert_eq!(fuehrer(&hub, &v.kennung).await, v.ich2);
}

#[tokio::test]
async fn der_hub_folgt_einer_notuebernahme_vor_ort_mit_bestaetigtem_schluessel() {
    let (hub, v) = hub_mit_einsatz_von_elw1().await;
    schluessel_b(&v.elw2).await;
    melden(&v.elw2).await;
    // Am Hub wartet der Schlüssel von B auf die Bestätigung eines Admins.
    let zustand: String = eine(
        &hub.pool,
        &format!(
            "SELECT zustand FROM unterschrift_schluessel WHERE credential_id = '{}'",
            passkey_b().credential_id
        ),
    )
    .await;
    assert_eq!(zustand, "wartet_auf_bestaetigung");
    exec(
        &hub.pool,
        &format!(
            "UPDATE unterschrift_schluessel SET zustand = 'gueltig' WHERE credential_id = '{}'",
            passkey_b().credential_id
        ),
    )
    .await;
    abgleichen(&v.elw2).await;
    elw1_faellt_aus(&v).await;
    elw2_uebernimmt_mit_unterschrift(&v, "ELW 1 ausgefallen").await;
    melden(&v.elw2).await;
    assert_eq!(fuehrer(&hub, &v.kennung).await, v.ich2);
    assert!(aktionen(&hub)
        .await
        .contains(&"fuehrung_notuebernahme".to_string()));
}

#[tokio::test]
async fn ohne_bestaetigten_schluessel_und_ohne_zeugen_lehnt_der_hub_ab() {
    let (hub, v) = hub_mit_einsatz_von_elw1().await;
    // ELW 1 gibt per Code ab, meldet sich aber nicht mehr beim Hub.
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/code", v.e1),
        json!({"an": v.ich2}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    let code = r["code"].as_str().unwrap().to_string();
    elw1_faellt_aus(&v).await;
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/emergency-takeover/code", v.e2),
        json!({"grund": "Code per Funk", "code": code}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    melden(&v.elw2).await;
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich2);
    assert_eq!(
        fuehrer(&hub, &v.kennung).await,
        v.ich1,
        "ein Code genügt dem Hub nicht"
    );
    let hinweise: Vec<Option<String>> =
        sqlx::query_scalar("SELECT hinweis FROM instanz_kopplung ORDER BY id")
            .fetch_all(&hub.pool)
            .await
            .unwrap();
    assert!(
        hinweise
            .iter()
            .flatten()
            .any(|h| h.contains("beansprucht die Führung")),
        "{hinweise:?}"
    );
}

#[tokio::test]
async fn gibt_der_fuehrer_an_den_hub_ab_folgt_die_akte_vor_ort() {
    let hub = instanz().await;
    let (elw1, elw2) = vor_ort().await;
    schluessel(&hub).await;
    koppeln(&hub, &elw1).await;
    fuehrung_an(&[&hub, &elw1, &elw2]).await;
    melden(&elw1).await;
    melden(&elw2).await;
    let e = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Unwetter").await;
    for _ in 0..2 {
        melden(&elw1).await;
        abgleichen(&elw1).await;
        melden(&elw2).await;
        abgleichen(&elw2).await;
    }
    let k: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    let ich_hub = kennung_von(&hub).await;
    let (s, v) = common::anfrage_json(
        &elw1.app,
        "POST",
        &format!("/api/incidents/{e}/command/hand-over"),
        &elw1.admin,
        Some(&json!({"an": ich_hub})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    melden(&elw1).await;
    assert_eq!(fuehrer(&hub, &k).await, ich_hub);
    // ELW 2 ist nur mit ELW 1 gekoppelt: es nimmt die Abgabe an, der Spiegel bleibt stehen.
    melden(&elw2).await;
    assert_eq!(fuehrer(&elw2, &k).await, ich_hub);
    let hinweis: Option<String> = eine(
        &elw2.pool,
        &format!(
            "SELECT s.hinweis FROM einsatz_spiegel s JOIN einsatz e ON e.id = s.einsatz_id \
             WHERE e.kennung = '{k}'"
        ),
    )
    .await;
    assert_eq!(
        hinweis.as_deref(),
        Some("Die führende Instanz ist hier nicht gekoppelt.")
    );
}

#[tokio::test]
async fn gibt_der_fuehrer_an_den_hub_ab_spiegelt_ein_dort_gekoppeltes_elw_danach_vom_hub() {
    // Spec `instanz-fuehrung`, „ELW übergibt an den Hub“: ELW 2 ist auch beim Hub gekoppelt.
    let (hub, elw1, elw2) = hub_und_zwei_elw().await;
    fuehrung_an(&[&hub, &elw1, &elw2]).await;
    let e = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Unwetter").await;
    for _ in 0..2 {
        melden(&elw1).await;
        abgleichen(&elw1).await;
        melden(&elw2).await;
        abgleichen(&elw2).await;
    }
    let k: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    let ich_elw1 = kennung_von(&elw1).await;
    let ich_hub = kennung_von(&hub).await;
    assert_eq!(fuehrer(&elw2, &k).await, ich_elw1);
    let (s, v) = common::anfrage_json(
        &elw1.app,
        "POST",
        &format!("/api/incidents/{e}/command/hand-over"),
        &elw1.admin,
        Some(&json!({"an": ich_hub})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    for _ in 0..2 {
        melden(&elw1).await;
        abgleichen(&hub).await;
        melden(&elw2).await;
        abgleichen(&elw2).await;
    }
    assert_eq!(fuehrer(&hub, &k).await, ich_hub);
    assert_eq!(fuehrer(&elw2, &k).await, ich_hub);
    let (hinweis, quelle): (Option<String>, Option<String>) =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT s.hinweis, k.gegenueber_kennung FROM einsatz_spiegel s \
             JOIN einsatz e ON e.id = s.einsatz_id \
             LEFT JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
             LEFT JOIN instanz_kopplung k ON k.id = o.kopplung_id WHERE e.kennung = '{k}'"
        )))
        .fetch_one(&elw2.pool)
        .await
        .unwrap();
    assert_eq!(hinweis, None, "kein Hinweis „nicht gekoppelt“");
    assert_eq!(
        quelle.as_deref(),
        Some(ich_hub.as_str()),
        "der Spiegel kommt vom Hub"
    );
}

// ── Ursprungskennung (D5) ────────────────────────────────────────────────────────────────────

/// Hub mit dem Konto „anna“ und dem Fahrzeug „Rotkreuz Nord 1/83-1“, beide ELW beim Hub
/// gekoppelt und beliefert, dazu vor Ort miteinander (ELW 2 meldet sich bei ELW 1).
async fn hub_und_zwei_elw() -> (Instanz, Instanz, Instanz) {
    let hub = instanz().await;
    schluessel(&hub).await;
    konto(&hub, "anna").await;
    exec(
        &hub.pool,
        "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Rotkreuz Nord 1/83-1')",
    )
    .await;
    let elw1 = instanz_tls().await;
    let elw2 = instanz().await;
    koppeln(&hub, &elw1).await;
    koppeln(&hub, &elw2).await;
    melden(&elw1).await;
    melden(&elw2).await;
    schluessel(&elw1).await;
    let code = code_vor_ort(&elw1).await;
    let (s, v) = einloesen(&elw2, &elw1, &code).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    (hub, elw1, elw2)
}

async fn ursprung_von(i: &Instanz, art: &str, lokal: i64) -> Option<String> {
    eine(
        &i.pool,
        &format!(
            "SELECT ursprung FROM stammdaten_herkunft WHERE art = '{art}' \
             AND lokaler_schluessel = '{lokal}'"
        ),
    )
    .await
}

#[tokio::test]
async fn ein_konto_vom_hub_traegt_an_beiden_elw_denselben_ursprung() {
    let (hub, elw1, elw2) = hub_und_zwei_elw().await;
    let anna_hub = lokale_id(&hub, "benutzer", "benutzername", "anna").await;
    let anna1 = lokale_id(&elw1, "benutzer", "benutzername", "anna").await;
    let anna2 = lokale_id(&elw2, "benutzer", "benutzername", "anna").await;
    let erwartet = format!("{}/{anna_hub}", kennung_von(&hub).await);
    assert_eq!(
        ursprung_von(&elw1, "konto", anna1).await,
        Some(erwartet.clone())
    );
    assert_eq!(ursprung_von(&elw2, "konto", anna2).await, Some(erwartet));
}

#[tokio::test]
async fn eine_lieferung_mit_protokoll_3_berichtigt_den_ursprung_aelterer_zeilen() {
    let (hub, _elw1, elw2) = hub_und_zwei_elw().await;
    let anna_hub = lokale_id(&hub, "benutzer", "benutzername", "anna").await;
    let anna2 = lokale_id(&elw2, "benutzer", "benutzername", "anna").await;
    exec(
        &elw2.pool,
        "UPDATE stammdaten_herkunft SET ursprung = 'veraltet'",
    )
    .await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_protokoll = 2 WHERE art = 'standard'",
    )
    .await;
    for _ in 0..3 {
        melden(&elw2).await;
    }
    assert_eq!(
        ursprung_von(&elw2, "konto", anna2).await,
        Some(format!("{}/{anna_hub}", kennung_von(&hub).await))
    );
}

#[tokio::test]
async fn im_spiegel_vor_ort_gelten_konto_rolle_und_fahrzeug_vom_hub_als_dieselben() {
    let (_hub, elw1, elw2) = hub_und_zwei_elw().await;
    let e = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Hochwasser").await;
    let anna1 = lokale_id(&elw1, "benutzer", "benutzername", "anna").await;
    let anna2 = lokale_id(&elw2, "benutzer", "benutzername", "anna").await;
    common::rolle_setzen(&elw1.app, &elw1.admin, e, anna1, "einsatzleitung").await;
    let fz1 = lokale_id(&elw1, "fahrzeug", "funkrufname", "Rotkreuz Nord 1/83-1").await;
    let fz2 = lokale_id(&elw2, "fahrzeug", "funkrufname", "Rotkreuz Nord 1/83-1").await;
    let (s, v) = common::anfrage(
        &elw1.app,
        "POST",
        &format!("/api/incidents/{e}/vehicles"),
        &elw1.admin,
        Some(&format!(r#"{{"fahrzeug_id":{fz1}}}"#)),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    // Ein geliehenes Fahrzeug nur an ELW 1.
    let (s, v) = common::anfrage_json(
        &elw1.app,
        "POST",
        "/api/vehicles",
        &elw1.admin,
        Some(&json!({"funkrufname": "Geliehen 1"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let geliehen = v["id"].as_i64().unwrap();
    let (s, v) = common::anfrage(
        &elw1.app,
        "POST",
        &format!("/api/incidents/{e}/vehicles"),
        &elw1.admin,
        Some(&format!(r#"{{"fahrzeug_id":{geliehen}}}"#)),
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    for _ in 0..2 {
        abgleichen(&elw2).await;
    }
    let k: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    let s2: i64 = eine(
        &elw2.pool,
        &format!("SELECT id FROM einsatz WHERE kennung = '{k}'"),
    )
    .await;
    let fahrzeuge: Vec<Option<i64>> = sqlx::query_scalar(
        "SELECT fahrzeug_id FROM einsatz_fahrzeug WHERE einsatz_id = ? ORDER BY id",
    )
    .bind(s2)
    .fetch_all(&elw2.pool)
    .await
    .unwrap();
    assert_eq!(
        fahrzeuge,
        vec![Some(fz2), None],
        "vom Hub dasselbe, geliehen ohne Verweis"
    );
    let rolle: String = eine(
        &elw2.pool,
        &format!(
            "SELECT einsatz_rolle FROM einsatz_mitgliedschaft WHERE einsatz_id = {s2} \
             AND benutzer_id = {anna2}"
        ),
    )
    .await;
    assert_eq!(rolle, "einsatzleitung");
    // Stellvertreter gibt es nur für Konten allein an ELW 1 (etwa dessen lokalen Admin).
    let stellvertreter: i64 = eine(
        &elw2.pool,
        "SELECT COUNT(*) FROM spiegel_konto sk JOIN benutzer b ON b.id = sk.benutzer_id \
         WHERE b.anzeigename = 'anna'",
    )
    .await;
    assert_eq!(stellvertreter, 0, "kein Stellvertreter für Anna");
}

#[tokio::test]
async fn ein_antrag_vom_elw_vor_ort_laeuft_im_namen_desselben_kontos() {
    let (_hub, elw1, elw2) = hub_und_zwei_elw().await;
    let e = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Hochwasser").await;
    let anna1 = lokale_id(&elw1, "benutzer", "benutzername", "anna").await;
    common::rolle_setzen(&elw1.app, &elw1.admin, e, anna1, "fuehrungspersonal").await;
    for _ in 0..2 {
        abgleichen(&elw2).await;
    }
    let k: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    let s2: i64 = eine(
        &elw2.pool,
        &format!("SELECT id FROM einsatz WHERE kennung = '{k}'"),
    )
    .await;
    // Ohne bestätigte Platte kommt Annas Passwort nicht mit; an ELW 2 ein lokales.
    let hilfe = konto(&elw2, "hilfe").await;
    exec(
        &elw2.pool,
        "UPDATE benutzer SET passwort_hash = (SELECT passwort_hash FROM benutzer \
         WHERE benutzername = 'hilfe'), passwort_wechsel_pflicht = 0 WHERE benutzername = 'anna'",
    )
    .await;
    let anna = common::login_cookie(&elw2.app, "anna", "hilfe-pw-123").await;

    let (st, v) = common::anfrage_json(
        &elw2.app,
        "POST",
        &format!("/api/incidents/{s2}/etb"),
        &anna,
        Some(
            &json!({ "typ": "meldung", "inhalt": "Vom ELW 2", "von": "ELW 2", "an": "EL",
                      "client_id": "vo-1" }),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    // „hilfe“ ist ein Konto nur an ELW 2; die Rolle bekommt es direkt am Spiegel.
    {
        let mut tx = elw2.pool.begin().await.unwrap();
        for sql in [
            "INSERT INTO spiegel_uebernahme (id) VALUES (1)".to_string(),
            format!(
                "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
                 VALUES ({s2}, {hilfe}, 'fuehrungspersonal')"
            ),
            "DELETE FROM spiegel_uebernahme".to_string(),
        ] {
            sqlx::query(sqlx::AssertSqlSafe(sql))
                .execute(&mut *tx)
                .await
                .unwrap();
        }
        tx.commit().await.unwrap();
    }
    exec(
        &elw2.pool,
        "UPDATE benutzer SET passwort_wechsel_pflicht = 0 WHERE benutzername = 'hilfe'",
    )
    .await;
    let hilfe_cookie = common::login_cookie(&elw2.app, "hilfe", "hilfe-pw-123").await;
    let (st, v) = common::anfrage_json(
        &elw2.app,
        "POST",
        &format!("/api/incidents/{s2}/etb"),
        &hilfe_cookie,
        Some(
            &json!({ "typ": "meldung", "inhalt": "Von Hilfe", "von": "ELW 2", "an": "EL",
                      "client_id": "vo-2" }),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    for _ in 0..3 {
        abgleichen(&elw2).await;
    }
    let verfasser: String = eine(
        &elw1.pool,
        &format!(
            "SELECT b.benutzername FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id \
             WHERE e.einsatz_id = {e} AND e.inhalt = 'Vom ELW 2'"
        ),
    )
    .await;
    assert_eq!(verfasser, "anna");
    let grund: String = eine(
        &elw2.pool,
        "SELECT grund FROM spiegel_antrag WHERE client_id = 'vo-2'",
    )
    .await;
    assert_eq!(grund, "Konto am Führer unbekannt.");
    let im_spiegel: i64 = eine(
        &elw2.pool,
        &format!(
            "SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {s2} AND inhalt = 'Vom ELW 2'"
        ),
    )
    .await;
    assert_eq!(im_spiegel, 1, "übernommen und zurückgespiegelt");
}

// ── Antragskonto über die Direktkopplung (LLH-2183, INST-09) ───────────────────────────────────

/// ELW 1 führt einen Einsatz mit Anna als Führungspersonal; liefert (ELW 1, Einsatz, Kennung, Anna).
async fn vor_ort_antrag_lage() -> (Instanz, Instanz, Instanz, i64, String, i64) {
    let (hub, elw1, elw2) = hub_und_zwei_elw().await;
    let e = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Hochwasser").await;
    let anna1 = lokale_id(&elw1, "benutzer", "benutzername", "anna").await;
    common::rolle_setzen(&elw1.app, &elw1.admin, e, anna1, "fuehrungspersonal").await;
    exec(
        &elw1.pool,
        &format!("UPDATE einsatz SET kennung = 'test/{e}' WHERE id = {e} AND kennung IS NULL"),
    )
    .await;
    let k: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    (hub, elw1, elw2, e, k, anna1)
}

async fn konto_ursprung_von(i: &Instanz, konto: i64) -> String {
    let mut conn = i.pool.acquire().await.unwrap();
    lifeline_hub::instanz::spiegel::abbildung::konto_ursprung(&mut conn, konto)
        .await
        .unwrap()
        .expect("Ursprung")
}

fn konto_angabe(gegen_id: Option<i64>, ursprung: Option<String>) -> KontoAngabe {
    KontoAngabe {
        id: 424_242,
        anzeigename: "Gegenstelle".into(),
        gegen_id,
        ursprung,
    }
}

#[tokio::test]
async fn gegen_id_ueber_vor_ort_zaehlt_nicht() {
    let (_hub, elw1, _elw2, _e, k, anna1) = vor_ort_antrag_lage().await;
    let a = etb_antrag(1, &k, "vo-gegen-id", konto_angabe(Some(anna1), None));
    let q = antrag_ausfuehren(&elw1, "vor_ort", false, &a).await;
    assert_eq!(q.ergebnis, "abgelehnt");
    assert_eq!(q.grund.as_deref(), Some("Konto am Führer unbekannt."));
}

#[tokio::test]
async fn ursprung_eines_nicht_mitglieds_wird_abgelehnt() {
    let (_hub, elw1, _elw2, e, k, _anna1) = vor_ort_antrag_lage().await;
    let org: i64 = eine(
        &elw1.pool,
        &format!("SELECT org_id FROM einsatz WHERE id = {e}"),
    )
    .await;
    let fremd = sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, \
         org_rolle) VALUES (?, 'Nicht dabei', 'nichtdabei', 'x', 'keiner', 'keine')",
    )
    .bind(org)
    .execute(&elw1.pool)
    .await
    .unwrap()
    .last_insert_rowid();
    let u = konto_ursprung_von(&elw1, fremd).await;
    let a = etb_antrag(2, &k, "vo-fremd", konto_angabe(None, Some(u)));
    let q = antrag_ausfuehren(&elw1, "vor_ort", false, &a).await;
    assert_eq!(q.ergebnis, "abgelehnt");
    assert_eq!(
        q.grund.as_deref(),
        Some("Konto ist am Führer nicht Mitglied des Einsatzes.")
    );
    let n: i64 = eine(
        &elw1.pool,
        &format!("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {e} AND inhalt = 'vo-fremd'"),
    )
    .await;
    assert_eq!(n, 0, "nichts angelegt");
}

#[tokio::test]
async fn ursprung_eines_mitglieds_wird_ausgefuehrt() {
    let (_hub, elw1, _elw2, e, k, anna1) = vor_ort_antrag_lage().await;
    let u = konto_ursprung_von(&elw1, anna1).await;
    let a = etb_antrag(3, &k, "vo-anna", konto_angabe(None, Some(u)));
    let q = antrag_ausfuehren(&elw1, "vor_ort", false, &a).await;
    assert_eq!(q.ergebnis, "uebernommen", "{:?}", q.grund);
    let erfasser: i64 = eine(
        &elw1.pool,
        &format!(
            "SELECT erfasser_id FROM etb_eintrag WHERE einsatz_id = {e} AND inhalt = 'vo-anna'"
        ),
    )
    .await;
    assert_eq!(erfasser, anna1);
}

// ── Entdeckung im LAN (D6) ───────────────────────────────────────────────────────────────────

/// Ein Sucher, der immer dieselben Instanzen „findet“, nach `dauer` und mit Zähler. Eigene Netze
/// standardmäßig nur Loopback, weil die Tests über `127.0.0.1` laufen.
struct Attrappe {
    liste: Vec<lifeline_hub::instanz::entdeckung::InstanzGefunden>,
    netze: Vec<ipnet::IpNet>,
    dauer: std::time::Duration,
    suchen: Arc<Mutex<usize>>,
}

impl lifeline_hub::instanz::entdeckung::Sucher for Attrappe {
    fn suche(
        &self,
        _dauer: std::time::Duration,
        _vorrang: &[[u8; 32]],
    ) -> Vec<lifeline_hub::instanz::entdeckung::InstanzGefunden> {
        *self.suchen.lock().unwrap() += 1;
        std::thread::sleep(self.dauer);
        self.liste.clone()
    }

    fn eigene_netze(&self) -> Vec<ipnet::IpNet> {
        self.netze.clone()
    }
}

async fn gefunden(
    i: &Instanz,
    adresse: &str,
) -> lifeline_hub::instanz::entdeckung::InstanzGefunden {
    let ident = lifeline_hub::instanz::identitaet::load_or_create(&i.pool)
        .await
        .unwrap();
    lifeline_hub::instanz::entdeckung::InstanzGefunden {
        kennung: ident.kennung.clone(),
        name: "ELW 1".into(),
        fingerabdruck: ident.fingerabdruck(),
        protokoll: lifeline_hub::instanz::PROTOKOLL,
        adressen: vec![adresse.to_string()],
        gekoppelt: false,
        mehrfach: false,
        quelle: ident.kennung.clone(),
        signatur: None,
    }
}

/// Wie [`gefunden`], aber von `i` signiert über `signiert` zum Zeitpunkt `t` (LLH-2341); mDNS
/// liefert dabei `adresse`.
async fn gefunden_signiert(
    i: &Instanz,
    adresse: &str,
    signiert: &[&str],
    t: i64,
) -> lifeline_hub::instanz::entdeckung::InstanzGefunden {
    let ident = lifeline_hub::instanz::identitaet::load_or_create(&i.pool)
        .await
        .unwrap();
    let mut g = gefunden(i, adresse).await;
    let signiert: Vec<String> = signiert.iter().map(|a| a.to_string()).collect();
    g.signatur = Some(lifeline_hub::instanz::entdeckung::signiere(
        &ident, &signiert, t,
    ));
    g
}

async fn attrappe(i: &Instanz, liste: Vec<lifeline_hub::instanz::entdeckung::InstanzGefunden>) {
    attrappe_mit(i, liste, "127.0.0.0/8", std::time::Duration::ZERO).await;
}

/// Wie [`attrappe`], mit eigenem Netz und Suchdauer; liefert den Zähler der Suchen.
async fn attrappe_mit(
    i: &Instanz,
    liste: Vec<lifeline_hub::instanz::entdeckung::InstanzGefunden>,
    netz: &str,
    dauer: std::time::Duration,
) -> Arc<Mutex<usize>> {
    let ich = lifeline_hub::instanz::identitaet::load_or_create(&i.pool)
        .await
        .unwrap()
        .kennung;
    let suchen = Arc::new(Mutex::new(0));
    let a = Attrappe {
        liste,
        netze: vec![netz.parse().unwrap()],
        dauer,
        suchen: suchen.clone(),
    };
    lifeline_hub::instanz::entdeckung::set_sucher(&i.pool, &ich, Arc::new(a))
        .await
        .unwrap();
    suchen
}

/// Wartet, bis `bedingung` gilt (das Neuauflösen läuft im Hintergrund, LLH-2181); höchstens 15 s.
async fn warte_bis<F, Fut>(was: &str, mut bedingung: F)
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = bool>,
{
    let ende = std::time::Instant::now() + std::time::Duration::from_secs(15);
    while !bedingung().await {
        assert!(std::time::Instant::now() < ende, "nach 15 s nicht: {was}");
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}

async fn adresse_von(i: &Instanz) -> String {
    eine(&i.pool, "SELECT gegenueber_adresse FROM instanz_kopplung").await
}

#[tokio::test]
async fn die_liste_im_netz_gefunden_ohne_eigene_und_mit_markierung() {
    let elw1 = instanz_tls().await;
    let elw2 = instanz().await;
    // Schalter aus: Hinweis, keine Einträge.
    let (s, v) = common::anfrage(
        &elw2.app,
        "GET",
        "/api/admin/instance/lan",
        &elw2.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["aus"], true);
    assert_eq!(v["gefunden"], json!([]));
    let eigen = gefunden(&elw2, "https://10.0.0.2:8443").await;
    attrappe(&elw2, vec![gefunden(&elw1, &elw1.adresse).await, eigen]).await;
    let (s, v) = common::anfrage(
        &elw2.app,
        "GET",
        "/api/admin/instance/lan",
        &elw2.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(v["aus"], false);
    let liste = v["gefunden"].as_array().unwrap();
    assert_eq!(liste.len(), 1, "ohne die eigene: {v}");
    assert_eq!(liste[0]["kennung"], kennung_von(&elw1).await);
    assert_eq!(liste[0]["gekoppelt"], false);
    // Gewählte Adresse einlösen wie eine eingetippte, danach „schon gekoppelt“.
    schluessel(&elw1).await;
    let code = code_vor_ort(&elw1).await;
    let adresse = liste[0]["adressen"][0].as_str().unwrap().to_string();
    let (s, v) = common::anfrage_json(
        &elw2.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw2.admin,
        Some(&json!({"adresse": adresse, "code": code})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (_, v) = common::anfrage(
        &elw2.app,
        "GET",
        "/api/admin/instance/lan",
        &elw2.admin,
        None,
    )
    .await;
    assert_eq!(v["gefunden"][0]["gekoppelt"], true);
    // Nicht-Admin: 403.
    let konto_id = konto(&elw2, "leser").await;
    let _ = konto_id;
    exec(
        &elw2.pool,
        "UPDATE benutzer SET passwort_wechsel_pflicht = 0 WHERE benutzername = 'leser'",
    )
    .await;
    let leser = common::login_cookie(&elw2.app, "leser", "leser-pw-123").await;
    let (s, _) = common::anfrage(&elw2.app, "GET", "/api/admin/instance/lan", &leser, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn eine_gefaelschte_ankuendigung_begruendet_keine_kopplung() {
    // Ein Gerät kündigt sich mit Kennung und Name von ELW 1 an, ist aber eine andere Instanz.
    let elw1 = instanz_tls().await;
    let faelscher = instanz_tls().await;
    let elw2 = instanz().await;
    schluessel(&elw1).await;
    let code = code_vor_ort(&elw1).await;
    attrappe(&elw2, vec![gefunden(&elw1, &faelscher.adresse).await]).await;
    let (s, v) = einloesen(&elw2, &faelscher, &code).await;
    assert!(
        s == StatusCode::UNPROCESSABLE_ENTITY || s == StatusCode::CONFLICT,
        "{s} {v}"
    );
    assert!(kopplungen(&elw2).await.is_empty());
}

#[tokio::test]
async fn eine_direktkopplung_findet_ihre_gegenstelle_unter_neuer_adresse() {
    let (elw1, elw2) = vor_ort().await;
    // ELW 1 ist unter der gespeicherten Adresse nicht mehr da (neue IP per DHCP).
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    attrappe(&elw2, vec![gefunden(&elw1, &elw1.adresse).await]).await;
    let vorher: Option<String> = eine(
        &elw1.pool,
        "SELECT zuletzt_gesehen_at FROM instanz_kopplung",
    )
    .await;
    tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
    melden(&elw2).await;
    warte_bis("neue Adresse", || async {
        adresse_von(&elw2).await == elw1.adresse
    })
    .await;
    assert!(aktionen(&elw2)
        .await
        .contains(&"instanz_adresse_geaendert".to_string()));
    warte_bis("gleich dort gemeldet", || async {
        kopplungen(&elw2).await[0].get("letzter_fehler").is_none()
    })
    .await;
    let nachher: Option<String> = eine(
        &elw1.pool,
        "SELECT zuletzt_gesehen_at FROM instanz_kopplung",
    )
    .await;
    assert_ne!(vorher, nachher, "gleich dort gemeldet");
}

#[tokio::test]
async fn unter_der_neuen_adresse_ohne_signierte_antwort_bleibt_die_alte() {
    let (elw1, elw2) = vor_ort().await;
    let alt = "https://127.0.0.1:9";
    exec(
        &elw2.pool,
        &format!("UPDATE instanz_kopplung SET gegenueber_adresse = '{alt}'"),
    )
    .await;
    // Unter der „neuen“ Adresse antwortet ein Gerät ohne Signatur von ELW 1.
    let (fremd, _) = vermittler_ohne_signatur().await;
    attrappe(&elw2, vec![gefunden(&elw1, &fremd).await]).await;
    melden(&elw2).await;
    warte_bis("Grund der Probe an der Kopplung", || async {
        kopplungen(&elw2).await[0]["letzter_fehler"]
            .as_str()
            .is_some_and(|f| f.starts_with("Antwort ungültig"))
    })
    .await;
    assert_eq!(adresse_von(&elw2).await, alt);
}

#[tokio::test]
async fn eine_adresse_ausserhalb_der_netze_wird_nie_angefragt() {
    let (elw1, elw2) = vor_ort().await;
    let alt = "https://127.0.0.1:9";
    exec(
        &elw2.pool,
        &format!("UPDATE instanz_kopplung SET gegenueber_adresse = '{alt}'"),
    )
    .await;
    // ELW 1 ist unter seiner echten Adresse und einer zählenden Gegenstelle angekündigt, beide
    // nicht in den eigenen Netzen.
    let verbindungen = Arc::new(Mutex::new(0usize));
    let zaehler = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let zaehler_adresse = format!("https://{}", zaehler.local_addr().unwrap());
    {
        let verbindungen = verbindungen.clone();
        tokio::spawn(async move {
            while let Ok((_verbindung, _)) = zaehler.accept().await {
                *verbindungen.lock().unwrap() += 1;
            }
        });
    }
    let mut eintrag = gefunden(&elw1, &elw1.adresse).await;
    eintrag.adressen.push(zaehler_adresse);
    let suchen = attrappe_mit(
        &elw2,
        vec![eintrag],
        "10.0.0.0/8",
        std::time::Duration::ZERO,
    )
    .await;
    melden(&elw2).await;
    warte_bis("gesucht", || async { *suchen.lock().unwrap() == 1 }).await;
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    assert_eq!(
        *verbindungen.lock().unwrap(),
        0,
        "keine Anfrage außerhalb der Netze"
    );
    assert_eq!(adresse_von(&elw2).await, alt);
    assert!(!aktionen(&elw2)
        .await
        .contains(&"instanz_adresse_geaendert".to_string()));
}

#[tokio::test]
async fn der_meldelauf_wartet_nicht_auf_das_neuaufloesen() {
    let (elw1, elw2) = vor_ort().await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    attrappe_mit(
        &elw2,
        vec![gefunden(&elw1, &elw1.adresse).await],
        "127.0.0.0/8",
        std::time::Duration::from_secs(3),
    )
    .await;
    let start = std::time::Instant::now();
    melden(&elw2).await;
    assert!(
        start.elapsed() < std::time::Duration::from_secs(1),
        "{:?}",
        start.elapsed()
    );
    // Der Job findet ELW 1 danach trotzdem.
    warte_bis("neue Adresse", || async {
        adresse_von(&elw2).await == elw1.adresse
    })
    .await;
}

#[tokio::test]
async fn ein_laufendes_neuaufloesen_startet_keinen_zweiten_job() {
    let (elw1, elw2) = vor_ort().await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    // Angekündigt nur unter einer Adresse ohne Gegenstelle: der Job findet nichts.
    let suchen = attrappe_mit(
        &elw2,
        vec![gefunden(&elw1, "https://127.0.0.1:9").await],
        "127.0.0.0/8",
        std::time::Duration::from_secs(1),
    )
    .await;
    melden(&elw2).await;
    melden(&elw2).await;
    tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
    assert_eq!(*suchen.lock().unwrap(), 1);
}

// ── Störer im Netz (LLH-2235) ────────────────────────────────────────────────────────────────

/// Mehr als `PROBEN_MAX` Störquellen kündigen Kennung und Fingerabdruck von ELW 1 mit toten
/// Adressen an, ohne oder mit falscher Signatur, vor der echten signierten Ankündigung: das
/// Neuauflösen probt die signierte zuerst und findet ELW 1 (LLH-2341). Ohne Signatur käme die
/// echte Adresse hinter `PROBEN_MAX` nie dran.
#[tokio::test]
async fn zwanzig_stoerquellen_mit_kopierter_kennung_halten_das_neuaufloesen_nicht_auf() {
    let (elw1, elw2) = vor_ort().await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    let mut liste = Vec::new();
    for n in 0..20u8 {
        let tot = format!("https://127.0.1.{}:9", n + 1);
        let mut stoerer = gefunden(&elw1, &tot).await;
        stoerer.quelle = format!("stoerer-{n}");
        if n % 2 == 1 {
            // Kopierte Signatur der echten Ankündigung mit eigener Adresse in `a`: ungültig.
            let mut s = gefunden_signiert(&elw1, &tot, &[&elw1.adresse], 1)
                .await
                .signatur
                .unwrap();
            s.a = tot.trim_start_matches("https://").to_string();
            stoerer.signatur = Some(s);
        }
        liste.push(stoerer);
    }
    assert!(liste.len() > lifeline_hub::instanz::entdeckung::PROBEN_MAX);
    liste.push(gefunden_signiert(&elw1, &elw1.adresse, &[&elw1.adresse], 10).await);
    attrappe(&elw2, liste).await;
    let start = std::time::Instant::now();
    melden(&elw2).await;
    warte_bis("neue Adresse", || async {
        adresse_von(&elw2).await == elw1.adresse
    })
    .await;
    assert!(
        start.elapsed() < std::time::Duration::from_secs(3),
        "{:?}",
        start.elapsed()
    );
}

/// Eine wiedergegebene Ankündigung von ELW 1, die mDNS unter fremder Adresse liefert: die fremde
/// Adresse wird nie angefragt, geprobt wird nur, was ELW 1 signiert hat (LLH-2341).
#[tokio::test]
async fn eine_wiedergegebene_ankuendigung_mit_fremder_adresse_wird_verworfen() {
    let (elw1, elw2) = vor_ort().await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    let (fremd, gesehen) = vermittler(&elw1.adresse).await;
    let mut replay = gefunden_signiert(&elw1, &fremd, &[&elw1.adresse], 10).await;
    replay.quelle = "fremd".into();
    attrappe(&elw2, vec![replay]).await;
    melden(&elw2).await;
    warte_bis("neue Adresse", || async {
        adresse_von(&elw2).await == elw1.adresse
    })
    .await;
    assert!(
        gesehen.lock().unwrap().is_empty(),
        "{:?}",
        gesehen.lock().unwrap()
    );
}

/// Eine angekündigte Adresse, die Verbindungen annimmt und nie antwortet, frisst die Frist des
/// Neuauflösens nicht: die nächste Probe startet spätestens nach `PROBE_STAFFEL`.
#[tokio::test]
async fn eine_haengende_adresse_haelt_das_neuaufloesen_nicht_auf() {
    let (elw1, elw2) = vor_ort().await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    // Zwei Störer vor der echten Ankündigung; jeder nimmt die Verbindung an und schweigt, hält
    // eine Probe also bis zum Timeout des Clients fest, nacheinander über die Frist von 10 s hinaus.
    let mut liste = Vec::new();
    for i in 0..2 {
        let haengt = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let haengt_adresse = format!("https://{}", haengt.local_addr().unwrap());
        tokio::spawn(async move {
            let mut offen = Vec::new();
            while let Ok((verbindung, _)) = haengt.accept().await {
                offen.push(verbindung);
            }
        });
        let mut stoerer = gefunden(&elw1, &haengt_adresse).await;
        stoerer.quelle = format!("haengt-{i}");
        liste.push(stoerer);
    }
    liste.push(gefunden(&elw1, &elw1.adresse).await);
    attrappe(&elw2, liste).await;
    let start = std::time::Instant::now();
    melden(&elw2).await;
    warte_bis("neue Adresse", || async {
        adresse_von(&elw2).await == elw1.adresse
    })
    .await;
    assert!(
        start.elapsed() < std::time::Duration::from_secs(3),
        "{:?}",
        start.elapsed()
    );
}

/// Eine hängende Adresse unterdrückt den Grund einer ungültig antwortenden nicht: die Proben enden
/// vor der Frist und hinterlassen ihn an der Kopplung.
#[tokio::test]
async fn eine_haengende_adresse_unterdrueckt_den_grund_einer_ungueltigen_nicht() {
    let (elw1, elw2) = vor_ort().await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    let haengt = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let haengt_adresse = format!("https://{}", haengt.local_addr().unwrap());
    tokio::spawn(async move {
        let mut offen = Vec::new();
        while let Ok((verbindung, _)) = haengt.accept().await {
            offen.push(verbindung);
        }
    });
    let (fremd, _) = vermittler_ohne_signatur().await;
    let schweigt = vermittler_schweigt().await;
    let mut stoerer = gefunden(&elw1, &haengt_adresse).await;
    stoerer.quelle = "haengt".into();
    let mut stumm = gefunden(&elw1, &schweigt).await;
    stumm.quelle = "schweigt".into();
    // Die stumme Gegenstelle hält ihre Probe über die Frist hinaus; die hängende scheitert nach
    // dem Connect-Timeout mit „nicht erreichbar“ und verdrängt den Grund der ungültigen nicht.
    attrappe(&elw2, vec![stoerer, stumm, gefunden(&elw1, &fremd).await]).await;
    melden(&elw2).await;
    warte_bis("Grund der Probe an der Kopplung", || async {
        kopplungen(&elw2).await[0]["letzter_fehler"]
            .as_str()
            .is_some_and(|f| f.starts_with("Antwort ungültig"))
    })
    .await;
}

/// Gleichzeitige Suchen einer Instanz teilen sich eine: höchstens ein Suchthread, egal wie viele
/// Direktkopplungen gleichzeitig scheitern oder wie oft die Liste geöffnet wird.
#[tokio::test]
async fn gleichzeitige_suchen_teilen_sich_eine() {
    let (elw1, elw2) = vor_ort().await;
    let suchen = attrappe_mit(
        &elw2,
        vec![gefunden(&elw1, &elw1.adresse).await],
        "127.0.0.0/8",
        std::time::Duration::from_millis(500),
    )
    .await;
    let alle = futures::future::join_all((0..5).map(|_| {
        lifeline_hub::instanz::entdeckung::suche(
            &elw2.pool,
            lifeline_hub::instanz::entdeckung::SUCHDAUER,
            None,
        )
    }))
    .await;
    assert_eq!(*suchen.lock().unwrap(), 1);
    for liste in alle {
        assert_eq!(liste.unwrap().gefunden.len(), 1);
    }
}

/// Eine beendete Suche wird nicht wiederverwendet: die nächste sucht neu.
#[tokio::test]
async fn nach_einer_suche_sucht_die_naechste_neu() {
    let (elw1, elw2) = vor_ort().await;
    let suchen = attrappe_mit(
        &elw2,
        vec![gefunden(&elw1, &elw1.adresse).await],
        "127.0.0.0/8",
        std::time::Duration::ZERO,
    )
    .await;
    for _ in 0..2 {
        lifeline_hub::instanz::entdeckung::suche(
            &elw2.pool,
            lifeline_hub::instanz::entdeckung::SUCHDAUER,
            None,
        )
        .await
        .unwrap();
    }
    assert_eq!(*suchen.lock().unwrap(), 2);
}

/// Ein Neuauflösen, das vor einem neuen Einlösen begann, überschreibt dessen Adresse nicht und
/// hinterlässt keine Spur.
#[tokio::test]
async fn ein_veraltetes_neuaufloesen_ueberschreibt_die_neue_adresse_nicht() {
    let (elw1, elw2) = vor_ort().await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    let suchen = attrappe_mit(
        &elw2,
        vec![gefunden(&elw1, &elw1.adresse).await],
        "127.0.0.0/8",
        std::time::Duration::from_secs(1),
    )
    .await;
    melden(&elw2).await;
    // Während der Job sucht, löst der Admin neu ein (hier: neue Adresse, Zähler zurück).
    let neu = "https://127.0.0.1:7";
    exec(
        &elw2.pool,
        &format!(
            "UPDATE instanz_kopplung SET gegenueber_adresse = '{neu}', fehlversuche = 0, \
             letzter_fehler = NULL"
        ),
    )
    .await;
    warte_bis("gesucht", || async { *suchen.lock().unwrap() == 1 }).await;
    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
    assert_eq!(adresse_von(&elw2).await, neu);
    assert!(!aktionen(&elw2)
        .await
        .contains(&"instanz_adresse_geaendert".to_string()));
}

/// Der Grund eines gescheiterten Neuauflösens überschreibt nicht, was seither gelang.
#[tokio::test]
async fn ein_veralteter_fehler_des_neuaufloesens_bleibt_liegen() {
    let (elw1, elw2) = vor_ort().await;
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    let (fremd, _) = vermittler_ohne_signatur().await;
    let suchen = attrappe_mit(
        &elw2,
        vec![gefunden(&elw1, &fremd).await],
        "127.0.0.0/8",
        std::time::Duration::from_secs(1),
    )
    .await;
    melden(&elw2).await;
    // Während der Job sucht, kommt eine Meldung durch.
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET fehlversuche = 0, letzter_fehler = NULL",
    )
    .await;
    warte_bis("gesucht", || async { *suchen.lock().unwrap() == 1 }).await;
    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
    let fehler: Option<String> =
        eine(&elw2.pool, "SELECT letzter_fehler FROM instanz_kopplung").await;
    assert_eq!(fehler, None);
}

/// Ein HTTPS-Gerät, das TLS annimmt und auf keine Anfrage antwortet.
async fn vermittler_schweigt() -> String {
    let (cert, key) =
        lifeline_hub::tls::rcgen_pem(&["localhost".into(), "127.0.0.1".into()]).unwrap();
    let config =
        axum_server::tls_rustls::RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes())
            .await
            .unwrap();
    let app = axum::Router::new().fallback(|| std::future::pending::<()>());
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let adresse = format!("https://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        axum_server::from_tcp_rustls(listener, config)
            .unwrap()
            .serve(app.into_make_service())
            .await
            .unwrap();
    });
    adresse
}

/// Ein HTTPS-Gerät, das auf alles mit 200 und einem leeren JSON antwortet, ohne Signatur.
async fn vermittler_ohne_signatur() -> (String, ()) {
    let (cert, key) =
        lifeline_hub::tls::rcgen_pem(&["localhost".into(), "127.0.0.1".into()]).unwrap();
    let config =
        axum_server::tls_rustls::RustlsConfig::from_pem(cert.into_bytes(), key.into_bytes())
            .await
            .unwrap();
    let app = axum::Router::new().fallback(|| async { axum::Json(json!({})) });
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let adresse = format!("https://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        axum_server::from_tcp_rustls(listener, config)
            .unwrap()
            .serve(app.into_make_service())
            .await
            .unwrap();
    });
    (adresse, ())
}

// ── Befunde aus dem Review vor dem PR ────────────────────────────────────────────────────────

#[tokio::test]
async fn ein_fremdes_geraet_ohne_aussage_unter_der_adresse_passt_nicht() {
    let (elw1, elw2) = vor_ort().await;
    let pin_vorher: String = eine(&elw2.pool, "SELECT tls_zertifikat FROM instanz_kopplung").await;
    let (fremd, _) = vermittler_ohne_signatur().await;
    exec(
        &elw2.pool,
        &format!("UPDATE instanz_kopplung SET gegenueber_adresse = '{fremd}'"),
    )
    .await;
    melden(&elw2).await;
    let k2 = &kopplungen(&elw2).await[0];
    assert_eq!(k2["zertifikat"], "passt_nicht", "{k2}");
    assert_eq!(k2["letzter_fehler"], "Zertifikat passt nicht");
    let pin: String = eine(&elw2.pool, "SELECT tls_zertifikat FROM instanz_kopplung").await;
    assert_eq!(pin, pin_vorher);
    let _ = elw1;
}

#[tokio::test]
async fn das_neuaufloesen_laeuft_je_meldung_hoechstens_einmal() {
    // ELW 1 ist unter zwei Adressen angekündigt. Beide liefern die signierte Aussage, brechen
    // aber jede Meldung ab: ohne Grenze lösten die Adressen einander ohne Ende ab.
    let (elw1, elw2) = vor_ort().await;
    let (cert, key) =
        lifeline_hub::tls::rcgen_pem(&["localhost".into(), "127.0.0.1".into()]).unwrap();
    let fp = lifeline_hub::instanz::identitaet::tls_fingerabdruck_pem(cert.as_bytes()).unwrap();
    lifeline_hub::instanz::identitaet::save_tls_zertifikat(&elw1.pool, Some(&fp))
        .await
        .unwrap();
    let rueckfragen = Arc::new(Mutex::new(0usize));
    let mut adressen = Vec::new();
    for _ in 0..2 {
        let zaehler = rueckfragen.clone();
        let nur_aussage = elw1.app.clone().layer(axum::middleware::from_fn(
            move |req: axum::extract::Request, next: axum::middleware::Next| {
                let zaehler = zaehler.clone();
                async move {
                    if req.uri().path() != "/api/instance/certificate" {
                        panic!("Verbindung bricht ab");
                    }
                    *zaehler.lock().unwrap() += 1;
                    next.run(req).await
                }
            },
        ));
        let frei = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = frei.local_addr().unwrap();
        drop(frei);
        let _handle = tls_starten(nur_aussage, addr, cert.clone(), key.clone()).await;
        adressen.push(format!("https://{addr}"));
    }
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung SET gegenueber_adresse = 'https://127.0.0.1:9'",
    )
    .await;
    let mut eintrag = gefunden(&elw1, &adressen[0]).await;
    eintrag.adressen = adressen.clone();
    attrappe(&elw2, vec![eintrag]).await;
    melden(&elw2).await;
    warte_bis("eine der angekündigten Adressen", || async {
        adressen.contains(&adresse_von(&elw2).await)
    })
    .await;
    // Die Meldung dort bricht ab; danach löst niemand erneut auf.
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    assert_eq!(*rueckfragen.lock().unwrap(), 1, "eine Adresse, ein Versuch");
    let k2 = &kopplungen(&elw2).await[0];
    assert!(k2.get("letzter_fehler").is_some(), "{k2}");
}

#[tokio::test]
async fn die_art_bleibt_solange_gelieferte_geheimnisse_gelten() {
    let (hub, elw) = gekoppelt().await;
    lifeline_hub::instanz::identitaet::save_tls_zertifikat(&hub.pool, Some("ab"))
        .await
        .unwrap();
    for i in [&hub, &elw] {
        exec(
            &i.pool,
            "UPDATE instanz_kopplung_org SET widerrufen_at = '2026-01-01 00:00:00'",
        )
        .await;
    }
    exec(
        &hub.pool,
        "INSERT INTO instanz_geheimnis_lieferung (kopplung_org_id, benutzer_id, geliefert_at) \
         SELECT (SELECT id FROM instanz_kopplung_org), (SELECT MIN(id) FROM benutzer), \
         '2026-01-01 00:00:00'",
    )
    .await;
    let code = code_vor_ort(&hub).await;
    let (s, v) = einloesen(&elw, &hub, &code).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(
        v["error"]
            .as_str()
            .unwrap()
            .contains("schon eine Standardkopplung"),
        "{v}"
    );
    let offen: i64 = eine(
        &hub.pool,
        "SELECT COUNT(*) FROM instanz_kopplungscode WHERE art = 'vor_ort' AND eingeloest_at IS NULL",
    )
    .await;
    assert_eq!(offen, 1, "der Code bleibt einlösbar");
    // Ohne gelieferte Geheimnisse und ohne Org scheitert es nicht mehr an der Art (hier dann am
    // Zertifikat, weil der Hub nur zum Schein TLS hat).
    exec(&hub.pool, "DELETE FROM instanz_geheimnis_lieferung").await;
    let (_, v) = einloesen(&elw, &hub, &code).await;
    assert!(
        !v["error"].as_str().unwrap_or("").contains("schon eine"),
        "{v}"
    );
}

#[tokio::test]
async fn ein_standardcode_an_einer_direktkopplung_nennt_die_bestehende_art() {
    let (elw1, elw2) = vor_ort().await;
    let (s, v) = common::anfrage_json(
        &elw1.app,
        "POST",
        "/api/admin/instance/codes",
        &elw1.admin,
        Some(&json!({"adresse": elw1.adresse})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let (s, v) = einloesen(&elw2, &elw1, v["code"].as_str().unwrap()).await;
    assert_eq!(s, StatusCode::CONFLICT, "{v}");
    assert!(
        v["error"]
            .as_str()
            .unwrap()
            .contains("schon eine Direktkopplung vor Ort"),
        "{v}"
    );
}

#[tokio::test]
async fn schon_gekoppelt_gilt_nur_mit_gueltiger_zuordnung_der_eigenen_org() {
    let (elw1, elw2) = vor_ort().await;
    attrappe(&elw2, vec![gefunden(&elw1, &elw1.adresse).await]).await;
    let lan = |i: &Instanz| {
        let app = i.app.clone();
        let admin = i.admin.clone();
        async move {
            let (s, v) =
                common::anfrage(&app, "GET", "/api/admin/instance/lan", &admin, None).await;
            assert_eq!(s, StatusCode::OK, "{v}");
            v["gefunden"][0]["gekoppelt"].clone()
        }
    };
    assert_eq!(lan(&elw2).await, true);
    exec(
        &elw2.pool,
        "UPDATE instanz_kopplung_org SET widerrufen_at = '2026-01-01 00:00:00'",
    )
    .await;
    assert_eq!(lan(&elw2).await, false);
}

#[tokio::test]
async fn ein_widerruf_der_direktkopplung_holt_die_fuehrung_nicht_zurueck() {
    // Spec `instanz-fuehrung`: Über eine Direktkopplung wechselt die Führung nicht, auch nicht
    // durch das Zurückholen nach einem Widerruf. Sonst führten ELW 1 und ELW 2 denselben Einsatz.
    let (elw1, elw2) = vor_ort().await;
    fuehrung_an(&[&elw1, &elw2]).await;
    let e = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Unwetter").await;
    melden(&elw2).await;
    abgleichen(&elw2).await;
    let k: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    let ich1 = kennung_von(&elw1).await;
    assert_eq!(fuehrer(&elw2, &k).await, ich1);
    let id: i64 = eine(&elw2.pool, "SELECT id FROM instanz_kopplung").await;
    let (s, v) = common::anfrage(
        &elw2.app,
        "POST",
        &format!("/api/admin/instance/pairings/{id}/revoke"),
        &elw2.admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s} {v}");
    assert_eq!(fuehrer(&elw2, &k).await, ich1, "ELW 2 führt nicht selbst");
    let art: String = eine(
        &elw2.pool,
        &format!("SELECT art FROM einsatz_fuehrung WHERE kennung = '{k}'"),
    )
    .await;
    assert_ne!(art, "notuebernahme");
}

// ── Führungswechsel vor Ort: weitere Fälle (LLH-1678) ──────────────────────────────────────────

#[tokio::test]
async fn auch_die_ausstellende_seite_uebernimmt_vor_ort_nur_mit_beweis() {
    let v = vor_ort_mit_einsatz().await;
    // ELW 2 führt nach einer Übergabe.
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/hand-over", v.e1),
        json!({"an": v.ich2}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    runde(&v).await;
    assert_eq!(fuehrer(&v.elw1, &v.kennung).await, v.ich2);
    // Admin A an ELW 1 (Schlüssel aus dem Grundstock, ELW 2 kennt ihn) übernimmt mit Unterschrift.
    let (s, start) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/emergency-takeover/start", v.e1),
        json!({"grund": "ELW 2 ausgefallen"}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{start}");
    let assertion = SoftwarePasskey::new("a", [1u8; 32]).sign(
        start["erklaerung"].as_str().unwrap(),
        ORIGIN,
        RP,
        0x05,
    );
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/emergency-takeover/finish", v.e1),
        json!({"zeremonie": start["zeremonie"], "assertion": assertion}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    assert_eq!(fuehrer(&v.elw1, &v.kennung).await, v.ich1);
    runde(&v).await;
    assert_eq!(
        fuehrer(&v.elw2, &v.kennung).await,
        v.ich2,
        "ELW 2 hält offen, bis seine Einsatzleitung entscheidet"
    );
    let f = fuehrung(&v.elw2, v.e2).await;
    assert_eq!(f["offen"]["grund"], "ELW 2 ausgefallen", "{f}");
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/confirm", v.e2),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich1);
}

#[tokio::test]
async fn ein_spaeter_schluessel_der_meldenden_seite_wartet_vor_ort_auf_bestaetigung() {
    let v = vor_ort_mit_einsatz().await;
    // Ohne eigene Schlüssel war die erste Meldung von ELW 2 leer; sie setzt die Grenze trotzdem.
    let bis: Option<i64> = eine(
        &v.elw1.pool,
        "SELECT unterschrift_grundstock_bis FROM instanz_kopplung_org",
    )
    .await;
    // Ihr höchster Stand ist der Schlüssel, den ELW 2 von ELW 1 bekam (geht nicht zurück).
    assert!(
        bis.is_some(),
        "Grenze des Grundstocks nach leerer erster Meldung"
    );
    schluessel_b(&v.elw2).await;
    runde(&v).await;
    assert!(
        !kennt_b_gueltig(&v.elw1).await,
        "B gilt nicht als Grundstock"
    );
    let c = SoftwarePasskey::new("c", [3u8; 32]);
    let oeff = c.oeffentlich();
    {
        let mut conn = v.elw2.pool.acquire().await.unwrap();
        lifeline_hub::auth::unterschrift::repo::create_lokal(
            &mut conn,
            &lifeline_hub::auth::unterschrift::repo::NeuerSchluessel {
                org_id: 1,
                benutzer_id: 1,
                benutzer_name: "Admin C",
                credential_id: &c.credential_id,
                schluessel: &oeff,
                rp_id: RP,
                origin: ORIGIN,
                bezeichnung: "Stick C",
            },
        )
        .await
        .unwrap();
    }
    runde(&v).await;
    let zustand: String = eine(
        &v.elw1.pool,
        &format!(
            "SELECT zustand FROM unterschrift_schluessel WHERE credential_id = '{}'",
            c.credential_id
        ),
    )
    .await;
    assert_eq!(zustand, "wartet_auf_bestaetigung");
}

#[tokio::test]
async fn ablehnen_darf_nur_wer_die_fuehrung_bedient() {
    // ELW 2 führt nach einer Übergabe, ELW 1 fragt an; an ELW 2 hat ein Konto nur Lesezugriff.
    let v = vor_ort_mit_einsatz().await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/hand-over", v.e1),
        json!({"an": v.ich2}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    runde(&v).await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/request", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    assert_eq!(
        fuehrung(&v.elw2, v.e2).await["anfrage_eingang"]["kennung"],
        v.ich1
    );
    // Der zuletzt aufgebaute Router ist der von ELW 2 (`common::benutzer_anlegen`).
    let id = common::benutzer_anlegen(&v.elw2.app, &v.elw2.admin, "helfer", "keine").await;
    exec(
        &v.elw2.pool,
        &format!(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES ({}, {id}, 'fuehrungspersonal')",
            v.e2
        ),
    )
    .await;
    let helfer = common::login_cookie(&v.elw2.app, "helfer", "helferpw1").await;
    let (s, _) = common::anfrage(
        &v.elw2.app,
        "GET",
        &format!("/api/incidents/{}/command", v.e2),
        &helfer,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "liest die Führung");
    let (s, _) = common::anfrage_json(
        &v.elw2.app,
        "POST",
        &format!("/api/incidents/{}/command/request/decline", v.e2),
        &helfer,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN);
    let (s, r) = post(
        &v.elw2,
        &format!("/api/incidents/{}/command/request/decline", v.e2),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
}

#[tokio::test]
async fn eine_neue_anfrage_nach_der_ablehnung_zeigt_sich_auch_ohne_zwischenmeldung() {
    let v = vor_ort_mit_einsatz().await;
    let anfragen = || async {
        let (s, r) = post(
            &v.elw2,
            &format!("/api/incidents/{}/command/request", v.e2),
            json!({}),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{r}");
    };
    anfragen().await;
    runde(&v).await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/request/decline", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    runde(&v).await;
    assert_eq!(fuehrung(&v.elw2, v.e2).await["anfrage_abgelehnt"], true);
    // Sofort erneut anfragen: Die Rücknahme der alten Anfrage hat ELW 1 nie gesehen.
    anfragen().await;
    runde(&v).await;
    assert_eq!(
        fuehrung(&v.elw1, v.e1).await["anfrage_eingang"]["kennung"],
        v.ich2,
        "die neue Anfrage zeigt sich"
    );
    // Und die Benachrichtigung springt zum Paneel „Führung“.
    let id: i64 = eine(
        &v.elw1.pool,
        "SELECT MAX(id) FROM benachrichtigung WHERE art = 'fuehrung_angefragt'",
    )
    .await;
    let (s, b) = common::anfrage(
        &v.elw1.app,
        "GET",
        &format!("/api/notifications/{id}"),
        &v.elw1.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{b}");
    assert_eq!(
        b["pfad"],
        format!("/einsaetze/{}/einsatzdaten?paneel=fuehrung", v.e1)
    );
}

#[tokio::test]
async fn ablehnen_gilt_nur_fuer_eine_anfrage_vor_ort() {
    let (hub, v) = hub_mit_einsatz_von_elw1().await;
    // An ELW 1 wartet (konstruiert) eine Anfrage des Hubs über die Standardkopplung.
    let ich_hub = kennung_von(&hub).await;
    exec(
        &v.elw1.pool,
        &format!(
            "UPDATE einsatz_fuehrung SET anfrage_von = '{ich_hub}' WHERE kennung = '{}'",
            v.kennung
        ),
    )
    .await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/request/decline", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::CONFLICT, "{r}");
    assert!(r["error"].as_str().unwrap().contains("vor Ort"), "{r}");
}

#[tokio::test]
async fn nach_dem_nachziehen_am_hub_landen_alle_beim_widerspruch_von_elw1() {
    let (hub, v) = hub_mit_einsatz_von_elw1().await;
    schluessel_b(&v.elw2).await;
    melden(&v.elw2).await;
    // B kam nach dem Grundstock: an ELW 1 und am Hub wartet er auf einen Admin.
    for i in [&hub, &v.elw1] {
        let zustand: String = eine(
            &i.pool,
            &format!(
                "SELECT zustand FROM unterschrift_schluessel WHERE credential_id = '{}'",
                passkey_b().credential_id
            ),
        )
        .await;
        assert_eq!(zustand, "wartet_auf_bestaetigung");
        exec(
            &i.pool,
            &format!(
                "UPDATE unterschrift_schluessel SET zustand = 'gueltig' WHERE credential_id = '{}'",
                passkey_b().credential_id
            ),
        )
        .await;
    }
    abgleichen(&v.elw2).await;
    let adresse_elw1: String = eine(
        &v.elw2.pool,
        &format!(
            "SELECT gegenueber_adresse FROM instanz_kopplung WHERE gegenueber_kennung = '{}'",
            v.ich1
        ),
    )
    .await;
    elw1_faellt_aus(&v).await;
    elw2_uebernimmt_mit_unterschrift(&v, "ELW 1 ausgefallen").await;
    melden(&v.elw2).await;
    assert_eq!(
        fuehrer(&hub, &v.kennung).await,
        v.ich2,
        "der Hub folgt der Unterschrift"
    );
    // ELW 1 kommt zurück und widerspricht.
    exec(
        &v.elw2.pool,
        &format!(
            "UPDATE instanz_kopplung SET gegenueber_adresse = '{adresse_elw1}' \
             WHERE gegenueber_kennung = '{}'",
            v.ich1
        ),
    )
    .await;
    melden(&v.elw2).await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/object", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    for _ in 0..3 {
        melden(&v.elw1).await;
        melden(&v.elw2).await;
    }
    assert_eq!(fuehrer(&v.elw1, &v.kennung).await, v.ich1);
    assert_eq!(fuehrer(&v.elw2, &v.kennung).await, v.ich1);
    assert_eq!(
        fuehrer(&hub, &v.kennung).await,
        v.ich1,
        "alle drei bei ELW 1"
    );
}

#[tokio::test]
async fn elw1_faellt_aus_elw2_uebernimmt_der_hub_folgt_und_elw1_bestaetigt() {
    // Gesamtlauf (tasks 9.1): Hub, ELW 1 und ELW 2.
    let (hub, v) = hub_mit_einsatz_von_elw1().await;
    schluessel_b(&v.elw2).await;
    melden(&v.elw2).await;
    // B kam nach dem Grundstock: an ELW 1 und am Hub wartet er auf einen Admin.
    for i in [&hub, &v.elw1] {
        let zustand: String = eine(
            &i.pool,
            &format!(
                "SELECT zustand FROM unterschrift_schluessel WHERE credential_id = '{}'",
                passkey_b().credential_id
            ),
        )
        .await;
        assert_eq!(zustand, "wartet_auf_bestaetigung");
        exec(
            &i.pool,
            &format!(
                "UPDATE unterschrift_schluessel SET zustand = 'gueltig' WHERE credential_id = '{}'",
                passkey_b().credential_id
            ),
        )
        .await;
    }
    abgleichen(&v.elw2).await;
    let adresse_elw1: String = eine(
        &v.elw2.pool,
        &format!(
            "SELECT gegenueber_adresse FROM instanz_kopplung WHERE gegenueber_kennung = '{}'",
            v.ich1
        ),
    )
    .await;
    elw1_faellt_aus(&v).await;
    elw2_uebernimmt_mit_unterschrift(&v, "ELW 1 ausgefallen").await;
    melden(&v.elw2).await;
    abgleichen(&hub).await;
    assert_eq!(fuehrer(&hub, &v.kennung).await, v.ich2);
    exec(
        &v.elw2.pool,
        &format!(
            "UPDATE instanz_kopplung SET gegenueber_adresse = '{adresse_elw1}' \
             WHERE gegenueber_kennung = '{}'",
            v.ich1
        ),
    )
    .await;
    melden(&v.elw2).await;
    let (s, r) = post(
        &v.elw1,
        &format!("/api/incidents/{}/command/confirm", v.e1),
        json!({}),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{r}");
    for _ in 0..2 {
        melden(&v.elw1).await;
        melden(&v.elw2).await;
        abgleichen(&hub).await;
        abgleichen(&v.elw1).await;
        abgleichen(&v.elw2).await;
    }
    for i in [&hub, &v.elw1, &v.elw2] {
        assert_eq!(fuehrer(i, &v.kennung).await, v.ich2);
    }
    let spiegel_am_hub: i64 = eine(
        &hub.pool,
        &format!(
            "SELECT spiegel FROM einsatz WHERE kennung = '{}'",
            v.kennung
        ),
    )
    .await;
    assert_eq!(
        spiegel_am_hub, 1,
        "der Hub spiegelt den Einsatz weiter, jetzt von ELW 2"
    );
}

#[tokio::test]
async fn schluessel_der_meldenden_seite_aus_der_zeit_vor_dem_koppeln_gelten_als_grundstock() {
    let elw1 = instanz_tls().await;
    let elw2 = instanz().await;
    schluessel(&elw1).await;
    schluessel_b(&elw2).await;
    let code = code_vor_ort(&elw1).await;
    let (s, v) = einloesen(&elw2, &elw1, &code).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    melden(&elw2).await;
    assert!(kennt_b_gueltig(&elw1).await, "B gilt an ELW 1 sofort");
}

#[tokio::test]
async fn fragen_zwei_gegenstellen_an_wartet_die_erste_und_die_zweite_steht_als_hinweis() {
    let elw1 = instanz_tls().await;
    let elw2 = instanz().await;
    let elw3 = instanz().await;
    schluessel(&elw1).await;
    for i in [&elw2, &elw3] {
        let code = code_vor_ort(&elw1).await;
        let (s, v) = einloesen(i, &elw1, &code).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
    }
    fuehrung_an(&[&elw1, &elw2, &elw3]).await;
    let e1 = common::einsatz_anlegen_mit(&elw1.app, &elw1.admin, "Unwetter").await;
    for _ in 0..2 {
        for i in [&elw2, &elw3] {
            melden(i).await;
            abgleichen(i).await;
        }
    }
    let k: String = eine(
        &elw1.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e1}"),
    )
    .await;
    let ich2 = kennung_von(&elw2).await;
    for i in [&elw2, &elw3] {
        let e: i64 = eine(
            &i.pool,
            &format!("SELECT id FROM einsatz WHERE kennung = '{k}'"),
        )
        .await;
        let (s, r) = post(i, &format!("/api/incidents/{e}/command/request"), json!({})).await;
        assert_eq!(s, StatusCode::OK, "{r}");
        melden(i).await;
    }
    melden(&elw2).await;
    melden(&elw3).await;
    assert_eq!(
        fuehrung(&elw1, e1).await["anfrage_eingang"]["kennung"],
        ich2
    );
    let hinweise: Vec<Option<String>> =
        sqlx::query_scalar("SELECT hinweis FROM instanz_kopplung ORDER BY id")
            .fetch_all(&elw1.pool)
            .await
            .unwrap();
    assert!(
        hinweise
            .iter()
            .flatten()
            .any(|h| h.contains("bittet ebenfalls")),
        "{hinweise:?}"
    );
    let n: i64 = eine(
        &elw1.pool,
        "SELECT COUNT(*) FROM benachrichtigung WHERE art = 'fuehrung_angefragt'",
    )
    .await;
    assert!(n >= 1);
    let einmal_je_empfaenger: i64 = eine(
        &elw1.pool,
        "SELECT MAX(c) FROM (SELECT COUNT(*) AS c FROM benachrichtigung \
         WHERE art = 'fuehrung_angefragt' GROUP BY benutzer_id)",
    )
    .await;
    assert_eq!(einmal_je_empfaenger, 1, "kein zweiter Hinweis");
}
