//! Gates prüfen Einzelrechte statt Rollen (LLH-2282, Entwurf §5): eine eigene Einsatzrolle
//! wirkt an den Gates genau mit ihren Rechten, nicht mit ihrer Grundstufe.

use axum::http::StatusCode;
use serde_json::json;
use sqlx::SqlitePool;

use crate::common;
use common::{anfrage, anfrage_json, benutzer_anlegen, einsatz_anlegen, login_cookie};
use lifeline_hub::benachrichtigung::{
    aufloesung, Adressat, Anlass, BenachrichtigungArt as Art, BenachrichtigungBezugTyp as Typ,
    Bezug,
};
use lifeline_hub::einsatz::recht::Rechte;
use lifeline_hub::einsatz::repo::{setze_mitgliedschaft, RollenZuweisung};
use lifeline_hub::einsatzrolle::{repo as rollen_repo, EinsatzrolleEingabe};
use lifeline_hub::fuehrung::{Fuehrungsfunktion, Funktionsangabe};

/// Legt eine eigene Rolle mit `rechte` an, nimmt ein neues Konto `name` mit ihr in den Einsatz
/// auf und meldet es an; liefert (Benutzer-id, Cookie).
async fn mit_eigener_rolle(
    app: &axum::Router,
    pool: &SqlitePool,
    admin: &str,
    einsatz: i64,
    name: &str,
    rechte: &[&str],
) -> (i64, String) {
    mit_eigener_rolle_und_funktion(app, pool, admin, einsatz, name, rechte, None).await
}

/// Wie [`mit_eigener_rolle`], dazu optional eine Führungsfunktion der Mitgliedschaft.
async fn mit_eigener_rolle_und_funktion(
    app: &axum::Router,
    pool: &SqlitePool,
    admin: &str,
    einsatz: i64,
    name: &str,
    rechte: &[&str],
    funktion: Option<Fuehrungsfunktion>,
) -> (i64, String) {
    let keys: Vec<String> = rechte.iter().map(|r| r.to_string()).collect();
    // Wie eine Rolle vor LLH-2526 nach der Migration: liest alle Module.
    let rechte = Rechte::aus_keys(&keys).unwrap().mit_lesen_aller_module();
    mit_rolle(app, pool, admin, einsatz, name, rechte, funktion, "keine").await
}

/// Legt eine eigene Rolle mit genau `rechte` an und nimmt ein neues Konto `name` mit der Org-Rolle
/// `org_rolle` mit ihr in den Einsatz auf; liefert (Benutzer-id, Cookie).
#[allow(clippy::too_many_arguments)]
async fn mit_rolle(
    app: &axum::Router,
    pool: &SqlitePool,
    admin: &str,
    einsatz: i64,
    name: &str,
    rechte: Rechte,
    funktion: Option<Fuehrungsfunktion>,
    org_rolle: &str,
) -> (i64, String) {
    let id = benutzer_anlegen(app, admin, name, org_rolle).await;
    let (org_id, admin_id): (i64, i64) = sqlx::query_as(
        "SELECT e.org_id, b.id FROM einsatz e, benutzer b \
         WHERE e.id = ? AND b.benutzername = 'admin'",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    let eingabe = EinsatzrolleEingabe {
        name: format!("Rolle {name}"),
        beschreibung: None,
        rechte,
    };
    let mut conn = pool.acquire().await.unwrap();
    let rolle_id = rollen_repo::create(&mut conn, org_id, &eingabe, admin_id)
        .await
        .unwrap();
    drop(conn);
    let rolle = rollen_repo::load(pool, org_id, rolle_id)
        .await
        .unwrap()
        .unwrap();
    let stelle = funktion.map(|f| Funktionsangabe {
        funktion: Some(f),
        text: None,
    });
    setze_mitgliedschaft(
        pool,
        einsatz,
        id,
        RollenZuweisung::Eigene(rolle),
        stelle.as_ref(),
    )
    .await
    .unwrap();
    let cookie = login_cookie(app, name, &format!("{name}pw1")).await;
    (id, cookie)
}

fn etb_body(typ: &str, extra: serde_json::Value) -> serde_json::Value {
    let mut v = json!({ "typ": typ, "inhalt": "Pegel steigt", "von": "Abschnitt", "an": "ELW 1" });
    for (k, w) in extra.as_object().unwrap() {
        v[k] = w.clone();
    }
    v
}

async fn etb(
    app: &axum::Router,
    einsatz: i64,
    cookie: &str,
    typ: &str,
    extra: serde_json::Value,
) -> (StatusCode, serde_json::Value) {
    anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/etb"),
        cookie,
        Some(&etb_body(typ, extra)),
    )
    .await
}

#[tokio::test]
async fn nur_lagekarte_schreiben() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, karte) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "kartenfuehrer",
        &["module:lagekarte:write"],
    )
    .await;

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/map-views"),
        &karte,
        Some(r#"{"name":"Lage Nord"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Lagekarte schreiben: {v:?}");

    let (s, v) = anfrage(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/units"),
        &karte,
        Some(r#"{"name":"Trupp"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Kräfte schreiben: {v:?}");
}

#[tokio::test]
async fn erfassen_ohne_schreiben_darf_nur_eigenes() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, erfasser) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "erfasser",
        &["module:etb:record"],
    )
    .await;

    let (s, eigen) = etb(&app, einsatz, &erfasser, "meldung", json!({})).await;
    assert_eq!(s, StatusCode::CREATED, "ETB erfassen: {eigen:?}");

    // Anordnung und Entscheidung bleiben dem Schreibrecht vorbehalten.
    let (s, v) = etb(&app, einsatz, &erfasser, "anordnung", json!({})).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Anordnung: {v:?}");

    let (_, fremd) = etb(&app, einsatz, &admin, "meldung", json!({})).await;
    let (s, v) = etb(
        &app,
        einsatz,
        &erfasser,
        "berichtigung",
        json!({ "berichtigt_eintrag_id": fremd["id"] }),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "fremden berichtigen: {v:?}");

    let (s, v) = etb(
        &app,
        einsatz,
        &erfasser,
        "berichtigung",
        json!({ "berichtigt_eintrag_id": eigen["id"] }),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "eigenen berichtigen: {v:?}");

    // Erfassen im ETB ist kein Erfassen in den Meldungen.
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/reports"),
        &erfasser,
        Some(&json!({
            "absender": "Florian Nord 1",
            "empfaenger": "ELW 1",
            "meldeweg": "funk",
            "inhalt": "Wasser im Keller",
            "ereigniszeit": "2026-10-21 09:00:00",
        })),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Meldung erfassen: {v:?}");
}

#[tokio::test]
async fn ohne_archive_read_nach_der_nachlauffrist_kein_lesen() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, schreiber) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "schreiber",
        &["module:etb:write", "incident:edit"],
    )
    .await;
    let (_, archiv) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "archivleser",
        &["incident:archive_read"],
    )
    .await;
    sqlx::query(
        "UPDATE einsatz SET status = 'abgeschlossen', \
         abgeschlossen_at = datetime('now', '-25 hours') WHERE id = ?",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();

    let uri = format!("/api/incidents/{einsatz}");
    let (s, v) = anfrage(&app, "GET", &uri, &schreiber, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "ohne archive_read: {v:?}");
    assert_eq!(v["grund"], "nachlauf_abgelaufen");

    let (s, v) = anfrage(&app, "GET", &uri, &archiv, None).await;
    assert_eq!(s, StatusCode::OK, "mit archive_read: {v:?}");
}

#[tokio::test]
async fn leitungszugriff_fragt_das_einzelrecht() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, geraete) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "geraetewart",
        &["incident:devices"],
    )
    .await;
    let anderer = benutzer_anlegen(&app, &admin, "neuling", "keine").await;

    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices"),
        &geraete,
        Some(&json!({ "ansicht": "lagemonitor", "bezeichnung": "Monitor" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Gerät anlegen: {v:?}");

    let (s, v) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{anderer}"),
        &geraete,
        Some(r#"{"einsatz_rolle":"beobachter"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Mitglied setzen: {v:?}");
}

#[tokio::test]
async fn eigene_rolle_ohne_privacy_sieht_kein_personen_audit() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, schreiber) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "personenschreiber",
        &["module:personen:write", "incident:edit"],
    )
    .await;
    let (_, datenschutz) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "datenschutz",
        &["incident:privacy"],
    )
    .await;

    let uri = format!("/api/incidents/{einsatz}/persons/list-accesses");
    let (s, v) = anfrage(&app, "GET", &uri, &schreiber, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "ohne privacy: {v:?}");
    let (s, v) = anfrage(&app, "GET", &uri, &datenschutz, None).await;
    assert_eq!(s, StatusCode::OK, "mit privacy: {v:?}");
}

/// Wen ein Anlass erreicht, laut oder still (Spec §9: „erreicht“ heißt, eine Zeile entsteht).
async fn erreicht(pool: &SqlitePool, anlass: &Anlass) -> Vec<i64> {
    let a = aufloesung::empfaenger(pool, anlass).await.unwrap();
    let mut ids = a.benutzer_ids;
    ids.extend(a.still_ids);
    ids
}

#[tokio::test]
async fn funktionshinweis_erreicht_traeger_mit_leadership_ohne_schreibrecht() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s2, _) = mit_eigener_rolle_und_funktion(
        &app,
        &pool,
        &admin,
        einsatz,
        "lagefuehrer",
        &["incident:leadership"],
        Some(Fuehrungsfunktion::S2),
    )
    .await;

    let anlass = Anlass::neu(einsatz, Art::AuftragErteilt, Bezug::neu(Typ::Auftrag, 1))
        .an(Adressat::Funktion(Fuehrungsfunktion::S2));
    assert_eq!(erreicht(&pool, &anlass).await, vec![s2]);
}

#[tokio::test]
async fn modulschreiber_hinweis_folgt_dem_modulrecht() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (auftraege, _) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "auftragsschreiber",
        &["module:auftraege:write"],
    )
    .await;
    let (etb, _) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "etbschreiber",
        &["module:etb:write"],
    )
    .await;

    let anlass = Anlass::neu(einsatz, Art::AuftragErteilt, Bezug::neu(Typ::Auftrag, 1))
        .an(Adressat::ModulSchreiber("auftraege"));
    let an = erreicht(&pool, &anlass).await;
    assert!(an.contains(&auftraege), "mit Schreibrecht: {an:?}");
    assert!(!an.contains(&etb), "ohne Schreibrecht im Modul: {an:?}");
}

#[tokio::test]
async fn einsatzleitungshinweis_folgt_zugriff_verwalten() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (verwalter, _) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "zugriffsverwalter",
        &["incident:members"],
    )
    .await;
    let (schreiber, _) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "vielschreiber",
        &["module:etb:write", "incident:edit", "incident:leadership"],
    )
    .await;

    let anlass = Anlass::neu(einsatz, Art::AuftragErteilt, Bezug::neu(Typ::Auftrag, 1))
        .an(Adressat::Einsatzleitung);
    let an = erreicht(&pool, &anlass).await;
    assert!(an.contains(&verwalter), "mit incident:members: {an:?}");
    assert!(!an.contains(&schreiber), "ohne incident:members: {an:?}");
}

#[tokio::test]
async fn personal_stammdaten_liest_nur_wer_personal_schreibt() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, personal) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "personalleiter",
        &["module:personal:write"],
    )
    .await;
    let (_, etb) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "tagebuch",
        &["module:etb:write", "incident:edit", "incident:leadership"],
    )
    .await;

    let (s, v) = anfrage(&app, "GET", "/api/personnel", &personal, None).await;
    assert_eq!(s, StatusCode::OK, "mit Personal schreiben: {v:?}");
    let (s, v) = anfrage(&app, "GET", "/api/personnel", &etb, None).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "ohne Personal schreiben: {v:?}");
}

const AUFTRAG_BODY: &str = r#"{"auftrag_text":"Sandsäcke","empfaenger":[{"empfaenger_typ":"funktion","funktion_text":"S4"}]}"#;

/// LLH-2282: Ein Querweg (ETB → Auftrag) schreibt in ein anderes Modul; er verlangt dort das
/// Schreibrecht, nicht nur die Modulfreigabe.
#[tokio::test]
async fn querweg_schreibt_nicht_in_fremdes_modul() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, nur_etb) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "nuretb",
        &["module:etb:write"],
    )
    .await;
    let (_, beide) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "etbauftrag",
        &["module:etb:write", "module:auftraege:write"],
    )
    .await;

    for (cookie, erwartet) in [
        (&nur_etb, StatusCode::FORBIDDEN),
        (&beide, StatusCode::CREATED),
    ] {
        let (s, eintrag) = etb(&app, einsatz, cookie, "meldung", json!({})).await;
        assert_eq!(s, StatusCode::CREATED, "ETB schreiben: {eintrag:?}");
        let (s, v) = anfrage(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/etb/{}/task", eintrag["id"]),
            cookie,
            Some(AUFTRAG_BODY),
        )
        .await;
        assert_eq!(s, erwartet, "Auftrag aus dem ETB: {v:?}");
    }
}

/// Legt einen aktiven Bereitstellungsraum an und liefert seine id.
async fn aktiver_raum(app: &axum::Router, admin: &str, einsatz: i64) -> i64 {
    let (s, j) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas"),
        admin,
        Some(&json!({ "bezeichnung": "Nord" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Raum: {j:?}");
    let br = j["id"].as_i64().unwrap();
    let (s, j) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/staging-areas/{br}/status"),
        admin,
        Some(&json!({ "status": "aktiv" })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "aktiv: {j:?}");
    br
}

/// Eine eingetroffene Nachforderung „2× RTW“ mit Ziel `br`, als zwei Einheiten übernommen und in
/// den Raum gebucht; liefert die ids der Einheiten.
async fn uebernommen_in_raum(app: &axum::Router, admin: &str, einsatz: i64, br: i64) -> Vec<i64> {
    let (s, n) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/resource-requests"),
        admin,
        Some(
            &json!({ "art": "RTW", "anzahl": 2, "adressat_kategorie": "leitstelle",
                      "ziel_br_id": br }),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Nachforderung: {n:?}");
    let id = n["id"].as_i64().unwrap();
    let basis = format!("/api/incidents/{einsatz}/resource-requests/{id}");
    let (s, v) = anfrage_json(
        app,
        "POST",
        &format!("{basis}/commitment"),
        admin,
        Some(&json!({ "rufnamen": ["83-1", "83-2"] })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Zusage: {v:?}");
    for stufe in ["unterwegs", "eingetroffen"] {
        let (s, v) = anfrage_json(
            app,
            "POST",
            &format!("{basis}/status"),
            admin,
            Some(&json!({ "status": stufe })),
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{stufe}: {v:?}");
    }
    let (s, j) = anfrage_json(
        app,
        "POST",
        &format!("/api/incidents/{einsatz}/units/from-resource-request"),
        admin,
        Some(&json!({ "nachforderung_id": id,
                      "einheiten": [{ "name": "83-1" }, { "name": "83-2" }],
                      "in_bereitstellungsraum": true })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Übernahme: {j:?}");
    j["einheit_ids"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_i64().unwrap())
        .collect()
}

/// LLH-2282: Der Storno einer Übernahme bucht die Einheit aus dem Bereitstellungsraum aus, in den
/// die Übernahme sie gebucht hat. Wer nur Einheiten schreibt, darf das nicht; mit dem Recht des
/// Raums geht es.
#[tokio::test]
async fn storno_der_uebernahme_bucht_nur_mit_raumrecht_aus() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let br = aktiver_raum(&app, &admin, einsatz).await;
    let einheiten = uebernommen_in_raum(&app, &admin, einsatz, br).await;
    // LLH-2525: Die Einheit sagt der Oberfläche, dass ihr Storno aus dem Raum bucht.
    let (s, liste) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/units"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{liste:?}");
    let einheit = liste
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"].as_i64() == Some(einheiten[0]))
        .expect("übernommene Einheit");
    assert_eq!(einheit["storno_bucht_aus_raum"], json!(true), "{einheit:?}");
    let (_, nur_einheiten) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "einheitenfuehrer",
        &["module:einheiten:write"],
    )
    .await;
    let (_, mit_raum) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "raumfuehrer",
        &[
            "module:einheiten:write",
            "module:bereitstellungsraeume:write",
        ],
    )
    .await;

    for (cookie, erwartet) in [
        (&nur_einheiten, StatusCode::FORBIDDEN),
        (&mit_raum, StatusCode::OK),
    ] {
        let (s, v) = anfrage(
            &app,
            "POST",
            &format!(
                "/api/incidents/{einsatz}/units/{}/annul-takeover",
                einheiten[0]
            ),
            cookie,
            None,
        )
        .await;
        assert_eq!(s, erwartet, "Storno der Übernahme: {v:?}");
    }
}

/// LLH-2282: Die Registrierung an einer Betreuungsstelle legt Personen an (direkter Querweg über
/// `fordere_modul_zugriff`). Wer nur Betreuung schreibt, darf das nicht; mit dem Recht des Moduls
/// Personen geht es.
#[tokio::test]
async fn registrierung_legt_personen_nur_mit_personenrecht_an() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, stelle) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/care/positions"),
        &admin,
        Some(
            &json!({ "bezeichnung": "Turnhalle Ost", "art": "notunterkunft",
                      "kapazitaet_personen": 150, "belegungsart": "namentlich" }),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Stelle: {stelle:?}");
    let sid = stelle["id"].as_i64().unwrap();
    let (_, nur_betreuung) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "betreuer",
        &["module:betreuung:write"],
    )
    .await;
    let (_, mit_personen) = mit_eigener_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "registrierer",
        &["module:betreuung:write", "module:personen:write"],
    )
    .await;

    for (cookie, erwartet) in [
        (&nur_betreuung, StatusCode::FORBIDDEN),
        (&mit_personen, StatusCode::CREATED),
    ] {
        let (s, v) = anfrage_json(
            &app,
            "POST",
            &format!("/api/incidents/{einsatz}/care/positions/{sid}/registrations"),
            cookie,
            Some(&json!({ "personen": [{ "name": "Weber", "vorname": "Anna", "kostform": "normal" }] })),
        )
        .await;
        assert_eq!(s, erwartet, "Registrierung: {v:?}");
    }
}

// ---------- Rechte auf dem Wire (Task 6) ----------

fn schluessel(v: &serde_json::Value) -> Vec<String> {
    v.as_array()
        .expect("Rechteliste")
        .iter()
        .map(|k| k.as_str().unwrap().to_string())
        .collect()
}

/// `keys` samt Lesen in allen Modulen (LLH-2526), in der Folge des Servers.
fn sortiert(keys: &[&str]) -> Vec<String> {
    let k: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
    Rechte::aus_keys(&k)
        .unwrap()
        .mit_lesen_aller_module()
        .keys()
}

#[tokio::test]
async fn einsatzkopf_nennt_die_wirksamen_rechte() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let rechte = ["incident:edit", "module:lagekarte:write"];
    let (_, eigene) = mit_eigener_rolle(&app, &pool, &admin, einsatz, "kartenwart", &rechte).await;
    let mitarbeit = benutzer_anlegen(&app, &admin, "helfer", "keine").await;
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{mitarbeit}"),
        &admin,
        Some(r#"{"einsatz_rolle":"mitarbeit"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);
    let mitarbeit_cookie = login_cookie(&app, "helfer", "helferpw1").await;

    // Eigene Rolle: die gespeicherte Menge, die Grundstufe bleibt, der Name der Rolle kommt dazu.
    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}"),
        &eigene,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v:?}");
    assert_eq!(schluessel(&v["meine_rechte"]), sortiert(&rechte));
    assert!(v["meine_rolle"].is_string(), "Grundstufe bleibt: {v:?}");
    assert_eq!(v["meine_rolle_name"], "Rolle kartenwart");

    // Mitgelieferte Mitarbeit: die vier `record`, kein Rollenname.
    let (_, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}"),
        &mitarbeit_cookie,
        None,
    )
    .await;
    assert_eq!(v["meine_rolle"], "mitarbeit");
    assert_eq!(
        schluessel(&v["meine_rechte"]),
        sortiert(&[
            "module:meldungen:record",
            "module:chat:record",
            "module:etb:record",
            "module:dokumente:record"
        ])
    );
    assert!(v.get("meine_rolle_name").is_none(), "{v:?}");

    // Die Liste trägt dieselbe Aussage.
    let (_, liste) = anfrage_json(&app, "GET", "/api/incidents", &eigene, None).await;
    let eintrag = liste
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == einsatz)
        .unwrap();
    assert_eq!(schluessel(&eintrag["meine_rechte"]), sortiert(&rechte));
    assert_eq!(eintrag["meine_rolle_name"], "Rolle kartenwart");
}

#[tokio::test]
async fn mitgliederliste_nennt_die_wirksamen_rechte_je_mitglied() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let rechte = ["module:etb:write", "module:etb:record"];
    let (eigene_id, _) =
        mit_eigener_rolle(&app, &pool, &admin, einsatz, "schreiber", &rechte).await;
    let beob = benutzer_anlegen(&app, &admin, "zuschauer", "keine").await;
    let (s, _) = anfrage(
        &app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{beob}"),
        &admin,
        Some(r#"{"einsatz_rolle":"beobachter"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK);

    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/members"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v:?}");
    let je = |id: i64| {
        v.as_array()
            .unwrap()
            .iter()
            .find(|m| m["benutzer_id"] == id)
            .unwrap()
            .clone()
    };
    assert_eq!(schluessel(&je(eigene_id)["rechte"]), sortiert(&rechte));
    assert_eq!(je(eigene_id)["rolle_name"], "Rolle schreiber");
    // Beobachter: nur Lesen in allen Modulen (LLH-2526), nie ein fehlendes Feld.
    assert_eq!(je(beob)["rechte"], json!(common::mit_lesen(&[])));
    // Eine mitgelieferte Rolle ist befüllt, nicht leer: die Leitung trägt alles.
    let leitung = v
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["einsatz_rolle"] == "einsatzleitung")
        .unwrap();
    assert!(schluessel(&leitung["rechte"]).contains(&"incident:members".to_string()));
}

#[tokio::test]
async fn geraet_sieht_die_rechte_seiner_ansicht_ohne_leadership() {
    use axum::body::{to_bytes, Body};
    use axum::http::{header, Request};
    use tower::ServiceExt;

    let (app, _pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (s, v) = anfrage_json(
        &app,
        "POST",
        &format!("/api/incidents/{einsatz}/devices"),
        &admin,
        Some(&json!({ "ansicht": "lagemonitor", "bezeichnung": "Monitor" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v:?}");
    let code = v["code"]["code"].as_str().unwrap().to_string();
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/devices/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({ "code": code }).to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let cookie = resp
        .headers()
        .get(header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string();
    let _ = to_bytes(resp.into_body(), usize::MAX).await.unwrap();

    let (s, kopf) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}"),
        &cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{kopf:?}");
    let erwartet = lifeline_hub::geraet::Funktionsansicht::Lagemonitor
        .rechte()
        .keys();
    assert_eq!(schluessel(&kopf["meine_rechte"]), erwartet);
    assert!(!erwartet.contains(&"incident:leadership".to_string()));
    assert!(kopf.get("meine_rolle_name").is_none());
}

#[tokio::test]
async fn fremdleser_ohne_mitgliedschaft_hat_leere_rechte() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    sqlx::query(
        "DELETE FROM einsatz_mitgliedschaft WHERE einsatz_id = ? \
         AND benutzer_id = (SELECT id FROM benutzer WHERE benutzername = 'admin')",
    )
    .bind(einsatz)
    .execute(&pool)
    .await
    .unwrap();
    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}"),
        &admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v:?}");
    assert_eq!(v["meine_rechte"], json!([]));
    assert!(v["meine_rolle"].is_null() || v.get("meine_rolle").is_none());
}

// ---------- Lesen je Modul (LLH-2526) ----------

/// Lesen in allen Modulen außer `ohne`.
fn liest_ohne(ohne: &str) -> Rechte {
    let keys: Vec<String> = Rechte::default()
        .mit_lesen_aller_module()
        .keys()
        .into_iter()
        .filter(|k| k != &format!("module:{ohne}:read"))
        .collect();
    Rechte::aus_keys(&keys).unwrap()
}

/// Eine Rolle ohne Lesen in Personal sieht das Modul nirgends: Freigabe (Navigation, Palette,
/// Bericht), Liste, Modulzähler, Einsatzakte. Die anderen Module bleiben lesbar.
#[tokio::test]
async fn rolle_ohne_lesen_sieht_das_modul_nirgends() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, presse) = mit_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "presse",
        liest_ohne("personal"),
        None,
        "keine",
    )
    .await;

    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-access"),
        &presse,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        v["personal"],
        json!({ "sichtbar": false, "zugriff": false })
    );
    assert_eq!(v["etb"], json!({ "sichtbar": true, "zugriff": true }));

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/personnel"),
        &presse,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Liste");
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &presse,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "ETB bleibt lesbar");

    let (s, v) = anfrage_json(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/module-counts"),
        &presse,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(
        v.get("personal").is_none_or(|p| p.is_null()),
        "kein Zähler: {v}"
    );

    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/case-file/attachments.zip"),
        &presse,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::FORBIDDEN, "Akte vollständig oder gar nicht");
}

/// Die Org-Achse geht vor (Entscheidung 08.12.2026): Eine Führungskraft der Einsatz-Org liest auch
/// mit eingeschränkter Rolle jedes Modul.
#[tokio::test]
async fn fuehrungskraft_der_org_liest_trotz_eingeschraenkter_rolle() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let (_, fk) = mit_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "zugfuehrer",
        liest_ohne("personal"),
        None,
        "fuehrungskraft",
    )
    .await;
    let (s, _) = anfrage(
        &app,
        "GET",
        &format!("/api/incidents/{einsatz}/personnel"),
        &fk,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK);
}

// ---------- Namen der Besatzung (LLH-2694, ADR-0206) ----------

/// Die Besatzung der Einheit `id` aus einer Antwort mit Einheiten (Liste oder eine Einheit).
fn besatzung(v: &serde_json::Value, id: i64) -> serde_json::Value {
    let einheit = match v.as_array() {
        Some(liste) => liste.iter().find(|e| e["id"] == id).unwrap().clone(),
        None => v.clone(),
    };
    einheit["personal_mitglieder"].clone()
}

/// Ohne Lesen Personal kommt die Besatzung gezählt, aber ohne Namen, an der Liste wie an jeder
/// Antwort eines Schreibwegs; der Einheitsführer bleibt. Mit Personal kommen die Namen.
#[tokio::test]
async fn namen_der_besatzung_nur_mit_freigabe_personal() {
    let (app, pool) = common::setup_mit_pool().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let einsatz = einsatz_anlegen(&app, &admin).await;
    let einheit = common::einheit_bilden(&app, &admin, einsatz, "Florian 1").await;
    let ep = common::stammpersonal_disponieren(&app, &admin, einsatz, "Anna").await;
    let pfad = format!("/api/incidents/{einsatz}/units/{einheit}");
    let (s, _) = anfrage(&app, "PUT", &format!("{pfad}/personnel/{ep}"), &admin, None).await;
    assert_eq!(s, StatusCode::NO_CONTENT);
    let fuehrer = format!(r#"{{"fuehrer_id":{ep}}}"#);
    let (s, v) = anfrage(&app, "PATCH", &pfad, &admin, Some(&fuehrer)).await;
    assert_eq!(s, StatusCode::OK, "{v:?}");

    let mut rechte = liest_ohne("personal").keys();
    rechte.push("module:einheiten:write".into());
    let (_, ohne) = mit_rolle(
        &app,
        &pool,
        &admin,
        einsatz,
        "lagekarte",
        Rechte::aus_keys(&rechte).unwrap(),
        None,
        "keine",
    )
    .await;

    let liste = format!("/api/incidents/{einsatz}/units");
    let (s, v) = anfrage(&app, "GET", &liste, &ohne, None).await;
    assert_eq!(s, StatusCode::OK, "{v:?}");
    let personen = besatzung(&v, einheit);
    assert_eq!(personen.as_array().unwrap().len(), 1, "Anzahl bleibt");
    assert_eq!(personen[0]["ep_id"], ep);
    assert_eq!(personen[0]["ist_fuehrer"], true);
    assert!(personen[0].get("name").is_none(), "kein Name: {personen:?}");
    let einheit_v = v
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["id"] == einheit)
        .unwrap();
    assert_eq!(einheit_v["fuehrer_name"], "Anna", "Führer bleibt");
    assert_eq!(
        einheit_v["ist"]["mannschaft"].as_i64().unwrap()
            + einheit_v["ist"]["fuehrer"].as_i64().unwrap()
            + einheit_v["ist"]["unterfuehrer"].as_i64().unwrap(),
        1,
        "Stärke bleibt"
    );

    // Auch die Antwort eines Schreibwegs.
    let (s, v) = anfrage(
        &app,
        "PATCH",
        &pfad,
        &ohne,
        Some(r#"{"bemerkung":"Pumpe"}"#),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v:?}");
    assert!(besatzung(&v, einheit)[0].get("name").is_none(), "{v:?}");

    let (s, v) = anfrage(&app, "GET", &liste, &admin, None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(besatzung(&v, einheit)[0]["name"], "Anna", "mit Personal");
}
