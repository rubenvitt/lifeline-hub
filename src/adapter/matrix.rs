//! Client der Matrix-Anbindung (LLH-2094, Design-Doc
//! `docs/superpowers/specs/2026-11-25-ntaizave-ausgang-matrix-design.md`, Abschnitte 3–5).
//!
//! Je Anbindung hält der Prozess höchstens einen `matrix_sdk::Client` ([`Clients`]), hinter einer
//! `tokio::sync::Mutex`: Prüflauf und Ausgangskorb teilen ihn, nie öffnen zwei Clients denselben
//! Schlüsselspeicher. Der Speicher liegt in `<basis>/<adapter_id>/` (verschlüsseltes SQLite von
//! `matrix-sdk-sqlite`, Passphrase aus dem Platz `speicher_passphrase`). Eine Merkdatei
//! [`GERAET_DATEI`] darin nennt Nutzer und Gerät, für die er angelegt wurde: gehört das Token zu
//! einem anderen Gerät, wird der Speicher nicht geöffnet (`SchluesselPassenNicht`). Ebenso, wenn
//! er fehlt, der Server für das Gerät aber schon Schlüssel kennt (Restore, Umzug). Neues Token,
//! neuer Homeserver und gelöschte Anbindung verwerfen Client und Verzeichnis
//! ([`Clients::verwerfen`]); eine Prüfung endet spätestens nach [`PRUEF_ZEITLIMIT`].
//!
//! Schließen (`schliesse`): vor jedem Loslassen und vor dem Löschen des Verzeichnisses schließt
//! `Client::pause` die Speicher des alten Clients; das schaltet auch seine Send-Queue ab, er
//! sendet danach nichts mehr. Gelöscht wird erst, wenn kein Hintergrund-Task ihn mehr hält
//! (`FREIGABE_WARTEZEIT`); sonst bleibt das Verwerfen vorgemerkt.
//!
//! Fehlerklassen: Datei-IO am Verzeichnis, ein gescheitertes Schließen oder Löschen, eine Panik
//! im Räumen, ein Bau des Clients, der nicht am SDK-Speicher selbst scheitert, und zur Laufzeit
//! Sperre, Zustands-, Ereignis- und Medienspeicher des SDK sowie Datei-IO sind
//! [`MatrixFehler::Speicher`] (vorübergehend, ein Versand bleibt im Wiederholungsfenster);
//! [`MatrixFehler::Verschluesselung`] bleibt Fehlern der Krypto und des Schlüsselspeichers
//! (Passphrase, Inhalt, Krypto-Zustand) und ist beim Prüfen ein Eingriff
//! (`AdapterFehler::SchluesselspeicherUnlesbar`, LLH-2145). 403/404 des eigenen `keys/query` ist
//! [`MatrixFehler::SchluesselabgleichVerweigert`], 403/404 erst beim Senden in einen Raum, in dem
//! der Bot Mitglied ist, [`MatrixFehler::SendenVerweigert`]: beides ist kein „kein Zutritt“.
//!
//! Netz: matrix-sdk bekommt unseren `reqwest::Client` aus [`ziel::client_builder_mit_zielschutz`]
//! (filternder Resolver, keine Weiterleitung, nur `https`); die Homeserver-URL besteht vorher
//! `check_url`. Kein `.well-known`, keine Wiederholung im SDK (das macht der Ausgangskorb).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, SystemTime};

use age::secrecy::{ExposeSecret, SecretString};
use futures::future::BoxFuture;
use matrix_sdk::authentication::matrix::MatrixSession;
use matrix_sdk::authentication::SessionTokens;
use matrix_sdk::config::{RequestConfig, SyncSettings};
use matrix_sdk::encryption::CryptoStoreError;
use matrix_sdk::ruma::api::client::filter::{Filter, FilterDefinition, RoomFilter};
use matrix_sdk::ruma::api::client::sync::sync_events::v3::Filter as SyncFilter;
use matrix_sdk::ruma::api::error::{ErrorKind, RetryAfter};
use matrix_sdk::ruma::{OwnedDeviceId, OwnedUserId};
use matrix_sdk::{HttpError, SessionMeta};
use matrix_sdk_crypto::CollectStrategy;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::ziel;
use super::zustand::AdapterFehler;
use crate::public_api::webhook::ziel::{check_url, fehler_art};
use crate::public_api::webhook::WebhookFehler;

/// Name der Merkdatei im Speicherverzeichnis: für welchen Nutzer und welches Gerät es angelegt ist.
pub const GERAET_DATEI: &str = "geraet.json";

/// Zeitlimit einer einzelnen Anfrage des SDK (Spec Abschnitt 5).
pub const ANFRAGE_ZEITLIMIT: Duration = Duration::from_secs(30);

/// Gesamtzeitlimit des HTTP-Clients; das gilt für Uploads, die eigene Anfrage-Limits setzen.
pub const UPLOAD_ZEITLIMIT: Duration = Duration::from_secs(120);

/// Frist einer ganzen Prüfung, samt Warten auf den Client: „Verbindung prüfen“ bleibt so unter
/// dem Zeitbudget eines Requests (`zulassung::REQUEST_BUDGET`).
pub const PRUEF_ZEITLIMIT: Duration = Duration::from_secs(45);

/// Wie lange das Schließen höchstens darauf wartet, dass ein Hintergrund-Task des SDK den alten
/// Client loslässt; danach scheitert der Zugriff mit [`MatrixFehler::Zeit`] (der nächste wartet
/// weiter), nie wird ein Speicher gelöscht oder neu geöffnet, solange der alte Client lebt.
const FREIGABE_WARTEZEIT: Duration = Duration::from_secs(10);

/// Deckel für die Antwort von `whoami` (ein kleines JSON-Objekt).
const WHOAMI_DECKEL: usize = 16 * 1024;

/// Deckel für die Antwort von `keys/query` für ein einzelnes Gerät (samt Cross-Signing-Schlüsseln).
const SCHLUESSEL_DECKEL: usize = 256 * 1024;

/// Das Ziel einer Matrix-Anbindung, aus Einstellungen und Geheimnissen. `Debug` nennt keine
/// Geheimnisse.
pub struct MatrixZiel {
    pub homeserver: Url,
    pub access_token: SecretString,
    pub passphrase: SecretString,
    pub lan_erlaubt: bool,
    pub adapter_id: String,
}

impl std::fmt::Debug for MatrixZiel {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MatrixZiel")
            .field("homeserver", &self.homeserver.as_str())
            .field("lan_erlaubt", &self.lan_erlaubt)
            .field("adapter_id", &self.adapter_id)
            .finish_non_exhaustive()
    }
}

/// Warum ein Zugriff auf den Homeserver scheiterte. Nur Codes, nie Text des Servers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MatrixFehler {
    /// Token ungültig oder abgelaufen (401, `M_UNKNOWN_TOKEN`).
    Token,
    /// Keine Verbindung, abgebrochen, TLS, oder der Homeserver hatte einen Fehler (5xx).
    Netz,
    /// Keine Antwort im Zeitlimit.
    Zeit,
    /// Name nicht auflösbar.
    Dns,
    /// Das Ziel liegt in einem gesperrten Netz (Zielschutz).
    ZielIntern,
    /// Zu viele Anfragen (429), mit der Wartezeit des Servers, falls er eine nannte.
    RateLimit(Option<Duration>),
    /// Verboten (403, `M_FORBIDDEN`).
    Verboten,
    /// Nicht gefunden (404).
    NichtGefunden,
    /// Zu groß (413, `M_TOO_LARGE`).
    ZuGross,
    /// Verschlüsseln gescheitert, oder der Schlüsselspeicher des SDK selbst (Passphrase, Inhalt,
    /// Krypto-Zustand).
    Verschluesselung,
    /// Das Speicherverzeichnis oder der Client ließ sich vorübergehend nicht nutzen: Datei-IO am
    /// Verzeichnis, Schließen oder Löschen des Speichers, Bau des Clients außerhalb der Krypto
    /// (Panik im Räumen eingeschlossen). Ein Problem des Hubs, kein Grund, den Versand aufzugeben.
    Speicher,
    /// Der Schlüsselspeicher gehört zu einem anderen Gerät als dem des Tokens.
    SchluesselPassenNicht,
    /// Der Homeserver verweigert den eigenen Schlüsselabgleich (`keys/query` beim ersten Öffnen
    /// des Speichers mit 403 oder 404, LLH-2145): ein Eingriff an Konto oder Homeserver.
    SchluesselabgleichVerweigert,
    /// 403 oder 404 beim Senden in einen Raum, in dem der Bot schon Mitglied ist (LLH-2145). Das
    /// Senden selbst oder die Schlüsselverteilung, die das SDK dabei macht (`keys/query`,
    /// `keys/claim`, `sendToDevice`); welcher Endpunkt es war, sagt das SDK nicht.
    SendenVerweigert(u16),
    /// Der Homeserver nennt keine Grenze für Dateien (`m.upload.size` fehlt); ohne sie lädt das
    /// SDK keine Anlage hoch.
    KeineUploadGrenze,
    /// Die Antwort ließ sich nicht einordnen.
    Antwort,
}

impl MatrixFehler {
    /// Status des Homeservers, wenn der Fehler einen bedeutet.
    pub fn status(&self) -> Option<u16> {
        match self {
            MatrixFehler::Token => Some(401),
            MatrixFehler::Verboten => Some(403),
            MatrixFehler::NichtGefunden => Some(404),
            MatrixFehler::ZuGross => Some(413),
            MatrixFehler::RateLimit(_) => Some(429),
            MatrixFehler::SendenVerweigert(status) => Some(*status),
            _ => None,
        }
    }
}

impl From<MatrixFehler> for AdapterFehler {
    fn from(f: MatrixFehler) -> Self {
        match f {
            // 401 und 403 sind beim Prüfen „Zugang abgelehnt“, wie `ziel::fehler_aus_status`.
            MatrixFehler::Token
            | MatrixFehler::Verboten
            | MatrixFehler::SchluesselabgleichVerweigert
            | MatrixFehler::SendenVerweigert(_) => AdapterFehler::Abgelehnt,
            MatrixFehler::SchluesselPassenNicht => AdapterFehler::SchluesselPassenNicht,
            // Passphrase, Inhalt oder Krypto-Zustand: ohne Eingriff geht es nicht weiter.
            MatrixFehler::Verschluesselung => AdapterFehler::SchluesselspeicherUnlesbar,
            MatrixFehler::Netz => AdapterFehler::Verbindung,
            MatrixFehler::Zeit => AdapterFehler::Zeitueberschreitung,
            MatrixFehler::Dns => AdapterFehler::Dns,
            MatrixFehler::ZielIntern => AdapterFehler::ZielIntern,
            MatrixFehler::Speicher => AdapterFehler::Intern,
            MatrixFehler::RateLimit(_)
            | MatrixFehler::NichtGefunden
            | MatrixFehler::ZuGross
            | MatrixFehler::KeineUploadGrenze
            | MatrixFehler::Antwort => AdapterFehler::AntwortUngueltig,
        }
    }
}

/// Was die letzte erfolgreiche Prüfung fand. Liegt nur im Speicher ([`Clients::befund`]); der
/// Versand (Upload-Grenze) und die Verwaltung (Gerät) lesen es dort.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pruefbefund {
    pub user_id: String,
    pub device_id: String,
    /// Das Gerät ist per Cross-Signing signiert und der Bot hält die Schlüssel dafür.
    pub cross_signing: bool,
    /// Größte erlaubte Datei des Homeservers (`m.upload.size`), falls er sie nennt.
    pub upload_max: Option<u64>,
}

/// Nutzer und Gerät des Tokens (`whoami`), wie in der Merkdatei.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Geraet {
    user_id: String,
    device_id: String,
}

struct Offen {
    client: matrix_sdk::Client,
    /// Fingerabdruck von Homeserver, Token, Passphrase und LAN-Ausnahme: ändert sich einer, wird
    /// der Client neu gebaut.
    stand: [u8; 32],
    geraet: Geraet,
}

/// Was unter der Sperre einer Anbindung liegt. Alles, was ein abgebrochener Zugriff noch schuldig
/// ist, steht hier (nicht in lokalen Variablen), damit der nächste Halter es zu Ende führt.
#[derive(Default)]
struct Zugriff {
    offen: Option<Offen>,
    /// Ein Client, dessen Speicher noch zu schließen ist ([`schliesse`]). Er bleibt hier stark
    /// gehalten, bis die Speicher zu sind: bricht das Schließen ab, schließt der nächste Halter.
    schliessen: Option<matrix_sdk::Client>,
    /// Ein geschlossener Client, den womöglich noch ein Hintergrund-Task des SDK hält. Bevor ein
    /// neuer Client den Speicher öffnet oder das Verzeichnis fällt, muss er ganz los sein.
    alt: Option<matrix_sdk::WeakClient>,
}

type Sperre = tokio::sync::OwnedMutexGuard<Zugriff>;

/// Was der Prozess je Anbindung hält. Der Client liegt hinter der `tokio`-Mutex (Zugriffe
/// nacheinander); der Befund hinter einer eigenen kleinen Sperre, damit Lesen nie hinter einem
/// langen Versand wartet.
#[derive(Default)]
struct Eintrag {
    zugriff: Arc<tokio::sync::Mutex<Zugriff>>,
    befund: std::sync::Mutex<Option<Pruefbefund>>,
    /// Vorgemerkt von [`Clients::verwerfen`] als Generation (0: nichts vorgemerkt; jedes Verwerfen
    /// zählt hoch): wer als Nächstes an den Client kommt, verwirft ihn und löscht das Verzeichnis,
    /// bevor er etwas anderes tut. [`raeume`] setzt nur die Generation zurück, die es zu Beginn
    /// sah, und erst, wenn das Verzeichnis wirklich weg ist; ein Verwerfen währenddessen bleibt
    /// vorgemerkt.
    verwerfen: AtomicU64,
}

impl Eintrag {
    fn set_befund(&self, befund: Option<Pruefbefund>) {
        *self.befund.lock().expect("Befund nicht vergiftet") = befund;
    }
}

/// Die Matrix-Clients des Prozesses, je Anbindung höchstens einer (`AppState.adapter.matrix`).
pub struct Clients {
    basis: PathBuf,
    zielschutz: bool,
    http: [OnceLock<reqwest::Client>; 2],
    eintraege: std::sync::Mutex<HashMap<String, Arc<Eintrag>>>,
}

impl std::fmt::Debug for Clients {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Clients")
            .field("basis", &self.basis)
            .field("zielschutz", &self.zielschutz)
            .finish_non_exhaustive()
    }
}

/// Ohne Pfad (Tests, die keinen Matrix-Client bauen): ein Verzeichnis unter dem Temp-Verzeichnis
/// des Prozesses. Produktiv setzt `main` `<DB-Verzeichnis>/matrix` (`config::default_matrix_dir`).
impl Default for Clients {
    fn default() -> Self {
        Clients::new(
            std::env::temp_dir().join(format!("lifeline-hub-matrix-{}", std::process::id())),
        )
    }
}

impl Clients {
    /// `basis`: `<DB-Verzeichnis>/matrix`; je Anbindung ein Unterverzeichnis.
    pub fn new(basis: PathBuf) -> Self {
        Clients {
            basis,
            zielschutz: true,
            http: Default::default(),
            eintraege: Default::default(),
        }
    }

    /// Nur für Tests gegen einen nachgebauten Homeserver auf `http://127.0.0.1`: ohne Zielschutz
    /// (weder `check_url` noch filternder Resolver noch nur `https`). Kein Produktivpfad.
    pub fn ohne_zielschutz_fuer_tests(basis: PathBuf) -> Self {
        Clients {
            zielschutz: false,
            ..Clients::new(basis)
        }
    }

    /// Das Speicherverzeichnis einer Anbindung; `None` für eine Kennung, die kein Verzeichnisname
    /// sein darf (Kennungen sind UUIDs).
    pub fn verzeichnis(&self, adapter_id: &str) -> Option<PathBuf> {
        let gueltig = !adapter_id.is_empty()
            && adapter_id.len() <= 64
            && adapter_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
        gueltig.then(|| self.basis.join(adapter_id))
    }

    fn eintrag(&self, adapter_id: &str) -> Arc<Eintrag> {
        self.eintraege
            .lock()
            .expect("Clients nicht vergiftet")
            .entry(adapter_id.to_string())
            .or_default()
            .clone()
    }

    fn http(&self, lan_erlaubt: bool) -> reqwest::Client {
        self.http[usize::from(lan_erlaubt)]
            .get_or_init(|| {
                let bauplan = if self.zielschutz {
                    ziel::client_builder_mit_zielschutz(lan_erlaubt)
                } else {
                    ziel::client_builder_ohne_zielschutz_fuer_tests()
                };
                bauplan
                    .timeout(UPLOAD_ZEITLIMIT)
                    .build()
                    .expect("Matrix-Client baubar")
            })
            .clone()
    }

    /// Sperrt den Client der Anbindung; ist ein Verwerfen vorgemerkt, erledigt es der Halter der
    /// Sperre zuerst. Das Verwerfen läuft in einem eigenen Task, der die Sperre hält: bricht der
    /// Aufrufer ab (Frist), endet nur sein Warten, nie das Verwerfen halb. Scheitert es (alter
    /// Client nicht frei: `Zeit`; Speicher nicht zu schließen, Verzeichnis nicht löschbar, Panik
    /// im Räumen: `Speicher`), bleibt es vorgemerkt, und der Zugriff scheitert vorübergehend,
    /// statt einen Speicher zu öffnen, der fallen soll.
    async fn sperre(
        &self,
        adapter_id: &str,
        eintrag: &Arc<Eintrag>,
    ) -> Result<Sperre, MatrixFehler> {
        let mut sperre = eintrag.zugriff.clone().lock_owned().await;
        // Kam während des Räumens ein Verwerfen dazu, räumt derselbe Halter noch einmal, bevor
        // er einen Speicher öffnet.
        loop {
            let generation = eintrag.verwerfen.load(Ordering::SeqCst);
            if generation == 0 {
                return Ok(sperre);
            }
            let task = tokio::spawn(raeume(
                eintrag.clone(),
                sperre,
                self.verzeichnis(adapter_id),
                adapter_id.to_string(),
                generation,
            ));
            sperre = task.await.unwrap_or_else(|err| {
                tracing::error!(adapter = adapter_id, "Matrix: Verwerfen abgebrochen: {err}");
                Err(MatrixFehler::Speicher)
            })?;
        }
    }

    /// Führt `f` mit dem Client der Anbindung aus; baut ihn bei Bedarf (Token prüfen, Speicher
    /// öffnen, Sitzung herstellen). Zugriffe auf dieselbe Anbindung laufen nacheinander.
    pub async fn mit_client<T>(
        &self,
        ziel: &MatrixZiel,
        f: impl for<'c> FnOnce(&'c matrix_sdk::Client) -> BoxFuture<'c, T>,
    ) -> Result<T, MatrixFehler> {
        let eintrag = self.eintrag(&ziel.adapter_id);
        let mut zugriff = self.sperre(&ziel.adapter_id, &eintrag).await?;
        let client = self.oeffne(&eintrag, &mut zugriff, ziel, None).await?;
        Ok(f(&client).await)
    }

    /// Verwirft den Client der Anbindung und löscht ihr Speicherverzeichnis (neues Token, neuer
    /// Homeserver, Anbindung gelöscht). Der Aufruf merkt das Verwerfen sofort vor, noch bevor die
    /// Zukunft läuft; sie wartet dann, bis ein laufender Zugriff fertig ist, und erledigt es. Wird
    /// sie nicht abgewartet (Frist des Requests), erledigt es der nächste Zugriff, bevor er den
    /// Speicher öffnet. Der alte Client ist ganz los (auch aus Hintergrund-Tasks des SDK), bevor
    /// das Verzeichnis fällt: nie öffnen zwei Clients denselben Speicher.
    pub fn verwerfen<'s>(&'s self, adapter_id: &str) -> impl std::future::Future<Output = ()> + 's {
        let eintrag = self.eintrag(adapter_id);
        // Nie 0 (das hieße „nichts vorgemerkt“), auch nicht nach einem Überlauf.
        let _ = eintrag
            .verwerfen
            .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |g| {
                Some(g.checked_add(1).unwrap_or(1))
            });
        eintrag.set_befund(None);
        let adapter_id = adapter_id.to_string();
        async move {
            // Scheitert es, bleibt es vorgemerkt; der nächste Zugriff versucht es wieder.
            if let Ok(sperre) = self.sperre(&adapter_id, &eintrag).await {
                drop(sperre);
                self.vergiss_falls_frei(&adapter_id, &eintrag);
            }
            // Läuft die Frist des Aufrufers vorher ab, bleibt ein leerer Eintrag liegen; er ist
            // gleichwertig mit einem neuen, der nächste Zugriff nimmt ihn.
        }
    }

    /// Nimmt einen geräumten Eintrag aus der Liste (LLH-2148), damit gelöschte Anbindungen
    /// keinen Eintrag zurücklassen. Nur, wenn außer der Liste und `eintrag` niemand ihn hält (ein
    /// Wartender auf die Sperre behielte sonst einen Eintrag, neben dem ein neuer einen zweiten
    /// Client auf denselben Speicher öffnete), nichts vorgemerkt ist und kein Client mehr offen
    /// oder noch gehalten ist. Die Prüfung läuft unter der Sperre der Liste: dort allein entstehen
    /// neue Halter.
    fn vergiss_falls_frei(&self, adapter_id: &str, eintrag: &Arc<Eintrag>) {
        let mut eintraege = self.eintraege.lock().expect("Clients nicht vergiftet");
        let Some(gelistet) = eintraege.get(adapter_id) else {
            return;
        };
        if !Arc::ptr_eq(gelistet, eintrag) || Arc::strong_count(eintrag) > 2 {
            return;
        }
        if eintrag.verwerfen.load(Ordering::SeqCst) != 0 {
            return;
        }
        let Ok(zugriff) = eintrag.zugriff.try_lock() else {
            return;
        };
        let frei = zugriff.offen.is_none()
            && zugriff.schliessen.is_none()
            && zugriff
                .alt
                .as_ref()
                .is_none_or(|alt| alt.strong_count() == 0);
        drop(zugriff);
        if frei {
            eintraege.remove(adapter_id);
        }
    }

    /// Der Befund der letzten erfolgreichen Prüfung seit dem Start des Prozesses. Wartet nie auf
    /// einen laufenden Zugriff.
    pub async fn befund(&self, adapter_id: &str) -> Option<Pruefbefund> {
        self.eintrag(adapter_id)
            .befund
            .lock()
            .expect("Befund nicht vergiftet")
            .clone()
    }

    /// Der Client des Eintrags; ein neuer, wenn keiner offen ist oder sich das Ziel änderte.
    async fn oeffne(
        &self,
        eintrag: &Eintrag,
        zugriff: &mut Zugriff,
        ziel: &MatrixZiel,
        geraet: Option<Geraet>,
    ) -> Result<matrix_sdk::Client, MatrixFehler> {
        let stand = stand(ziel);
        if let Some(o) = zugriff.offen.as_ref() {
            if o.stand == stand {
                return Ok(o.client.clone());
            }
        }
        eintrag.set_befund(None);
        schliesse(zugriff, &ziel.adapter_id).await?;
        let geraet = match geraet {
            Some(g) => g,
            None => self.whoami(ziel).await?,
        };
        let client = self.baue(ziel, &geraet).await?;
        zugriff.offen = Some(Offen {
            client: client.clone(),
            stand,
            geraet,
        });
        Ok(client)
    }

    /// Die Homeserver-URL nach dem Zielschutz.
    fn homeserver(&self, ziel: &MatrixZiel) -> Result<Url, MatrixFehler> {
        if !self.zielschutz {
            return Ok(ziel.homeserver.clone());
        }
        // Nach `check_einstellungen` bleibt nur ein internes Ziel; jede andere Ablehnung
        // (Schema, Form) ist hier ebenso ein Ziel, an das nichts geht.
        check_url(ziel.homeserver.as_str(), ziel.lan_erlaubt).map_err(|_| MatrixFehler::ZielIntern)
    }

    /// `GET /account/whoami` mit dem Token, über unseren Client: Nutzer und Gerät des Tokens.
    async fn whoami(&self, ziel: &MatrixZiel) -> Result<Geraet, MatrixFehler> {
        #[derive(Deserialize)]
        struct Antwort {
            user_id: String,
            device_id: Option<String>,
        }
        let homeserver = self.homeserver(ziel)?;
        let url = format!(
            "{}/_matrix/client/v3/account/whoami",
            homeserver.as_str().trim_end_matches('/')
        );
        let antwort = self
            .http(ziel.lan_erlaubt)
            .get(url)
            .bearer_auth(ziel.access_token.expose_secret())
            .timeout(ANFRAGE_ZEITLIMIT)
            .send()
            .await
            .map_err(|e| netzfehler(&e))?;
        let status = antwort.status().as_u16();
        if !(200..300).contains(&status) {
            let retry = if status == 429 {
                retry_after(antwort).await
            } else {
                None
            };
            return Err(status_fehler(status, retry));
        }
        let a: Antwort = crate::http_begrenzt::lies_json_begrenzt(antwort, WHOAMI_DECKEL)
            .await
            .map_err(|_| MatrixFehler::Antwort)?;
        // Ein Token ohne Gerät (etwa eines Appservice) taugt nicht für Verschlüsselung.
        let device_id = a.device_id.ok_or(MatrixFehler::Antwort)?;
        OwnedUserId::try_from(a.user_id.as_str()).map_err(|_| MatrixFehler::Antwort)?;
        if device_id.is_empty() || device_id.len() > 255 {
            return Err(MatrixFehler::Antwort);
        }
        Ok(Geraet {
            user_id: a.user_id,
            device_id,
        })
    }

    /// `POST /keys/query` für das eigene Gerät: ob der Server schon Geräteschlüssel dafür kennt.
    async fn hat_server_schluessel(
        &self,
        ziel: &MatrixZiel,
        geraet: &Geraet,
    ) -> Result<bool, MatrixFehler> {
        #[derive(Deserialize)]
        struct Antwort {
            #[serde(default)]
            device_keys: HashMap<String, HashMap<String, serde_json::Value>>,
        }
        let homeserver = self.homeserver(ziel)?;
        let url = format!(
            "{}/_matrix/client/v3/keys/query",
            homeserver.as_str().trim_end_matches('/')
        );
        let anfrage = serde_json::json!({
            "device_keys": { &geraet.user_id: [&geraet.device_id] }
        });
        let antwort = self
            .http(ziel.lan_erlaubt)
            .post(url)
            .bearer_auth(ziel.access_token.expose_secret())
            .json(&anfrage)
            .timeout(ANFRAGE_ZEITLIMIT)
            .send()
            .await
            .map_err(|e| netzfehler(&e))?;
        let status = antwort.status().as_u16();
        // Verweigert der Homeserver den Abgleich, ist das kein Raum, zu dem der Zutritt fehlt.
        if matches!(status, 403 | 404) {
            return Err(MatrixFehler::SchluesselabgleichVerweigert);
        }
        if !(200..300).contains(&status) {
            let retry = if status == 429 {
                retry_after(antwort).await
            } else {
                None
            };
            return Err(status_fehler(status, retry));
        }
        let a: Antwort = crate::http_begrenzt::lies_json_begrenzt(antwort, SCHLUESSEL_DECKEL)
            .await
            .map_err(|_| MatrixFehler::Antwort)?;
        Ok(a.device_keys
            .get(&geraet.user_id)
            .is_some_and(|geraete| geraete.contains_key(&geraet.device_id)))
    }

    /// Öffnet den Speicher für `geraet` und stellt die Sitzung her.
    async fn baue(
        &self,
        ziel: &MatrixZiel,
        geraet: &Geraet,
    ) -> Result<matrix_sdk::Client, MatrixFehler> {
        let homeserver = self.homeserver(ziel)?;
        let dir = self
            .verzeichnis(&ziel.adapter_id)
            .ok_or(MatrixFehler::Antwort)?;
        if !hat_passende_merkdatei(&dir, geraet).await? {
            // Ein neuer Speicher. Kennt der Server für dieses Gerät schon Schlüssel, liegen die
            // geheimen Gegenstücke anderswo (Restore, Umzug, ein anderer Client mit demselben
            // Token): mit einem leeren Speicher ginge nichts mehr zu entschlüsseln.
            if self.hat_server_schluessel(ziel, geraet).await? {
                return Err(MatrixFehler::SchluesselPassenNicht);
            }
            lege_merkdatei_an(&dir, geraet).await?;
        }
        let client = matrix_sdk::Client::builder()
            .homeserver_url(homeserver.as_str())
            .http_client(self.http(ziel.lan_erlaubt))
            .request_config(
                RequestConfig::new()
                    .timeout(ANFRAGE_ZEITLIMIT)
                    .disable_retry(),
            )
            .sqlite_store(&dir, Some(ziel.passphrase.expose_secret()))
            // Raumschlüssel an alle Geräte der Mitglieder, auch unverifizierte (Spec Abschnitt 6):
            // der Bot verifiziert niemanden. Ausdrücklich, nicht die Vorgabe des SDK.
            .with_room_key_recipient_strategy(CollectStrategy::AllDevices)
            .build()
            .await
            .map_err(|e| {
                // Der Text nennt keine Geheimnisse (Pfad, Art des Fehlers).
                tracing::warn!(adapter = %ziel.adapter_id, "Matrix-Speicher nicht geöffnet: {e}");
                baufehler(&e)
            })?;
        let user_id =
            OwnedUserId::try_from(geraet.user_id.as_str()).map_err(|_| MatrixFehler::Antwort)?;
        let device_id = OwnedDeviceId::from(geraet.device_id.as_str());
        client
            .matrix_auth()
            .restore_session(
                MatrixSession {
                    meta: SessionMeta { user_id, device_id },
                    tokens: SessionTokens {
                        access_token: ziel.access_token.expose_secret().to_string(),
                        refresh_token: None,
                    },
                },
                matrix_sdk::store::RoomLoadSettings::default(),
            )
            .await
            .map_err(|e| sdk_fehler(&e))?;
        Ok(client)
    }
}

/// Prüft die Anbindung: Token (`whoami`), Speicher passend zum Gerät öffnen, ausstehende
/// Schlüssel hochladen und Schlüsselanfragen abarbeiten (ein `sync_once` ohne Räume),
/// Cross-Signing anlegen, falls es fehlt (scheitert das, nur `cross_signing: false`), und die
/// Upload-Grenze lesen. Der Befund bleibt am Eintrag ([`Clients::befund`]).
pub async fn pruefe(clients: &Clients, ziel: &MatrixZiel) -> Result<Pruefbefund, MatrixFehler> {
    // Die Frist gilt für alles, auch das Warten auf einen laufenden Versand.
    tokio::time::timeout(PRUEF_ZEITLIMIT, pruefe_ohne_frist(clients, ziel))
        .await
        .unwrap_or(Err(MatrixFehler::Zeit))
}

async fn pruefe_ohne_frist(
    clients: &Clients,
    ziel: &MatrixZiel,
) -> Result<Pruefbefund, MatrixFehler> {
    let eintrag = clients.eintrag(&ziel.adapter_id);
    let mut zugriff = clients.sperre(&ziel.adapter_id, &eintrag).await?;
    let geraet = clients.whoami(ziel).await?;
    // Ein offener Client für ein anderes Gerät desselben Ziels (Token beim Server neu vergeben):
    // nicht weiter benutzen; der Speicher gehört dem alten Gerät.
    if zugriff
        .offen
        .as_ref()
        .is_some_and(|o| o.stand == stand(ziel) && o.geraet != geraet)
    {
        eintrag.set_befund(None);
        schliesse(&mut zugriff, &ziel.adapter_id).await?;
        return Err(MatrixFehler::SchluesselPassenNicht);
    }
    let client = clients
        .oeffne(&eintrag, &mut zugriff, ziel, Some(geraet.clone()))
        .await?;

    let filter = SyncFilter::FilterDefinition(ohne_raeume());
    client
        .sync_once(
            SyncSettings::default()
                .filter(filter)
                .timeout(Duration::ZERO),
        )
        .await
        .map_err(|e| sdk_fehler(&e))?;

    let verschluesselung = client.encryption();
    let cross_signing = match verschluesselung
        .bootstrap_cross_signing_if_needed(None)
        .await
    {
        Ok(()) => verschluesselung
            .cross_signing_status()
            .await
            .is_some_and(|s| s.is_complete()),
        Err(err) => {
            tracing::info!(adapter = %ziel.adapter_id, "Matrix: kein Cross-Signing: {err}");
            false
        }
    };
    let upload_max = client
        .load_or_fetch_max_upload_size()
        .await
        .ok()
        .map(u64::from);
    let befund = Pruefbefund {
        user_id: geraet.user_id,
        device_id: geraet.device_id,
        cross_signing,
        upload_max,
    };
    eintrag.set_befund(Some(befund.clone()));
    Ok(befund)
}

/// Schließt den offenen Client: schließt zuerst seine Speicher (laufende Zugriffe enden, die
/// Verbindungen zu SQLite gehen zu, jeder spätere Zugriff scheitert mit „Speicher geschlossen“),
/// lässt ihn dann los und wartet, bis auch Hintergrund-Tasks des SDK ihn losgelassen haben.
/// Erst danach darf ein neuer Client denselben Speicher öffnen oder das Verzeichnis fallen.
///
/// Das Schließen der Speicher ist nötig, weil „keine starke Referenz mehr“ nicht heißt, dass die
/// Verbindungen zu sind: `matrix-sdk-sqlite` schließt sie beim Fallenlassen erst später auf
/// einem Blocking-Thread, und ein Halter des alten Clients läse und schriebe bis dahin weiter
/// (und öffnete neue Verbindungen, auch auf einen frisch angelegten Speicher am selben Pfad).
///
/// Was offen ist, bleibt unter der Sperre: bricht das Schließen oder Warten ab, macht der nächste
/// Halter weiter. Ist der Client nach [`FREIGABE_WARTEZEIT`] nicht frei, scheitert es mit `Zeit`
/// (vorübergehend: ein späterer Zugriff versucht es wieder).
async fn schliesse(zugriff: &mut Zugriff, adapter_id: &str) -> Result<(), MatrixFehler> {
    let frist = tokio::time::Instant::now() + FREIGABE_WARTEZEIT;
    if let Some(alt) = zugriff.offen.take() {
        zugriff.schliessen = Some(alt.client);
    }
    if let Some(client) = &zugriff.schliessen {
        // `pause` schließt alle vier Speicher; wiederholt aufgerufen tut es nichts mehr.
        match tokio::time::timeout_at(frist, client.pause()).await {
            Ok(Ok(())) => {}
            Ok(Err(err)) => {
                tracing::warn!(
                    adapter = adapter_id,
                    "Matrix-Speicher nicht geschlossen: {err}"
                );
                return Err(MatrixFehler::Speicher);
            }
            Err(_) => {
                tracing::warn!(
                    adapter = adapter_id,
                    "Matrix-Speicher nach {FREIGABE_WARTEZEIT:?} nicht geschlossen"
                );
                return Err(MatrixFehler::Zeit);
            }
        }
        zugriff.alt = zugriff.schliessen.take().map(|c| c.downgrade());
    }
    let Some(schwach) = &zugriff.alt else {
        return Ok(());
    };
    while schwach.strong_count() > 0 {
        if tokio::time::Instant::now() >= frist {
            tracing::warn!(
                adapter = adapter_id,
                "Matrix: alter Client nach {FREIGABE_WARTEZEIT:?} noch gehalten"
            );
            return Err(MatrixFehler::Zeit);
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    zugriff.alt = None;
    Ok(())
}

/// Verwirft unter der Sperre: Client schließen, Verzeichnis löschen, erst dann die Vormerkung
/// `generation` zurücksetzen, und nur, wenn seither kein Verwerfen dazukam. Läuft als eigener
/// Task (siehe [`Clients::sperre`]); gibt die Sperre zurück.
async fn raeume(
    eintrag: Arc<Eintrag>,
    mut sperre: Sperre,
    dir: Option<PathBuf>,
    adapter_id: String,
    generation: u64,
) -> Result<Sperre, MatrixFehler> {
    eintrag.set_befund(None);
    schliesse(&mut sperre, &adapter_id).await?;
    if let Some(dir) = dir {
        match tokio::fs::remove_dir_all(&dir).await {
            Ok(()) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => {
                tracing::warn!(adapter = %adapter_id, "Matrix-Speicher nicht gelöscht: {err}");
                return Err(MatrixFehler::Speicher);
            }
        }
    }
    // Kam währenddessen ein Verwerfen dazu, bleibt es vorgemerkt: der nächste Zugriff räumt noch
    // einmal (die Sperre hielt keinen Client offen, das ist billig).
    let _ = eintrag
        .verwerfen
        .compare_exchange(generation, 0, Ordering::SeqCst, Ordering::SeqCst);
    Ok(sperre)
}

/// Ein Filter, der keine Räume, Präsenz und Kontodaten lädt: der Sync bringt nur to-device und
/// Schlüsselstände.
fn ohne_raeume() -> FilterDefinition {
    let mut raeume = RoomFilter::empty();
    raeume.rooms = Some(Vec::new());
    let mut filter = FilterDefinition::empty();
    filter.room = raeume;
    let mut nichts = Filter::empty();
    nichts.types = Some(Vec::new());
    filter.presence = nichts.clone();
    filter.account_data = nichts;
    filter
}

fn stand(ziel: &MatrixZiel) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(ziel.homeserver.as_str().as_bytes());
    h.update([0]);
    h.update(ziel.access_token.expose_secret().as_bytes());
    h.update([0]);
    h.update(ziel.passphrase.expose_secret().as_bytes());
    h.update([u8::from(ziel.lan_erlaubt)]);
    h.finalize().into()
}

/// Ob das Verzeichnis eine Merkdatei für `geraet` hat (`true`) oder noch keinen Speicher
/// (`false`: fehlt oder leer). Eine Merkdatei für ein anderes Gerät oder Inhalt ohne Merkdatei
/// gehört niemandem Bekanntem und wird nicht geöffnet (`SchluesselPassenNicht`). Eine nach einem
/// Abbruch liegengebliebene Zwischendatei ([`lege_merkdatei_an`]) zählt nicht als Inhalt und
/// wird entfernt: vor der Merkdatei öffnet nie ein Client den Speicher.
async fn hat_passende_merkdatei(dir: &Path, geraet: &Geraet) -> Result<bool, MatrixFehler> {
    let merk = dir.join(GERAET_DATEI);
    match tokio::fs::read(&merk).await {
        Ok(roh) => {
            return match serde_json::from_slice::<Geraet>(&roh) {
                Ok(g) if g == *geraet => Ok(true),
                _ => Err(MatrixFehler::SchluesselPassenNicht),
            }
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        Err(err) => return Err(io_fehler(err)),
    }
    match tokio::fs::read_dir(dir).await {
        Ok(mut eintraege) => {
            while let Some(eintrag) = eintraege.next_entry().await.map_err(io_fehler)? {
                if eintrag.file_name() != zwischendatei_name().as_str() {
                    return Err(MatrixFehler::SchluesselPassenNicht);
                }
                match tokio::fs::remove_file(eintrag.path()).await {
                    Ok(()) => {}
                    Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
                    Err(err) => return Err(io_fehler(err)),
                }
            }
            Ok(false)
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(err) => Err(io_fehler(err)),
    }
}

/// Name der Zwischendatei, über die [`lege_merkdatei_an`] die Merkdatei atomar schreibt.
fn zwischendatei_name() -> String {
    format!("{GERAET_DATEI}.neu")
}

/// Legt Verzeichnis und Merkdatei für `geraet` an (atomar über eine Zwischendatei).
async fn lege_merkdatei_an(dir: &Path, geraet: &Geraet) -> Result<(), MatrixFehler> {
    tokio::fs::create_dir_all(dir).await.map_err(io_fehler)?;
    let neu = dir.join(zwischendatei_name());
    let json = serde_json::to_vec(geraet).map_err(|_| MatrixFehler::Antwort)?;
    tokio::fs::write(&neu, json).await.map_err(io_fehler)?;
    tokio::fs::rename(&neu, dir.join(GERAET_DATEI))
        .await
        .map_err(io_fehler)?;
    Ok(())
}

/// Datei-IO am Speicherverzeichnis ist vorübergehend (`Speicher`), kein Fehler der
/// Verschlüsselung.
fn io_fehler(err: std::io::Error) -> MatrixFehler {
    tracing::warn!("Matrix-Speicherverzeichnis: {err}");
    MatrixFehler::Speicher
}

/// Ordnet einen Fehler beim Bau des Clients ein: Fehler des SDK-Speichers selbst (Passphrase,
/// Version, Migration, Cipher) sind `Verschluesselung`; Datei-IO dabei (Verzeichnis anlegen)
/// und alles außerhalb des Speichers sind vorübergehend (`Speicher`), HTTP wie sonst. `OpenStoreError` nennt matrix-sdk nicht öffentlich; Datei-IO erkennt die Kette der
/// Ursachen.
fn baufehler(e: &matrix_sdk::ClientBuildError) -> MatrixFehler {
    use matrix_sdk::ClientBuildError as B;
    match e {
        B::Http(h) => http_fehler(h),
        B::SqliteStore(store) => {
            let mut ursache: Option<&(dyn std::error::Error + 'static)> = Some(store);
            while let Some(u) = ursache {
                if u.is::<std::io::Error>() {
                    return MatrixFehler::Speicher;
                }
                ursache = u.source();
            }
            MatrixFehler::Verschluesselung
        }
        _ => MatrixFehler::Speicher,
    }
}

fn netzfehler(e: &reqwest::Error) -> MatrixFehler {
    match fehler_art(e) {
        WebhookFehler::Zeitueberschreitung => MatrixFehler::Zeit,
        WebhookFehler::Dns => MatrixFehler::Dns,
        WebhookFehler::ZielIntern => MatrixFehler::ZielIntern,
        _ => MatrixFehler::Netz,
    }
}

fn status_fehler(status: u16, retry: Option<Duration>) -> MatrixFehler {
    match status {
        401 => MatrixFehler::Token,
        403 => MatrixFehler::Verboten,
        404 => MatrixFehler::NichtGefunden,
        413 => MatrixFehler::ZuGross,
        429 => MatrixFehler::RateLimit(retry),
        500..=599 => MatrixFehler::Netz,
        _ => MatrixFehler::Antwort,
    }
}

/// Die Wartezeit einer 429-Antwort: `retry_after_ms` im Rumpf, sonst `Retry-After` in Sekunden.
async fn retry_after(antwort: reqwest::Response) -> Option<Duration> {
    let kopf = antwort
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|w| w.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok())
        .map(Duration::from_secs);
    #[derive(Deserialize)]
    struct Rumpf {
        retry_after_ms: Option<u64>,
    }
    let rumpf = crate::http_begrenzt::lies_json_begrenzt::<Rumpf>(antwort, WHOAMI_DECKEL)
        .await
        .ok()
        .and_then(|r| r.retry_after_ms)
        .map(Duration::from_millis);
    rumpf.or(kopf)
}

fn retry_von(r: &RetryAfter) -> Option<Duration> {
    match r {
        RetryAfter::Delay(d) => Some(*d),
        RetryAfter::DateTime(t) => t.duration_since(SystemTime::now()).ok(),
    }
}

/// Ordnet einen HTTP-Fehler des SDK ein.
pub fn http_fehler(e: &HttpError) -> MatrixFehler {
    match e {
        HttpError::Reqwest(r) => netzfehler(r),
        HttpError::Cached(inner) => http_fehler(inner),
        _ => {
            if let Some(api) = e.as_client_api_error() {
                match api.error_kind() {
                    Some(ErrorKind::UnknownToken(_)) => MatrixFehler::Token,
                    Some(ErrorKind::LimitExceeded(d)) => {
                        MatrixFehler::RateLimit(d.retry_after.as_ref().and_then(retry_von))
                    }
                    _ => status_fehler(api.status_code.as_u16(), None),
                }
            } else {
                MatrixFehler::Antwort
            }
        }
    }
}

/// Ordnet einen Fehler des SDK ein; Schlüsselspeicher eines anderen Kontos oder Geräts ist
/// `SchluesselPassenNicht`, andere Fehler der Verschlüsselung und des Schlüsselspeichers
/// `Verschluesselung`, ebenso ein Zustandsspeicher, der die Passphrase nicht annimmt. Sperre,
/// übrige Fehler von Zustands-, Ereignis- und Medienspeicher und Datei-IO sind vorübergehend
/// (`Speicher`, LLH-2145). Eine Datei über der Grenze des Homeservers ist `ZuGross`, ein Raum, in
/// dem der Bot nicht (mehr) Mitglied ist, `Verboten`.
pub fn sdk_fehler(e: &matrix_sdk::Error) -> MatrixFehler {
    use matrix_sdk::media::MediaError;
    use matrix_sdk::{Error, StoreError};
    match e {
        Error::Http(h) => http_fehler(h),
        Error::CryptoStoreError(c) if matches!(**c, CryptoStoreError::MismatchedAccount { .. }) => {
            MatrixFehler::SchluesselPassenNicht
        }
        Error::CryptoStoreError(_)
        | Error::OlmError(_)
        | Error::MegolmError(_)
        | Error::DecryptorError(_)
        | Error::SignatureError(_)
        | Error::BadCryptoStoreState
        | Error::NoOlmMachine => MatrixFehler::Verschluesselung,
        Error::StateStore(store)
            if matches!(
                **store,
                StoreError::StoreLocked | StoreError::UnencryptedStore | StoreError::Encryption(_)
            ) =>
        {
            MatrixFehler::Verschluesselung
        }
        Error::StateStore(_)
        | Error::EventCacheStore(_)
        | Error::MediaStore(_)
        | Error::CrossProcessLockError(_)
        | Error::Io(_) => {
            tracing::warn!("Matrix-Speicher vorübergehend nicht nutzbar: {e}");
            MatrixFehler::Speicher
        }
        Error::Media(MediaError::MediaTooLargeToUpload { .. }) => MatrixFehler::ZuGross,
        Error::Media(MediaError::FetchMaxUploadSizeFailed(_)) => MatrixFehler::KeineUploadGrenze,
        Error::WrongRoomState(_) => MatrixFehler::Verboten,
        Error::Timeout => MatrixFehler::Zeit,
        Error::ConcurrentRequestFailed => MatrixFehler::Netz,
        _ => MatrixFehler::Antwort,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_wird_eingeordnet() {
        assert_eq!(status_fehler(401, None), MatrixFehler::Token);
        assert_eq!(status_fehler(403, None), MatrixFehler::Verboten);
        assert_eq!(
            status_fehler(429, Some(Duration::from_secs(3))),
            MatrixFehler::RateLimit(Some(Duration::from_secs(3)))
        );
        assert_eq!(status_fehler(502, None), MatrixFehler::Netz);
        assert_eq!(status_fehler(302, None), MatrixFehler::Antwort);
    }

    #[test]
    fn fehler_werden_zu_adapterfehlern() {
        assert_eq!(
            AdapterFehler::from(MatrixFehler::Token),
            AdapterFehler::Abgelehnt
        );
        assert_eq!(
            AdapterFehler::from(MatrixFehler::SchluesselPassenNicht),
            AdapterFehler::SchluesselPassenNicht
        );
        assert_eq!(
            AdapterFehler::from(MatrixFehler::ZielIntern),
            AdapterFehler::ZielIntern
        );
        // Ein Schlüsselspeicher, der nicht aufgeht (Passphrase, Inhalt), braucht einen Eingriff
        // (LLH-2145), keine „Antwort ungültig“.
        assert_eq!(
            AdapterFehler::from(MatrixFehler::Verschluesselung),
            AdapterFehler::SchluesselspeicherUnlesbar
        );
        assert!(crate::adapter::zustand::braucht_eingriff(
            AdapterFehler::SchluesselspeicherUnlesbar
        ));
        assert_eq!(
            AdapterFehler::from(MatrixFehler::SchluesselabgleichVerweigert),
            AdapterFehler::Abgelehnt
        );
    }

    /// Sperre, Zustands-, Ereignis- und Medienspeicher und Datei-IO sind vorübergehend
    /// (`Speicher`); ein Zustandsspeicher, der die Passphrase nicht annimmt, bleibt
    /// `Verschluesselung` (LLH-2145).
    #[test]
    fn sperre_und_speicher_des_sdk_sind_voruebergehend() {
        use matrix_sdk::cross_process_lock::CrossProcessLockError;
        use matrix_sdk::{Error, StoreError};
        let io = Error::Io(std::io::Error::other("Platte voll"));
        assert_eq!(sdk_fehler(&io), MatrixFehler::Speicher);
        let sperre = Error::CrossProcessLockError(Box::new(CrossProcessLockError::TryLock(
            Arc::new(std::io::Error::other("belegt")),
        )));
        assert_eq!(sdk_fehler(&sperre), MatrixFehler::Speicher);
        let belegt = Error::StateStore(Box::new(StoreError::Backend("database is locked".into())));
        assert_eq!(sdk_fehler(&belegt), MatrixFehler::Speicher);
        let verschlossen = Error::StateStore(Box::new(StoreError::StoreLocked));
        assert_eq!(sdk_fehler(&verschlossen), MatrixFehler::Verschluesselung);
    }

    #[test]
    fn verzeichnis_nur_fuer_gueltige_kennungen() {
        let c = Clients::new(PathBuf::from("/var/lib/lifeline/matrix"));
        assert_eq!(
            c.verzeichnis("4f6c-aa_1"),
            Some(PathBuf::from("/var/lib/lifeline/matrix/4f6c-aa_1"))
        );
        assert_eq!(c.verzeichnis("../x"), None);
        assert_eq!(c.verzeichnis(""), None);
        assert_eq!(c.verzeichnis("a/b"), None);
    }

    #[tokio::test]
    async fn zielschutz_greift_vor_jeder_anfrage() {
        let c = Clients::new(std::env::temp_dir().join("lifeline-matrix-zielschutz"));
        let ziel = MatrixZiel {
            homeserver: "https://127.0.0.1:1/".parse().unwrap(),
            access_token: SecretString::from("t".to_string()),
            passphrase: SecretString::from("p".to_string()),
            lan_erlaubt: true,
            adapter_id: "a".into(),
        };
        assert_eq!(pruefe(&c, &ziel).await, Err(MatrixFehler::ZielIntern));
        let ziel = MatrixZiel {
            homeserver: "https://10.0.0.1/".parse().unwrap(),
            lan_erlaubt: false,
            ..ziel
        };
        assert_eq!(pruefe(&c, &ziel).await, Err(MatrixFehler::ZielIntern));
    }

    /// Ein alter Client, den noch jemand hält, lässt den Zugriff vorübergehend scheitern (`Zeit`),
    /// nicht als Fehler der Verschlüsselung; ist er los, gelingt das Schließen.
    #[tokio::test(start_paused = true)]
    async fn gehaltener_alter_client_ist_zeit() {
        let client = matrix_sdk::Client::builder()
            .homeserver_url("http://127.0.0.1:1")
            .build()
            .await
            .expect("Client ohne Netz");
        let gehalten = client.clone();
        let mut zugriff = Zugriff {
            offen: None,
            schliessen: None,
            alt: Some(client.downgrade()),
        };
        drop(client);
        assert_eq!(schliesse(&mut zugriff, "a").await, Err(MatrixFehler::Zeit));
        assert!(zugriff.alt.is_some(), "der nächste Halter wartet weiter");
        drop(gehalten);
        assert_eq!(schliesse(&mut zugriff, "a").await, Ok(()));
        assert!(zugriff.alt.is_none());
    }

    fn hat_eintrag(c: &Clients, adapter_id: &str) -> bool {
        c.eintraege.lock().unwrap().contains_key(adapter_id)
    }

    /// Nach dem Verwerfen (Anbindung gelöscht, neues Token) bleibt kein leerer Eintrag liegen.
    #[tokio::test]
    async fn verwerfen_nimmt_den_freien_eintrag_aus_der_liste() {
        let tmp = tempfile::tempdir().unwrap();
        let c = Clients::new(tmp.path().to_path_buf());
        c.eintrag("a").set_befund(None);
        assert!(hat_eintrag(&c, "a"));
        c.verwerfen("a").await;
        assert!(!hat_eintrag(&c, "a"));
    }

    /// Hält noch jemand den Eintrag (wartet etwa auf die Sperre), bleibt er stehen: ein neuer
    /// Eintrag daneben öffnete sonst einen zweiten Client auf denselben Speicher.
    #[tokio::test]
    async fn verwerfen_laesst_einen_gehaltenen_eintrag_stehen() {
        let tmp = tempfile::tempdir().unwrap();
        let c = Clients::new(tmp.path().to_path_buf());
        let gehalten = c.eintrag("a");
        c.verwerfen("a").await;
        assert!(hat_eintrag(&c, "a"));
        assert!(Arc::ptr_eq(&gehalten, &c.eintrag("a")));
    }

    /// Ist ein Client noch nicht ganz los, bleibt der Eintrag, damit der nächste Zugriff wartet.
    #[tokio::test]
    async fn vergessen_laesst_einen_eintrag_mit_altem_client_stehen() {
        let tmp = tempfile::tempdir().unwrap();
        let c = Clients::new(tmp.path().to_path_buf());
        let eintrag = c.eintrag("a");
        let client = matrix_sdk::Client::builder()
            .homeserver_url("http://127.0.0.1:1")
            .build()
            .await
            .unwrap();
        eintrag.zugriff.lock().await.alt = Some(client.downgrade());
        c.vergiss_falls_frei("a", &eintrag);
        assert!(hat_eintrag(&c, "a"));
        drop(client);
        c.vergiss_falls_frei("a", &eintrag);
        assert!(!hat_eintrag(&c, "a"));
    }

    /// `raeume` setzt die Vormerkung nur zurück, wenn seit seinem Beginn kein Verwerfen dazukam.
    #[tokio::test]
    async fn raeumen_verliert_kein_spaeteres_verwerfen() {
        let tmp = tempfile::tempdir().unwrap();
        let eintrag = Arc::new(Eintrag::default());
        // Begonnen bei Generation 1, inzwischen kam ein zweites Verwerfen (2).
        eintrag.verwerfen.store(2, Ordering::SeqCst);
        let sperre = eintrag.zugriff.clone().lock_owned().await;
        let sperre = raeume(
            eintrag.clone(),
            sperre,
            Some(tmp.path().join("a")),
            "a".into(),
            1,
        )
        .await
        .expect("geräumt");
        assert_eq!(
            eintrag.verwerfen.load(Ordering::SeqCst),
            2,
            "bleibt vorgemerkt"
        );
        raeume(
            eintrag.clone(),
            sperre,
            Some(tmp.path().join("a")),
            "a".into(),
            2,
        )
        .await
        .expect("geräumt");
        assert_eq!(eintrag.verwerfen.load(Ordering::SeqCst), 0);
    }

    fn geraet() -> Geraet {
        Geraet {
            user_id: "@lifeline:example.org".into(),
            device_id: "BOT1".into(),
        }
    }

    /// Datei-IO am Speicherverzeichnis und ein Client, dessen Verzeichnis sich nicht anlegen
    /// lässt, sind vorübergehend (`Speicher`), kein Fehler der Verschlüsselung.
    #[tokio::test]
    async fn nicht_nutzbares_verzeichnis_ist_speicher_nicht_verschluesselung() {
        let tmp = tempfile::tempdir().unwrap();
        let datei = tmp.path().join("a1");
        std::fs::write(&datei, b"kein Verzeichnis").unwrap();
        assert_eq!(
            hat_passende_merkdatei(&datei, &geraet()).await,
            Err(MatrixFehler::Speicher)
        );
        assert_eq!(
            lege_merkdatei_an(&datei.join("innen"), &geraet()).await,
            Err(MatrixFehler::Speicher)
        );
        let e = matrix_sdk::Client::builder()
            .homeserver_url("http://127.0.0.1:1")
            .sqlite_store(datei.join("innen"), Some("p"))
            .build()
            .await
            .expect_err("Verzeichnis unter einer Datei");
        assert_eq!(baufehler(&e), MatrixFehler::Speicher);
    }

    /// Ein Speicher, der sich mit der Passphrase nicht öffnen lässt, bleibt `Verschluesselung`.
    #[tokio::test]
    async fn falsche_passphrase_bleibt_verschluesselung() {
        let tmp = tempfile::tempdir().unwrap();
        let baue = |passphrase: &'static str| {
            matrix_sdk::Client::builder()
                .homeserver_url("http://127.0.0.1:1")
                .sqlite_store(tmp.path(), Some(passphrase))
                .build()
        };
        let client = baue("richtig").await.expect("neuer Speicher");
        client.pause().await.expect("Speicher geschlossen");
        drop(client);
        let e = baue("falsch").await.expect_err("falsche Passphrase");
        assert_eq!(baufehler(&e), MatrixFehler::Verschluesselung);
    }

    /// Eine nach einem Abbruch liegengebliebene Zwischendatei der Merkdatei macht das Verzeichnis
    /// nicht fremd; sie wird beim Öffnen entfernt.
    #[tokio::test]
    async fn liegengebliebene_zwischendatei_macht_das_verzeichnis_nicht_fremd() {
        let tmp = tempfile::tempdir().unwrap();
        let neu = tmp.path().join(format!("{GERAET_DATEI}.neu"));
        std::fs::write(&neu, b"{\"user_id\":\"@l").unwrap();
        assert_eq!(
            hat_passende_merkdatei(tmp.path(), &geraet()).await,
            Ok(false)
        );
        assert!(!neu.exists());
        lege_merkdatei_an(tmp.path(), &geraet()).await.unwrap();
        assert_eq!(
            hat_passende_merkdatei(tmp.path(), &geraet()).await,
            Ok(true)
        );
    }

    #[test]
    fn sdk_fehler_beim_senden_werden_eingeordnet() {
        use matrix_sdk::media::MediaError;
        let zu_gross = matrix_sdk::Error::Media(MediaError::MediaTooLargeToUpload {
            max: matrix_sdk::ruma::uint!(10),
            current: matrix_sdk::ruma::uint!(11),
        });
        assert_eq!(sdk_fehler(&zu_gross), MatrixFehler::ZuGross);
        let ohne_grenze = matrix_sdk::Error::Media(MediaError::FetchMaxUploadSizeFailed(
            "the homeserver does not advertise `m.upload.size`".into(),
        ));
        assert_eq!(sdk_fehler(&ohne_grenze), MatrixFehler::KeineUploadGrenze);
        assert_eq!(sdk_fehler(&matrix_sdk::Error::Timeout), MatrixFehler::Zeit);
        assert_eq!(
            sdk_fehler(&matrix_sdk::Error::NoOlmMachine),
            MatrixFehler::Verschluesselung
        );
    }

    #[test]
    fn debug_nennt_kein_geheimnis() {
        let ziel = MatrixZiel {
            homeserver: "https://matrix.example.org".parse().unwrap(),
            access_token: SecretString::from("geheimes-token".to_string()),
            passphrase: SecretString::from("geheime-passphrase".to_string()),
            lan_erlaubt: false,
            adapter_id: "a".into(),
        };
        let text = format!("{ziel:?}");
        assert!(!text.contains("geheim"), "{text}");
    }
}
