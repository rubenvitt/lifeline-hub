//! Adapterart „divera“ (LLH-1193): ruft die offenen Alarme von Divera 24/7 ab
//! (`GET /api/v2/alarms`, persönlicher Accesskey) und gibt sie in den Alarm-Eingang
//! (`alarmuebernahme::divera`, `alarmuebernahme::adapter`). Ohne vermerkte Freigabe des
//! Aufgabenträgers am Adapter werden die Alarme nur abgelegt (G2).
//!
//! Der Accesskey steht in der Abfrage (so verlangt es die API); er geht nie in ein Log, denn der
//! Rahmen meldet nur Fehlercodes.

use age::secrecy::ExposeSecret;
use futures::future::BoxFuture;

use crate::adapter::art::{AdapterArt, Fehlschlag, Feld, OhneUebernahme, Platz, Uebernahme};
use crate::adapter::ziel::AbrufKontext;
use crate::adapter::zustand::AdapterFehler;
use crate::alarmuebernahme::adapter::AlarmUebernahme;
use crate::alarmuebernahme::{divera, Profil};

/// Code der Art, wie er in `adapter.art` steht.
pub const CODE: &str = "divera";

/// Adresse von Divera 24/7.
pub const BASIS: &str = "https://app.divera247.com";

const PFAD: &str = "/api/v2/alarms";

/// Deckel der Antwort: Divera liefert alle nicht archivierten Alarme samt Empfängern.
pub const DECKEL: usize = 4 * 1024 * 1024;

const PLAETZE: &[Platz] = &[Platz::new("accesskey", "Accesskey", true)];

/// Die Art „divera“.
#[derive(Debug, Clone)]
pub struct DiveraArt {
    basis: String,
}

impl DiveraArt {
    /// Die Art dieses Builds, gegen Divera 24/7.
    pub fn produktiv() -> Self {
        DiveraArt {
            basis: BASIS.to_string(),
        }
    }

    /// Gegen eine andere Adresse (e2e-Doppel).
    pub fn mit_basis(basis: &str) -> Self {
        DiveraArt {
            basis: basis.trim_end_matches('/').to_string(),
        }
    }
}

impl AdapterArt for DiveraArt {
    fn code(&self) -> &'static str {
        CODE
    }
    fn bezeichnung(&self) -> &'static str {
        "Divera 24/7"
    }
    fn plaetze(&self) -> &'static [Platz] {
        PLAETZE
    }
    fn felder(&self) -> &'static [Feld] {
        &[]
    }
    fn intervall_min_s(&self) -> i64 {
        30
    }
    fn intervall_vorschlag_s(&self) -> i64 {
        60
    }
    fn is_alarm(&self) -> bool {
        true
    }
    /// Divera schickt bei „Erstellung“ und „Aktualisierung“ einen Webhook (LLH-2669).
    fn nimmt_ausloeser(&self) -> bool {
        true
    }

    fn abrufen<'a>(
        &'a self,
        kontext: &'a AbrufKontext<'a>,
    ) -> BoxFuture<'a, Result<Box<dyn Uebernahme>, Fehlschlag>> {
        Box::pin(async move {
            let accesskey = kontext
                .geheimnis("accesskey")
                .ok_or(Fehlschlag::new(AdapterFehler::GeheimnisFehlt))?;
            // Der Accesskey steht in der Abfrage, wie Divera es verlangt; die Fehlerarten des
            // Rahmens tragen nie die Adresse, er landet also in keinem Verlauf.
            let abfrage = form_urlencoded::Serializer::new(String::new())
                .append_pair("accesskey", accesskey.expose_secret())
                .finish();
            let anfrage = kontext
                .get(&format!("{}{PFAD}?{abfrage}", self.basis))?
                .header(reqwest::header::ACCEPT, "application/json");
            let antwort = kontext.send(anfrage).await?;
            let rumpf = kontext.read_bytes(antwort, DECKEL).await?;
            let alarme = divera::alarme_aus(&rumpf)
                .map_err(|_| Fehlschlag::new(AdapterFehler::AntwortUngueltig))?;
            if kontext.is_probe {
                return Ok(Box::new(OhneUebernahme(alarme.len() as i64)) as Box<dyn Uebernahme>);
            }
            let jetzt = chrono::Utc::now();
            let meldungen = alarme
                .iter()
                .filter_map(|a| divera::abbilden(a, jetzt))
                .collect();
            Ok(Box::new(AlarmUebernahme::new(Profil::Divera, meldungen)) as Box<dyn Uebernahme>)
        })
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use age::secrecy::SecretString;
    use serde_json::Map;

    use super::*;
    use crate::adapter::art::Verzeichnis;

    #[test]
    fn kenndaten_der_art() {
        let art = DiveraArt::produktiv();
        assert_eq!(art.code(), "divera");
        assert_eq!(art.bezeichnung(), "Divera 24/7");
        assert!(art.is_alarm());
        assert!(art.nimmt_ausloeser());
        assert!(!art.fluechtig());
        assert_eq!(
            (art.intervall_min_s(), art.intervall_vorschlag_s()),
            (30, 60)
        );
        assert_eq!(art.plaetze()[0].name, "accesskey");
        assert!(art.plaetze()[0].pflicht);
        assert!(art.felder().is_empty());
    }

    #[test]
    fn verzeichnis_enthaelt_die_art() {
        let v = Verzeichnis::produktiv(
            std::sync::Arc::new(crate::drohne::Store::new()),
            Default::default(),
        );
        assert!(v.find(CODE).is_some_and(|a| a.is_alarm()));
    }

    #[tokio::test]
    async fn ohne_accesskey_geht_keine_anfrage_hinaus() {
        let leer = Map::new();
        let ohne = HashMap::new();
        let k = AbrufKontext::new("a", 1, &leer, &ohne, false, false);
        let f = DiveraArt::produktiv().abrufen(&k).await.err().unwrap();
        assert_eq!(f.art, AdapterFehler::GeheimnisFehlt);
    }

    #[tokio::test]
    async fn abruf_geht_durch_den_zielschutz() {
        let leer = Map::new();
        let mut geheimnisse = HashMap::new();
        geheimnisse.insert("accesskey".to_string(), SecretString::from("k"));
        let k = AbrufKontext::new("a", 1, &leer, &geheimnisse, true, false);
        let f = DiveraArt::mit_basis("https://127.0.0.1")
            .abrufen(&k)
            .await
            .err()
            .expect("Loopback ist gesperrt");
        assert_eq!(f.art, AdapterFehler::ZielIntern);
    }
}
