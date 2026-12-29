//! Dateiformat des Drehbuchs, Version 1 (LLH-2716, Entwurf
//! `docs/superpowers/specs/2026-12-28-ddnwvlyz-uebung-drehbuch-design.md`).
//!
//! Datei, Speicher (`uebung_drehbuch.inhalt`) und Verteilung an den ELW tragen dasselbe Dokument.
//! [`einlesen`] prüft und bringt es in die **kanonische Form**: Texte getrimmt, leere optionale
//! Felder weg, Einlagen nach Übungszeit (bei Gleichstand in Eingabereihenfolge), erwartete
//! Reaktionen entdoppelt in fester Reihenfolge. [`Drehbuch::datei`] schreibt es immer gleich aus;
//! Auslesen → Einlesen → Auslesen ist darum bytegleich, auch in einer anderen Organisation.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;

use crate::error::AppError;
use crate::wire_enum::wire_enum;

/// Formatkennung in jeder Datei.
pub const FORMAT: &str = "lifeline-hub/drehbuch";
/// Höchste Version, die dieser Server liest und die er schreibt.
pub const VERSION: u32 = 1;

pub const TITEL_MAX: usize = 120;
pub const BESCHREIBUNG_MAX: usize = 2_000;
pub const ROLLEN_MAX: usize = 30;
pub const ROLLE_MAX: usize = 40;
pub const VORSCHLAG_MAX: usize = 120;
pub const EINLAGEN_MAX: usize = 500;
pub const WORTLAUT_MAX: usize = 2_000;
pub const EMPFAENGER_MAX: usize = 120;
pub const ABSENDER_MAX: usize = 120;
pub const NOTIZ_MAX: usize = 1_000;
/// Größe der Werte des Ablaufmodells je Rolle, als JSON in Bytes.
pub const MODELL_MAX_BYTES: usize = 8 * 1024;
/// Größte Datei in Bytes.
pub const DATEI_MAX_BYTES: usize = 1024 * 1024;
/// Späteste Übungszeit einer Einlage: die Grenze der Übungsuhr (30 Tage).
pub const ZEIT_MAX_MS: i64 = 30 * 24 * 60 * 60 * 1000;
/// Größter Startwert: in JSON-Zahlen (Double) noch genau darstellbar.
pub const STARTWERT_MAX: u64 = (1 << 53) - 1;

wire_enum! {
    /// Art einer Stelle der Besetzung (LLH-2716): die ersten gespielten Stellen des Epics. UHS und
    /// Einheit werden beim Vorbereiten einer Stelle des Einsatzes zugeordnet, die Leitstelle nicht.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
    pub enum Rollenart {
        Uhs => "uhs",
        Einheit => "einheit",
        Leitstelle => "leitstelle",
    }
}

wire_enum! {
    /// Weg einer Einlage (LLH-2716).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
    pub enum Einlageweg {
        Funk => "funk",
        Telefon => "telefon",
        Melder => "melder",
        Fax => "fax",
        Digital => "digital",
    }
}

wire_enum! {
    /// Erwartete Reaktion der Übenden auf eine Einlage (LLH-2716); Teil 10 prüft sie.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, ToSchema)]
    pub enum Reaktion {
        Etb => "etb",
        Meldung => "meldung",
        Auftrag => "auftrag",
        Nachforderung => "nachforderung",
        Lagekarte => "lagekarte",
    }
}

/// Ein Drehbuch, Dateiformat Version 1. Feldreihenfolge = Reihenfolge in der Datei.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Drehbuch {
    /// Immer [`FORMAT`].
    pub format: String,
    /// Immer [`VERSION`].
    pub version: u32,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Startwert für den Zufall der gespielten Stellen; fehlt er, setzt das Speichern einen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seed: Option<u64>,
    /// Fehlt sie in einer Datei, ist sie leer; ausgegeben wird sie immer.
    #[serde(default)]
    #[schema(required)]
    pub cast: Vec<Rolle>,
    #[serde(default)]
    #[schema(required)]
    pub injects: Vec<Einlage>,
}

/// Eine Rolle der Besetzung.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Rolle {
    /// Name im Drehbuch („UHS 1“), eindeutig im Drehbuch.
    pub role: String,
    pub kind: Rollenart,
    /// Name der Stelle, die beim Zuordnen vorgeschlagen wird.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub suggest: Option<String>,
    /// Werte des Ablaufmodells; dieser Teil trägt sie unverändert (Teile 5–7 legen sie fest).
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    #[schema(value_type = Object)]
    pub model: Map<String, Value>,
}

/// Absender einer Einlage: eine Rolle der Besetzung oder ein freier Name ohne Stelle.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct EinlageAbsender {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

/// Eine Einlage.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Einlage {
    /// Übungszeit in Millisekunden ab Start.
    pub at_ms: i64,
    pub channel: Einlageweg,
    pub from: EinlageAbsender,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    pub text: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub expect: Vec<Reaktion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expect_note: Option<String>,
    /// Regie-Notiz, nie für Übende.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

fn fehler(m: impl Into<String>) -> AppError {
    AppError::UnprocessableEntity(m.into())
}

fn zeichen(s: &str) -> usize {
    s.chars().count()
}

fn pflicht(s: &str, feld: &str, max: usize) -> Result<String, AppError> {
    let t = s.trim();
    if t.is_empty() {
        return Err(fehler(format!("{feld} fehlt")));
    }
    if zeichen(t) > max {
        return Err(fehler(format!("{feld}: höchstens {max} Zeichen")));
    }
    Ok(t.to_string())
}

fn optional(s: Option<String>, feld: &str, max: usize) -> Result<Option<String>, AppError> {
    match s.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        None => Ok(None),
        Some(t) if zeichen(t) > max => Err(fehler(format!("{feld}: höchstens {max} Zeichen"))),
        Some(t) => Ok(Some(t.to_string())),
    }
}

impl Drehbuch {
    /// Prüft das Dokument und bringt es in die kanonische Form (siehe Moduldoku). Fehlt der
    /// Startwert, bleibt er `None`; das Speichern setzt ihn.
    pub fn normalisiert(self) -> Result<Drehbuch, AppError> {
        if self.format != FORMAT {
            return Err(fehler(format!(
                "Keine Drehbuch-Datei (Formatkennung „{FORMAT}“ fehlt)"
            )));
        }
        if self.version == 0 || self.version > VERSION {
            return Err(fehler(format!(
                "Drehbuch-Version {} kennt dieser Server noch nicht",
                self.version
            )));
        }
        let title = pflicht(&self.title, "Titel", TITEL_MAX)?;
        let description = optional(self.description, "Beschreibung", BESCHREIBUNG_MAX)?;
        if let Some(seed) = self.seed {
            if seed > STARTWERT_MAX {
                return Err(fehler(format!("Startwert: höchstens {STARTWERT_MAX}")));
            }
        }

        if self.cast.len() > ROLLEN_MAX {
            return Err(fehler(format!("Höchstens {ROLLEN_MAX} Rollen je Drehbuch")));
        }
        let mut cast = Vec::with_capacity(self.cast.len());
        for r in self.cast {
            let role = pflicht(&r.role, "Rolle", ROLLE_MAX)?;
            if cast
                .iter()
                .any(|c: &Rolle| c.role.to_lowercase() == role.to_lowercase())
            {
                return Err(fehler(format!(
                    "Rolle „{role}“ steht doppelt in der Besetzung"
                )));
            }
            let suggest = optional(
                r.suggest,
                &format!("Vorschlag der Rolle „{role}“"),
                VORSCHLAG_MAX,
            )?;
            let groesse = serde_json::to_vec(&r.model)
                .map(|v| v.len())
                .unwrap_or(usize::MAX);
            if groesse > MODELL_MAX_BYTES {
                return Err(fehler(format!(
                    "Werte des Ablaufmodells der Rolle „{role}“: höchstens {} KB",
                    MODELL_MAX_BYTES / 1024
                )));
            }
            cast.push(Rolle {
                role,
                kind: r.kind,
                suggest,
                model: r.model,
            });
        }

        if self.injects.len() > EINLAGEN_MAX {
            return Err(fehler(format!(
                "Höchstens {EINLAGEN_MAX} Einlagen je Drehbuch"
            )));
        }
        let mut injects = Vec::with_capacity(self.injects.len());
        for (i, e) in self.injects.into_iter().enumerate() {
            let nr = i + 1;
            if !(0..=ZEIT_MAX_MS).contains(&e.at_ms) {
                return Err(fehler(format!(
                    "Einlage {nr}: Übungszeit zwischen 0 und 30 Tagen"
                )));
            }
            let role = optional(e.from.role, &format!("Einlage {nr}: Absender"), ROLLE_MAX)?;
            let name = optional(
                e.from.name,
                &format!("Einlage {nr}: Absender"),
                ABSENDER_MAX,
            )?;
            let from = match (role, name) {
                (Some(role), None) => {
                    let Some(rolle) = cast
                        .iter()
                        .find(|c| c.role.to_lowercase() == role.to_lowercase())
                    else {
                        return Err(fehler(format!(
                            "Einlage {nr}: Rolle „{role}“ steht nicht in der Besetzung"
                        )));
                    };
                    EinlageAbsender {
                        role: Some(rolle.role.clone()),
                        name: None,
                    }
                }
                (None, Some(name)) => EinlageAbsender {
                    role: None,
                    name: Some(name),
                },
                _ => {
                    return Err(fehler(format!(
                        "Einlage {nr}: Absender ist entweder eine Rolle oder ein Name"
                    )))
                }
            };
            let to = optional(e.to, &format!("Einlage {nr}: Empfänger"), EMPFAENGER_MAX)?;
            let text = pflicht(&e.text, &format!("Einlage {nr}: Wortlaut"), WORTLAUT_MAX)?;
            let mut expect = e.expect;
            expect.sort();
            expect.dedup();
            let expect_note = optional(
                e.expect_note,
                &format!("Einlage {nr}: erwartete Reaktion"),
                NOTIZ_MAX,
            )?;
            let note = optional(e.note, &format!("Einlage {nr}: Regie-Notiz"), NOTIZ_MAX)?;
            injects.push(Einlage {
                at_ms: e.at_ms,
                channel: e.channel,
                from,
                to,
                text,
                expect,
                expect_note,
                note,
            });
        }
        // Stabil: bei gleicher Übungszeit bleibt die Reihenfolge der Eingabe.
        injects.sort_by_key(|e| e.at_ms);

        Ok(Drehbuch {
            format: FORMAT.into(),
            version: VERSION,
            title,
            description,
            seed: self.seed,
            cast,
            injects,
        })
    }

    /// Die Datei zum Auslesen: kanonisch, mit zwei Leerzeichen eingerückt, Zeilenende am Schluss.
    pub fn datei(&self) -> String {
        let mut s = serde_json::to_string_pretty(self).unwrap_or_default();
        s.push('\n');
        s
    }

    /// Die Speicherform (`uebung_drehbuch.inhalt`, Abschrift in der Übung): kanonisch, kompakt.
    pub fn speicherform(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }

    /// Spätestes `at_ms` der Einlagen, 0 ohne Einlagen.
    pub fn dauer_ms(&self) -> i64 {
        self.injects.iter().map(|e| e.at_ms).max().unwrap_or(0)
    }
}

/// Liest eine Datei (oder einen Request-Body) als Drehbuch: Größe, Formatkennung und Version
/// zuerst, damit eine fremde oder neuere Datei eine verständliche Antwort bekommt, dann die Felder.
pub fn einlesen(bytes: &[u8]) -> Result<Drehbuch, AppError> {
    if bytes.len() > DATEI_MAX_BYTES {
        return Err(fehler("Die Drehbuch-Datei ist größer als 1 MB"));
    }
    let wert: Value =
        serde_json::from_slice(bytes).map_err(|_| fehler("Die Datei ist kein gültiges JSON"))?;
    aus_wert(wert)
}

/// Wie [`einlesen`], aus einem schon gelesenen JSON-Wert (Request-Body).
pub fn aus_wert(wert: Value) -> Result<Drehbuch, AppError> {
    let Some(obj) = wert.as_object() else {
        return Err(fehler("Ein Drehbuch ist ein JSON-Objekt"));
    };
    if obj.get("format").and_then(Value::as_str) != Some(FORMAT) {
        return Err(fehler(format!(
            "Keine Drehbuch-Datei (Formatkennung „{FORMAT}“ fehlt)"
        )));
    }
    match obj.get("version").and_then(Value::as_u64) {
        Some(v) if (1..=u64::from(VERSION)).contains(&v) => {}
        Some(v) => {
            return Err(fehler(format!(
                "Drehbuch-Version {v} kennt dieser Server noch nicht"
            )))
        }
        None => return Err(fehler("Die Drehbuch-Version fehlt")),
    }
    let roh: Drehbuch = serde_json::from_value(wert)
        .map_err(|e| fehler(format!("Drehbuch-Datei passt nicht zum Format: {e}")))?;
    roh.normalisiert()
}
