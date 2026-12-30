//! Zeitstellen als Beilage zu Servertexten (LLH-2434, Entwurf LLH-2278 Runde 2): ein Text, den der
//! Server fertig schreibt und speichert (automatische ETB-Einträge), bleibt in der Schreibweise
//! von Einsatz und Organisation ([`crate::zeitdarstellung`], E4). Dazu legt der Server die Stellen
//! seiner Zeiten bei: Anfang und Länge im Text, den Wert und die Rolle. Die Oberfläche setzt dort
//! die Zeit in der wirksamen Schreibweise neu ein, also auch in der Wahl am Gerät
//! (`frontend/src/anzeige/serverText.ts`). Druck, Export, Spiegel und Suche lesen den Text, wie er
//! steht; der Ausgang schreibt die Zeiten eines frisch gerenderten Dokuments in die Schreibweise
//! des Versands um ([`in_schreibweise`], LLH-2435).
//!
//! **Wie die Stellen entstehen:** kein Schreiber zählt sie von Hand. Ein [`Zeitstil`] mit
//! [`Zeitstil::mit_stellen`] umschließt jede Zeit, die er schreibt, mit Marken aus dem privaten
//! Bereich von Unicode ([`ANFANG`], [`TRENNER`], [`ENDE`]); die Senke (`etb::repo`) zieht sie mit
//! [`ziehen`] heraus und speichert Text und Stellen getrennt. Marken erreichen nie die Datenbank,
//! eine Antwort oder einen Ausgang: wer einen markierten Text anderswohin gibt, nimmt vorher
//! [`ohne_marken`]. Der Wächter [`tests::jede_zeit_in_einem_servertext_hat_eine_beilage`] hält fest,
//! welche Dateien Zeiten in Servertexte schreiben.
//!
//! [`Zeitstil`]: crate::zeitdarstellung::Zeitstil
//! [`Zeitstil::mit_stellen`]: crate::zeitdarstellung::Zeitstil::mit_stellen

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Beginn einer markierten Zeit; danach ein Zeichen für die [`Zeitrolle`], der Wert, [`TRENNER`], der
/// sichtbare Text und [`ENDE`].
pub const ANFANG: char = '\u{E000}';
/// Trennt den Wert vom sichtbaren Text einer markierten Zeit.
pub const TRENNER: char = '\u{E001}';
/// Schließt eine markierte Zeit.
pub const ENDE: char = '\u{E002}';

/// Wie die Oberfläche eine Zeitstelle neu schreibt: dieselben Rollen wie
/// `frontend/src/anzeige/zeitDarstellung.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Zeitrolle {
    /// Volle DTG `101430okt26` bzw. `10.10.26 14:30`; der Wert ist ein Zeitpunkt in UTC.
    Zeitpunkt,
    /// Nur die Uhrzeit `1430` bzw. `14:30`, wo der Tag aus dem Text feststeht; der Wert ist ein
    /// Zeitpunkt in UTC.
    Uhrzeit,
    /// Eine Wanduhrzeit ohne Datum (Wechselzeit eines Schichtmodells); der Wert ist `HH:MM`.
    Wanduhr,
}

impl Zeitrolle {
    const fn zeichen(self) -> char {
        match self {
            Zeitrolle::Zeitpunkt => 'p',
            Zeitrolle::Uhrzeit => 'u',
            Zeitrolle::Wanduhr => 'w',
        }
    }

    fn aus_zeichen(c: char) -> Option<Self> {
        match c {
            'p' => Some(Zeitrolle::Zeitpunkt),
            'u' => Some(Zeitrolle::Uhrzeit),
            'w' => Some(Zeitrolle::Wanduhr),
            _ => None,
        }
    }
}

/// Eine Zeit in einem gespeicherten Servertext. `anfang` und `laenge` zählen in UTF-16-Einheiten,
/// so wie JavaScript einen String zählt: die Oberfläche schneidet damit direkt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct Zeitstelle {
    pub anfang: u32,
    pub laenge: u32,
    pub rolle: Zeitrolle,
    /// Bei `zeitpunkt` und `uhrzeit` ein Zeitpunkt in UTC (`YYYY-MM-DD HH:MM:SS`), bei `wanduhr`
    /// die Wanduhrzeit `HH:MM`.
    pub wert: String,
}

/// Umschließt den sichtbaren Text einer Zeit mit Marken (nur über `Zeitstil`).
pub(crate) fn markiere(rolle: Zeitrolle, wert: &str, sichtbar: &str) -> String {
    format!("{ANFANG}{}{wert}{TRENNER}{sichtbar}{ENDE}", rolle.zeichen())
}

/// Ob ein Text Marken trägt.
pub fn hat_marken(text: &str) -> bool {
    text.contains([ANFANG, TRENNER, ENDE])
}

/// Der Text ohne Marken, die Zeiten stehen darin wie geschrieben. Für jede Ausgabe außer der
/// Senke mit Beilage.
pub fn ohne_marken(text: &str) -> String {
    ziehen(text).0
}

/// Der Text ohne Marken, jede markierte Zeit neu geschrieben in Zone und Darstellung von `stil`
/// (LLH-2435): für einen Ausgang in der gewählten Schreibweise. Was der Wert nicht hergibt (eine
/// kaputte Marke, ein unlesbarer Wert), bleibt, wie es geschrieben steht.
pub fn in_schreibweise(text: &str, stil: &crate::zeitdarstellung::Zeitstil) -> String {
    if !hat_marken(text) {
        return text.to_string();
    }
    let stil = crate::zeitdarstellung::Zeitstil::new(stil.zone, stil.darstellung);
    let neu = |rolle: Zeitrolle, wert: &str| -> Option<String> {
        match rolle {
            Zeitrolle::Zeitpunkt => crate::zeit::parse_utc(wert).map(|t| stil.zeitpunkt(t)),
            Zeitrolle::Uhrzeit => crate::zeit::parse_utc(wert).map(|t| stil.uhrzeit(t)),
            Zeitrolle::Wanduhr => crate::uhrzeit::Uhrzeit::parse("wert", wert)
                .ok()
                .map(|u| stil.wanduhr(u)),
        }
    };
    let mut aus = String::with_capacity(text.len());
    let mut zaehler = 0;
    let mut rest = text;
    while let Some(pos) = rest.find(ANFANG) {
        let (vorher, ab) = rest.split_at(pos);
        anhaengen(&mut aus, &mut zaehler, vorher);
        let ab = &ab[ANFANG.len_utf8()..];
        match lies_stelle(ab) {
            Some((rolle, wert, sichtbar, verbraucht)) => {
                match neu(rolle, wert) {
                    Some(t) => aus.push_str(&t),
                    None => anhaengen(&mut aus, &mut zaehler, sichtbar),
                }
                rest = &ab[verbraucht..];
            }
            None => rest = ab,
        }
    }
    anhaengen(&mut aus, &mut zaehler, rest);
    aus
}

/// Zieht die Marken aus einem Text: der lesbare Text und seine Zeitstellen. Ein Text ohne Marken
/// kommt unverändert zurück, mit leerer Liste. Eine kaputte Marke (sollte nie entstehen) fällt
/// still weg, ihr sichtbarer Teil bleibt, eine Stelle gibt es für sie nicht.
pub fn ziehen(text: &str) -> (String, Vec<Zeitstelle>) {
    if !hat_marken(text) {
        return (text.to_string(), Vec::new());
    }
    let mut aus = String::with_capacity(text.len());
    let mut stellen = Vec::new();
    let mut utf16: u32 = 0;
    let mut rest = text;
    while let Some(pos) = rest.find(ANFANG) {
        let (vorher, ab) = rest.split_at(pos);
        anhaengen(&mut aus, &mut utf16, vorher);
        let ab = &ab[ANFANG.len_utf8()..];
        match lies_stelle(ab) {
            Some((rolle, wert, sichtbar, verbraucht)) => {
                let anfang = utf16;
                anhaengen(&mut aus, &mut utf16, sichtbar);
                stellen.push(Zeitstelle {
                    anfang,
                    laenge: utf16 - anfang,
                    rolle,
                    wert: wert.to_string(),
                });
                rest = &ab[verbraucht..];
            }
            None => rest = ab,
        }
    }
    anhaengen(&mut aus, &mut utf16, rest);
    (aus, stellen)
}

/// Hängt `teil` ohne verirrte Marken an und zählt die UTF-16-Einheiten mit.
fn anhaengen(aus: &mut String, utf16: &mut u32, teil: &str) {
    for c in teil
        .chars()
        .filter(|c| ![ANFANG, TRENNER, ENDE].contains(c))
    {
        aus.push(c);
        *utf16 += c.len_utf16() as u32;
    }
}

/// Liest „Zeitrolle Wert TRENNER sichtbar ENDE“ hinter einem [`ANFANG`]; liefert auch die Zahl der
/// verbrauchten Bytes.
fn lies_stelle(ab: &str) -> Option<(Zeitrolle, &str, &str, usize)> {
    let mut zeichen = ab.chars();
    let rolle = Zeitrolle::aus_zeichen(zeichen.next()?)?;
    let nach_rolle = &ab[1..];
    let trenner = nach_rolle.find(TRENNER)?;
    let ende = nach_rolle.find(ENDE)?;
    if ende < trenner || nach_rolle[..ende].contains(ANFANG) {
        return None;
    }
    let wert = &nach_rolle[..trenner];
    let sichtbar = &nach_rolle[trenner + TRENNER.len_utf8()..ende];
    Some((rolle, wert, sichtbar, 1 + ende + ENDE.len_utf8()))
}

/// Die Stellen als Spaltenwert: `NULL` ohne Stellen, sonst JSON.
pub fn als_spalte(stellen: &[Zeitstelle]) -> Option<String> {
    if stellen.is_empty() {
        None
    } else {
        serde_json::to_string(stellen).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::zeitdarstellung::{Zeitdarstellung, Zeitstil};
    use chrono::{TimeZone, Utc};

    fn stil() -> Zeitstil {
        Zeitstil::new(chrono_tz::Europe::Berlin, Zeitdarstellung::Taktisch).mit_stellen()
    }

    #[test]
    fn ohne_marken_bleibt_der_text_wie_er_ist() {
        assert_eq!(
            ziehen("Florian 1 eingetroffen"),
            ("Florian 1 eingetroffen".into(), vec![])
        );
    }

    #[test]
    fn eine_zeit_im_text_hat_ihre_stelle() {
        let t = Utc.with_ymd_and_hms(2026, 12, 3, 14, 11, 0).unwrap();
        let text = format!(
            "Zeitachse: Einheit «Florian 1» eingetroffen {} (nachgetragen)",
            stil().zeitpunkt(t)
        );
        let (aus, stellen) = ziehen(&text);
        assert_eq!(
            aus,
            "Zeitachse: Einheit «Florian 1» eingetroffen 031511dez26 (nachgetragen)"
        );
        assert_eq!(
            stellen,
            vec![Zeitstelle {
                anfang: 44,
                laenge: 11,
                rolle: Zeitrolle::Zeitpunkt,
                wert: "2026-12-03 14:11:00".into(),
            }]
        );
        let zeit: String = aus
            .encode_utf16()
            .skip(44)
            .take(11)
            .map(|u| u as u8 as char)
            .collect();
        assert_eq!(zeit, "031511dez26");
    }

    /// UTF-16 wie JavaScript: ein Zeichen außerhalb der Grundebene zählt doppelt.
    #[test]
    fn stellen_zaehlen_in_utf16() {
        let t = Utc.with_ymd_and_hms(2026, 12, 3, 14, 11, 0).unwrap();
        let text = format!("🚒 ab {}", stil().uhrzeit(t));
        let (aus, stellen) = ziehen(&text);
        assert_eq!(aus, "🚒 ab 1511");
        // „🚒“ zählt zwei Einheiten, dazu „ ab “.
        assert_eq!((stellen[0].anfang, stellen[0].laenge), (6, 4));
        assert_eq!(stellen[0].rolle, Zeitrolle::Uhrzeit);
    }

    #[test]
    fn ein_zeitraum_hat_zwei_stellen() {
        let von = Utc.with_ymd_and_hms(2026, 9, 24, 10, 0, 0).unwrap();
        let bis = Utc.with_ymd_and_hms(2026, 9, 24, 11, 30, 0).unwrap();
        let (aus, stellen) = ziehen(&stil().zeitraum(von, bis));
        assert_eq!(aus, "241200sep26–1330");
        let rollen: Vec<_> = stellen
            .iter()
            .map(|s| (s.anfang, s.laenge, s.rolle))
            .collect();
        assert_eq!(
            rollen,
            vec![(0, 11, Zeitrolle::Zeitpunkt), (12, 4, Zeitrolle::Uhrzeit)]
        );
    }

    #[test]
    fn ohne_beilage_schreibt_der_stil_keine_marken() {
        let t = Utc.with_ymd_and_hms(2026, 12, 3, 14, 11, 0).unwrap();
        let plain = Zeitstil::new(chrono_tz::Europe::Berlin, Zeitdarstellung::Taktisch);
        assert!(!hat_marken(&plain.zeitpunkt(t)));
        assert!(!hat_marken(&plain.zeitraum(t, t)));
    }

    /// LLH-2435: ein markierter Text in der Schreibweise eines Ausgangs. Jede Rolle wird in der
    /// gewählten Darstellung neu geschrieben, der Rest bleibt; eine kaputte Marke bleibt sichtbar
    /// wie geschrieben, ohne Marken.
    #[test]
    fn in_schreibweise_schreibt_jede_zeit_neu() {
        let von = Utc.with_ymd_and_hms(2026, 9, 24, 10, 0, 0).unwrap();
        let bis = Utc.with_ymd_and_hms(2026, 9, 24, 11, 30, 0).unwrap();
        let wechsel = crate::uhrzeit::Uhrzeit::parse("t", "06:00").unwrap();
        let text = format!(
            "Stand {} · Wechsel {} · 🚒 {}",
            stil().zeitraum(von, bis),
            stil().wanduhr(wechsel),
            stil().zeitpunkt(bis)
        );
        let datum = Zeitstil::new(chrono_tz::Europe::Berlin, Zeitdarstellung::DatumUhrzeit);
        assert_eq!(
            in_schreibweise(&text, &datum),
            "Stand 24.09.26 12:00–13:30 · Wechsel 06:00 · 🚒 24.09.26 13:30"
        );
        assert_eq!(in_schreibweise(&text, &stil()), ohne_marken(&text));
        assert!(!hat_marken(&in_schreibweise(&text, &stil())));
        assert_eq!(in_schreibweise("ohne Zeit", &datum), "ohne Zeit");
        assert_eq!(
            in_schreibweise(&format!("a{ANFANG}pkaputt{TRENNER}1430{ENDE}b"), &datum),
            "a1430b"
        );
    }

    #[test]
    fn kaputte_marken_fallen_still_weg() {
        let text = format!("a{ANFANG}x{TRENNER}b{ENDE}c{ENDE}");
        let (aus, stellen) = ziehen(&text);
        assert_eq!(aus, "axbc");
        assert!(stellen.is_empty());
        assert_eq!(
            ohne_marken(&format!("{ANFANG}p2026{TRENNER}1430")),
            "p20261430"
        );
    }

    /// Was in einer Quelldatei auf eine Zeit in einem Servertext deutet (ohne Leerraum gelesen,
    /// damit auch umbrochene Ketten wie `zeitstil_laden(…).await?.zeitpunkt_text(…)` zählen).
    const ZEIT_SCHREIBEN: [&str; 9] = [
        ".zeitpunkt_text(",
        ".zeitraum(",
        ".wanduhr(",
        "wanduhrzeit(",
        "stil.zeitpunkt(",
        "stil.uhrzeit(",
        "?.zeitpunkt(",
        "?.uhrzeit(",
        "uhr.uhrzeit(",
    ];

    /// Dateien, die Zeiten für einen ETB-Text selbst mit `mit_stellen()` markieren.
    const MIT_BEILAGE: [&str; 11] = [
        "abloesung/schichtplan/repo.rs",
        "abloesung/schichtplan/vollzug.rs",
        "auftrag/repo.rs",
        "dokument/eingang/anzeige.rs",
        "einsatz/archiv.rs",
        "einsatz/aufbewahrung_kategorie.rs",
        "einsatz/nachbereitung.rs",
        "einsatz/repo.rs",
        "fernmeldewesen/fassung.rs",
        "geraet/ablauf.rs",
        "nachforderung/repo.rs",
    ];

    /// Bausteine, die einen ETB-Text aus einem übergebenen Stil bauen: der Aufrufer (zweiter
    /// Pfad) markiert.
    const BAUSTEINE: [(&str, &str); 5] = [
        ("zeitachse/repo.rs", "routes/zeitachse.rs"),
        ("lagebesprechung/mod.rs", "lagebesprechung/repo.rs"),
        ("vorlagendokument/mod.rs", "vorlagendokument/repo.rs"),
        ("verpflegung/mod.rs", "verpflegung/repo.rs"),
        ("schichtmodell/mod.rs", "abloesung/repo/vorgabe.rs"),
    ];

    /// Zeiten, die bewusst ohne Beilage bleiben, mit Grund.
    const OHNE_BEILAGE: [(&str, &str); 13] = [
        ("zeitdarstellung.rs", "der Kern selbst"),
        (
            "zeitstellen.rs",
            "schreibt Marken für den Ausgang in dessen Schreibweise um, LLH-2435",
        ),
        (
            "routes/einsatz_schaden.rs",
            "Schäden-CSV: gewählte Schreibweise, LLH-2435",
        ),
        (
            "helferstunden/repo.rs",
            "Helferstunden-CSV: gewählte Schreibweise, LLH-2115",
        ),
        (
            "ausgang/nachricht.rs",
            "Ausgang (Mail, Fax): Schreibweise des Versands, LLH-2435",
        ),
        (
            "ausgang/pdf.rs",
            "Fax-PDF: Schreibweise des Versands, LLH-2435",
        ),
        (
            "abloesung/schichtplan/ausgabe/mappe.rs",
            "Aushang und Mappe: LLH-2435",
        ),
        (
            "abloesung/schichtplan/ausgabe/plan.rs",
            "Aushang und Mappe: LLH-2435",
        ),
        (
            "abloesung/schichtplan/plan_repo.rs",
            "nur Fehlermeldung (422), nie gespeichert",
        ),
        (
            "zeitachse/perioden.rs",
            "nur Fehlermeldung (422), nie gespeichert",
        ),
        (
            "uebernahme/repo.rs",
            "nur Fehlermeldung (409), nie gespeichert",
        ),
        (
            "instanz/spiegel/bruchstelle.rs",
            "Verlaufsnotiz über eine andere Instanz: deren Server schreibt sie",
        ),
        (
            "benachrichtigung/text.rs",
            "entsteht bei jedem Lesen: die Antwort trägt die Stellen selbst",
        ),
    ];

    fn quellen(ordner: &std::path::Path, aus: &mut Vec<std::path::PathBuf>) {
        for e in std::fs::read_dir(ordner).unwrap() {
            let p = e.unwrap().path();
            if p.is_dir() {
                if p.file_name().is_some_and(|n| n != "tests") {
                    quellen(&p, aus);
                }
            } else if p.extension().is_some_and(|x| x == "rs")
                && p.file_name().is_some_and(|n| n != "tests.rs")
            {
                aus.push(p);
            }
        }
    }

    /// Wächter (LLH-2434): jede Quelldatei, die eine Zeit in einen Servertext schreibt, ist
    /// eingeordnet. Wer eine neue hinzufügt, entscheidet: markiert sie für ein ETB-Text
    /// (`mit_stellen()`), ist sie ein Baustein, dessen Aufrufer markiert, oder bleibt sie mit Grund
    /// ohne Beilage. Die Listen halten außerdem, was sie sagen: wer markieren soll, tut es.
    #[test]
    fn jede_zeit_in_einem_servertext_hat_eine_beilage() {
        // Pfade relativ zur Quellwurzel ihres Crates (`src`, `crates/…/src`), wie `crate::`-Pfade.
        let wurzel = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../.."));
        let wurzeln: Vec<std::path::PathBuf> = lifeline_kern::quellwurzeln::liste()
            .iter()
            .map(|w| wurzel.join(w))
            .collect();
        let mut dateien = Vec::new();
        for w in &wurzeln {
            quellen(w, &mut dateien);
        }
        // Ohne Testmodul, wie die Suche unten. Ein geteiltes Modul (Teil in Fach A, Rest darüber,
        // ADR-0204) liegt in zwei Wurzeln; es zählt beides.
        let lies = |rel: &str| {
            let texte: Vec<String> = wurzeln
                .iter()
                .map(|w| w.join(rel))
                .filter(|p| p.exists())
                .map(|p| {
                    let t = std::fs::read_to_string(p).unwrap();
                    t.split("#[cfg(test)]")
                        .next()
                        .unwrap_or_default()
                        .to_string()
                })
                .collect();
            assert!(!texte.is_empty(), "{rel} in keiner Quellwurzel");
            texte.concat()
        };
        let mut gefunden = Vec::new();
        for p in &dateien {
            let text: String = std::fs::read_to_string(p)
                .unwrap()
                .chars()
                .filter(|c| !c.is_whitespace())
                .collect();
            // Nur der Code des Programms: ein Testmodul in derselben Datei schreibt keine
            // Servertexte.
            let text = text.split("#[cfg(test)]mod").next().unwrap_or_default();
            if ZEIT_SCHREIBEN.iter().any(|n| text.contains(n)) {
                let rel = wurzeln
                    .iter()
                    .find_map(|w| p.strip_prefix(w).ok())
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/");
                gefunden.push(rel);
            }
        }
        let bekannt: Vec<&str> = MIT_BEILAGE
            .iter()
            .copied()
            .chain(BAUSTEINE.iter().map(|(d, _)| *d))
            .chain(OHNE_BEILAGE.iter().map(|(d, _)| *d))
            .collect();
        let neu: Vec<&String> = gefunden
            .iter()
            .filter(|d| !bekannt.contains(&d.as_str()))
            .collect();
        assert!(
            neu.is_empty(),
            "Zeit in einem Servertext ohne Einordnung (LLH-2434): {neu:?}. Für ein ETB-Text \
             `Zeitstil::mit_stellen()` nehmen und in MIT_BEILAGE oder BAUSTEINE eintragen, sonst \
             mit Grund in OHNE_BEILAGE."
        );
        for d in MIT_BEILAGE {
            assert!(lies(d).contains("mit_stellen()"), "{d} markiert nicht");
        }
        for (d, aufrufer) in BAUSTEINE {
            assert!(
                lies(aufrufer).contains("mit_stellen()"),
                "{aufrufer} markiert nicht für {d}"
            );
        }
        for d in &bekannt {
            assert!(
                gefunden.iter().any(|g| g == d),
                "{d} schreibt keine Zeit mehr: Eintrag streichen"
            );
        }
    }

    #[test]
    fn spalte_ist_null_ohne_stellen() {
        assert_eq!(als_spalte(&[]), None);
        let s = als_spalte(&[Zeitstelle {
            anfang: 0,
            laenge: 4,
            rolle: Zeitrolle::Wanduhr,
            wert: "06:00".into(),
        }]);
        assert_eq!(
            s.as_deref(),
            Some(r#"[{"anfang":0,"laenge":4,"rolle":"wanduhr","wert":"06:00"}]"#)
        );
    }
}
