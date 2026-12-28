//! Teil von `routen_support` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use serde::Deserialize;

/// Wire-Name des Lebenszeichens jedes Live-Stroms (LLH-1935, Change `l39v43md-sse-herzschlag`,
/// design.md D2). Wie [`POSITION_EREIGNIS`] ein Kontroll-Ereignis, kein [`LiveEvent`]: ohne
/// `id:`, ohne Modul, ohne Abgleich. Takt und Strom: [`crate::live::strom::mit_heartbeat`]; der
/// Client hört es nur in `frontend/src/live/liveVerbindung.ts`.
pub const HEARTBEAT_EREIGNIS: &str = "heartbeat";

/// Schalter aus der Query (`?entlassene=1`): fehlt, leer, `0` oder `false` = aus, `1` oder
/// `true` = an, alles andere 400 mit dem Namen (LLH-1079).
pub fn parse_flag(wert: Option<&str>, name: &str) -> Result<bool, AppError> {
    match wert.map(str::trim) {
        None | Some("") | Some("0") | Some("false") => Ok(false),
        Some("1") | Some("true") => Ok(true),
        Some(w) => Err(AppError::Validation(format!(
            "{name}: unbekannter Wert '{w}' (erlaubt: 1, 0)"
        ))),
    }
}

/// Trimmt einen optionalen String und macht ihn bei leerem Ergebnis zu `None`
/// (leerer/Whitespace-only-Input zählt als „nicht gesetzt").
pub fn trimme(s: Option<String>) -> Option<String> {
    s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// Getrimmtes Pflichtfeld; leer → 400 „{feld} darf nicht leer sein" (LFH-267: das Feld
/// scheitert für sich, nicht am Zusammenhang).
pub fn pflicht(wert: &str, feld: &str) -> Result<String, AppError> {
    let w = wert.trim();
    if w.is_empty() {
        return Err(AppError::Validation(format!("{feld} darf nicht leer sein")));
    }
    Ok(w.to_string())
}

/// [`pflicht`] für ein PATCH-Feld: ein absentes Feld ist kein Wunsch und bleibt `None`.
pub fn pflicht_tri(wert: Option<&str>, feld: &str) -> Result<Option<String>, AppError> {
    wert.map(|w| pflicht(w, feld)).transpose()
}

/// Grenze eines schon getrimmten Freitexts (LFH-937, `src/AGENTS.md`, „Eingabegrenzen“):
/// mehr als `max` Zeichen (Unicode-Skalarwerte, wie jede Grenze im Backend) → 400
/// „{feld} darf höchstens {max} Zeichen lang sein“. Die Grenze heißt `*_MAX` und steht im Modul,
/// das das Feld besitzt.
pub fn hoechstens(wert: &str, feld: &str, max: usize) -> Result<(), AppError> {
    if wert.chars().count() > max {
        return Err(AppError::Validation(format!(
            "{feld} darf höchstens {max} Zeichen lang sein"
        )));
    }
    Ok(())
}

/// [`pflicht`] mit Grenze: getrimmt, nicht leer, höchstens `max` Zeichen ([`hoechstens`]).
pub fn pflicht_max(wert: &str, feld: &str, max: usize) -> Result<String, AppError> {
    let w = pflicht(wert, feld)?;
    hoechstens(&w, feld, max)?;
    Ok(w)
}

/// [`pflicht_max`] für ein PATCH-Feld: ein absentes Feld bleibt `None`.
pub fn pflicht_max_tri(
    wert: Option<&str>,
    feld: &str,
    max: usize,
) -> Result<Option<String>, AppError> {
    wert.map(|w| pflicht_max(w, feld, max)).transpose()
}

/// [`trimme`] mit Grenze: leer bleibt `None`, sonst höchstens `max` Zeichen ([`hoechstens`]).
pub fn optional_max(
    wert: Option<String>,
    feld: &str,
    max: usize,
) -> Result<Option<String>, AppError> {
    let w = trimme(wert);
    if let Some(w) = &w {
        hoechstens(w, feld, max)?;
    }
    Ok(w)
}

/// [`optional_max`] für ein Tri-State-PATCH-Feld ([`trimme_tri`]): absent bleibt `None`, `null`
/// oder leer wird `Some(None)` (leeren), ein Wert hat höchstens `max` Zeichen ([`hoechstens`]).
pub fn optional_max_tri(
    wert: Option<Option<String>>,
    feld: &str,
    max: usize,
) -> Result<Option<Option<String>>, AppError> {
    let w = trimme_tri(wert);
    if let Some(Some(w)) = &w {
        hoechstens(w, feld, max)?;
    }
    Ok(w)
}

/// Liest einen Enum-Wert über dessen `parse`; unbekannt → 400 mit `meldung` (LFH-267).
pub fn parse_enum<T>(
    parse: impl FnOnce(&str) -> Option<T>,
    wert: &str,
    meldung: impl Into<String>,
) -> Result<T, AppError> {
    parse(wert).ok_or_else(|| AppError::Validation(meldung.into()))
}

/// [`parse_enum`] für einen optionalen Wert: `None` ist immer zulässig.
pub fn parse_enum_opt<T>(
    parse: impl FnOnce(&str) -> Option<T>,
    wert: Option<&str>,
    meldung: impl Into<String>,
) -> Result<Option<T>, AppError> {
    wert.map(|w| parse_enum(parse, w, meldung)).transpose()
}

/// Koordinate als Paar: beide gesetzt oder beide leer, Breite −90…90, Länge −180…180. Beides
/// ist ein Zusammenhang bzw. Wertebereich → 422. Die Feldnamen stehen im Wortlaut.
pub fn pruefe_koordinate(
    lat: Option<f64>,
    lon: Option<f64>,
    lat_feld: &str,
    lon_feld: &str,
) -> Result<(), AppError> {
    if lat.is_some() != lon.is_some() {
        return Err(AppError::UnprocessableEntity(format!(
            "{lat_feld} und {lon_feld} müssen gemeinsam gesetzt oder gemeinsam leer sein"
        )));
    }
    if lat.is_some_and(|la| !(-90.0..=90.0).contains(&la)) {
        return Err(AppError::UnprocessableEntity(format!(
            "{lat_feld} muss zwischen -90 und 90 liegen"
        )));
    }
    if lon.is_some_and(|lo| !(-180.0..=180.0).contains(&lo)) {
        return Err(AppError::UnprocessableEntity(format!(
            "{lon_feld} muss zwischen -180 und 180 liegen"
        )));
    }
    Ok(())
}

/// Wie [`trimme`], aber für Tri-State-PATCH-Felder (LFH-266/F12).
///
/// Die äußere `Option` (Feld im Patch enthalten?) bleibt erhalten, nur der Wert wird
/// getrimmt. Ein vorhandenes, aber leeres/whitespace-only Feld wird zu `Some(None)` — also
/// zum Leerwunsch, nicht zum Leerstring in der Spalte. Damit akzeptiert der Server sowohl
/// `null` als auch `""` als „leeren", was die Formulare im Frontend erheblich vereinfacht.
pub fn trimme_tri(s: Option<Option<String>>) -> Option<Option<String>> {
    s.map(|opt| opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
}

/// Liest ein optional-nullable PATCH-Feld als Tri-State: JSON-`null` → `Some(None)`
/// (explizit auf NULL setzen), fehlendes Feld → `None` (unverändert lassen). Trägt die
/// PATCH-null-vs-absent-Vertragssemantik — genau EINMAL definiert statt 10-fach kopiert.
pub fn deserialize_optional_field<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

/// Ein Body trägt noch einen umbenannten Feldnamen (LLH-1419; Muster LLH-1134,
/// `einsatz::verbindungen::lehne_altfelder_ab`): 400 statt stillem Verwerfen, damit ein Tab mit
/// altem Stand die Eingabe nicht verliert. `vorhanden` ist, ob der Body den Schlüssel trug (auch
/// `null`, deshalb als [`deserialize_optional_field`] mit `serde::de::IgnoredAny` lesen).
pub fn lehne_alten_feldnamen_ab(vorhanden: bool, alt: &str, neu: &str) -> Result<(), AppError> {
    if vorhanden {
        return Err(AppError::Validation(format!(
            "Das Feld „{alt}“ heißt jetzt „{neu}“ (Seite neu laden)"
        )));
    }
    Ok(())
}
