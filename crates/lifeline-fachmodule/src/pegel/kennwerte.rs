//! Kennwerte einer PEGELONLINE-Station als Bezüge der Verlaufskurve (LLH-2461).
//!
//! `GET {basis}/stations/{uuid}/W.json?includeCharacteristicValues=true` liefert die
//! gewässerkundlichen Hauptwerte der W-Reihe: `characteristicValues: [{ shortname, unit, value,
//! … }]`. Übernommen werden nur **MNW, MW und MHW** (Mittel der Niedrig-, Tages- und
//! Hochwasserstände); Tidewerte, Schifffahrtsmarken und Extremwerte bleiben weg (Entwurf
//! `docs/superpowers/specs/2026-12-17-v6k0tasy-pegel-kennwerte-design.md`). Keiner davon ist
//! eine Meldestufe (LFH-881). Rund die Hälfte der Stationen führt sie; eine Station ohne ist
//! der Normalfall, kein Fehler.
//!
//! Cache je Station unter `pegel-kw:<uuid>`, [`TTL_S`] lang (die Werte ändern sich in
//! Jahresabständen); auch „führt keine" wird gecacht. Stale-while-revalidate wie die Messreihe
//! (`abruf`): abgelaufen → sofort der alte Stand, Erneuerung im Hintergrund; ohne Eintrag
//! einmalig höchstens [`ABRUF_FRIST`] warten. Je Station höchstens ein Abruf zugleich und
//! [`ABKUEHLUNG`] nach einem Fehlschlag, unter eigenen Schlüsseln: ein Ausfall der Kennwerte
//! sperrt die Messreihe nicht und umgekehrt.

use std::collections::HashMap;
use std::sync::Arc;

use futures::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqlitePool;

use super::abruf::{beanspruche_unter, InflightFreigabe, ABKUEHLUNG, ABRUF_FRIST};
use crate::karte::cache;
use crate::karte::FachebenenState;

/// Lebensdauer eines Cache-Eintrags (Sekunden): ein Tag.
pub const TTL_S: i64 = 24 * 60 * 60;

/// Die übernommenen Kennwerte einer Station in cm; `None`, wo die Station den Wert nicht führt.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Kennwerte {
    pub mnw_cm: Option<f64>,
    pub mw_cm: Option<f64>,
    pub mhw_cm: Option<f64>,
}

pub fn cache_schluessel(station_uuid: &str) -> String {
    format!("pegel-kw:{station_uuid}")
}

/// Schlüssel der Abkühlung in `FachebenenState::pegel_fehlschlag` (dort steht die Messreihe
/// unter der bloßen UUID).
fn abkuehl_schluessel(station_uuid: &str) -> String {
    format!("kw:{station_uuid}")
}

pub fn kennwerte_url(basis: &str, station_uuid: &str) -> String {
    format!("{basis}/stations/{station_uuid}/W.json?includeCharacteristicValues=true")
}

/// `W.json` → Kennwerte. `None`, wenn die Antwort kein Objekt ist. Fehlt
/// `characteristicValues`, sind es leere Kennwerte. Ein Eintrag mit anderer Einheit als `cm` oder
/// ohne endlichen Wert zählt nicht; kommt ein Kürzel mehrfach vor, gilt das erste. Rein.
pub fn parse_kennwerte(roh: &Value) -> Option<Kennwerte> {
    let objekt = roh.as_object()?;
    let mut k = Kennwerte::default();
    let eintraege = objekt
        .get("characteristicValues")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default();
    for e in eintraege {
        let Some(kurz) = e.get("shortname").and_then(Value::as_str) else {
            continue;
        };
        if e.get("unit").and_then(Value::as_str) != Some("cm") {
            continue;
        }
        let Some(wert) = e
            .get("value")
            .and_then(Value::as_f64)
            .filter(|w| w.is_finite())
        else {
            continue;
        };
        let feld = match kurz {
            "MNW" => &mut k.mnw_cm,
            "MW" => &mut k.mw_cm,
            "MHW" => &mut k.mhw_cm,
            _ => continue,
        };
        feld.get_or_insert(wert);
    }
    Some(k)
}

/// Holt die Kennwerte. 404 (Station führt keine W-Reihe) sind leere Kennwerte, jeder andere
/// Fehlschlag `Err`.
async fn hole(
    client: &reqwest::Client,
    basis: &str,
    station_uuid: &str,
) -> Result<Kennwerte, String> {
    let url = kennwerte_url(basis, station_uuid);
    let abruf = async {
        let resp = client.get(&url).send().await.map_err(|e| e.to_string())?;
        if resp.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(Kennwerte::default());
        }
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status()));
        }
        let roh: Value =
            crate::http_begrenzt::lies_json_begrenzt(resp, crate::http_begrenzt::DECKEL_FACHEBENE)
                .await
                .map_err(|e| e.to_string())?;
        parse_kennwerte(&roh).ok_or_else(|| "Antwort ist keine Zeitreihe".to_string())
    };
    match tokio::time::timeout(ABRUF_FRIST, abruf).await {
        Ok(r) => r,
        Err(_) => Err(format!("keine Antwort binnen {} s", ABRUF_FRIST.as_secs())),
    }
}

/// Ruft ab, schreibt den Cache, vermerkt den Ausgang und gibt erst DANACH die Marke frei
/// (Muster `abruf::abruf`). Besitzt alle Eingaben, damit es als Hintergrundaufgabe laufen kann.
fn abruf(
    fe: &FachebenenState,
    pool: &SqlitePool,
    station_uuid: &str,
    freigabe: InflightFreigabe,
) -> impl std::future::Future<Output = Option<Kennwerte>> + Send + 'static {
    let fehlschlag = fe.pegel_fehlschlag.clone();
    let client = fe.client.clone();
    let basis: Arc<str> = fe.pegel_basis_url.clone();
    let pool = pool.clone();
    let uuid = station_uuid.to_string();
    async move {
        let ergebnis = match hole(&client, &basis, &uuid).await {
            Ok(k) => {
                cache::setze_wert(&pool, &cache_schluessel(&uuid), &k).await;
                Some(k)
            }
            Err(e) => {
                tracing::warn!("PEGELONLINE-Kennwerte {uuid}: {e}");
                None
            }
        };
        crate::karte::ausgang_vermerken(
            &fehlschlag,
            abkuehl_schluessel(&uuid),
            ergebnis.is_some(),
            ABKUEHLUNG,
        );
        drop(freigabe);
        ergebnis
    }
}

fn beanspruche(fe: &FachebenenState, station_uuid: &str) -> Option<InflightFreigabe> {
    beanspruche_unter(
        fe,
        &abkuehl_schluessel(station_uuid),
        cache_schluessel(station_uuid),
    )
}

/// Kennwerte einer Station nach der Regel im Modulkopf; ohne jeden Stand leere Kennwerte.
async fn kennwerte_fuer(fe: &FachebenenState, pool: &SqlitePool, station_uuid: &str) -> Kennwerte {
    match cache::eintrag_wert::<Kennwerte>(pool, &cache_schluessel(station_uuid)).await {
        Some((k, alter)) if alter < TTL_S => k,
        Some((k, _)) => {
            if let Some(freigabe) = beanspruche(fe, station_uuid) {
                tokio::spawn(abruf(fe, pool, station_uuid, freigabe));
            }
            k
        }
        None => match beanspruche(fe, station_uuid) {
            Some(freigabe) => abruf(fe, pool, station_uuid, freigabe)
                .await
                .unwrap_or_default(),
            None => Kennwerte::default(),
        },
    }
}

/// Kennwerte aller Stationen, parallel. Jede Station steht in der Map, notfalls leer.
pub async fn kennwerte(
    fe: &FachebenenState,
    pool: &SqlitePool,
    station_uuids: &[&str],
) -> HashMap<String, Kennwerte> {
    // LLH-2680: Ohne Internet bleiben alle leer, wie bei einer Station ohne Kennwerte.
    if fe.ohne_internet {
        return station_uuids
            .iter()
            .map(|uuid| (uuid.to_string(), Kennwerte::default()))
            .collect();
    }
    join_all(
        station_uuids
            .iter()
            .map(|uuid| async move { (uuid.to_string(), kennwerte_fuer(fe, pool, uuid).await) }),
    )
    .await
    .into_iter()
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::Duration;

    const UUID: &str = "a6ee8177-107b-47dd-bcfd-30960ccc6e9c";

    fn koeln() -> Kennwerte {
        Kennwerte {
            mnw_cm: Some(114.0),
            mw_cm: Some(297.0),
            mhw_cm: Some(725.0),
        }
    }

    #[test]
    fn parse_wie_gemessen_nur_mnw_mw_mhw() {
        // Auszug der Antwort für KÖLN (17.12.2026).
        let roh = json!({
            "shortname": "W",
            "unit": "cm",
            "characteristicValues": [
                { "shortname": "M_II", "longname": "Marke_II", "unit": "cm", "value": 830.0 },
                { "shortname": "HHW", "unit": "cm", "value": 1069.0, "occurrences": ["1926-01-01"] },
                { "shortname": "MNW", "unit": "cm", "value": 114.0, "timespanStart": "2010-11-01" },
                { "shortname": "MW", "unit": "cm", "value": 297.0 },
                { "shortname": "MHW", "unit": "cm", "value": 725.0 },
                { "shortname": "MHW", "unit": "cm", "value": 999.0 }
            ]
        });
        assert_eq!(parse_kennwerte(&roh), Some(koeln()), "das erste MHW gilt");
    }

    #[test]
    fn falsche_einheit_und_kaputter_wert_zaehlen_nicht() {
        let roh = json!({ "characteristicValues": [
            { "shortname": "MHW", "unit": "m", "value": 7.25 },
            { "shortname": "MW", "unit": "cm", "value": "x" },
            { "shortname": "MNW", "unit": "cm" }
        ]});
        assert_eq!(parse_kennwerte(&roh), Some(Kennwerte::default()));
        assert_eq!(
            parse_kennwerte(&json!({ "shortname": "W" })),
            Some(Kennwerte::default())
        );
        assert_eq!(parse_kennwerte(&json!([])), None);
    }

    #[test]
    fn url_und_schluessel() {
        assert_eq!(
            kennwerte_url("https://x/v2", UUID),
            format!("https://x/v2/stations/{UUID}/W.json?includeCharacteristicValues=true")
        );
        assert_eq!(cache_schluessel(UUID), format!("pegel-kw:{UUID}"));
        assert_ne!(
            cache_schluessel(UUID),
            super::super::abruf::cache_schluessel(UUID),
            "eigene In-flight-Marke neben der Messreihe"
        );
    }

    fn ohne_netz() -> FachebenenState {
        FachebenenState::neu().mit_pegel_basis_url("http://127.0.0.1:1")
    }

    #[tokio::test]
    async fn frischer_cache_ohne_netz_auch_keine() {
        let pool = crate::db::test_pool().await;
        let andere = "593647aa-9fea-43ec-a7d6-6476a76ae868";
        cache::setze_wert(&pool, &cache_schluessel(UUID), &koeln()).await;
        cache::setze_wert(&pool, &cache_schluessel(andere), &Kennwerte::default()).await;
        let k = kennwerte(&ohne_netz(), &pool, &[UUID, andere]).await;
        assert_eq!(k.get(UUID), Some(&koeln()));
        assert_eq!(k.get(andere), Some(&Kennwerte::default()));
    }

    #[tokio::test]
    async fn ohne_cache_und_ohne_quelle_leer_und_abkuehlung() {
        let pool = crate::db::test_pool().await;
        let fe = ohne_netz();
        let k = kennwerte(&fe, &pool, &[UUID]).await;
        assert_eq!(k.get(UUID), Some(&Kennwerte::default()));
        let merker = fe.pegel_fehlschlag.lock().unwrap();
        assert!(merker.contains_key(&abkuehl_schluessel(UUID)));
        assert!(
            !merker.contains_key(UUID),
            "die Messreihe kühlt nicht mit ab"
        );
    }

    /// Eine Quelle, die Verbindungen annimmt, zählt und nie antwortet.
    async fn stumme_quelle() -> (String, Arc<AtomicUsize>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let basis = format!("http://{}", listener.local_addr().unwrap());
        let zaehler = Arc::new(AtomicUsize::new(0));
        let z = zaehler.clone();
        tokio::spawn(async move {
            let mut offen = Vec::new();
            while let Ok((sock, _)) = listener.accept().await {
                z.fetch_add(1, Ordering::SeqCst);
                offen.push(sock);
            }
        });
        (basis, zaehler)
    }

    #[tokio::test]
    async fn abgelaufener_eintrag_kommt_sofort_und_nur_ein_hintergrundabruf() {
        let pool = crate::db::test_pool().await;
        cache::setze_wert(&pool, &cache_schluessel(UUID), &koeln()).await;
        sqlx::query("UPDATE fachebenen_cache SET gespeichert_at = unixepoch() - 2 * 86400")
            .execute(&pool)
            .await
            .unwrap();
        let (basis, zaehler) = stumme_quelle().await;
        let fe = FachebenenState::neu().mit_pegel_basis_url(&basis);
        let start = std::time::Instant::now();
        for _ in 0..3 {
            assert_eq!(
                kennwerte(&fe, &pool, &[UUID]).await.get(UUID),
                Some(&koeln())
            );
        }
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "{:?}",
            start.elapsed()
        );
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(
            zaehler.load(Ordering::SeqCst),
            1,
            "drei Lesungen, ein Abruf"
        );
    }
}
