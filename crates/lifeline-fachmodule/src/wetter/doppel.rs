//! Wetter-Doppel der e2e-Suite (LLH-2523): feste Antworten in der Form von Bright Sky, ohne Netz.
//!
//! Ohne Doppel fragte der e2e-Server für jeden verorteten Einsatz das echte Bright Sky. An einem
//! Tag mit amtlicher Warnung am Einsatzort stand dann ein Alarm „Unwetterwarnung“ in der
//! Alarmzone bzw. der Handy-Leiste, und Tests wurden rot, ohne dass sich Code geändert hatte.
//!
//! Das Doppel liefert immer dasselbe ruhige Wetter: **keine Warnung**, eine trockene Vorhersage
//! über 28 Stunden ab der laufenden vollen Stunde und eine Messung von vor zehn Minuten. Die
//! Zeitpunkte rechnet es von `jetzt` aus, damit `kommende_stunden` und `frische_messung` sie
//! stehen lassen. Die Antworten laufen durch dieselben Parser und denselben Cache wie echte
//! (`abruf::erneuere`); nur der HTTP-Abruf entfällt. Specs, die Warnungen brauchen, stellen
//! sie im Browser über `page.route` auf `/api/incidents/{id}/weather`.
//!
//! Zuschalten nur über den versteckten Schalter `--wetter-doppel`, und nur in Debug-Builds
//! ([`crate::karte::FachebenenState::mit_wetter_doppel`]); ein Release-Binary startet damit nicht.

use chrono::{DateTime, SecondsFormat, Utc};
use serde_json::{json, Value};

use super::abruf::GerundeterOrt;

/// Name der Warnzelle und der Station im Doppel; erkennbar keine echte Gemeinde.
pub const ORT_NAME: &str = "Musterstadt";

/// Kennung der einzigen Station des Doppels (`source_id` und `sources[].id`).
const STATION_ID: i64 = 1;

fn fmt(t: DateTime<Utc>) -> String {
    t.to_rfc3339_opts(SecondsFormat::Secs, true)
}

/// Die eine Station, in der Form von `sources[]` bei Bright Sky.
fn station(ort: &GerundeterOrt) -> Value {
    json!({
        "id": STATION_ID,
        "observation_type": "synop",
        "lat": ort.lat.parse::<f64>().ok(),
        "lon": ort.lon.parse::<f64>().ok(),
        "station_name": ORT_NAME,
        "distance": 4200.0,
    })
}

/// `/alerts`: die Warnzelle ohne Warnung.
pub fn alerts(_ort: &GerundeterOrt, _jetzt: DateTime<Utc>) -> Value {
    json!({
        "alerts": [],
        "location": { "name": ORT_NAME, "district": "Landkreis Musterkreis" },
    })
}

/// `/weather`: 28 trockene Stunden ab der laufenden vollen Stunde, wie `abruf::vorhersage_url`
/// sie anfragt.
pub fn weather(ort: &GerundeterOrt, jetzt: DateTime<Utc>) -> Value {
    let beginn = jetzt.timestamp() - jetzt.timestamp().rem_euclid(3600);
    let stunden: Vec<Value> = (0..28)
        .filter_map(|i| DateTime::<Utc>::from_timestamp(beginn + i * 3600, 0))
        .map(|t| {
            json!({
                "timestamp": fmt(t),
                "source_id": STATION_ID,
                "temperature": 8.0,
                "precipitation": 0.0,
                "precipitation_probability": 10,
                "wind_speed": 12.0,
                "wind_gust_speed": 20.0,
                "wind_direction": 240,
                "condition": "dry",
                "icon": "cloudy",
            })
        })
        .collect();
    json!({ "weather": stunden, "sources": [station(ort)] })
}

/// `/current_weather`: eine Messung von vor zehn Minuten, alle Werte von derselben Station.
pub fn current_weather(ort: &GerundeterOrt, jetzt: DateTime<Utc>) -> Value {
    let gemessen = jetzt - chrono::Duration::minutes(10);
    json!({
        "weather": {
            "source_id": STATION_ID,
            "timestamp": fmt(gemessen),
            "temperature": 8.0,
            "dew_point": 4.0,
            "relative_humidity": 76,
            "pressure_msl": 1015.0,
            "visibility": 30000,
            "cloud_cover": 75,
            "wind_speed_10": 12.0,
            "wind_direction_10": 240,
            "wind_gust_speed_60": 20.0,
            "precipitation_60": 0.0,
            "condition": "dry",
            "icon": "cloudy",
        },
        "sources": [station(ort)],
    })
}
