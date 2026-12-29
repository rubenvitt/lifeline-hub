//! Herkunftsprüfung für schreibende Browseranfragen (LLH-2190, ADR-0141, `src/AGENTS.md`,
//! „Herkunftsprüfung“).
//!
//! `SameSite=Lax` hält das Sitzungscookie nur von fremden Sites fern. Eine Seite auf demselben
//! Host mit anderem Port oder eine Nachbar-Subdomain ist für den Browser dieselbe Site und
//! schickt das Cookie mit. Diese Schicht weist deshalb jede schreibende Anfrage (POST, PUT, PATCH,
//! DELETE) ab, die ein Browser im Auftrag einer anderen Seite schickt, bevor geroutet wird.
//!
//! Entschieden wird nach Fetch Metadata, mit `Origin` als Rückfall (wie Go ab 1.25,
//! `net/http.CrossOriginProtection`):
//! - `Sec-Fetch-Site` vorhanden: nur `same-origin` und `none` laufen durch.
//! - sonst `Origin` vorhanden: Host und Port müssen dem eigenen Host gleichen (das Schema zählt
//!   nicht, hinter einem TLS-Proxy sieht der Server `http`); `null` und Unlesbares sind fremd.
//! - keiner der beiden Köpfe: keine Browseranfrage (Helfer-Apps, iOS-Hülle nativ, Skripte,
//!   Tests), läuft durch. Ein Browser schickt bei schreibenden Methoden immer `Origin`.
//!
//! `Sec-Fetch-Site` hat Vorrang: Hinter dem Vite-Proxy (`changeOrigin: true`) passt `Origin`
//! nicht zum umgeschriebenen `Host`, der Browser meldet aber `same-origin`.

use axum::extract::Request;
use axum::http::uri::Authority;
use axum::http::{header, HeaderMap, HeaderValue, Method};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use crate::error::AppError;
use crate::log_drossel::{Faellig, Sammelzeile};

/// Meldung der 403 im `{error}`-Vertrag.
pub const ABGELEHNT_TEXT: &str = "Anfrage einer fremden Seite abgelehnt.";

/// Abgelehnte Anfragen, gedrosselt gezählt. Die Schicht läuft vor dem Routing, ein Routenmuster
/// gibt es dort nicht, und der Pfad ist frei von außen wählbar: deshalb eine Zeile für alle.
static ABGELEHNT: Sammelzeile = Sammelzeile::neu();

/// Darf diese schreibende Anfrage laufen? Eigener Ursprung ist der `Host`-Kopf.
pub fn schreibanfrage_erlaubt(headers: &HeaderMap) -> bool {
    herkunft_erlaubt(headers, headers.get(header::HOST))
}

/// Wie [`schreibanfrage_erlaubt`], mit dem eigenen Host als Wert: unter HTTP/2 steht er nicht im
/// `Host`-Kopf, sondern in `:authority` (bei hyper im URI der Anfrage).
fn herkunft_erlaubt(headers: &HeaderMap, host: Option<&HeaderValue>) -> bool {
    if let Some(site) = headers.get("sec-fetch-site") {
        return site == "same-origin" || site == "none";
    }
    match headers.get(header::ORIGIN) {
        None => true,
        Some(origin) => host.is_some_and(|host| origin_passt(origin, host)),
    }
}

/// Gleichen Host und Port von `origin` dem `host` (ohne Groß und klein)? Das Schema zählt nicht;
/// `null` und ein Wert ohne Schema sind nie gleich.
pub fn origin_passt(origin: &HeaderValue, host: &HeaderValue) -> bool {
    let (Ok(origin), Ok(host)) = (origin.to_str(), host.to_str()) else {
        return false;
    };
    let Some((_schema, rest)) = origin.split_once("://") else {
        return false;
    };
    let (Ok(origin), Ok(host)) = (rest.parse::<Authority>(), host.parse::<Authority>()) else {
        return false;
    };
    origin == host
}

/// Tower-Schicht für `axum::middleware::from_fn`: prüft nur schreibende Methoden.
pub async fn origin_check(req: Request, next: Next) -> Response {
    let schreibend = matches!(
        *req.method(),
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    );
    if schreibend {
        let authority = req
            .uri()
            .authority()
            .and_then(|a| HeaderValue::from_str(a.as_str()).ok());
        let host = req.headers().get(header::HOST).or(authority.as_ref());
        if !herkunft_erlaubt(req.headers(), host) {
            abgelehnt_melden();
            return AppError::ForbiddenMit(ABGELEHNT_TEXT.into()).into_response();
        }
    }
    next.run(req).await
}

/// Eine gedrosselte Zeile ohne Wert aus der Anfrage (`crates/lifeline-kern/src/log_drossel.rs`).
fn abgelehnt_melden() {
    match ABGELEHNT.zaehlen() {
        Some(Faellig { anzahl, seit_s }) => tracing::warn!(
            anzahl,
            seit_s,
            "Schreibanfragen fremder Seiten abgelehnt (Sammelzeile, höchstens eine je Minute)"
        ),
        None => tracing::debug!("Schreibanfrage einer fremden Seite abgelehnt"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;

    fn koepfe(paare: &[(&'static str, &'static str)]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for (name, wert) in paare {
            h.append(*name, HeaderValue::from_static(wert));
        }
        h
    }

    #[test]
    fn eigene_oberflaeche_und_eingetippt_laufen() {
        assert!(schreibanfrage_erlaubt(&koepfe(&[(
            "sec-fetch-site",
            "same-origin"
        )])));
        assert!(schreibanfrage_erlaubt(&koepfe(&[(
            "sec-fetch-site",
            "none"
        )])));
    }

    #[test]
    fn nachbarseite_fremde_seite_und_unbekanntes_werden_abgelehnt() {
        for wert in ["same-site", "cross-site", "irgendwas", "Same-Origin", ""] {
            assert!(
                !schreibanfrage_erlaubt(&koepfe(&[("sec-fetch-site", wert)])),
                "{wert:?} muss abgelehnt werden"
            );
        }
    }

    #[test]
    fn passender_origin_laeuft_ohne_fetch_metadata() {
        assert!(schreibanfrage_erlaubt(&koepfe(&[
            ("origin", "http://hub.local:8080"),
            ("host", "hub.local:8080"),
        ])));
    }

    #[test]
    fn schema_des_origin_zaehlt_nicht() {
        assert!(schreibanfrage_erlaubt(&koepfe(&[
            ("origin", "https://hub.local:8080"),
            ("host", "hub.local:8080"),
        ])));
    }

    #[test]
    fn origin_mit_anderem_port_oder_host_wird_abgelehnt() {
        assert!(!schreibanfrage_erlaubt(&koepfe(&[
            ("origin", "http://hub.local:8081"),
            ("host", "hub.local:8080"),
        ])));
        assert!(!schreibanfrage_erlaubt(&koepfe(&[
            ("origin", "http://karte.hub.local:8080"),
            ("host", "hub.local:8080"),
        ])));
    }

    #[test]
    fn origin_null_und_unlesbar_werden_abgelehnt() {
        for wert in ["null", "%%%", "hub.local:8080", "http://"] {
            assert!(
                !schreibanfrage_erlaubt(&koepfe(&[("origin", wert), ("host", "hub.local:8080")])),
                "{wert:?} muss abgelehnt werden"
            );
        }
    }

    #[test]
    fn origin_ohne_host_kopf_wird_abgelehnt() {
        assert!(!schreibanfrage_erlaubt(&koepfe(&[(
            "origin",
            "http://hub.local:8080"
        )])));
    }

    #[test]
    fn ohne_beide_koepfe_laeuft() {
        assert!(schreibanfrage_erlaubt(&HeaderMap::new()));
        assert!(schreibanfrage_erlaubt(&koepfe(&[(
            "host",
            "hub.local:8080"
        )])));
    }

    #[test]
    fn fetch_metadata_hat_vorrang_vor_origin() {
        // Vite-Proxy: `Host` umgeschrieben, `Origin` der Seite, Browser meldet `same-origin`.
        assert!(schreibanfrage_erlaubt(&koepfe(&[
            ("sec-fetch-site", "same-origin"),
            ("origin", "http://localhost:5173"),
            ("host", "localhost:3000"),
        ])));
        // Umgekehrt rettet ein passender `Origin` keine fremde Site.
        assert!(!schreibanfrage_erlaubt(&koepfe(&[
            ("sec-fetch-site", "same-site"),
            ("origin", "http://hub.local:8080"),
            ("host", "hub.local:8080"),
        ])));
    }

    /// Schickt eine Anfrage durch die Schicht; die Route dahinter antwortet 200.
    async fn durch_die_schicht(req: axum::http::Request<axum::body::Body>) -> StatusCode {
        use tower::ServiceExt;
        let app = axum::Router::new()
            .route("/x", axum::routing::any(|| async { StatusCode::OK }))
            .layer(axum::middleware::from_fn(origin_check));
        app.oneshot(req).await.unwrap().status()
    }

    fn anfrage(methode: &str, uri: &str, origin: &str) -> axum::http::Request<axum::body::Body> {
        axum::http::Request::builder()
            .method(methode)
            .uri(uri)
            .header("origin", origin)
            .body(axum::body::Body::empty())
            .unwrap()
    }

    #[tokio::test]
    async fn schicht_prueft_nur_schreibende_methoden() {
        for methode in ["POST", "PUT", "PATCH", "DELETE"] {
            assert_eq!(
                durch_die_schicht(anfrage(methode, "/x", "null")).await,
                StatusCode::FORBIDDEN,
                "{methode}"
            );
        }
        for methode in ["GET", "HEAD", "OPTIONS"] {
            assert_eq!(
                durch_die_schicht(anfrage(methode, "/x", "null")).await,
                StatusCode::OK,
                "{methode}"
            );
        }
    }

    /// Unter HTTP/2 fehlt der `Host`-Kopf; der eigene Host steht dann im URI (`:authority`).
    #[tokio::test]
    async fn ohne_host_kopf_gilt_die_authority_der_anfrage() {
        let uri = "http://hub.local:8080/x";
        assert_eq!(
            durch_die_schicht(anfrage("POST", uri, "https://hub.local:8080")).await,
            StatusCode::OK
        );
        assert_eq!(
            durch_die_schicht(anfrage("POST", uri, "https://hub.local:8081")).await,
            StatusCode::FORBIDDEN
        );
    }

    #[test]
    fn origin_passt_vergleicht_host_und_port_ohne_gross_klein() {
        let host = HeaderValue::from_static("Hub.Local:8080");
        assert!(origin_passt(
            &HeaderValue::from_static("http://hub.local:8080"),
            &host
        ));
        assert!(!origin_passt(
            &HeaderValue::from_static("http://hub.local"),
            &host
        ));
        assert!(!origin_passt(
            &HeaderValue::from_static("http://nutzer@hub.local:8080"),
            &host
        ));
    }
}
