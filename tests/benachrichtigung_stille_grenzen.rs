//! Hinweise zu bisher stillen Grenzen (LLH-2277, Entwurf `/mnt/project-files/LLH-2277/entwurf.md`,
//! Spec `benachrichtigungen`): je Takt des Erinnerungs-Schedulers
//!
//! - Rückmeldung ab dem Eintreffen (1a): eine Einheit ohne jede Rückmeldung wird ab ihrem
//!   Eintreffen + Frist überfällig (`rueckmeldung_ueberfaellig`, Bezug Einheit);
//! - „Dienst zu lang“ (1b): die laufende Dienststrecke einer Einheit ist echt länger als der
//!   Höchstdienst des Schichtplans (`dienst_zu_lang`, Bezug Einheit, an die Ablösung);
//! - Nachforderung überfällig (3a): zugesagt oder unterwegs und die erwartete Eintreffzeit
//!   verstrichen (`nachforderung_ueberfaellig`, an Ersteller und S4);
//! - „Wechsel fällig“ an UHS und Pause (6): gebündelt je Zeitpunkt (`plan_wechsel_faellig`, Bezug
//!   `schichtplan_wechsel`), erledigt mit dem Vollzug;
//! - Kopplung läuft ab (8): 60 Minuten vor dem Ablauf eines gekoppelten Geräts an die
//!   Einsatzleitung (`kopplung_laeuft_ab`, Bezug `geraet_kopplung`).
//!
//! Alles Eingang (Stufe `hinweis`), nie Alarm; je Anlass genau einmal. Die Uhr ist gesetzt.

use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use lifeline_hub::live::LiveHub;
use serde_json::{json, Value};

use crate::common;
use common::{
    anfrage, benutzer_anlegen, einheit_bilden, einsatz_anlegen, login_cookie,
    setup_mit_pool_und_live,
};

struct Welt {
    app: axum::Router,
    pool: sqlx::SqlitePool,
    live: LiveHub,
    admin: String,
    admin_id: i64,
    einsatz: i64,
}

/// Eine gespeicherte Benachrichtigung: (Empfänger, Stufe, Bezugstyp, Bezugskennung).
type Zeile = (i64, String, String, i64);

fn t(s: &str) -> DateTime<Utc> {
    lifeline_hub::zeit::parse_utc(s).unwrap()
}

async fn welt() -> Welt {
    let (app, pool, live) = setup_mit_pool_und_live().await;
    let admin = login_cookie(&app, "admin", "startpw12").await;
    let admin_id: i64 = sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'admin'")
        .fetch_one(&pool)
        .await
        .unwrap();
    let einsatz = einsatz_anlegen(&app, &admin).await;
    sqlx::query("DELETE FROM benachrichtigung")
        .execute(&pool)
        .await
        .unwrap();
    Welt {
        app,
        pool,
        live,
        admin,
        admin_id,
        einsatz,
    }
}

impl Welt {
    async fn zeilen(&self, art: &str) -> Vec<Zeile> {
        sqlx::query_as(
            "SELECT benutzer_id, stufe, bezug_typ, bezug_id FROM benachrichtigung \
             WHERE art = ? ORDER BY id, benutzer_id",
        )
        .bind(art)
        .fetch_all(&self.pool)
        .await
        .unwrap()
    }

    /// Der offene Eintrag der Art im Verlauf des Admins.
    async fn eintrag(&self, art: &str) -> Value {
        let (s, v) = anfrage(
            &self.app,
            "GET",
            "/api/notifications?offen=true",
            &self.admin,
            None,
        )
        .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        v.as_array()
            .unwrap()
            .iter()
            .find(|e| e["art"] == art)
            .cloned()
            .unwrap_or_else(|| panic!("kein {art} im Verlauf: {v}"))
    }

    async fn zeitachse(&self, einheit: i64, art: &str, zeit: &str) {
        sqlx::query(
            "INSERT INTO einsatz_kraft_zeitachse \
             (einsatz_id, einheit_id, art, zeitpunkt_at, quelle, erfasst_von) \
             VALUES (?, ?, ?, ?, 'nachtrag', ?)",
        )
        .bind(self.einsatz)
        .bind(einheit)
        .bind(art)
        .bind(zeit)
        .bind(self.admin_id)
        .execute(&self.pool)
        .await
        .unwrap();
    }
}

// ── 1a: Rückmeldung ab dem Eintreffen ───────────────────────────────────────────────────────────

/// Spec „Rückmeldung ab dem Eintreffen“: eine eingetroffene Einheit ohne jede Rückmeldung ist ab
/// Eintreffen + Frist (Vorgabe 60 min) überfällig, einmal je Eintreffen. Eine Rückmeldung danach
/// führt zurück auf die gewohnte Regel.
#[tokio::test]
async fn ohne_rueckmeldung_zaehlt_die_frist_ab_dem_eintreffen() {
    use lifeline_hub::meldung::rueckmeldung::ueberfaellige_melden;
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    let still = einheit_bilden(&w.app, &w.admin, w.einsatz, "2. Zug").await;
    w.zeitachse(zug, "eintreffen", "2026-12-03 08:00:00").await;
    // 2. Zug ist nie eingetroffen: keine Frist.
    let _ = still;

    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 08:59:00")).await,
        0
    );
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 09:00:00")).await,
        1
    );
    let zeilen = w.zeilen("rueckmeldung_ueberfaellig").await;
    assert!(!zeilen.is_empty());
    assert!(
        zeilen
            .iter()
            .all(|z| z.1 == "hinweis" && z.2 == "einheit" && z.3 == zug),
        "{zeilen:?}"
    );
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 10:00:00")).await,
        0,
        "je Eintreffen einmal"
    );

    // Die Rückmeldeliste trägt die Frist ab dem Eintreffen.
    let (s, v) = anfrage(
        &w.app,
        "GET",
        &format!("/api/incidents/{}/reports/check-ins", w.einsatz),
        &w.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let seit = v["seit_eintreffen"].as_array().unwrap();
    assert_eq!(seit.len(), 1, "{v}");
    assert_eq!(seit[0]["einheit_id"], zug);
    assert_eq!(seit[0]["faellig_at"], "2026-12-03 09:00:00");
}

/// LLH-2512: wer seine Einsatzperiode beendet hat (hier entlassen), ruht. Seine alte Rückmeldung
/// meldet nichts, die Rückmeldeliste trägt `ruht`. Trifft er neu ein, läuft die Frist ab diesem
/// Eintreffen, nicht ab der alten Rückmeldung.
#[tokio::test]
async fn ruhende_einheit_meldet_nicht_und_neues_eintreffen_startet_die_frist() {
    use lifeline_hub::meldung::rueckmeldung::ueberfaellige_melden;
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    w.zeitachse(zug, "eintreffen", "2026-12-03 08:00:00").await;
    sqlx::query(
        "INSERT INTO meldung (einsatz_id, lfd_nr, absender, meldeweg, inhalt, \
                              ereigniszeit, eingang_at, erfasst_von_id, einheit_id) \
         VALUES (?, 1, '1. Zug', 'funk', 'Lage unverändert', \
                 '2026-12-03 08:30:00', '2026-12-03 08:30:00', ?, ?)",
    )
    .bind(w.einsatz)
    .bind(w.admin_id)
    .bind(zug)
    .execute(&w.pool)
    .await
    .unwrap();
    w.zeitachse(zug, "entlassung", "2026-12-03 09:00:00").await;

    let rueckmeldung = |w: &Welt| {
        let app = w.app.clone();
        let admin = w.admin.clone();
        let pfad = format!("/api/incidents/{}/reports/check-ins", w.einsatz);
        async move {
            let (s, v) = anfrage(&app, "GET", &pfad, &admin, None).await;
            assert_eq!(s, StatusCode::OK, "{v}");
            v["einheiten"][0].clone()
        }
    };

    // Ohne die Ruhe wäre der Zug ab 09:30 überfällig.
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 09:45:00")).await,
        0,
        "ruhende Einheit"
    );
    let r = rueckmeldung(&w).await;
    assert_eq!(r["bezug_id"], zug, "{r}");
    assert_eq!(r["ruht"], true, "{r}");

    // Neues Eintreffen: Frist ab 10:00, nicht ab der Rückmeldung von 08:30.
    w.zeitachse(zug, "eintreffen", "2026-12-03 10:00:00").await;
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 10:59:00")).await,
        0
    );
    let r = rueckmeldung(&w).await;
    assert!(r.get("ruht").is_none(), "{r}");
    assert_eq!(r["faellig_at"], "2026-12-03 11:00:00", "{r}");
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 11:00:00")).await,
        1
    );
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 12:00:00")).await,
        0,
        "je Eintreffen einmal"
    );
}

/// LLH-2612, Vertrag mit dem Client: eine Einheit ohne jede Rückmeldung steht genau dann in
/// `seit_eintreffen`, wenn der Server von ihr eine Rückmeldung erwartet. Nie eingetroffen oder
/// ohne Rückmeldung entlassen steht sie in keiner Liste; der Client zeigt sie dann neutral
/// („keine Rückmeldung erwartet“), und der Server meldet sie nie als überfällig.
#[tokio::test]
async fn ohne_pflicht_steht_in_keiner_liste_und_meldet_nie() {
    use lifeline_hub::meldung::rueckmeldung::ueberfaellige_melden;
    let w = welt().await;
    let eingetroffen = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    let nur_alarmiert = einheit_bilden(&w.app, &w.admin, w.einsatz, "2. Zug").await;
    let entlassen = einheit_bilden(&w.app, &w.admin, w.einsatz, "3. Zug").await;
    w.zeitachse(eingetroffen, "eintreffen", "2026-12-03 08:00:00")
        .await;
    w.zeitachse(entlassen, "eintreffen", "2026-12-03 08:00:00")
        .await;
    w.zeitachse(entlassen, "entlassung", "2026-12-03 08:30:00")
        .await;

    let (s, v) = anfrage(
        &w.app,
        "GET",
        &format!("/api/incidents/{}/reports/check-ins", w.einsatz),
        &w.admin,
        None,
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["einheiten"].as_array().unwrap().is_empty(), "{v}");
    let seit: Vec<i64> = v["seit_eintreffen"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| x["einheit_id"].as_i64().unwrap())
        .collect();
    assert_eq!(seit, vec![eingetroffen], "{v}");
    assert!(!seit.contains(&nur_alarmiert) && !seit.contains(&entlassen));

    // Dieselbe Regel im Takt: nur der eingetroffene Zug wird überfällig.
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 12:00:00")).await,
        1
    );
    let zeilen = w.zeilen("rueckmeldung_ueberfaellig").await;
    assert!(zeilen.iter().all(|z| z.3 == eingetroffen), "{zeilen:?}");
}

// ── 1b: Dienst zu lang ──────────────────────────────────────────────────────────────────────────

/// Spec „Dienst zu lang“: erst echt über dem Höchstdienst (Vorgabe 12 h) ein Eingang an die
/// Ablösung, einmal je Dienststrecke; eine neue Strecke nach ausreichender Ruhe meldet wieder.
#[tokio::test]
async fn dienst_zu_lang_einmal_je_strecke() {
    use lifeline_hub::zeitachse::einstufung::zu_lange_melden;
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    w.zeitachse(zug, "eintreffen", "2026-12-03 06:00:00").await;

    assert_eq!(
        zu_lange_melden(&w.pool, &w.live, t("2026-12-03 18:00:00")).await,
        0
    );
    assert_eq!(
        zu_lange_melden(&w.pool, &w.live, t("2026-12-03 18:01:00")).await,
        1
    );
    assert_eq!(
        zu_lange_melden(&w.pool, &w.live, t("2026-12-03 19:00:00")).await,
        0,
        "je Strecke einmal"
    );
    let zeilen = w.zeilen("dienst_zu_lang").await;
    assert!(zeilen.iter().any(|z| z.0 == w.admin_id), "{zeilen:?}");
    assert!(
        zeilen
            .iter()
            .all(|z| z.1 == "hinweis" && z.2 == "einheit" && z.3 == zug),
        "{zeilen:?}"
    );
    let eintrag = w.eintrag("dienst_zu_lang").await;
    assert_eq!(eintrag["titel"], "Dienst zu lang");
    assert_eq!(eintrag["detail"], "1. Zug");

    // Abgelöst, acht Stunden Ruhe, neu eingetroffen: eine neue Strecke.
    w.zeitachse(zug, "abloesung", "2026-12-03 19:00:00").await;
    w.zeitachse(zug, "eintreffen", "2026-12-04 03:00:00").await;
    assert_eq!(
        zu_lange_melden(&w.pool, &w.live, t("2026-12-04 15:00:00")).await,
        0
    );
    assert_eq!(
        zu_lange_melden(&w.pool, &w.live, t("2026-12-04 15:01:00")).await,
        1
    );
    assert_eq!(w.zeilen("dienst_zu_lang").await.len(), zeilen.len() * 2);
}

/// Aufgelöste Einheiten bleiben still.
#[tokio::test]
async fn dienst_zu_lang_nicht_an_aufgeloesten_einheiten() {
    use lifeline_hub::zeitachse::einstufung::zu_lange_melden;
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    w.zeitachse(zug, "eintreffen", "2026-12-03 06:00:00").await;
    sqlx::query("UPDATE einsatz_einheit SET aufgeloest_at = '2026-12-03 07:00:00' WHERE id = ?")
        .bind(zug)
        .execute(&w.pool)
        .await
        .unwrap();
    assert_eq!(
        zu_lange_melden(&w.pool, &w.live, t("2026-12-03 20:00:00")).await,
        0
    );
    assert!(w.zeilen("dienst_zu_lang").await.is_empty());
}

/// Aufbau für den Sprung von „Dienst zu lang“ (LLH-2429): die Einheit ist seit 06:00 im Einsatz,
/// der Takt um 18:01 meldet sie. Liefert den Pfad des Eingangs.
async fn dienst_zu_lang_pfad(w: &Welt, einheit: i64) -> Value {
    use lifeline_hub::zeitachse::einstufung::zu_lange_melden;
    w.zeitachse(einheit, "eintreffen", "2026-12-03 06:00:00")
        .await;
    assert_eq!(
        zu_lange_melden(&w.pool, &w.live, t("2026-12-03 18:01:00")).await,
        1
    );
    w.eintrag("dienst_zu_lang").await["pfad"].clone()
}

impl Welt {
    /// Eine laufende Schicht an der Einheit; liefert ihre Kennung.
    async fn laufende_schicht(&self, einheit: i64) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO einsatz_abloesung (einsatz_id, einheit_id, beginn_at, rhythmus_minuten, \
             rhythmus_quelle, faellig_at, angelegt_von_id) \
             VALUES (?, ?, '2026-12-03 06:00:00', 720, 'einheit', '2026-12-03 18:00:00', ?) \
             RETURNING id",
        )
        .bind(self.einsatz)
        .bind(einheit)
        .bind(self.admin_id)
        .fetch_one(&self.pool)
        .await
        .unwrap()
    }

    /// Blendet ein Modul im Einsatz aus (wie `benachrichtigung_rueckmeldung.rs`).
    async fn modul_ausblenden(&self, modul: &str) {
        sqlx::query(
            "INSERT INTO einsatz_modul_override (einsatz_id, modul_key, sichtbar) VALUES (?, ?, 0)",
        )
        .bind(self.einsatz)
        .bind(modul)
        .execute(&self.pool)
        .await
        .unwrap();
    }
}

/// Ein Hinweis trägt seinen Ausweg (LLH-2429): „Dienst zu lang“ springt zur laufenden Schicht der
/// Einheit, wo „Ablösung planen“ und „Schicht ändern“ stehen.
#[tokio::test]
async fn dienst_zu_lang_springt_zur_laufenden_schicht() {
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    let schicht = w.laufende_schicht(zug).await;
    assert_eq!(
        dienst_zu_lang_pfad(&w, zug).await,
        format!("/einsaetze/{}/abloesung?schicht={schicht}", w.einsatz)
    );
}

/// Die Schicht einer Untereinheit trägt ihr Verband (Knoten-Modell): der Sprung nimmt dessen
/// Schicht.
#[tokio::test]
async fn dienst_zu_lang_einer_untereinheit_springt_zur_schicht_des_verbands() {
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    let trupp = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Trupp").await;
    sqlx::query("UPDATE einsatz_einheit SET ueber_einheit_id = ? WHERE id = ?")
        .bind(zug)
        .bind(trupp)
        .execute(&w.pool)
        .await
        .unwrap();
    let schicht = w.laufende_schicht(zug).await;
    assert_eq!(
        dienst_zu_lang_pfad(&w, trupp).await,
        format!("/einsaetze/{}/abloesung?schicht={schicht}", w.einsatz)
    );
}

/// Ohne laufende Schicht öffnet der Sprung den Arbeitsplatz der Einheit (LLH-2559).
#[tokio::test]
async fn dienst_zu_lang_ohne_schicht_oeffnet_den_arbeitsplatz() {
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    assert_eq!(
        dienst_zu_lang_pfad(&w, zug).await,
        format!("/einsaetze/{}/einheiten/{zug}", w.einsatz)
    );
}

/// Ein Sprung auf eine gesperrte Seite wäre keiner: ist die Ablösung ausgeblendet, öffnet der
/// Arbeitsplatz der Einheit.
#[tokio::test]
async fn dienst_zu_lang_bei_ausgeblendeter_abloesung_oeffnet_den_arbeitsplatz() {
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    w.laufende_schicht(zug).await;
    w.modul_ausblenden("abloesung").await;
    assert_eq!(
        dienst_zu_lang_pfad(&w, zug).await,
        format!("/einsaetze/{}/einheiten/{zug}", w.einsatz)
    );
}

/// Sind Ablösung und Kräfteübersicht ausgeblendet, bleibt als letzte Stufe die Einheit.
#[tokio::test]
async fn dienst_zu_lang_ohne_abloesung_und_kraefteuebersicht_springt_zur_einheit() {
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    w.laufende_schicht(zug).await;
    w.modul_ausblenden("abloesung").await;
    w.modul_ausblenden("kraefteuebersicht").await;
    assert_eq!(
        dienst_zu_lang_pfad(&w, zug).await,
        format!("/einsaetze/{}/einheiten/{zug}", w.einsatz)
    );
}

impl Welt {
    /// Löst die Einheit auf, nachdem der Hinweis entstanden ist (LLH-2482).
    async fn aufloesen(&self, einheit: i64) {
        sqlx::query(
            "UPDATE einsatz_einheit SET aufgeloest_at = '2026-12-03 19:00:00' WHERE id = ?",
        )
        .bind(einheit)
        .execute(&self.pool)
        .await
        .unwrap();
    }

    /// Der Pfad des offenen Eingangs der Art, gelesen wie die Glocke.
    async fn pfad(&self, art: &str) -> Value {
        self.eintrag(art).await["pfad"].clone()
    }
}

/// Eine aufgelöste Einheit fehlt in der Kräfteübersicht (LLH-2482): „Dienst zu lang“ springt
/// dann zur Einheit selbst, die ihr Modul mit Verlauf weiter zeigt, statt zur Schicht ihres Verbands.
#[tokio::test]
async fn dienst_zu_lang_einer_aufgeloesten_einheit_springt_zur_einheit() {
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    dienst_zu_lang_pfad(&w, zug).await;
    w.aufloesen(zug).await;
    assert_eq!(
        w.pfad("dienst_zu_lang").await,
        format!("/einsaetze/{}/einheiten/{zug}", w.einsatz)
    );
}

/// Eine aufgelöste Untereinheit steht nicht mehr an der Karte ihres Verbands (LLH-2482): auch mit
/// laufender Schicht des Verbands springt „Dienst zu lang“ zur Einheit selbst.
#[tokio::test]
async fn dienst_zu_lang_einer_aufgeloesten_untereinheit_springt_zur_einheit() {
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    let trupp = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Trupp").await;
    sqlx::query("UPDATE einsatz_einheit SET ueber_einheit_id = ? WHERE id = ?")
        .bind(zug)
        .bind(trupp)
        .execute(&w.pool)
        .await
        .unwrap();
    w.laufende_schicht(zug).await;
    dienst_zu_lang_pfad(&w, trupp).await;
    w.aufloesen(trupp).await;
    assert_eq!(
        w.pfad("dienst_zu_lang").await,
        format!("/einsaetze/{}/einheiten/{trupp}", w.einsatz)
    );
}

/// Dasselbe für „Rückmeldung überfällig“ (LLH-2482): auch eine inzwischen aufgelöste Einheit
/// öffnet die Einheit (seit LLH-2559 der eine Sprung des Eingangs).
#[tokio::test]
async fn rueckmeldung_ueberfaellig_einer_aufgeloesten_einheit_springt_zur_einheit() {
    use lifeline_hub::meldung::rueckmeldung::ueberfaellige_melden;
    let w = welt().await;
    let zug = einheit_bilden(&w.app, &w.admin, w.einsatz, "1. Zug").await;
    w.zeitachse(zug, "eintreffen", "2026-12-03 08:00:00").await;
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 09:00:00")).await,
        1
    );
    assert_eq!(
        w.pfad("rueckmeldung_ueberfaellig").await,
        format!("/einsaetze/{}/einheiten/{zug}", w.einsatz)
    );
    w.aufloesen(zug).await;
    assert_eq!(
        w.pfad("rueckmeldung_ueberfaellig").await,
        format!("/einsaetze/{}/einheiten/{zug}", w.einsatz)
    );
}

// ── 3a: Nachforderung überfällig ────────────────────────────────────────────────────────────────

/// Spec „Nachforderung überfällig“: zugesagt mit erwarteter Eintreffzeit; nach ihr ein Eingang an
/// den Ersteller, einmal je erwarteter Zeit. Eine neue Zeit meldet wieder, eingetroffen nie.
#[tokio::test]
async fn nachforderung_ueberfaellig_je_erwarteter_zeit() {
    use lifeline_hub::nachforderung::benachrichtigung::ueberfaellige_melden;
    let w = welt().await;
    let (s, v) = anfrage(
        &w.app,
        "POST",
        &format!("/api/incidents/{}/resource-requests", w.einsatz),
        &w.admin,
        Some(
            &json!({
                "art": "RTW",
                "bezeichnung": "Verstärkung Abschnitt Deich",
                "anzahl": 2,
                "adressat_kategorie": "leitstelle",
                "adressat_bezeichnung": "Leitstelle Nord",
            })
            .to_string(),
        ),
    )
    .await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    let nf = v["id"].as_i64().unwrap();
    let setze = |status: &'static str, eta: &'static str| {
        let pool = w.pool.clone();
        async move {
            sqlx::query(
                "UPDATE nachforderung SET status = ?, eintreffen_erwartet_at = ? WHERE id = ?",
            )
            .bind(status)
            .bind(eta)
            .bind(nf)
            .execute(&pool)
            .await
            .unwrap();
        }
    };
    setze("zugesagt", "2026-12-03 10:00:00").await;

    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 10:00:00")).await,
        0
    );
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 10:01:00")).await,
        1
    );
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 11:00:00")).await,
        0
    );
    assert_eq!(
        w.zeilen("nachforderung_ueberfaellig").await,
        vec![(w.admin_id, "hinweis".into(), "nachforderung".into(), nf)]
    );
    let eintrag = w.eintrag("nachforderung_ueberfaellig").await;
    assert_eq!(eintrag["titel"], "Nachforderung überfällig");
    // Ein Hinweis trägt seinen Ausweg (LLH-2429): der Sprung hebt die Karte hervor.
    assert_eq!(
        eintrag["pfad"],
        format!(
            "/einsaetze/{}/nachforderungen?nachforderung={nf}",
            w.einsatz
        )
    );

    setze("unterwegs", "2026-12-03 12:00:00").await;
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 12:01:00")).await,
        1,
        "neue erwartete Zeit"
    );
    setze("eingetroffen", "2026-12-03 13:00:00").await;
    assert_eq!(
        ueberfaellige_melden(&w.pool, &w.live, t("2026-12-03 14:00:00")).await,
        0,
        "eingetroffen"
    );
}

// ── 6: Wechsel an UHS und Pause ─────────────────────────────────────────────────────────────────

/// Spec „Wechsel fällig“: zur geplanten Zeit ein Eingang je Zeitpunkt, nicht davor und nicht noch
/// einmal; ein Zeitpunkt, der länger als eine Stunde zurückliegt, meldet sich nicht mehr. Mit
/// dem Vollzug ist der Hinweis für alle erledigt.
#[tokio::test]
async fn pause_meldet_sich_je_zeitpunkt_und_erledigt_mit_dem_vollzug() {
    use lifeline_hub::abloesung::schichtplan::hinweis::{faellige_melden, nach_vollzug};
    use lifeline_hub::abloesung::schichtplan::vollzug::WechselArt;
    let w = welt().await;
    let block: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_planschicht (einsatz_id, posten_art, von, bis) \
         VALUES (?, 'pause', '2026-12-03 12:00:00', '2026-12-03 12:30:00') RETURNING id",
    )
    .bind(w.einsatz)
    .fetch_one(&w.pool)
    .await
    .unwrap();
    let minute = t("2026-12-03 12:00:00").timestamp() / 60;

    assert_eq!(
        faellige_melden(&w.pool, &w.live, t("2026-12-03 11:59:00")).await,
        0
    );
    assert_eq!(
        faellige_melden(&w.pool, &w.live, t("2026-12-03 12:00:00")).await,
        1
    );
    assert_eq!(
        faellige_melden(&w.pool, &w.live, t("2026-12-03 12:10:00")).await,
        0,
        "je Zeitpunkt einmal"
    );
    let zeilen = w.zeilen("plan_wechsel_faellig").await;
    assert!(zeilen.iter().any(|z| z.0 == w.admin_id), "{zeilen:?}");
    assert!(
        zeilen
            .iter()
            .all(|z| z.1 == "hinweis" && z.2 == "schichtplan_wechsel" && z.3 == minute),
        "{zeilen:?}"
    );
    let eintrag = w.eintrag("plan_wechsel_faellig").await;
    assert_eq!(eintrag["titel"], "Wechsel fällig");
    assert!(
        eintrag["detail"].as_str().unwrap().starts_with("1 Pause, "),
        "{eintrag}"
    );
    assert_eq!(
        eintrag["pfad"],
        format!(
            "/einsaetze/{}/abloesung?ansicht=plan&wechsel={minute}",
            w.einsatz
        )
    );

    // Vollzug des Beginns: erledigt für alle.
    sqlx::query(
        "INSERT INTO einsatz_plan_wechsel (einsatz_id, planschicht_id, art, zeitpunkt, vollzogen_at) \
         VALUES (?, ?, 'pause_beginn', '2026-12-03 12:00:00', '2026-12-03 12:05:00')",
    )
    .bind(w.einsatz)
    .bind(block)
    .execute(&w.pool)
    .await
    .unwrap();
    nach_vollzug(&w.pool, &w.live, w.einsatz, block, WechselArt::PauseBeginn).await;
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM benachrichtigung \
         WHERE art = 'plan_wechsel_faellig' AND quittiert_at IS NULL",
    )
    .fetch_one(&w.pool)
    .await
    .unwrap();
    assert_eq!(offen, 0);

    // Das Ende der Pause, verpasst: über eine Stunde später meldet es sich nicht mehr.
    assert_eq!(
        faellige_melden(&w.pool, &w.live, t("2026-12-03 13:31:00")).await,
        0,
        "außerhalb des Fensters"
    );
}

// ── 8: Kopplung läuft ab ────────────────────────────────────────────────────────────────────────

/// Spec „Kopplung läuft ab“: 60 Minuten vor dem Ablauf ein Eingang an die Einsatzleitung, einmal
/// je Ablaufzeit; ein Verlängern meldet zur neuen Zeit wieder. Helfer und nie eingelöste
/// Kopplungen bleiben still.
#[tokio::test]
async fn kopplung_laeuft_ab_einmal_je_ablaufzeit() {
    use lifeline_hub::geraet::ablauf::vorwarnen;
    let w = welt().await;
    let geraet = benutzer_anlegen(&w.app, &w.admin, "tablet1", "keine").await;
    let unbenutzt = benutzer_anlegen(&w.app, &w.admin, "tablet2", "keine").await;
    let kopplung: i64 = sqlx::query_scalar(
        "INSERT INTO geraet_kopplung \
         (einsatz_id, benutzer_id, ansicht, bezeichnung, erstellt_von, laeuft_ab_at, gekoppelt_at) \
         VALUES (?, ?, 'lagemonitor', 'Tablet 1', ?, '2026-12-03 20:00:00', '2026-12-03 08:00:00') \
         RETURNING id",
    )
    .bind(w.einsatz)
    .bind(geraet)
    .bind(w.admin_id)
    .fetch_one(&w.pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO geraet_kopplung \
         (einsatz_id, benutzer_id, ansicht, bezeichnung, erstellt_von, laeuft_ab_at) \
         VALUES (?, ?, 'lagemonitor', 'Tablet 2', ?, '2026-12-03 20:00:00')",
    )
    .bind(w.einsatz)
    .bind(unbenutzt)
    .bind(w.admin_id)
    .execute(&w.pool)
    .await
    .unwrap();

    assert_eq!(
        vorwarnen(&w.pool, &w.live, t("2026-12-03 18:59:00")).await,
        0
    );
    assert_eq!(
        vorwarnen(&w.pool, &w.live, t("2026-12-03 19:00:00")).await,
        1
    );
    assert_eq!(
        vorwarnen(&w.pool, &w.live, t("2026-12-03 19:30:00")).await,
        0,
        "je Ablaufzeit einmal"
    );
    let zeilen = w.zeilen("kopplung_laeuft_ab").await;
    assert!(zeilen.iter().any(|z| z.0 == w.admin_id), "{zeilen:?}");
    assert!(
        zeilen
            .iter()
            .all(|z| z.1 == "hinweis" && z.2 == "geraet_kopplung" && z.3 == kopplung),
        "{zeilen:?}"
    );
    let eintrag = w.eintrag("kopplung_laeuft_ab").await;
    assert_eq!(eintrag["titel"], "Kopplung läuft ab");
    assert_eq!(eintrag["detail"], "Tablet 1");
    assert_eq!(
        eintrag["pfad"],
        format!(
            "/einsaetze/{}/einstellungen/geraete?kopplung={kopplung}",
            w.einsatz
        )
    );

    // Verlängert: die neue Ablaufzeit meldet wieder.
    sqlx::query("UPDATE geraet_kopplung SET laeuft_ab_at = '2026-12-04 20:00:00' WHERE id = ?")
        .bind(kopplung)
        .execute(&w.pool)
        .await
        .unwrap();
    assert_eq!(
        vorwarnen(&w.pool, &w.live, t("2026-12-04 19:30:00")).await,
        1
    );
    assert_eq!(w.zeilen("kopplung_laeuft_ab").await.len(), zeilen.len() * 2);
}
