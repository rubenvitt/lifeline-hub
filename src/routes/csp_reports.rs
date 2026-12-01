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
//! harter Obergrenze der Schlüssel und einem Zeilenvorrat über alle ([`Zaehlwerk`]). Direktive und
//! Quelle sind auf Wort- und Hostzeichen beschränkt, damit kein Körper eine Logzeile vortäuscht.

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
/// Höchstzahl der Schlüssel (Direktive, Quelle, Disposition, Seite) in der Tabelle; ein neuer
/// verdrängt den am längsten stillen. Erweiterungen und Angreifer wählen die Quelle frei.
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

/// Ein Wort aus `[a-z0-9-]` (Direktive, Schlüsselwort, Schema), gekürzt; sonst `-`. So kommt kein
/// Steuerzeichen und keine vorgetäuschte Logzeile aus einem fremden Körper ins Log.
fn wort(s: &str) -> String {
    let s = s.trim().to_ascii_lowercase();
    if !s.is_empty()
        && s.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    {
        kuerzen(&s)
    } else {
        "-".into()
    }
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
        return wort(b);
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
            let host = autoritaet
                .rsplit('@')
                .next()
                .unwrap_or("")
                .to_ascii_lowercase();
            let host_gueltig = !host.is_empty()
                && host.chars().all(|c| {
                    c.is_ascii_lowercase()
                        || c.is_ascii_digit()
                        || matches!(c, '.' | '-' | ':' | '[' | ']')
                });
            if !host_gueltig {
                return "-".into();
            }
            return kuerzen(&format!("{schema}://{host}"));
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
        direktive: wort(text(o, direktive)),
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
    /// Zählt `anzahl`; `Some(summe)`, wenn die Zeile jetzt fällig ist (die erste sofort, dann
    /// höchstens eine je [`SAMMEL_ABSTAND`]).
    fn count_at(&mut self, anzahl: u64, jetzt: Instant) -> Option<u64> {
        self.seither += anzahl;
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

/// Ein Schlüssel der Tabelle: seine Zeile und wann er zuletzt gemeldet wurde.
struct Eintrag {
    stand: Stand,
    zuletzt: Instant,
}

struct Tabelle {
    je_schluessel: HashMap<Verstoss, Eintrag>,
    /// Vorrat an Zeilen über alle Schlüssel: viele Quellen mit erfundenen Schlüsseln fluten das
    /// Journal sonst trotz Drossel je Quelle.
    zeilen: TokenBucket,
    weitere: Stand,
    weitere_gesamt: u64,
}

/// So viele Zeilen gehen über alle Schlüssel am Stück, eine je Sekunde nach.
pub(crate) const ZEILEN_AM_STUECK: usize = 60;
const ZEILEN: Rate = Rate {
    kapazitaet: ZEILEN_AM_STUECK as f64,
    je_sekunde: 1.0,
};

/// Zählt Verstöße je Schlüssel mit harter Obergrenze ([`SCHLUESSEL_MAX`]). Ist die Tabelle voll,
/// verdrängt ein neuer Schlüssel den am längsten stillen: eine einmal geflutete Tabelle macht
/// spätere echte Verstöße nicht unsichtbar.
pub(crate) struct Zaehlwerk {
    tabelle: Mutex<Option<Tabelle>>,
}

impl Zaehlwerk {
    pub(crate) const fn new() -> Self {
        Self {
            tabelle: Mutex::new(None),
        }
    }

    /// Zählt den Verstoß; `Some(anzahl)`, wenn seine Zeile fällig ist und der Zeilenvorrat sie
    /// zulässt. Sonst zählt die Anzahl in der gemeinsamen Zeile „weitere“, die dieser Aufruf bei
    /// Fälligkeit selbst schreibt; dann `None`.
    pub(crate) fn count_at(&self, v: &Verstoss, jetzt: Instant) -> Option<u64> {
        let mut gesperrt = self.tabelle.lock().unwrap_or_else(|e| e.into_inner());
        let t = gesperrt.get_or_insert_with(|| Tabelle {
            je_schluessel: HashMap::new(),
            zeilen: TokenBucket::new(ZEILEN, jetzt),
            weitere: Stand::default(),
            weitere_gesamt: 0,
        });
        if !t.je_schluessel.contains_key(v) && t.je_schluessel.len() >= SCHLUESSEL_MAX {
            let aeltester = t
                .je_schluessel
                .iter()
                .min_by_key(|(_, e)| e.zuletzt)
                .map(|(k, _)| k.clone());
            if let Some(k) = aeltester {
                t.je_schluessel.remove(&k);
            }
        }
        let eintrag = t.je_schluessel.entry(v.clone()).or_insert_with(|| Eintrag {
            stand: Stand::default(),
            zuletzt: jetzt,
        });
        eintrag.zuletzt = jetzt;
        let anzahl = eintrag.stand.count_at(1, jetzt)?;
        if t.zeilen.try_take(jetzt).is_ok() {
            return Some(anzahl);
        }
        t.weitere_gesamt += anzahl;
        if let Some(summe) = t.weitere.count_at(anzahl, jetzt) {
            tracing::warn!(
                target: "csp",
                anzahl = summe,
                "CSP-Verstöße ohne eigene Zeile (Zeilenvorrat erschöpft)"
            );
        }
        None
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.tabelle
            .lock()
            .unwrap()
            .as_ref()
            .map_or(0, |t| t.je_schluessel.len())
    }

    #[cfg(test)]
    fn contains(&self, v: &Verstoss) -> bool {
        self.tabelle
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|t| t.je_schluessel.contains_key(v))
    }

    #[cfg(test)]
    fn overflow_count(&self) -> u64 {
        self.tabelle
            .lock()
            .unwrap()
            .as_ref()
            .map_or(0, |t| t.weitere_gesamt)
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
    fn tabelle_bleibt_bei_256_und_verdraengt_den_aeltesten() {
        let z = Zaehlwerk::new();
        let t0 = Instant::now();
        for n in 0..SCHLUESSEL_MAX {
            z.count_at(&verstoss(n), t0 + Duration::from_millis(n as u64));
        }
        assert_eq!(z.len(), SCHLUESSEL_MAX);
        // Ein neuer Schlüssel bei voller Tabelle bekommt seine eigene Zeile und verdrängt den am
        // längsten stillen (verstoss(0)); ein voller Tisch macht echte Verstöße nicht unsichtbar.
        let spaeter = t0 + Duration::from_secs(600);
        assert_eq!(z.count_at(&verstoss(9999), spaeter), Some(1));
        assert_eq!(z.len(), SCHLUESSEL_MAX);
        assert!(!z.contains(&verstoss(0)));
        assert!(z.contains(&verstoss(1)));
    }

    #[test]
    fn zeilen_sind_global_gedrosselt() {
        let z = Zaehlwerk::new();
        let t0 = Instant::now();
        let zeilen = (0..300)
            .filter(|&n| z.count_at(&verstoss(n), t0).is_some())
            .count();
        assert_eq!(zeilen, ZEILEN_AM_STUECK);
        assert_eq!(z.overflow_count(), 300 - ZEILEN_AM_STUECK as u64);
    }

    #[test]
    fn steuerzeichen_kommen_nie_ins_log() {
        let body = br#"{"csp-report":{"effective-directive":"img-src\nINFO gefaelscht","blocked-uri":"https://h\r\nINFO.example/x"}}"#;
        let v = parse_reports("application/csp-report", body).unwrap();
        assert_eq!(v[0].direktive, "-");
        assert!(
            v[0].quelle.chars().all(|c| c.is_ascii_graphic()),
            "{:?}",
            v[0].quelle
        );
        assert_eq!(origin_of("img\u{1b}[31m"), "-");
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
