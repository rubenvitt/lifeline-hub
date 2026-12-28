//! Dateiformat des Drehbuchs (LLH-2716): kanonische Form und Prüfung.

use serde_json::{json, Value};

use super::format::{einlesen, Drehbuch, Einlageweg, Reaktion, Rollenart, FORMAT};
use crate::error::AppError;

fn beispiel() -> Value {
    json!({
        "format": FORMAT,
        "version": 1,
        "title": "  Stadtfest – Abend  ",
        "description": "",
        "seed": 4711,
        "cast": [
            {"role": "UHS 1", "kind": "uhs", "suggest": "UHS Festplatz",
             "model": {"zulauf_je_stunde": 12, "sichtung": {"sk1": 1, "sk2": 3}}},
            {"role": "Leitstelle", "kind": "leitstelle"}
        ],
        "injects": [
            {"at_ms": 600000, "channel": "telefon", "from": {"name": " Polizei "},
             "text": "Polizei: Schlägerei am Eingang.", "expect": ["meldung", "etb", "etb"],
             "note": "  "},
            {"at_ms": 60000, "channel": "funk", "from": {"role": "uhs 1"},
             "to": "Einsatzleitung", "text": "UHS 1 betriebsbereit."},
            {"at_ms": 600000, "channel": "digital", "from": {"role": "Leitstelle"},
             "text": "Zweite Einlage zur selben Zeit."}
        ]
    })
}

fn lies(v: &Value) -> Result<Drehbuch, AppError> {
    einlesen(serde_json::to_vec(v).unwrap().as_slice())
}

fn meldung(e: AppError) -> String {
    match e {
        AppError::UnprocessableEntity(m) => m,
        andere => panic!("422 erwartet, nicht {andere:?}"),
    }
}

#[test]
fn normalisiert_trimmt_sortiert_und_entdoppelt() {
    let d = lies(&beispiel()).unwrap();
    assert_eq!(d.title, "Stadtfest – Abend");
    assert_eq!(d.description, None);
    assert_eq!(d.cast[0].kind, Rollenart::Uhs);
    // Nach Übungszeit, bei Gleichstand in Eingabereihenfolge.
    let zeiten: Vec<_> = d.injects.iter().map(|e| (e.at_ms, e.channel)).collect();
    assert_eq!(
        zeiten,
        vec![
            (60_000, Einlageweg::Funk),
            (600_000, Einlageweg::Telefon),
            (600_000, Einlageweg::Digital)
        ]
    );
    // Rollenverweis in der Schreibweise der Besetzung, freier Name getrimmt.
    assert_eq!(d.injects[0].from.role.as_deref(), Some("UHS 1"));
    assert_eq!(d.injects[1].from.name.as_deref(), Some("Polizei"));
    assert_eq!(d.injects[1].expect, vec![Reaktion::Etb, Reaktion::Meldung]);
    assert_eq!(d.injects[1].note, None);
}

#[test]
fn auslesen_einlesen_auslesen_ist_bytegleich() {
    let d = lies(&beispiel()).unwrap();
    let datei = d.datei();
    let wieder = einlesen(datei.as_bytes()).unwrap();
    assert_eq!(wieder, d);
    assert_eq!(wieder.datei(), datei);
    // Speicherform liest sich ebenso zurück.
    assert_eq!(einlesen(d.speicherform().as_bytes()).unwrap(), d);
    // Leere optionale Felder stehen nicht in der Datei, das Modell der Rolle ohne Werte auch nicht.
    assert!(!datei.contains("description"));
    assert!(!datei.contains("\"note\""));
    let v: Value = serde_json::from_str(&datei).unwrap();
    assert!(v["cast"][1].get("model").is_none());
    assert_eq!(v["cast"][0]["model"]["sichtung"]["sk2"], 3);
}

#[test]
fn vertauschte_felder_ergeben_dieselbe_datei() {
    let a = lies(&beispiel()).unwrap().datei();
    let mut v = beispiel();
    let einlagen = v["injects"].as_array_mut().unwrap();
    einlagen.swap(0, 1);
    // Die beiden Einlagen bei 10:00 bleiben in ihrer Reihenfolge; nur die erste wandert.
    let umgestellt: Value = serde_json::from_str(&serde_json::to_string(&v).unwrap()).unwrap();
    assert_eq!(lies(&umgestellt).unwrap().datei(), a);
}

#[test]
fn fremde_oder_neuere_dateien_werden_abgewiesen() {
    let mut v = beispiel();
    v["format"] = json!("etwas/anderes");
    assert!(meldung(lies(&v).unwrap_err()).contains("Formatkennung"));
    let mut v = beispiel();
    v["version"] = json!(2);
    assert!(meldung(lies(&v).unwrap_err()).contains("Version 2"));
    assert!(meldung(einlesen(b"kein json").unwrap_err()).contains("JSON"));
    let mut v = beispiel();
    v["unbekannt"] = json!(1);
    assert!(meldung(lies(&v).unwrap_err()).contains("passt nicht"));
}

#[test]
fn pruefung_nennt_das_feld() {
    let faelle: Vec<(fn(&mut Value), &str)> = vec![
        (|v| v["title"] = json!("   "), "Titel fehlt"),
        (
            |v| v["injects"][0]["channel"] = json!("brieftaube"),
            "passt nicht",
        ),
        (
            |v| v["injects"][1]["from"] = json!({"role": "UHS 9"}),
            "Rolle „UHS 9“ steht nicht",
        ),
        (
            |v| v["injects"][1]["from"] = json!({"role": "UHS 1", "name": "X"}),
            "entweder",
        ),
        (|v| v["injects"][1]["from"] = json!({}), "entweder"),
        (|v| v["injects"][0]["at_ms"] = json!(-1), "Übungszeit"),
        (|v| v["injects"][0]["text"] = json!(""), "Wortlaut fehlt"),
        (|v| v["cast"][1]["role"] = json!("uhs 1"), "doppelt"),
        (|v| v["seed"] = json!(1u64 << 60), "Startwert"),
        (
            |v| v["cast"][0]["model"] = json!({"x": "a".repeat(9000)}),
            "Ablaufmodells",
        ),
    ];
    for (aendern, erwartet) in faelle {
        let mut v = beispiel();
        aendern(&mut v);
        let m = meldung(lies(&v).unwrap_err());
        assert!(m.contains(erwartet), "„{m}“ enthält nicht „{erwartet}“");
    }
}

#[test]
fn ohne_startwert_bleibt_er_offen_bis_zum_speichern() {
    let mut v = beispiel();
    v.as_object_mut().unwrap().remove("seed");
    let d = lies(&v).unwrap();
    assert_eq!(d.seed, None);
    let gesetzt = super::repo::mit_startwert(d);
    assert!(gesetzt.seed.unwrap() <= super::format::STARTWERT_MAX);
}
