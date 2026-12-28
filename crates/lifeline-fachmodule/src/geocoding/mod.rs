//! Geocoding & Peilung für die Koordinaten-Plausibilitätsprüfung (Ort-Vorschau) und die
//! Ortssuche der Lagekarte (Vorwärtssuche, `suche`, LFH-638).
//!
//! Schichten:
//! - `peilung` — reine Mathematik (Haversine + 8-Strich-Bearing) zum nächsten bekannten
//!   verorteten Einsatz-Marker. Funktioniert IMMER offline, ohne externen Dienst.
//! - Reverse-Geocoding — ergänzt einen Ortsnamen über einen konfigurierbaren
//!   Nominatim-kompatiblen Dienst, mit hartem Timeout, Token-Bucket-Rate-Limit und Cache.
//! - Vorwärtssuche (`suche`) — Adresse → Koordinaten über denselben Dienst und denselben
//!   Token-Bucket, mit Prozess-Cache; Geocoder-Fehler sind ein Ergebnis, kein Fehler.
//!
//! DATENSCHUTZ (bewusste Abwägung): Der Default-Geocoder (öffentlicher Nominatim) sendet die
//! Einsatz-Koordinate an einen Dritt-Server — anders als die *Pulls* öffentlicher Warndaten
//! (NINA/DWD/Pegel). Der Cache-Key wird auf ~100 m gerundet (Nachbarpunkte teilen einen
//! Eintrag). Admins können eine eigene Geocoder-URL hinterlegen. Die Peilung kommt ohne jeden
//! externen Dienst aus. Die Vorwärtssuche sendet den Suchtext und, mit verortetem Einsatzort,
//! einen groben Ausschnitt (±0,25°) an denselben Dienst; der Suchtext steht in keiner Log-Zeile
//! und wird nur im Prozess gecacht (`suche.rs`).

pub mod cache;
pub mod marker;
pub mod offline;
pub mod peilung;
pub mod suche;

use sqlx::SqlitePool;
use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Öffentlicher Nominatim als Default-Geocoder (Admin kann pro Org überschreiben).
pub const NOMINATIM_DEFAULT: &str = "https://nominatim.openstreetmap.org";

/// Harter Timeout je Geocoder-Anfrage — die Peilung wartet nie aufs Netz.
const GEOCODER_TIMEOUT: Duration = Duration::from_millis(1500);

/// Cache-Einträge gelten 90 Tage als frisch; ältere lösen einen Hintergrund-Refresh aus.
const CACHE_TTL_SEKUNDEN: i64 = 90 * 24 * 3600;

/// Zustand des Geocoders einer Anwendung: Client, Token-Bucket (Nominatim-ToS: ≤ 1 req/s),
/// laufende Hintergrund-Auffrischungen des Reverse-Geocodings und Cache der Vorwärtssuche.
///
/// Liegt im `AppState` (LLH-2349), nicht in einem prozessweiten `static`: Der Server baut genau
/// einen `AppState`, also gilt im Betrieb weiter **ein** Bucket für die ganze Anwendung. Jede
/// Test-App hat ihren eigenen, damit sich Tests derselben Binärdatei (Bündel seit LLH-2150) nicht
/// gegenseitig das Token nehmen. Klonen teilt den Zustand.
#[derive(Clone)]
pub struct Geocoder {
    client: reqwest::Client,
    bucket: Arc<Mutex<TokenBucket>>,
    inflight: Arc<Mutex<HashSet<String>>>,
    suche_cache: Arc<Mutex<suche::SuchCache>>,
    /// Server ohne Internet (`--internet false`, LLH-2680): der öffentliche Nominatim
    /// ([`NOMINATIM_DEFAULT`]) wird nie gefragt. Eine eigene Geocoder-URL der Organisation gilt
    /// weiter, sie kann im eigenen Netz liegen.
    ohne_internet: bool,
}

impl Default for Geocoder {
    fn default() -> Self {
        Self {
            client: geocoder_client(),
            bucket: Arc::new(Mutex::new(TokenBucket::neu(1.0, 1.0))),
            inflight: Arc::new(Mutex::new(HashSet::new())),
            suche_cache: Arc::new(Mutex::new(suche::SuchCache::default())),
            ohne_internet: false,
        }
    }
}

impl Geocoder {
    /// Fragt den öffentlichen Nominatim nie (LLH-2680): Suche meldet sofort `Abgeschaltet`
    /// (LLH-2738), Reverse sofort `None`, statt auf die Zeitschranke zu warten.
    pub fn ohne_internet(mut self) -> Self {
        self.ohne_internet = true;
        self
    }

    fn gesperrt(&self, base_url: &str) -> bool {
        self.ohne_internet && base_url.trim_end_matches('/') == NOMINATIM_DEFAULT
    }

    /// Reverse-Geocoding über Client und Token-Bucket dieser Anwendung.
    pub async fn reverse(
        &self,
        pool: &SqlitePool,
        base_url: &str,
        lat: f64,
        lon: f64,
    ) -> Option<String> {
        if self.gesperrt(base_url) {
            return None;
        }
        reverse_mit(
            &self.client,
            &self.bucket,
            &self.inflight,
            pool,
            base_url,
            lat,
            lon,
        )
        .await
    }

    /// Vorwärtssuche (LFH-638): derselbe Client und **derselbe** Token-Bucket wie
    /// [`Self::reverse`]; das Limit des Dienstes gilt für die Anwendung, nicht je Endpunkt.
    pub async fn suche(
        &self,
        base_url: &str,
        q: &str,
        ausschnitt: Option<suche::Ausschnitt>,
    ) -> suche::SuchErgebnis {
        if self.gesperrt(base_url) {
            return suche::SuchErgebnis::Abgeschaltet;
        }
        suche::suche_mit(
            &self.client,
            &self.bucket,
            &self.suche_cache,
            base_url,
            q,
            ausschnitt,
            suche::TOKEN_WARTEN_MAX,
        )
        .await
    }
}

/// Geocoder-Client der Anwendung. Folgt keinem Redirect (LFH-923): ein Redirect wiese den Abruf
/// auf ein Ziel, das der Admin nicht eingetragen hat; die freie Wahl der Geocoder-URL selbst
/// bleibt davon unberührt. Die Antwort liest jeder Abruf über [`crate::http_begrenzt`] mit
/// [`DECKEL_GEOCODER`](crate::http_begrenzt::DECKEL_GEOCODER), auch die gzip-gepackte.
fn geocoder_client() -> reqwest::Client {
    crate::ausgehend::client_builder(crate::ausgehend::Zweck::Geocoder)
        .timeout(GEOCODER_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("reqwest-Client baubar")
}

/// Einfacher Token-Bucket (max. `kapazitaet` Tokens, Nachfüllrate `rate_pro_sek`).
pub struct TokenBucket {
    tokens: f64,
    kapazitaet: f64,
    rate_pro_sek: f64,
    zuletzt: Instant,
}

impl TokenBucket {
    pub fn neu(rate_pro_sek: f64, kapazitaet: f64) -> Self {
        Self {
            tokens: kapazitaet,
            kapazitaet,
            rate_pro_sek,
            zuletzt: Instant::now(),
        }
    }

    /// Ein Token nehmen, falls verfügbar; füllt vorher zeitanteilig nach.
    pub fn try_take(&mut self) -> bool {
        let jetzt = Instant::now();
        let verstrichen = jetzt.duration_since(self.zuletzt).as_secs_f64();
        self.tokens = (self.tokens + verstrichen * self.rate_pro_sek).min(self.kapazitaet);
        self.zuletzt = jetzt;
        if self.tokens >= 1.0 {
            self.tokens -= 1.0;
            true
        } else {
            false
        }
    }
}

/// Rate-limitierter Geocode + Cache-Write (keine Cache-Lesung). None bei Limit/Offline/leer.
/// Guard NICHT über das await halten (Send): Scope in `{}` block, nur `bool` verlässt diesen.
async fn geocode_und_schreibe(
    client: &reqwest::Client,
    bucket: &Mutex<TokenBucket>,
    pool: &SqlitePool,
    base_url: &str,
    lat: f64,
    lon: f64,
) -> Option<String> {
    // Rate-Limit: Guard im Block halten — kein await innerhalb, nur bool heraus.
    let darf_anfragen = {
        let mut g = bucket.lock().unwrap_or_else(|e| e.into_inner());
        g.try_take()
    };
    if !darf_anfragen {
        return None;
    }
    let (lat_key, lon_key) = cache::schluessel(lat, lon);
    let url = format!(
        "{}/reverse?lat={lat}&lon={lon}&format=jsonv2&zoom=18&accept-language=de",
        base_url.trim_end_matches('/')
    );
    let name = match client.get(&url).send().await {
        Ok(r) if r.status().is_success() => {
            match crate::http_begrenzt::lies_json_begrenzt::<serde_json::Value>(
                r,
                crate::http_begrenzt::DECKEL_GEOCODER,
            )
            .await
            {
                Ok(v) => v
                    .get("display_name")
                    .and_then(|n| n.as_str())
                    .map(String::from),
                Err(e) => {
                    tracing::debug!("Geocoder-Antwort: {e}");
                    None
                }
            }
        }
        // Ein Redirect wird nicht verfolgt (s. `geocoder_client`); ohne `warn` fiele eine
        // `http://`-Basis, die auf https umleitet, im Betrieb nur als fehlender Ortsname auf.
        Ok(r) if r.status().is_redirection() => {
            tracing::warn!(
                "Geocoder antwortet mit Umleitung (HTTP {}); Geocoder-URL in den \
                 Org-Einstellungen prüfen",
                r.status()
            );
            None
        }
        Ok(r) => {
            tracing::debug!("Geocoder HTTP {}", r.status());
            None
        }
        // Ohne URL: sie trüge die Koordinate (LLH-1376, keine Koordinate im Log).
        Err(e) => {
            tracing::debug!(
                "Geocoder-Fetch fehlgeschlagen (timeout={}, connect={})",
                e.is_timeout(),
                e.is_connect()
            );
            None
        }
    };
    if let Some(n) = &name {
        if !n.is_empty() {
            cache::schreibe(pool, lat_key, lon_key, n).await;
        }
    }
    name.filter(|n| !n.is_empty())
}

/// Reverse-Geocoding (injizierbar, für Tests). Reihenfolge: Cache → Rate-Limit → HTTP.
/// Cache-Treffer umgeht Rate-Limit UND Timeout. Stale Cache-Treffer lösen Hintergrund-Refresh aus.
/// Jeder Fehlerpfad liefert `None`.
pub async fn reverse_mit(
    client: &reqwest::Client,
    bucket: &Arc<Mutex<TokenBucket>>,
    inflight: &Arc<Mutex<HashSet<String>>>,
    pool: &SqlitePool,
    base_url: &str,
    lat: f64,
    lon: f64,
) -> Option<String> {
    let (lat_key, lon_key) = cache::schluessel(lat, lon);

    // 1. Cache (mit Alter).
    if let Some((name, alter)) = cache::lese_mit_alter(pool, lat_key, lon_key).await {
        if alter > CACHE_TTL_SEKUNDEN {
            // Stale → alten Wert SOFORT liefern, im Hintergrund auffrischen (1× pro Key).
            let key = format!("{lat_key}:{lon_key}");
            let claimed = inflight
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(key.clone());
            if claimed {
                let (client, bucket, inflight, pool, base) = (
                    client.clone(),
                    bucket.clone(),
                    inflight.clone(),
                    pool.clone(),
                    base_url.to_string(),
                );
                tokio::spawn(async move {
                    geocode_und_schreibe(&client, &bucket, &pool, &base, lat, lon).await;
                    inflight
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .remove(&key);
                });
            }
        }
        return Some(name);
    }

    // 2. Kalt → foreground holen.
    geocode_und_schreibe(client, bucket, pool, base_url, lat, lon).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::response::IntoResponse;

    /// LLH-2349: Zwei Anwendungen (Test-Apps) teilen keinen Bucket; ein Klon (Handler derselben
    /// App) teilt ihn.
    #[test]
    fn geocoder_je_anwendung_eigener_bucket_klon_teilt() {
        let nimm = |g: &Geocoder| g.bucket.lock().unwrap().try_take();
        let a = Geocoder::default();
        let b = Geocoder::default();
        assert!(nimm(&a));
        assert!(!nimm(&a.clone()), "Klon teilt den Bucket");
        assert!(nimm(&b), "andere Anwendung hat ihr eigenes Token");
    }

    /// LLH-2680: Ohne Internet fragt der Geocoder den öffentlichen Nominatim nie und wartet auf
    /// nichts; eine eigene Adresse (etwa im eigenen Netz) bleibt erlaubt.
    #[tokio::test]
    async fn ohne_internet_nie_der_oeffentliche_nominatim() {
        let g = Geocoder::default().ohne_internet();
        assert!(g.gesperrt(NOMINATIM_DEFAULT));
        assert!(g.gesperrt(&format!("{NOMINATIM_DEFAULT}/")));
        assert!(!g.gesperrt("http://geocoder.intern:8080"));
        assert!(!Geocoder::default().gesperrt(NOMINATIM_DEFAULT));
        assert!(matches!(
            g.suche(NOMINATIM_DEFAULT, "Musterstadt", None).await,
            suche::SuchErgebnis::Abgeschaltet
        ));
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();
        assert_eq!(g.reverse(&pool, NOMINATIM_DEFAULT, 52.0, 9.0).await, None);
    }

    #[test]
    fn token_bucket_erlaubt_eines_dann_sperrt() {
        let mut b = TokenBucket::neu(1.0, 1.0);
        assert!(b.try_take()); // erstes Token
        assert!(!b.try_take()); // sofort danach gesperrt
    }

    /// Startet einen Mini-HTTP-Stub auf einem Ephemeral-Port; liefert (base_url, handle).
    async fn stub(antwort: serde_json::Value) -> (String, tokio::task::JoinHandle<()>) {
        let app = axum::Router::new().route(
            "/reverse",
            axum::routing::get(move || {
                let a = antwort.clone();
                async move { axum::Json(a) }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = tokio::spawn(async move {
            axum::serve(listener, app).await.ok();
        });
        (format!("http://{addr}"), handle)
    }

    /// Ephemeral-Port binden und sofort freigeben → garantiert refused Connection (Offline).
    fn geschlossener_port() -> String {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        drop(l);
        format!("http://127.0.0.1:{port}")
    }

    fn test_client() -> reqwest::Client {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_millis(1500))
            .build()
            .unwrap()
    }

    fn arc_bucket(drain: bool) -> Arc<Mutex<TokenBucket>> {
        let mut b = TokenBucket::neu(1.0, 1.0);
        if drain {
            b.try_take();
        }
        Arc::new(Mutex::new(b))
    }

    fn arc_inflight() -> Arc<Mutex<HashSet<String>>> {
        Arc::new(Mutex::new(HashSet::new()))
    }

    #[tokio::test]
    async fn erfolg_liefert_display_name_und_cached() {
        let pool = crate::db::test_pool().await;
        let (base, _h) =
            stub(serde_json::json!({ "display_name": "Hauptstr. 5, Musterstadt" })).await;
        let name = reverse_mit(
            &test_client(),
            &arc_bucket(false),
            &arc_inflight(),
            &pool,
            &base,
            51.1604,
            10.4514,
        )
        .await;
        assert_eq!(name.as_deref(), Some("Hauptstr. 5, Musterstadt"));
        // In den Cache geschrieben.
        let (la, lo) = cache::schluessel(51.1604, 10.4514);
        assert_eq!(
            cache::lese(&pool, la, lo).await.as_deref(),
            Some("Hauptstr. 5, Musterstadt")
        );
    }

    #[tokio::test]
    async fn cache_hit_umgeht_http_und_rate_limit() {
        let pool = crate::db::test_pool().await;
        let (la, lo) = cache::schluessel(51.1604, 10.4514);
        cache::schreibe(&pool, la, lo, "Aus Cache").await;
        // Base zeigt auf geschlossenen Port; Bucket leer → trotzdem Treffer aus Cache.
        let name = reverse_mit(
            &test_client(),
            &arc_bucket(true),
            &arc_inflight(),
            &pool,
            &geschlossener_port(),
            51.1604,
            10.4514,
        )
        .await;
        assert_eq!(name.as_deref(), Some("Aus Cache"));
    }

    #[tokio::test]
    async fn offline_liefert_none() {
        let pool = crate::db::test_pool().await;
        let name = reverse_mit(
            &test_client(),
            &arc_bucket(false),
            &arc_inflight(),
            &pool,
            &geschlossener_port(),
            51.0,
            10.0,
        )
        .await;
        assert!(name.is_none());
    }

    #[tokio::test]
    async fn rate_limit_ueberzaehlig_liefert_none() {
        let pool = crate::db::test_pool().await;
        let (base, _h) = stub(serde_json::json!({ "display_name": "X" })).await;
        // Kein Cache-Eintrag, Bucket leer → None (ohne HTTP).
        let name = reverse_mit(
            &test_client(),
            &arc_bucket(true),
            &arc_inflight(),
            &pool,
            &base,
            48.0,
            11.0,
        )
        .await;
        assert!(name.is_none());
    }

    #[tokio::test]
    async fn frischer_cache_kein_refresh() {
        let pool = crate::db::test_pool().await;
        let (la, lo) = cache::schluessel(51.0, 10.0);
        cache::schreibe(&pool, la, lo, "Frisch").await; // erstellt_at = jetzt
        let name = reverse_mit(
            &test_client(),
            &arc_bucket(false),
            &arc_inflight(),
            &pool,
            &geschlossener_port(),
            51.0,
            10.0,
        )
        .await;
        assert_eq!(name.as_deref(), Some("Frisch")); // sofort aus Cache, kein Block trotz toter URL
    }

    #[tokio::test]
    async fn stale_liefert_alten_wert_und_stoesst_refresh_an() {
        let pool = crate::db::test_pool().await;
        let (la, lo) = cache::schluessel(52.0, 13.0);
        // Eintrag künstlich altern: erstellt_at weit in der Vergangenheit.
        sqlx::query(
            "INSERT INTO geocoding_cache (lat_key, lon_key, ortsname, erstellt_at) \
             VALUES (?, ?, 'Alt', datetime('now','-200 days'))",
        )
        .bind(la)
        .bind(lo)
        .execute(&pool)
        .await
        .unwrap();
        let (base, _h) = stub(serde_json::json!({ "display_name": "Neu" })).await;
        let inflight = arc_inflight();
        let name = reverse_mit(
            &test_client(),
            &arc_bucket(false),
            &inflight,
            &pool,
            &base,
            52.0,
            13.0,
        )
        .await;
        assert_eq!(name.as_deref(), Some("Alt")); // alter Wert SOFORT
                                                  // Hintergrund-Refresh aktualisiert den Cache auf "Neu" (kurz pollen).
        let mut aktualisiert = false;
        for _ in 0..50 {
            if cache::lese(&pool, la, lo).await.as_deref() == Some("Neu") {
                aktualisiert = true;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
        assert!(
            aktualisiert,
            "Hintergrund-Refresh hätte den Cache aktualisieren müssen"
        );
    }

    /// Bedient `/reverse` mit einer beliebigen Antwort (LFH-923).
    async fn reverse_fixture(
        antwort: impl Fn() -> axum::response::Response + Clone + Send + Sync + 'static,
    ) -> String {
        crate::http_begrenzt::fixture::bediene(axum::Router::new().route(
            "/reverse",
            axum::routing::get(move || {
                let a = antwort.clone();
                async move { a() }
            }),
        ))
        .await
    }

    async fn reverse_ueber_prod_client(base: &str) -> Option<String> {
        let pool = crate::db::test_pool().await;
        reverse_mit(
            &geocoder_client(),
            &arc_bucket(false),
            &arc_inflight(),
            &pool,
            base,
            50.0,
            9.0,
        )
        .await
    }

    /// Gültige Reverse-Antwort mit `n` Bytes Füllung: ohne Deckel lieferte sie `Some("X")`.
    fn aufgeblaehte_antwort(n: usize) -> Vec<u8> {
        crate::http_begrenzt::fixture::aufgeblaehtes_json(
            r#"{"display_name":"X","f":""#,
            n,
            r#""}"#,
        )
    }

    /// LFH-923: Eine gzip-Bombe (8 MiB gültiges JSON, wenige KB gepackt) endet am Deckel mit
    /// `None`, nicht mit einem Speicherwachstum um das Entpackte.
    #[tokio::test]
    async fn gzip_bombe_liefert_none() {
        let gepackt = crate::http_begrenzt::fixture::gzip(&aufgeblaehte_antwort(8 * 1024 * 1024));
        let base =
            reverse_fixture(move || crate::http_begrenzt::fixture::gzip_antwort(gepackt.clone()))
                .await;
        assert_eq!(reverse_ueber_prod_client(&base).await, None);
    }

    /// LFH-923: Ein Rumpf über dem Deckel liefert `None`, auch ohne Content-Length.
    #[tokio::test]
    async fn uebergrosse_antwort_liefert_none() {
        let base = reverse_fixture(|| {
            crate::http_begrenzt::fixture::strom_aus(aufgeblaehte_antwort(
                crate::http_begrenzt::DECKEL_GEOCODER,
            ))
        })
        .await;
        assert_eq!(reverse_ueber_prod_client(&base).await, None);
    }

    /// Gegenprobe: dieselbe Antwort knapp unter dem Deckel wird gelesen.
    #[tokio::test]
    async fn aufgeblaehte_antwort_unter_dem_deckel_wird_gelesen() {
        let base = reverse_fixture(|| {
            crate::http_begrenzt::fixture::strom_aus(aufgeblaehte_antwort(
                crate::http_begrenzt::DECKEL_GEOCODER - 100,
            ))
        })
        .await;
        assert_eq!(reverse_ueber_prod_client(&base).await.as_deref(), Some("X"));
    }

    /// LFH-923: Der Client folgt keinem Redirect; das Ziel hätte einen Namen geliefert.
    #[tokio::test]
    async fn redirect_wird_nicht_verfolgt() {
        let (ziel, _h) = stub(serde_json::json!({ "display_name": "Umgeleitet" })).await;
        let base = reverse_fixture(move || {
            axum::response::Redirect::temporary(&format!("{ziel}/reverse")).into_response()
        })
        .await;
        assert_eq!(reverse_ueber_prod_client(&base).await, None);
    }

    /// Gegenprobe zu den Tests oben: der Prod-Client liest eine gewöhnliche Antwort.
    #[tokio::test]
    async fn prod_client_liest_gewoehnliche_antwort() {
        let (base, _h) = stub(serde_json::json!({ "display_name": "Hauptstr. 5" })).await;
        assert_eq!(
            reverse_ueber_prod_client(&base).await.as_deref(),
            Some("Hauptstr. 5")
        );
    }
}
