//! iOS-Push an die Helfer-App (Stufe 2, ADR-0111; Alarme ADR-0176): je Anmeldung einer
//! Helfer-Kopplung (Auftrag) oder eines Helfergeräts (Alarm) eine verschlüsselte Nutzlast wie bei
//! der Lageline-App (ADR-0090), mit `thema` = Helfer-Bundle an das Relais. Ein vom Relais als
//! ungültig gemeldetes Token löscht die Anmeldung. Kein Wiederholen.

use super::relais::{RelaisErgebnis, RelaisNachricht, Stufe};
use super::{fehler_melden, krypto, IosPush, UMSCHLAG_MAX};
use crate::helfer::pager::{PagerKlartext, HELFER_BUNDLE_ID};
use crate::helfer::push::{HelferGeraetPush, HelferPush, HelferPushAnmeldung};
use sha2::{Digest, Sha256};

/// Kollaps-Kennung eines Auftrags bei APNs: erste 32 Hex-Zeichen von
/// `sha256(server_id + ":auftrag:" + auftrag_id)`.
pub fn kollaps_auftrag(server_id: &str, auftrag_id: i64) -> String {
    kollaps_von(server_id, "auftrag", auftrag_id)
}

/// Kollaps-Kennung eines Alarms (ADR-0176), wie [`kollaps_auftrag`] mit `":alarm:"`.
pub fn kollaps_alarm(server_id: &str, alarm_id: i64) -> String {
    kollaps_von(server_id, "alarm", alarm_id)
}

fn kollaps_von(server_id: &str, art: &str, id: i64) -> String {
    let hash = Sha256::digest(format!("{server_id}:{art}:{id}").as_bytes());
    hash.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// Verschlüsselt `k` mit dem Schlüssel der Anmeldung (frische Nonce) zum Umschlag.
pub fn umschlag_bauen(
    a: &impl HelferPush,
    k: &PagerKlartext,
) -> Result<String, krypto::KryptoFehler> {
    let klartext = serde_json::to_vec(k).map_err(|e| krypto::KryptoFehler(e.to_string()))?;
    let mut nonce = [0u8; 12];
    openssl::rand::rand_bytes(&mut nonce)?;
    let chiffrat = krypto::verschluesseln(a.schluessel(), a.kennung(), &klartext, nonce)?;
    let umschlag = krypto::umschlag(a.kennung(), &nonce, &chiffrat);
    if umschlag.len() > UMSCHLAG_MAX {
        return Err(krypto::KryptoFehler("Nutzlast zu groß".into()));
    }
    Ok(umschlag)
}

impl IosPush {
    /// Schickt den Auftrag an die Anmeldungen, im Hintergrund.
    pub fn versenden_helfer(
        &self,
        auftrag_id: i64,
        sendungen: Vec<(HelferPushAnmeldung, PagerKlartext)>,
    ) -> tokio::task::JoinHandle<()> {
        let ios = self.clone();
        tokio::spawn(async move {
            ios.an_helfer(kollaps_auftrag, auftrag_id, sendungen).await;
        })
    }

    /// Schickt den Alarm an die Anmeldungen der Geräte, im Hintergrund; setzt `uebergeben_at`
    /// je Gerät, dessen Push das Relais angenommen hat, und meldet das der Leitung über `live`.
    pub fn versenden_helfer_alarm(
        &self,
        alarm_id: i64,
        live: crate::live::LiveHub,
        sendungen: Vec<(HelferGeraetPush, PagerKlartext)>,
    ) -> tokio::task::JoinHandle<()> {
        let ios = self.clone();
        tokio::spawn(async move {
            let angenommen = ios.an_helfer(kollaps_alarm, alarm_id, sendungen).await;
            for geraet_id in angenommen {
                match crate::helfer::alarm::markiere_uebergeben(
                    &ios.inner.pool,
                    alarm_id,
                    geraet_id,
                )
                .await
                {
                    Ok(Some(einsatz_id)) => live.publiziere_helfer_alarm(einsatz_id, alarm_id),
                    Ok(None) => {}
                    Err(e) => fehler_melden("Übergabe des Alarms nicht vermerkt", &e),
                }
            }
        })
    }

    /// Schickt die Sendungen mit der Kollaps-Kennung `kollaps(server_id, id)`; ein ungültiges
    /// Token löscht die Anmeldung. Liefert die Halter, deren Push das Relais angenommen hat.
    async fn an_helfer<A: HelferPush>(
        &self,
        kollaps: fn(&str, i64) -> String,
        id: i64,
        sendungen: Vec<(A, PagerKlartext)>,
    ) -> Vec<i64> {
        let mut angenommen = Vec::new();
        if sendungen.is_empty() {
            return angenommen;
        }
        let zugang = match self.zugang().await {
            Ok(Some(z)) => z,
            Ok(None) => return angenommen,
            Err(e) => {
                fehler_melden("Relais nicht erreichbar", &e);
                return angenommen;
            }
        };
        let kollaps = kollaps(&zugang.server_id, id);
        let mut ziele: Vec<(i64, String)> = Vec::new();
        let mut nachrichten: Vec<RelaisNachricht> = Vec::new();
        for (a, k) in &sendungen {
            let nutzlast = match umschlag_bauen(a, k) {
                Ok(n) => n,
                Err(e) => {
                    fehler_melden("Nutzlast nicht verschlüsselt", &e);
                    continue;
                }
            };
            ziele.push((a.halter(), a.token().to_string()));
            nachrichten.push(RelaisNachricht {
                token: a.token().to_string(),
                umgebung: a.umgebung(),
                stufe: if a.kritisch() {
                    Stufe::Kritisch
                } else {
                    Stufe::Alarm
                },
                kollaps: Some(kollaps.clone()),
                nutzlast,
                thema: Some(HELFER_BUNDLE_ID.to_string()),
            });
        }
        for (teil_ziele, teil) in ziele
            .chunks(super::JE_AUFRUF)
            .zip(nachrichten.chunks(super::JE_AUFRUF))
        {
            match self.senden(teil).await {
                Ok(ergebnisse) => {
                    for ((halter, token), e) in teil_ziele.iter().zip(ergebnisse) {
                        match e {
                            RelaisErgebnis::Zugestellt => angenommen.push(*halter),
                            RelaisErgebnis::TokenUngueltig => {
                                let geloescht = async {
                                    let mut conn = self.inner.pool.acquire().await?;
                                    crate::helfer::push::delete_with_token::<A>(
                                        &mut conn, *halter, token,
                                    )
                                    .await
                                };
                                if let Err(e) = geloescht.await {
                                    fehler_melden("Erloschene Helfer-Anmeldung nicht gelöscht", &e);
                                }
                            }
                            _ => {}
                        }
                    }
                }
                Err(e) => fehler_melden("Versand an Helfer-Apps fehlgeschlagen", &e),
            }
        }
        angenommen
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn faelle_aus(datei: &str) -> Value {
        let pfad = format!(
            "{}/src-tauri/faelle/{datei}",
            concat!(env!("CARGO_MANIFEST_DIR"), "/../..")
        );
        serde_json::from_str(&std::fs::read_to_string(pfad).unwrap()).unwrap()
    }

    fn faelle() -> Value {
        faelle_aus("helfer-auftrag.json")
    }

    fn bytes(v: &Value) -> Vec<u8> {
        krypto::b64_lesen(v.as_str().unwrap()).unwrap()
    }

    #[test]
    fn pager_nutzlast_passt_zum_testvektor() {
        let auftrag = faelle();
        let alarm = faelle_aus("helfer-alarm.json");
        let alle = auftrag["nutzlast"].as_array().unwrap().iter();
        for f in alle.chain(alarm["nutzlast"].as_array().unwrap()) {
            let schluessel: [u8; 32] = bytes(&f["schluessel"]).try_into().unwrap();
            let nonce: [u8; 12] = bytes(&f["nonce"]).try_into().unwrap();
            let kennung = f["kennung"].as_str().unwrap();
            let klartext = f["klartext"].as_str().unwrap();
            let chiffrat =
                krypto::verschluesseln(&schluessel, kennung, klartext.as_bytes(), nonce).unwrap();
            assert_eq!(
                krypto::b64(&chiffrat),
                f["chiffrat"],
                "{}",
                f["beschreibung"]
            );
            assert_eq!(
                krypto::umschlag(kennung, &nonce, &chiffrat),
                f["umschlag"],
                "{}",
                f["beschreibung"]
            );
        }
    }

    #[test]
    fn pager_klartext_hat_die_form_des_testvektors() {
        let f = &faelle()["nutzlast"][0];
        let k = PagerKlartext {
            v: 1,
            s: "Lifeline".into(),
            art: "auftrag",
            e: 42,
            t: 7,
            titel: "San-Trupp 2".into(),
            text: "Verletzte Person, Zelt 3".into(),
            w: None,
        };
        assert_eq!(serde_json::to_string(&k).unwrap(), f["klartext"]);
    }

    #[test]
    fn alarm_klartext_hat_die_form_des_testvektors() {
        let faelle = faelle_aus("helfer-alarm.json");
        for (f, w) in faelle["nutzlast"]
            .as_array()
            .unwrap()
            .iter()
            .take(2)
            .zip([None, Some(1)])
        {
            let k = PagerKlartext {
                v: 1,
                s: "Lifeline".into(),
                art: "alarm",
                e: 42,
                t: 3,
                titel: "ÜBUNG – Starkregen".into(),
                text: "Musterstadt, Marktplatz\nSandsäcke füllen".into(),
                w,
            };
            assert_eq!(serde_json::to_string(&k).unwrap(), f["klartext"]);
        }
    }

    #[test]
    fn probe_klartext_hat_die_form_des_testvektors() {
        let faelle = faelle_aus("helfer-alarm.json");
        let f = faelle["nutzlast"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["beschreibung"] == "Probealarm")
            .expect("Probe-Vektor");
        let k = PagerKlartext {
            v: 1,
            s: "Lifeline".into(),
            art: "probe",
            e: 0,
            t: 0,
            titel: "Probealarm".into(),
            text: String::new(),
            w: None,
        };
        assert_eq!(serde_json::to_string(&k).unwrap(), f["klartext"]);
    }

    #[test]
    fn umschlag_ist_mit_dem_schluessel_lesbar() {
        let a = HelferPushAnmeldung {
            kopplung_id: 1,
            kennung: "0b7e4e0a-3c1d-4f2a-9a55-1d2f6a7c8e90".into(),
            token: "ab".into(),
            umgebung: super::super::relais::Umgebung::Sandbox,
            schluessel: [9; 32],
            kritisch: false,
        };
        let k = PagerKlartext {
            v: 1,
            s: "L".into(),
            art: "auftrag",
            e: 1,
            t: 2,
            titel: "T".into(),
            text: "x".repeat(crate::helfer::pager::TEXT_MAX_ZEICHEN),
            w: Some(2),
        };
        let u = umschlag_bauen(&a, &k).unwrap();
        let (kennung, nonce, c) = krypto::umschlag_lesen(&u).unwrap();
        let klar = krypto::entschluesseln(&[9; 32], &kennung, &nonce, &c).unwrap();
        assert_eq!(klar, serde_json::to_vec(&k).unwrap());
    }
}
