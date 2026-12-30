//! Tests der Abbildung Divera → Normalform (LLH-1193).

use chrono::TimeZone;
use serde_json::json;

use super::*;

/// 24.12.2026 10:00 UTC.
fn jetzt() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 24, 10, 0, 0).unwrap()
}

const VOR_EINER_STUNDE: i64 = 1_798_106_400 - 3_600;

fn alarm() -> Value {
    json!({
        "id": 4711,
        "foreign_id": "2026-1224-0815",
        "title": "TH 1",
        "text": "ÜBUNG – Starkregen Musterstadt, Keller unter Wasser",
        "address": "Hauptstraße 1, 12345 Musterstadt",
        "lat": 52.1,
        "lng": 9.3,
        "date": VOR_EINER_STUNDE,
        "caller": "Leitstelle Musterkreis",
        "patient": "Betroffene Person, 80 Jahre",
        "remark": "Zufahrt über Hof",
        "scene_object": "Wohnhaus",
        "units": "Rotkreuz Musterstadt 83-1\nRotkreuz Musterstadt 19-1",
        "additional_text_1": "",
        "custom": [{"key": "hydrant-book", "title": "Hydrantenbuch", "value": "15 H2"}],
        "vehicle": ["123"],
        "ucr_addressed": [1, 2, 3],
        "ucr_answered": {"1": {"ts": 1}},
        "closed": false,
        "hidden": false,
        "deleted": false,
        "ts_create": VOR_EINER_STUNDE,
        "ts_update": VOR_EINER_STUNDE + 60,
    })
}

#[test]
fn jetzt_ist_der_erwartete_zeitpunkt() {
    assert_eq!(jetzt().timestamp(), 1_798_106_400);
}

#[test]
fn alarm_wird_normalform() {
    let m = abbilden(&alarm(), jetzt()).unwrap();
    assert!(!m.nur_bei_offenem_vorschlag);
    let a = m.alarm.unwrap();
    assert_eq!(a.external_id.as_deref(), Some("4711"));
    assert_eq!(a.sequence, Some(VOR_EINER_STUNDE + 60));
    assert_eq!(a.message_id, Some((VOR_EINER_STUNDE + 60).to_string()));
    assert_eq!(a.art, AlarmArt::Neu);
    assert_eq!(a.einsatznummer.as_deref(), Some("2026-1224-0815"));
    assert_eq!(a.stichwort.as_deref(), Some("TH 1"));
    assert_eq!(
        a.ort.zeile().as_deref(),
        Some("Hauptstraße 1, 12345 Musterstadt")
    );
    assert_eq!(a.koordinate, Wgs84::neu(52.1, 9.3));
    assert_eq!(a.alarmiert_at.as_deref(), Some("2026-12-24 09:00:00"));
    assert_eq!(a.meldender_name.as_deref(), Some("Leitstelle Musterkreis"));
    let mittel: Vec<_> = a
        .einsatzmittel
        .unwrap()
        .into_iter()
        .filter_map(|e| e.funkrufname)
        .collect();
    assert_eq!(
        mittel,
        ["Rotkreuz Musterstadt 83-1", "Rotkreuz Musterstadt 19-1"]
    );
    let zusatz: Vec<_> = a
        .zusatz
        .unwrap()
        .into_iter()
        .map(|z| (z.bezeichnung, z.wert))
        .collect();
    assert_eq!(
        zusatz,
        [
            ("Objekt".to_string(), "Wohnhaus".to_string()),
            ("Bemerkung".into(), "Zufahrt über Hof".into()),
            ("Hydrantenbuch".into(), "15 H2".into()),
        ]
    );
}

#[test]
fn patient_und_empfaenger_bleiben_bei_divera() {
    let m = abbilden(&alarm(), jetzt()).unwrap();
    assert!(!m.inhalt.rohdaten.contains("Betroffene"));
    assert!(!m.inhalt.rohdaten.contains("ucr_"));
    assert!(m.inhalt.rohdaten.contains("TH 1"));
    assert!(!format!("{:?}", m.alarm).contains("Betroffene"));
}

#[test]
fn entwurf_geloescht_und_geplant_zaehlen_nicht() {
    for (feld, wert) in [
        ("hidden", json!(true)),
        ("deleted", json!(true)),
        ("ts_publish", json!(1_798_106_400 + 600)),
    ] {
        let mut a = alarm();
        a[feld] = wert;
        assert!(abbilden(&a, jetzt()).is_none(), "{feld}");
    }
    let mut ohne_id = alarm();
    ohne_id.as_object_mut().unwrap().remove("id");
    assert!(abbilden(&ohne_id, jetzt()).is_none());
}

#[test]
fn beendeter_und_alter_alarm_nur_bei_offenem_vorschlag() {
    let mut beendet = alarm();
    beendet["closed"] = json!(true);
    beendet["ts_close"] = json!(VOR_EINER_STUNDE + 600);
    let m = abbilden(&beendet, jetzt()).unwrap();
    assert!(m.nur_bei_offenem_vorschlag);
    let a = m.alarm.unwrap();
    assert_eq!(a.art, AlarmArt::Abschluss);
    assert_eq!(
        a.sequence,
        Some(VOR_EINER_STUNDE + 600),
        "Schließen ist eine neue Fassung"
    );

    let mut alt = alarm();
    alt["ts_update"] = json!(1_798_106_400 - 13 * 3_600);
    alt["ts_create"] = json!(1_798_106_400 - 14 * 3_600);
    assert!(abbilden(&alt, jetzt()).unwrap().nur_bei_offenem_vorschlag);
}

#[test]
fn leere_werte_und_null_insel_sind_keine_angaben() {
    let mut a = alarm();
    a["lat"] = json!(0);
    a["lng"] = json!(0);
    a["date"] = json!(0);
    a["foreign_id"] = json!("");
    let x = abbilden(&a, jetzt()).unwrap().alarm.unwrap();
    assert_eq!(x.koordinate, None);
    assert_eq!(x.einsatznummer, None);
    assert_eq!(
        x.alarmiert_at.as_deref(),
        Some("2026-12-24 09:00:00"),
        "ohne date gilt ts_create"
    );
}

#[test]
fn ohne_stichwort_und_meldung_ungedeutet() {
    let m = abbilden(&json!({"id": 1, "ts_update": 1_798_106_400}), jetzt()).unwrap();
    assert!(m.alarm.is_none());
    assert!(m.inhalt.rohdaten.contains("\"id\""));
}

#[test]
fn antwort_mit_objekt_oder_leerer_liste() {
    let voll = json!({"success": true, "data": {"items": {"4711": alarm()}, "sorting": [4711]}});
    assert_eq!(alarme_aus(voll.to_string().as_bytes()).unwrap().len(), 1);
    let leer = json!({"success": true, "data": {"items": [], "sorting": []}});
    assert!(alarme_aus(leer.to_string().as_bytes()).unwrap().is_empty());
    let fehler = json!({"success": false, "errors": {"accesskey": "invalid"}});
    assert_eq!(
        alarme_aus(fehler.to_string().as_bytes()),
        Err(AntwortUngueltig)
    );
    assert_eq!(alarme_aus(b"<html>"), Err(AntwortUngueltig));
}
