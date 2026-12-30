//! Spiegel und Anträge (LLH-1492, Specs `einsatz-spiegel` und `spiegel-antraege`): ein Einsatz
//! an einer gekoppelten Instanz, die ihn nicht führt. Die Fälle mit zwei Instanzen laufen wie in
//! `tests/instanz_stammdaten.rs` mit je eigener DB und eigenem Server auf Loopback.

mod common;
mod instanz_hilfen;

use axum::http::StatusCode;
use instanz_hilfen::*;
use lifeline_hub::instanz::spiegel::paket::KontoAngabe;
use serde_json::json;

const SPIEGEL_409: &str =
    "Dieser Einsatz ist ein Spiegel; ändern geht nur als Antrag an die führende Instanz.";

/// Markiert einen Einsatz von Hand als Spiegel, ohne zweite Instanz: unter dem Merker der
/// Übernahme, wie jede Übergabe.
async fn als_spiegel(pool: &sqlx::SqlitePool, einsatz: i64) {
    let mut tx = pool.begin().await.unwrap();
    for sql in [
        "INSERT INTO spiegel_uebernahme (id) VALUES (1)".to_string(),
        format!("INSERT INTO einsatz_spiegel (einsatz_id, fremde_kennung) VALUES ({einsatz}, 'x/{einsatz}')"),
        "DELETE FROM spiegel_uebernahme".to_string(),
    ] {
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .execute(&mut *tx)
            .await
            .unwrap();
    }
    tx.commit().await.unwrap();
}

// ── Schreibschutz (D10) ──────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn schreibende_routen_am_spiegel_enden_mit_409_die_lesemarke_nicht() {
    let i = instanz().await;
    let e = common::einsatz_anlegen(&i.app, &i.admin).await;
    let (s, v) = common::anfrage_json(
        &i.app,
        "POST",
        &format!("/api/incidents/{e}/damages"),
        &i.admin,
        Some(&json!({ "typ": "sachschaden", "ausmass": "gering", "ort": "Hauptstr. 1" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let schaden = v["id"].as_i64().unwrap();
    let (s, v) = common::anfrage_json(
        &i.app,
        "POST",
        &format!("/api/incidents/{e}/staff/info-line"),
        &i.admin,
        Some(&json!({ "anliegen": "hinweis", "notiz": "Baum" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let anruf = v["id"].as_i64().unwrap();
    let anruf_eingang = v["eingang_at"].clone();
    als_spiegel(&i.pool, e).await;

    // Einen Schaden anzulegen ist am Spiegel ein Antrag (LLH-2495), Bearbeiten bleibt gesperrt.
    for (methode, pfad, body) in [
        (
            "PATCH",
            format!("/api/incidents/{e}"),
            json!({ "bezeichnung": "Neu" }),
        ),
        (
            "PATCH",
            format!("/api/incidents/{e}/damages/{schaden}"),
            json!({ "ort": "Hauptstr. 3" }),
        ),
        // LLH-2311: einen Anruf bearbeiten ändert Bestehendes, kein Antrag.
        (
            "PATCH",
            format!("/api/incidents/{e}/staff/info-line/{anruf}"),
            json!({ "anliegen": "hinweis", "notiz": "Baum auf Straße",
                    "eingang_at": anruf_eingang, "fassung": 1 }),
        ),
    ] {
        let (s, v) = common::anfrage_json(&i.app, methode, &pfad, &i.admin, Some(&body)).await;
        assert_eq!(s, StatusCode::CONFLICT, "{methode} {pfad}: {v}");
        assert_eq!(v["error"], SPIEGEL_409, "{methode} {pfad}");
    }
    let bezeichnung: String = eine(
        &i.pool,
        &format!("SELECT bezeichnung FROM einsatz WHERE id = {e}"),
    )
    .await;
    assert_eq!(bezeichnung, "Lage", "nichts geschrieben");

    // Die Lesemarke gehört der Person an dieser Instanz und wird nicht gespiegelt.
    let lfd: i64 = eine(
        &i.pool,
        &format!("SELECT COALESCE(MAX(lfd_nr), 0) FROM etb_eintrag WHERE einsatz_id = {e}"),
    )
    .await;
    let (s, v) = common::anfrage(
        &i.app,
        "POST",
        &format!("/api/incidents/{e}/etb/read-marker"),
        &i.admin,
        Some(&format!(r#"{{"bis_lfd_nr":{lfd}}}"#)),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
}

// ── Abgleich mit zwei Instanzen (D6, D12) ────────────────────────────────────────────────────

/// Gekoppelt und einmal gemeldet: beide Seiten kennen die Protokollversion des Gegenübers.
async fn gekoppelt_gemeldet() -> (Instanz, Instanz) {
    let (hub, elw) = gekoppelt().await;
    melden(&elw).await;
    (hub, elw)
}

async fn abgleichen(elw: &Instanz) {
    lifeline_hub::instanz::spiegel::takt::durchlauf(&elw.pool, Some(&elw.app), true)
        .await
        .unwrap();
}

async fn etb_eintrag(i: &Instanz, einsatz: i64, inhalt: &str) {
    let (s, v) = common::anfrage_json(
        &i.app,
        "POST",
        &format!("/api/incidents/{einsatz}/etb"),
        &i.admin,
        Some(&json!({ "typ": "meldung", "inhalt": inhalt, "von": "ELW", "an": "EL" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
}

async fn spiegel_von(i: &Instanz) -> i64 {
    eine(&i.pool, "SELECT einsatz_id FROM einsatz_spiegel").await
}

async fn etb_inhalte(i: &Instanz, einsatz: i64) -> Vec<String> {
    let (s, v) = common::anfrage(
        &i.app,
        "GET",
        &format!("/api/incidents/{einsatz}/etb"),
        &i.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let liste = v
        .as_array()
        .cloned()
        .or_else(|| v["eintraege"].as_array().cloned())
        .unwrap_or_default();
    liste
        .iter()
        .filter_map(|e| e["inhalt"].as_str().map(str::to_string))
        .collect()
}

#[tokio::test]
async fn elw_fuehrt_und_der_hub_spiegelt() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen_mit(&elw.app, &elw.admin, "Hochwasser").await;
    etb_eintrag(&elw, e, "Lage erkundet").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let hinweis: Option<String> = eine(
        &hub.pool,
        &format!("SELECT hinweis FROM einsatz_spiegel WHERE einsatz_id = {s}"),
    )
    .await;
    assert_eq!(hinweis, None, "jede Zeile übernommen");
    // Jede Zeile des Führers hat ihr Gegenstück im Spiegel; Mitgliedschaften nur gemeinsamer
    // Konten (der Admin des ELW gibt es am Hub nicht).
    let fuehrer: i64 = eine(
        &elw.pool,
        &format!(
            "SELECT COUNT(*) FROM einsatz_aenderung WHERE einsatz_id = {e} \
             AND art <> 'einsatz_mitgliedschaft'"
        ),
    )
    .await;
    let gespiegelt: i64 = eine(
        &hub.pool,
        &format!(
            "SELECT COUNT(*) FROM spiegel_herkunft WHERE einsatz_id = {s} \
             AND art <> 'einsatz_mitgliedschaft'"
        ),
    )
    .await;
    assert_eq!(fuehrer, gespiegelt);
    let (st, kopf) = common::anfrage(
        &hub.app,
        "GET",
        &format!("/api/incidents/{s}"),
        &hub.admin,
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{kopf}");
    assert_eq!(kopf["bezeichnung"], "Hochwasser");
    assert!(etb_inhalte(&hub, s)
        .await
        .contains(&"Lage erkundet".to_string()));
    // Am Hub ist der Spiegel nur lesbar.
    let (st, _) = common::anfrage_json(
        &hub.app,
        "PATCH",
        &format!("/api/incidents/{s}"),
        &hub.admin,
        Some(&json!({ "bezeichnung": "X" })),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);
    // Ein zweiter Eintrag kommt mit dem nächsten Abgleich.
    etb_eintrag(&elw, e, "Pumpen angefordert").await;
    abgleichen(&elw).await;
    assert!(etb_inhalte(&hub, s)
        .await
        .contains(&"Pumpen angefordert".to_string()));
}

#[tokio::test]
async fn hub_fuehrt_und_der_elw_spiegelt() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen_mit(&hub.app, &hub.admin, "Alarm Hub").await;
    etb_eintrag(&hub, e, "Alarm eingegangen").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&elw).await;
    assert!(etb_inhalte(&elw, s)
        .await
        .contains(&"Alarm eingegangen".to_string()));
    let kennung: String = eine(
        &hub.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await;
    let fremd: String = eine(&elw.pool, "SELECT fremde_kennung FROM einsatz_spiegel").await;
    assert_eq!(kennung, fremd, "Kennung über Instanzen gleich");
    // Der Hub merkt sich den Stand, den der ELW mit dem nächsten Abgleich nennt (Seite
    // „Instanzkopplung“, „gelieferte Einsätze“).
    abgleichen(&elw).await;
    let am_spiegel: i64 = eine(&elw.pool, "SELECT stand FROM einsatz_spiegel").await;
    let gemerkt: i64 = eine(
        &hub.pool,
        &format!("SELECT stand FROM spiegel_ziel WHERE einsatz_id = {e}"),
    )
    .await;
    assert!(am_spiegel > 0);
    assert_eq!(gemerkt, am_spiegel);
}

// ── Empfänger der Zusammenfassung am Spiegel (LLH-2586) ──────────────────────────────────────

/// Ein gültiger Link des Lagebilds für Externe der Stufe „Lagebild“, direkt in der DB.
async fn lagebild_link(i: &Instanz, einsatz: i64, hash: &str) {
    sqlx::query(
        "INSERT INTO lagebild_freigabe (einsatz_id, empfaenger, stufe, schluessel_hash) \
         VALUES (?, 'Kreis', 'lagebild', ?)",
    )
    .bind(einsatz)
    .bind(hash)
    .execute(&i.pool)
    .await
    .unwrap();
}

async fn aussen_pruefen(i: &Instanz, einsatz: i64) -> serde_json::Value {
    let (s, v) = common::anfrage_json(
        &i.app,
        "POST",
        &format!("/api/incidents/{einsatz}/situation-reports/outbound-check"),
        &i.admin,
        Some(&json!({})),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v
}

#[tokio::test]
async fn der_hub_als_spiegel_nennt_dem_elw_seine_links() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen_mit(&elw.app, &elw.admin, "Hochwasser").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let name: String = eine(&elw.pool, "SELECT gegenueber_name FROM instanz_kopplung").await;
    // Nach dem ersten Abgleich: Spiegel bekannt, noch ohne Empfänger.
    assert_eq!(
        aussen_pruefen(&elw, e).await["mirrors"],
        json!([{ "instance": name, "links": 0, "monitors": 0 }])
    );
    // Der Hub gibt einen Link aus; der nächste Abgleich (ohne Lieferung) bringt die Zahl mit.
    lagebild_link(&hub, s, "h-hub").await;
    abgleichen(&elw).await;
    let v = aussen_pruefen(&elw, e).await;
    assert_eq!(v["links"], 0, "am ELW selbst keiner");
    assert_eq!(
        v["mirrors"],
        json!([{ "instance": name, "links": 1, "monitors": 0 }])
    );
    // Ein älterer Hub nennt keine Zahl: dann fehlen beide.
    sqlx::query("UPDATE spiegel_ziel SET aussen_links = NULL, aussen_monitore = NULL")
        .execute(&elw.pool)
        .await
        .unwrap();
    assert_eq!(
        aussen_pruefen(&elw, e).await["mirrors"],
        json!([{ "instance": name }])
    );
}

#[tokio::test]
async fn der_elw_als_spiegel_nennt_dem_hub_seine_links() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen_mit(&hub.app, &hub.admin, "Alarm Hub").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&elw).await;
    lagebild_link(&elw, s, "h-elw-1").await;
    lagebild_link(&elw, s, "h-elw-2").await;
    // Pull: der ELW nennt Stand und Empfänger in der Anfrage.
    abgleichen(&elw).await;
    let name: String = eine(&hub.pool, "SELECT gegenueber_name FROM instanz_kopplung").await;
    assert_eq!(
        aussen_pruefen(&hub, e).await["mirrors"],
        json!([{ "instance": name, "links": 2, "monitors": 0 }])
    );
}

#[tokio::test]
async fn viele_eintraege_ohne_netz_kommen_vollstaendig_an() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    for n in 0..300 {
        etb_eintrag(&elw, e, &format!("Eintrag {n}")).await;
    }
    for _ in 0..5 {
        abgleichen(&elw).await;
    }
    let s = spiegel_von(&hub).await;
    let (elw_zahl, hub_zahl): (i64, i64) = (
        eine(
            &elw.pool,
            &format!("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {e}"),
        )
        .await,
        eine(
            &hub.pool,
            &format!("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {s}"),
        )
        .await,
    );
    assert_eq!(elw_zahl, hub_zahl);
    let doppelt: i64 = eine(
        &hub.pool,
        &format!(
            "SELECT COUNT(*) - COUNT(DISTINCT lfd_nr) FROM etb_eintrag WHERE einsatz_id = {s}"
        ),
    )
    .await;
    assert_eq!(doppelt, 0);
}

#[tokio::test]
async fn ein_niedrigerer_stand_am_spiegel_laesst_neu_liefern() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    etb_eintrag(&elw, e, "Erster").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    // Wie nach einer Wiederherstellung des Hubs: Stand zurück, der zweite Eintrag fehlt dort.
    exec(
        &hub.pool,
        &format!("UPDATE einsatz_spiegel SET stand = 0 WHERE einsatz_id = {s}"),
    )
    .await;
    etb_eintrag(&elw, e, "Zweiter").await;
    abgleichen(&elw).await;
    abgleichen(&elw).await;
    let inhalte = etb_inhalte(&hub, s).await;
    assert!(inhalte.contains(&"Zweiter".to_string()), "{inhalte:?}");
    let stand: i64 = eine(
        &hub.pool,
        &format!("SELECT stand FROM einsatz_spiegel WHERE einsatz_id = {s}"),
    )
    .await;
    assert!(stand > 0);
}

#[tokio::test]
async fn mit_einem_gegenueber_ohne_spiegel_wird_nicht_abgeglichen() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    exec(
        &elw.pool,
        "UPDATE instanz_kopplung SET gegenueber_protokoll = 1",
    )
    .await;
    exec(
        &hub.pool,
        "UPDATE instanz_kopplung SET gegenueber_protokoll = 1",
    )
    .await;
    common::einsatz_anlegen(&elw.app, &elw.admin).await;
    abgleichen(&elw).await;
    let anzahl: i64 = eine(&hub.pool, "SELECT COUNT(*) FROM einsatz_spiegel").await;
    assert_eq!(anzahl, 0);
    // Beide Seiten sagen es auf der Seite „Instanzkopplung“.
    for i in [&hub, &elw] {
        let (s, v) =
            common::anfrage_json(&i.app, "GET", "/api/admin/instance", &i.admin, None).await;
        assert_eq!(s, StatusCode::OK, "{v}");
        assert_eq!(
            v["kopplungen"][0]["spiegel"]["hinweis"],
            "Gegenüber spiegelt noch nicht (Update nötig).",
            "{v}"
        );
    }
}

#[tokio::test]
async fn konten_nur_einer_seite_werden_stellvertreter_ohne_anmeldung_und_ohne_mitgliedschaft() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    // Erika gibt es an beiden Seiten: der Hub verteilt sie an den ELW.
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/users",
        &hub.admin,
        Some(&json!({"anzeigename": "Erika", "benutzername": "erika", "passwort": "erikapw12"})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let erika_hub = v["id"].as_i64().unwrap();
    melden(&elw).await;
    let erika_elw = lokale_id(&elw, "benutzer", "benutzername", "erika").await;
    // Spontanhelfer gibt es nur am ELW.
    let spontan = common::benutzer_anlegen(&elw.app, &elw.admin, "spontan", "keine").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, spontan, "fuehrungspersonal").await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "beobachter").await;
    let spontan_cookie = common::login_cookie(&elw.app, "spontan", "spontanpw1").await;
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{e}/etb"),
        &spontan_cookie,
        Some(&json!({ "typ": "meldung", "inhalt": "Sandsäcke da", "von": "A", "an": "B" })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    abgleichen(&elw).await;

    let sp = spiegel_von(&hub).await;
    let verfasser: String = eine(
        &hub.pool,
        &format!(
            "SELECT b.anzeigename FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id \
             WHERE e.einsatz_id = {sp} AND e.inhalt = 'Sandsäcke da'"
        ),
    )
    .await;
    assert_eq!(verfasser, "spontan", "ETB zeigt den Verfasser vom ELW");
    let (s, liste) = common::anfrage(&hub.app, "GET", "/api/users", &hub.admin, None).await;
    assert_eq!(s, StatusCode::OK);
    assert!(
        !liste.as_array().unwrap().iter().any(|b| b["benutzername"]
            .as_str()
            .unwrap_or("")
            .starts_with("spiegel:")),
        "Stellvertreter fehlen in der Benutzerverwaltung: {liste}"
    );
    let stellvertreter: String = eine(
        &hub.pool,
        "SELECT b.benutzername FROM spiegel_konto k JOIN benutzer b ON b.id = k.benutzer_id \
         WHERE b.anzeigename = 'spontan'",
    )
    .await;
    let (s, _) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/auth/login",
        "",
        Some(&json!({"benutzername": stellvertreter, "passwort": "spontanpw1"})),
    )
    .await;
    assert_eq!(
        s,
        StatusCode::UNAUTHORIZED,
        "Stellvertreter meldet sich nie an"
    );
    let mitglieder: Vec<(i64, String)> = sqlx::query_as(
        "SELECT benutzer_id, einsatz_rolle FROM einsatz_mitgliedschaft WHERE einsatz_id = ? \
         ORDER BY benutzer_id",
    )
    .bind(sp)
    .fetch_all(&hub.pool)
    .await
    .unwrap();
    assert!(
        mitglieder.contains(&(erika_hub, "beobachter".to_string())),
        "gemeinsames Konto hat dieselbe Rolle: {mitglieder:?}"
    );
    let stellvertreter_mitglied: i64 = eine(
        &hub.pool,
        &format!(
            "SELECT COUNT(*) FROM einsatz_mitgliedschaft m JOIN spiegel_konto k \
             ON k.benutzer_id = m.benutzer_id WHERE m.einsatz_id = {sp}"
        ),
    )
    .await;
    assert_eq!(stellvertreter_mitglied, 0, "Stellvertreter nie Mitglied");
    // Stellvertreter werden nie als Stammdaten verteilt.
    melden(&elw).await;
    let am_elw: i64 = eine(
        &elw.pool,
        "SELECT COUNT(*) FROM benutzer WHERE benutzername LIKE 'spiegel:%'",
    )
    .await;
    assert_eq!(am_elw, 0);
}

// ── Anhänge auf Abruf (D8) ───────────────────────────────────────────────────────────────────

/// Legt am ELW einen Anhang mit `n` Bytes an; liefert `(id, bytes)`.
async fn anhang_am_elw(elw: &Instanz, einsatz: i64, n: usize) -> (i64, Vec<u8>) {
    let bytes: Vec<u8> = (0..n).map(|i| (i * 7 % 251) as u8).collect();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
         VALUES (?, 'foto.bin', 'application/octet-stream', ?, ?, ?, 1) RETURNING id",
    )
    .bind(einsatz)
    .bind(n as i64)
    .bind(lifeline_hub::anhang::repo::sha256_hex(&bytes))
    .bind(&bytes)
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    (id, bytes)
}

#[tokio::test]
async fn ein_anhang_kommt_erst_als_metadaten_und_auf_abruf_in_stuecken() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    // Drei Stücke à 256 KiB und ein Rest.
    let (_, bytes) = anhang_am_elw(&elw, e, 3 * 256 * 1024 + 1000).await;
    etb_eintrag(&elw, e, "Foto vom Deich").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    assert!(
        etb_inhalte(&hub, s)
            .await
            .contains(&"Foto vom Deich".to_string()),
        "ETB wartet nicht auf das Foto"
    );
    let (hub_id, laenge): (i64, i64) =
        sqlx::query_as("SELECT id, length(daten) FROM anhang WHERE einsatz_id = ?")
            .bind(s)
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(laenge, 0, "zuerst nur Metadaten");
    let groesse: i64 = eine(&hub.pool, "SELECT groesse FROM spiegel_anhang").await;
    assert_eq!(groesse as usize, bytes.len());

    // Öffnen am Hub: 409 „wird geholt“, die Anforderung steht.
    let f = lifeline_hub::instanz::spiegel::anhang::pruefe_vorhanden(
        &hub.pool,
        "anhang",
        &hub_id.to_string(),
    )
    .await;
    assert!(
        matches!(f, Err(lifeline_hub::error::AppError::Conflict(ref t)) if t == lifeline_hub::instanz::spiegel::anhang::WIRD_GEHOLT)
    );
    let angefordert: Option<String> =
        eine(&hub.pool, "SELECT angefordert_at FROM spiegel_anhang").await;
    assert!(angefordert.is_some());

    for _ in 0..4 {
        abgleichen(&elw).await;
    }
    let am_hub: Vec<u8> = eine(
        &hub.pool,
        &format!("SELECT daten FROM anhang WHERE id = {hub_id}"),
    )
    .await;
    assert_eq!(am_hub, bytes, "vollständig und gleich");
    lifeline_hub::instanz::spiegel::anhang::pruefe_vorhanden(
        &hub.pool,
        "anhang",
        &hub_id.to_string(),
    )
    .await
    .expect("jetzt da");
    let teile: i64 = eine(&hub.pool, "SELECT COUNT(*) FROM spiegel_anhang_teil").await;
    assert_eq!(teile, 0, "Stücke aufgeräumt");
}

#[tokio::test]
async fn ein_verfaelschtes_stueck_beginnt_neu_und_ein_geaenderter_anhang_auch() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let (elw_id, _) = anhang_am_elw(&elw, e, 1000).await;
    abgleichen(&elw).await;
    let kennung: String = eine(&hub.pool, "SELECT fremde_kennung FROM einsatz_spiegel").await;
    let sha: String = eine(&hub.pool, "SELECT sha256 FROM spiegel_anhang").await;
    // Das Vorabladen hat den Inhalt schon geholt; für den Fall setzen wir ihn zurück.
    exec(
        &hub.pool,
        "UPDATE spiegel_anhang SET empfangen = 0, fertig_at = NULL",
    )
    .await;
    // Ein Stück mit falschem Inhalt, aber richtiger Länge.
    let kopplung: i64 = eine(&hub.pool, "SELECT id FROM instanz_kopplung").await;
    let mut conn = hub.pool.acquire().await.unwrap();
    use base64::Engine;
    let falsch = lifeline_hub::instanz::spiegel::paket::AnhangTeil {
        kennung: kennung.clone(),
        art: "anhang".into(),
        schluessel: elw_id.to_string(),
        sha256: sha.clone(),
        ab: 0,
        daten: base64::engine::general_purpose::STANDARD.encode(vec![0u8; 1000]),
    };
    lifeline_hub::instanz::spiegel::anhang::uebernehme_teile(
        &mut conn,
        kopplung,
        &[falsch],
        i64::MAX,
    )
    .await
    .unwrap();
    drop(conn);
    let (empfangen, fertig): (i64, Option<String>) =
        sqlx::query_as("SELECT empfangen, fertig_at FROM spiegel_anhang")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    assert_eq!(
        (empfangen, fertig),
        (0, None),
        "falsche Prüfsumme beginnt neu"
    );
    // Der Führer ändert den Inhalt: neue Prüfsumme, neuer Abruf.
    let neu: Vec<u8> = vec![9u8; 500];
    sqlx::query("UPDATE anhang SET daten = ?, groesse = 500, sha256 = ? WHERE id = ?")
        .bind(&neu)
        .bind(lifeline_hub::anhang::repo::sha256_hex(&neu))
        .bind(elw_id)
        .execute(&elw.pool)
        .await
        .unwrap();
    abgleichen(&elw).await;
    let neue_sha: String = eine(&hub.pool, "SELECT sha256 FROM spiegel_anhang").await;
    assert_ne!(neue_sha, sha);
    exec(
        &hub.pool,
        "UPDATE spiegel_anhang SET angefordert_at = '2026-11-10 00:00:00'",
    )
    .await;
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let am_hub: Vec<u8> = eine(&hub.pool, "SELECT daten FROM anhang").await;
    assert_eq!(am_hub, neu);
}

#[tokio::test]
async fn der_uhs_plan_kommt_ebenso_auf_abruf() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let uhs: i64 = eine(
        &elw.pool,
        &format!(
            "INSERT INTO uhs (einsatz_id, typ, bezeichnung, erfasst_von, geaendert_von) \
             VALUES ({e}, 'sonstige', 'UHS 1', 1, 1) RETURNING id"
        ),
    )
    .await;
    let bild: Vec<u8> = (0..300_000u32).map(|i| (i % 256) as u8).collect();
    sqlx::query(
        "INSERT INTO uhs_plan (uhs_id, einsatz_id, daten, mime, groesse, sha256, bild_breite, \
         bild_hoehe, breite, hinterlegt_von) VALUES (?, ?, ?, 'image/png', ?, ?, 10, 10, 100, 1)",
    )
    .bind(uhs)
    .bind(e)
    .bind(&bild)
    .bind(bild.len() as i64)
    .bind(lifeline_hub::anhang::repo::sha256_hex(&bild))
    .execute(&elw.pool)
    .await
    .unwrap();
    abgleichen(&elw).await;
    exec(
        &hub.pool,
        "UPDATE spiegel_anhang SET angefordert_at = '2026-11-10 00:00:00'",
    )
    .await;
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let am_hub: Vec<u8> = eine(&hub.pool, "SELECT daten FROM uhs_plan").await;
    assert_eq!(am_hub, bild);
}

/// LLH-1630: Die Prüfsumme kommt aus der Spalte `sha256`, ohne den Inhalt zu lesen. Stimmt die
/// Spalte nicht (Altbestand), korrigiert der Führer sie beim ersten Stück, meldet die Zeile neu,
/// und der Spiegel holt den Inhalt mit der richtigen Prüfsumme, statt ihn bei jedem Abruf zu
/// verwerfen. Kleine Inhalte lädt der Spiegel vorab, das geht also ohne Anforderung.
#[tokio::test]
async fn eine_falsche_pruefsumme_in_der_spalte_zieht_der_fuehrer_nach() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let (elw_id, bytes) = anhang_am_elw(&elw, e, 2000).await;
    exec(
        &elw.pool,
        &format!("UPDATE anhang SET sha256 = 'falsch' WHERE id = {elw_id}"),
    )
    .await;
    for _ in 0..4 {
        abgleichen(&elw).await;
    }
    let richtig = lifeline_hub::anhang::repo::sha256_hex(&bytes);
    let am_elw: String = eine(
        &elw.pool,
        &format!("SELECT sha256 FROM anhang WHERE id = {elw_id}"),
    )
    .await;
    assert_eq!(am_elw, richtig, "Führer hat die Spalte nachgezogen");
    let gemeldet: String = eine(&hub.pool, "SELECT sha256 FROM spiegel_anhang").await;
    assert_eq!(gemeldet, richtig);
    let am_hub: Vec<u8> = eine(&hub.pool, "SELECT daten FROM anhang").await;
    assert_eq!(am_hub, bytes, "mit der richtigen Prüfsumme geholt");
}

/// LLH-1630: Ein Inhalt über `INHALT_MAX` wird nicht geholt; der Spiegel antwortet „zu groß“.
#[tokio::test]
async fn ein_zu_grosser_inhalt_wird_nicht_geholt() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    anhang_am_elw(&elw, e, 1000).await;
    abgleichen(&elw).await;
    // Die Gegenseite meldet eine Größe über der Grenze (hier am Merker gesetzt).
    exec(
        &hub.pool,
        &format!(
            "UPDATE spiegel_anhang SET groesse = {}, empfangen = 0, fertig_at = NULL",
            lifeline_hub::instanz::spiegel::anhang::INHALT_MAX + 1
        ),
    )
    .await;
    let hub_id: i64 = eine(
        &hub.pool,
        "SELECT CAST(lokaler_schluessel AS INTEGER) FROM spiegel_anhang",
    )
    .await;
    let f = lifeline_hub::instanz::spiegel::anhang::pruefe_vorhanden(
        &hub.pool,
        "anhang",
        &hub_id.to_string(),
    )
    .await;
    assert!(
        matches!(f, Err(lifeline_hub::error::AppError::Conflict(ref t)) if t == lifeline_hub::instanz::spiegel::anhang::ZU_GROSS),
        "{f:?}"
    );
    let angefordert: Option<String> =
        eine(&hub.pool, "SELECT angefordert_at FROM spiegel_anhang").await;
    assert!(angefordert.is_none(), "nicht angefordert");
    let kopplung: i64 = eine(&hub.pool, "SELECT id FROM instanz_kopplung").await;
    let mut conn = hub.pool.acquire().await.unwrap();
    let abrufe =
        lifeline_hub::instanz::spiegel::anhang::offene_abrufe(&mut conn, kopplung, i64::MAX)
            .await
            .unwrap();
    assert!(abrufe.is_empty(), "kein Abruf: {abrufe:?}");
}

// ── Anträge (D9, D11) ────────────────────────────────────────────────────────────────────────

/// Legt am Hub ein Konto an, das der Hub an den ELW verteilt; liefert (id am Hub, Cookie am Hub,
/// id am ELW).
async fn gemeinsames_konto(hub: &Instanz, elw: &Instanz, name: &str) -> (i64, String, i64) {
    let (s, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/users",
        &hub.admin,
        Some(&json!({"anzeigename": name, "benutzername": name, "passwort": format!("{name}pw12345")})),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let id_hub = v["id"].as_i64().unwrap();
    exec(
        &hub.pool,
        "UPDATE benutzer SET passwort_wechsel_pflicht = 0",
    )
    .await;
    let cookie = common::login_cookie(&hub.app, name, &format!("{name}pw12345")).await;
    melden(elw).await;
    let id_elw = lokale_id(elw, "benutzer", "benutzername", name).await;
    (id_hub, cookie, id_elw)
}

async fn antraege(i: &Instanz, einsatz: i64, cookie: &str) -> Vec<serde_json::Value> {
    let (s, v) = common::anfrage(
        &i.app,
        "GET",
        &format!("/api/incidents/{einsatz}/requests"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    v.as_array().cloned().unwrap_or_default()
}

#[tokio::test]
async fn ein_schaden_am_hub_wird_antrag_und_beim_elw_mit_erfassungszeit_angelegt() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let body = json!({ "typ": "sachschaden", "ausmass": "gering", "ort": "Hauptstr. 9",
                       "zeitpunkt_at": "2026-11-10T08:00:00Z", "client_id": "s-1" });
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/damages"),
        &erika,
        Some(&body),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    assert_eq!(v["antrag"]["zustand"], "ausstehend");
    let (_, v2) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/damages"),
        &erika,
        Some(&body),
    )
    .await;
    assert_eq!(v2["antrag"]["id"], v["antrag"]["id"], "dieselbe client_id");
    let am_spiegel: i64 = eine(
        &hub.pool,
        &format!("SELECT COUNT(*) FROM einsatz_schaden WHERE einsatz_id = {s}"),
    )
    .await;
    assert_eq!(am_spiegel, 0, "nicht in die Daten des Spiegels");

    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let (anzahl, erfasst): (i64, String) = sqlx::query_as(
        "SELECT COUNT(*), MAX(erfasst_at) FROM einsatz_schaden \
         WHERE einsatz_id = ? AND ort = 'Hauptstr. 9'",
    )
    .bind(e)
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    assert_eq!(anzahl, 1, "genau einmal beim Führer");
    assert_eq!(
        erfasst, "2026-11-10 08:00:00",
        "mit der Erfassungszeit des Antrags"
    );
}

#[tokio::test]
async fn ein_etb_eintrag_am_hub_wird_antrag_und_beim_elw_uebernommen() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let vorher = etb_inhalte(&hub, s).await.len();
    let body = json!({ "typ": "meldung", "inhalt": "Vom Stab", "von": "Stab", "an": "EL",
                       "client_id": "c-1" });
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(&body),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    assert_eq!(v["antrag"]["zustand"], "ausstehend");
    // Dieselbe client_id ergibt denselben Antrag.
    let (_, v2) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(&body),
    )
    .await;
    assert_eq!(v2["antrag"]["id"], v["antrag"]["id"]);
    assert_eq!(
        etb_inhalte(&hub, s).await.len(),
        vorher,
        "nicht in die Daten des Spiegels"
    );
    let offen = antraege(&hub, s, &erika).await;
    assert_eq!(offen.len(), 1);
    assert_eq!(offen[0]["daten"]["inhalt"], "Vom Stab");
    // Die Erfassungszeit des Antrags gilt beim Führer, nicht die Zeit der Ausführung.
    assert_eq!(offen[0]["daten"]["ereigniszeit"], offen[0]["erfasst_at"]);
    exec(
        &hub.pool,
        "UPDATE spiegel_antrag SET daten = json_set(daten, '$.ereigniszeit', '2026-11-10 08:00:00')",
    )
    .await;

    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let verfasser: String = eine(
        &elw.pool,
        &format!(
            "SELECT b.benutzername FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id \
             WHERE e.einsatz_id = {e} AND e.inhalt = 'Vom Stab'"
        ),
    )
    .await;
    assert_eq!(verfasser, "erika", "im Namen des Kontos");
    let zeit: String = eine(
        &elw.pool,
        &format!(
            "SELECT ereigniszeit FROM etb_eintrag WHERE einsatz_id = {e} AND inhalt = 'Vom Stab'"
        ),
    )
    .await;
    assert_eq!(zeit, "2026-11-10 08:00:00");
    let anzahl: i64 = eine(
        &elw.pool,
        &format!("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {e} AND inhalt = 'Vom Stab'"),
    )
    .await;
    assert_eq!(anzahl, 1, "genau einmal");
    assert!(etb_inhalte(&hub, s).await.contains(&"Vom Stab".to_string()));
    assert!(
        antraege(&hub, s, &erika).await.is_empty(),
        "verschwindet mit der Zeile"
    );
}

/// LLH-2494: ein Anruf am Informationstelefon des Spiegels wird Antrag und beim Führer mit der
/// Uhrzeit des Eingangs angelegt, genau einmal und im Namen des Kontos.
#[tokio::test]
async fn ein_anruf_am_hub_wird_antrag_und_beim_elw_mit_seiner_uhrzeit_angelegt() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let body = json!({ "anliegen": "hinweis", "notiz": "Baum auf Straße",
                       "eingang_at": "2026-11-10T08:00:00Z", "client_id": "anruf-1" });
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/staff/info-line"),
        &erika,
        Some(&body),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    assert_eq!(v["antrag"]["zustand"], "ausstehend");
    let anrufe_am_hub: i64 = eine(
        &hub.pool,
        &format!("SELECT COUNT(*) FROM infotelefon_anruf WHERE einsatz_id = {s}"),
    )
    .await;
    assert_eq!(anrufe_am_hub, 0, "nicht in die Daten des Spiegels");
    let offen = antraege(&hub, s, &erika).await;
    assert_eq!(offen.len(), 1);
    assert_eq!(offen[0]["art"], "anruf");

    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let (anzahl, zeit, verfasser): (i64, String, String) = sqlx::query_as(
        "SELECT COUNT(*), MAX(a.eingang_at), MAX(b.benutzername) FROM infotelefon_anruf a \
         JOIN benutzer b ON b.id = a.angelegt_von_id \
         WHERE a.einsatz_id = ? AND a.notiz = 'Baum auf Straße'",
    )
    .bind(e)
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    assert_eq!(anzahl, 1, "genau einmal");
    assert_eq!(zeit, "2026-11-10 08:00:00");
    assert_eq!(verfasser, "erika", "im Namen des Kontos");
}

#[tokio::test]
async fn antraege_an_den_hub_und_ihre_ablehnungen() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (erika_hub, _, _) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&hub.app, &hub.admin).await;
    common::rolle_setzen(&hub.app, &hub.admin, e, erika_hub, "fuehrungspersonal").await;
    let p = common::person_anlegen(&hub.app, &hub.admin, e, r#"{"name":"Max"}"#).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&elw).await;
    // Spontanhelfer gibt es nur am ELW; er bekommt am Spiegel keine Rolle über den Hub. Für den
    // Fall „Konto am Führer unbekannt“ geben wir ihm die Rolle direkt am Spiegel.
    let spontan = common::benutzer_anlegen(&elw.app, &elw.admin, "spontan", "keine").await;
    // Ohne bestätigte Platte kommt Erikas Passwort nicht mit; am ELW setzen wir ein lokales.
    exec(
        &elw.pool,
        "UPDATE benutzer SET passwort_hash = (SELECT passwort_hash FROM benutzer \
         WHERE benutzername = 'spontan'), passwort_wechsel_pflicht = 0 WHERE benutzername = 'erika'",
    )
    .await;
    let erika = common::login_cookie(&elw.app, "erika", "spontanpw1").await;
    {
        let mut tx = elw.pool.begin().await.unwrap();
        for sql in [
            "INSERT INTO spiegel_uebernahme (id) VALUES (1)".to_string(),
            format!(
                "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
                 VALUES ({s}, {spontan}, 'fuehrungspersonal')"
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
    let spontan_cookie = common::login_cookie(&elw.app, "spontan", "spontanpw1").await;
    let p_spiegel = lokale_id(&elw, "einsatz_person", "einsatz_id", &s.to_string()).await;
    let _ = p;

    // Erika: Notiz an der Person, wird am Hub übernommen.
    let (st, v) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{s}/persons/{p_spiegel}/notes"),
        &erika,
        Some(&json!({ "text": "Ansprechbar", "client_id": "n-1" })),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    // Spontan: ETB-Eintrag, das Konto kennt der Hub nicht.
    let (st, v) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &spontan_cookie,
        Some(&json!({ "typ": "meldung", "inhalt": "Spontan", "von": "A", "an": "B", "client_id": "s-1" })),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    // Mit Anhang geht es am Spiegel nicht. Das Feld ist für sich gültig, es scheitert am Zustand
    // „Spiegel“: 422 nach der Statuscode-Konvention (`src/AGENTS.md`), Wortlaut unverändert.
    let (st, v) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(
            &json!({ "typ": "meldung", "inhalt": "X", "von": "A", "an": "B", "client_id": "a-1",
                      "anhang_ids": [1] }),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(
        v["error"], "Anhänge gehen an einem Spiegel nicht; ohne Anhang erneut erfassen.",
        "{v}"
    );

    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let notiz: i64 = eine(
        &hub.pool,
        &format!("SELECT COUNT(*) FROM person_verlaufsnotiz WHERE einsatz_id = {e}"),
    )
    .await;
    assert_eq!(notiz, 1, "Notiz beim Hub übernommen");
    let abgelehnt = antraege(&elw, s, &spontan_cookie).await;
    assert_eq!(abgelehnt.len(), 1, "{abgelehnt:?}");
    assert_eq!(abgelehnt[0]["zustand"], "abgelehnt");
    assert_eq!(abgelehnt[0]["grund"], "Konto am Führer unbekannt.");
    // Verwerfen räumt ihn.
    let id = abgelehnt[0]["id"].as_i64().unwrap();
    let (st, _) = common::anfrage(
        &elw.app,
        "DELETE",
        &format!("/api/incidents/{s}/requests/{id}"),
        &spontan_cookie,
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    // Der Hub schließt den Einsatz ab; ein neuer Antrag wird mit Grund abgelehnt.
    let (st, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &hub.admin,
        None,
    )
    .await;
    assert!(st.is_success(), "{v}");
    let (st, _) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{s}/persons/{p_spiegel}/notes"),
        &erika,
        Some(&json!({ "text": "Später", "client_id": "n-2" })),
    )
    .await;
    assert_eq!(
        st,
        StatusCode::ACCEPTED,
        "Spiegel weiß noch nichts vom Abschluss"
    );
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let liste = antraege(&elw, s, &erika).await;
    let roh: Vec<(String, String, Option<String>)> =
        sqlx::query_as("SELECT daten, zustand, grund FROM spiegel_antrag")
            .fetch_all(&elw.pool)
            .await
            .unwrap();
    let spaet = liste
        .iter()
        .find(|a| a["daten"]["text"] == "Später")
        .unwrap_or_else(|| panic!("Antrag fehlt: {liste:?} {roh:?}"));
    assert_eq!(spaet["zustand"], "abgelehnt");
    assert!(
        spaet["grund"].as_str().unwrap().contains("abgeschlossen"),
        "{spaet}"
    );
}

#[tokio::test]
async fn ein_beobachter_stellt_keinen_antrag() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "beobachter").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let (st, _) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(
            &json!({ "typ": "meldung", "inhalt": "X", "von": "A", "an": "B", "client_id": "b-1" }),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn ein_verschwundener_bezug_beim_fuehrer_lehnt_ab_und_ohne_anmeldung_gibt_es_keinen_akteur() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    common::person_anlegen(&elw.app, &elw.admin, e, r#"{"name":"Max"}"#).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let p = lokale_id(&hub, "einsatz_person", "einsatz_id", &s.to_string()).await;
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/persons/{p}/notes"),
        &erika,
        Some(&json!({ "text": "Notiz", "client_id": "v-1" })),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    // Wie eine Person, die der Führer inzwischen nicht mehr kennt.
    exec(
        &hub.pool,
        "UPDATE spiegel_antrag SET pfad_parameter = '{\"pid\":\"999999\"}'",
    )
    .await;
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let a = antraege(&hub, s, &erika).await;
    assert_eq!(a[0]["zustand"], "abgelehnt");
    assert_eq!(a[0]["grund"], "Bezug nicht mehr vorhanden.");
    // Ohne Cookie führt kein Kopf zu einem Konto: nur die interne Extension tut das.
    let (st, _) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{e}/etb"),
        "antrag_akteur=1",
        Some(&json!({ "typ": "meldung", "inhalt": "X", "von": "A", "an": "B" })),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
}

/// Eine Kennung, die es am Spiegel nirgends gibt (der Führer hat die Zeile entfernt, oder sie
/// war nie vergeben), wartet auf nichts: 422 mit eigenem Wortlaut statt „Bezug noch nicht beim
/// Führer.“, im Pfad wie im Body, und es entsteht kein Antrag (LLH-1864).
#[tokio::test]
async fn eine_kennung_die_es_nirgends_gibt_ist_nicht_mehr_vorhanden() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    let abschnitt: i64 = eine(
        &elw.pool,
        &format!(
            "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES ({e}, 'Nord') RETURNING id"
        ),
    )
    .await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let abschnitt_hub = lokale_id(&hub, "einsatzabschnitt", "einsatz_id", &s.to_string()).await;

    // Der Führer löst den Abschnitt auf; der Spiegel entfernt ihn samt Herkunft.
    exec(
        &elw.pool,
        &format!("DELETE FROM einsatzabschnitt WHERE id = {abschnitt}"),
    )
    .await;
    etb_eintrag(&elw, e, "Danach").await;
    abgleichen(&elw).await;
    let am_hub: i64 = eine(
        &hub.pool,
        &format!("SELECT COUNT(*) FROM einsatzabschnitt WHERE id = {abschnitt_hub}"),
    )
    .await;
    assert_eq!(am_hub, 0, "der Spiegel hat den Abschnitt entfernt");

    // Ein Client mit altem Stand meldet an den Abschnitt (Body).
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/reports"),
        &erika,
        Some(
            &json!({"absender": "Florian Nord 1", "empfaenger": "ELW 1", "meldeweg": "funk",
                     "inhalt": "Lage Nord", "ereigniszeit": "2026-11-14 09:40:00",
                     "abschnitt_id": abschnitt_hub, "client_id": "weg-1"}),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Bezug nicht mehr vorhanden.");

    // Eine Person, die es hier nie gab (Pfad).
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/persons/999999/triage"),
        &erika,
        Some(&json!({"kategorie": "sk2", "client_id": "weg-2"})),
    )
    .await;
    assert_eq!(st, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Bezug nicht mehr vorhanden.");

    assert!(antraege(&hub, s, &erika).await.is_empty(), "kein Antrag");
}

/// Eine Zeile, die am Spiegel steht, aber noch keine Herkunft hat, wartet (LLH-1864): So steht es
/// nach dem Wechsel zum Spiegel, bis der neue Führer seine Abbildung geliefert hat
/// (`fuehrung::werde_spiegel`, `Zeile.gegen`). Nicht „Bezug nicht mehr vorhanden.“.
#[tokio::test]
async fn eine_zeile_die_hier_steht_wartet_auf_ihre_herkunft() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    common::person_anlegen(&elw.app, &elw.admin, e, r#"{"name":"Max"}"#).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let p = lokale_id(&hub, "einsatz_person", "einsatz_id", &s.to_string()).await;
    exec(
        &hub.pool,
        &format!(
            "DELETE FROM spiegel_herkunft WHERE einsatz_id = {s} AND art = 'einsatz_person' \
             AND lokaler_schluessel = '{p}'"
        ),
    )
    .await;

    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/persons/{p}/triage"),
        &erika,
        Some(&json!({"kategorie": "sk2", "client_id": "da-1"})),
    )
    .await;
    assert_eq!(st, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    assert_eq!(v["error"], "Bezug noch nicht beim Führer.");
}

// ── Widerruf (D14) ───────────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn widerruf_beendet_den_abgleich_der_spiegel_bleibt_lesbar() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    etb_eintrag(&elw, e, "Vor dem Widerruf").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let (st, _) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(&json!({ "typ": "meldung", "inhalt": "Offen", "von": "A", "an": "B", "client_id": "w-1" })),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED);
    // Der Admin am Hub widerruft die Zuordnung seiner Org.
    let kopplung: i64 = eine(&hub.pool, "SELECT id FROM instanz_kopplung").await;
    let (st, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/pairings/{kopplung}/revoke"),
        &hub.admin,
        None,
    )
    .await;
    assert!(st.is_success(), "{v}");
    let beendet: Option<String> = eine(
        &hub.pool,
        &format!("SELECT beendet_at FROM einsatz_spiegel WHERE einsatz_id = {s}"),
    )
    .await;
    assert!(beendet.is_some());
    let a = antraege(&hub, s, &erika).await;
    assert_eq!(a[0]["zustand"], "abgelehnt");
    assert_eq!(a[0]["grund"], "Kopplung widerrufen.");
    // Lesbar, weiter geschützt.
    assert!(etb_inhalte(&hub, s)
        .await
        .contains(&"Vor dem Widerruf".to_string()));
    let (st, _) = common::anfrage_json(
        &hub.app,
        "PATCH",
        &format!("/api/incidents/{s}"),
        &hub.admin,
        Some(&json!({ "bezeichnung": "X" })),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT);
    // Der ELW erfährt den Widerruf und liefert nichts mehr.
    melden(&elw).await;
    etb_eintrag(&elw, e, "Nach dem Widerruf").await;
    abgleichen(&elw).await;
    assert!(!etb_inhalte(&hub, s)
        .await
        .contains(&"Nach dem Widerruf".to_string()));
}

// ── Bindung an die Kopplung (Review) ─────────────────────────────────────────────────────────

/// Legt an einer Instanz eine zweite, aktive Kopplung an, der die Org des Einsatzes zugeordnet
/// ist; liefert ihre Kennungen (Kopplung, Zuordnung).
async fn fremde_kopplung(i: &Instanz, einsatz: i64) -> (i64, i64) {
    exec(
        &i.pool,
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, gegenueber_name, \
         richtung, zustand) VALUES ('fremd', 'k', 'Fremd', 'wird_gemeldet', 'aktiv')",
    )
    .await;
    let k: i64 = eine(
        &i.pool,
        "SELECT id FROM instanz_kopplung WHERE gegenueber_kennung = 'fremd'",
    )
    .await;
    exec(
        &i.pool,
        &format!(
            "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name) SELECT {k}, org_id, 'fremd/1', 'Fremd' FROM einsatz WHERE id = {einsatz}"
        ),
    )
    .await;
    let o: i64 = eine(
        &i.pool,
        &format!("SELECT id FROM instanz_kopplung_org WHERE kopplung_id = {k}"),
    )
    .await;
    (k, o)
}

#[tokio::test]
async fn eine_fremde_kopplung_erreicht_weder_anhaenge_noch_quittungen_noch_spiegel() {
    use lifeline_hub::instanz::spiegel::{anhang, antrag, paket, uebernehmen};
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    let (anhang_id, _) = anhang_am_elw(&elw, e, 1000).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let kennung: String = eine(&hub.pool, "SELECT fremde_kennung FROM einsatz_spiegel").await;
    let sha: String = eine(&hub.pool, "SELECT sha256 FROM spiegel_anhang").await;

    // Anhang-Stücke: nur an die Kopplung, der die Org zugeordnet ist. Die fremde Kopplung am
    // ELW hat keine Zuordnung dieser Org.
    let echt: i64 = eine(&elw.pool, "SELECT id FROM instanz_kopplung").await;
    exec(
        &elw.pool,
        "INSERT INTO instanz_kopplung (gegenueber_kennung, gegenueber_schluessel, gegenueber_name, \
         richtung, zustand) VALUES ('fremd', 'k', 'Fremd', 'wird_gemeldet', 'aktiv')",
    )
    .await;
    let fremd_elw: i64 = eine(
        &elw.pool,
        "SELECT id FROM instanz_kopplung WHERE gegenueber_kennung = 'fremd'",
    )
    .await;
    let abruf = paket::AnhangAbruf {
        kennung: kennung.clone(),
        art: "anhang".into(),
        schluessel: anhang_id.to_string(),
        sha256: sha,
        ab: 0,
    };
    let mut conn = elw.pool.acquire().await.unwrap();
    let teile = anhang::liefere_teile(&mut conn, fremd_elw, &[abruf.clone()], 1 << 20)
        .await
        .unwrap();
    assert!(teile.is_empty(), "keine Stücke an eine fremde Kopplung");
    let teile = anhang::liefere_teile(&mut conn, echt, &[abruf], 1 << 20)
        .await
        .unwrap();
    assert_eq!(teile.len(), 1);
    drop(conn);

    // Quittungen: nur für Anträge an Spiegel dieser Kopplung.
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(
            &json!({ "typ": "meldung", "inhalt": "Vom Stab", "von": "S", "an": "EL",
                      "client_id": "c-f" }),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    let antrag_id = v["antrag"]["id"].as_i64().unwrap();
    let (fremd_hub, fremd_hub_org) = fremde_kopplung(&hub, s).await;
    let falsch = paket::AntragQuittung {
        id: antrag_id,
        ergebnis: "abgelehnt".into(),
        grund: Some("untergeschoben".into()),
        ergebnis_art: None,
        ergebnis_schluessel: None,
    };
    let mut conn = hub.pool.acquire().await.unwrap();
    antrag::quittungen_uebernehmen(&mut conn, fremd_hub, &[falsch])
        .await
        .unwrap();
    drop(conn);
    let zustand: String = eine(
        &hub.pool,
        &format!("SELECT zustand FROM spiegel_antrag WHERE id = {antrag_id}"),
    )
    .await;
    assert_eq!(zustand, "ausstehend");

    // Lieferung an den Spiegel aus einer fremden Kopplung: verworfen, Stand unverändert.
    let stand_vorher: i64 = eine(&hub.pool, "SELECT stand FROM einsatz_spiegel").await;
    let org: i64 = eine(
        &hub.pool,
        &format!("SELECT org_id FROM einsatz WHERE id = {s}"),
    )
    .await;
    let l = paket::EinsatzLieferung {
        kennung,
        freigabestufe: "alles".into(),
        seit: 0,
        bis: 1_000_000,
        ..Default::default()
    };
    let empf = uebernehmen::Empfaenger {
        kopplung_id: fremd_hub,
        kopplung_org_id: fremd_hub_org,
        org_id: org,
        meldend: false,
        vor_ort: false,
        gegenueber_mitarbeit: true,
        gegenueber_rollen_rechte: true,
        gegenueber_rollen_lesen: true,
        kontingent: lifeline_hub::instanz::spiegel::kontingent::Kontingent::default(),
    };
    let mut conn = hub.pool.acquire().await.unwrap();
    let erg = uebernehmen::uebernehmen(&mut conn, &empf, &l)
        .await
        .unwrap();
    drop(conn);
    assert!(
        erg.hinweise.iter().any(|h| h.contains("andere Kopplung")),
        "{:?}",
        erg.hinweise
    );
    let stand: i64 = eine(&hub.pool, "SELECT stand FROM einsatz_spiegel").await;
    assert_eq!(stand, stand_vorher);
}

/// Review LLH-1492: Ein Abschnitt wird aufgelöst, seine Einheit verliert ihn vorher. Der Spiegel
/// löscht den Abschnitt erst, nachdem die geänderte Einheit steht, statt am Verweis zu scheitern
/// und den Abgleich anzuhalten.
#[tokio::test]
async fn ein_aufgeloester_abschnitt_haelt_den_abgleich_nicht_an() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let abschnitt: i64 = eine(
        &elw.pool,
        &format!(
            "INSERT INTO einsatzabschnitt (einsatz_id, name) VALUES ({e}, 'Nord') RETURNING id"
        ),
    )
    .await;
    let einheit: i64 = eine(
        &elw.pool,
        &format!(
            "INSERT INTO einsatz_einheit (einsatz_id, name, abschnitt_id) \
             VALUES ({e}, '1. Zug', {abschnitt}) RETURNING id"
        ),
    )
    .await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    exec(
        &elw.pool,
        &format!("UPDATE einsatz_einheit SET abschnitt_id = NULL WHERE id = {einheit}"),
    )
    .await;
    exec(
        &elw.pool,
        &format!("DELETE FROM einsatzabschnitt WHERE id = {abschnitt}"),
    )
    .await;
    etb_eintrag(&elw, e, "Danach").await;
    abgleichen(&elw).await;
    let abschnitte: i64 = eine(
        &hub.pool,
        &format!("SELECT COUNT(*) FROM einsatzabschnitt WHERE einsatz_id = {s}"),
    )
    .await;
    assert_eq!(abschnitte, 0);
    let ohne: i64 = eine(
        &hub.pool,
        &format!(
            "SELECT COUNT(*) FROM einsatz_einheit WHERE einsatz_id = {s} AND abschnitt_id IS NULL"
        ),
    )
    .await;
    assert_eq!(ohne, 1);
    assert!(etb_inhalte(&hub, s).await.contains(&"Danach".to_string()));
}

/// LLH-2662: Die Rücknahme eines Vollzugs löscht die Folgeschicht. Ihre Übernahmen gehen mit, auch
/// wenn der Spiegel sie noch nicht kennt; eine stehen gebliebene Zeile wartete dort auf einen Bezug,
/// den es nicht mehr gibt, und hielte den Stand für immer fest.
#[tokio::test]
async fn uebernahme_einer_gestrichenen_schicht_haelt_den_abgleich_nicht_an() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let mut spiegel = None;
    for (nr, vorher_abgleichen) in [(1, true), (2, false)] {
        let alt = common::einheit_bilden(&elw.app, &elw.admin, e, &format!("Alt {nr}")).await;
        let neu = common::einheit_bilden(&elw.app, &elw.admin, e, &format!("Neu {nr}")).await;
        let post = |pfad: String, body: Option<serde_json::Value>| {
            let elw = &elw;
            async move {
                let (s, v) = common::anfrage_json(
                    &elw.app,
                    "POST",
                    &format!("/api/incidents/{e}/{pfad}"),
                    &elw.admin,
                    body.as_ref(),
                )
                .await;
                assert!(s.is_success(), "{pfad}: {s} {v}");
                v
            }
        };
        let beginn = (chrono::Utc::now() - chrono::Duration::hours(1)).format("%Y-%m-%dT%H:%M:%SZ");
        let schicht = post(
            "reliefs".into(),
            Some(json!({ "einheit_id": alt, "beginn_at": beginn.to_string(),
                         "rhythmus_minuten": 240 })),
        )
        .await["id"]
            .as_i64()
            .unwrap();
        post(
            format!("reliefs/{schicht}/execution"),
            Some(json!({ "abloeser_ids": [neu] })),
        )
        .await;
        let folge: i64 = eine(
            &elw.pool,
            &format!("SELECT id FROM einsatz_abloesung WHERE einheit_id = {neu}"),
        )
        .await;
        let bezug = json!({ "reference_type": "abloesung", "reference_id": folge });
        let u = post("takeovers".into(), Some(bezug.clone())).await["id"]
            .as_i64()
            .unwrap();
        post(format!("takeovers/{u}/return"), None).await;
        post("takeovers".into(), Some(bezug)).await;
        if vorher_abgleichen {
            abgleichen(&elw).await;
            let s = spiegel_von(&hub).await;
            ohne_hinweis(&hub, s).await;
            let am_hub: i64 = eine(&hub.pool, "SELECT COUNT(*) FROM uebernahme").await;
            assert_eq!(am_hub, 2);
            spiegel = Some(s);
        }

        post(format!("reliefs/{schicht}/execution/undo"), None).await;
        abgleichen(&elw).await;
        let s = spiegel.unwrap();
        ohne_hinweis(&hub, s).await;
        let bis: i64 = eine(
            &elw.pool,
            &format!("SELECT MAX(stand) FROM einsatz_aenderung WHERE einsatz_id = {e}"),
        )
        .await;
        let stand: i64 = eine(
            &hub.pool,
            &format!("SELECT stand FROM einsatz_spiegel WHERE einsatz_id = {s}"),
        )
        .await;
        assert_eq!(stand, bis, "Runde {nr}: Stand ganz vorgerückt");
        let am_hub: i64 = eine(&hub.pool, "SELECT COUNT(*) FROM uebernahme").await;
        assert_eq!(am_hub, 0, "Runde {nr}");
    }
}

/// LLH-2662: Eine Übernahme, die der neue Führer nicht kennt, ist kein Verlust, den jemand
/// nachreichen könnte. Der Spiegel fragt nach ihr und entfernt sie, zeigt und zählt sie aber nicht,
/// und sie hält sein Abräumen nicht auf.
#[tokio::test]
async fn verlorene_uebernahme_steht_nicht_unter_nicht_uebernommen() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    for i in [&hub, &elw] {
        lifeline_hub::instanz::fuehrung::save_schalter(&i.pool, true)
            .await
            .unwrap();
    }
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let senden = |i: &Instanz, pfad: String, body: serde_json::Value| {
        let (app, cookie) = (i.app.clone(), i.admin.clone());
        async move {
            let (s, v) = common::anfrage_json(&app, "POST", &pfad, &cookie, Some(&body)).await;
            assert!(s.is_success(), "{pfad}: {s} {v}");
            v
        }
    };
    let person = senden(
        &elw,
        format!("/api/incidents/{e}/persons"),
        json!({ "status": "vermisst", "name": "Muster" }),
    )
    .await["id"]
        .as_i64()
        .unwrap();
    melden(&elw).await;
    abgleichen(&elw).await;
    abgleichen(&elw).await;

    // Danach übernimmt am ELW jemand die Person, und ohne weiteren Abgleich geht die Führung per
    // Code an den Hub.
    senden(
        &elw,
        format!("/api/incidents/{e}/takeovers"),
        json!({ "reference_type": "person", "reference_id": person }),
    )
    .await;
    let kennung: String = eine(&hub.pool, "SELECT kennung FROM instanz_identitaet").await;
    let code = senden(
        &elw,
        format!("/api/incidents/{e}/command/code"),
        json!({ "an": kennung }),
    )
    .await["code"]
        .clone();
    let akte: i64 = eine(&hub.pool, "SELECT id FROM einsatz_fuehrung").await;
    senden(
        &hub,
        format!("/api/admin/instance/command/{akte}/emergency-takeover/code"),
        json!({ "grund": "per Funk", "code": code }),
    )
    .await;
    let h: i64 = eine(&hub.pool, "SELECT einsatz_id FROM einsatz_fuehrung").await;
    exec(
        &hub.pool,
        &format!(
            "UPDATE einsatz SET status = 'abgeschlossen', \
             nachbereitung_bis = '2000-01-01 00:00:00' WHERE id = {h}"
        ),
    )
    .await;
    let gesichert: i64 = eine(
        &elw.pool,
        "SELECT COUNT(*) FROM einsatz_bruchstelle WHERE art = 'uebernahme' AND entfernt = 0",
    )
    .await;
    assert_eq!(gesichert, 1, "gesichert und noch nicht geklärt");
    melden(&elw).await;
    for _ in 0..3 {
        abgleichen(&elw).await;
    }

    let offen: i64 = eine(&elw.pool, "SELECT bruch_offen FROM einsatz_spiegel").await;
    assert_eq!(offen, 0, "die Bruchstelle ist geklärt");
    let am_elw: i64 = eine(&elw.pool, "SELECT COUNT(*) FROM uebernahme").await;
    assert_eq!(am_elw, 0, "gefragt und lokal entfernt");
    let (s, liste) = common::anfrage(
        &elw.app,
        "GET",
        &format!("/api/incidents/{e}/breaks"),
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{liste}");
    let zeilen: Vec<(&str, i64)> = liste
        .as_array()
        .unwrap()
        .iter()
        .map(|z| (z["tabelle"].as_str().unwrap(), z["id"].as_i64().unwrap()))
        .collect();
    let [("etb_eintrag", eintrag)] = zeilen[..] else {
        panic!("unter „Nicht übernommen“ steht nur der ETB-Eintrag: {liste}");
    };
    let (_, kopf) = common::anfrage(
        &elw.app,
        "GET",
        &format!("/api/incidents/{e}"),
        &elw.admin,
        None,
    )
    .await;
    assert_eq!(
        kopf["spiegel"]["bruchstelle"], 1,
        "auch das Band zählt nur ihn"
    );
    // Ist er verworfen, hält nichts mehr den Spiegel fest.
    senden(
        &elw,
        format!("/api/incidents/{e}/breaks/{eintrag}/discard"),
        json!({}),
    )
    .await;
    let faellig =
        lifeline_hub::einsatz::abraeumen::faellige_spiegel(&elw.pool, &lifeline_hub::zeit::jetzt())
            .await
            .unwrap();
    assert_eq!(
        faellig.iter().map(|(id, _)| *id).collect::<Vec<_>>(),
        [e],
        "der Spiegel lässt sich abräumen"
    );
}

// ── Sprechgruppen aus dem Katalog der Org (LLH-1629) ─────────────────────────────────────────

/// Legt eine Katalog-Sprechgruppe an und liefert ihre ID.
async fn katalog_sprechgruppe(i: &Instanz, bezeichnung: &str) -> i64 {
    exec(
        &i.pool,
        &format!(
            "INSERT INTO sprechgruppe (org_id, bezeichnung, betriebsart) VALUES (1, '{bezeichnung}', 'TMO')"
        ),
    )
    .await;
    eine(
        &i.pool,
        &format!(
            "SELECT id FROM sprechgruppe WHERE bezeichnung = '{bezeichnung}' AND einsatz_id IS NULL"
        ),
    )
    .await
}

async fn sprechgruppe_zuordnen(i: &Instanz, einsatz: i64, einheit: i64, sg: i64) {
    let (s, v) = common::anfrage(
        &i.app,
        "PUT",
        &format!("/api/incidents/{einsatz}/units/{einheit}/talk-groups/{sg}"),
        &i.admin,
        None,
    )
    .await;
    assert!(s.is_success(), "{s}: {v}");
}

/// Die Sprechgruppen der Einheiten eines Einsatzes: (Bezeichnung, ID, gehört zum Einsatz).
async fn sprechgruppen_der_einheiten(i: &Instanz, einsatz: i64) -> Vec<(String, i64, bool)> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT sg.bezeichnung, sg.id, sg.einsatz_id IS NOT NULL FROM einsatz_einheit_sprechgruppe x \
         JOIN einsatz_einheit h ON h.id = x.einheit_id JOIN sprechgruppe sg ON sg.id = x.sprechgruppe_id \
         WHERE h.einsatz_id = {einsatz} ORDER BY sg.bezeichnung"
    )))
    .fetch_all(&i.pool)
    .await
    .unwrap()
}

async fn ohne_hinweis(i: &Instanz, spiegel: i64) {
    let hinweis: Option<String> = eine(
        &i.pool,
        &format!("SELECT hinweis FROM einsatz_spiegel WHERE einsatz_id = {spiegel}"),
    )
    .await;
    assert_eq!(hinweis, None, "jede Zeile übernommen");
}

#[tokio::test]
async fn katalog_sprechgruppen_des_elw_erscheinen_am_hub_als_gegenstueck_oder_kopie() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    // Vom Hub verteilt: am ELW mit Herkunft der Stammdaten.
    let hub_sg = katalog_sprechgruppe(&hub, "Rotkreuz 1").await;
    melden(&elw).await;
    let elw_vom_hub: i64 = eine(
        &elw.pool,
        "SELECT id FROM sprechgruppe WHERE bezeichnung = 'Rotkreuz 1' AND einsatz_id IS NULL",
    )
    .await;
    // Nur am ELW.
    let elw_eigen = katalog_sprechgruppe(&elw, "Kanal ELW").await;

    let e = common::einsatz_anlegen_mit(&elw.app, &elw.admin, "Hochwasser").await;
    let einheit = common::einheit_bilden(&elw.app, &elw.admin, e, "SEG 1").await;
    sprechgruppe_zuordnen(&elw, e, einheit, elw_vom_hub).await;
    sprechgruppe_zuordnen(&elw, e, einheit, elw_eigen).await;
    abgleichen(&elw).await;

    let s = spiegel_von(&hub).await;
    ohne_hinweis(&hub, s).await;
    let zuordnungen = sprechgruppen_der_einheiten(&hub, s).await;
    assert_eq!(zuordnungen.len(), 2, "{zuordnungen:?}");
    // Die Sprechgruppe vom Hub ist die eigene Katalogzeile, die nur am ELW eine Kopie am Spiegel.
    assert_eq!(zuordnungen[1], ("Rotkreuz 1".into(), hub_sg, false));
    assert_eq!(zuordnungen[0].0, "Kanal ELW");
    assert!(zuordnungen[0].2, "Kopie gehört zum Spiegel");
    let kopie = zuordnungen[0].1;
    assert_eq!(
        eine::<i64>(
            &hub.pool,
            &format!("SELECT einsatz_id FROM sprechgruppe WHERE id = {kopie}")
        )
        .await,
        s
    );
    // Die Katalogzeile des Hubs gehört keinem Spiegel und ist weiter änderbar.
    exec(
        &hub.pool,
        &format!("UPDATE sprechgruppe SET hinweis = 'am Hub' WHERE id = {hub_sg}"),
    )
    .await;

    // Umbenannt am ELW: die Kopie zieht nach; nichts wartet.
    exec(
        &elw.pool,
        &format!("UPDATE sprechgruppe SET bezeichnung = 'Kanal ELW Nord' WHERE id = {elw_eigen}"),
    )
    .await;
    abgleichen(&elw).await;
    ohne_hinweis(&hub, s).await;
    assert_eq!(
        eine::<String>(
            &hub.pool,
            &format!("SELECT bezeichnung FROM sprechgruppe WHERE id = {kopie}")
        )
        .await,
        "Kanal ELW Nord"
    );
    let stand_elw: i64 = eine(
        &elw.pool,
        &format!("SELECT MAX(stand) FROM einsatz_aenderung WHERE einsatz_id = {e}"),
    )
    .await;
    let stand_hub: i64 = eine(
        &hub.pool,
        &format!("SELECT stand FROM einsatz_spiegel WHERE einsatz_id = {s}"),
    )
    .await;
    assert_eq!(stand_hub, stand_elw, "Stand ganz vorgerückt");
    // Ein Spiegel ändert seine Kopie nur über die Übernahme.
    let schutz = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE sprechgruppe SET bezeichnung = 'X' WHERE id = {kopie}"
    )))
    .execute(&hub.pool)
    .await;
    assert!(schutz.is_err(), "Kopie ist geschützt");
}

#[tokio::test]
async fn katalog_sprechgruppen_des_hubs_erscheinen_am_elw_auch_in_der_fernmeldeskizze() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let hub_sg = katalog_sprechgruppe(&hub, "Rotkreuz 1").await;
    melden(&elw).await;
    let elw_vom_hub: i64 = eine(
        &elw.pool,
        "SELECT id FROM sprechgruppe WHERE bezeichnung = 'Rotkreuz 1' AND einsatz_id IS NULL",
    )
    .await;
    // Noch nicht verteilt: am ELW ohne Gegenstück.
    let hub_neu = katalog_sprechgruppe(&hub, "Kanal Neu").await;
    // Nur in der Skizze, keiner Einheit zugeordnet: kommt allein über das Element `sg-<id>`.
    let hub_skizze = katalog_sprechgruppe(&hub, "Kanal Skizze").await;

    let e = common::einsatz_anlegen_mit(&hub.app, &hub.admin, "Alarm Hub").await;
    let einheit = common::einheit_bilden(&hub.app, &hub.admin, e, "SEG 1").await;
    sprechgruppe_zuordnen(&hub, e, einheit, hub_sg).await;
    sprechgruppe_zuordnen(&hub, e, einheit, hub_neu).await;
    let admin: i64 = eine(&hub.pool, "SELECT MIN(id) FROM benutzer").await;
    exec(
        &hub.pool,
        &format!(
            "INSERT INTO fernmeldeskizze_lage (einsatz_id, element, x, y, geaendert_von_id) \
             VALUES ({e}, 'sg-{hub_sg}', 10, 20, {admin})"
        ),
    )
    .await;
    exec(
        &hub.pool,
        &format!(
            "INSERT INTO fernmeldeskizze_lage (einsatz_id, element, x, y, geaendert_von_id) \
             VALUES ({e}, 'sg-{hub_skizze}', 30, 20, {admin})"
        ),
    )
    .await;
    abgleichen(&elw).await;

    let s = spiegel_von(&elw).await;
    ohne_hinweis(&elw, s).await;
    let zuordnungen = sprechgruppen_der_einheiten(&elw, s).await;
    assert_eq!(zuordnungen.len(), 2, "{zuordnungen:?}");
    assert_eq!(zuordnungen[0].0, "Kanal Neu");
    assert!(
        zuordnungen[0].2,
        "Kopie, solange der Katalog nicht verteilt ist"
    );
    assert_eq!(zuordnungen[1], ("Rotkreuz 1".into(), elw_vom_hub, false));
    let elemente: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT element FROM fernmeldeskizze_lage WHERE einsatz_id = {s} ORDER BY x"
    )))
    .fetch_all(&elw.pool)
    .await
    .unwrap();
    let skizze_kopie: i64 = eine(
        &elw.pool,
        &format!(
            "SELECT id FROM sprechgruppe WHERE bezeichnung = 'Kanal Skizze' AND einsatz_id = {s}"
        ),
    )
    .await;
    assert_eq!(
        elemente,
        vec![format!("sg-{elw_vom_hub}"), format!("sg-{skizze_kopie}")]
    );

    // Deaktiviert am Hub: die Änderung kommt über das Log des Einsatzes, die Kopie zieht nach.
    exec(
        &hub.pool,
        &format!("UPDATE sprechgruppe SET aktiv = 0 WHERE id = {hub_neu}"),
    )
    .await;
    abgleichen(&elw).await;
    ohne_hinweis(&elw, s).await;
    let kopie = zuordnungen[0].1;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            &format!("SELECT aktiv FROM sprechgruppe WHERE id = {kopie}")
        )
        .await,
        0
    );
}

/// LLH-1630: Stürzt der Führer nach der Ausführung und vor dem Speichern der Quittung ab, stellt
/// der Spiegel den Antrag erneut. Die Route erkennt ihn an der `client_id` (ADR-0008), es entsteht
/// kein zweiter Eintrag.
#[tokio::test]
async fn ein_antrag_ohne_gespeicherte_quittung_wird_nicht_doppelt_ausgefuehrt() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let body = json!({ "typ": "meldung", "inhalt": "Einmal", "von": "Stab", "an": "EL",
                       "client_id": "c-absturz" });
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(&body),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    let anzahl = |pool: sqlx::SqlitePool| async move {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ? AND inhalt = 'Einmal'",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap()
    };
    for _ in 0..3 {
        abgleichen(&elw).await;
        if anzahl(elw.pool.clone()).await > 0 {
            break;
        }
    }
    assert_eq!(anzahl(elw.pool.clone()).await, 1, "ausgeführt");
    // Absturz vor der Quittung: der Führer weiß nichts mehr von der Ausführung, und der Spiegel
    // stellt den Antrag erneut.
    exec(&elw.pool, "DELETE FROM spiegel_antrag_eingang").await;
    let wieder = sqlx::query(
        "UPDATE spiegel_antrag SET zustand = 'ausstehend' WHERE client_id = 'c-absturz'",
    )
    .execute(&hub.pool)
    .await
    .unwrap()
    .rows_affected();
    assert_eq!(wieder, 1, "der Antrag steht am Spiegel noch an");
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    assert_eq!(anzahl(elw.pool.clone()).await, 1, "nicht doppelt");
    assert!(
        antraege(&hub, s, &erika).await.is_empty(),
        "der Antrag ist erledigt"
    );
}

// ── Antragskonto (LLH-2183, INST-09) ─────────────────────────────────────────────────────────

/// Kennung eines lokal geführten Einsatzes; ohne Abgleich vergibt der Test sie selbst.
async fn kennung_von_einsatz(i: &Instanz, e: i64) -> String {
    exec(
        &i.pool,
        &format!("UPDATE einsatz SET kennung = 'test/{e}' WHERE id = {e} AND kennung IS NULL"),
    )
    .await;
    eine(
        &i.pool,
        &format!("SELECT kennung FROM einsatz WHERE id = {e}"),
    )
    .await
}

fn konto(id: i64, gegen_id: Option<i64>, ursprung: Option<String>) -> KontoAngabe {
    KontoAngabe {
        id,
        anzeigename: "Gegenstelle".into(),
        gegen_id,
        ursprung,
    }
}

#[tokio::test]
async fn gegen_id_eines_nicht_mitglieds_wird_mit_eigenem_grund_abgelehnt() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (bert_hub, _, _) = gemeinsames_konto(&hub, &elw, "bert").await;
    let e = common::einsatz_anlegen(&hub.app, &hub.admin).await;
    let k = kennung_von_einsatz(&hub, e).await;
    let a = etb_antrag(1, &k, "nicht-mitglied", konto(77, Some(bert_hub), None));
    // Der Hub ist die erreichte Seite; der ELW meldet sich und darf `gegen_id` senden.
    let q = antrag_ausfuehren(&hub, "standard", false, &a).await;
    assert_eq!(q.ergebnis, "abgelehnt");
    assert_eq!(
        q.grund.as_deref(),
        Some("Konto ist am Führer nicht Mitglied des Einsatzes.")
    );
    let n: i64 = eine(
        &hub.pool,
        &format!(
            "SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {e} AND inhalt = 'nicht-mitglied'"
        ),
    )
    .await;
    assert_eq!(n, 0, "nichts angelegt");
}

#[tokio::test]
async fn gegen_id_vom_nicht_meldenden_hub_zaehlt_nicht() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let leitung: i64 = eine(
        &elw.pool,
        &format!(
            "SELECT benutzer_id FROM einsatz_mitgliedschaft WHERE einsatz_id = {e} \
             AND einsatz_rolle = 'einsatzleitung'"
        ),
    )
    .await;
    let k = kennung_von_einsatz(&elw, e).await;
    // Ein Hub, der die Kennung eines Mitglieds am ELW nennt, ohne dass sie ihm zusteht.
    let a = etb_antrag(1, &k, "vom-hub", konto(987_654, Some(leitung), None));
    let q = antrag_ausfuehren(&elw, "standard", true, &a).await;
    assert_eq!(q.ergebnis, "abgelehnt");
    assert_eq!(q.grund.as_deref(), Some("Konto am Führer unbekannt."));
    drop(hub);
}

#[tokio::test]
async fn ausgefuehrter_antrag_haelt_seine_herkunft_fest() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (bert_hub, _, _) = gemeinsames_konto(&hub, &elw, "bert").await;
    let e = common::einsatz_anlegen(&hub.app, &hub.admin).await;
    common::rolle_setzen(&hub.app, &hub.admin, e, bert_hub, "fuehrungspersonal").await;
    let k = kennung_von_einsatz(&hub, e).await;
    let a = etb_antrag(5, &k, "mit-herkunft", konto(77, Some(bert_hub), None));
    let q = antrag_ausfuehren(&hub, "standard", false, &a).await;
    assert_eq!(q.ergebnis, "uebernommen", "{:?}", q.grund);
    // Zweite Zustellung desselben Antrags: dieselbe Quittung, keine zweite Spur.
    let wieder = antrag_ausfuehren(&hub, "standard", false, &a).await;
    assert_eq!(wieder, q);
    // Ein abgelehnter Antrag hinterlässt keine Spur.
    let fremd = etb_antrag(6, &k, "ohne-herkunft", konto(78, None, None));
    assert_eq!(
        antrag_ausfuehren(&hub, "standard", false, &fremd)
            .await
            .ergebnis,
        "abgelehnt"
    );
    let zeilen: Vec<(
        i64,
        String,
        Option<String>,
        Option<i64>,
        String,
        String,
        String,
        i64,
    )> = sqlx::query_as(
        "SELECT einsatz_id, art, ergebnis_schluessel, benutzer_id, gegenueber_kennung, \
             gegenueber_name, kopplung_art, fremde_antrag_id FROM spiegel_antrag_herkunft",
    )
    .fetch_all(&hub.pool)
    .await
    .unwrap();
    let (gegenueber, name): (String, String) =
        sqlx::query_as("SELECT gegenueber_kennung, gegenueber_name FROM instanz_kopplung")
            .fetch_one(&hub.pool)
            .await
            .unwrap();
    let eintrag: i64 = eine(
        &hub.pool,
        &format!("SELECT id FROM etb_eintrag WHERE einsatz_id = {e} AND inhalt = 'mit-herkunft'"),
    )
    .await;
    assert_eq!(
        zeilen,
        vec![(
            e,
            "etb".to_string(),
            Some(eintrag.to_string()),
            Some(bert_hub),
            gegenueber,
            name,
            "standard".to_string(),
            5
        )]
    );
    let zeit: String = eine(
        &hub.pool,
        "SELECT ausgefuehrt_at FROM spiegel_antrag_herkunft",
    )
    .await;
    assert!(!zeit.is_empty());
}

#[tokio::test]
async fn ein_von_der_route_abgelehnter_antrag_hinterlaesst_keine_herkunft() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (bert_hub, _, _) = gemeinsames_konto(&hub, &elw, "bert").await;
    let e = common::einsatz_anlegen(&hub.app, &hub.admin).await;
    // Mitglied, aber ohne Erfassungsrecht: der Antrag geht zum Router und scheitert dort.
    common::rolle_setzen(&hub.app, &hub.admin, e, bert_hub, "beobachter").await;
    let k = kennung_von_einsatz(&hub, e).await;
    let a = etb_antrag(7, &k, "beobachter", konto(79, Some(bert_hub), None));
    let q = antrag_ausfuehren(&hub, "standard", false, &a).await;
    assert_eq!(q.ergebnis, "abgelehnt");
    let n: i64 = eine(&hub.pool, "SELECT COUNT(*) FROM spiegel_antrag_herkunft").await;
    assert_eq!(n, 0, "nur ein übernommener Antrag hinterlässt eine Spur");
}

#[tokio::test]
async fn gleichzeitige_zustellung_hinterlaesst_eine_herkunft() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (bert_hub, _, _) = gemeinsames_konto(&hub, &elw, "bert").await;
    let e = common::einsatz_anlegen(&hub.app, &hub.admin).await;
    common::rolle_setzen(&hub.app, &hub.admin, e, bert_hub, "fuehrungspersonal").await;
    let k = kennung_von_einsatz(&hub, e).await;
    let a = etb_antrag(8, &k, "doppelt", konto(80, Some(bert_hub), None));
    let (q1, q2) = tokio::join!(
        antrag_ausfuehren(&hub, "standard", false, &a),
        antrag_ausfuehren(&hub, "standard", false, &a)
    );
    assert_eq!(
        (q1.ergebnis.as_str(), q2.ergebnis.as_str()),
        ("uebernommen", "uebernommen")
    );
    let n: i64 = eine(&hub.pool, "SELECT COUNT(*) FROM spiegel_antrag_herkunft").await;
    assert_eq!(n, 1, "eine Zustellung, eine Spur");
}

// ── Neuzuordnung an eine andere Org (LLH-1851) ───────────────────────────────────────────────

/// Legt am Hub eine zweite Org mit einem Admin (samt Unterschriftsschlüssel, damit er Codes
/// ausstellen kann) und einer Führungskraft an; liefert (Org, Cookie Admin, Cookie Führungskraft).
async fn zweite_org(hub: &Instanz) -> (i64, String, String) {
    let (org, admin) =
        common::fremde_org_anlegen(&hub.pool, "Org Y", "yadmin", "yadmin-pw-123", "keine").await;
    exec(
        &hub.pool,
        &format!("UPDATE benutzer SET system_rolle = 'admin' WHERE id = {admin}"),
    )
    .await;
    let hash = lifeline_hub::auth::password::hash("yfk-pw-1234").unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, \
         org_rolle) VALUES (?, 'Y-Führung', 'yfk', ?, 'keiner', 'fuehrungskraft')",
    )
    .bind(org)
    .bind(&hash)
    .execute(&hub.pool)
    .await
    .unwrap();
    let p = lifeline_hub::auth::unterschrift::pruefen::test_authenticator::SoftwarePasskey::new(
        "y", [2u8; 32],
    );
    let oeff = p.oeffentlich();
    let mut conn = hub.pool.acquire().await.unwrap();
    lifeline_hub::auth::unterschrift::repo::create_lokal(
        &mut conn,
        &lifeline_hub::auth::unterschrift::repo::NeuerSchluessel {
            org_id: org,
            benutzer_id: admin,
            benutzer_name: "Y-Admin",
            credential_id: &p.credential_id,
            schluessel: &oeff,
            rp_id: RP,
            origin: ORIGIN,
            bezeichnung: "Stick Y",
        },
    )
    .await
    .unwrap();
    drop(conn);
    let admin_cookie = common::login_cookie(&hub.app, "yadmin", "yadmin-pw-123").await;
    let fk_cookie = common::login_cookie(&hub.app, "yfk", "yfk-pw-1234").await;
    (org, admin_cookie, fk_cookie)
}

/// Der Admin am Hub (Cookie) widerruft die Zuordnung seiner Org; der ELW erfährt es.
async fn widerrufen_am_hub(hub: &Instanz, elw: &Instanz, cookie: &str) {
    let kopplung: i64 = eine(&hub.pool, "SELECT id FROM instanz_kopplung").await;
    let (st, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/admin/instance/pairings/{kopplung}/revoke"),
        cookie,
        None,
    )
    .await;
    assert!(st.is_success(), "{v}");
    melden(elw).await;
}

/// Der Admin am Hub (Cookie) stellt einen Code aus, der ELW löst ihn ein: dieselbe Kopplung, eine
/// neue Zuordnung der Org des ELW an die Org dieses Admins.
async fn neu_zuordnen(hub: &Instanz, elw: &Instanz, cookie: &str) {
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        "/api/admin/instance/codes",
        cookie,
        Some(&json!({"adresse": hub.adresse})),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{v}");
    let (st, v) = common::anfrage_json(
        &elw.app,
        "POST",
        "/api/admin/instance/redeem",
        &elw.admin,
        Some(&json!({"adresse": hub.adresse, "code": v["code"]})),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED, "{v}");
    melden(elw).await;
}

/// Org, Zuordnung, Ende des Abgleichs und Mitglieder (Konto, Org des Kontos, Rolle) eines Spiegels.
#[allow(clippy::type_complexity)]
async fn spiegel_zustand(
    hub: &Instanz,
    s: i64,
) -> (i64, Option<i64>, Option<String>, Vec<(i64, i64, String)>) {
    let (org, ko, beendet): (i64, Option<i64>, Option<String>) = sqlx::query_as(
        "SELECT e.org_id, s.kopplung_org_id, s.beendet_at FROM einsatz e \
         JOIN einsatz_spiegel s ON s.einsatz_id = e.id WHERE e.id = ?",
    )
    .bind(s)
    .fetch_one(&hub.pool)
    .await
    .unwrap();
    let mitglieder = sqlx::query_as(
        "SELECT m.benutzer_id, b.org_id, m.einsatz_rolle FROM einsatz_mitgliedschaft m \
         JOIN benutzer b ON b.id = m.benutzer_id WHERE m.einsatz_id = ? ORDER BY m.benutzer_id",
    )
    .bind(s)
    .fetch_all(&hub.pool)
    .await
    .unwrap();
    (org, ko, beendet, mitglieder)
}

/// LLH-1851: Nach dem Widerruf ordnet ein Admin einer anderen Org am Hub dieselbe Org des ELW neu
/// zu. Der beendete Spiegel bleibt bei seiner Org, statt mitsamt Mitgliedern umzuziehen.
#[tokio::test]
async fn neue_zuordnung_an_eine_andere_org_laesst_den_spiegel_bei_seiner_org() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    etb_eintrag(&elw, e, "Vor dem Widerruf").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    widerrufen_am_hub(&hub, &elw, &hub.admin).await;
    let vorher = spiegel_zustand(&hub, s).await;
    assert!(vorher.2.is_some(), "Abgleich beendet");

    let (_, y_admin, y_fk) = zweite_org(&hub).await;
    neu_zuordnen(&hub, &elw, &y_admin).await;
    etb_eintrag(&elw, e, "Nach der Neuzuordnung").await;
    abgleichen(&elw).await;
    abgleichen(&elw).await;

    assert_eq!(
        spiegel_zustand(&hub, s).await,
        vorher,
        "Org, Zuordnung, Ende und Mitglieder unverändert"
    );
    let etb = etb_inhalte(&hub, s).await;
    assert!(etb.contains(&"Vor dem Widerruf".to_string()), "{etb:?}");
    assert!(
        !etb.contains(&"Nach der Neuzuordnung".to_string()),
        "keine Lieferung über die Zuordnung der Org Y: {etb:?}"
    );
    let (st, _) =
        common::anfrage(&hub.app, "GET", &format!("/api/incidents/{s}"), &y_fk, None).await;
    assert_eq!(
        st,
        StatusCode::FORBIDDEN,
        "die Führungskraft der Org Y liest ihn nicht"
    );
    let (st, liste) = common::anfrage(&hub.app, "GET", "/api/incidents", &y_fk, None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(liste.as_array().map(Vec::len), Some(0), "{liste}");
    // Erika (Org X) behält ihren Lesezugriff auf den beendeten Spiegel ihrer Org.
    let (st, v) = common::anfrage(
        &hub.app,
        "GET",
        &format!("/api/incidents/{s}"),
        &erika,
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    assert_eq!(v["org_id"], vorher.0);
    // Über die Zuordnung der Org Y ist nichts übernommen, und genau das sagt ihr Stand am ELW
    // (design.md D2): Er gilt nicht als abgeglichen.
    let stand_y: Option<i64> = sqlx::query_scalar(
        "SELECT MAX(z.stand) FROM spiegel_ziel z JOIN instanz_kopplung_org o \
         ON o.id = z.kopplung_org_id WHERE o.widerrufen_at IS NULL",
    )
    .fetch_one(&elw.pool)
    .await
    .unwrap();
    assert_eq!(stand_y.unwrap_or(0), 0, "Stand der Zuordnung Y am ELW");
}

/// LLH-1851: Wird dieselbe Org am Hub nach dem Widerruf erneut zugeordnet, lebt der Spiegel wieder
/// auf.
#[tokio::test]
async fn neue_zuordnung_an_dieselbe_org_gleicht_den_spiegel_wieder_ab() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "fuehrungspersonal").await;
    etb_eintrag(&elw, e, "Vor dem Widerruf").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    widerrufen_am_hub(&hub, &elw, &hub.admin).await;
    let (org, _, _, mitglieder) = spiegel_zustand(&hub, s).await;

    neu_zuordnen(&hub, &elw, &hub.admin).await;
    etb_eintrag(&elw, e, "Nach der Neuzuordnung").await;
    abgleichen(&elw).await;
    abgleichen(&elw).await;

    let (org_nach, ko, beendet, mitglieder_nach) = spiegel_zustand(&hub, s).await;
    assert_eq!(org_nach, org);
    assert!(beendet.is_none(), "wieder im Abgleich");
    let aktiv: i64 = eine(
        &hub.pool,
        "SELECT id FROM instanz_kopplung_org WHERE widerrufen_at IS NULL",
    )
    .await;
    assert_eq!(ko, Some(aktiv), "an der neuen Zuordnung");
    assert_eq!(mitglieder_nach, mitglieder);
    assert!(etb_inhalte(&hub, s)
        .await
        .contains(&"Nach der Neuzuordnung".to_string()));
    let (st, _) = common::anfrage(
        &hub.app,
        "GET",
        &format!("/api/incidents/{s}"),
        &erika,
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
}

// ── Wiederöffnen beim Führer (LLH-1814, Spec `einsatz-abschluss`) ───────────────────────────

/// „Führende Instanz öffnet wieder“: der Rückweg nach `aktiv` läuft über den Spiegel-Log der
/// Tabelle `einsatz`; der Spiegel beim Gegenüber ist nach dem nächsten Abgleich wieder aktiv.
#[tokio::test]
async fn ein_beim_fuehrer_wieder_geoeffneter_einsatz_ist_beim_gegenueber_wieder_aktiv() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen_mit(&hub.app, &hub.admin, "Alarm Hub").await;
    etb_eintrag(&hub, e, "Alarm eingegangen").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&elw).await;
    let status = |i: &Instanz, id: i64| {
        let pool = i.pool.clone();
        async move {
            eine::<String>(
                &pool,
                &format!("SELECT status FROM einsatz WHERE id = {id}"),
            )
            .await
        }
    };
    assert_eq!(status(&elw, s).await, "aktiv");

    let (st, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &hub.admin,
        None,
    )
    .await;
    assert!(st.is_success(), "{v}");
    for _ in 0..2 {
        abgleichen(&elw).await;
    }
    assert_eq!(status(&elw, s).await, "abgeschlossen", "Abschluss kommt an");

    // Am Spiegel öffnet niemand wieder.
    let (st, v) = common::anfrage_json(
        &elw.app,
        "POST",
        &format!("/api/incidents/{s}/reopen"),
        &elw.admin,
        Some(&json!({ "grund": "Versehen" })),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT, "{v}");

    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{e}/reopen"),
        &hub.admin,
        Some(&json!({ "grund": "Versehen" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    for _ in 0..2 {
        abgleichen(&elw).await;
    }
    assert_eq!(status(&elw, s).await, "aktiv", "Rückweg kommt an");
    let am_spiegel: Option<String> = eine(
        &elw.pool,
        &format!("SELECT abgeschlossen_at FROM einsatz WHERE id = {s}"),
    )
    .await;
    assert_eq!(am_spiegel, None);
    assert!(etb_inhalte(&elw, s)
        .await
        .iter()
        .any(|t| t.starts_with("Einsatz wieder geöffnet")));
}

/// Legt am Spiegel eine Gerätekopplung und eine Freigabe für einen Maschinenzugang an, wie sie
/// eine Führungsübergabe am abgebenden Ende stehen lässt (beide Tabellen werden nicht gespiegelt).
/// Liefert die Kennung der Kopplung.
async fn kopplung_und_freigabe_am_spiegel(i: &Instanz, einsatz: i64, nr: i64) -> i64 {
    let org: i64 = eine(
        &i.pool,
        &format!("SELECT org_id FROM einsatz WHERE id = {einsatz}"),
    )
    .await;
    let admin: i64 = eine(
        &i.pool,
        "SELECT id FROM benutzer WHERE benutzername = 'admin'",
    )
    .await;
    let konto: i64 = sqlx::query_scalar(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, \
         org_rolle) VALUES (?, 'Monitor', ?, 'x', 'keiner', 'keine') RETURNING id",
    )
    .bind(org)
    .bind(format!("geraet-test-{nr}"))
    .fetch_one(&i.pool)
    .await
    .unwrap();
    let kopplung: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, erstellt_von, \
         laeuft_ab_at) VALUES (?, ?, 'lagemonitor', 'Monitor', ?, '2099-01-01 00:00:00') \
         RETURNING id",
    )
    .bind(einsatz)
    .bind(konto)
    .bind(admin)
    .fetch_one(&i.pool)
    .await
    .unwrap();
    let zugang = format!("zugang-{nr}");
    sqlx::query(
        "INSERT INTO maschinenzugang (id, org_id, name, scopes, zustand) \
         VALUES (?, ?, 'Leitstelle', '[]', 'aktiv')",
    )
    .bind(&zugang)
    .bind(org)
    .execute(&i.pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO maschinenzugang_freigabe (zugang_id, einsatz_id) VALUES (?, ?)")
        .bind(&zugang)
        .bind(einsatz)
        .execute(&i.pool)
        .await
        .unwrap();
    kopplung
}

/// Spec `einsatz-abschluss`, „Kopplung bleibt beendet am Spiegel“: Kopplungen und Freigaben, die
/// am Spiegel stehen (etwa nach einer Führungsübergabe), enden, sobald der Abschluss über die
/// Übernahme ankommt, und leben nicht wieder auf, wenn der Führer binnen 24 Stunden wieder
/// öffnet. Auch eine, die den Abschluss am Spiegel überstanden hat (älterer Stand), endet mit
/// dem Rückweg nach `aktiv`.
#[tokio::test]
async fn am_spiegel_bleiben_kopplung_und_freigabe_nach_dem_wiederoeffnen_beendet() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen_mit(&hub.app, &hub.admin, "Alarm Hub").await;
    etb_eintrag(&hub, e, "Alarm eingegangen").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&elw).await;
    let erste = kopplung_und_freigabe_am_spiegel(&elw, s, 1).await;
    let gilt = |kopplung: i64| {
        let pool = elw.pool.clone();
        async move {
            lifeline_hub::geraet::repo::kontext_wenn_gueltig(&pool, kopplung)
                .await
                .unwrap()
                .is_some()
        }
    };
    let freigaben = || {
        let pool = elw.pool.clone();
        async move {
            eine::<i64>(
                &pool,
                &format!("SELECT COUNT(*) FROM maschinenzugang_freigabe WHERE einsatz_id = {s}"),
            )
            .await
        }
    };
    let widerrufen = |kopplung: i64| {
        let pool = elw.pool.clone();
        async move {
            eine::<Option<String>>(
                &pool,
                &format!("SELECT widerrufen_at FROM geraet_kopplung WHERE id = {kopplung}"),
            )
            .await
            .is_some()
        }
    };
    assert!(gilt(erste).await, "vor dem Abschluss gilt die Kopplung");
    assert_eq!(freigaben().await, 1);

    let (st, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &hub.admin,
        None,
    )
    .await;
    assert!(st.is_success(), "{v}");
    for _ in 0..2 {
        abgleichen(&elw).await;
    }
    assert!(
        widerrufen(erste).await,
        "der Abschluss beendet die Kopplung am Spiegel"
    );
    assert_eq!(
        freigaben().await,
        0,
        "der Abschluss beendet die Freigabe am Spiegel"
    );

    // Ein Rest aus einem älteren Stand: am abgeschlossenen Spiegel noch offen.
    let zweite = kopplung_und_freigabe_am_spiegel(&elw, s, 2).await;
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{e}/reopen"),
        &hub.admin,
        Some(&json!({ "grund": "Versehen" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    for _ in 0..2 {
        abgleichen(&elw).await;
    }
    let status: String = eine(
        &elw.pool,
        &format!("SELECT status FROM einsatz WHERE id = {s}"),
    )
    .await;
    assert_eq!(status, "aktiv", "Rückweg kommt an");
    for k in [erste, zweite] {
        assert!(!gilt(k).await, "Kopplung {k} lebt nicht wieder auf");
        assert!(widerrufen(k).await, "Kopplung {k} ist widerrufen");
    }
    assert_eq!(freigaben().await, 0, "keine Freigabe lebt wieder auf");
}

/// Status des Abrufs `GET /api/external/v1/situation-picture` mit dem Schlüssel eines Links.
async fn lagebild_abruf(i: &Instanz, schluessel: &str) -> StatusCode {
    use axum::body::Body;
    use axum::http::{header, Request};
    use tower::ServiceExt;
    i.app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/external/v1/situation-picture")
                .header(header::AUTHORIZATION, format!("Bearer {schluessel}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
}

/// LLH-2229: Schließt der Führer ohne Netz ab und öffnet binnen 24 Stunden wieder, sieht der
/// Spiegel beim nächsten Abgleich nur `aktiv` → `aktiv`. Den verpassten Abschluss erkennt er am
/// Abschlusszähler des Kopfs: Ein Lagebild-Link „bis Einsatzende“, eine Gerätekopplung und eine
/// Freigabe am Spiegel enden trotzdem (Spec `einsatz-abschluss`, „Kopplung bleibt beendet am
/// Spiegel“).
#[tokio::test]
async fn am_spiegel_enden_zugaenge_auch_wenn_abschluss_und_wiederoeffnen_dazwischen_lagen() {
    use lifeline_hub::lagebild_extern::{self, LagebildDauer, LagebildStufe};

    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen_mit(&hub.app, &hub.admin, "Alarm Hub").await;
    etb_eintrag(&hub, e, "Alarm eingegangen").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&elw).await;
    let kopplung = kopplung_und_freigabe_am_spiegel(&elw, s, 1).await;
    let admin: i64 = eine(
        &elw.pool,
        "SELECT id FROM benutzer WHERE benutzername = 'admin'",
    )
    .await;
    let schluessel = lagebild_extern::neuer_schluessel();
    let mut conn = elw.pool.acquire().await.unwrap();
    lagebild_extern::anlegen_tx(
        &mut conn,
        s,
        "Presse",
        LagebildStufe::Oeffentlich,
        LagebildDauer::Einsatzende,
        &lagebild_extern::hash(&schluessel),
        admin,
    )
    .await
    .unwrap();
    drop(conn);
    assert_eq!(
        lagebild_abruf(&elw, &schluessel).await,
        StatusCode::OK,
        "vor dem Abschluss gilt der Link am Spiegel"
    );

    // Abschluss und Wiederöffnen am Führer, ohne dass der Spiegel dazwischen abgleicht.
    let (st, v) = common::anfrage(
        &hub.app,
        "POST",
        &format!("/api/incidents/{e}/close"),
        &hub.admin,
        None,
    )
    .await;
    assert!(st.is_success(), "{v}");
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{e}/reopen"),
        &hub.admin,
        Some(&json!({ "grund": "Versehen" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    for _ in 0..2 {
        abgleichen(&elw).await;
    }
    let status: String = eine(
        &elw.pool,
        &format!("SELECT status FROM einsatz WHERE id = {s}"),
    )
    .await;
    assert_eq!(status, "aktiv", "der Spiegel sah nie einen Abschluss");

    assert_eq!(
        lagebild_abruf(&elw, &schluessel).await,
        StatusCode::UNAUTHORIZED,
        "der Link „bis Einsatzende“ endet mit dem verpassten Abschluss"
    );
    let widerrufen: Option<String> = eine(
        &elw.pool,
        &format!("SELECT widerrufen_at FROM geraet_kopplung WHERE id = {kopplung}"),
    )
    .await;
    assert!(
        widerrufen.is_some(),
        "die Kopplung am Spiegel ist widerrufen"
    );
    let freigaben: i64 = eine(
        &elw.pool,
        &format!("SELECT COUNT(*) FROM maschinenzugang_freigabe WHERE einsatz_id = {s}"),
    )
    .await;
    assert_eq!(freigaben, 0, "die Freigabe am Spiegel endet");

    // Ein Kopf ohne neuen Abschluss (gleicher Zähler) beendet nichts, was danach am Spiegel
    // entstand.
    let zweite = kopplung_und_freigabe_am_spiegel(&elw, s, 2).await;
    let (st, v) = common::anfrage_json(
        &hub.app,
        "PATCH",
        &format!("/api/incidents/{e}"),
        &hub.admin,
        Some(&json!({ "bezeichnung": "Alarm Hub, Lage ruhig" })),
    )
    .await;
    assert!(st.is_success(), "{v}");
    for _ in 0..2 {
        abgleichen(&elw).await;
    }
    let bezeichnung: String = eine(
        &elw.pool,
        &format!("SELECT bezeichnung FROM einsatz WHERE id = {s}"),
    )
    .await;
    assert_eq!(bezeichnung, "Alarm Hub, Lage ruhig", "der Kopf kam an");
    let widerrufen: Option<String> = eine(
        &elw.pool,
        &format!("SELECT widerrufen_at FROM geraet_kopplung WHERE id = {zweite}"),
    )
    .await;
    assert!(widerrufen.is_none(), "ohne neuen Abschluss bleibt sie");
}

/// LLH-2229: Ein Spiegel, der beim Abschluss des Führers noch keinen Zähler kannte (etwa weil er
/// erst nach dem Führer auf diesen Stand kam), übernimmt den ersten gelieferten Zähler nur: Kein
/// Zugang endet ohne Abschluss. Einen Abschluss danach erkennt er wieder.
#[tokio::test]
async fn ein_spiegel_ohne_zaehler_beendet_nichts_und_erkennt_den_naechsten_abschluss() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let e = common::einsatz_anlegen_mit(&hub.app, &hub.admin, "Alarm Hub").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&elw).await;
    let schliessen_und_oeffnen = || async {
        let (st, v) = common::anfrage(
            &hub.app,
            "POST",
            &format!("/api/incidents/{e}/close"),
            &hub.admin,
            None,
        )
        .await;
        assert!(st.is_success(), "{v}");
        let (st, v) = common::anfrage_json(
            &hub.app,
            "POST",
            &format!("/api/incidents/{e}/reopen"),
            &hub.admin,
            Some(&json!({ "grund": "Versehen" })),
        )
        .await;
        assert_eq!(st, StatusCode::OK, "{v}");
    };
    let zaehler = || async {
        eine::<i64>(
            &elw.pool,
            &format!("SELECT abschluss_zaehler FROM einsatz WHERE id = {s}"),
        )
        .await
    };
    let widerrufen = |kopplung: i64| {
        let pool = elw.pool.clone();
        async move {
            eine::<Option<String>>(
                &pool,
                &format!("SELECT widerrufen_at FROM geraet_kopplung WHERE id = {kopplung}"),
            )
            .await
            .is_some()
        }
    };
    assert_eq!(zaehler().await, 0);

    // Der Führer schließt ab und öffnet wieder; der Spiegel kennt den Zähler danach nicht (wie
    // ein Spiegel, der erst später auf diesen Stand kam).
    schliessen_und_oeffnen().await;
    abgleichen(&elw).await;
    let mut tx = elw.pool.begin().await.unwrap();
    for sql in [
        "INSERT INTO spiegel_uebernahme (id) VALUES (1)".to_string(),
        format!("UPDATE einsatz SET abschluss_zaehler = 0 WHERE id = {s}"),
        format!("UPDATE einsatz_spiegel SET abschluss_zaehler_bekannt = 0 WHERE einsatz_id = {s}"),
        "DELETE FROM spiegel_uebernahme".to_string(),
    ] {
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .execute(&mut *tx)
            .await
            .unwrap();
    }
    tx.commit().await.unwrap();

    let erste = kopplung_und_freigabe_am_spiegel(&elw, s, 1).await;
    let (st, v) = common::anfrage_json(
        &hub.app,
        "PATCH",
        &format!("/api/incidents/{e}"),
        &hub.admin,
        Some(&json!({ "bezeichnung": "Alarm Hub, Lage ruhig" })),
    )
    .await;
    assert!(st.is_success(), "{v}");
    for _ in 0..2 {
        abgleichen(&elw).await;
    }
    assert_eq!(zaehler().await, 1, "der erste Zähler wird übernommen");
    assert!(!widerrufen(erste).await, "ohne Abschluss endet nichts");

    schliessen_und_oeffnen().await;
    for _ in 0..2 {
        abgleichen(&elw).await;
    }
    assert_eq!(zaehler().await, 2);
    assert!(widerrufen(erste).await, "den nächsten Abschluss erkennt er");
}

/// Erika als Mitarbeit am Führer (ELW); der Hub spiegelt den Einsatz. Gibt Einsatz am ELW,
/// Spiegel am Hub und Erikas Cookie am Hub zurück.
async fn mitarbeit_am_spiegel(hub: &Instanz, elw: &Instanz) -> (i64, i64, String) {
    let (_, erika, erika_elw) = gemeinsames_konto(hub, elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "mitarbeit").await;
    abgleichen(elw).await;
    (e, spiegel_von(hub).await, erika)
}

#[tokio::test]
async fn mitarbeit_beantragt_etb_eintrag_am_spiegel() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (e, s, erika) = mitarbeit_am_spiegel(&hub, &elw).await;
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(
            &json!({ "typ": "meldung", "inhalt": "Von der Mitarbeit", "von": "A", "an": "B",
                       "client_id": "m-1" }),
        ),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let verfasser: String = eine(
        &elw.pool,
        &format!(
            "SELECT b.benutzername FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id \
             WHERE e.einsatz_id = {e} AND e.inhalt = 'Von der Mitarbeit'"
        ),
    )
    .await;
    assert_eq!(verfasser, "erika", "beim Führer im Namen der Mitarbeit");
}

#[tokio::test]
async fn mitarbeit_beantragt_keine_person_am_spiegel() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, s, erika) = mitarbeit_am_spiegel(&hub, &elw).await;
    let (st, _) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/persons"),
        &erika,
        Some(&json!({ "name": "Max", "client_id": "m-p-1" })),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    let n: i64 = eine(&hub.pool, "SELECT COUNT(*) FROM spiegel_antrag").await;
    assert_eq!(n, 0, "kein Antrag abgelegt");
}

#[tokio::test]
async fn beobachter_beantragt_weiter_nichts() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    common::rolle_setzen(&elw.app, &elw.admin, e, erika_elw, "beobachter").await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    for (pfad, body) in [
        (
            format!("/api/incidents/{s}/etb"),
            json!({ "typ": "meldung", "inhalt": "X", "von": "A", "an": "B", "client_id": "b-e" }),
        ),
        (
            format!("/api/incidents/{s}/reports"),
            json!({ "inhalt": "X", "client_id": "b-m" }),
        ),
    ] {
        let (st, _) = common::anfrage_json(&hub.app, "POST", &pfad, &erika, Some(&body)).await;
        assert_eq!(st, StatusCode::FORBIDDEN, "{pfad}");
    }
}

/// Der Führer führt den Antrag als Konto der Mitarbeit aus (`AntragAkteur`, Rolle aus der
/// Mitgliedschaft am Führer): Die Eigen-Prüfungen der Routen greifen dort, eine Lagemeldung
/// und eine Anordnung der Mitarbeit werden abgelehnt und nie angelegt.
#[tokio::test]
async fn der_fuehrer_lehnt_lagemeldung_und_anordnung_der_mitarbeit_ab() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (e, s, erika) = mitarbeit_am_spiegel(&hub, &elw).await;
    for (pfad, body) in [
        (
            format!("/api/incidents/{s}/etb"),
            json!({ "typ": "anordnung", "inhalt": "Befehl", "von": "A", "an": "B",
                    "client_id": "m-anordnung" }),
        ),
        (
            format!("/api/incidents/{s}/reports"),
            json!({ "inhalt": "Lage", "meldungsart": "lagemeldung",
                    "ereigniszeit": "2026-11-10 08:00:00", "client_id": "m-lage" }),
        ),
    ] {
        let (st, v) = common::anfrage_json(&hub.app, "POST", &pfad, &erika, Some(&body)).await;
        assert_eq!(st, StatusCode::ACCEPTED, "{pfad}: {v}");
    }
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let abgelehnt: i64 = eine(
        &hub.pool,
        "SELECT COUNT(*) FROM spiegel_antrag WHERE zustand = 'abgelehnt'",
    )
    .await;
    assert_eq!(abgelehnt, 2);
    let angelegt: i64 = eine(
        &elw.pool,
        &format!(
            "SELECT (SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = {e} AND typ = 'anordnung') \
             + (SELECT COUNT(*) FROM meldung WHERE einsatz_id = {e} AND meldungsart = 'lagemeldung')"
        ),
    )
    .await;
    assert_eq!(angelegt, 0);
}

// ── Eigene Einsatzrollen (LLH-2282, Entwurf §7) ──────────────────────────────────────────────

/// Legt am Führer (ELW) eine eigene Einsatzrolle an und liefert ihre ID.
async fn eigene_rolle(elw: &Instanz, name: &str, rechte: &[&str]) -> i64 {
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        "/api/incident-roles",
        &elw.admin,
        Some(&json!({ "name": name, "permissions": common::mit_lesen(rechte) })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Rolle anlegen: {v}");
    v["id"].as_i64().unwrap()
}

/// Weist Erika am Führer die eigene Rolle zu, optional mit Führungsfunktion.
async fn eigene_rolle_zuweisen(
    elw: &Instanz,
    einsatz: i64,
    erika_elw: i64,
    rolle_id: i64,
    funktion: Option<&str>,
) {
    let (s, v) = common::anfrage_json(
        &elw.app,
        "PUT",
        &format!("/api/incidents/{einsatz}/members/{erika_elw}"),
        &elw.admin,
        Some(&json!({ "rolle_id": rolle_id, "fuehrungsfunktion": funktion })),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "Rolle zuweisen: {v}");
}

/// Die Mitgliedschaft am Spiegel: (Grundstufe, rolle_id, rolle_name, rechte, fuehrungsfunktion).
async fn mitgliedschaft_am_spiegel(
    hub: &Instanz,
    spiegel: i64,
    erika_hub: i64,
) -> (
    String,
    Option<i64>,
    Option<String>,
    Option<String>,
    Option<String>,
) {
    sqlx::query_as(
        "SELECT einsatz_rolle, rolle_id, rolle_name, rechte, fuehrungsfunktion \
         FROM einsatz_mitgliedschaft WHERE einsatz_id = ? AND benutzer_id = ?",
    )
    .bind(spiegel)
    .bind(erika_hub)
    .fetch_one(&hub.pool)
    .await
    .unwrap()
}

/// Die Rechte, die der Einsatzkopf am Spiegel für das Konto nennt.
async fn meine_rechte(i: &Instanz, einsatz: i64, cookie: &str) -> Vec<String> {
    let (s, v) = common::anfrage(
        &i.app,
        "GET",
        &format!("/api/incidents/{einsatz}"),
        cookie,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    serde_json::from_value(v["meine_rechte"].clone()).unwrap()
}

/// Die Rechte einer eigenen Rolle reisen mit der Mitgliedschaft zum Spiegel; der Spiegel prüft
/// mit denselben Gates gegen diese Menge (Entwurf §7).
#[tokio::test]
async fn eigene_rolle_reist_mit_rechten_zum_spiegel() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (erika_hub, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let rolle = eigene_rolle(&elw, "S2 Lage", &["module:lagekarte:write"]).await;
    eigene_rolle_zuweisen(&elw, e, erika_elw, rolle, None).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;

    let (grundstufe, rolle_id, name, rechte, _) =
        mitgliedschaft_am_spiegel(&hub, s, erika_hub).await;
    assert_eq!(grundstufe, "beobachter");
    assert_eq!(rolle_id, Some(rolle), "nur informativ, kein Fremdschlüssel");
    assert_eq!(name.as_deref(), Some("S2 Lage"));
    let mit_lesen = common::mit_lesen_spalte(&["module:lagekarte:write"]);
    assert_eq!(rechte.as_deref(), Some(mit_lesen.as_str()));
    assert_eq!(
        meine_rechte(&hub, s, &erika).await,
        common::mit_lesen(&["module:lagekarte:write"])
    );

    // Lagekarte ja: das Gate lässt durch, erst der Spiegel sperrt (409). Kräfte nein: 403.
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/map-views"),
        &erika,
        Some(&json!({ "name": "Nord" })),
    )
    .await;
    assert_eq!(st, StatusCode::CONFLICT, "{v}");
    assert_eq!(v["error"], SPIEGEL_409);
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/units"),
        &erika,
        Some(&json!({ "name": "1. Zug" })),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN, "{v}");
}

/// Ein älteres Gegenüber kennt eigene Rollen nicht: Es bekommt die Zeile ohne `rolle_id`,
/// `rolle_name` und `rechte`, es gilt die Grundstufe (fail-closed, Entwurf §7).
#[tokio::test]
async fn aelteres_gegenueber_bekommt_die_grundstufe_ohne_rechtespalten() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (erika_hub, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    // Der ELW hält den Hub für älter (er hat die Fähigkeit nicht gemeldet).
    exec(
        &elw.pool,
        "UPDATE instanz_kopplung SET gegenueber_rollen_rechte = 0",
    )
    .await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let rolle = eigene_rolle(
        &elw,
        "Erfassung und Lage",
        &[
            "module:meldungen:record",
            "module:chat:record",
            "module:etb:record",
            "module:dokumente:record",
            "module:lagekarte:write",
        ],
    )
    .await;
    eigene_rolle_zuweisen(&elw, e, erika_elw, rolle, None).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;

    let (grundstufe, rolle_id, name, rechte, _) =
        mitgliedschaft_am_spiegel(&hub, s, erika_hub).await;
    assert_eq!(grundstufe, "mitarbeit", "die Grundstufe der eigenen Rolle");
    assert_eq!((rolle_id, name, rechte), (None, None, None));
    // Die Grundstufe Mitarbeit liest alle Module (LLH-2526).
    let mut erwartet = common::mit_lesen(&[
        "module:chat:record",
        "module:etb:record",
        "module:meldungen:record",
        "module:dokumente:record",
    ]);
    erwartet.sort();
    let mut gelesen = meine_rechte(&hub, s, &erika).await;
    gelesen.sort();
    assert_eq!(gelesen, erwartet, "keine Lagekarte über die Grundstufe");
}

/// Umgekehrt: Kommt eine Zeile von einem Gegenüber, das die Fähigkeit nicht gemeldet hat, gelten
/// ihre Rechtespalten nicht; der Spiegel setzt sie leer und prüft mit der Grundstufe.
#[tokio::test]
async fn von_einem_gegenueber_ohne_faehigkeit_gelten_die_rechtespalten_nicht() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (erika_hub, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    exec(
        &hub.pool,
        "UPDATE instanz_kopplung SET gegenueber_rollen_rechte = 0",
    )
    .await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let rolle = eigene_rolle(&elw, "S2 Lage", &["module:lagekarte:write"]).await;
    eigene_rolle_zuweisen(&elw, e, erika_elw, rolle, None).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;

    let (grundstufe, rolle_id, name, rechte, _) =
        mitgliedschaft_am_spiegel(&hub, s, erika_hub).await;
    assert_eq!(grundstufe, "beobachter");
    assert_eq!((rolle_id, name, rechte), (None, None, None));
    assert_eq!(
        meine_rechte(&hub, s, &erika).await,
        common::mit_lesen(&[]),
        "Beobachter liest nur"
    );
}

/// Eine eigene Rolle mit `incident:leadership` unter der Grundstufe Führungspersonal behält am
/// Spiegel ihre Führungsfunktion: `strip_funktion` fragt die gespiegelten Rechte, nicht die
/// Grundstufe.
#[tokio::test]
async fn funktion_einer_eigenen_fuehrungsrolle_ueberlebt_die_spiegelung() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (erika_hub, _, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let rolle = eigene_rolle(
        &elw,
        "S2 mit Führung",
        &["incident:leadership", "module:lagekarte:write"],
    )
    .await;
    eigene_rolle_zuweisen(&elw, e, erika_elw, rolle, Some("s2")).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;

    let (grundstufe, _, _, _, funktion) = mitgliedschaft_am_spiegel(&hub, s, erika_hub).await;
    assert_eq!(grundstufe, "beobachter");
    assert_eq!(funktion.as_deref(), Some("s2"), "die Funktion bleibt");
}

/// Rechte-Schlüssel, die diese Instanz nicht kennt (neuere oder fehlerhafte Gegenstelle), fallen
/// beim Empfang weg und gewähren nichts; gespeichert wird nur die gültige Menge.
#[tokio::test]
async fn unbekannte_rechte_vom_gegenueber_gewaehren_nichts() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (erika_hub, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let rolle = eigene_rolle(&elw, "S2 Lage", &["module:lagekarte:write"]).await;
    eigene_rolle_zuweisen(&elw, e, erika_elw, rolle, None).await;
    // Am Führer an der API vorbei: Schlüssel eines unbekannten Moduls und Rechts und ein
    // `record` an einem Modul ohne Erfassen.
    exec(
        &elw.pool,
        &format!(
            "UPDATE einsatz_mitgliedschaft SET rechte = '[\"module:lagekarte:write\", \
             \"module:zukunft:write\", \"incident:allmacht\", \"module:lagekarte:record\"]' \
             WHERE einsatz_id = {e} AND benutzer_id = {erika_elw}"
        ),
    )
    .await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;

    // Der Abzug am Führer nennt kein Lesen; die Lagekarte liest er über ihr Schreiben (LLH-2526).
    let (_, _, _, rechte, _) = mitgliedschaft_am_spiegel(&hub, s, erika_hub).await;
    assert_eq!(
        rechte.as_deref(),
        Some(r#"["module:lagekarte:read","module:lagekarte:write"]"#)
    );
    assert_eq!(
        meine_rechte(&hub, s, &erika).await,
        vec![
            "module:lagekarte:read".to_string(),
            "module:lagekarte:write".to_string()
        ]
    );
}

/// Legt am Führer eine eigene Rolle mit genau `rechte` an (ohne [`common::mit_lesen`]).
async fn eigene_rolle_genau(elw: &Instanz, name: &str, rechte: &[String]) -> i64 {
    let (s, v) = common::anfrage_json(
        &elw.app,
        "POST",
        "/api/incident-roles",
        &elw.admin,
        Some(&json!({ "name": name, "permissions": rechte })),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "Rolle anlegen: {v}");
    v["id"].as_i64().unwrap()
}

/// Lesen in allen Modulen außer Betroffene (LLH-2526).
fn ohne_betroffene() -> Vec<String> {
    common::mit_lesen(&[])
        .into_iter()
        .filter(|k| k != "module:personen:read")
        .collect()
}

async fn mitgliedschaften_am_spiegel(hub: &Instanz, spiegel: i64, erika_hub: i64) -> i64 {
    eine(
        &hub.pool,
        &format!(
            "SELECT COUNT(*) FROM einsatz_mitgliedschaft \
             WHERE einsatz_id = {spiegel} AND benutzer_id = {erika_hub}"
        ),
    )
    .await
}

/// LLH-2527 (Entwurf LLH-2526 §5): Ein Gegenüber ohne abwählbares Lesen bekommt eine
/// Mitgliedschaft, die nicht alle Module liest, als Löschung; die Person ist dort kein Mitglied.
/// Meldet es die Fähigkeit, geht die Mitgliedschaft neu hinaus, nun mit ihrer Rolle.
#[tokio::test]
async fn eingeschraenktes_lesen_fehlt_am_aelteren_spiegel() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (erika_hub, _erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    exec(
        &elw.pool,
        "UPDATE instanz_kopplung SET gegenueber_rollen_lesen = 0",
    )
    .await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let rolle = eigene_rolle_genau(&elw, "Presse", &ohne_betroffene()).await;
    eigene_rolle_zuweisen(&elw, e, erika_elw, rolle, None).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    assert_eq!(
        mitgliedschaften_am_spiegel(&hub, s, erika_hub).await,
        0,
        "am älteren Spiegel kein Mitglied"
    );

    melden(&elw).await;
    abgleichen(&elw).await;
    assert_eq!(
        eine::<i64>(
            &elw.pool,
            "SELECT gegenueber_rollen_lesen FROM instanz_kopplung"
        )
        .await,
        1
    );
    let (_, _, name, rechte, _) = mitgliedschaft_am_spiegel(&hub, s, erika_hub).await;
    assert_eq!(name.as_deref(), Some("Presse"));
    let rechte = rechte.unwrap();
    assert!(!rechte.contains("module:personen:read"), "{rechte}");
    assert!(rechte.contains("module:etb:read"), "{rechte}");
}

/// Umgekehrt: Kommt ein Abzug von einem Führer ohne abwählbares Lesen, liest er alle Module; dort
/// liest jedes Mitglied jedes Modul (LLH-2526).
#[tokio::test]
async fn abzug_eines_aelteren_fuehrers_liest_alle_module() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (erika_hub, _erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    exec(
        &hub.pool,
        "UPDATE instanz_kopplung SET gegenueber_rollen_lesen = 0",
    )
    .await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let rolle = eigene_rolle_genau(&elw, "Presse", &ohne_betroffene()).await;
    eigene_rolle_zuweisen(&elw, e, erika_elw, rolle, None).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;
    let (_, _, _, rechte, _) = mitgliedschaft_am_spiegel(&hub, s, erika_hub).await;
    assert_eq!(rechte, Some(common::mit_lesen_spalte(&[])));
}

/// Ein Antrag am Spiegel läuft beim Führer unter den Rechten, die dort gelten (Entwurf §7): Der
/// Spiegel nimmt ihn nach seinem Abzug an, der Führer prüft neu und lehnt ab, wenn die Rolle das
/// Recht inzwischen nicht mehr trägt.
#[tokio::test]
async fn antrag_am_spiegel_prueft_der_fuehrer_mit_den_rechten() {
    let (hub, elw) = gekoppelt_gemeldet().await;
    let (_, erika, erika_elw) = gemeinsames_konto(&hub, &elw, "erika").await;
    let e = common::einsatz_anlegen(&elw.app, &elw.admin).await;
    let rolle = eigene_rolle(
        &elw,
        "ETB-Schreiber",
        &["module:etb:record", "module:lagekarte:write"],
    )
    .await;
    eigene_rolle_zuweisen(&elw, e, erika_elw, rolle, None).await;
    abgleichen(&elw).await;
    let s = spiegel_von(&hub).await;

    let etb = |inhalt: &'static str, client_id: &'static str| json!({ "typ": "meldung", "inhalt": inhalt, "von": "A", "an": "B", "client_id": client_id });
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(&etb("Mit Recht", "r-1")),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    let angelegt = |inhalt: &'static str| {
        format!(
            "SELECT COUNT(*) FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id \
             WHERE e.einsatz_id = {e} AND e.inhalt = '{inhalt}' AND b.benutzername = 'erika'"
        )
    };
    assert_eq!(eine::<i64>(&elw.pool, &angelegt("Mit Recht")).await, 1);

    // Der Spiegel nimmt den nächsten Antrag nach seinem Abzug an; vor dem Abgleich nimmt der
    // Führer der Rolle das ETB.
    let (st, v) = common::anfrage_json(
        &hub.app,
        "POST",
        &format!("/api/incidents/{s}/etb"),
        &erika,
        Some(&etb("Ohne Recht", "r-2")),
    )
    .await;
    assert_eq!(st, StatusCode::ACCEPTED, "{v}");
    let (st, v) = common::anfrage_json(
        &elw.app,
        "PUT",
        &format!("/api/incident-roles/{rolle}"),
        &elw.admin,
        Some(&json!({
            "name": "ETB-Schreiber",
            "permissions": common::mit_lesen(&["module:lagekarte:write"]),
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK, "{v}");
    for _ in 0..3 {
        abgleichen(&elw).await;
    }
    assert_eq!(
        eine::<i64>(&elw.pool, &angelegt("Ohne Recht")).await,
        0,
        "der Führer prüft mit seinen Rechten"
    );
    let abgelehnt: i64 = eine(
        &hub.pool,
        "SELECT COUNT(*) FROM spiegel_antrag WHERE zustand = 'abgelehnt'",
    )
    .await;
    assert_eq!(abgelehnt, 1);
}
