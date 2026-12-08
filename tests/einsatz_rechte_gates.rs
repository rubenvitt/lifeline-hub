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
    let id = benutzer_anlegen(app, admin, name, "keine").await;
    let (org_id, admin_id): (i64, i64) = sqlx::query_as(
        "SELECT e.org_id, b.id FROM einsatz e, benutzer b \
         WHERE e.id = ? AND b.benutzername = 'admin'",
    )
    .bind(einsatz)
    .fetch_one(pool)
    .await
    .unwrap();
    let keys: Vec<String> = rechte.iter().map(|r| r.to_string()).collect();
    let eingabe = EinsatzrolleEingabe {
        name: format!("Rolle {name}"),
        beschreibung: None,
        rechte: Rechte::aus_keys(&keys).unwrap(),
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
