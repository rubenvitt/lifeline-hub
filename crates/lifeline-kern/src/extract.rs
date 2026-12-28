//! Querschnittliche Extraktoren, die den `{error}`-JSON-Vertrag einhalten (LFH-267).
//!
//! axums Extractor-Rejections antworten mit `text/plain`; das Frontend liest die Meldung aber
//! aus dem JSON-Body (`frontend/src/api/client.ts`) und zeigte sonst nur „Serverfehler
//! (status)“. [`JsonBody`] delegiert deshalb an `axum::Json` und ersetzt nur die Rejection.

use axum::extract::path::ErrorKind;
use axum::extract::rejection::{JsonRejection, PathRejection};
use axum::extract::{
    ConnectInfo, FromRequest, FromRequestParts, MatchedPath, OptionalFromRequest, Request,
};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use ipnet::IpNet;
use serde::de::DeserializeOwned;
use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::sync::OnceLock;

use crate::error::AppError;
use crate::log_drossel::SammelzeileJe;

/// Quell-IP des Aufrufers, sofern ermittelbar.
///
/// `ConnectInfo<SocketAddr>` direkt ginge nicht: die Extension fehlt in jedem Router-Test
/// (`oneshot`), der Handler antwortete dort mit 500; `Option<ConnectInfo<_>>` ist in axum 0.8
/// kein Extractor mehr. Dieser Extractor ist infallible und liefert `None`, wenn die Adresse
/// unbekannt ist.
///
/// `X-Forwarded-For` zählt nur, wenn die Gegenstelle ein vertrauenswürdiger Proxy ist
/// ([`init_vertraute_proxys`], LFH-604); sonst ist der Header frei fälschbar, und ein
/// fälschbares Rate-Limit ist keins. Ohne Proxy-Liste gilt immer die Gegenstelle.
#[derive(Debug, Clone, Copy)]
pub struct PeerIp(pub Option<IpAddr>);

impl<S: Send + Sync> FromRequestParts<S> for PeerIp {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let vertraut = vertraute_proxys();
        let cdn = cdn_proxys();
        Ok(PeerIp(
            parts
                .extensions
                .get::<ConnectInfo<SocketAddr>>()
                .map(|ConnectInfo(adresse)| client_ip(adresse.ip(), &parts.headers, vertraut, cdn)),
        ))
    }
}

/// Extractor für eine GET-Route mit Wirkung (LLH-2187, ADR-0116; LLH-2190, ADR-0141,
/// `src/AGENTS.md`, „Herkunftsprüfung“): Die Anfrage kommt aus Lifeline Hub selbst oder ist
/// eingetippt, nicht über einen Link oder eine Einbettung von einer anderen Seite.
///
/// Eine Top-Level-Navigation trägt das `SameSite=Lax`-Sitzungscookie, auch von einer fremden
/// Seite oder einem Nachbar-Port desselben Hosts. Der Browser sagt im Kopf `Sec-Fetch-Site`, woher
/// sie kommt: `same-origin` (eigene Oberfläche) und `none` (eingetippt, Lesezeichen) gehen durch,
/// jeder andere Wert ergibt 403. `Sec-Fetch-Dest` sagt, wofür: `empty` (`fetch`, Download) und
/// `document` (Seitenaufruf) gehen durch, eine Einbettung (`image`, `script` …) ergibt 403. Fehlen
/// die Köpfe, geht die Anfrage durch: Skripte und `curl` senden sie nicht, und ohne Browser gibt
/// es kein Auslösen durch eine fremde Seite.
///
/// Schreibende Methoden prüft davor schon die Schicht `origin_check` (LLH-2190) für alle Routen.
#[derive(Debug, Clone, Copy)]
pub struct SameOriginRequest;

impl<S: Send + Sync> FromRequestParts<S> for SameOriginRequest {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        pruefe_herkunft(&parts.headers, true).map(|()| SameOriginRequest)
    }
}

/// Die Prüfung von [`SameOriginRequest`] für einen Handler, der erst nach dem Lesen der Fassung
/// weiß, ob er etwas bewirkt (Anhang-Downloads, LLH-2190). `ziel_pruefen = false` prüft nur
/// `Sec-Fetch-Site`: für Fassungen, die die eigene Oberfläche als `<img>` lädt.
pub fn pruefe_herkunft(headers: &HeaderMap, ziel_pruefen: bool) -> Result<(), AppError> {
    let fremde_seite = headers
        .get("sec-fetch-site")
        .is_some_and(|wert| wert != "same-origin" && wert != "none");
    let eingebettet = ziel_pruefen
        && headers
            .get("sec-fetch-dest")
            .is_some_and(|wert| wert != "empty" && wert != "document");
    if fremde_seite || eingebettet {
        return Err(AppError::ForbiddenMit(
            "Diese Adresse lässt sich nur aus Lifeline Hub selbst oder eingetippt abrufen, \
             nicht über einen Link von einer anderen Seite."
                .into(),
        ));
    }
    Ok(())
}

/// Netze der vertrauenswürdigen Reverse-Proxys (`--trusted-proxies`). Prozessweit statt in
/// `AppState`, damit die Test-Konstruktionen unberührt bleiben; ungesetzt heißt: keinem Proxy
/// trauen.
static VERTRAUTE_PROXYS: OnceLock<Vec<IpNet>> = OnceLock::new();

/// Setzt die Proxy-Liste einmal beim Serverstart. Weitere Aufrufe bleiben wirkungslos.
pub fn init_vertraute_proxys(netze: Vec<IpNet>) {
    let _ = VERTRAUTE_PROXYS.set(netze);
}

/// Die Proxy-Liste, wie [`init_vertraute_proxys`] sie gesetzt hat; leer, solange niemand eine
/// gesetzt hat.
pub fn vertraute_proxys() -> &'static [IpNet] {
    VERTRAUTE_PROXYS.get().map(Vec::as_slice).unwrap_or(&[])
}

/// Bereiche eines CDN vor dem Proxy (`--cdn-proxies`, LLH-2080); prozessweit wie
/// [`VERTRAUTE_PROXYS`].
static CDN_PROXYS: OnceLock<Vec<IpNet>> = OnceLock::new();

/// Setzt die CDN-Liste einmal beim Serverstart. Weitere Aufrufe bleiben wirkungslos.
pub fn init_cdn_proxys(netze: Vec<IpNet>) {
    let _ = CDN_PROXYS.set(netze);
}

/// Die CDN-Liste, wie [`init_cdn_proxys`] sie gesetzt hat; leer, solange niemand eine gesetzt hat.
pub fn cdn_proxys() -> &'static [IpNet] {
    CDN_PROXYS.get().map(Vec::as_slice).unwrap_or(&[])
}

/// TCP-Gegenstelle der Anfrage, ohne Blick auf `X-Forwarded-For`; `None`, wenn sie unbekannt ist
/// (Router-Test ohne `ConnectInfo`).
pub fn gegenstelle(parts: &Parts) -> Option<IpAddr> {
    parts
        .extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ConnectInfo(adresse)| adresse.ip())
}

/// Kam die Anfrage nachweislich über TLS an (ADR-0023, Spec `einwurf-zugang`)?
///
/// Wahr, wenn der Server TLS selbst terminiert (`tls_direkt`), oder wenn die Gegenstelle ein
/// vertrauenswürdiger Proxy ist und **jeder** Wert von `X-Forwarded-Proto` `https` lautet. Ein
/// Kopf von einer fremden Gegenstelle zählt nicht, weil ihn jeder setzen kann. Ein Proxy, der
/// seinen Wert an einen mitgeschickten anhängt statt ihn zu ersetzen, liefert `https, http`: auch
/// das zählt nicht, sonst gälte der vorangestellte Wert des Clients.
///
/// Anders als `auth::session::weitergeleitet_als_https` (dort entscheidet der Kopf nur über das
/// `Secure` der eigenen Antwort) ist das hier eine Zugangsbedingung.
pub fn is_tls_nachgewiesen(
    tls_direkt: bool,
    gegenstelle: Option<IpAddr>,
    headers: &HeaderMap,
    vertraut: &[IpNet],
) -> bool {
    if tls_direkt {
        return true;
    }
    let Some(gegenstelle) = gegenstelle.map(|ip| ip.to_canonical()) else {
        return false;
    };
    if !vertraut.iter().any(|netz| netz.contains(&gegenstelle)) {
        return false;
    }
    let mut werte = headers
        .get_all(X_FORWARDED_PROTO)
        .iter()
        .flat_map(|zeile| zeile.as_bytes().split(|b| *b == b','))
        .peekable();
    werte.peek().is_some()
        && werte.all(|wert| {
            std::str::from_utf8(wert).is_ok_and(|w| w.trim().eq_ignore_ascii_case("https"))
        })
}

const X_FORWARDED_PROTO: &str = "x-forwarded-proto";

/// Client-Adresse hinter vertrauenswürdigen Proxys (LFH-604).
///
/// Liegt die Gegenstelle nicht in `vertraut`, gilt sie selbst. Sonst wird `X-Forwarded-For`
/// von rechts gelesen: jeder Proxy hängt die Adresse an, von der er die Anfrage bekam, und der
/// erste Eintrag außerhalb von `vertraut` ist der Client. Was links davon steht, hat der Client
/// selbst geschrieben und zählt nicht. Ein unlesbarer Eintrag beendet die Suche bei der letzten
/// bekannten Stufe; besteht die Kette nur aus Vertrauenswürdigem, gilt deren linkester Eintrag.
///
/// **CDN vor dem Proxy (LLH-2080):** Einträge aus `cdn` gelten nicht als vertraut, sondern
/// der erste davon wird **einmal** übersprungen; danach ist der nächste Eintrag der Client, auch
/// wenn er in einer der Listen liegt. Ein eigener Worker im CDN, der `X-Forwarded-For` selbst
/// setzt, zählt so mit seiner eigenen Adresse. Vertraute Einträge werden nur vor dem CDN
/// übersprungen. Zwilling: `push-relais/src/client_ip.rs` — beide gleich halten.
///
/// Mit Liste zählen IPv4-gemappte IPv6-Adressen (`::ffff:a.b.c.d`, Dual-Stack-Socket) als IPv4,
/// damit eine IPv4-Liste auch dort greift und die Sperre je Client nur einen Schlüssel kennt.
/// Ohne Liste kommt die Gegenstelle unverändert zurück, wie vor LFH-604.
pub fn client_ip(
    gegenstelle: IpAddr,
    headers: &HeaderMap,
    vertraut: &[IpNet],
    cdn: &[IpNet],
) -> IpAddr {
    if vertraut.is_empty() {
        return gegenstelle;
    }
    let liegt_in = |netze: &[IpNet], ip: &IpAddr| netze.iter().any(|netz| netz.contains(ip));
    let ist_vertraut = |ip: &IpAddr| liegt_in(vertraut, ip);
    let mut stufe = gegenstelle.to_canonical();
    if !ist_vertraut(&stufe) {
        return stufe;
    }
    // Mehrere Headerzeilen gelten als eine Liste in ihrer Reihenfolge (RFC 9110, 5.3). Getrennt
    // wird auf Bytes: ein Nicht-UTF-8-Byte macht nur seinen Eintrag unlesbar, nicht die ganze
    // Zeile — sonst ginge die vom Proxy rechts angehängte Adresse mit verloren.
    let eintraege: Vec<&[u8]> = headers
        .get_all(X_FORWARDED_FOR)
        .iter()
        .flat_map(|zeile| zeile.as_bytes().split(|b| *b == b','))
        .collect();
    let mut cdn_gesehen = false;
    for eintrag in eintraege.into_iter().rev() {
        let Some(ip) = std::str::from_utf8(eintrag)
            .ok()
            .and_then(|e| adresse_lesen(e.trim()))
        else {
            return stufe;
        };
        stufe = ip.to_canonical();
        if cdn_gesehen {
            return stufe;
        }
        if ist_vertraut(&stufe) {
            continue;
        }
        if liegt_in(cdn, &stufe) {
            cdn_gesehen = true;
            continue;
        }
        return stufe;
    }
    stufe
}

/// Ein `X-Forwarded-For`-Eintrag: Adresse, auch mit Port (`a.b.c.d:p`, `[v6]:p`).
fn adresse_lesen(eintrag: &str) -> Option<IpAddr> {
    eintrag
        .parse::<IpAddr>()
        .or_else(|_| eintrag.parse::<SocketAddr>().map(|s| s.ip()))
        .ok()
}

const X_FORWARDED_FOR: &str = "x-forwarded-for";

/// Body-Limit jeder Route ohne eigenes (LFH-1074, `src/AGENTS.md`, Eingabegrenzen). Kein
/// legitimer JSON-Body erreicht es: ETB-Eingänge tragen höchstens 80 KB, die übrigen weniger.
/// Darüber lehnt `JsonBody` mit 413 ab, bevor der Handler läuft.
pub const JSON_BODY_MAX: usize = 256 * 1024;

/// Json-Body-Extractor mit deutschsprachiger Rejection im `{error}`-Format; deserialisiert
/// exakt wie `axum::Json`. Der distinkte Name lässt `tests/json_extractor_guard.rs` Wrapper und
/// Rohform unterscheiden.
#[derive(Debug, Clone, Copy, Default)]
pub struct JsonBody<T>(pub T);

impl<T, S> FromRequest<S> for JsonBody<T>
where
    T: DeserializeOwned,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        let route = routenmuster(req.extensions().get::<MatchedPath>());
        match <axum::Json<T> as FromRequest<S>>::from_request(req, state).await {
            Ok(axum::Json(wert)) => Ok(JsonBody(wert)),
            Err(rejection) => Err(rejection_zu_app_error(&route, rejection)),
        }
    }
}

/// Optionaler Body (`Option<JsonBody<T>>`): ohne `Content-Type` (LLH-2198) oder mit leerem Body
/// (LLH-2174) `None`, jeder andere wird wie bei [`JsonBody`] gelesen; ein Body mit falschem
/// Content-Type bleibt 400. Für Routen, die ohne Angaben aufrufbar bleiben.
impl<T, S> OptionalFromRequest<S> for JsonBody<T>
where
    T: DeserializeOwned,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request(req: Request, state: &S) -> Result<Option<Self>, Self::Rejection> {
        if !req.headers().contains_key(axum::http::header::CONTENT_TYPE) {
            return Ok(None);
        }
        // Über `Bytes` statt `to_bytes(…, usize::MAX)`: so gilt das `DefaultBodyLimit` der Route
        // weiter (413, LFH-1074). Das zweite Lesen bekommt eine Kopie der Parts (Methode, URI,
        // Kopfzeilen, Extensions): ohne die Extension der Route gälte dort axums Vorgabe 2 MiB.
        let (parts, body) = req.into_parts();
        let kopie = parts.clone();
        let req_bytes = Request::from_parts(parts, body);
        let bytes = match axum::body::Bytes::from_request(req_bytes, state).await {
            Ok(bytes) => bytes,
            Err(rejection) if rejection.status() == StatusCode::PAYLOAD_TOO_LARGE => {
                return Err(AppError::PayloadTooLarge("Anfrage ist zu groß.".into()))
            }
            Err(_) => return Err(AppError::Validation(EINGABE_FORMAT_TEXT.into())),
        };
        if bytes.is_empty() {
            return Ok(None);
        }
        let req = Request::from_parts(kopie, axum::body::Body::from(bytes));
        <JsonBody<T> as FromRequest<S>>::from_request(req, state)
            .await
            .map(Some)
    }
}

/// Text jeder formal ungültigen JSON-Anfrage (400), für Anwender lesbar (LLH-1830, Regel:
/// `frontend/AGENTS.md`, „Anrede“). Feld und Position stehen nur im Log, serdes Wortlaut nirgends
/// (er zitiert den Wert, LLH-2192).
pub const EINGABE_FORMAT_TEXT: &str = "Die Eingabe hat ein unerwartetes Format und wurde nicht \
gespeichert. Seite neu laden; tritt es wieder auf, bitte über Rückmeldung melden.";

/// Text einer Adresse, deren Kennung nicht passt (400, LLH-1830); Stelle und erwarteter Typ nur im
/// Log, der Wert nirgends (LLH-2192).
pub const PFAD_FORMAT_TEXT: &str = "Die Adresse ist ungültig. Den Eintrag aus der Liste öffnen.";

// ── Ablehnungen im Log (LLH-2192) ──
//
// Beide Ablehnungen entstehen im Extraktor, an öffentlichen Routen also vor jeder Anmeldung und
// vor der Sperre der Quelle. Deshalb gilt zweierlei (`docs/betrieb/observability.md`, „Schutz vor
// Log-Flut“): höchstens eine Zeile je Minute und Routenmuster, und kein Wert aus der Anfrage. Die
// Meldungen von serde und axum zitieren den abgelehnten Wert (ein doppelt kodierter Login-Body
// brachte so das Passwort ins Log, ein `%0A` im Pfad eine gefälschte Zeile); geloggt werden
// stattdessen Feld, Position und erwarteter Typ.

/// Zeilen „JSON-Body abgelehnt“, je Routenmuster.
static JSON_ABGELEHNT: SammelzeileJe = SammelzeileJe::neu();
/// Zeilen „Pfad-Parameter abgelehnt“, je Routenmuster.
static PFAD_ABGELEHNT: SammelzeileJe = SammelzeileJe::neu();

/// So viele Zeichen eines Feldpfads oder Parameternamens gehen höchstens ins Log.
const LOG_FELD_MAX: usize = 200;

/// Das Routenmuster der Anfrage (`/api/auth/login`, `/api/incidents/{id}/…`): der Schlüssel der
/// Drossel. Es kommt aus dem Router, nicht vom Client, die Menge ist also endlich.
fn routenmuster(pfad: Option<&MatchedPath>) -> String {
    pfad.map_or_else(|| "(ohne Route)".to_string(), |p| p.as_str().to_string())
}

/// Kürzt einen Text für ein Log-Feld auf [`LOG_FELD_MAX`] Zeichen. Geschrieben wird er per `?`,
/// damit Zeilenumbrüche maskiert erscheinen.
fn gekuerzt(text: &str) -> String {
    match text.char_indices().nth(LOG_FELD_MAX) {
        None => text.to_string(),
        Some((ende, _)) => format!("{}…", &text[..ende]),
    }
}

/// Ein Pfadabschnitt, der wie ein Feldname des eigenen Typs aussieht (`[a-z0-9_]`, höchstens 64
/// Zeichen). `serde_path_to_error` führt Schlüssel so, wie sie im Body stehen, auch frei gewählte
/// (Maps, `Value`, unbekannte Felder); alles andere erscheint als `*`.
fn ist_feldname(text: &str) -> bool {
    (1..=64).contains(&text.len())
        && text
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

/// Der Feldpfad (`a.b[0]`) mit `*` an jedem Abschnitt, der kein Feldname ist.
fn feldpfad(pfad: &serde_path_to_error::Path) -> String {
    use serde_path_to_error::Segment;
    let mut text = String::new();
    for abschnitt in pfad.iter() {
        match abschnitt {
            Segment::Seq { index } => text.push_str(&format!("[{index}]")),
            Segment::Map { key: name } | Segment::Enum { variant: name } => {
                if !text.is_empty() {
                    text.push('.');
                }
                text.push_str(if ist_feldname(name) { name } else { "*" });
            }
            Segment::Unknown => {
                if !text.is_empty() {
                    text.push('.');
                }
                text.push('?');
            }
        }
    }
    text
}

/// Das fehlende Pflichtfeld aus serdes Meldung „missing field `x`“. Der Name kommt aus dem
/// eigenen Typ (`&'static str`), nicht aus der Anfrage; geprüft wird er trotzdem.
fn fehlendes_feld(meldung: &str) -> Option<&str> {
    let name = meldung.strip_prefix("missing field `")?.split('`').next()?;
    ist_feldname(name).then_some(name)
}

/// Fundstelle einer serde-Ablehnung, ohne serdes Meldung (die den Wert zitiert): Feldpfad (nur
/// bei Datenfehlern, s. [`feldpfad`]), fehlendes Pflichtfeld und Position.
#[derive(Default)]
struct JsonFundstelle {
    feld: String,
    fehlt: String,
    zeile: usize,
    spalte: usize,
}

fn json_fundstelle(rejection: &JsonRejection) -> JsonFundstelle {
    let mut quelle: Option<&(dyn std::error::Error + 'static)> =
        std::error::Error::source(rejection);
    while let Some(fehler) = quelle {
        if let Some(e) = fehler.downcast_ref::<serde_path_to_error::Error<serde_json::Error>>() {
            let inner = e.inner();
            // Bei Syntaxfehlern ist der Pfad nur der zuletzt gelesene Schlüssel; Zeile und Spalte
            // reichen dort.
            let daten = inner.classify() == serde_json::error::Category::Data;
            return JsonFundstelle {
                feld: if daten {
                    feldpfad(e.path())
                } else {
                    String::new()
                },
                fehlt: fehlendes_feld(&inner.to_string())
                    .unwrap_or_default()
                    .to_string(),
                zeile: inner.line(),
                spalte: inner.column(),
            };
        }
        if let Some(e) = fehler.downcast_ref::<serde_json::Error>() {
            return JsonFundstelle {
                zeile: e.line(),
                spalte: e.column(),
                ..JsonFundstelle::default()
            };
        }
        quelle = fehler.source();
    }
    JsonFundstelle::default()
}

/// Schreibt die Zeile zu einer JSON-Ablehnung, wenn sie für das Routenmuster fällig ist.
fn json_ablehnung_melden(route: &str, art: &str, rejection: &JsonRejection) {
    let Some(faellig) = JSON_ABGELEHNT.zaehlen(route) else {
        return;
    };
    let fund = json_fundstelle(rejection);
    tracing::warn!(
        route = ?route,
        art,
        feld = ?fund.feld,
        fehlt = ?fund.fehlt,
        zeile = fund.zeile,
        spalte = fund.spalte,
        anzahl = faellig.anzahl,
        seit_s = faellig.seit_s,
        "JSON-Body abgelehnt (Sammelzeile, höchstens eine je Minute und Route)"
    );
}

/// Schreibt die Zeile zu einer Pfad-Ablehnung, wenn sie für das Routenmuster fällig ist: Art,
/// Stelle (Name oder Index des Parameters) und erwarteter Typ, nie der Wert.
fn pfad_ablehnung_melden(route: &str, art: &ErrorKind) {
    let Some(faellig) = PFAD_ABGELEHNT.zaehlen(route) else {
        return;
    };
    let (art, stelle, erwartet): (&str, String, &str) = match art {
        ErrorKind::ParseErrorAtKey {
            key, expected_type, ..
        } => ("nicht lesbar", key.clone(), expected_type),
        ErrorKind::ParseErrorAtIndex {
            index,
            expected_type,
            ..
        } => ("nicht lesbar", index.to_string(), expected_type),
        ErrorKind::ParseError { expected_type, .. } => {
            ("nicht lesbar", String::new(), expected_type)
        }
        ErrorKind::InvalidUtf8InPathParam { key } => ("kein UTF-8", key.clone(), ""),
        ErrorKind::DeserializeError { key, .. } => ("nicht lesbar", key.clone(), ""),
        ErrorKind::WrongNumberOfParameters { .. } => ("falsche Anzahl", String::new(), ""),
        ErrorKind::UnsupportedType { name } => ("Typ nicht unterstützt", String::new(), name),
        _ => ("andere", String::new(), ""),
    };
    tracing::warn!(
        route = ?route,
        art,
        stelle = ?gekuerzt(&stelle),
        erwartet,
        anzahl = faellig.anzahl,
        seit_s = faellig.seit_s,
        "Pfad-Parameter abgelehnt (Sammelzeile, höchstens eine je Minute und Route)"
    );
}

/// Bildet eine `JsonRejection` auf einen `AppError` ab. Ein Body über dem `DefaultBodyLimit`
/// der Route ist 413 (LFH-1074, `src/AGENTS.md`, Eingabegrenzen), alle übrigen Arme landen auf
/// 400 (formal ungültig) mit [`EINGABE_FORMAT_TEXT`]; wo es nicht passt, steht im Log.
///
/// Bewusste Ungenauigkeit: `MissingJsonContentType` wäre HTTP-korrekt 415. `AppError` trägt den
/// Code nicht; der Envelope zählt hier mehr als die Code-Nuance.
fn rejection_zu_app_error(route: &str, rejection: JsonRejection) -> AppError {
    // axum meldet die Längengrenze beim Puffern als `BytesRejection` mit Status 413; andere
    // Lesefehler tragen einen anderen Status.
    if rejection.status() == StatusCode::PAYLOAD_TOO_LARGE {
        return AppError::PayloadTooLarge("Anfrage ist zu groß.".into());
    }
    let art = match &rejection {
        JsonRejection::JsonSyntaxError(_) => "kein gültiges JSON",
        JsonRejection::JsonDataError(_) => "falsches Format",
        JsonRejection::MissingJsonContentType(_) => "ohne Content-Type application/json",
        JsonRejection::BytesRejection(_) => "nicht lesbar",
        // `JsonRejection` ist `#[non_exhaustive]`; dieser Arm fängt künftige Varianten. Nicht auf
        // 400: ein unbekannter Arm soll im Log auffallen.
        andere => {
            tracing::error!("Unbehandelte JsonRejection-Variante: {andere}");
            return AppError::Internal(format!("Unbehandelte Json-Rejection: {andere}"));
        }
    };
    // Feld und Position nur ins Log, nie zum Anwender (LLH-1830); der Wert nirgends (LLH-2192).
    json_ablehnung_melden(route, art, &rejection);
    AppError::Validation(EINGABE_FORMAT_TEXT.into())
}

/// Pfad-Parameter-Extractor mit deutschsprachiger Rejection im `{error}`-Format (LFH-317);
/// deserialisiert exakt wie `axum::extract::Path`. Der distinkte Name lässt
/// `tests/path_extractor_guard.rs` Wrapper und Rohform unterscheiden und vermeidet die
/// Kollision mit `std::path::Path`.
///
/// **Status 400, nicht 404:** eine nicht parsebare Route-ID ist ein formal ungültiger
/// Eingabewert; axums Default ist ebenfalls 400, die Ersetzung ändert nur den Envelope (gepinnt:
/// `tests/karte.rs::proxy_raster_nicht_numerisches_z_ist_400`). Anders `crates/lifeline-einsatz/src/einsatz/kontext.rs`,
/// das die *einsatz_id* auf 404 abbildet (Existenzfrage). Die Extraktoren sind orthogonal:
/// `EinsatzKontext` zieht die `{id}`, `PfadParam` die Sub-IDs.
#[derive(Debug, Clone, Copy, Default)]
pub struct PfadParam<T>(pub T);

impl<T, S> FromRequestParts<S> for PfadParam<T>
where
    T: DeserializeOwned + Send,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        match axum::extract::Path::<T>::from_request_parts(parts, state).await {
            Ok(axum::extract::Path(wert)) => Ok(PfadParam(wert)),
            Err(rejection) => {
                let route = routenmuster(parts.extensions.get::<MatchedPath>());
                Err(pfad_rejection_zu_app_error(&route, rejection))
            }
        }
    }
}

/// Bildet eine `PathRejection` auf einen `AppError` ab; der Deserialisierungsfehler landet auf
/// 400.
fn pfad_rejection_zu_app_error(route: &str, rejection: PathRejection) -> AppError {
    match rejection {
        PathRejection::FailedToDeserializePathParams(e) => {
            pfad_ablehnung_melden(route, e.kind());
            AppError::Validation(PFAD_FORMAT_TEXT.into())
        }
        // `MissingPathParams`: der Handler verlangt mehr Segmente als die Route trägt — ein
        // Programmierfehler, der als 500 im Log auffallen soll.
        PathRejection::MissingPathParams(e) => {
            tracing::error!("MissingPathParams (Route/Handler-Mismatch): {e}");
            AppError::Internal(format!("Pfad-Parameter fehlen (Router-Fehler): {e}"))
        }
        // `PathRejection` ist `#[non_exhaustive]`; Arm für künftige Varianten.
        andere => {
            tracing::error!("Unbehandelte PathRejection-Variante: {andere}");
            AppError::Internal(format!("Unbehandelte Path-Rejection: {andere}"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{to_bytes, Body};
    use axum::http::{header, HeaderValue, Request, StatusCode};
    use axum::routing::post;
    use axum::Router;
    use serde::Deserialize;
    use serde_json::Value;
    use tower::ServiceExt;

    /// LLH-2187: Prüft `SameOriginRequest` an einer Anfrage mit dem gegebenen
    /// `Sec-Fetch-Site` (oder ohne den Kopf).
    async fn herkunft(sec_fetch_site: Option<&str>) -> Result<SameOriginRequest, AppError> {
        let mut req = Request::builder().uri("/api/backup");
        if let Some(wert) = sec_fetch_site {
            req = req.header("sec-fetch-site", wert);
        }
        let (mut parts, _) = req.body(Body::empty()).unwrap().into_parts();
        SameOriginRequest::from_request_parts(&mut parts, &()).await
    }

    #[tokio::test]
    async fn anfrage_ohne_sec_fetch_site_geht_durch() {
        assert!(herkunft(None).await.is_ok());
    }

    /// LLH-2190: Kopfzeilen mit `Sec-Fetch-Site` und `Sec-Fetch-Dest` (je optional).
    fn koepfe(site: Option<&'static str>, dest: Option<&'static str>) -> HeaderMap {
        let mut h = HeaderMap::new();
        if let Some(wert) = site {
            h.insert("sec-fetch-site", HeaderValue::from_static(wert));
        }
        if let Some(wert) = dest {
            h.insert("sec-fetch-dest", HeaderValue::from_static(wert));
        }
        h
    }

    /// Prüft `SameOriginRequest` an einer Anfrage mit den gegebenen Köpfen.
    async fn herkunft_mit(
        site: Option<&'static str>,
        dest: Option<&'static str>,
    ) -> Result<SameOriginRequest, AppError> {
        let mut req = Request::builder()
            .uri("/api/backup")
            .body(Body::empty())
            .unwrap();
        *req.headers_mut() = koepfe(site, dest);
        let (mut parts, _) = req.into_parts();
        SameOriginRequest::from_request_parts(&mut parts, &()).await
    }

    #[tokio::test]
    async fn eingebettet_als_bild_oder_skript_wird_abgelehnt() {
        for dest in ["image", "script", "style", "iframe", "object"] {
            assert!(
                matches!(
                    herkunft_mit(Some("same-origin"), Some(dest)).await,
                    Err(AppError::ForbiddenMit(_))
                ),
                "{dest:?} muss abgelehnt werden"
            );
        }
    }

    #[tokio::test]
    async fn abruf_aus_der_oberflaeche_und_seitenaufruf_gehen_durch() {
        for dest in ["empty", "document"] {
            assert!(
                herkunft_mit(Some("same-origin"), Some(dest)).await.is_ok(),
                "{dest:?}"
            );
        }
        assert!(herkunft_mit(Some("none"), Some("document")).await.is_ok());
    }

    #[tokio::test]
    async fn nur_sec_fetch_dest_ohne_site_wird_geprueft() {
        assert!(herkunft_mit(None, Some("empty")).await.is_ok());
        assert!(matches!(
            herkunft_mit(None, Some("image")).await,
            Err(AppError::ForbiddenMit(_))
        ));
    }

    #[test]
    fn nur_site_laesst_die_eigene_einbettung_zu() {
        assert!(pruefe_herkunft(&koepfe(Some("same-origin"), Some("image")), false).is_ok());
        assert!(pruefe_herkunft(&koepfe(None, None), false).is_ok());
        assert!(matches!(
            pruefe_herkunft(&koepfe(Some("same-site"), Some("image")), false),
            Err(AppError::ForbiddenMit(_))
        ));
        assert!(matches!(
            pruefe_herkunft(&koepfe(Some("same-origin"), Some("image")), true),
            Err(AppError::ForbiddenMit(_))
        ));
    }

    #[tokio::test]
    async fn anfrage_aus_der_eigenen_oberflaeche_geht_durch() {
        assert!(herkunft(Some("same-origin")).await.is_ok());
    }

    #[tokio::test]
    async fn eingetippte_adresse_geht_durch() {
        assert!(herkunft(Some("none")).await.is_ok());
    }

    #[tokio::test]
    async fn link_von_fremder_seite_wird_abgelehnt() {
        assert!(matches!(
            herkunft(Some("cross-site")).await,
            Err(AppError::ForbiddenMit(_))
        ));
    }

    #[tokio::test]
    async fn link_vom_nachbar_port_wird_abgelehnt() {
        assert!(matches!(
            herkunft(Some("same-site")).await,
            Err(AppError::ForbiddenMit(_))
        ));
    }

    #[tokio::test]
    async fn unbekannter_wert_wird_abgelehnt() {
        for wert in ["Cross-Site", "Same-Origin", "foo", ""] {
            assert!(
                matches!(herkunft(Some(wert)).await, Err(AppError::ForbiddenMit(_))),
                "{wert:?} muss abgelehnt werden"
            );
        }
    }

    #[derive(Debug, Deserialize, PartialEq)]
    enum Farbe {
        #[serde(rename = "rot")]
        Rot,
    }

    #[derive(Debug, Deserialize)]
    struct Probe {
        name: String,
        anzahl: i64,
        farbe: Option<Farbe>,
    }

    /// Router ohne State — kein Feld von `AppState` ist für den Extractor relevant.
    fn probe_router() -> Router {
        Router::new().route(
            "/t",
            post(|JsonBody(p): JsonBody<Probe>| async move {
                format!("{}/{}/{:?}", p.name, p.anzahl, p.farbe)
            }),
        )
    }

    async fn sende(body: &str, content_type: Option<&str>) -> (StatusCode, String) {
        let mut req = Request::builder().method("POST").uri("/t");
        if let Some(ct) = content_type {
            req = req.header(header::CONTENT_TYPE, ct);
        }
        let resp = probe_router()
            .oneshot(req.body(Body::from(body.to_string())).unwrap())
            .await
            .unwrap();
        let status = resp.status();
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        (status, String::from_utf8_lossy(&bytes).to_string())
    }

    /// Der Wrapper deserialisiert identisch zu `axum::Json`; darauf ruht die Verhaltensneutralität
    /// der Ersetzung.
    #[tokio::test]
    async fn gueltiger_body_wird_unveraendert_deserialisiert() {
        let (status, body) = sende(
            r#"{"name":"Probe","anzahl":42,"farbe":"rot"}"#,
            Some("application/json"),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body, "Probe/42/Some(Rot)");
    }

    #[tokio::test]
    async fn kaputte_syntax_wird_400_mit_envelope() {
        let (status, body) = sende(r#"{kaputt"#, Some("application/json")).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let json: Value = serde_json::from_str(&body).expect("Body ist JSON");
        assert_eq!(json["error"], EINGABE_FORMAT_TEXT);
    }

    #[tokio::test]
    async fn falscher_feldtyp_wird_400_mit_envelope() {
        let (status, body) = sende(r#"{"name":123,"anzahl":42}"#, Some("application/json")).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let json: Value = serde_json::from_str(&body).expect("Body ist JSON");
        assert!(json["error"].as_str().is_some());
    }

    /// Ein unbekannter Enum-Wert ist formal ungültig (400), nicht 422 (axum allein lieferte 422).
    #[tokio::test]
    async fn unbekannter_enum_wert_wird_400_nicht_422() {
        let (status, body) = sende(
            r#"{"name":"Probe","anzahl":1,"farbe":"tuerkis"}"#,
            Some("application/json"),
        )
        .await;
        assert_eq!(
            status,
            StatusCode::BAD_REQUEST,
            "unbekannter Enum-Wert ist 400, nicht 422"
        );
        let json: Value = serde_json::from_str(&body).expect("Body ist JSON");
        assert!(json["error"].as_str().is_some());
    }

    #[tokio::test]
    async fn fehlender_content_type_wird_400_mit_envelope() {
        let (status, body) = sende(r#"{"name":"Probe","anzahl":1}"#, None).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let json: Value = serde_json::from_str(&body).expect("Body ist JSON");
        assert_eq!(json["error"], EINGABE_FORMAT_TEXT);
    }

    /// Ein Body über dem `DefaultBodyLimit` ist 413 im `{error}`-Format (LFH-1074).
    #[tokio::test]
    async fn body_ueber_dem_limit_wird_413_mit_envelope() {
        let app = probe_router().layer(axum::extract::DefaultBodyLimit::max(16));
        let req = Request::builder()
            .method("POST")
            .uri("/t")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"name":"Probe","anzahl":42}"#))
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: Value = serde_json::from_slice(&bytes).expect("Body ist JSON");
        assert_eq!(json["error"], "Anfrage ist zu groß.");
    }

    /// Router mit optionalem Body: leer → `leer`, sonst die Länge des gelesenen Texts.
    fn optional_router(grenze: usize) -> Router {
        Router::new()
            .route(
                "/t",
                post(|body: Option<JsonBody<String>>| async move {
                    match body {
                        None => "leer".to_string(),
                        Some(JsonBody(text)) => text.len().to_string(),
                    }
                }),
            )
            .layer(axum::extract::DefaultBodyLimit::max(grenze))
    }

    async fn sende_optional(app: Router, body: String) -> (StatusCode, String) {
        let req = Request::builder()
            .method("POST")
            .uri("/t")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body))
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        let status = resp.status();
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        (status, String::from_utf8_lossy(&bytes).to_string())
    }

    #[tokio::test]
    async fn optionaler_body_leer_ist_none() {
        let (status, body) = sende_optional(optional_router(1024), String::new()).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body, "leer");
    }

    /// Ohne `Content-Type` bleibt ein Body ungelesen (LLH-2198): `None`.
    #[tokio::test]
    async fn optionaler_body_ohne_content_type_ist_none() {
        let req = Request::builder()
            .method("POST")
            .uri("/t")
            .body(Body::from("\"x\""))
            .unwrap();
        let resp = optional_router(1024).oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        assert_eq!(&bytes[..], b"leer");
    }

    /// Die Grenze der Route gilt auch beim zweiten Lesen: eine Route, die mehr als axums Vorgabe
    /// (2 MiB) erlaubt, nimmt einen Body zwischen beiden an.
    #[tokio::test]
    async fn optionaler_body_haelt_eine_grenze_ueber_der_vorgabe() {
        let text = "a".repeat(2_500_000);
        let (status, body) =
            sende_optional(optional_router(3 * 1024 * 1024), format!("\"{text}\"")).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body, "2500000");
    }

    #[tokio::test]
    async fn optionaler_body_ueber_der_grenze_ist_413() {
        let (status, body) =
            sende_optional(optional_router(16), "\"zu lang für sechzehn\"".into()).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        let json: Value = serde_json::from_str(&body).expect("Body ist JSON");
        assert_eq!(json["error"], "Anfrage ist zu groß.");
    }

    // ── Ablehnungen im Log (LLH-2192) ──

    #[derive(Debug, Deserialize)]
    #[allow(dead_code)]
    struct LoginProbe {
        benutzername: String,
        passwort: String,
    }

    /// Router mit eigenem Routenmuster je Test: die Drossel zählt je Muster und ist prozessweit.
    fn login_probe(route: &'static str) -> Router {
        Router::new().route(route, post(|JsonBody(_): JsonBody<LoginProbe>| async {}))
    }

    async fn sende_an(app: &Router, uri: &str, body: &str) -> StatusCode {
        let req = Request::builder()
            .method("POST")
            .uri(uri)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        app.clone().oneshot(req).await.unwrap().status()
    }

    fn zeilen(log: &str, meldung: &str) -> usize {
        log.lines().filter(|z| z.contains(meldung)).count()
    }

    /// Akzeptanzkriterium: 1000 kaputte Login-Bodies ergeben höchstens eine Zeile je Minute, und
    /// keine enthält einen Wert aus dem Body. Mutationsproben: ohne Drossel 1000 Zeilen, mit der
    /// serde-Meldung im Feld stünde das doppelt kodierte Passwort im Log.
    #[tokio::test]
    async fn tausend_kaputte_login_bodies_ergeben_eine_zeile_ohne_wert() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let app = login_probe("/flut-login");
        let doppelt_kodiert =
            serde_json::to_string(r#"{"benutzername":"admin","passwort":"Geheim-4711"}"#).unwrap();
        for _ in 0..1000 {
            assert_eq!(
                sende_an(&app, "/flut-login", &doppelt_kodiert).await,
                StatusCode::BAD_REQUEST
            );
        }
        let log = puffer.text();
        assert_eq!(zeilen(&log, "JSON-Body abgelehnt"), 1, "{log}");
        assert!(!log.contains("Geheim-4711"), "Passwort im Log: {log}");
        assert!(log.contains("/flut-login"), "Routenmuster fehlt: {log}");
    }

    /// Ein falsch getypter Wert (TOTP-Code als Zahl, Passwort als Zahl) steht nicht im Log; Feld
    /// und Position schon.
    #[tokio::test]
    async fn falsch_getypter_wert_steht_nicht_im_log_feld_und_position_schon() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let app = login_probe("/typ-login");
        let status = sende_an(
            &app,
            "/typ-login",
            r#"{"benutzername":"admin","passwort":98765432}"#,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let log = puffer.text();
        assert_eq!(zeilen(&log, "JSON-Body abgelehnt"), 1, "{log}");
        assert!(!log.contains("98765432"), "Wert im Log: {log}");
        assert!(log.contains("passwort"), "Feld fehlt: {log}");
        assert!(log.contains("spalte=43"), "Position fehlt: {log}");
    }

    /// Ein frei gewählter Schlüssel im Body ist kein Feldname: er steht nicht als `feld` im Log
    /// (Review LLH-2192). Mutationsprobe: mit `e.path().to_string()` stünde er drin.
    #[tokio::test]
    async fn frei_gewaehlter_schluessel_steht_nicht_im_log() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let app = Router::new().route(
            "/schluessel-probe",
            post(|JsonBody(_): JsonBody<std::collections::HashMap<String, u32>>| async {}),
        );
        for body in [
            r#"{"Geheim-4711":"x"}"#,
            r#"{"geheim_4711_aber_viel_zu_lang_fuer_einen_feldnamen_aus_dem_eigenen_typ_xxxxxxxxx":"x"}"#,
        ] {
            assert_eq!(
                sende_an(&app, "/schluessel-probe", body).await,
                StatusCode::BAD_REQUEST
            );
        }
        let app = login_probe("/syntax-login");
        let status = sende_an(
            &app,
            "/syntax-login",
            r#"{"benutzername":"a","Geheim-0815":x}"#,
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let log = puffer.text();
        assert_eq!(zeilen(&log, "JSON-Body abgelehnt"), 2, "{log}");
        assert!(!log.contains("Geheim-4711"), "Schlüssel im Log: {log}");
        assert!(!log.contains("geheim_4711"), "Schlüssel im Log: {log}");
        assert!(!log.contains("Geheim-0815"), "Schlüssel im Log: {log}");
    }

    /// Ein fehlendes Pflichtfeld steht mit Namen im Log; der Name kommt aus dem eigenen Typ.
    #[tokio::test]
    async fn fehlendes_pflichtfeld_steht_mit_namen_im_log() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let app = login_probe("/fehlt-login");
        let status = sende_an(&app, "/fehlt-login", r#"{"benutzername":"a"}"#).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let log = puffer.text();
        assert!(log.contains(r#"fehlt="passwort""#), "{log}");
    }

    /// Ein Wert mit `%0A` in einem Pfad-Parameter fälscht keine Logzeile und steht nicht im Log;
    /// 100 solche Anfragen ergeben eine Zeile.
    #[tokio::test]
    async fn pfad_ablehnung_nennt_keinen_wert_und_ist_gedrosselt() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let app = Router::new().route(
            "/kachel-probe/{z}/{x}/{y}",
            axum::routing::get(|PfadParam(_): PfadParam<(u32, u32, u32)>| async {}),
        );
        for _ in 0..100 {
            let req = Request::builder()
                .uri("/kachel-probe/1/2/x%0A2026-11-29T10:00:00Z%20WARN%20gefaelscht")
                .body(Body::empty())
                .unwrap();
            let resp = app.clone().oneshot(req).await.unwrap();
            assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
        }
        let log = puffer.text();
        assert_eq!(zeilen(&log, "Pfad-Parameter abgelehnt"), 1, "{log}");
        assert!(!log.contains("gefaelscht"), "Wert im Log: {log}");
        assert!(log.contains("/kachel-probe/{z}/{x}/{y}"), "{log}");
        assert!(log.contains("u32"), "erwarteter Typ fehlt: {log}");
    }

    // ── CDN vor dem Proxy (LLH-2080) ──

    /// Ein Eintrag aus der CDN-Liste wird einmal übersprungen, dann folgt der Client.
    #[test]
    fn cdn_wird_einmal_uebersprungen() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["198.51.100.9, 203.0.113.50, 173.245.48.10"]),
            &netze(&["10.9.0.0/16"]),
            &netze(&["173.245.48.0/20", "2a06:98c0::/29"]),
        );
        assert_eq!(ergebnis, ip("203.0.113.50"));
    }

    /// Ein eigener Worker im CDN setzt `X-Forwarded-For` selbst und schickt aus einem
    /// CDN-Bereich: gezählt wird der Worker, nie der frei gewählte Eintrag links davon.
    #[test]
    fn worker_zaehlt_selbst() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["198.51.100.66, 2a06:98c0:3600::103, 173.245.48.10"]),
            &netze(&["10.9.0.0/16"]),
            &netze(&["173.245.48.0/20", "2a06:98c0::/29"]),
        );
        assert_eq!(ergebnis, ip("2a06:98c0:3600::103"));
    }

    /// Ein Proxy-Eintrag links vom CDN hat der Client geschrieben und zählt selbst.
    #[test]
    fn proxy_links_vom_cdn_zaehlt_selbst() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["198.51.100.66, 10.9.0.7, 173.245.48.10"]),
            &netze(&["10.9.0.0/16"]),
            &netze(&["173.245.48.0/20"]),
        );
        assert_eq!(ergebnis, ip("10.9.0.7"));
    }

    /// Eine Gegenstelle aus dem CDN ist kein vertrauter Proxy: der Header zählt nicht.
    #[test]
    fn gegenstelle_im_cdn_zaehlt_selbst() {
        let ergebnis = client_ip(
            ip("173.245.48.10"),
            &xff(&["203.0.113.50"]),
            &netze(&["10.9.0.0/16"]),
            &netze(&["173.245.48.0/20"]),
        );
        assert_eq!(ergebnis, ip("173.245.48.10"));
    }

    // ── Client-IP hinter vertrauenswürdigen Proxys (LFH-604) ──

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap()
    }

    fn netze(liste: &[&str]) -> Vec<IpNet> {
        liste.iter().map(|n| n.parse().unwrap()).collect()
    }

    fn xff(werte: &[&str]) -> HeaderMap {
        let mut headers = HeaderMap::new();
        for w in werte {
            headers.append("x-forwarded-for", w.parse().unwrap());
        }
        headers
    }

    #[test]
    fn ohne_proxy_liste_gilt_die_gegenstelle() {
        let ergebnis = client_ip(ip("10.9.0.2"), &xff(&["203.0.113.50"]), &[], &[]);
        assert_eq!(
            ergebnis,
            ip("10.9.0.2"),
            "ohne Liste wird der Header nie gelesen"
        );
    }

    #[test]
    fn fremde_gegenstelle_mit_header_bleibt_die_gegenstelle() {
        let ergebnis = client_ip(
            ip("192.0.2.66"),
            &xff(&["203.0.113.50"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("192.0.2.66"));
    }

    #[test]
    fn vertrauenswuerdige_gegenstelle_liefert_den_eintrag_aus_dem_header() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["203.0.113.50"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("203.0.113.50"));
    }

    #[test]
    fn vertrauenswuerdige_gegenstelle_ohne_header_bleibt_die_gegenstelle() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &HeaderMap::new(),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("10.9.0.2"));
    }

    /// Von rechts gelesen: was links vom ersten nicht vertrauenswürdigen Eintrag steht, hat der
    /// Client selbst geschrieben und ist frei erfunden.
    #[test]
    fn vom_client_vorangestellte_eintraege_werden_uebergangen() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["1.1.1.1, 198.51.100.9, 203.0.113.50"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("203.0.113.50"));
    }

    #[test]
    fn mehrere_vertrauenswuerdige_stufen_werden_uebersprungen() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["198.51.100.9, 203.0.113.50, 172.20.0.4"]),
            &netze(&["10.9.0.0/16", "172.20.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("203.0.113.50"));
    }

    #[test]
    fn mehrere_headerzeilen_gelten_als_eine_liste_in_reihenfolge() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["198.51.100.9", "203.0.113.50"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("203.0.113.50"));
    }

    /// Steht nur Vertrauenswürdiges in der Kette, kam die Anfrage aus dem eigenen Netz; dann
    /// gilt der am weitesten entfernte bekannte Absender.
    #[test]
    fn nur_vertrauenswuerdige_eintraege_liefern_den_linkesten() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["10.9.0.7, 10.9.0.5"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("10.9.0.7"));
    }

    /// Ein unlesbarer Eintrag beendet die Suche: links davon ist nichts mehr belastbar. Es gilt
    /// die letzte bekannte Stufe.
    #[test]
    fn unlesbarer_eintrag_beendet_die_suche_bei_der_letzten_stufe() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["203.0.113.50, unbekannt, 10.9.0.5"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("10.9.0.5"));
    }

    /// Ein Nicht-UTF-8-Byte links in derselben Zeile darf die rechts angehängte Adresse nicht
    /// mitreißen; sonst zählte der Angreifer nach Wahl auf den Schlüssel des Proxys.
    #[test]
    fn nicht_utf8_eintrag_reisst_die_zeile_nicht_mit() {
        let mut headers = HeaderMap::new();
        headers.append(
            "x-forwarded-for",
            HeaderValue::from_bytes(b"\xff, 203.0.113.50").unwrap(),
        );
        let ergebnis = client_ip(ip("10.9.0.2"), &headers, &netze(&["10.9.0.0/16"]), &[]);
        assert_eq!(ergebnis, ip("203.0.113.50"));
    }

    #[test]
    fn ohne_proxy_liste_bleibt_eine_gemappte_gegenstelle_unveraendert() {
        let ergebnis = client_ip(ip("::ffff:192.0.2.9"), &HeaderMap::new(), &[], &[]);
        assert_eq!(ergebnis, ip("::ffff:192.0.2.9"));
    }

    #[test]
    fn eintraege_mit_port_werden_gelesen() {
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["203.0.113.50:51234"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("203.0.113.50"));
        let ergebnis = client_ip(
            ip("10.9.0.2"),
            &xff(&["[2001:db8::5]:51234"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("2001:db8::5"));
    }

    /// Ein Dual-Stack-Socket meldet IPv4-Gegenstellen als `::ffff:a.b.c.d`; die Liste nennt sie
    /// als IPv4-Netz und muss trotzdem greifen.
    #[test]
    fn ipv4_gemappte_adressen_werden_wie_ipv4_behandelt() {
        let ergebnis = client_ip(
            ip("::ffff:10.9.0.2"),
            &xff(&["::ffff:203.0.113.50"]),
            &netze(&["10.9.0.0/16"]),
            &[],
        );
        assert_eq!(ergebnis, ip("203.0.113.50"));
    }

    #[test]
    fn ipv6_proxy_netz_greift() {
        let ergebnis = client_ip(
            ip("fd00::2"),
            &xff(&["2001:db8::7"]),
            &netze(&["fd00::/64"]),
            &[],
        );
        assert_eq!(ergebnis, ip("2001:db8::7"));
    }

    /// In diesem Test-Binary setzt niemand die Proxy-Liste; der Extractor liest den Header
    /// dann nicht (Default wie vor LFH-604).
    #[tokio::test]
    async fn extractor_ohne_einstellung_ignoriert_den_header() {
        let app = Router::new().route(
            "/ip",
            axum::routing::get(|PeerIp(ip): PeerIp| async move { format!("{ip:?}") }),
        );
        let mut req = Request::builder()
            .uri("/ip")
            .header("x-forwarded-for", "203.0.113.50")
            .body(Body::empty())
            .unwrap();
        req.extensions_mut()
            .insert(ConnectInfo::<SocketAddr>("10.9.0.2:41000".parse().unwrap()));
        let resp = app.oneshot(req).await.unwrap();
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        assert_eq!(String::from_utf8_lossy(&bytes), "Some(10.9.0.2)");
    }

    // ── PfadParam ──

    fn pfad_router() -> Router {
        Router::new().route(
            "/t/{a}/{b}",
            axum::routing::get(|PfadParam((a, b)): PfadParam<(i64, String)>| async move {
                format!("{a}/{b}")
            }),
        )
    }

    async fn hole(uri: &str) -> (StatusCode, String) {
        let resp = pfad_router()
            .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = resp.status();
        let bytes = to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        (status, String::from_utf8_lossy(&bytes).to_string())
    }

    /// Der Wrapper extrahiert identisch zu `axum::extract::Path`.
    #[tokio::test]
    async fn pfad_gueltig_wird_unveraendert_extrahiert() {
        let (status, body) = hole("/t/42/hallo").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body, "42/hallo");
    }

    fn proto(werte: &[&str]) -> HeaderMap {
        let mut headers = HeaderMap::new();
        for wert in werte {
            headers.append("x-forwarded-proto", HeaderValue::from_str(wert).unwrap());
        }
        headers
    }

    /// TLS-Nachweis des Einwurfs (ADR-0023): direktes TLS gilt immer, der Kopf nur von einem
    /// vertrauten Proxy.
    #[test]
    fn tls_nachweis_gilt_direkt_oder_ueber_vertrauten_proxy() {
        let vertraut = netze(&["10.9.0.0/16"]);
        let proxy = Some(ip("10.9.0.2"));
        assert!(
            is_tls_nachgewiesen(true, None, &HeaderMap::new(), &[]),
            "direktes TLS"
        );
        assert!(is_tls_nachgewiesen(
            false,
            proxy,
            &proto(&["https"]),
            &vertraut
        ));
        assert!(is_tls_nachgewiesen(
            false,
            proxy,
            &proto(&[" HTTPS "]),
            &vertraut
        ));
        // Dual-Stack-Socket: die IPv4-Liste greift auch für die gemappte Adresse.
        assert!(is_tls_nachgewiesen(
            false,
            Some(ip("::ffff:10.9.0.2")),
            &proto(&["https"]),
            &vertraut
        ));
    }

    #[test]
    fn tls_nachweis_scheitert_ohne_vertrauten_proxy_oder_bei_gemischtem_kopf() {
        let vertraut = netze(&["10.9.0.0/16"]);
        let proxy = Some(ip("10.9.0.2"));
        let fremd = Some(ip("203.0.113.7"));
        assert!(
            !is_tls_nachgewiesen(false, fremd, &proto(&["https"]), &vertraut),
            "Kopf von fremder Gegenstelle ist fälschbar"
        );
        assert!(
            !is_tls_nachgewiesen(false, proxy, &proto(&["https"]), &[]),
            "ohne Liste traut der Server keinem Proxy"
        );
        assert!(
            !is_tls_nachgewiesen(false, None, &proto(&["https"]), &vertraut),
            "unbekannte Gegenstelle"
        );
        assert!(
            !is_tls_nachgewiesen(false, proxy, &HeaderMap::new(), &vertraut),
            "Kopf fehlt"
        );
        assert!(!is_tls_nachgewiesen(
            false,
            proxy,
            &proto(&["http"]),
            &vertraut
        ));
        // Der Client stellt `https` voran, der Proxy hängt seinen Wert an: in einer Zeile oder
        // in zweien.
        assert!(!is_tls_nachgewiesen(
            false,
            proxy,
            &proto(&["https, http"]),
            &vertraut
        ));
        assert!(!is_tls_nachgewiesen(
            false,
            proxy,
            &proto(&["https", "http"]),
            &vertraut
        ));
        assert!(!is_tls_nachgewiesen(
            false,
            proxy,
            &proto(&["https,"]),
            &vertraut
        ));
    }

    /// Eine nicht-numerische Route-ID liefert 400 im `{error}`-Envelope statt `text/plain`.
    #[tokio::test]
    async fn pfad_nicht_numerisch_wird_400_mit_envelope() {
        let (status, body) = hole("/t/abc/hallo").await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        let json: Value = serde_json::from_str(&body).expect("Body ist JSON");
        assert_eq!(
            json["error"], PFAD_FORMAT_TEXT,
            "neutrale Envelope-Meldung erwartet, war: {json}"
        );
    }
}
