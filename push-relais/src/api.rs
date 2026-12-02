use crate::{
    apns::ApnsClient,
    client_ip::{client_ip, ClientIpSource},
    senden, speicher,
};
use axum::{
    extract::{ConnectInfo, DefaultBodyLimit, Extension, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::{
    collections::HashMap,
    net::{IpAddr, Ipv6Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

const FENSTER: Duration = Duration::from_secs(3600);
/// Registrierungen über alle Adressen je Stunde (LLH-2209, ADR-0130).
pub const REGISTRIERUNGEN_GESAMT: u32 = 60;
/// Nachrichten über alle Zugänge je Minute (LLH-2209, ADR-0130).
pub const SENDUNGEN_GESAMT: u32 = 10_000;
/// Selbstsperre (LLH-2209, ADR-0130): so viele Meldungen braucht es in [`SPERRE_FENSTER`] ...
pub const SPERRE_MINDESTMENGE: u32 = 200;
/// ... und mindestens so viel Prozent davon `token_ungueltig`.
pub const SPERRE_ANTEIL_PROZENT: u8 = 90;
/// Fenster, in dem die Meldungen für die Selbstsperre zählen.
const SPERRE_FENSTER: Duration = Duration::from_secs(24 * 3600);
/// Körper von `POST /v1/server`: Version und Kontakt passen weit darunter. Mehr lehnt axum mit
/// 413 ab, bevor etwas gelesen ist.
const REGISTRIERUNG_KOERPER_MAX: usize = 4 * 1024;
/// Höchstlänge des Kontakts in Zeichen (wie `--betreiber-kontakt` am Lifeline-Server).
const KONTAKT_MAX: usize = 200;
/// Höchstlänge der Version in Zeichen.
const VERSION_MAX: usize = 64;

/// Gemeinsamer Zustand der Routen.
#[derive(Clone)]
pub struct RelaisState {
    pub pool: SqlitePool,
    pub registrierungen_stunde: u32,
    /// Woher die Client-Adresse der Registrierungsgrenze kommt.
    pub client_ip: ClientIpSource,
    pub apns: Arc<ApnsClient>,
    /// Nachrichten je Server und Minute.
    pub limit_minute: u32,
    /// Nachrichten je Server: Beginn des Minutenfensters und Anzahl.
    minuten: Arc<Mutex<HashMap<String, (Instant, u32)>>>,
    /// Nachrichten über alle Zugänge (LLH-2209).
    sendungen_gesamt: Gesamtfenster,
    /// Registrierungen je IP: Beginn des Stundenfensters und Anzahl.
    registrierungen: Arc<Mutex<HashMap<IpAddr, (Instant, u32)>>>,
    /// Registrierungen über alle Adressen (LLH-2209).
    registrierungen_gesamt: Gesamtfenster,
    /// Gesamtfrist eines `senden`-Aufrufs ([`senden::GESAMTFRIST`]).
    pub(crate) gesamtfrist: Duration,
    /// Wann ein Zugang verfällt (LLH-2209).
    pub(crate) verfall: speicher::Fristen,
    /// Selbstsperre: Mindestzahl der Meldungen im Fenster, 0 schaltet sie ab.
    sperre_mindestmenge: u32,
    /// Selbstsperre: Anteil `token_ungueltig` in Prozent.
    sperre_anteil_prozent: u8,
    /// Meldungen je Server im 24-Stunden-Fenster. Nur im Speicher; ein Neustart beginnt neu
    /// (ADR-0130).
    meldungen: Arc<Mutex<HashMap<String, Meldungen>>>,
}

/// Meldungen eines Servers für die Selbstsperre: Beginn des Fensters, alle, davon
/// `token_ungueltig`.
#[derive(Clone, Copy)]
struct Meldungen {
    start: Instant,
    alle: u32,
    ungueltig: u32,
}

/// Eine 429 einer Zählgrenze; die Gesamtgrenzen nennen die Sekunden bis zum Ende ihres Fensters
/// (`Retry-After`).
#[derive(Debug)]
pub(crate) struct ZuViele {
    retry_after: Option<u64>,
}

impl IntoResponse for ZuViele {
    fn into_response(self) -> Response {
        match self.retry_after {
            Some(sekunden) => (
                StatusCode::TOO_MANY_REQUESTS,
                [(header::RETRY_AFTER, sekunden.to_string())],
            )
                .into_response(),
            None => StatusCode::TOO_MANY_REQUESTS.into_response(),
        }
    }
}

impl RelaisState {
    pub fn neu(
        pool: SqlitePool,
        registrierungen_stunde: u32,
        client_ip: ClientIpSource,
        apns: ApnsClient,
        limit_minute: u32,
    ) -> Self {
        Self {
            pool,
            registrierungen_stunde,
            client_ip,
            apns: Arc::new(apns),
            limit_minute,
            minuten: Arc::default(),
            sendungen_gesamt: Gesamtfenster::neu(SENDUNGEN_GESAMT, Duration::from_secs(60)),
            registrierungen: Arc::default(),
            registrierungen_gesamt: Gesamtfenster::neu(REGISTRIERUNGEN_GESAMT, FENSTER),
            gesamtfrist: senden::GESAMTFRIST,
            verfall: speicher::Fristen::default(),
            sperre_mindestmenge: SPERRE_MINDESTMENGE,
            sperre_anteil_prozent: SPERRE_ANTEIL_PROZENT,
            meldungen: Arc::default(),
        }
    }

    /// Andere Schwelle der Selbstsperre (Vorgabe [`SPERRE_MINDESTMENGE`] Meldungen in 24 Stunden,
    /// davon [`SPERRE_ANTEIL_PROZENT`] % `token_ungueltig`); `mindestmenge` 0 schaltet sie ab.
    pub fn mit_selbstsperre(mut self, mindestmenge: u32, anteil_prozent: u8) -> Self {
        self.sperre_mindestmenge = mindestmenge;
        self.sperre_anteil_prozent = anteil_prozent;
        self
    }

    /// Zählt die Meldungen eines `senden`-Aufrufs für die Selbstsperre (ADR-0130). Erreicht der
    /// Server damit die Schwelle, liefert es die Zahlen seines Fensters (alle, ungültig) und
    /// beginnt das Fenster neu.
    pub(crate) fn meldungen_zaehlen(
        &self,
        server_id: &str,
        alle: u32,
        ungueltig: u32,
    ) -> Option<(u32, u32)> {
        if self.sperre_mindestmenge == 0 || alle == 0 {
            return None;
        }
        let jetzt = Instant::now();
        let mut karte = self.meldungen.lock().unwrap_or_else(|e| e.into_inner());
        karte.retain(|_, m| jetzt.duration_since(m.start) < SPERRE_FENSTER);
        let eintrag = karte.entry(server_id.to_string()).or_insert(Meldungen {
            start: jetzt,
            alle: 0,
            ungueltig: 0,
        });
        eintrag.alle = eintrag.alle.saturating_add(alle);
        eintrag.ungueltig = eintrag.ungueltig.saturating_add(ungueltig);
        let Meldungen {
            alle, ungueltig, ..
        } = *eintrag;
        let erreicht = alle >= self.sperre_mindestmenge
            && u64::from(ungueltig) * 100
                >= u64::from(self.sperre_anteil_prozent) * u64::from(alle);
        if erreicht {
            karte.remove(server_id);
            return Some((alle, ungueltig));
        }
        None
    }

    /// Andere Verfallsfristen (Vorgabe [`speicher::Fristen::default`]: 7 Tage ohne Sendung,
    /// 365 Tage nach der letzten).
    pub fn mit_verfall(mut self, ohne_sendung: Duration, nach_letzter_sendung: Duration) -> Self {
        self.verfall = speicher::Fristen {
            ohne_sendung,
            nach_letzter_sendung,
        };
        self
    }

    /// Andere Gesamtgrenze der Registrierungen über alle Adressen (Vorgabe
    /// [`REGISTRIERUNGEN_GESAMT`] je Stunde).
    pub fn mit_registrierungen_gesamt(mut self, max: u32, fenster: Duration) -> Self {
        self.registrierungen_gesamt = Gesamtfenster::neu(max, fenster);
        self
    }

    /// Andere Gesamtfrist je `senden`-Aufruf (Tests).
    pub fn mit_gesamtfrist(mut self, frist: Duration) -> Self {
        self.gesamtfrist = frist;
        self
    }

    /// Andere Gesamtgrenze der Nachrichten über alle Zugänge (Vorgabe [`SENDUNGEN_GESAMT`] je
    /// Minute).
    pub fn mit_sendungen_gesamt(mut self, max: u32, fenster: Duration) -> Self {
        self.sendungen_gesamt = Gesamtfenster::neu(max, fenster);
        self
    }

    /// Zählt `anzahl` Nachrichten des Servers und in der Gesamtgrenze. Würde eine der beiden
    /// überschritten, zählt keine, und die Antwort ist die 429.
    pub(crate) fn minute_zaehlen(&self, server_id: &str, anzahl: u32) -> Result<(), ZuViele> {
        let jetzt = Instant::now();
        let mut karte = self.minuten.lock().unwrap_or_else(|e| e.into_inner());
        karte.retain(|_, (start, _)| jetzt.duration_since(*start) < Duration::from_secs(60));
        let eintrag = karte.entry(server_id.to_string()).or_insert((jetzt, 0));
        if eintrag.1.saturating_add(anzahl) > self.limit_minute {
            return Err(ZuViele { retry_after: None });
        }
        self.sendungen_gesamt.zaehlen(anzahl, jetzt)?;
        eintrag.1 += anzahl;
        Ok(())
    }

    /// Zählt eine Registrierung der IP ([`zaehladresse`]) und in der Gesamtgrenze. Ist eine
    /// der beiden erreicht, zählt keine, und die Antwort ist die 429.
    fn registrierung_zaehlen(&self, ip: IpAddr) -> Result<(), ZuViele> {
        let ip = zaehladresse(ip);
        let jetzt = Instant::now();
        let mut karte = self
            .registrierungen
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        // Abgelaufene Fenster aufräumen, damit die Karte nicht unbegrenzt wächst.
        karte.retain(|_, (start, _)| jetzt.duration_since(*start) < FENSTER);
        let eintrag = karte.entry(ip).or_insert((jetzt, 0));
        if eintrag.1 >= self.registrierungen_stunde {
            return Err(ZuViele { retry_after: None });
        }
        self.registrierungen_gesamt.zaehlen(1, jetzt)?;
        eintrag.1 += 1;
        Ok(())
    }
}

/// Festes Zählfenster über alle Zugänge oder Adressen (LLH-2209, ADR-0130): höchstens `max`
/// je `fenster`, gemeinsam für alle Klone des Zustands.
#[derive(Clone)]
struct Gesamtfenster {
    max: u32,
    fenster: Duration,
    /// Beginn des laufenden Fensters und Anzahl darin.
    stand: Arc<Mutex<(Instant, u32)>>,
}

impl Gesamtfenster {
    fn neu(max: u32, fenster: Duration) -> Self {
        Self {
            max,
            fenster,
            stand: Arc::new(Mutex::new((Instant::now(), 0))),
        }
    }

    /// Zählt `anzahl`; würde die Grenze überschritten, zählt nichts, und die Antwort ist eine
    /// 429 mit `Retry-After` bis zum Ende des Fensters.
    fn zaehlen(&self, anzahl: u32, jetzt: Instant) -> Result<(), ZuViele> {
        let mut stand = self.stand.lock().unwrap_or_else(|e| e.into_inner());
        if jetzt.duration_since(stand.0) >= self.fenster {
            *stand = (jetzt, 0);
        }
        if stand.1.saturating_add(anzahl) > self.max {
            let rest = self.fenster.saturating_sub(jetzt.duration_since(stand.0));
            // Aufgerundet und mindestens 1, damit niemand vor dem Ende des Fensters wiederkommt.
            let sekunden = rest.as_secs() + u64::from(rest.subsec_nanos() > 0);
            return Err(ZuViele {
                retry_after: Some(sekunden.max(1)),
            });
        }
        stand.1 += anzahl;
        Ok(())
    }
}

/// Unter welcher Adresse eine Registrierung zählt: IPv4 je Adresse, IPv6 je /56. Ein /64 hat
/// jeder Anschluss und jeder VPS, ein /56 viele Anschlüsse auch; je /64 gezählt, holte sich ein
/// Anschluss mit 256 Netzen das 256-Fache der Grenze (LLH-2209).
fn zaehladresse(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V4(_) => ip,
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => {
                let s = v6.segments();
                IpAddr::V6(Ipv6Addr::new(s[0], s[1], s[2], s[3] & 0xff00, 0, 0, 0, 0))
            }
        },
    }
}

pub fn router(state: RelaisState) -> Router {
    Router::new()
        .route(
            "/v1/server",
            post(server_registrieren).layer(DefaultBodyLimit::max(REGISTRIERUNG_KOERPER_MAX)),
        )
        .route(
            "/v1/senden",
            post(senden::senden).layer(DefaultBodyLimit::max(senden::KOERPER_MAX)),
        )
        .route("/v1/status", get(status))
        .with_state(state)
}

#[derive(Deserialize)]
struct RegistrierungAnfrage {
    version: String,
    kontakt: Option<String>,
}

#[derive(Serialize)]
struct RegistrierungAntwort {
    server_id: String,
    geheimnis: String,
}

/// Version: nicht leer, höchstens [`VERSION_MAX`] sichtbare ASCII-Zeichen. Kontakt: höchstens
/// [`KONTAKT_MAX`] Zeichen ohne Steuerzeichen.
fn felder_gueltig(anfrage: &RegistrierungAnfrage) -> bool {
    let version = &anfrage.version;
    let version_ok = !version.is_empty()
        && version.len() <= VERSION_MAX
        && version.bytes().all(|b| b.is_ascii_graphic());
    let kontakt_ok = anfrage
        .kontakt
        .as_deref()
        .is_none_or(|k| k.chars().count() <= KONTAKT_MAX && !k.chars().any(char::is_control));
    version_ok && kontakt_ok
}

async fn server_registrieren(
    State(state): State<RelaisState>,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    headers: HeaderMap,
    Json(anfrage): Json<RegistrierungAnfrage>,
) -> Response {
    if !felder_gueltig(&anfrage) {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let ip = client_ip(
        &state.client_ip,
        &headers,
        peer.map(|Extension(ConnectInfo(a))| a),
    );
    if let Err(abgewiesen) = state.registrierung_zaehlen(ip) {
        return abgewiesen.into_response();
    }
    // Verfall beim Zugriff (ADR-0130): best effort, die Registrierung hängt nicht daran.
    match speicher::verfallene_loeschen(&state.pool, &state.verfall).await {
        Ok(0) => {}
        Ok(verfallen) => tracing::info!(verfallen, "verfallene Zugänge gelöscht"),
        Err(e) => tracing::warn!(fehler = %e, "Löschen verfallener Zugänge fehlgeschlagen"),
    }
    match speicher::registrieren(&state.pool, anfrage.kontakt.as_deref(), &anfrage.version).await {
        Ok(zugang) => Json(RegistrierungAntwort {
            server_id: zugang.server_id,
            geheimnis: zugang.geheimnis,
        })
        .into_response(),
        Err(e) => {
            tracing::error!(fehler = %e, "Registrierung fehlgeschlagen");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    }
}

async fn status() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "version": env!("CARGO_PKG_VERSION") }))
}
