//! Aggregator für externe Fachebenen (NINA, DWD, PEGELONLINE, KRITIS/OSM-Extrakt u. a.): holt
//! Geodaten, normalisiert sie zu GeoJSON und liefert einen einheitlichen Umschlag mit
//! definiertem Offline-Verhalten. `FachebenenState` trägt außerdem Basis-URLs und Bremsen der
//! Einsatz-Nachschlagequellen (Pegel, Wetter).

pub mod adressindex;
pub mod assets;
pub mod auto_aktualisierung;
pub mod cache;
pub mod cog;
pub mod copernicus;
pub mod copernicus_alt;
pub mod copernicus_bilder;
pub mod dienst;
pub mod download;
pub mod in_place;
pub mod katalog;
pub mod kritis;
pub mod luftqualitaet;
pub mod mbtiles;
pub mod normalisierung;
pub mod odl_grundpegel;
pub mod proxy;
pub mod quellen;
pub mod registry;
pub mod tile_cache;
pub mod typen;

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

/// Betriebs-/Sicherheitsschalter der Karten-Module, einmal beim Serverstart per
/// [`init_karte_config`] aus der CLI/ENV-`Config` gesetzt (LFH-239). Damit stehen sie in
/// `--help` und im Startup-Log, und eine ambient gesetzte Variable kann den SSRF-Guard nicht
/// still schwächen.
///
/// Prozessweiter `OnceLock` statt `AppState`, weil der kritische Aufrufer
/// (`proxy::ssrf_redirect_policy`) ein `'static`-Closure in einem `OnceLock`-Client ist. Im
/// Testprozess bleibt er uninitialisiert, dort gilt also immer der sichere Default.
#[derive(Debug, Clone, Default)]
pub struct KarteConfig {
    /// Dev-Escape: erlaubt Downloads von Loopback-Adressen (auch http). Default AUS.
    pub download_allow_loopback: bool,
    /// Override der Manifest-URL des Offline-Katalogs. `None` → einkompilierter Pin.
    pub offline_katalog_manifest_url: Option<String>,
    /// Zusätzlich vertraute Schlüssel des signierten Manifests (LLH-2203, LLH-2655, ADR-0194),
    /// neben den einkompilierten aus `crates/karten-katalog/manifest-schluessel.pub`.
    pub offline_katalog_schluessel: Vec<karten_katalog::signatur::Vertraut>,
}

static KARTE_CONFIG: OnceLock<KarteConfig> = OnceLock::new();

/// Setzt die prozessweite Karten-Konfiguration (einmal beim Serverstart). Idempotent —
/// ein zweiter Aufruf wird ignoriert.
pub fn init_karte_config(cfg: KarteConfig) {
    let _ = KARTE_CONFIG.set(cfg);
}

/// Aktuelle Karten-Konfiguration; ohne Initialisierung (z. B. in Tests) der sichere Default.
pub fn karte_config() -> &'static KarteConfig {
    KARTE_CONFIG.get_or_init(KarteConfig::default)
}

/// Geteilter Zustand des Aggregators. Der Cache liegt in der DB (s. `cache`); `inflight`
/// verhindert parallele Hintergrund-Refreshes desselben Schlüssels.
#[derive(Clone)]
pub struct FachebenenState {
    pub client: reqwest::Client,
    pub inflight: Arc<Mutex<HashSet<String>>>,
    /// Basis-URL der PEGELONLINE-REST-API für Zeitreihen (`crate::pegel::abruf`). Tests lenken sie
    /// über [`FachebenenState::mit_pegel_basis_url`] um, damit kein Test ins Netz geht.
    pub pegel_basis_url: Arc<str>,
    /// Letzter gescheiterter Zeitreihenabruf je Station. Während der Abkühlung
    /// (`pegel::abruf::ABKUEHLUNG`) wird die Station nicht erneut angefragt, sonst warteten bei
    /// unbekannter UUID oder hängender Quelle alle Aufrufe bis zur Frist. Je `AppState`, damit
    /// Tests
    /// einander nicht beeinflussen.
    pub pegel_fehlschlag: Arc<Mutex<HashMap<String, Instant>>>,
    /// Basis-URL von Bright Sky für Warnungen und Vorhersage (`crate::wetter::abruf`), etwa gegen
    /// eine eigene Instanz austauschbar. Tests lenken sie über
    /// [`FachebenenState::mit_wetter_basis_url`] auf einen Stub.
    pub wetter_basis_url: Arc<str>,
    /// Wetter-Doppel der e2e-Suite (LLH-2523): statt Bright Sky feste Antworten ohne Warnung
    /// (`crate::wetter::doppel`). Nur über [`FachebenenState::mit_wetter_doppel`], das es nur in
    /// Debug-Builds gibt.
    pub wetter_doppel: bool,
    /// Letzter gescheiterter Wetterabruf je Cache-Schlüssel, getrennt von
    /// [`Self::pegel_fehlschlag`]: ein Ausfall von Bright Sky sperrt keine Pegelstation.
    pub wetter_fehlschlag: Arc<Mutex<HashMap<String, Instant>>>,
    /// Basis-URL der NINA-API (warnung.bund.de, `mowas/mapData.json` und
    /// `warnings/{id}.geojson`). Tests lenken sie über [`FachebenenState::mit_nina_basis_url`] auf
    /// eine Attrappe (LLH-2104).
    pub nina_basis_url: Arc<str>,
    /// Fachebenen, die der Betreiber abgeschaltet hat (LLH-2104, heute nur `nina` über
    /// `--nina false`). Die Route antwortet für sie 404, bevor ein Cache oder eine Quelle
    /// gefragt wird; `GET /api/map/config` meldet sie, damit die Lagekarte sie ausblendet.
    pub abgeschaltet: Arc<[&'static str]>,
    /// Server ohne Internet (`--internet false`, LLH-2680): Wetter und Pegel fragen keine Quelle
    /// und melden `abgeschaltet`; die Fachebenen aus dem Netz stehen in [`Self::abgeschaltet`].
    /// Nur über [`FachebenenState::ohne_internet`].
    pub ohne_internet: bool,
    /// Plätze für kalte Abrufe je Ausschnitt (bbox-Schlüssel: Energie-OSM, Copernicus,
    /// Copernicus-Bilderliste), über alle Schlüssel zusammen (LLH-2200). Der Platz gehört der
    /// abgelösten Task, gilt also auch nach dem Ende des Handlers. Ist keiner frei, startet kein
    /// Abruf (`quellen::liefere_geloest`). Je `AppState`, damit Tests eine enge Grenze setzen.
    pub bbox_abrufe: Arc<tokio::sync::Semaphore>,
}

/// Obergrenze gleichzeitiger Abrufe je Ausschnitt, nach dem Muster
/// [`proxy::MAX_GLEICHZEITIGE_PROXY_ABRUFE`] (LLH-2200). Overpass gibt je Adresse ohnehin nur
/// zwei Plätze, Copernicus fragt je Schlüssel mehrere Dateien; mehr Gleichzeitigkeit nützt keiner
/// Führungsstelle, der Aufwärmtakt der Lagekarte holt die Ebene beim nächsten Poll.
pub const MAX_GLEICHZEITIGE_BBOX_ABRUFE: usize = 4;

/// Produktive Basis-URL der PEGELONLINE-REST-API v2.
pub const PEGELONLINE_BASIS_URL: &str = "https://www.pegelonline.wsv.de/webservices/rest-api/v2";

/// Produktive Basis-URL der NINA-API des BBK (MoWaS-Warnungen).
/// Fachebenen der Lagekarte, die je Anfrage aus dem Netz kommen (LLH-2680). Ohne Internet
/// schaltet [`FachebenenState::ohne_internet`] sie ab. Jede neue Quelle der Route
/// `GET /api/map/overlays/{quelle}` gehört hierher oder sagt, warum nicht (KRITIS: eigener Bestand).
pub const FACHEBENEN_AUS_DEM_NETZ: &[&str] = &[
    "dwd",
    "pegelonline",
    "nina",
    "hochwasser",
    "autobahn",
    "autobahn_parken",
    "luftqualitaet",
    "odl",
    "energie",
    "copernicus",
];

pub const NINA_BASIS_URL: &str = "https://warnung.bund.de/api31";

/// Produktive Basis-URL von Bright Sky (freie JSON-API auf DWD-Open-Data, ohne Schlüssel).
pub const BRIGHTSKY_BASIS_URL: &str = "https://api.brightsky.dev";

impl FachebenenState {
    pub fn neu() -> Self {
        let client = crate::ausgehend::client_builder(crate::ausgehend::Zweck::Lagekarte)
            .timeout(Duration::from_secs(8))
            // Die 8 s gelten der ganzen Anfrage: ungepackt bräuchte ODL bei ~1 Mbit/s rund 7 s
            // (LFH-599). Ausdrücklich, obwohl Vorgabe — Proxy und Download schalten es ab.
            .gzip(true)
            // Keinen Weiterleitungen folgen (LLH-2200, AUSG-03): sonst holte der Server ein Ziel,
            // das eine Quelle per 30x nennt, auch http, Loopback oder LAN. Keine der festen
            // Quellen leitet um (geprüft 30.11.2026); ein 30x gilt wie jeder Nicht-Erfolg. Der
            // Client trägt auch Pegel, Wetter und das Katalog-Manifest.
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("reqwest-Client baubar");
        FachebenenState {
            client,
            inflight: Arc::new(Mutex::new(HashSet::new())),
            pegel_basis_url: Arc::from(PEGELONLINE_BASIS_URL),
            pegel_fehlschlag: Arc::new(Mutex::new(HashMap::new())),
            wetter_basis_url: Arc::from(BRIGHTSKY_BASIS_URL),
            wetter_doppel: false,
            wetter_fehlschlag: Arc::new(Mutex::new(HashMap::new())),
            nina_basis_url: Arc::from(NINA_BASIS_URL),
            abgeschaltet: Arc::from([]),
            ohne_internet: false,
            bbox_abrufe: Arc::new(tokio::sync::Semaphore::new(MAX_GLEICHZEITIGE_BBOX_ABRUFE)),
        }
    }

    /// Setzt die Grenze gleichzeitiger Abrufe je Ausschnitt (Tests).
    pub fn mit_bbox_abruf_grenze(mut self, plaetze: usize) -> Self {
        self.bbox_abrufe = Arc::new(tokio::sync::Semaphore::new(plaetze));
        self
    }

    /// Lenkt die PEGELONLINE-Zeitreihenabrufe auf eine andere Basis-URL (Tests).
    pub fn mit_pegel_basis_url(mut self, url: &str) -> Self {
        self.pegel_basis_url = Arc::from(url.trim_end_matches('/'));
        self
    }

    /// Lenkt die Wetterabrufe (Bright Sky) auf eine andere Basis-URL (Tests).
    pub fn mit_wetter_basis_url(mut self, url: &str) -> Self {
        self.wetter_basis_url = Arc::from(url.trim_end_matches('/'));
        self
    }

    /// Schaltet das Wetter-Doppel zu (`--wetter-doppel`, LLH-2523): kein Abruf bei Bright Sky,
    /// feste Antworten ohne Warnung. Nur in einem Debug-Build; im Release-Build immer `None`,
    /// damit kein Produktivbinary eine amtliche Warnung verschluckt.
    pub fn mit_wetter_doppel(mut self) -> Option<Self> {
        if !cfg!(debug_assertions) {
            return None;
        }
        self.wetter_doppel = true;
        Some(self)
    }

    /// Schaltet die genannten Fachebenen ab (LLH-2104).
    pub fn mit_abgeschaltet(mut self, quellen: &[&'static str]) -> Self {
        self.abgeschaltet = Arc::from(quellen);
        self
    }

    /// Server ohne Internet (LLH-2680): schaltet alle Fachebenen ab, die je Anfrage aus dem Netz
    /// kommen ([`FACHEBENEN_AUS_DEM_NETZ`]), zusätzlich zu den schon abgeschalteten, und Wetter
    /// und Pegel fragen keine Quelle mehr. KRITIS bleibt: Sie kommt aus dem eigenen Bestand.
    pub fn ohne_internet(mut self) -> Self {
        let mut quellen: Vec<&'static str> = self.abgeschaltet.to_vec();
        for q in FACHEBENEN_AUS_DEM_NETZ {
            if !quellen.contains(q) {
                quellen.push(q);
            }
        }
        self.abgeschaltet = Arc::from(quellen);
        self.ohne_internet = true;
        self
    }

    /// Hat der Betreiber diese Fachebene abgeschaltet?
    pub fn is_abgeschaltet(&self, quelle: &str) -> bool {
        self.abgeschaltet.contains(&quelle)
    }

    /// Lenkt die NINA-Abrufe auf eine andere Basis-URL (Tests).
    pub fn mit_nina_basis_url(mut self, url: &str) -> Self {
        self.nina_basis_url = Arc::from(url.trim_end_matches('/'));
        self
    }
}

impl Default for FachebenenState {
    fn default() -> Self {
        Self::neu()
    }
}

/// Vermerkt den Ausgang eines Abrufs im Fehlschlag-Merker (Pegel, Wetter): Erfolg räumt den
/// Schlüssel, Fehlschlag startet seine Abkühlung. Dabei fällt jeder Eintrag weg, dessen
/// Abkühlung vorbei ist (LFH-919): sonst blieben Schlüssel, die nie wieder gelingen (eine
/// unbekannte Pegel-UUID bekommt dauerhaft 404), bis zum Neustart stehen. Der Merker hält so nur
/// die Fehlschläge der letzten `abkuehlung`; je Schlüssel gibt es darin höchstens einen Abruf.
pub(crate) fn ausgang_vermerken(
    merker: &Mutex<HashMap<String, Instant>>,
    schluessel: String,
    erfolg: bool,
    abkuehlung: Duration,
) {
    let jetzt = Instant::now();
    let mut merker = merker.lock().unwrap_or_else(|e| e.into_inner());
    merker.retain(|_, t| jetzt.saturating_duration_since(*t) < abkuehlung);
    if erfolg {
        merker.remove(&schluessel);
    } else {
        merker.insert(schluessel, jetzt);
    }
}

/// Loopback-Quelle, die immer gzip-kodiert antwortet und den `Accept-Encoding`-Kopf der Anfrage
/// mitschreibt (LFH-599). Geteilt von den Tests des Fachebenen-, Proxy- und Download-Clients.
#[cfg(test)]
pub(crate) mod gzip_fixture {
    use std::sync::{Arc, Mutex};

    /// Entpackter Inhalt von [`GZIP`].
    pub const ROH: &[u8] = br#"{"ebene":"odl","werte":[1,2,3]}"#;

    /// `ROH`, mit gzip gepackt (`mtime = 0`, damit die Bytes fest sind).
    pub const GZIP: &[u8] = &[
        0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0x03, 0xab, 0x56, 0x4a, 0x4d, 0x4a,
        0xcd, 0x4b, 0x55, 0xb2, 0x52, 0xca, 0x4f, 0xc9, 0x51, 0xd2, 0x51, 0x2a, 0x4f, 0x2d, 0x2a,
        0x01, 0xf2, 0xa2, 0x0d, 0x75, 0x8c, 0x74, 0x8c, 0x63, 0x6b, 0x01, 0xff, 0xda, 0xc4, 0xfb,
        0x1f, 0x00, 0x00, 0x00,
    ];

    /// `Accept-Encoding` der letzten Anfrage; `None`, solange keine kam oder sie keinen trug.
    pub type Mitschrift = Arc<Mutex<Option<String>>>;

    /// Startet die Quelle und liefert ihre URL samt Mitschrift.
    pub async fn spawn() -> (String, Mitschrift) {
        use axum::{http::HeaderMap, response::Response, routing::get, Router};
        let mitschrift: Mitschrift = Arc::new(Mutex::new(None));
        let m = mitschrift.clone();
        let app = Router::new().route(
            "/q",
            get(move |headers: HeaderMap| {
                let m = m.clone();
                async move {
                    *m.lock().unwrap() = headers
                        .get("accept-encoding")
                        .and_then(|v| v.to_str().ok())
                        .map(str::to_string);
                    Response::builder()
                        .header("content-type", "application/json")
                        .header("content-encoding", "gzip")
                        .body(axum::body::Body::from(GZIP))
                        .unwrap()
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        (format!("http://127.0.0.1:{}/q", addr.port()), mitschrift)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // LFH-599: die Fachebenen-Quellen liefern gzip (ODL 890 KB → 81 KB), der Client muss es
    // anbieten und selbst entpacken — die Normalisierer sehen weiter das rohe JSON.
    #[tokio::test]
    async fn fachebenen_client_handelt_gzip_aus_und_entpackt() {
        let (url, mitschrift) = gzip_fixture::spawn().await;
        let text = FachebenenState::neu()
            .client
            .get(&url)
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert_eq!(text.as_bytes(), gzip_fixture::ROH, "Antwort entpackt");
        let angeboten = mitschrift.lock().unwrap().clone().unwrap_or_default();
        assert!(
            angeboten.contains("gzip"),
            "Accept-Encoding bietet gzip an, war {angeboten:?}"
        );
    }

    /// LLH-2200 (AUSG-03): Ein 30x einer Fachebenen-Quelle wird nicht verfolgt. Das Ziel bekommt
    /// keine Anfrage, und der Abruf scheitert wie jeder andere Nicht-Erfolg. Derselbe Client holt
    /// Pegel, Wetter und das Katalog-Manifest.
    #[tokio::test]
    async fn fachebenen_client_folgt_keiner_weiterleitung() {
        use axum::{http::StatusCode, response::IntoResponse, routing::get, Router};
        use std::sync::atomic::{AtomicBool, Ordering};
        let ziel_erreicht = Arc::new(AtomicBool::new(false));
        let z = ziel_erreicht.clone();
        let app = Router::new()
            .route(
                "/quelle",
                get(|| async {
                    (StatusCode::FOUND, [("location", "/ziel")], "umgeleitet").into_response()
                }),
            )
            .route(
                "/ziel",
                get(move || {
                    z.store(true, Ordering::SeqCst);
                    async { r#"{"type":"FeatureCollection","features":[]}"# }
                }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        let url = format!("http://{addr}/quelle");
        let fe = FachebenenState::neu();
        let antwort = fe.client.get(&url).send().await.unwrap();
        assert_eq!(antwort.status(), reqwest::StatusCode::FOUND);
        let fehler = quellen::hole_json(&fe.client, &url).await.unwrap_err();
        assert!(fehler.contains("302"), "{fehler}");
        assert!(
            !ziel_erreicht.load(Ordering::SeqCst),
            "das Ziel der Weiterleitung wurde abgerufen"
        );
    }

    #[test]
    fn wetter_basis_vorgabe_und_setter() {
        let fe = FachebenenState::neu();
        assert_eq!(&*fe.wetter_basis_url, BRIGHTSKY_BASIS_URL);
        let fe = fe.mit_wetter_basis_url("http://127.0.0.1:9/");
        assert_eq!(&*fe.wetter_basis_url, "http://127.0.0.1:9");
        assert_eq!(
            &*fe.pegel_basis_url, PEGELONLINE_BASIS_URL,
            "die Pegel-Basis bleibt unberührt"
        );
    }

    #[test]
    fn ein_vermerk_raeumt_abgelaufene_fehlschlaege() {
        let merker = Mutex::new(HashMap::new());
        let abkuehlung = Duration::from_millis(50);
        ausgang_vermerken(&merker, "alt".into(), false, abkuehlung);
        std::thread::sleep(abkuehlung);
        ausgang_vermerken(&merker, "frisch".into(), false, abkuehlung);
        let merker = merker.into_inner().unwrap();
        assert!(
            !merker.contains_key("alt"),
            "die Abkühlung von `alt` ist vorbei"
        );
        assert!(merker.contains_key("frisch"));
    }

    #[test]
    fn ein_erfolg_raeumt_seinen_schluessel_und_abgelaufene() {
        let merker = Mutex::new(HashMap::new());
        let abkuehlung = Duration::from_millis(50);
        ausgang_vermerken(&merker, "alt".into(), false, abkuehlung);
        ausgang_vermerken(&merker, "x".into(), false, abkuehlung);
        std::thread::sleep(abkuehlung);
        ausgang_vermerken(&merker, "y".into(), false, Duration::from_secs(60));
        ausgang_vermerken(&merker, "y".into(), true, abkuehlung);
        assert!(merker.into_inner().unwrap().is_empty());
    }

    #[test]
    fn wetter_und_pegel_kuehlen_getrennt_ab() {
        // Ein Wetterausfall sperrt keine Pegelstation und umgekehrt: zwei eigene Merker.
        let fe = FachebenenState::neu();
        fe.wetter_fehlschlag
            .lock()
            .unwrap()
            .insert("x".into(), Instant::now());
        assert!(fe.pegel_fehlschlag.lock().unwrap().is_empty());
        assert!(!Arc::ptr_eq(&fe.wetter_fehlschlag, &fe.pegel_fehlschlag));
    }
}
