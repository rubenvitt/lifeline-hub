//! Adapterart „divera_fms“ (LLH-2670): liest den FMS-Status der Fahrzeuge aus Divera 24/7
//! (`GET /api/v2/pull/vehicle-status`, System-Accesskey der Einheit) und setzt ihn bei den
//! zugeordneten Stammfahrzeugen in laufenden Einsätzen (`fahrzeug::divera`).
//!
//! Eine eigene Art neben „divera“, weil Divera diesen Abruf nur mit dem System-Accesskey erlaubt,
//! die Alarme aber mit dem persönlichen. Der Accesskey steht in der Abfrage (so verlangt es die
//! API); er geht nie in ein Log, denn der Rahmen meldet nur Fehlercodes.

use age::secrecy::ExposeSecret;
use futures::future::BoxFuture;

use crate::adapter::art::{AdapterArt, Fehlschlag, Feld, OhneUebernahme, Platz, Uebernahme};
use crate::adapter::ziel::AbrufKontext;
use crate::adapter::zustand::AdapterFehler;
use crate::fahrzeug::divera;

/// Code der Art, wie er in `adapter.art` steht.
pub const CODE: &str = "divera_fms";

const PFAD: &str = "/api/v2/pull/vehicle-status";

/// Deckel der Antwort: je Fahrzeug Status, Position und Besatzung.
pub const DECKEL: usize = 2 * 1024 * 1024;

const PLAETZE: &[Platz] = &[Platz::new("accesskey", "System-Accesskey", true)];

/// Die Art „divera_fms“.
#[derive(Debug, Clone)]
pub struct DiveraFmsArt {
    basis: String,
}

impl DiveraFmsArt {
    /// Die Art dieses Builds, gegen Divera 24/7.
    pub fn produktiv() -> Self {
        DiveraFmsArt {
            basis: super::divera::BASIS.to_string(),
        }
    }

    /// Gegen eine andere Adresse (e2e-Doppel).
    pub fn mit_basis(basis: &str) -> Self {
        DiveraFmsArt {
            basis: basis.trim_end_matches('/').to_string(),
        }
    }
}

impl AdapterArt for DiveraFmsArt {
    fn code(&self) -> &'static str {
        CODE
    }
    fn bezeichnung(&self) -> &'static str {
        "Divera 24/7 · Fahrzeugstatus"
    }
    fn plaetze(&self) -> &'static [Platz] {
        PLAETZE
    }
    fn felder(&self) -> &'static [Feld] {
        &[]
    }
    fn intervall_min_s(&self) -> i64 {
        15
    }
    fn intervall_vorschlag_s(&self) -> i64 {
        30
    }

    fn abrufen<'a>(
        &'a self,
        kontext: &'a AbrufKontext<'a>,
    ) -> BoxFuture<'a, Result<Box<dyn Uebernahme>, Fehlschlag>> {
        Box::pin(async move {
            let accesskey = kontext
                .geheimnis("accesskey")
                .ok_or(Fehlschlag::new(AdapterFehler::GeheimnisFehlt))?;
            let abfrage = form_urlencoded::Serializer::new(String::new())
                .append_pair("accesskey", accesskey.expose_secret())
                .finish();
            let anfrage = kontext
                .get(&format!("{}{PFAD}?{abfrage}", self.basis))?
                .header(reqwest::header::ACCEPT, "application/json");
            let antwort = kontext.send(anfrage).await?;
            let rumpf = kontext.read_bytes(antwort, DECKEL).await?;
            let fahrzeuge = divera::fahrzeuge_aus(&rumpf)
                .map_err(|_| Fehlschlag::new(AdapterFehler::AntwortUngueltig))?;
            if kontext.is_probe {
                return Ok(Box::new(OhneUebernahme(fahrzeuge.len() as i64)) as Box<dyn Uebernahme>);
            }
            Ok(Box::new(divera::DiveraFmsUebernahme::new(fahrzeuge)) as Box<dyn Uebernahme>)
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
        let art = DiveraFmsArt::produktiv();
        assert_eq!(art.code(), "divera_fms");
        assert_eq!(art.bezeichnung(), "Divera 24/7 · Fahrzeugstatus");
        assert!(!art.is_alarm());
        assert!(!art.fluechtig());
        assert_eq!(
            (art.intervall_min_s(), art.intervall_vorschlag_s()),
            (15, 30)
        );
        assert_eq!(art.plaetze()[0].name, "accesskey");
        assert_eq!(art.plaetze()[0].bezeichnung, "System-Accesskey");
        assert!(art.plaetze()[0].pflicht);
        assert!(art.felder().is_empty());
    }

    #[test]
    fn verzeichnis_enthaelt_die_art() {
        let v = Verzeichnis::produktiv(
            std::sync::Arc::new(crate::drohne::Store::new()),
            Default::default(),
        );
        assert!(v.find(CODE).is_some_and(|a| !a.is_alarm()));
    }

    #[tokio::test]
    async fn ohne_accesskey_geht_keine_anfrage_hinaus() {
        let leer = Map::new();
        let ohne = HashMap::new();
        let k = AbrufKontext::new("a", 1, &leer, &ohne, false, false);
        let f = DiveraFmsArt::produktiv().abrufen(&k).await.err().unwrap();
        assert_eq!(f.art, AdapterFehler::GeheimnisFehlt);
    }

    #[tokio::test]
    async fn abruf_geht_durch_den_zielschutz() {
        let leer = Map::new();
        let mut geheimnisse = HashMap::new();
        geheimnisse.insert("accesskey".to_string(), SecretString::from("k"));
        let k = AbrufKontext::new("a", 1, &leer, &geheimnisse, true, false);
        let f = DiveraFmsArt::mit_basis("https://127.0.0.1")
            .abrufen(&k)
            .await
            .err()
            .expect("Loopback ist gesperrt");
        assert_eq!(f.art, AdapterFehler::ZielIntern);
    }
}
