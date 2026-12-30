//! Divera 24/7 (LLH-1193): Alarme aus `GET /api/v2/alarms` in die Normalform.
//!
//! Der Abruf liefert jedes Mal alle nicht archivierten Alarme. Je Alarm entsteht eine
//! [`AdapterAlarm`]; `id` ist die Kennung für Nachträge, `ts_update` die Fassung (`sequence` und
//! `message_id`). Den gemeinsamen Weg in die Ablage und den Vorschlag geht
//! [`super::adapter::AlarmUebernahme`]; er überspringt, was er schon kennt.
//!
//! | Divera | Normalform |
//! | --- | --- |
//! | `id` | `external_id` |
//! | `ts_update` | `sequence`, `message_id` |
//! | `foreign_id` | Einsatznummer |
//! | `title` | Stichwort |
//! | `text` | Meldung |
//! | `address` | Einsatzort (Text) |
//! | `lat`/`lng` | Koordinate |
//! | `date`, sonst `ts_create` | Alarmzeit |
//! | `caller` | Meldender |
//! | `units` | Einsatzmittel (je Zeile bzw. Komma ein Funkrufname) |
//! | `scene_object`, `remark`, `additional_text_1–3`, `custom[]` | Zusatz |
//! | `closed` | `abschluss` |
//!
//! Nicht übernommen und nicht abgelegt (G6): `patient`, Empfänger und Rückmeldungen; die
//! Rückmeldungen zählt auf Wunsch [`zaehlung`] (LLH-2739), ohne sie abzulegen. Ein Entwurf
//! (`hidden`), ein gelöschter oder ein noch nicht veröffentlichter Alarm (`ts_publish` in der
//! Zukunft) zählt nicht. Ein beendeter Alarm oder einer, dessen letzte Änderung älter als
//! [`super::ABLAUF_STUNDEN`] ist, zählt nur, solange sein Vorschlag offen ist: Der erste Abruf
//! macht so aus alten Alarmen keine Vorschläge.

use chrono::{DateTime, Utc};
use serde_json::{Map, Value};

use super::adapter::{self, AdapterAlarm};
use super::koordinate::Wgs84;
use super::normalform::{
    begrenze, wert_bool, wert_text, wert_zahl, zeitpunkt, Modus, EINSATZMITTEL_FELD_MAX,
    EINSATZMITTEL_MAX, EINSATZNUMMER_MAX, MELDUNG_MAX, NAME_MAX, ORT_TEXT_MAX, STICHWORT_MAX,
    ZUSATZ_BEZEICHNUNG_MAX, ZUSATZ_MAX, ZUSATZ_WERT_MAX,
};
use super::{Alarm, AlarmArt, Einsatzmittel, Einsatzort, Zusatz, ABLAUF_STUNDEN};

/// Felder eines Alarms, die in die Ablage gehen. Alles andere (Patient, Empfänger,
/// Rückmeldungen, Zähler) bleibt bei Divera.
const ABGELEGT: &[&str] = &[
    "id",
    "foreign_id",
    "title",
    "text",
    "address",
    "lat",
    "lng",
    "date",
    "priority",
    "caller",
    "remark",
    "scene_object",
    "units",
    "additional_text_1",
    "additional_text_2",
    "additional_text_3",
    "custom",
    "vehicle",
    "group",
    "closed",
    "ts_create",
    "ts_update",
    "ts_close",
];

/// Die Antwort passt nicht zu `GET /api/v2/alarms`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AntwortUngueltig;

/// Liest die Alarme aus der Antwort (`{"success": true, "data": {"items": {…}, "sorting": […]}}`).
/// `items` ist ein Objekt je ID; ohne Alarme schickt Divera auch eine leere Liste.
pub fn alarme_aus(antwort: &[u8]) -> Result<Vec<Value>, AntwortUngueltig> {
    let wurzel: Value = serde_json::from_slice(antwort).map_err(|_| AntwortUngueltig)?;
    if wurzel.get("success").and_then(wert_bool) != Some(true) {
        return Err(AntwortUngueltig);
    }
    let items = wurzel
        .get("data")
        .and_then(|d| d.get("items"))
        .ok_or(AntwortUngueltig)?;
    match items {
        Value::Object(o) => Ok(o.values().cloned().collect()),
        Value::Array(l) => Ok(l.clone()),
        _ => Err(AntwortUngueltig),
    }
}

fn text(o: &Map<String, Value>, name: &str, max: usize) -> Option<String> {
    let wert = o.get(name).and_then(wert_text);
    begrenze(wert, max, name, Modus::Nachsichtig).ok().flatten()
}

fn unix(o: &Map<String, Value>, name: &str) -> Option<i64> {
    o.get(name)
        .and_then(wert_zahl)
        .filter(|z| *z > 0.0)
        .map(|z| z as i64)
}

fn zusatz(bezeichnung: &str, wert: Option<String>) -> Option<Zusatz> {
    let bezeichnung = begrenze(
        Some(bezeichnung.to_string()),
        ZUSATZ_BEZEICHNUNG_MAX,
        "",
        Modus::Nachsichtig,
    )
    .ok()
    .flatten()?;
    let wert = begrenze(wert, ZUSATZ_WERT_MAX, "", Modus::Nachsichtig)
        .ok()
        .flatten()?;
    Some(Zusatz { bezeichnung, wert })
}

/// Einsatzmittel aus `units` (Freitext): je Zeile, Komma oder Semikolon ein Funkrufname.
fn einsatzmittel(units: Option<String>) -> Option<Vec<Einsatzmittel>> {
    let liste: Vec<Einsatzmittel> = units?
        .split(['\n', ',', ';'])
        .filter_map(|teil| {
            begrenze(
                Some(teil.to_string()),
                EINSATZMITTEL_FELD_MAX,
                "",
                Modus::Nachsichtig,
            )
            .ok()
            .flatten()
        })
        .take(EINSATZMITTEL_MAX)
        .map(|funkrufname| Einsatzmittel {
            funkrufname: Some(funkrufname),
            ..Einsatzmittel::default()
        })
        .collect();
    (!liste.is_empty()).then_some(liste)
}

/// Deutet einen Alarm. `None`, wenn er nicht zählt (ohne `id`, Entwurf, gelöscht, noch nicht
/// veröffentlicht). `jetzt` entscheidet, ob er alt ist.
pub fn abbilden(item: &Value, jetzt: DateTime<Utc>) -> Option<AdapterAlarm> {
    let o = item.as_object()?;
    let id = o.get("id").and_then(wert_text)?;
    let flag = |name: &str| o.get(name).and_then(wert_bool).unwrap_or(false);
    if flag("hidden") || flag("deleted") {
        return None;
    }
    if unix(o, "ts_publish").is_some_and(|t| t > jetzt.timestamp()) {
        return None;
    }
    // Die Fassung: die letzte Änderung; das Schließen zählt mit, falls Divera dabei
    // `ts_update` nicht nachzieht.
    let fassung = [
        unix(o, "ts_update"),
        unix(o, "ts_close"),
        unix(o, "ts_create"),
    ]
    .into_iter()
    .flatten()
    .max();
    let beendet = flag("closed");
    let zuletzt = fassung.or_else(|| unix(o, "date"));
    let alt = zuletzt.is_none_or(|t| t < jetzt.timestamp() - ABLAUF_STUNDEN * 3600);

    let mut zusaetze = Vec::new();
    zusaetze.extend(zusatz("Objekt", text(o, "scene_object", ZUSATZ_WERT_MAX)));
    zusaetze.extend(zusatz("Bemerkung", text(o, "remark", ZUSATZ_WERT_MAX)));
    for (feld, bezeichnung) in [
        ("additional_text_1", "Zusatz 1"),
        ("additional_text_2", "Zusatz 2"),
        ("additional_text_3", "Zusatz 3"),
    ] {
        zusaetze.extend(zusatz(bezeichnung, text(o, feld, ZUSATZ_WERT_MAX)));
    }
    if let Some(Value::Array(custom)) = o.get("custom") {
        for eintrag in custom {
            let titel = eintrag
                .get("title")
                .or_else(|| eintrag.get("key"))
                .and_then(wert_text);
            if let Some(titel) = titel {
                zusaetze.extend(zusatz(&titel, eintrag.get("value").and_then(wert_text)));
            }
        }
    }
    zusaetze.truncate(ZUSATZ_MAX);

    let alarm = Alarm {
        external_id: Some(id.clone()),
        message_id: fassung.map(|f| f.to_string()),
        sequence: fassung,
        art: if beendet {
            AlarmArt::Abschluss
        } else {
            AlarmArt::Neu
        },
        is_test: false,
        einsatznummer: text(o, "foreign_id", EINSATZNUMMER_MAX),
        stichwort: text(o, "title", STICHWORT_MAX),
        meldung: text(o, "text", MELDUNG_MAX),
        meldebild: None,
        ort: Einsatzort {
            text: text(o, "address", ORT_TEXT_MAX),
            ..Einsatzort::default()
        },
        koordinate: match (
            o.get("lat").and_then(wert_zahl),
            o.get("lng").and_then(wert_zahl),
        ) {
            (Some(lat), Some(lon)) => Wgs84::neu(lat, lon),
            _ => None,
        },
        alarmiert_at: o
            .get("date")
            .filter(|v| unix_wert(v))
            .or_else(|| o.get("ts_create"))
            .and_then(zeitpunkt),
        meldender_name: text(o, "caller", NAME_MAX),
        meldender_telefon: None,
        einsatzmittel: einsatzmittel(text(o, "units", ZUSATZ_WERT_MAX * 4)),
        zusatz: (!zusaetze.is_empty()).then_some(zusaetze),
    };

    let roh: Map<String, Value> = o
        .iter()
        .filter(|(k, _)| ABGELEGT.contains(&k.as_str()))
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    let deutbar = alarm.is_deutbar();
    Some(AdapterAlarm {
        inhalt: adapter::inhalt(Some(id), alarm.message_id.clone(), &Value::Object(roh)),
        alarm: deutbar.then_some(alarm),
        nur_bei_offenem_vorschlag: beendet || alt,
    })
}

/// Ein Unix-Zeitstempel größer 0 (Divera schickt `0` für „nicht gesetzt“).
fn unix_wert(v: &Value) -> bool {
    wert_zahl(v).is_some_and(|z| z > 0.0)
}

pub mod zaehlung;

#[cfg(test)]
mod tests;
