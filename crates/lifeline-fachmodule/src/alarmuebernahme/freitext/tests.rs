use serde_json::json;

use super::*;

const BERLIN: Tz = chrono_tz::Europe::Berlin;

fn standard() -> Bezeichnungen {
    Bezeichnungen::default()
}

#[test]
fn beispieldepesche_ergibt_alle_felder() {
    let text = "Alarmierung durch die Leitstelle\r\n\
                \r\n\
                Einsatznummer: 2026-123456\r\n\
                Stichwort:     B 2\r\n\
                Meldebild: Dachstuhlbrand\r\n\
                Straße: Hauptstraße 5a\r\n\
                PLZ: 30159\r\n\
                Ort: Musterstadt\r\n\
                Koordinaten: 52.3759, 9.7320\r\n\
                Alarmzeit: 24.12.2026 14:05:33\r\n\
                Mitteiler: Leitstelle Musterstadt\r\n\
                Rückruf: 0511 12345\r\n\
                Sachverhalt: Rauch aus Dachstuhl,\r\n\
                \x20  Personen noch im Gebäude\r\n\
                \r\n\
                -- \r\n\
                Ihre Leitstelle\r\n";
    let a = deuten(text, &standard(), BERLIN).expect("gedeutet");
    assert_eq!(a.einsatznummer.as_deref(), Some("2026-123456"));
    assert_eq!(a.external_id.as_deref(), Some("2026-123456"));
    assert_eq!(a.stichwort.as_deref(), Some("B 2"));
    assert_eq!(a.meldebild.as_deref(), Some("Dachstuhlbrand"));
    assert_eq!(a.ort.strasse.as_deref(), Some("Hauptstraße"));
    assert_eq!(a.ort.hausnummer.as_deref(), Some("5a"));
    assert_eq!(a.ort.plz.as_deref(), Some("30159"));
    assert_eq!(a.ort.gemeinde.as_deref(), Some("Musterstadt"));
    let k = a.koordinate.expect("Koordinate");
    assert!((k.lat - 52.3759).abs() < 1e-9 && (k.lon - 9.7320).abs() < 1e-9);
    // 14:05:33 Winterzeit = 13:05:33 UTC.
    assert_eq!(a.alarmiert_at.as_deref(), Some("2026-12-24 13:05:33"));
    assert_eq!(a.meldender_name.as_deref(), Some("Leitstelle Musterstadt"));
    assert_eq!(a.meldender_telefon.as_deref(), Some("0511 12345"));
    assert_eq!(
        a.meldung.as_deref(),
        Some("Rauch aus Dachstuhl,\nPersonen noch im Gebäude")
    );
}

#[test]
fn einsatzort_ist_nicht_ort() {
    let a = deuten(
        "Stichwort: H 1\nEinsatzort: Am Markt 1, Musterstadt",
        &standard(),
        BERLIN,
    )
    .unwrap();
    assert_eq!(a.ort.text.as_deref(), Some("Am Markt 1, Musterstadt"));
    assert_eq!(a.ort.gemeinde, None);
}

#[test]
fn ohne_stichwort_und_meldung_nichts() {
    assert!(deuten("Einsatznummer: 1\nOrt: Musterstadt", &standard(), BERLIN).is_none());
    assert!(deuten("", &standard(), BERLIN).is_none());
}

#[test]
fn trenner_tab_und_zwei_leerzeichen_aber_kein_wortanfang() {
    let a = deuten(
        "Stichwort\tTH 1\nOrtsteil: Nord\nMeldung  Baum auf Straße",
        &standard(),
        BERLIN,
    )
    .unwrap();
    assert_eq!(a.stichwort.as_deref(), Some("TH 1"));
    assert_eq!(a.meldung.as_deref(), Some("Baum auf Straße"));
    // „Ortsteil“ beginnt mit „Ort“, ist aber keine Bezeichnung: kein Trenner direkt dahinter.
    assert_eq!(a.ort.gemeinde, None);
}

#[test]
fn erster_wert_gilt_und_zitat_wird_gelesen() {
    let a = deuten("> Stichwort: B 1\n> Stichwort: B 3\n", &standard(), BERLIN).unwrap();
    assert_eq!(a.stichwort.as_deref(), Some("B 1"));
}

#[test]
fn eigene_bezeichnungen_ersetzen_die_vorgabe() {
    let einst = json!({
        "freitext_stichwort": "EST:; Alarmtext",
        "freitext_einsatznummer": "Auftrag",
    });
    let b = Bezeichnungen::aus(einst.as_object().unwrap());
    let a = deuten("Auftrag: 77\nEST: RD 1\nStichwort: B 9", &b, BERLIN).unwrap();
    assert_eq!(a.stichwort.as_deref(), Some("RD 1"));
    assert_eq!(a.external_id.as_deref(), Some("77"));
}

#[test]
fn eigene_hausnummer_geht_der_aus_der_strasse_vor() {
    let a = deuten(
        "Stichwort: B 1\nStraße: Hauptstraße 5\nHausnummer: 7",
        &standard(),
        BERLIN,
    )
    .unwrap();
    assert_eq!(a.ort.hausnummer.as_deref(), Some("7"));
}

#[test]
fn koordinaten_in_mehreren_schreibweisen() {
    assert_eq!(koordinaten("52.1, 9.5"), Some((52.1, 9.5)));
    assert_eq!(koordinaten("52,1; 9,5"), Some((52.1, 9.5)));
    assert_eq!(koordinaten("52,1 9,5"), Some((52.1, 9.5)));
    assert_eq!(koordinaten("N 52.1 E 9.5"), Some((52.1, 9.5)));
    assert_eq!(koordinaten("95.0, 9.5"), None);
    assert_eq!(koordinaten("52.1"), None);
}

#[test]
fn zeiten_lokal_mit_versatz_und_sommerzeit() {
    assert_eq!(
        zeitpunkt("14:05 24.12.2026", BERLIN).as_deref(),
        Some("2026-12-24 13:05:00")
    );
    assert_eq!(
        zeitpunkt("01.07.26 08:00 Uhr", BERLIN).as_deref(),
        Some("2026-07-01 06:00:00")
    );
    assert_eq!(
        zeitpunkt("2026-07-01T08:00:00+00:00", BERLIN).as_deref(),
        Some("2026-07-01 08:00:00")
    );
    assert_eq!(
        zeitpunkt("2026-07-01 08:00:00", BERLIN).as_deref(),
        Some("2026-07-01 06:00:00")
    );
    assert_eq!(zeitpunkt("gestern", BERLIN), None);
}

#[test]
fn bezeichnungen_zerlegen() {
    assert_eq!(zerlege(" A: ; ;B= ;C "), vec!["A", "B", "C"]);
}

#[test]
fn nur_meldung_laeuft_ueber_zeilen_fremde_bezeichnung_beendet() {
    let a = deuten(
        "Stichwort: B 1\nzweite Zeile\nSachverhalt: Rauch\naus Keller\nFahrzeug: HLF 20\nnicht mehr\nUhrzeit 14:05 bleibt Text",
        &standard(),
        BERLIN,
    )
    .unwrap();
    assert_eq!(a.stichwort.as_deref(), Some("B 1"));
    assert_eq!(a.meldung.as_deref(), Some("Rauch\naus Keller"));
    assert!(!is_fremde_bezeichnung("um 14:05 Uhr"));
    assert!(is_fremde_bezeichnung("Ortsteil: Nord"));
    assert!(is_fremde_bezeichnung("Fahrzeuge:"));
}
