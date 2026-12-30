//! iOS-Push über das Relais (APNs): Anmeldungen, Verschlüsselung der Nutzlast, Relais-Client
//! und Versand (LLH-2040, Entwurf „Kanal im Server“).
//!
//! - Versand nur aus `benachrichtigung::ausliefern`, neben Web Push und mit denselben Filtern:
//!   Stilles nie, Konten, denen der Hub iOS-Push gibt, nie, eine auf dem Gerät stumme
//!   Hinweis-Art nie, ein Alarm immer ([`IosPush::versenden`]).
//! - Die Nutzlast trägt Titel, Detail und Pfad wie `GET /api/notifications/{id}`, Absender
//!   und Wortlaut nur mit Wahl und Leserecht ([`inhalt`]); verschlüsselt mit dem Schlüssel des
//!   Geräts ([`krypto`]), sodass Relais und Apple nichts davon lesen.
//! - Kein Token, kein Schlüssel und keine Nutzlast in einem Log.

// Teil in Fach A (LLH-2699, ADR-0204).
pub use lifeline_einsatz::ios_push::*;

pub mod helfer;
pub mod inhalt;
pub mod krypto;
pub mod relais;
pub mod repo;

use self::relais::{
    RegistrierungAnfrage, RegistrierungAntwort, RelaisErgebnis, RelaisFehler, RelaisNachricht,
    SendenAnfrage, SendenAntwort, Stufe, Umgebung,
};
use self::repo::{Anmeldung, RelaisZugang};
use crate::auth::Benutzer;
use crate::log_drossel::Sammelzeile;
use reqwest::{StatusCode, Url};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

/// Höchstlänge des Umschlags (`nutzlast` an das Relais). Das Relais nimmt bis 4096 Zeichen; APNs
/// nimmt 4 KB für die ganze Nutzlast samt `aps` und Rückfalltitel, darum 3 KB für den Umschlag.
pub const UMSCHLAG_MAX: usize = 3 * 1024;
/// Höchstens so viele Nachrichten je `POST /v1/senden` (Limit des Relais).
const JE_AUFRUF: usize = 100;
/// Frist für Registrierung und Verbindungsaufbau beim Relais.
const RELAIS_FRIST: Duration = Duration::from_secs(10);
/// Frist für einen `POST /v1/senden`. Das Relais stellt die Nachrichten eines Aufrufs
/// nebenläufig zu und beendet ihn spätestens nach seiner Gesamtfrist (`GESAMTFRIST`, 20 s, in
/// `push-relais/src/senden.rs`); der Server wartet klar länger, damit er die Ergebnisse noch
/// liest und erloschene Anmeldungen löscht. Der Versand läuft in einem eigenen Task, niemand
/// wartet sonst darauf.
const RELAIS_SENDEN_FRIST: Duration = Duration::from_secs(30);
/// So lange gilt eine Sperre des Relais (`403`) nach der letzten Abweisung, ohne dass der Server
/// es erneut fragt. Danach versucht der nächste Versand es einmal mit dem gespeicherten Zugang,
/// und ohne Versand fragt [`IosPush::check_sperre`] mit leerem `senden` nach: Hat der Betreiber
/// den Server entsperrt, fällt die Sperre; sonst gilt sie ab jetzt wieder so lange (ADR-0163).
/// 15 Minuten halten einen entsperrten Hub kurz stumm und einen gesperrten bei rund 96 Anfragen
/// am Tag.
pub const SPERRE_GILT_MINUTEN: u64 = 15;
/// Takt, in dem [`IosPush::start_sperre_check`] prüft, ob eine Nachfrage fällig ist. Er liest nur
/// die Zeile `ios_push_relais`; das Relais hört davon höchstens alle [`SPERRE_GILT_MINUTEN`].
const SPERRE_CHECK_TAKT: Duration = Duration::from_secs(60);

/// Kollaps-Kennung einer Benachrichtigung bei APNs: eine erneute Zustellung ersetzt die alte, ohne
/// dass Relais oder Apple eine Kennung sehen. Erste 32 Hex-Zeichen von
/// `sha256(server_id + ":" + benachrichtigung_id)`.
pub fn kollaps(server_id: &str, benachrichtigung_id: i64) -> String {
    let hash = Sha256::digest(format!("{server_id}:{benachrichtigung_id}").as_bytes());
    hash.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// Größtes Chiffrat (samt Tag), dessen Umschlag zur Kennung höchstens [`UMSCHLAG_MAX`] Zeichen
/// lang ist. Umschlag = base64url(`{"c":…,"k":…,"n":…}`), base64url ohne Auffüllung hat
/// `ceil(4n/3)` Zeichen.
fn chiffrat_max(kennung: &str) -> usize {
    let kennung_json = serde_json::to_string(kennung).map_or(usize::MAX / 2, |k| k.len());
    // `{"c":"` + C + `","k":` + K + `,"n":"` + 16 + `"}`
    let rest = 6 + 6 + kennung_json + 6 + 16 + 2;
    let json_max = UMSCHLAG_MAX * 3 / 4;
    json_max.saturating_sub(rest) * 3 / 4
}

/// Kürzt `k` passend ([`inhalt::kuerzen`]), verschlüsselt ihn mit dem Schlüssel des Geräts und
/// einer frischen Nonce und liefert den Umschlag für das Relais.
pub fn nutzlast_bauen(
    kennung: &str,
    schluessel: &[u8; 32],
    k: &mut inhalt::Klartext,
) -> Result<String, krypto::KryptoFehler> {
    inhalt::kuerzen(k, chiffrat_max(kennung));
    let klartext = serde_json::to_vec(k).map_err(|e| krypto::KryptoFehler(e.to_string()))?;
    let mut nonce = [0u8; 12];
    openssl::rand::rand_bytes(&mut nonce)?;
    let chiffrat = krypto::verschluesseln(schluessel, kennung, &klartext, nonce)?;
    let umschlag = krypto::umschlag(kennung, &nonce, &chiffrat);
    if umschlag.len() > UMSCHLAG_MAX {
        return Err(krypto::KryptoFehler("Nutzlast zu groß".into()));
    }
    Ok(umschlag)
}

/// iOS-Push über das Relais. Billig zu klonen. `einrichten` öffnet keine Verbindung: das
/// Relais hört erst beim ersten Versand von dieser Instanz.
#[derive(Clone)]
pub struct IosPush {
    inner: Arc<Inner>,
}

struct Inner {
    pool: SqlitePool,
    relais: Url,
    kontakt: Option<String>,
    client: reqwest::Client,
    /// Serialisiert Registrierung und Neuregistrierung, damit parallele Versände nicht je einen
    /// eigenen Zugang anlegen.
    registrierung: tokio::sync::Mutex<()>,
    /// Wann das Relais diesen Server zuletzt abgewiesen hat (`403`), seit dem Start. Davon zählt
    /// die Frist [`SPERRE_GILT_MINUTEN`]; `gesperrt_at` bleibt der Beginn der Sperre, den Band
    /// und Verwaltung als „seit …“ zeigen. Fehlt der Wert (nach einem Neustart), zählt die Frist
    /// ab `gesperrt_at`.
    letzte_abweisung: std::sync::Mutex<Option<std::time::Instant>>,
}

/// Liest eine Antwort des Relais gedeckelt (LLH-2202): Ein übergroßer Rumpf endet am Deckel,
/// statt bis zur Frist von 30 s in den Speicher zu wachsen.
async fn relais_antwort<T: serde::de::DeserializeOwned>(
    antwort: reqwest::Response,
) -> Result<T, RelaisFehler> {
    crate::http_begrenzt::lies_json_begrenzt(antwort, crate::http_begrenzt::DECKEL_RELAIS)
        .await
        .map_err(|e| RelaisFehler::Antwort(e.to_string()))
}

impl crate::ios_push::IosVersand for IosPush {
    fn versenden(&self, sendungen: Vec<IosSendung>) {
        IosPush::versenden(self, sendungen);
    }

    fn versenden_helfer(
        &self,
        auftrag_id: i64,
        sendungen: Vec<(
            crate::helfer::push::HelferPushAnmeldung,
            crate::helfer::pager::PagerKlartext,
        )>,
    ) {
        IosPush::versenden_helfer(self, auftrag_id, sendungen);
    }

    fn versenden_helfer_alarm(
        &self,
        alarm_id: i64,
        live: crate::live::LiveHub,
        sendungen: Vec<(
            crate::helfer::push::HelferGeraetPush,
            crate::helfer::pager::PagerKlartext,
        )>,
    ) {
        IosPush::versenden_helfer_alarm(self, alarm_id, live, sendungen);
    }
}

impl IosPush {
    /// Der am Live-Hub eingerichtete Versand (`--ios-push`), falls es einen gibt. Fach A und B
    /// kennen ihn nur als [`crate::ios_push::IosVersand`] (LLH-2699, LLH-2700, ADR-0204).
    pub fn am_live(live: &crate::live::LiveHub) -> Option<&IosPush> {
        let versand: &dyn std::any::Any = live.ios_push()?;
        versand.downcast_ref::<IosPush>()
    }

    /// Richtet den Client ein (nur `https`). `kontakt` ist der Betreiberkontakt für das Relais.
    pub fn einrichten(
        pool: SqlitePool,
        relais: Url,
        kontakt: Option<String>,
    ) -> anyhow::Result<Self> {
        Self::bauen(pool, relais, kontakt, true)
    }

    /// Wie [`Self::einrichten`], erlaubt aber `http` für ein lokales Relais-Doppel.
    pub fn einrichten_fuer_test(pool: SqlitePool, relais: Url) -> anyhow::Result<Self> {
        Self::bauen(pool, relais, None, false)
    }

    fn bauen(
        pool: SqlitePool,
        relais: Url,
        kontakt: Option<String>,
        nur_https: bool,
    ) -> anyhow::Result<Self> {
        if nur_https && relais.scheme() != "https" {
            anyhow::bail!("das Relais verlangt https");
        }
        let client = crate::ausgehend::client_builder(crate::ausgehend::Zweck::IosPush)
            .timeout(RELAIS_FRIST)
            .connect_timeout(Duration::from_secs(5))
            .redirect(reqwest::redirect::Policy::none())
            .https_only(nur_https)
            .no_gzip()
            .build()?;
        Ok(Self {
            inner: Arc::new(Inner {
                pool,
                relais,
                kontakt,
                client,
                registrierung: tokio::sync::Mutex::new(()),
                letzte_abweisung: std::sync::Mutex::new(None),
            }),
        })
    }

    /// Versendet die Sendungen an alle Geräte ihrer Nutzer, in einem eigenen Task: der Aufrufer
    /// (`benachrichtigung::ausliefern` nach dem Commit) wartet nie auf das Relais.
    pub fn versenden(&self, sendungen: Vec<IosSendung>) -> tokio::task::JoinHandle<()> {
        let ios = self.clone();
        tokio::spawn(async move { ios.versenden_jetzt(sendungen).await })
    }

    /// Kern von [`Self::versenden`], im aufrufenden Task. Ohne passende Anmeldung kein Kontakt
    /// zum Relais. Je Anmeldung ein eigener Klartext und eine eigene Verschlüsselung, gebündelt je
    /// 100 an das Relais; ein Token, das das Relais als ungültig meldet, löscht die Anmeldung. Kein
    /// Wiederholen.
    pub async fn versenden_jetzt(&self, sendungen: Vec<IosSendung>) {
        if sendungen.is_empty() {
            return;
        }
        let pool = &self.inner.pool;
        let ids: Vec<i64> = sendungen.iter().map(|s| s.benutzer_id).collect();
        let anmeldungen = match repo::anmeldungen_von(pool, &ids).await {
            Ok(a) => a,
            Err(e) => return fehler_melden("Anmeldungen nicht lesbar", &e),
        };
        let auftraege: Vec<(Anmeldung, &IosSendung)> = anmeldungen
            .into_iter()
            .filter_map(|a| {
                let s = sendungen.iter().find(|s| s.benutzer_id == a.benutzer_id)?;
                soll_senden(&a, s).then_some((a, s))
            })
            .collect();
        if auftraege.is_empty() {
            return;
        }
        let zugang = match self.zugang().await {
            Ok(Some(z)) => z,
            // Gesperrt: das hat `senden` schon gemeldet, es geht nichts hinaus.
            Ok(None) => return,
            Err(e) => return fehler_melden("Relais nicht erreichbar", &e),
        };
        let benutzer = match personen(pool, &ids).await {
            Ok(b) => b,
            Err(e) => return fehler_melden("Empfänger nicht lesbar", &e),
        };
        // Je Nutzer und Wahl einmal gebildet; jedes Gerät bekommt seine eigene Verschlüsselung.
        let mut texte: HashMap<(i64, bool), Option<inhalt::Klartext>> = HashMap::new();
        let mut ziele: Vec<(i64, String)> = Vec::new();
        let mut nachrichten: Vec<RelaisNachricht> = Vec::new();
        for (a, s) in auftraege {
            let Some(person) = benutzer.get(&a.benutzer_id) else {
                continue;
            };
            let Some(umgebung) = umgebung(&a.umgebung) else {
                continue;
            };
            let Some(schluessel) =
                krypto::b64_lesen(&a.schluessel).and_then(|b| <[u8; 32]>::try_from(b).ok())
            else {
                continue;
            };
            let schluessel_text = (a.benutzer_id, a.inhalt);
            let text = match texte.get(&schluessel_text) {
                Some(t) => t.clone(),
                None => {
                    let t = match inhalt::klartext(pool, person, &s.ereignis, a.inhalt).await {
                        Ok(t) => Some(t),
                        Err(e) => {
                            fehler_melden("Text der Benachrichtigung nicht gebildet", &e);
                            None
                        }
                    };
                    texte.insert(schluessel_text, t.clone());
                    t
                }
            };
            let Some(mut k) = text else {
                continue;
            };
            let nutzlast = match nutzlast_bauen(&a.kennung, &schluessel, &mut k) {
                Ok(n) => n,
                Err(e) => {
                    fehler_melden("Nutzlast nicht verschlüsselt", &e);
                    continue;
                }
            };
            nachrichten.push(RelaisNachricht {
                token: a.token.clone(),
                umgebung,
                stufe: if s.alarm {
                    Stufe::Alarm
                } else {
                    Stufe::Hinweis
                },
                kollaps: Some(kollaps(&zugang.server_id, s.ereignis.benachrichtigung_id)),
                nutzlast,
                thema: None,
            });
            ziele.push((a.id, a.token));
        }
        for (teil, ziele) in nachrichten.chunks(JE_AUFRUF).zip(ziele.chunks(JE_AUFRUF)) {
            match self.senden(teil).await {
                Ok(ergebnisse) => {
                    for ((id, token), e) in ziele.iter().zip(ergebnisse) {
                        match e {
                            RelaisErgebnis::Zugestellt => {}
                            RelaisErgebnis::TokenUngueltig => {
                                if let Err(e) = repo::erloschen(pool, *id, token).await {
                                    fehler_melden("Erloschene Anmeldung nicht gelöscht", &e);
                                }
                            }
                            RelaisErgebnis::Gedrosselt | RelaisErgebnis::Fehler => {
                                fehler_melden("Relais stellt nicht zu", &format!("{e:?}"));
                            }
                        }
                    }
                }
                // Gesperrt oder gedrosselt: der Rest käme genauso wenig an.
                Err(e @ (RelaisFehler::Gesperrt | RelaisFehler::Gedrosselt)) => {
                    return fehler_melden("Relais nimmt nichts an", &e);
                }
                Err(e) => fehler_melden("Relais nicht erreichbar", &e),
            }
        }
    }

    /// Ein Schritt der Nachfrage (LLH-2338, ADR-0163): Steht eine Sperre des Relais und ist ihre
    /// Frist abgelaufen, fragt ein leeres `senden` nach, ob der Server entsperrt ist; nimmt das
    /// Relais an, fällt die Sperre, und Band, Hinweis und Warnungen verschwinden ohne echten
    /// Versand. Ohne Zugang, ohne Sperre und in der Frist kein Kontakt.
    pub async fn check_sperre(&self) {
        let zugang = match repo::relais_zugang(&self.inner.pool).await {
            Ok(z) => z,
            Err(e) => return fehler_melden("Sperre nicht lesbar", &e),
        };
        if !zugang.is_some_and(|z| z.gesperrt) {
            return;
        }
        match self.senden(&[]).await {
            // Gesperrt hat `senden` schon vermerkt (oder die Frist läuft noch).
            Ok(_) | Err(RelaisFehler::Gesperrt) => {}
            Err(e) => fehler_melden("Nachfrage beim Relais", &e),
        }
    }

    /// Startet die Nachfrage: jede Minute ein [`Self::check_sperre`], solange der Prozess läuft.
    pub fn start_sperre_check(&self) {
        let ios = self.clone();
        tokio::spawn(async move {
            let mut takt = tokio::time::interval(SPERRE_CHECK_TAKT);
            takt.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                takt.tick().await;
                ios.check_sperre().await;
            }
        });
    }

    fn url(&self, pfad: &str) -> Result<Url, RelaisFehler> {
        self.inner
            .relais
            .join(pfad)
            .map_err(|e| RelaisFehler::Antwort(e.to_string()))
    }

    /// Der gespeicherte Zugang; fehlt er, registriert sich der Server beim Relais
    /// (`POST /v1/server`) und speichert ihn. `None`, solange die Frist einer Sperre des Relais
    /// läuft ([`Self::frist_laeuft`]): dann kein Kontakt. Nach Ablauf liefert sie den Zugang
    /// (`gesperrt` gesetzt), damit [`Self::senden`] es einmal versucht.
    async fn zugang(&self) -> Result<Option<RelaisZugang>, RelaisFehler> {
        let _sperre = self.inner.registrierung.lock().await;
        let gespeichert = repo::relais_zugang(&self.inner.pool)
            .await
            .map_err(|e| RelaisFehler::Speicher(e.to_string()))?;
        match gespeichert {
            Some(z) if z.gesperrt && self.frist_laeuft(&z) => Ok(None),
            Some(z) => Ok(Some(z)),
            None => self.registrieren().await.map(Some),
        }
    }

    /// Ob die Frist [`SPERRE_GILT_MINUTEN`] eines gesperrten Zugangs noch läuft: ab der letzten
    /// Abweisung seit dem Start, sonst ab `gesperrt_at` (`sperre_abgelaufen` aus der Datenbank).
    fn frist_laeuft(&self, zugang: &RelaisZugang) -> bool {
        let letzte = *self
            .inner
            .letzte_abweisung
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        match letzte {
            Some(t) => t.elapsed() < Duration::from_secs(SPERRE_GILT_MINUTEN * 60),
            None => !zugang.sperre_abgelaufen,
        }
    }

    fn set_letzte_abweisung(&self, wert: Option<std::time::Instant>) {
        *self
            .inner
            .letzte_abweisung
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = wert;
    }

    /// Registriert den Server neu und speichert den Zugang. Der Aufrufer hält die Sperre.
    async fn registrieren(&self) -> Result<RelaisZugang, RelaisFehler> {
        let anfrage = RegistrierungAnfrage {
            kontakt: self.inner.kontakt.as_deref(),
            version: crate::instanz::softwarestand(),
        };
        let antwort = self
            .inner
            .client
            .post(self.url("/v1/server")?)
            .json(&anfrage)
            .send()
            .await
            .map_err(|e| RelaisFehler::Netz(e.without_url().to_string()))?;
        if !antwort.status().is_success() {
            return Err(RelaisFehler::Antwort(format!(
                "Registrierung: {}",
                antwort.status()
            )));
        }
        let a: RegistrierungAntwort = relais_antwort(antwort).await?;
        let zugang = RelaisZugang {
            server_id: a.server_id,
            geheimnis: a.geheimnis,
            gesperrt: false,
            sperre_abgelaufen: false,
        };
        repo::relais_zugang_speichern(&self.inner.pool, &zugang)
            .await
            .map_err(|e| RelaisFehler::Speicher(e.to_string()))?;
        tracing::info!("iOS-Push: am Relais angemeldet");
        Ok(zugang)
    }

    /// Ersetzt einen vom Relais abgewiesenen Zugang durch einen neuen. Hat inzwischen ein
    /// anderer Versand ihn ersetzt, gilt dessen Zugang.
    async fn neu_registrieren(
        &self,
        abgewiesen: &RelaisZugang,
    ) -> Result<RelaisZugang, RelaisFehler> {
        let _sperre = self.inner.registrierung.lock().await;
        let aktuell = repo::relais_zugang(&self.inner.pool)
            .await
            .map_err(|e| RelaisFehler::Speicher(e.to_string()))?;
        if let Some(z) = aktuell {
            if z.server_id != abgewiesen.server_id {
                return Ok(z);
            }
        }
        repo::relais_zugang_loeschen(&self.inner.pool)
            .await
            .map_err(|e| RelaisFehler::Speicher(e.to_string()))?;
        self.registrieren().await
    }

    /// Schickt `nachrichten` an das Relais (`POST /v1/senden`, höchstens 100 je Aufruf, Aufgabe
    /// des Aufrufers). Ergebnis: je Nachricht ein [`RelaisErgebnis`], in Eingabe-Reihenfolge.
    ///
    /// - Ohne Zugang meldet sich der Server zuerst an (einmalig, dann gespeichert).
    /// - `401` (Zugang dem Relais unbekannt): Zugang verwerfen, einmal neu anmelden und
    ///   wiederholen; weist das Relais auch den neuen ab, `Abgewiesen`.
    /// - `403` (gesperrt): Sperre merken (der Beginn bleibt), beim Beginn warnen, `Gesperrt`;
    ///   keine Neuanmeldung und [`SPERRE_GILT_MINUTEN`] lang kein Kontakt. Danach versucht der
    ///   nächste Versand es einmal mit dem gespeicherten Zugang; nimmt das Relais ihn an, fällt
    ///   die Sperre. Eine leere `nachrichten`-Liste ist die Nachfrage aus [`Self::check_sperre`].
    /// - `429`: `Gedrosselt`, nichts wird wiederholt.
    ///
    /// Der Aufrufer wartet nie darauf, dass dies gelingt (`tokio::spawn`); Token und Nutzlast
    /// stehen in keinem Log.
    pub(crate) async fn senden(
        &self,
        nachrichten: &[RelaisNachricht],
    ) -> Result<Vec<RelaisErgebnis>, RelaisFehler> {
        let Some(mut zugang) = self.zugang().await? else {
            return Err(RelaisFehler::Gesperrt);
        };
        let mut neu_versucht = false;
        loop {
            let antwort = self
                .inner
                .client
                .post(self.url("/v1/senden")?)
                .bearer_auth(format!("{}.{}", zugang.server_id, zugang.geheimnis))
                .timeout(RELAIS_SENDEN_FRIST)
                .json(&SendenAnfrage { nachrichten })
                .send()
                .await
                .map_err(|e| RelaisFehler::Netz(e.without_url().to_string()))?;
            match antwort.status() {
                s if s.is_success() => {
                    let a: SendenAntwort = relais_antwort(antwort).await?;
                    if a.ergebnisse.len() != nachrichten.len() {
                        return Err(RelaisFehler::Antwort("falsche Anzahl Ergebnisse".into()));
                    }
                    if zugang.gesperrt {
                        self.set_letzte_abweisung(None);
                        // Zugestellt ist schon; die Ergebnisse gehen auch ohne Speicher zurück.
                        match repo::relais_sperre_aufheben(&self.inner.pool, &zugang.server_id)
                            .await
                        {
                            Ok(()) => {
                                tracing::info!("iOS-Push: das Relais nimmt diesen Server wieder an")
                            }
                            Err(e) => fehler_melden("Sperre nicht aufgehoben", &e),
                        }
                    }
                    return Ok(a.ergebnisse);
                }
                StatusCode::UNAUTHORIZED if !neu_versucht => {
                    neu_versucht = true;
                    zugang = self.neu_registrieren(&zugang).await?;
                }
                StatusCode::UNAUTHORIZED => return Err(RelaisFehler::Abgewiesen),
                StatusCode::FORBIDDEN => {
                    self.set_letzte_abweisung(Some(std::time::Instant::now()));
                    repo::relais_gesperrt_setzen(&self.inner.pool)
                        .await
                        .map_err(|e| RelaisFehler::Speicher(e.to_string()))?;
                    if zugang.gesperrt {
                        tracing::debug!("iOS-Push: das Relais sperrt diesen Server weiter");
                    } else {
                        tracing::warn!(
                            "iOS-Push: das Relais hat diesen Server gesperrt; bis zum nächsten \
                             Versuch in {SPERRE_GILT_MINUTEN} Minuten wird nichts gesendet"
                        );
                    }
                    return Err(RelaisFehler::Gesperrt);
                }
                StatusCode::TOO_MANY_REQUESTS => return Err(RelaisFehler::Gedrosselt),
                s => return Err(RelaisFehler::Antwort(format!("Senden: {s}"))),
            }
        }
    }
}

/// Ob die Sendung an dieses Gerät geht: ein Alarm immer, ein Hinweis nur, wenn seine Art auf
/// dem Gerät nicht stumm ist (wie `web_push::soll_senden`).
pub fn soll_senden(a: &Anmeldung, s: &IosSendung) -> bool {
    s.alarm || !a.ist_stumm(s.ereignis.art)
}

fn umgebung(wert: &str) -> Option<Umgebung> {
    match wert {
        "sandbox" => Some(Umgebung::Sandbox),
        "production" => Some(Umgebung::Production),
        _ => None,
    }
}

/// Die aktiven Personenkonten unter `ids` (ohne Gerätekonten), wie die Empfängerauflösung sie
/// liest.
pub async fn personen(
    pool: &SqlitePool,
    ids: &[i64],
) -> Result<HashMap<i64, Benutzer>, sqlx::Error> {
    let liste = serde_json::to_string(ids).expect("ID-Liste serialisierbar");
    let konten = sqlx::query_as::<_, Benutzer>(
        "SELECT b.id, b.org_id, b.anzeigename, b.benutzername, b.passwort_hash, \
                b.system_rolle, b.org_rolle, b.aktiv, b.erstellt_at, b.neue_oberflaeche \
         FROM benutzer b WHERE b.id IN (SELECT value FROM json_each(?)) AND b.aktiv = 1 \
           AND NOT EXISTS (SELECT 1 FROM geraet_kopplung g WHERE g.benutzer_id = b.id)",
    )
    .bind(liste)
    .fetch_all(pool)
    .await?;
    Ok(konten.into_iter().map(|b| (b.id, b)).collect())
}

/// Eine gedrosselte Warnzeile des Versands. Nie mit Token, Schlüssel oder Nutzlast: `fehler`
/// ist ein Fehler des Relais, der Datenbank oder der Verschlüsselung.
fn fehler_melden(was: &str, fehler: &dyn std::fmt::Display) {
    static FEHLER: Sammelzeile = Sammelzeile::neu();
    if let Some(f) = FEHLER.zaehlen() {
        tracing::warn!(
            fehler = %fehler,
            anzahl = f.anzahl,
            seit_s = f.seit_s,
            "iOS-Push: {was}, Sammelzeile"
        );
    }
}

#[cfg(test)]
mod tests;
