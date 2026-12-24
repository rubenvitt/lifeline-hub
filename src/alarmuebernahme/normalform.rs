//! Die Normalform lesen: als JSON-Objekt (signierte Route, Einwurf mit Profil `normalform`) oder
//! als flache Felder aus Formular und Abfrage (Einwurf).
//!
//! **Streng** (signierte Route): Ein ungültiges oder zu langes Feld ist ein Fehler (422), der
//! Absender erfährt welches. **Nachsichtig** (Einwurf): Der Absender erfährt nichts (204), also
//! wird gekürzt und Unlesbares weggelassen; was übrig bleibt, wird gedeutet.

use chrono::{DateTime, Datelike, Utc};
use serde_json::Value;

use super::koordinate::{self, Wgs84};
use super::{Alarm, AlarmArt, Einsatzmittel, Einsatzort, Zusatz};

/// Höchstlänge von `external_id` und `message_id` (wie die Ablage des Einwurfs).
pub const KENNUNG_MAX: usize = crate::public_api::einwurf::ablage::KENNUNG_MAX;
pub const EINSATZNUMMER_MAX: usize = 100;
pub const STICHWORT_MAX: usize = 100;
pub const MELDUNG_MAX: usize = 2_000;
pub const MELDEBILD_MAX: usize = 2_000;
/// Wie das Feld „Einsatzort“ des Einsatzes.
pub const ORT_TEXT_MAX: usize = 500;
pub const ORT_FELD_MAX: usize = 200;
pub const NAME_MAX: usize = 200;
pub const TELEFON_MAX: usize = 50;
/// Fireboard erlaubt höchstens 250 `resource`.
pub const EINSATZMITTEL_MAX: usize = 250;
pub const EINSATZMITTEL_FELD_MAX: usize = 100;
pub const ZUSATZ_MAX: usize = 50;
pub const ZUSATZ_BEZEICHNUNG_MAX: usize = 100;
pub const ZUSATZ_WERT_MAX: usize = 1_000;

/// Wie mit ungültigen Feldern umgegangen wird.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Modus {
    /// Fehler mit Feldname (422).
    Streng,
    /// Kürzen und weglassen.
    Nachsichtig,
}

/// Ein Wert als Text: Zeichenketten getrimmt, Zahlen und Wahrheitswerte als Text; leer → `None`.
pub fn wert_text(v: &Value) -> Option<String> {
    let text = match v {
        Value::String(s) => s.trim().to_string(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        _ => return None,
    };
    (!text.is_empty()).then_some(text)
}

/// Ein Wert als Zahl (auch als Text mit Punkt oder Komma).
pub fn wert_zahl(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().replace(',', ".").parse().ok(),
        _ => None,
    }
    .filter(|z: &f64| z.is_finite())
}

/// Ein Wahrheitswert: `true`/`false`, `1`/`0`, „ja“/„nein“.
pub fn wert_bool(v: &Value) -> Option<bool> {
    match v {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => n.as_i64().map(|z| z != 0),
        Value::String(s) => match s.trim().to_ascii_lowercase().as_str() {
            "true" | "1" | "ja" | "yes" => Some(true),
            "false" | "0" | "nein" | "no" | "" => Some(false),
            _ => None,
        },
        _ => None,
    }
}

/// Ein Zeitpunkt nach UTC (`zeit::FORMAT`): kanonisch (gilt als UTC), RFC 3339 mit Versatz oder
/// Unix-Zeit in Sekunden bzw. Millisekunden (ab 10¹¹ gelten es Millisekunden: Fireboard schickt
/// im XML Millisekunden, im JSON Sekunden). Jahre außerhalb von `zeit::JAHRE` → `None`.
pub fn zeitpunkt(v: &Value) -> Option<String> {
    let t: DateTime<Utc> = match v {
        Value::Number(n) => unix(n.as_f64()?)?,
        Value::String(s) => {
            let s = s.trim();
            if let Some(t) = crate::zeit::parse(s) {
                t.and_utc()
            } else if let Ok(t) = DateTime::parse_from_rfc3339(&s.replacen(' ', "T", 1)) {
                t.with_timezone(&Utc)
            } else if let Ok(z) = s.parse::<f64>() {
                unix(z)?
            } else {
                return None;
            }
        }
        _ => return None,
    };
    crate::zeit::JAHRE
        .contains(&t.year())
        .then(|| crate::zeit::formatiere_utc(t))
}

fn unix(z: f64) -> Option<DateTime<Utc>> {
    if !z.is_finite() || z <= 0.0 {
        return None;
    }
    let ms = if z >= 1e11 { z } else { z * 1000.0 };
    DateTime::from_timestamp_millis(ms as i64)
}

/// Prüft bzw. kürzt einen Text. `name` ist der Feldname der Normalform für die Fehlermeldung.
pub fn begrenze(
    wert: Option<String>,
    max: usize,
    name: &str,
    modus: Modus,
) -> Result<Option<String>, String> {
    let Some(text) = wert.map(|t| t.trim().to_string()).filter(|t| !t.is_empty()) else {
        return Ok(None);
    };
    if text.chars().count() <= max {
        return Ok(Some(text));
    }
    match modus {
        Modus::Streng => Err(format!("{name}: höchstens {max} Zeichen")),
        Modus::Nachsichtig => Ok(Some(text.chars().take(max).collect())),
    }
}

/// Felder eines Objekts nachschlagen; `None` bei fehlendem Feld oder `null`.
fn feld<'v>(o: &'v serde_json::Map<String, Value>, name: &str) -> Option<&'v Value> {
    o.get(name).filter(|v| !v.is_null())
}

/// Liest die Normalform aus einem JSON-Objekt. Felder der flachen Form (`strasse`, `lat`, …)
/// gelten auch hier, wenn das verschachtelte Gegenstück fehlt.
pub fn aus_json(wurzel: &Value, modus: Modus) -> Result<Alarm, String> {
    let Value::Object(o) = wurzel else {
        return Err("Der Body ist kein JSON-Objekt.".into());
    };
    let streng = modus == Modus::Streng;
    let text = |name: &str, max: usize| -> Result<Option<String>, String> {
        begrenze(feld(o, name).and_then(wert_text), max, name, modus)
    };

    let art = match feld(o, "kind").and_then(wert_text) {
        None => AlarmArt::Neu,
        Some(k) => match AlarmArt::parse(&k.to_lowercase()) {
            Some(a) => a,
            None if streng => {
                return Err("kind: erlaubt sind neu, nachtrag, abbruch, abschluss".into())
            }
            None => AlarmArt::Neu,
        },
    };
    let is_test = match feld(o, "is_test") {
        None => false,
        Some(v) => match wert_bool(v) {
            Some(b) => b,
            None if streng => return Err("is_test: true oder false".into()),
            None => false,
        },
    };
    let sequence = match feld(o, "sequence") {
        None => None,
        Some(v) => match v
            .as_i64()
            .or_else(|| wert_text(v).and_then(|t| t.parse().ok()))
        {
            Some(z) if z >= 0 => Some(z),
            _ if streng => return Err("sequence: ganze Zahl ab 0".into()),
            _ => None,
        },
    };
    let alarmiert_at = match feld(o, "alarmiert_at") {
        None => None,
        Some(v) => match zeitpunkt(v) {
            Some(t) => Some(t),
            None if streng => {
                return Err("alarmiert_at: Zeitpunkt (UTC oder mit Versatz) erwartet".into())
            }
            None => None,
        },
    };

    let ort = match feld(o, "ort") {
        Some(Value::Object(ort)) => ort_aus(ort, modus)?,
        Some(Value::String(s)) => Einsatzort {
            text: begrenze(Some(s.clone()), ORT_TEXT_MAX, "ort", modus)?,
            ..Einsatzort::default()
        },
        Some(_) if streng => return Err("ort: Objekt erwartet".into()),
        _ => ort_aus(o, modus)?,
    };

    let koordinate = match feld(o, "koordinate") {
        Some(Value::Object(k)) => match koordinate_aus(k) {
            Some(p) => Some(p),
            None if streng => return Err("koordinate: ungültig oder unbekanntes system".into()),
            None => None,
        },
        Some(_) if streng => return Err("koordinate: Objekt erwartet".into()),
        _ => match (
            feld(o, "lat").and_then(wert_zahl),
            feld(o, "lon").and_then(wert_zahl),
        ) {
            (Some(lat), Some(lon)) => match Wgs84::neu(lat, lon) {
                Some(p) => Some(p),
                None if streng => return Err("lat/lon: außerhalb des gültigen Bereichs".into()),
                None => None,
            },
            _ => None,
        },
    };

    let (meldender_name, meldender_telefon) = match feld(o, "meldender") {
        Some(Value::Object(m)) => (
            begrenze(
                feld(m, "name").and_then(wert_text),
                NAME_MAX,
                "meldender.name",
                modus,
            )?,
            begrenze(
                feld(m, "telefon").and_then(wert_text),
                TELEFON_MAX,
                "meldender.telefon",
                modus,
            )?,
        ),
        Some(Value::String(s)) => (
            begrenze(Some(s.clone()), NAME_MAX, "meldender", modus)?,
            text("telefon", TELEFON_MAX)?,
        ),
        Some(_) if streng => return Err("meldender: Objekt erwartet".into()),
        _ => (None, text("telefon", TELEFON_MAX)?),
    };

    let einsatzmittel = match feld(o, "einsatzmittel") {
        None => None,
        Some(Value::Array(liste)) => Some(einsatzmittel_aus(liste, modus)?),
        Some(_) if streng => return Err("einsatzmittel: Liste erwartet".into()),
        Some(_) => None,
    };
    let zusatz = match feld(o, "zusatz") {
        None => None,
        Some(Value::Array(liste)) => Some(zusatz_aus(liste, modus)?),
        Some(_) if streng => return Err("zusatz: Liste erwartet".into()),
        Some(_) => None,
    };

    let alarm = Alarm {
        external_id: text("external_id", KENNUNG_MAX)?,
        message_id: text("message_id", KENNUNG_MAX)?,
        sequence,
        art,
        is_test,
        einsatznummer: text("einsatznummer", EINSATZNUMMER_MAX)?,
        stichwort: text("stichwort", STICHWORT_MAX)?,
        meldung: text("meldung", MELDUNG_MAX)?,
        meldebild: text("meldebild", MELDEBILD_MAX)?,
        ort,
        koordinate,
        alarmiert_at,
        meldender_name,
        meldender_telefon,
        einsatzmittel,
        zusatz,
    };
    if streng {
        pruefe(&alarm)?;
    }
    Ok(alarm)
}

/// Was die signierte Route außer Form und Länge verlangt.
pub fn pruefe(alarm: &Alarm) -> Result<(), String> {
    if alarm.art.is_ende() && alarm.external_id.is_none() {
        return Err("external_id: nötig für abbruch und abschluss".into());
    }
    if !alarm.is_deutbar() {
        return Err("Weder stichwort noch meldung.".into());
    }
    Ok(())
}

/// Liest die Normalform aus flachen Feldern (Formular, Abfrage, flaches JSON); immer
/// nachsichtig. Bei mehrfachem Feld gilt der erste nicht leere Wert.
pub fn aus_feldern(paare: &[(String, String)]) -> Alarm {
    let mut o = serde_json::Map::new();
    for (name, wert) in paare {
        if !wert.trim().is_empty() && !o.contains_key(name) {
            o.insert(name.clone(), Value::String(wert.clone()));
        }
    }
    // Flach gibt es kein Objekt `meldender`; der Name steht unter `meldender`.
    aus_json(&Value::Object(o), Modus::Nachsichtig).unwrap_or_default()
}

fn ort_aus(o: &serde_json::Map<String, Value>, modus: Modus) -> Result<Einsatzort, String> {
    let t = |name: &str, aussen: &str, max: usize| {
        begrenze(feld(o, name).and_then(wert_text), max, aussen, modus)
    };
    // Im verschachtelten Objekt heißt der Freitext `text`, flach `ort`.
    let text = match t("text", "ort.text", ORT_TEXT_MAX)? {
        Some(x) => Some(x),
        None => match feld(o, "ort") {
            Some(v @ Value::String(_)) => begrenze(wert_text(v), ORT_TEXT_MAX, "ort", modus)?,
            _ => None,
        },
    };
    Ok(Einsatzort {
        text,
        strasse: t("strasse", "ort.strasse", ORT_FELD_MAX)?,
        hausnummer: t("hausnummer", "ort.hausnummer", ORT_FELD_MAX)?,
        plz: t("plz", "ort.plz", ORT_FELD_MAX)?,
        gemeinde: t("gemeinde", "ort.gemeinde", ORT_FELD_MAX)?,
    })
}

/// `{"system": "wgs84", "lat", "lon"}`, `{"system": "utm", "zone", "easting", "northing"}` oder
/// `{"system": "gk", "easting", "northing"}` (Rechts- und Hochwert). Ohne `system` WGS 84.
fn koordinate_aus(k: &serde_json::Map<String, Value>) -> Option<Wgs84> {
    let zahl = |name: &str| feld(k, name).and_then(wert_zahl);
    let system = feld(k, "system")
        .and_then(wert_text)
        .map(|s| s.to_lowercase());
    match system.as_deref() {
        None | Some("wgs84") => Wgs84::neu(zahl("lat")?, zahl("lon")?),
        Some("utm") => koordinate::utm(
            &feld(k, "zone").and_then(wert_text)?,
            zahl("easting")?,
            zahl("northing")?,
        ),
        Some("gk") => koordinate::gauss_krueger(zahl("easting")?, zahl("northing")?),
        Some(_) => None,
    }
}

fn einsatzmittel_aus(liste: &[Value], modus: Modus) -> Result<Vec<Einsatzmittel>, String> {
    if liste.len() > EINSATZMITTEL_MAX && modus == Modus::Streng {
        return Err(format!(
            "einsatzmittel: höchstens {EINSATZMITTEL_MAX} Einträge"
        ));
    }
    let mut aus = Vec::new();
    for eintrag in liste.iter().take(EINSATZMITTEL_MAX) {
        let Value::Object(e) = eintrag else {
            if modus == Modus::Streng {
                return Err("einsatzmittel: Objekte erwartet".into());
            }
            continue;
        };
        let t = |name: &str| {
            begrenze(
                feld(e, name).and_then(wert_text),
                EINSATZMITTEL_FELD_MAX,
                &format!("einsatzmittel.{name}"),
                modus,
            )
        };
        let em = Einsatzmittel {
            funkrufname: t("funkrufname")?,
            issi: t("issi")?,
            opta: t("opta")?,
            fms: t("fms")?,
            ric: t("ric")?,
        };
        if em != Einsatzmittel::default() {
            aus.push(em);
        }
    }
    Ok(aus)
}

fn zusatz_aus(liste: &[Value], modus: Modus) -> Result<Vec<Zusatz>, String> {
    if liste.len() > ZUSATZ_MAX && modus == Modus::Streng {
        return Err(format!("zusatz: höchstens {ZUSATZ_MAX} Einträge"));
    }
    let mut aus = Vec::new();
    for eintrag in liste.iter().take(ZUSATZ_MAX) {
        let Value::Object(e) = eintrag else {
            if modus == Modus::Streng {
                return Err("zusatz: Objekte erwartet".into());
            }
            continue;
        };
        let bezeichnung = begrenze(
            feld(e, "bezeichnung").and_then(wert_text),
            ZUSATZ_BEZEICHNUNG_MAX,
            "zusatz.bezeichnung",
            modus,
        )?;
        let wert = begrenze(
            feld(e, "wert").and_then(wert_text),
            ZUSATZ_WERT_MAX,
            "zusatz.wert",
            modus,
        )?;
        if let (Some(bezeichnung), Some(wert)) = (bezeichnung, wert) {
            aus.push(Zusatz { bezeichnung, wert });
        }
    }
    Ok(aus)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn beispiel_des_api_konzepts() {
        let a = aus_json(
            &json!({"external_id": "LS-2026-118833", "kind": "neu", "is_test": false,
             "einsatznummer": "2026118833", "stichwort": "RD 2", "meldung": "Person gestürzt",
             "ort": {"strasse": "Hauptstraße", "hausnummer": "4", "gemeinde": "Musterstadt"},
             "koordinate": {"system": "wgs84", "lat": 52.1, "lon": 9.3},
             "alarmiert_at": "2026-11-11 19:02:11"}),
            Modus::Streng,
        )
        .unwrap();
        assert_eq!(a.external_id.as_deref(), Some("LS-2026-118833"));
        assert_eq!(a.art, AlarmArt::Neu);
        assert_eq!(a.stichwort.as_deref(), Some("RD 2"));
        assert_eq!(a.ort.zeile().as_deref(), Some("Hauptstraße 4, Musterstadt"));
        assert_eq!(a.koordinate, Wgs84::neu(52.1, 9.3));
        assert_eq!(a.alarmiert_at.as_deref(), Some("2026-11-11 19:02:11"));
        assert_eq!(a.einsatzmittel, None, "nicht geschickt heißt nicht leer");
    }

    #[test]
    fn streng_nennt_das_feld() {
        let fehler = |v: Value| aus_json(&v, Modus::Streng).unwrap_err();
        assert!(fehler(json!({"meldung": "x", "kind": "weg"})).starts_with("kind"));
        assert!(fehler(json!({"stichwort": "x".repeat(101)})).starts_with("stichwort"));
        assert!(
            fehler(json!({"meldung": "x", "alarmiert_at": "gestern"})).starts_with("alarmiert_at")
        );
        assert!(
            fehler(json!({"meldung": "x", "koordinate": {"system": "mgrs"}}))
                .starts_with("koordinate")
        );
        assert!(fehler(json!({"kind": "abbruch"})).starts_with("external_id"));
        assert!(fehler(json!({"einsatznummer": "1"})).starts_with("Weder"));
        assert!(fehler(json!([1])).contains("JSON-Objekt"));
        // Ein Ende braucht nur die Kennung.
        aus_json(
            &json!({"kind": "abschluss", "external_id": "E1"}),
            Modus::Streng,
        )
        .unwrap();
    }

    #[test]
    fn nachsichtig_kuerzt_und_laesst_weg() {
        let a = aus_json(
            &json!({"stichwort": "x".repeat(150), "kind": "weg", "alarmiert_at": "gestern",
                    "koordinate": {"system": "utm", "zone": "32U", "easting": 601487,
                                   "northing": 5669252}}),
            Modus::Nachsichtig,
        )
        .unwrap();
        assert_eq!(a.stichwort.unwrap().chars().count(), STICHWORT_MAX);
        assert_eq!(a.art, AlarmArt::Neu);
        assert_eq!(a.alarmiert_at, None);
        assert!((a.koordinate.unwrap().lat - 51.1657).abs() < 0.001);
    }

    #[test]
    fn flache_felder() {
        let paare: Vec<(String, String)> = [
            ("stichwort", "B 3"),
            ("meldung", "Dachstuhlbrand"),
            ("strasse", "Hauptstraße"),
            ("gemeinde", "Musterstadt"),
            ("lat", "52,1"),
            ("lon", "9.3"),
            ("meldender", "Anrufer"),
            ("telefon", "0123"),
            ("is_test", "1"),
            ("alarmiert_at", "1719575800"),
        ]
        .into_iter()
        .map(|(a, b)| (a.to_string(), b.to_string()))
        .collect();
        let a = aus_feldern(&paare);
        assert_eq!(a.stichwort.as_deref(), Some("B 3"));
        assert_eq!(a.ort.zeile().as_deref(), Some("Hauptstraße, Musterstadt"));
        assert_eq!(a.koordinate, Wgs84::neu(52.1, 9.3));
        assert_eq!(a.meldender_name.as_deref(), Some("Anrufer"));
        assert_eq!(a.meldender_telefon.as_deref(), Some("0123"));
        assert!(a.is_test);
        assert_eq!(a.alarmiert_at.as_deref(), Some("2024-06-28 11:56:40"));
    }

    #[test]
    fn zeitpunkte() {
        assert_eq!(
            zeitpunkt(&json!(1_624_284_362_000_i64)).as_deref(),
            Some("2021-06-21 14:06:02")
        );
        assert_eq!(
            zeitpunkt(&json!(1_719_575_800)).as_deref(),
            Some("2024-06-28 11:56:40")
        );
        assert_eq!(
            zeitpunkt(&json!("2026-12-24T09:00:00+01:00")).as_deref(),
            Some("2026-12-24 08:00:00")
        );
        assert_eq!(zeitpunkt(&json!("1899-01-01 00:00:00")), None);
        assert_eq!(zeitpunkt(&json!(-5)), None);
    }

    #[test]
    fn einsatzmittel_und_zusatz() {
        let a = aus_json(
            &json!({"meldung": "x",
                    "einsatzmittel": [{"funkrufname": "Rotkreuz Musterstadt 71/83-1", "issi": 1234},
                                      {}],
                    "zusatz": [{"bezeichnung": "Etage", "wert": "2. OG"}, {"bezeichnung": "leer"}]}),
            Modus::Streng,
        )
        .unwrap();
        assert_eq!(
            a.einsatzmittel.unwrap().len(),
            1,
            "leere Einträge fallen weg"
        );
        assert_eq!(
            a.zusatz.unwrap(),
            vec![Zusatz {
                bezeichnung: "Etage".into(),
                wert: "2. OG".into()
            }]
        );
        let zu_viele: Vec<Value> = (0..251)
            .map(|i| json!({"funkrufname": i.to_string()}))
            .collect();
        assert!(aus_json(
            &json!({"meldung": "x", "einsatzmittel": zu_viele}),
            Modus::Streng
        )
        .unwrap_err()
        .starts_with("einsatzmittel"));
    }
}
