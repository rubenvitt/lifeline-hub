//! Profil „Freitext“ (LLH-1195): eine Depesche als Schlüssel-Wert-Zeilen, wie viele Leitstellen
//! sie per Mail schicken.
//!
//! ```text
//! Einsatznummer: 2026-123456
//! Stichwort:     B 2
//! Straße:        Hauptstraße 5
//! Sachverhalt:   Rauch aus Dachstuhl,
//!                Personen noch im Gebäude
//! ```
//!
//! Eine Zeile beginnt mit einer **Bezeichnung** (Groß- und Kleinschreibung egal), dann `:`, `=`,
//! ein Tabulator oder zwei Leerzeichen, dann der Wert. Bei Meldung und Meldebild gehören
//! Folgezeilen zum Wert, bis eine Leerzeile, eine Bezeichnung (auch eine unbekannte wie
//! „Ortsteil:“) oder die Signatur (`-- `) kommt. Je Feld gilt der erste Wert.
//! Die Bezeichnungen je Feld stellt die Anbindung ein ([`Bezeichnungen::aus`]); ohne Einstellung
//! gelten die [`FELDER`]-Vorgaben. Das Ergebnis geht als flache Felder durch
//! [`normalform::aus_feldern`], damit Kürzen und Prüfen dieselben sind wie beim Einwurf.

use chrono::{NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Utc};
use chrono_tz::Tz;
use serde_json::{Map, Value};

use super::normalform;
use super::Alarm;

/// Ein Feld, das das Profil kennt: Name der Einstellung, Feld der Normalform und Vorgaben.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FreitextFeld {
    /// Name der Einstellung an der Anbindung (`freitext_<name>`).
    pub einstellung: &'static str,
    /// Bezeichnung des Felds für die Verwaltung.
    pub bezeichnung: &'static str,
    pub art: FeldArt,
    /// Vorgabe der Bezeichnungen, `;`-getrennt.
    pub vorgabe: &'static str,
}

/// Wohin ein erkannter Wert geht.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FeldArt {
    Einsatznummer,
    Stichwort,
    Meldebild,
    Meldung,
    Einsatzort,
    Strasse,
    Hausnummer,
    Plz,
    Gemeinde,
    Koordinaten,
    Alarmzeit,
    Mitteiler,
    Rueckruf,
}

impl FeldArt {
    /// Läuft der Wert über mehrere Zeilen (bis zur Leerzeile oder nächsten Bezeichnung)? Nur
    /// bei Text wie dem Sachverhalt; Kennungen, Nummern und Zeiten stehen in einer Zeile.
    pub fn is_mehrzeilig(self) -> bool {
        matches!(self, FeldArt::Meldung | FeldArt::Meldebild)
    }
}

/// Die Felder des Profils mit ihren Vorgaben. Die Reihenfolge ist die der Verwaltung.
pub const FELDER: &[FreitextFeld] = &[
    FreitextFeld {
        einstellung: "freitext_einsatznummer",
        bezeichnung: "Bezeichnung Einsatznummer",
        art: FeldArt::Einsatznummer,
        vorgabe: "Einsatznummer;Einsatz-Nr.;Einsatz-Nr;Einsatznr.;Einsatznr;ENR",
    },
    FreitextFeld {
        einstellung: "freitext_stichwort",
        bezeichnung: "Bezeichnung Stichwort",
        art: FeldArt::Stichwort,
        vorgabe: "Stichwort;Einsatzstichwort;Alarmstichwort",
    },
    FreitextFeld {
        einstellung: "freitext_meldebild",
        bezeichnung: "Bezeichnung Meldebild",
        art: FeldArt::Meldebild,
        vorgabe: "Meldebild;Schlagwort",
    },
    FreitextFeld {
        einstellung: "freitext_meldung",
        bezeichnung: "Bezeichnung Meldung",
        art: FeldArt::Meldung,
        vorgabe: "Sachverhalt;Meldung;Bemerkung;Bemerkungen;Hinweis;Info",
    },
    FreitextFeld {
        einstellung: "freitext_einsatzort",
        bezeichnung: "Bezeichnung Einsatzort",
        art: FeldArt::Einsatzort,
        vorgabe: "Einsatzort;Adresse",
    },
    FreitextFeld {
        einstellung: "freitext_strasse",
        bezeichnung: "Bezeichnung Straße",
        art: FeldArt::Strasse,
        vorgabe: "Straße;Strasse",
    },
    FreitextFeld {
        einstellung: "freitext_hausnummer",
        bezeichnung: "Bezeichnung Hausnummer",
        art: FeldArt::Hausnummer,
        vorgabe: "Hausnummer;Hausnr.;Haus-Nr.;Hausnr",
    },
    FreitextFeld {
        einstellung: "freitext_plz",
        bezeichnung: "Bezeichnung PLZ",
        art: FeldArt::Plz,
        vorgabe: "PLZ;Postleitzahl",
    },
    FreitextFeld {
        einstellung: "freitext_gemeinde",
        bezeichnung: "Bezeichnung Ort",
        art: FeldArt::Gemeinde,
        vorgabe: "Ort;Gemeinde;Stadt",
    },
    FreitextFeld {
        einstellung: "freitext_koordinaten",
        bezeichnung: "Bezeichnung Koordinaten",
        art: FeldArt::Koordinaten,
        vorgabe: "Koordinaten;Koordinate;GPS;Position",
    },
    FreitextFeld {
        einstellung: "freitext_alarmzeit",
        bezeichnung: "Bezeichnung Alarmzeit",
        art: FeldArt::Alarmzeit,
        vorgabe: "Alarmzeit;Alarmierungszeit;Alarmierung;Einsatzbeginn",
    },
    FreitextFeld {
        einstellung: "freitext_mitteiler",
        bezeichnung: "Bezeichnung Mitteiler",
        art: FeldArt::Mitteiler,
        vorgabe: "Mitteiler;Meldender;Melder;Anrufer",
    },
    FreitextFeld {
        einstellung: "freitext_rueckruf",
        bezeichnung: "Bezeichnung Rückruf",
        art: FeldArt::Rueckruf,
        vorgabe: "Rückruf;Rückrufnummer;Telefon",
    },
];

/// Höchstzahl der Bezeichnungen je Feld.
pub const BEZEICHNUNGEN_JE_FELD_MAX: usize = 20;

/// Höchstlänge eines Textes, den das Profil liest (Zeichen); der Rest bleibt ungelesen.
pub const TEXT_MAX: usize = 64 * 1024;

/// Die Bezeichnungen je Feld, wie die Anbindung sie einstellt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bezeichnungen {
    /// Je Feld die Bezeichnungen in Kleinbuchstaben, längste zuerst.
    felder: Vec<(FeldArt, Vec<String>)>,
}

impl Default for Bezeichnungen {
    fn default() -> Self {
        Bezeichnungen::aus(&Map::new())
    }
}

/// Zerlegt eine Liste wie „Stichwort; Einsatzstichwort“: getrimmt, ohne Leeres, ohne den
/// Doppelpunkt am Ende (wer „Stichwort:“ einträgt, meint „Stichwort“).
pub fn zerlege(liste: &str) -> Vec<String> {
    liste
        .split(';')
        .map(|t| t.trim().trim_end_matches([':', '=']).trim())
        .filter(|t| !t.is_empty())
        .map(str::to_string)
        .collect()
}

impl Bezeichnungen {
    /// Aus den Einstellungen einer Anbindung; ein fehlendes oder leeres Feld nimmt die Vorgabe.
    pub fn aus(einstellungen: &Map<String, Value>) -> Self {
        let felder = FELDER
            .iter()
            .map(|f| {
                let eigene = einstellungen
                    .get(f.einstellung)
                    .and_then(Value::as_str)
                    .map(zerlege)
                    .filter(|l| !l.is_empty());
                let mut liste: Vec<String> = eigene
                    .unwrap_or_else(|| zerlege(f.vorgabe))
                    .into_iter()
                    .take(BEZEICHNUNGEN_JE_FELD_MAX)
                    .map(|t| t.to_lowercase())
                    .collect();
                liste.sort_by_key(|b| std::cmp::Reverse(b.chars().count()));
                (f.art, liste)
            })
            .collect();
        Bezeichnungen { felder }
    }

    /// Die Bezeichnung am Anfang einer Zeile und der Wert dahinter: die längste passende über
    /// alle Felder, damit „Einsatzort“ nicht als „Ort“ gelesen wird.
    fn erkenne<'z>(&self, zeile: &'z str) -> Option<(FeldArt, &'z str)> {
        let klein = zeile.to_lowercase();
        let mut treffer: Option<(FeldArt, usize, &'z str)> = None;
        for (art, liste) in &self.felder {
            for b in liste {
                let laenge = b.chars().count();
                if treffer.is_some_and(|(_, l, _)| l >= laenge) {
                    continue;
                }
                if !klein.starts_with(b.as_str()) {
                    continue;
                }
                // Die Byteposition im Original: gleiche Zeichenzahl, Kleinschreibung kann die
                // Bytelänge ändern.
                let pos = zeile
                    .char_indices()
                    .nth(laenge)
                    .map_or(zeile.len(), |(p, _)| p);
                if let Some(wert) = trenner(&zeile[pos..]) {
                    treffer = Some((*art, laenge, wert));
                }
            }
        }
        treffer.map(|(art, _, wert)| (art, wert))
    }
}

/// Nach der Bezeichnung: `:` oder `=` (mit beliebigem Abstand), ein Tabulator oder zwei
/// Leerzeichen. Liefert den Wert dahinter (getrimmt), sonst `None` (die Bezeichnung war nur der
/// Anfang eines längeren Worts).
fn trenner(rest: &str) -> Option<&str> {
    let ohne = rest.trim_start_matches([' ', '\t']);
    if let Some(wert) = ohne.strip_prefix([':', '=']) {
        return Some(wert.trim());
    }
    let abstand = &rest[..rest.len() - ohne.len()];
    let traegt = abstand.contains('\t') || abstand.chars().filter(|c| *c == ' ').count() >= 2;
    (traegt && !ohne.is_empty()).then(|| ohne.trim())
}

/// Liest die Schlüssel-Wert-Zeilen eines Textes: je Feld der erste Wert, mehrzeilig bis zur
/// Leerzeile, nächsten Bezeichnung oder Signatur.
pub fn felder_lesen(text: &str, bezeichnungen: &Bezeichnungen) -> Vec<(FeldArt, String)> {
    let text: String = text.chars().take(TEXT_MAX).collect();
    let mut gelesen: Vec<(FeldArt, String)> = Vec::new();
    // Das Feld, dessen Wert gerade läuft, und ob es schon belegt war (dann wird nur übersprungen).
    let mut offen: Option<(FeldArt, bool)> = None;
    for zeile in text.lines() {
        let zeile = zeile.trim_end_matches('\r');
        if zeile == "-- " || zeile == "--" {
            break;
        }
        let bereinigt = zeile.trim_start_matches(['>', ' ', '\t', '*']).trim_end();
        if bereinigt.is_empty() {
            offen = None;
            continue;
        }
        if let Some((art, wert)) = bezeichnungen.erkenne(bereinigt) {
            let schon = gelesen.iter().any(|(a, _)| *a == art);
            if !schon {
                gelesen.push((art, wert.to_string()));
            }
            offen = Some((art, schon || !art.is_mehrzeilig()));
            continue;
        }
        if is_fremde_bezeichnung(bereinigt) {
            // „Ortsteil: Nord“: eine Zeile mit einer Bezeichnung, die das Profil nicht kennt,
            // beendet den laufenden Wert und wird nicht gelesen.
            offen = None;
            continue;
        }
        if let Some((art, false)) = offen {
            if let Some((_, wert)) = gelesen.iter_mut().rev().find(|(a, _)| *a == art) {
                if !wert.is_empty() {
                    wert.push('\n');
                }
                wert.push_str(bereinigt.trim());
            }
        }
    }
    gelesen.retain(|(_, w)| !w.trim().is_empty());
    gelesen
}

/// Sieht die Zeile aus wie „Bezeichnung: Wert“? Kurze Bezeichnung (bis 40 Zeichen, höchstens
/// vier Wörter) und ein Doppelpunkt mit Abstand oder Zeilenende dahinter; „14:05 Uhr“ nicht.
fn is_fremde_bezeichnung(zeile: &str) -> bool {
    let Some((name, rest)) = zeile.split_once(':') else {
        return false;
    };
    let name = name.trim();
    !name.is_empty()
        && name.chars().count() <= 40
        && name.split_whitespace().count() <= 4
        && !name.chars().any(|c| c.is_ascii_digit())
        && (rest.is_empty() || rest.starts_with([' ', '\t']))
}

/// Deutet einen Freitext. `zone`: Zone der Org; Zeiten ohne Versatz gelten dort. `None`, wenn
/// weder Stichwort noch Meldung erkannt sind.
pub fn deuten(text: &str, bezeichnungen: &Bezeichnungen, zone: Tz) -> Option<Alarm> {
    let mut paare: Vec<(String, String)> = Vec::new();
    // Die Hausnummer aus „Straße: Hauptstraße 5“, falls keine eigene kommt.
    let mut nummer_aus_strasse = None;
    for (art, wert) in felder_lesen(text, bezeichnungen) {
        let einzeilig = || wert.split_whitespace().collect::<Vec<_>>().join(" ");
        match art {
            FeldArt::Einsatznummer => {
                paare.push(("einsatznummer".into(), einzeilig()));
                paare.push(("external_id".into(), einzeilig()));
            }
            FeldArt::Stichwort => paare.push(("stichwort".into(), einzeilig())),
            FeldArt::Meldebild => paare.push(("meldebild".into(), wert)),
            FeldArt::Meldung => paare.push(("meldung".into(), wert)),
            FeldArt::Einsatzort => paare.push(("ort".into(), einzeilig())),
            FeldArt::Strasse => {
                let zeile = einzeilig();
                match strasse_mit_nummer(&zeile) {
                    Some((strasse, nummer)) => {
                        paare.push(("strasse".into(), strasse));
                        nummer_aus_strasse = Some(nummer);
                    }
                    None => paare.push(("strasse".into(), zeile)),
                }
            }
            FeldArt::Hausnummer => paare.push(("hausnummer".into(), einzeilig())),
            FeldArt::Plz => paare.push(("plz".into(), einzeilig())),
            FeldArt::Gemeinde => paare.push(("gemeinde".into(), einzeilig())),
            FeldArt::Koordinaten => {
                if let Some((lat, lon)) = koordinaten(&wert) {
                    paare.push(("lat".into(), lat.to_string()));
                    paare.push(("lon".into(), lon.to_string()));
                }
            }
            FeldArt::Alarmzeit => {
                if let Some(t) = zeitpunkt(&einzeilig(), zone) {
                    paare.push(("alarmiert_at".into(), t));
                }
            }
            FeldArt::Mitteiler => paare.push(("meldender".into(), einzeilig())),
            FeldArt::Rueckruf => paare.push(("telefon".into(), einzeilig())),
        }
    }
    if let Some(nummer) = nummer_aus_strasse {
        if !paare.iter().any(|(name, _)| name == "hausnummer") {
            paare.push(("hausnummer".into(), nummer));
        }
    }
    let alarm = normalform::aus_feldern(&paare);
    alarm.is_deutbar().then_some(alarm)
}

/// „Hauptstraße 5a“ → („Hauptstraße“, „5a“): eine Hausnummer am Ende, die mit einer Ziffer
/// beginnt. Ohne sie `None`.
fn strasse_mit_nummer(zeile: &str) -> Option<(String, String)> {
    let (strasse, nummer) = zeile.rsplit_once(' ')?;
    let nummer = nummer.trim();
    let ist_nummer = nummer.chars().next().is_some_and(|c| c.is_ascii_digit())
        && nummer.chars().count() <= 10
        && nummer
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '/'));
    (ist_nummer && !strasse.trim().is_empty())
        .then(|| (strasse.trim().to_string(), nummer.to_string()))
}

/// Zwei Dezimalzahlen als Breite und Länge: „52.3759, 9.7320“, „52,3759; 9,7320“, „52,3759
/// 9,7320“, auch mit „N“/„E“. Unplausibles (außerhalb von WGS 84) → `None`.
pub fn koordinaten(text: &str) -> Option<(f64, f64)> {
    let ohne: String = text
        .chars()
        .map(|c| match c {
            'N' | 'n' | 'E' | 'e' | 'O' | 'o' | '°' => ' ',
            c => c,
        })
        .collect();
    let teile: Vec<String> = if ohne.contains('.') {
        ohne.split([',', ';', ' ', '/', '\t', '\n'])
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_string)
            .collect()
    } else if ohne.contains(';') {
        ohne.split(';')
            .map(|t| t.trim().replace(',', "."))
            .filter(|t| !t.is_empty())
            .collect()
    } else {
        ohne.split_whitespace()
            .map(|t| t.replace(',', "."))
            .collect()
    };
    let [lat, lon] = teile.as_slice() else {
        return None;
    };
    let lat: f64 = lat.parse().ok()?;
    let lon: f64 = lon.parse().ok()?;
    super::koordinate::Wgs84::neu(lat, lon).map(|_| (lat, lon))
}

/// Ein Zeitpunkt, wie Leitstellen ihn schreiben: „24.12.2026 14:05(:33)“, „14:05(:33)
/// 24.12.2026“, ISO mit oder ohne Versatz. Ohne Versatz gilt `zone`. Liefert RFC 3339 in UTC für
/// [`normalform::zeitpunkt`].
pub fn zeitpunkt(text: &str, zone: Tz) -> Option<String> {
    let text = text.trim().trim_end_matches(" Uhr").trim();
    if let Some(t) = normalform::zeitpunkt(&Value::String(text.to_string())) {
        // Mit Versatz oder kanonisch: nur, wenn ein Versatz dabeistand. Kanonisch ohne Versatz
        // wäre UTC, die Leitstelle meint aber Ortszeit; dann unten lokal lesen.
        if has_versatz(text) {
            return Some(t);
        }
    }
    let lokal = lokal_lesen(text)?;
    let t = zone.from_local_datetime(&lokal).earliest()?;
    normalform::zeitpunkt(&Value::String(t.with_timezone(&Utc).to_rfc3339()))
}

fn has_versatz(text: &str) -> bool {
    let Some((_, uhr)) = text.split_once('T').or_else(|| text.split_once(' ')) else {
        return false;
    };
    uhr.ends_with('Z') || uhr.contains('+') || uhr.rfind('-').is_some()
}

fn lokal_lesen(text: &str) -> Option<NaiveDateTime> {
    // `%y` vor `%Y`: „01.07.26“ läse `%Y` als Jahr 26; „24.12.2026“ scheitert an `%y` (Rest).
    const DATUM: &[&str] = &["%d.%m.%y", "%d.%m.%Y", "%Y-%m-%d"];
    const UHR: &[&str] = &["%H:%M:%S", "%H:%M"];
    let teile: Vec<&str> = text
        .split([' ', 'T', ','])
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .collect();
    let [a, b] = teile.as_slice() else {
        return None;
    };
    let datum = |s: &str| {
        DATUM
            .iter()
            .find_map(|f| NaiveDate::parse_from_str(s, f).ok())
    };
    let uhr = |s: &str| {
        UHR.iter()
            .find_map(|f| NaiveTime::parse_from_str(s, f).ok())
    };
    match (datum(a), uhr(b)) {
        (Some(d), Some(u)) => Some(d.and_time(u)),
        _ => Some(datum(b)?.and_time(uhr(a)?)),
    }
}

#[cfg(test)]
mod tests;
