//! Tests von Prüfsumme, Bestand und Sendebremse (tasks.md 2.1, 2.2, 3.2 der Change
//! `n2ge2224-reste-nach-restore-abraeumen`).

use super::*;

fn p(art: &str, schluessel: &str) -> (String, String) {
    (art.to_string(), schluessel.to_string())
}

#[test]
fn pruefsumme_haengt_nicht_an_der_reihenfolge() {
    let a = checksum(&[p("fahrzeug", "1"), p("konto", "2"), p("fahrzeug", "3")]);
    let b = checksum(&[p("fahrzeug", "3"), p("fahrzeug", "1"), p("konto", "2")]);
    assert_eq!(a, b);
    assert_eq!(a.len(), CHECKSUM_LEN);
    assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
}

#[test]
fn pruefsumme_aendert_sich_mit_schluessel_und_art() {
    let basis = checksum(&[p("fahrzeug", "1"), p("konto", "2")]);
    assert_ne!(basis, checksum(&[p("fahrzeug", "1"), p("konto", "3")]));
    assert_ne!(basis, checksum(&[p("material", "1"), p("konto", "2")]));
    assert_ne!(basis, checksum(&[p("fahrzeug", "1")]));
    // Die Trennzeichen lassen keine Verschiebung zwischen Art und Schlüssel zu.
    assert_ne!(checksum(&[p("ab", "c")]), checksum(&[p("a", "bc")]));
}

#[test]
fn pruefsumme_der_leeren_menge_ist_fest() {
    assert_eq!(checksum(&[]), "e3b0c44298fc1c149afbf4c8996fb924");
}

#[test]
fn paare_eines_bestands() {
    let b = vec![
        StammdatenBestand {
            art: "fahrzeug".into(),
            schluessel: vec!["1".into(), "2".into()],
        },
        StammdatenBestand {
            art: "konto".into(),
            schluessel: Vec::new(),
        },
    ];
    assert_eq!(pairs(&b), vec![p("fahrzeug", "1"), p("fahrzeug", "2")]);
}

#[test]
fn sendebremse_haelt_dieselbe_abweichung_zehn_minuten() {
    let t0 = Instant::now();
    let kennung = "bremse-test-a";
    assert!(can_send(kennung, 1, "s1", t0), "erstes Mal");
    mark_sent(kennung, 1, "s1", t0);
    assert!(!can_send(kennung, 1, "s1", t0 + Duration::from_secs(60)));
    assert!(!can_send(
        kennung,
        1,
        "s1",
        t0 + SEND_THROTTLE - Duration::from_secs(1)
    ));
    assert!(can_send(kennung, 1, "s1", t0 + SEND_THROTTLE));
    assert!(
        can_send(kennung, 1, "s2", t0 + Duration::from_secs(1)),
        "andere Prüfsumme sofort"
    );
    assert!(
        can_send(kennung, 2, "s1", t0 + Duration::from_secs(1)),
        "andere Kopplungs-Org"
    );
    assert!(
        can_send("bremse-test-b", 1, "s1", t0 + Duration::from_secs(1)),
        "andere Instanz"
    );
    assert_eq!(last_sent(kennung, 1), Some(("s1".to_string(), t0)));
    assert_eq!(last_sent(kennung, 2), None);
}

// ── Bestand an der erreichten Seite ──────────────────────────────────────────────────────────

#[tokio::test]
async fn herkunft_der_zuordnung() {
    let pool = crate::db::test_pool().await;
    crate::auth::bootstrap::bootstrap_admin(&pool, "Org", "admin", Some("startpw12"))
        .await
        .unwrap();
    let mut conn = pool.acquire().await.unwrap();
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&mut *conn)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO stammdaten_herkunft \
         (kopplung_org_id, org_id, art, fremder_schluessel, lokaler_schluessel) VALUES \
         (7, 1, 'fahrzeug', '3', '10'), (7, 1, 'konto', '4', '11'), (8, 1, 'fahrzeug', '5', '12')",
    )
    .execute(&mut *conn)
    .await
    .unwrap();
    let mut h = load_herkunft(&mut conn, 7).await.unwrap();
    h.sort();
    assert_eq!(h, vec![p("fahrzeug", "3"), p("konto", "4")]);
}
