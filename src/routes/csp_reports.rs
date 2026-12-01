//! Bericht-Endpunkt der App-CSP (LLH-2234, ADR-0125, Spec
//! `docs/superpowers/specs/2026-12-01-zkxw12xz-csp-scharf-design.md`, D3).
//!
//! Der Browser meldet Verstöße gegen `schutzkoepfe::FRONTEND_CSP` hierher: über `report-uri` als
//! `application/csp-report` (ein Objekt), über `report-to` als `application/reports+json` (eine
//! Liste). Der Server speichert nichts. Er schreibt gedrosselt eine WARN-Zeile (`target: "csp"`)
//! mit Direktive, Origin der blockierten Quelle, `disposition` und Seitenart. Dokument-URL,
//! Referrer, Quelltextausschnitt und Kopfzeilen gehen nie ins Log: Pfade tragen Einsatz-IDs,
//! Query-Strings Suchbegriffe.
//!
//! Ohne Anmeldung, weil der Browser keine mitschickt und auch die Anmeldeseite melden soll.
//! Die Route ändert keinen Zustand und antwortet immer 204, außer bei falschem Typ (400) und zu
//! großem Körper (413 über `app::CSP_REPORTS_BODY_MAX`), beide im `{error}`-Vertrag. Zwei Drosseln halten das
//! Log klein: ein Bucket je Quelle ([`Drossel`]) und eine Zeile je Schlüssel und Minute mit
//! harter Obergrenze der Schlüssel ([`Zaehlwerk`]).

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{LazyLock, Mutex};
use std::time::Instant;

use axum::body::Bytes;
use axum::extract::rejection::BytesRejection;
use axum::http::{header, HeaderMap, StatusCode};
use serde_json::Value;

use crate::error::AppError;
use crate::extract::{PeerIp, EINGABE_FORMAT_TEXT};
use crate::log_drossel::SAMMEL_ABSTAND;
use crate::public_api::drossel::{Rate, TokenBucket};

/// Höchstlänge von Direktive und Quelle im Log, in Zeichen.
const FELD_MAX: usize = 64;
/// Höchstzahl der Schlüssel (Direktive, Quelle, Disposition, Seite) mit eigener Zeile; weitere
/// zählt eine gemeinsame Zeile. Erweiterungen und Angreifer wählen die Quelle frei.
pub(crate) const SCHLUESSEL_MAX: usize = 256;
/// Höchstzahl der Quellen in der Drossel; darüber werden ruhende geräumt, dann alle.
const QUELLEN_MAX: usize = 4096;
/// Je Quelle 30 Berichte am Stück, einer je zwei Sekunden nach.
const RATE: Rate = Rate {
    kapazitaet: 30.0,
    je_sekunde: 0.5,
};

/// Auf welcher Seite der Verstoß geschah, grob: die App oder der HEIC-Decoder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum Seite {
    App,
    HeicDecoder,
}

impl Seite {
    fn from_document(url: &str) -> Self {
        if url.contains("/bibliotheken/libheif/") {
            Seite::HeicDecoder
        } else {
            Seite::App
        }
    }

    /// Wort für die Logzeile (kein Wire-Wert, ADR-0006 betrifft es nicht).
    fn log_wort(self) -> &'static str {
        match self {
            Seite::App => "app",
            Seite::HeicDecoder => "heic-decoder",
        }
    }
}

/// Ein Verstoß, so wie er ins Log darf.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct Verstoss {
    pub direktive: String,
    pub quelle: String,
    pub disposition: String,
    pub seite: Seite,
}

fn kuerzen(s: &str) -> String {
    s.chars().take(FELD_MAX).collect()
}

/// Die Origin der blockierten Quelle (`schema://host[:port]`) ohne Zugangsdaten, Pfad und Query.
/// Schlüsselwörter (`inline`, `eval`) bleiben stehen, andere Schemata (`data:`, `blob:`,
/// `chrome-extension:`) nur als Name; leer wird `-`.
pub(crate) fn origin_of(blocked: &str) -> String {
    let b = blocked.trim();
    if b.is_empty() {
        return "-".into();
    }
    let Some((schema, rest)) = b.split_once(':') else {
        return kuerzen(&b.to_ascii_lowercase());
    };
    let schema = schema.to_ascii_lowercase();
    let schema_gueltig = !schema.is_empty()
        && schema
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'));
    if !schema_gueltig {
        return "-".into();
    }
    if matches!(schema.as_str(), "http" | "https" | "ws" | "wss") {
        if let Some(rest) = rest.strip_prefix("//") {
            let autoritaet = rest.split(['/', '?', '#']).next().unwrap_or("");
            let host = autoritaet.rsplit('@').next().unwrap_or("");
            return kuerzen(&format!("{schema}://{}", host.to_ascii_lowercase()));
        }
    }
    kuerzen(&schema)
}

fn text<'a>(o: &'a Value, schluessel: &[&str]) -> &'a str {
    schluessel
        .iter()
        .find_map(|k| o.get(*k).and_then(Value::as_str))
        .unwrap_or("")
}

fn verstoss_aus(o: &Value, direktive: &[&str], blockiert: &[&str], dokument: &[&str]) -> Verstoss {
    let disposition = match text(o, &["disposition"]) {
        "report" => "report",
        _ => "enforce",
    };
    Verstoss {
        direktive: kuerzen(text(o, direktive)),
        quelle: origin_of(text(o, blockiert)),
        disposition: disposition.into(),
        seite: Seite::from_document(text(o, dokument)),
    }
}

/// Liest die Berichte aus dem Körper. Falscher Typ: 400 (`AppError` kennt keinen 415, wie
/// `tests/fehler_vertrag.rs` für fehlende Typen). Kaputtes JSON oder fremde Berichtsarten
/// ergeben eine leere Liste: der Browser kann nichts korrigieren, und der Endpunkt soll keinen
/// Fehler nach außen tragen.
pub(crate) fn parse_reports(content_type: &str, body: &[u8]) -> Result<Vec<Verstoss>, AppError> {
    let typ = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let wert: Option<Value> = serde_json::from_slice(body).ok();
    match typ.as_str() {
        "application/csp-report" => Ok(wert
            .as_ref()
            .and_then(|w| w.get("csp-report"))
            .filter(|o| o.is_object())
            .map(|o| {
                vec![verstoss_aus(
                    o,
                    &["effective-directive", "violated-directive"],
                    &["blocked-uri"],
                    &["document-uri"],
                )]
            })
            .unwrap_or_default()),
        "application/reports+json" => Ok(wert
            .as_ref()
            .and_then(Value::as_array)
            .map(|liste| {
                liste
                    .iter()
                    .filter(|r| r.get("type").and_then(Value::as_str) == Some("csp-violation"))
                    .filter_map(|r| r.get("body").filter(|b| b.is_object()))
                    .map(|b| {
                        verstoss_aus(
                            b,
                            &["effectiveDirective"],
                            &["blockedURL"],
                            &["documentURL"],
                        )
                    })
                    .collect()
            })
            .unwrap_or_default()),
        _ => Err(AppError::Validation(
            "Typ muss application/csp-report oder application/reports+json sein.".into(),
        )),
    }
}

/// Stand einer Zeile: wann zuletzt geschrieben, wie viele seither.
#[derive(Default)]
struct Stand {
    letzte: Option<Instant>,
    seither: u64,
}

impl Stand {
    /// Zählt; `Some(anzahl)`, wenn die Zeile jetzt fällig ist (die erste sofort, dann höchstens
    /// eine je [`SAMMEL_ABSTAND`]).
    fn count_at(&mut self, jetzt: Instant) -> Option<u64> {
        self.seither += 1;
        let faellig = self
            .letzte
            .is_none_or(|t| jetzt.saturating_duration_since(t) >= SAMMEL_ABSTAND);
        if !faellig {
            return None;
        }
        self.letzte = Some(jetzt);
        Some(std::mem::take(&mut self.seither))
    }
}

#[derive(Default)]
struct Tabelle {
    je_schluessel: HashMap<Verstoss, Stand>,
    weitere: Stand,
    weitere_gesamt: u64,
}

/// Zählt Verstöße je Schlüssel mit harter Obergrenze ([`SCHLUESSEL_MAX`]).
pub(crate) struct Zaehlwerk {
    tabelle: Mutex<Tabelle>,
}

impl Zaehlwerk {
    pub(crate) fn new() -> Self {
        Self {
            tabelle: Mutex::new(Tabelle::default()),
        }
    }

    /// Zählt den Verstoß; `Some(anzahl)`, wenn seine Zeile fällig ist. Ist die Tabelle voll und
    /// der Schlüssel neu, zählt er in der gemeinsamen Zeile „weitere“, die dieser Aufruf bei
    /// Fälligkeit selbst schreibt; dann `None`.
    pub(crate) fn count_at(&self, v: &Verstoss, jetzt: Instant) -> Option<u64> {
        let mut t = self.tabelle.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(stand) = t.je_schluessel.get_mut(v) {
            return stand.count_at(jetzt);
        }
        if t.je_schluessel.len() < SCHLUESSEL_MAX {
            let mut stand = Stand::default();
            let faellig = stand.count_at(jetzt);
            t.je_schluessel.insert(v.clone(), stand);
            return faellig;
        }
        t.weitere_gesamt += 1;
        if let Some(anzahl) = t.weitere.count_at(jetzt) {
            tracing::warn!(
                target: "csp",
                anzahl,
                schluessel_max = SCHLUESSEL_MAX,
                "CSP-Verstöße mit weiteren Schlüsseln (Tabelle voll)"
            );
        }
        None
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.tabelle.lock().unwrap().je_schluessel.len()
    }

    #[cfg(test)]
    fn overflow_count(&self) -> u64 {
        self.tabelle.lock().unwrap().weitere_gesamt
    }
}

/// Ein Bucket je Quelle (IPv6 /64, `auth::rate_limit::quelle`).
pub(crate) struct Drossel {
    buckets: Mutex<HashMap<IpAddr, TokenBucket>>,
}

impl Drossel {
    pub(crate) fn new() -> Self {
        Self {
            buckets: Mutex::new(HashMap::new()),
        }
    }

    /// `true`, wenn die Quelle noch Vorrat hat.
    pub(crate) fn allow_at(&self, ip: IpAddr, jetzt: Instant) -> bool {
        let mut b = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        if b.len() >= QUELLEN_MAX && !b.contains_key(&crate::auth::rate_limit::quelle(ip)) {
            b.retain(|_, bucket| !bucket.is_ruhend(jetzt));
            if b.len() >= QUELLEN_MAX {
                b.clear();
            }
        }
        b.entry(crate::auth::rate_limit::quelle(ip))
            .or_insert_with(|| TokenBucket::new(RATE, jetzt))
            .try_take(jetzt)
            .is_ok()
    }
}

static ZAEHLWERK: LazyLock<Zaehlwerk> = LazyLock::new(Zaehlwerk::new);
static DROSSEL: LazyLock<Drossel> = LazyLock::new(Drossel::new);

/// `POST /api/csp-reports`: Verstoßberichte des Browsers ins Log (s. Modulkopf).
pub async fn receive(
    PeerIp(ip): PeerIp,
    headers: HeaderMap,
    body: Result<Bytes, BytesRejection>,
) -> Result<StatusCode, AppError> {
    let body = body.map_err(|r| {
        if r.status() == StatusCode::PAYLOAD_TOO_LARGE {
            AppError::PayloadTooLarge("Anfrage ist zu groß.".into())
        } else {
            AppError::Validation(EINGABE_FORMAT_TEXT.into())
        }
    })?;
    let typ = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let verstoesse = parse_reports(typ, &body)?;
    let jetzt = Instant::now();
    // Ohne bekannte Adresse (Router-Tests) teilen sich alle einen Bucket.
    let ip = ip.unwrap_or(IpAddr::from([0, 0, 0, 0]));
    if verstoesse.is_empty() || !DROSSEL.allow_at(ip, jetzt) {
        return Ok(StatusCode::NO_CONTENT);
    }
    for v in &verstoesse {
        if let Some(anzahl) = ZAEHLWERK.count_at(v, jetzt) {
            tracing::warn!(
                target: "csp",
                direktive = %v.direktive,
                quelle = %v.quelle,
                disposition = %v.disposition,
                seite = v.seite.log_wort(),
                anzahl,
                "CSP-Verstoß"
            );
        }
    }
    Ok(StatusCode::NO_CONTENT)
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn parst_report_uri_format() {
        let body = br#"{"csp-report":{"effective-directive":"img-src","blocked-uri":"http://x.invalid/a.png?q=1","disposition":"enforce","document-uri":"https://h/einsaetze/7"}}"#;
        let v = parse_reports("application/csp-report", body).unwrap();
        assert_eq!(
            v,
            [Verstoss {
                direktive: "img-src".into(),
                quelle: "http://x.invalid".into(),
                disposition: "enforce".into(),
                seite: Seite::App,
            }]
        );
        assert!(!format!("{v:?}").contains("einsaetze"));
    }

    #[test]
    fn parst_reports_json_liste() {
        let body = br#"[{"type":"csp-violation","url":"https://h/x","body":{"effectiveDirective":"script-src-elem","blockedURL":"https://cdn.example/a.js","disposition":"report","documentURL":"https://h/bibliotheken/libheif/libheif.js"}},{"type":"deprecation","body":{"id":"x"}}]"#;
        let v = parse_reports("application/reports+json", body).unwrap();
        assert_eq!(
            v,
            [Verstoss {
                direktive: "script-src-elem".into(),
                quelle: "https://cdn.example".into(),
                disposition: "report".into(),
                seite: Seite::HeicDecoder,
            }]
        );
    }

    #[test]
    fn falscher_typ_ist_400_kaputtes_json_ist_leer() {
        assert!(matches!(
            parse_reports("application/json", b"{}"),
            Err(AppError::Validation(_))
        ));
        let leer = |typ: &str, body: &[u8]| parse_reports(typ, body).unwrap().is_empty();
        assert!(leer("application/csp-report", b"{kaputt"));
        assert!(leer("application/reports+json", b""));
        assert!(leer("application/csp-report; charset=utf-8", b"{}"));
    }

    #[test]
    fn origin_kuerzt_auf_schema_host_port() {
        assert_eq!(
            origin_of("https://u:pw@karte.example:8443/a/b?einsatz=7"),
            "https://karte.example:8443"
        );
        assert_eq!(origin_of("http://X.invalid/a.png"), "http://x.invalid");
        for wort in ["inline", "eval", "wasm-eval", "self"] {
            assert_eq!(origin_of(wort), wort);
        }
        assert_eq!(origin_of("data:image/png;base64,AAAA"), "data");
        assert_eq!(origin_of("blob:https://h/1234-5678"), "blob");
        assert_eq!(origin_of(""), "-");
        assert_eq!(
            origin_of("chrome-extension://abc/def.js"),
            "chrome-extension"
        );
        assert!(origin_of(&"x".repeat(500)).chars().count() <= 64);
    }

    #[test]
    fn direktive_wird_gekuerzt() {
        let body = format!(
            r#"{{"csp-report":{{"effective-directive":"{}","blocked-uri":"inline"}}}}"#,
            "a".repeat(200)
        );
        let v = parse_reports("application/csp-report", body.as_bytes()).unwrap();
        assert_eq!(v[0].direktive.chars().count(), 64);
        assert_eq!(v[0].disposition, "enforce");
    }

    fn verstoss(n: usize) -> Verstoss {
        Verstoss {
            direktive: "img-src".into(),
            quelle: format!("https://h{n}.example"),
            disposition: "enforce".into(),
            seite: Seite::App,
        }
    }

    #[test]
    fn zaehlwerk_erste_sofort_dann_gesammelt() {
        let z = Zaehlwerk::new();
        let t0 = Instant::now();
        let v = verstoss(1);
        assert_eq!(z.count_at(&v, t0), Some(1));
        assert_eq!(z.count_at(&v, t0 + Duration::from_secs(1)), None);
        assert_eq!(z.count_at(&v, t0 + Duration::from_secs(2)), None);
        assert_eq!(
            z.count_at(
                &v,
                t0 + crate::log_drossel::SAMMEL_ABSTAND + Duration::from_secs(1)
            ),
            Some(3)
        );
        assert_eq!(z.count_at(&verstoss(2), t0), Some(1));
    }

    #[test]
    fn tabelle_bleibt_bei_256_schluesseln() {
        let z = Zaehlwerk::new();
        let t0 = Instant::now();
        for n in 0..300 {
            z.count_at(&verstoss(n), t0);
        }
        assert_eq!(z.len(), SCHLUESSEL_MAX);
        assert_eq!(z.overflow_count(), 300 - SCHLUESSEL_MAX as u64);
        // Ein schon gezählter Schlüssel zählt weiter in seiner eigenen Zeile.
        assert_eq!(z.overflow_count(), 44);
    }

    #[test]
    fn drossel_je_quelle_laesst_30_am_stueck_durch() {
        let d = Drossel::new();
        let t0 = Instant::now();
        let ip: std::net::IpAddr = "192.0.2.1".parse().unwrap();
        let durch = (0..40).filter(|_| d.allow_at(ip, t0)).count();
        assert_eq!(durch, 30);
        assert!(d.allow_at(ip, t0 + Duration::from_secs(2)));
        let andere: std::net::IpAddr = "192.0.2.2".parse().unwrap();
        assert!(d.allow_at(andere, t0));
    }
}
