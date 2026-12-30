//! Profile der Absender (Design-Doc D2): jedes liest seine Form und liefert die Normalform.
//!
//! | Profil | Form |
//! | --- | --- |
//! | `normalform` | JSON der Normalform oder flache Felder (Formular, Abfrage) |
//! | `boswatch` | `ric`, `subric`, `text` (auch `msg`, `message`) aus der URL-Vorlage des Http-Plugins |
//! | `fireboard` | `fireboardOperation` 1.0.3 als XML oder JSON |
//! | `fe2` | FE2 „Datenformat Externe Schnittstelle“ v2 (`type` `ALARM`/`CLOSE`, `data`) |
//!
//! Namen Betroffener (Fireboard `location_name`, FE2 `patient`) übernimmt kein Profil: Sie bleiben
//! nur in den Rohdaten und fallen mit ihnen (Datensparsamkeit).

use quick_xml::events::Event;
use quick_xml::Reader;
use serde_json::{Map, Value};

use super::koordinate::{self, Wgs84};
use super::normalform::{
    self, begrenze, wert_bool, wert_text, wert_zahl, zeitpunkt, Modus, EINSATZMITTEL_FELD_MAX,
    EINSATZMITTEL_MAX, EINSATZNUMMER_MAX, KENNUNG_MAX, MELDEBILD_MAX, MELDUNG_MAX, NAME_MAX,
    ORT_FELD_MAX, ORT_TEXT_MAX, STICHWORT_MAX, TELEFON_MAX, ZUSATZ_BEZEICHNUNG_MAX, ZUSATZ_MAX,
    ZUSATZ_WERT_MAX,
};
use super::{Alarm, AlarmArt, Einsatzmittel, Einsatzort, Profil, Zusatz};

/// Was ein Absender über den Einwurf geschickt hat.
#[derive(Debug, Clone, Copy)]
pub struct Eingang<'a> {
    /// Die Abfrage ohne `?`, roh.
    pub abfrage: &'a str,
    pub inhaltstyp: Option<&'a str>,
    pub body: &'a str,
}

impl Eingang<'_> {
    fn medientyp(&self) -> String {
        self.inhaltstyp
            .and_then(|t| t.split(';').next())
            .map(|t| t.trim().to_ascii_lowercase())
            .unwrap_or_default()
    }

    /// Der Body als JSON, wenn er eins ist (auch ohne passenden `Content-Type`: FE2 und manche
    /// Skripte schicken `text/plain`).
    fn json(&self) -> Option<Value> {
        let body = self.body.trim_start();
        if !body.starts_with('{') && !body.starts_with('[') {
            return None;
        }
        serde_json::from_str(body).ok()
    }

    /// Flache Felder: Formular-Body bzw. flaches JSON vor der Abfrage.
    fn felder(&self) -> Vec<(String, String)> {
        let mut paare = Vec::new();
        if let Some(Value::Object(o)) = self.json() {
            for (name, wert) in o {
                if let Some(text) = wert_text(&wert) {
                    paare.push((name, text));
                }
            }
        } else if self.medientyp() == "application/x-www-form-urlencoded" {
            paare.extend(paare_aus(self.body));
        }
        paare.extend(paare_aus(self.abfrage));
        paare
    }
}

fn paare_aus(roh: &str) -> Vec<(String, String)> {
    form_urlencoded::parse(roh.as_bytes())
        .map(|(n, w)| (n.into_owned(), w.into_owned()))
        .collect()
}

/// Deutet einen Einwurf nach dem Profil seines Zugangs. `None`, wenn nichts Brauchbares darin
/// steht ([`Alarm::is_deutbar`]). `stichworte` ist der Katalog der Org (für BOSWatch).
pub fn deuten(profil: Profil, eingang: &Eingang<'_>, stichworte: &[String]) -> Option<Alarm> {
    let alarm = match profil {
        Profil::Normalform => match eingang.json() {
            Some(v @ Value::Object(_)) => normalform::aus_json(&v, Modus::Nachsichtig).ok()?,
            _ => normalform::aus_feldern(&eingang.felder()),
        },
        Profil::Boswatch => boswatch(&eingang.felder(), stichworte),
        Profil::Fireboard => {
            let wurzel = if eingang.body.trim_start().starts_with('<') {
                xml_als_json(eingang.body)?
            } else {
                eingang.json()?
            };
            fireboard(&wurzel)
        }
        Profil::Fe2 => fe2(&eingang.json()?)?,
        // Kein Einwurf-Profil: Diese Absender deutet ihr Adapter selbst.
        Profil::Divera | Profil::Postfach => return None,
    };
    alarm.is_deutbar().then_some(alarm)
}

/// Ersetzt Geheimnisse des Absenders, bevor die Rohdaten gespeichert werden: FE2 schickt sein
/// Zugangsgeheimnis im Feld `authorization` mit. `None`, wenn nichts zu ersetzen war.
pub fn ohne_geheimnis(profil: Profil, body: &str) -> Option<String> {
    if profil != Profil::Fe2 {
        return None;
    }
    let mut v: Value = serde_json::from_str(body.trim_start()).ok()?;
    let o = v.as_object_mut()?;
    let wert = o.get_mut("authorization")?;
    if wert.is_null() || wert.as_str() == Some("***") {
        return None;
    }
    *wert = Value::String("***".into());
    Some(v.to_string())
}

fn nachsichtig(wert: Option<String>, max: usize) -> Option<String> {
    begrenze(wert, max, "", Modus::Nachsichtig).ok().flatten()
}

fn holen<'v>(v: &'v Value, pfad: &[&str]) -> Option<&'v Value> {
    pfad.iter()
        .try_fold(v, |v, name| v.get(*name))
        .filter(|v| !v.is_null())
}

fn text_bei(v: &Value, pfad: &[&str], max: usize) -> Option<String> {
    nachsichtig(holen(v, pfad).and_then(wert_text), max)
}

/// Ein Wert, der eins oder mehrere sein kann (XML: ein Element → Objekt, mehrere → Liste).
fn als_liste(v: Option<&Value>) -> Vec<&Value> {
    match v {
        Some(Value::Array(l)) => l.iter().collect(),
        Some(Value::Null) | None => Vec::new(),
        Some(v) => vec![v],
    }
}

fn zusatz(bezeichnung: &str, wert: Option<String>) -> Option<Zusatz> {
    Some(Zusatz {
        bezeichnung: nachsichtig(Some(bezeichnung.to_string()), ZUSATZ_BEZEICHNUNG_MAX)?,
        wert: nachsichtig(wert, ZUSATZ_WERT_MAX)?,
    })
}

// ── BOSWatch ────────────────────────────────────────────────────────────────────────────────

/// Das längste Stichwort des Katalogs, mit dem der Text beginnt (ohne Groß-/Kleinschreibung),
/// gefolgt von Textende oder einem Zeichen, das kein Buchstabe und keine Ziffer ist.
pub fn stichwort_am_anfang(text: &str, katalog: &[String]) -> Option<String> {
    let text = text.trim_start();
    let klein = text.to_lowercase();
    katalog
        .iter()
        .filter(|s| !s.trim().is_empty())
        .filter(|s| {
            let s = s.trim().to_lowercase();
            klein.starts_with(&s)
                && klein[s.len()..]
                    .chars()
                    .next()
                    .is_none_or(|c| !c.is_alphanumeric())
        })
        .max_by_key(|s| s.trim().len())
        .map(|s| s.trim().to_string())
}

fn boswatch(paare: &[(String, String)], stichworte: &[String]) -> Alarm {
    let feld = |namen: &[&str]| {
        namen.iter().find_map(|n| {
            paare
                .iter()
                .find(|(name, wert)| name.eq_ignore_ascii_case(n) && !wert.trim().is_empty())
                .map(|(_, w)| w.trim().to_string())
        })
    };
    let text = nachsichtig(feld(&["text", "msg", "message"]), MELDUNG_MAX);
    let ric = feld(&["ric"]).map(|ric| match feld(&["subric", "sric", "srict"]) {
        Some(sub) => format!("{ric}-{sub}"),
        None => ric,
    });
    let stichwort = text
        .as_deref()
        .and_then(|t| stichwort_am_anfang(t, stichworte))
        .and_then(|s| nachsichtig(Some(s), STICHWORT_MAX));
    Alarm {
        external_id: nachsichtig(feld(&["external_id"]), KENNUNG_MAX),
        message_id: nachsichtig(feld(&["message_id"]), KENNUNG_MAX),
        alarmiert_at: feld(&["timestamp", "time"]).and_then(|t| zeitpunkt(&Value::String(t))),
        stichwort,
        meldung: text,
        einsatzmittel: ric.map(|ric| {
            vec![Einsatzmittel {
                ric: nachsichtig(Some(ric), EINSATZMITTEL_FELD_MAX),
                ..Einsatzmittel::default()
            }]
        }),
        ..Alarm::default()
    }
}

// ── Fireboard ───────────────────────────────────────────────────────────────────────────────

fn fireboard(wurzel: &Value) -> Alarm {
    // XML: `{"fireboardOperation": {…}}`; JSON: das Objekt selbst.
    let op = wurzel.get("fireboardOperation").unwrap_or(wurzel);
    let basis = op.get("basicData").unwrap_or(&Value::Null);
    let t = |pfad: &[&str], max| text_bei(basis, pfad, max);

    let mut zusaetze = Vec::new();
    zusaetze.extend(zusatz(
        "Einsatzstelle",
        t(&["location_info"], ZUSATZ_WERT_MAX),
    ));
    zusaetze.extend(zusatz("Meldender", t(&["reporter_info"], ZUSATZ_WERT_MAX)));
    for data in als_liste(holen(op, &["customData", "data"])) {
        let label = text_bei(data, &["label"], ZUSATZ_BEZEICHNUNG_MAX);
        let wert = text_bei(data, &["#text"], ZUSATZ_WERT_MAX)
            .or_else(|| text_bei(data, &["value"], ZUSATZ_WERT_MAX));
        if let Some(label) = label {
            zusaetze.extend(zusatz(&label, wert));
        }
    }
    let resources =
        als_liste(holen(op, &["resources", "resource"]).or_else(|| op.get("resources")));
    let einsatzmittel: Vec<Einsatzmittel> = resources
        .into_iter()
        .take(EINSATZMITTEL_MAX)
        .map(|r| {
            let f = |name: &str| text_bei(r, &[name], EINSATZMITTEL_FELD_MAX);
            Einsatzmittel {
                funkrufname: f("callsign").or_else(|| f("name")),
                issi: f("issi"),
                opta: f("opta"),
                fms: f("fms"),
                ric: None,
            }
        })
        .filter(|e| *e != Einsatzmittel::default())
        .collect();

    let zeit = holen(basis, &["timestampStarted"]).and_then(|v| match v {
        Value::Object(o) => o.get("long").and_then(zeitpunkt),
        v => zeitpunkt(v),
    });

    Alarm {
        external_id: text_bei(op, &["uniqueId"], KENNUNG_MAX)
            .or_else(|| text_bei(op, &["externalId"], KENNUNG_MAX)),
        is_test: holen(op, &["test"]).and_then(wert_bool).unwrap_or(false),
        einsatznummer: t(&["externalNumber"], EINSATZNUMMER_MAX),
        stichwort: t(&["keyword"], STICHWORT_MAX),
        meldung: t(&["announcement"], MELDUNG_MAX),
        meldebild: t(&["situation"], MELDEBILD_MAX),
        ort: Einsatzort {
            text: t(&["location"], ORT_TEXT_MAX),
            ..Einsatzort::default()
        },
        koordinate: basis.get("geo_location").and_then(fireboard_koordinate),
        alarmiert_at: zeit,
        meldender_name: t(&["reporter_name"], NAME_MAX),
        meldender_telefon: t(&["reporter_phone"], TELEFON_MAX),
        einsatzmittel: (!einsatzmittel.is_empty()).then_some(einsatzmittel),
        zusatz: (!zusaetze.is_empty()).then(|| zusaetze.into_iter().take(ZUSATZ_MAX).collect()),
        ..Alarm::default()
    }
}

fn fireboard_koordinate(geo: &Value) -> Option<Wgs84> {
    let zahl = |name: &str| geo.get(name).and_then(wert_zahl);
    match geo
        .get("type")
        .and_then(wert_text)
        .map(|t| t.to_lowercase())
        .as_deref()
    {
        Some("gk") => koordinate::gauss_krueger(zahl("easting")?, zahl("northing")?),
        Some("utm") => koordinate::utm(
            &geo.get("zone").and_then(wert_text)?,
            zahl("easting")?,
            zahl("northing")?,
        ),
        _ => Wgs84::neu(zahl("latitude")?, zahl("longitude")?),
    }
}

/// So tief darf ein XML-Dokument verschachtelt sein, so viele Elemente darf es haben.
const XML_TIEFE_MAX: usize = 16;
const XML_ELEMENTE_MAX: usize = 4_000;

/// Ein XML-Dokument als JSON: Element → Objekt aus Attributen und Kindern (mehrere gleichnamige
/// als Liste), ein Element nur mit Text → Zeichenkette, Text neben Attributen unter `#text`.
/// DTDs und andere Entities als die fünf vordefinierten werden abgelehnt.
pub fn xml_als_json(text: &str) -> Option<Value> {
    let mut leser = Reader::from_str(text);
    let config = leser.config_mut();
    config.expand_empty_elements = true;
    config.check_end_names = true;

    // Je offenes Element: Name, Attribute und Kinder, Text.
    let mut stapel: Vec<(String, Map<String, Value>, String)> = Vec::new();
    let mut wurzel: Option<(String, Value)> = None;
    let mut elemente = 0usize;
    loop {
        match leser.read_event().ok()? {
            Event::DocType(_) => return None,
            Event::Eof => break,
            Event::Start(e) => {
                elemente += 1;
                if wurzel.is_some() || stapel.len() >= XML_TIEFE_MAX || elemente > XML_ELEMENTE_MAX
                {
                    return None;
                }
                let name = e.local_name().as_ref().to_string();
                let mut attribute = Map::new();
                for a in e.attributes() {
                    let a = a.ok()?;
                    let schluessel = a.key.local_name().as_ref().to_string();
                    let wert = a
                        .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                        .ok()?
                        .into_owned();
                    attribute.insert(schluessel, Value::String(wert));
                }
                stapel.push((name, attribute, String::new()));
            }
            Event::End(_) => {
                let (name, mut objekt, text) = stapel.pop()?;
                let text = text.trim().to_string();
                let wert = if objekt.is_empty() {
                    if text.is_empty() {
                        Value::Null
                    } else {
                        Value::String(text)
                    }
                } else {
                    if !text.is_empty() {
                        objekt.insert("#text".into(), Value::String(text));
                    }
                    Value::Object(objekt)
                };
                match stapel.last_mut() {
                    Some((_, eltern, _)) => match eltern.get_mut(&name) {
                        Some(Value::Array(liste)) => liste.push(wert),
                        Some(vorher) => {
                            let erstes = std::mem::take(vorher);
                            *vorher = Value::Array(vec![erstes, wert]);
                        }
                        None => {
                            eltern.insert(name, wert);
                        }
                    },
                    None => wurzel = Some((name, wert)),
                }
            }
            Event::Text(t) => {
                if let Some((_, _, puffer)) = stapel.last_mut() {
                    puffer.push_str(&t.xml10_content());
                }
            }
            Event::CData(c) => {
                if let Some((_, _, puffer)) = stapel.last_mut() {
                    puffer.push_str(&c.into_inner());
                }
            }
            Event::GeneralRef(r) => {
                let zeichen = if r.is_char_ref() {
                    r.resolve_char_ref().ok().flatten()?
                } else {
                    match r.xml10_content().as_ref() {
                        "lt" => '<',
                        "gt" => '>',
                        "amp" => '&',
                        "quot" => '"',
                        "apos" => '\'',
                        _ => return None,
                    }
                };
                if let Some((_, _, puffer)) = stapel.last_mut() {
                    puffer.push(zeichen);
                }
            }
            _ => {}
        }
    }
    if !stapel.is_empty() {
        return None;
    }
    let (name, wert) = wurzel?;
    let mut aussen = Map::new();
    aussen.insert(name, wert);
    Some(Value::Object(aussen))
}

// ── FE2 ─────────────────────────────────────────────────────────────────────────────────────

fn fe2(wurzel: &Value) -> Option<Alarm> {
    let art = match wurzel
        .get("type")
        .and_then(wert_text)?
        .to_ascii_uppercase()
        .as_str()
    {
        "ALARM" => AlarmArt::Neu,
        "CLOSE" => AlarmArt::Abschluss,
        _ => return None,
    };
    let d = wurzel.get("data").unwrap_or(&Value::Null);
    let t = |pfad: &[&str], max| text_bei(d, pfad, max);
    let external_id = t(&["externalId"], KENNUNG_MAX);
    if art.is_ende() {
        return Some(Alarm {
            external_id,
            art,
            ..Alarm::default()
        });
    }

    let nachricht: Vec<String> = als_liste(d.get("message"))
        .into_iter()
        .filter_map(wert_text)
        .collect();
    let meldung = if nachricht.is_empty() {
        t(&["keyword_description"], MELDUNG_MAX)
    } else {
        nachsichtig(Some(nachricht.join("\n")), MELDUNG_MAX)
    };

    let ort = Einsatzort {
        text: None,
        strasse: t(&["location", "street"], ORT_FELD_MAX),
        hausnummer: t(&["location", "house"], ORT_FELD_MAX),
        plz: t(&["location", "postalCode"], ORT_FELD_MAX),
        gemeinde: t(&["location", "city"], ORT_FELD_MAX),
    };
    // GeoJSON-Reihenfolge: [Länge, Breite].
    let koordinate = holen(d, &["location", "coordinate"])
        .and_then(Value::as_array)
        .filter(|k| k.len() >= 2)
        .and_then(|k| Wgs84::neu(wert_zahl(&k[1])?, wert_zahl(&k[0])?));

    let mut zusaetze = Vec::new();
    if nachricht.is_empty() {
        // keyword_description ist dann schon die Meldung.
    } else {
        zusaetze.extend(zusatz(
            "Stichwortbeschreibung",
            t(&["keyword_description"], ZUSATZ_WERT_MAX),
        ));
    }
    zusaetze.extend(zusatz(
        "Stichwort Zusatz",
        t(&["keyword_misc"], ZUSATZ_WERT_MAX),
    ));
    zusaetze.extend(zusatz(
        "Objekt",
        t(&["location", "building"], ZUSATZ_WERT_MAX),
    ));
    zusaetze.extend(zusatz(
        "Kreuzung",
        t(&["location", "crossing"], ZUSATZ_WERT_MAX),
    ));
    zusaetze.extend(zusatz(
        "Ortszusatz",
        t(&["location", "additional"], ZUSATZ_WERT_MAX),
    ));
    if let Some(Value::Object(custom)) = d.get("custom") {
        for (name, wert) in custom {
            zusaetze.extend(zusatz(name, wert_text(wert)));
        }
    }

    let mut einsatzmittel: Vec<Einsatzmittel> = Vec::new();
    for v in als_liste(d.get("vehicles")) {
        let f = |name: &str| text_bei(v, &[name], EINSATZMITTEL_FELD_MAX);
        einsatzmittel.push(Einsatzmittel {
            funkrufname: f("radioName").or_else(|| f("name")),
            ..Einsatzmittel::default()
        });
    }
    for u in als_liste(d.get("units")) {
        einsatzmittel.push(Einsatzmittel {
            ric: text_bei(u, &["address"], EINSATZMITTEL_FELD_MAX),
            ..Einsatzmittel::default()
        });
    }
    einsatzmittel.retain(|e| *e != Einsatzmittel::default());
    einsatzmittel.truncate(EINSATZMITTEL_MAX);

    Some(Alarm {
        external_id,
        art,
        stichwort: t(&["keyword"], STICHWORT_MAX),
        meldung,
        ort,
        koordinate,
        alarmiert_at: wurzel.get("timestamp").and_then(zeitpunkt),
        meldender_name: t(&["caller", "name"], NAME_MAX),
        meldender_telefon: t(&["caller", "contact"], TELEFON_MAX),
        einsatzmittel: (!einsatzmittel.is_empty()).then_some(einsatzmittel),
        zusatz: (!zusaetze.is_empty()).then(|| zusaetze.into_iter().take(ZUSATZ_MAX).collect()),
        ..Alarm::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn eingang<'a>(abfrage: &'a str, typ: Option<&'a str>, body: &'a str) -> Eingang<'a> {
        Eingang {
            abfrage,
            inhaltstyp: typ,
            body,
        }
    }

    #[test]
    fn boswatch_aus_der_url_vorlage() {
        let katalog = vec!["B 2".to_string(), "B 21".to_string(), "RD 1".to_string()];
        let a = deuten(
            Profil::Boswatch,
            &eingang(
                "ric=1234567&subric=a&text=B%2021%20Wohnungsbrand%20Hauptstr.",
                None,
                "",
            ),
            &katalog,
        )
        .unwrap();
        assert_eq!(a.stichwort.as_deref(), Some("B 21"), "das längste passende");
        assert_eq!(a.meldung.as_deref(), Some("B 21 Wohnungsbrand Hauptstr."));
        assert_eq!(
            a.einsatzmittel.unwrap()[0].ric.as_deref(),
            Some("1234567-a")
        );
        assert_eq!(a.external_id, None);
    }

    #[test]
    fn boswatch_ohne_text_ist_ungedeutet() {
        assert!(deuten(Profil::Boswatch, &eingang("ric=1234567", None, ""), &[]).is_none());
        // Text ohne Katalogtreffer: Meldung ohne Stichwort.
        let a = deuten(
            Profil::Boswatch,
            &eingang("msg=Probe", None, ""),
            &["B 2".into()],
        )
        .unwrap();
        assert_eq!((a.stichwort, a.meldung.as_deref()), (None, Some("Probe")));
        // „B 2“ trifft nicht „B 21“, „B 2x“ aber auch nicht.
        assert_eq!(stichwort_am_anfang("B 2x", &["B 2".into()]), None);
        assert_eq!(
            stichwort_am_anfang("b 2: Brand", &["B 2".into()]).as_deref(),
            Some("B 2")
        );
    }

    const FIREBOARD_XML: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<fireboardOperation version="1.0.3" test="true">
  <uniqueId>1FA3411EAB213194334CED</uniqueId>
  <externalId>SY-2FG47HX</externalId>
  <source>Alamos v2.1</source>
  <basicData>
    <externalNumber>OF120131</externalNumber>
    <keyword>F1</keyword>
    <announcement>Wohnungsbrand</announcement>
    <location>Musterstadt, Hauptstraße 1</location>
    <location_name>Betroffene Person</location_name>
    <location_info>2. OG, Hinterhof</location_info>
    <geo_location type="gk"><easting>3601603.680</easting><northing>5671080.682</northing></geo_location>
    <reporter_name>Anrufer</reporter_name>
    <reporter_phone>0123 456</reporter_phone>
    <timestampStarted><long>1624284362000</long></timestampStarted>
    <situation>Notruf über Anwohner, brennt 2.OG</situation>
  </basicData>
  <customData>
    <data label="Hydrant" type="text"><![CDATA[vor dem Haus & links]]></data>
    <data label="Zugang" type="text"><![CDATA[Hof]]></data>
  </customData>
  <resources>
    <resource><callsign>Florian Musterstadt 1/44-1</callsign><issi>1234</issi></resource>
  </resources>
</fireboardOperation>"#;

    #[test]
    fn fireboard_xml() {
        let a = deuten(
            Profil::Fireboard,
            &eingang("", Some("application/xml"), FIREBOARD_XML),
            &[],
        )
        .unwrap();
        assert_eq!(a.external_id.as_deref(), Some("1FA3411EAB213194334CED"));
        assert!(a.is_test);
        assert_eq!(a.einsatznummer.as_deref(), Some("OF120131"));
        assert_eq!(a.stichwort.as_deref(), Some("F1"));
        assert_eq!(a.meldung.as_deref(), Some("Wohnungsbrand"));
        assert_eq!(
            a.meldebild.as_deref(),
            Some("Notruf über Anwohner, brennt 2.OG")
        );
        assert_eq!(a.ort.text.as_deref(), Some("Musterstadt, Hauptstraße 1"));
        assert!((a.koordinate.unwrap().lat - 51.1657).abs() < 0.001);
        assert_eq!(a.alarmiert_at.as_deref(), Some("2021-06-21 14:06:02"));
        assert_eq!(a.meldender_name.as_deref(), Some("Anrufer"));
        let zusatz = a.zusatz.unwrap();
        assert!(zusatz.contains(&Zusatz {
            bezeichnung: "Hydrant".into(),
            wert: "vor dem Haus & links".into()
        }));
        assert!(zusatz.iter().any(|z| z.wert == "2. OG, Hinterhof"));
        assert!(
            !format!("{zusatz:?}").contains("Betroffene"),
            "location_name wird nicht übernommen"
        );
        let em = a.einsatzmittel.unwrap();
        assert_eq!(
            em[0].funkrufname.as_deref(),
            Some("Florian Musterstadt 1/44-1")
        );
    }

    #[test]
    fn fireboard_json() {
        let body = json!({"version": "1.0.3", "test": false, "uniqueId": "8FA3",
            "basicData": {"externalNumber": "OF120131", "keyword": "F2",
              "announcement": "Wohnungsbrand", "location": "Musterstadt",
              "geo_location": {"type": "utm", "zone": "32U", "easting": 601487, "northing": 5669252},
              "timestampStarted": 1719575800, "situation": "Notruf"},
            "resources": [{"callsign": "RK 1"}, {"name": "RTW"}]})
        .to_string();
        let a = deuten(
            Profil::Fireboard,
            &eingang("", Some("application/json"), &body),
            &[],
        )
        .unwrap();
        assert_eq!(a.external_id.as_deref(), Some("8FA3"));
        assert!(!a.is_test);
        assert_eq!(a.alarmiert_at.as_deref(), Some("2024-06-28 11:56:40"));
        assert!((a.koordinate.unwrap().lon - 10.4515).abs() < 0.001);
        assert_eq!(a.einsatzmittel.unwrap().len(), 2);
    }

    #[test]
    fn fireboard_gk_ohne_kennziffer_und_ohne_koordinate() {
        let body = json!({"uniqueId": "X", "basicData": {"keyword": "F2",
            "geo_location": {"type": "gk", "zone": "32U", "easting": 601487, "northing": 5669252}}})
        .to_string();
        let a = deuten(Profil::Fireboard, &eingang("", None, &body), &[]).unwrap();
        assert_eq!(a.koordinate, None);
        let xml = "<fireboardOperation><basicData><keyword>F2</keyword>\
                   <geo_location auto=\"false\" /></basicData></fireboardOperation>";
        let a = deuten(Profil::Fireboard, &eingang("", None, xml), &[]).unwrap();
        assert_eq!((a.koordinate, a.external_id), (None, None));
    }

    #[test]
    fn xml_mit_dtd_oder_fremder_entity_ist_unlesbar() {
        assert!(xml_als_json("<!DOCTYPE x [<!ENTITY a \"b\">]><x>&a;</x>").is_none());
        assert!(xml_als_json("<x>&a;</x>").is_none());
        assert!(xml_als_json("<x><y></x>").is_none());
        assert_eq!(
            xml_als_json("<x a=\"1\">t</x>").unwrap(),
            json!({"x": {"a": "1", "#text": "t"}})
        );
    }

    fn fe2_alarm() -> Value {
        json!({"type": "ALARM", "timestamp": "2026-12-24T09:00:00+01:00", "sender": "FE2",
            "authorization": "geheim",
            "data": {"externalId": "E-77", "keyword": "THL 1", "keyword_description": "Hilfeleistung klein",
              "message": ["Baum auf Straße", "Fahrbahn blockiert"],
              "location": {"coordinate": [9.3, 52.1], "street": "Hauptstraße", "house": "4",
                           "postalCode": "12345", "city": "Musterstadt", "building": "Schule"},
              "caller": {"name": "Anrufer", "contact": "0123"},
              "patient": [{"name": "Betroffene Person"}],
              "units": [{"address": "1234567"}],
              "vehicles": [{"radioName": "Florian Musterstadt 1/44-1", "name": "HLF"}],
              "custom": {"Hinweis": "Zufahrt über Hof"}}})
    }

    #[test]
    fn fe2_alarm_und_close() {
        let body = fe2_alarm().to_string();
        let a = deuten(
            Profil::Fe2,
            &eingang("", Some("application/json"), &body),
            &[],
        )
        .unwrap();
        assert_eq!(a.external_id.as_deref(), Some("E-77"));
        assert_eq!(a.stichwort.as_deref(), Some("THL 1"));
        assert_eq!(
            a.meldung.as_deref(),
            Some("Baum auf Straße\nFahrbahn blockiert")
        );
        assert_eq!(
            a.ort.zeile().as_deref(),
            Some("Hauptstraße 4, 12345 Musterstadt")
        );
        assert_eq!(a.koordinate, Wgs84::neu(52.1, 9.3));
        assert_eq!(a.alarmiert_at.as_deref(), Some("2026-12-24 08:00:00"));
        assert_eq!(a.einsatzmittel.as_ref().unwrap().len(), 2);
        assert!(
            !format!("{a:?}").contains("Betroffene"),
            "patient wird nicht übernommen"
        );
        assert!(a.zusatz.unwrap().iter().any(|z| z.bezeichnung == "Hinweis"));

        let close = json!({"type": "CLOSE", "data": {"externalId": "E-77"}}).to_string();
        let a = deuten(Profil::Fe2, &eingang("", None, &close), &[]).unwrap();
        assert_eq!(
            (a.art, a.external_id.as_deref()),
            (AlarmArt::Abschluss, Some("E-77"))
        );
        let status = json!({"type": "STATUS", "data": {}}).to_string();
        assert!(deuten(Profil::Fe2, &eingang("", None, &status), &[]).is_none());
    }

    #[test]
    fn fe2_geheimnis_faellt_aus_den_rohdaten() {
        let body = fe2_alarm().to_string();
        let ohne = ohne_geheimnis(Profil::Fe2, &body).unwrap();
        assert!(!ohne.contains("geheim") && ohne.contains("\"***\""));
        assert_eq!(ohne_geheimnis(Profil::Fe2, &ohne), None);
        assert_eq!(ohne_geheimnis(Profil::Normalform, &body), None);
        assert_eq!(ohne_geheimnis(Profil::Fe2, "kein json"), None);
    }

    #[test]
    fn normalform_json_und_flach() {
        let body = json!({"external_id": "N1", "stichwort": "RD 2"}).to_string();
        let a = deuten(
            Profil::Normalform,
            &eingang("", Some("application/json"), &body),
            &[],
        )
        .unwrap();
        assert_eq!(a.external_id.as_deref(), Some("N1"));
        let a = deuten(
            Profil::Normalform,
            &eingang(
                "meldung=Brand",
                Some("application/x-www-form-urlencoded"),
                "stichwort=B%202",
            ),
            &[],
        )
        .unwrap();
        assert_eq!(
            (a.stichwort.as_deref(), a.meldung.as_deref()),
            (Some("B 2"), Some("Brand"))
        );
        assert!(deuten(Profil::Normalform, &eingang("x=1", None, ""), &[]).is_none());
    }
}
