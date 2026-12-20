//! Kennung der ausgehenden HTTP-Abrufe (LLH-1547, Risiko R14).
//!
//! Jeder Abruf des Servers nach draußen (Geocoder, Fachebenen, Kartenproxy, Kartendownload,
//! karten-service, OIDC, Web Push, Instanzkopplung, Leckprüfung) nennt sich im `User-Agent` mit Zweck, Softwarestand und
//! Projektadresse, auf Wunsch mit dem Kontakt des Betreibers:
//!
//! `LifelineHub-Geocoder/1.0.0-alpha.182 (+https://github.com/rubenvitt/lifeline-hub; betrieb@example.org)`
//!
//! Die Nutzungsregeln des öffentlichen Nominatim verlangen eine Kennung, über die jemand
//! erreichbar ist. Ohne Kontakt teilen sich alle Installationen dieselbe Kennung; fragt eine zu
//! viel, trifft eine Sperre alle. Darum gibt es `--betreiber-kontakt`.
//!
//! Clients entstehen nur über [`client_builder`]; `tests/ausgehend_kennung_guard.rs` lehnt
//! `reqwest::Client::builder()` und jedes eigene `.user_agent(…)` an anderer Stelle ab.
//!
//! **Außennetz-Sperre der e2e-Suite** (LLH-2616): Mit `--ohne-aussennetz` (nur Debug-Build)
//! schickt [`client_builder`] jeden Abruf an ein nicht-lokales Ziel in eine Sackgasse: einen
//! Proxy auf `127.0.0.1:9`, an dem niemand lauscht. Der Abruf scheitert sofort wie ohne Netz;
//! Loopback bleibt erreichbar (zweite Instanz, Attrappen der Specs). So hängt kein e2e-Lauf an
//! Tagesdaten von Pegelonline, NINA, Katalog-Manifest oder einer Quelle, die erst später
//! dazukommt. Wer `.no_proxy()` setzt (Zielschutz der Webhooks und Adapter), nimmt die Sperre
//! danach mit [`mit_aussennetz_sperre`] wieder auf; der Wächter prüft das.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

pub mod zieladresse;

/// Adresse des Projekts, über die ein Dienstbetreiber die Software und ihre Entwickler findet.
pub const PROJEKT_ADRESSE: &str = "https://github.com/rubenvitt/lifeline-hub";

/// Höchstlänge des Betreiberkontakts (Zeichen).
pub const KONTAKT_MAX: usize = 200;

static BETREIBER_KONTAKT: OnceLock<String> = OnceLock::new();

/// Zweck eines ausgehenden Abrufs; steht vor dem Schrägstrich der Kennung.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Zweck {
    /// Ortssuche und Rückwärtssuche (Nominatim oder eigene `geocoder_url`).
    Geocoder,
    /// Fachebenen der Lagekarte (Pegel, Wetter, ODL, Warnungen).
    Lagekarte,
    /// Kachel- und Stil-Proxy der Lagekarte.
    Kartenproxy,
    /// Download von Offline-Karten, Adressindex und Katalog.
    Kartendownload,
    /// Bauauftrag an den zentralen karten-service.
    KartenService,
    /// Discovery und Token-Tausch bei der Anmeldung über OIDC.
    Oidc,
    /// Versand an die Push-Dienste der Browser.
    WebPush,
    /// Versand an das Push-Relais für iOS (APNs).
    IosPush,
    /// Koppeln und Melden zwischen Lifeline-Hub-Instanzen.
    Instanzkopplung,
    /// Kommando `lifeline-hub zugang …`: ein Fremdsystem bindet sich an einen Hub an (LLH-1652).
    Anbindung,
    /// Zustellung signierter Ereignisse an Fremdsysteme per Webhook (LLH-1656).
    Webhook,
    /// Abrufe der Adapter (Divera, HiOrg …) über den Adapter-Rahmen (LLH-2017).
    Adapter,
    /// Abgleich neuer Passwörter mit bekannten Datenlecks (LLH-2284).
    Leckpruefung,
}

impl Zweck {
    /// Der Name vor dem Schrägstrich der Kennung.
    fn name(self) -> &'static str {
        match self {
            Zweck::Geocoder => "Geocoder",
            Zweck::Lagekarte => "Lagekarte",
            Zweck::Kartenproxy => "Kartenproxy",
            Zweck::Kartendownload => "Kartendownload",
            Zweck::KartenService => "KartenService",
            Zweck::Oidc => "OIDC",
            Zweck::WebPush => "WebPush",
            Zweck::IosPush => "IosPush",
            Zweck::Instanzkopplung => "Instanzkopplung",
            Zweck::Anbindung => "Anbindung",
            Zweck::Webhook => "Webhook",
            Zweck::Adapter => "Adapter",
            Zweck::Leckpruefung => "Leckpruefung",
        }
    }
}

/// Prüft den Betreiberkontakt (`--betreiber-kontakt`): getrimmt nicht leer, höchstens
/// [`KONTAKT_MAX`] Zeichen, nur sichtbares ASCII und Leerzeichen, ohne Klammern und Semikolon
/// (sie gliedern den Kommentar der Kennung). Liefert den getrimmten Kontakt.
pub fn kontakt_pruefen(kontakt: &str) -> Result<String, String> {
    let kontakt = kontakt.trim();
    if kontakt.is_empty() {
        return Err("--betreiber-kontakt ist leer".into());
    }
    if kontakt.chars().count() > KONTAKT_MAX {
        return Err(format!(
            "--betreiber-kontakt darf höchstens {KONTAKT_MAX} Zeichen lang sein"
        ));
    }
    if let Some(c) = kontakt
        .chars()
        .find(|c| !(c.is_ascii_graphic() || *c == ' ') || matches!(c, '(' | ')' | ';'))
    {
        return Err(format!(
            "--betreiber-kontakt enthält das unzulässige Zeichen {c:?} (erlaubt: ASCII ohne \
             Klammern und Semikolon, z. B. betrieb@example.org oder https://…)"
        ));
    }
    Ok(kontakt.to_owned())
}

/// Setzt den Betreiberkontakt einmal beim Start, bevor der erste Client entsteht.
pub fn set_betreiber_kontakt(kontakt: Option<String>) {
    if let Some(kontakt) = kontakt {
        let _ = BETREIBER_KONTAKT.set(kontakt);
    }
}

/// Der beim Start gesetzte Betreiberkontakt.
pub fn betreiber_kontakt() -> Option<&'static str> {
    BETREIBER_KONTAKT.get().map(String::as_str)
}

/// Die Kennung für `zweck` mit dem prozessweiten Betreiberkontakt.
pub fn user_agent(zweck: Zweck) -> String {
    kennung(zweck, betreiber_kontakt())
}

/// Baut die Kennung aus Zweck, Softwarestand, Projektadresse und optionalem Kontakt.
fn kennung(zweck: Zweck, kontakt: Option<&str>) -> String {
    let version = env!("CARGO_PKG_VERSION");
    let name = zweck.name();
    match kontakt {
        Some(k) => format!("LifelineHub-{name}/{version} (+{PROJEKT_ADRESSE}; {k})"),
        None => format!("LifelineHub-{name}/{version} (+{PROJEKT_ADRESSE})"),
    }
}

/// Einziger Einstieg für HTTP-Clients des Servers: ein `reqwest::ClientBuilder` mit der Kennung
/// für `zweck`. Zeitlimits, Redirect-Politik und Resolver setzt der Aufrufer wie bisher. Ist das
/// Außennetz gesperrt ([`aussennetz_sperren`]), trägt der Builder die Sackgasse schon.
pub fn client_builder(zweck: Zweck) -> reqwest::ClientBuilder {
    mit_aussennetz_sperre(reqwest::Client::builder().user_agent(user_agent(zweck)))
}

static AUSSENNETZ_GESPERRT: AtomicBool = AtomicBool::new(false);

/// Proxy, an dem niemand lauscht: jede Verbindung über ihn scheitert sofort.
const SACKGASSE: &str = "http://127.0.0.1:9";

/// Ziele, die an der Sackgasse vorbeigehen: Loopback mit Namen und Adressen.
const LOOPBACK: &str = "localhost,.localhost,127.0.0.0/8,::1";

/// Sperrt das Außennetz für alle danach gebauten Clients (`--ohne-aussennetz`, LLH-2616). Nur
/// in einem Debug-Build; im Release-Build `Err`, damit kein Produktivbinary still ohne Netz
/// läuft. Einmal beim Start aufrufen, bevor der erste Client entsteht.
pub fn aussennetz_sperren() -> Result<(), ()> {
    if !cfg!(debug_assertions) {
        return Err(());
    }
    AUSSENNETZ_GESPERRT.store(true, Ordering::SeqCst);
    Ok(())
}

/// Ist das Außennetz gesperrt?
pub fn aussennetz_gesperrt() -> bool {
    AUSSENNETZ_GESPERRT.load(Ordering::SeqCst)
}

/// Setzt die Sackgasse, wenn das Außennetz gesperrt ist; sonst bleibt `builder` unverändert.
/// Wer nach [`client_builder`] `.no_proxy()` aufruft, ruft das danach noch einmal auf.
pub fn mit_aussennetz_sperre(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    sperre_anwenden(builder, aussennetz_gesperrt())
}

fn sperre_anwenden(builder: reqwest::ClientBuilder, gesperrt: bool) -> reqwest::ClientBuilder {
    if !gesperrt {
        return builder;
    }
    let sackgasse = reqwest::Proxy::all(SACKGASSE)
        .expect("Sackgassen-Proxy lesbar")
        .no_proxy(reqwest::NoProxy::from_string(LOOPBACK));
    builder.proxy(sackgasse)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Ein Loopback-Server, der jede Anfrage mit 200 „da“ beantwortet; liefert seine Adresse.
    async fn loopback_server() -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let adresse = format!("http://127.0.0.1:{}/", l.local_addr().unwrap().port());
        tokio::spawn(async move {
            while let Ok((mut s, _)) = l.accept().await {
                let mut puffer = [0u8; 2048];
                let _ = s.read(&mut puffer).await;
                let _ = s
                    .write_all(
                        b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\nda",
                    )
                    .await;
            }
        });
        adresse
    }

    /// LLH-2616: gesperrt scheitert ein Abruf nach draußen sofort an der Sackgasse, ohne auf eine
    /// Frist zu warten. 192.0.2.1 (TEST-NET-1) wäre sonst ein Ziel, das nie antwortet.
    #[tokio::test]
    async fn gesperrt_scheitert_draussen_sofort() {
        let client = sperre_anwenden(client_builder(Zweck::Lagekarte), true)
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap();
        let start = std::time::Instant::now();
        let fehler = client.get("http://192.0.2.1/").send().await.unwrap_err();
        assert!(fehler.is_connect(), "{fehler:?}");
        assert!(start.elapsed() < std::time::Duration::from_secs(5));
        let fehler = client.get("https://192.0.2.1/").send().await.unwrap_err();
        assert!(fehler.is_connect(), "{fehler:?}");
    }

    /// LLH-2616: Loopback geht gesperrt an der Sackgasse vorbei (zweite Instanz, Attrappen).
    #[tokio::test]
    async fn gesperrt_bleibt_loopback_erreichbar() {
        let adresse = loopback_server().await;
        let client = sperre_anwenden(client_builder(Zweck::Instanzkopplung), true)
            .build()
            .unwrap();
        let antwort = client.get(&adresse).send().await.unwrap();
        assert_eq!(antwort.text().await.unwrap(), "da");
        let ueber_namen = adresse.replace("127.0.0.1", "localhost");
        let antwort = client.get(&ueber_namen).send().await.unwrap();
        assert_eq!(antwort.text().await.unwrap(), "da");
    }

    /// LLH-2616: Die Sperre greift auch nach `.no_proxy()`, wenn der Aufrufer sie wieder setzt
    /// (Zielschutz der Webhooks und Adapter).
    #[tokio::test]
    async fn sperre_nach_no_proxy_wieder_gesetzt() {
        let client = sperre_anwenden(client_builder(Zweck::Webhook).no_proxy(), true)
            .build()
            .unwrap();
        let fehler = client.get("http://192.0.2.1/").send().await.unwrap_err();
        assert!(fehler.is_connect(), "{fehler:?}");
    }

    #[test]
    fn kennung_nennt_zweck_version_und_adresse() {
        let ua = kennung(Zweck::Geocoder, None);
        assert_eq!(
            ua,
            format!(
                "LifelineHub-Geocoder/{} (+https://github.com/rubenvitt/lifeline-hub)",
                env!("CARGO_PKG_VERSION")
            )
        );
        assert!(!ua.contains("/1.0 "), "{ua}");
    }

    #[test]
    fn kennung_mit_kontakt() {
        let ua = kennung(Zweck::Lagekarte, Some("betrieb@example.org"));
        assert!(
            ua.ends_with("(+https://github.com/rubenvitt/lifeline-hub; betrieb@example.org)"),
            "{ua}"
        );
        assert!(ua.starts_with("LifelineHub-Lagekarte/"), "{ua}");
    }

    #[test]
    fn jede_kennung_ist_ein_gueltiger_header() {
        for zweck in [
            Zweck::Geocoder,
            Zweck::Lagekarte,
            Zweck::Kartenproxy,
            Zweck::Kartendownload,
            Zweck::KartenService,
            Zweck::Oidc,
            Zweck::WebPush,
            Zweck::IosPush,
            Zweck::Instanzkopplung,
            Zweck::Anbindung,
            Zweck::Webhook,
            Zweck::Adapter,
            Zweck::Leckpruefung,
        ] {
            for kontakt in [None, Some("https://drk.example.org/kontakt")] {
                let ua = kennung(zweck, kontakt);
                assert!(reqwest::header::HeaderValue::from_str(&ua).is_ok(), "{ua}");
            }
        }
    }

    #[test]
    fn kontakt_pruefen_trimmt_und_lehnt_ab() {
        assert_eq!(
            kontakt_pruefen("  betrieb@example.org ").as_deref(),
            Ok("betrieb@example.org")
        );
        assert_eq!(
            kontakt_pruefen("https://drk.example.org/kontakt").as_deref(),
            Ok("https://drk.example.org/kontakt")
        );
        assert_eq!(
            kontakt_pruefen("DRK Nord, betrieb@example.org").as_deref(),
            Ok("DRK Nord, betrieb@example.org")
        );
        for falsch in [
            "",
            "   ",
            "a)b",
            "a(b",
            "a;b",
            "zeile\numbruch",
            "tab\tzeichen",
            "betrieb@exämple.org",
        ] {
            assert!(kontakt_pruefen(falsch).is_err(), "{falsch:?}");
        }
        assert!(kontakt_pruefen(&"x".repeat(KONTAKT_MAX)).is_ok());
        assert!(kontakt_pruefen(&"x".repeat(KONTAKT_MAX + 1)).is_err());
    }
}
