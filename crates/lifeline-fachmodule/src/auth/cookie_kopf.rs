//! Den `Cookie`-Kopf paarweise lesen (LLH-2590, Rest von R61 nach LLH-2397).
//!
//! `axum_extra::extract::CookieJar` liest jeden `Cookie`-Kopf über `HeaderValue::to_str`. Ein
//! einziges Byte außerhalb sichtbaren ASCII (ein Unicode-Leerzeichen, ein Umlaut) lässt das am
//! ganzen Kopf scheitern, und die Anfrage hat gar kein Cookie mehr. Eine Nachbar-Subdomain kann
//! so ein Cookie für die ganze Domain setzen; der Browser schickt es mit, und die Person ist
//! abgemeldet, solange es lebt.
//!
//! Hier verliert ein unlesbares Paar nur sich selbst:
//!
//! - [`schicht`] säubert die `Cookie`-Köpfe jeder Anfrage, bevor ein Handler oder ein Extractor
//!   (`CookieJar`, OIDC-Rückleitung, WebAuthn, Gerät, Helfer) sie liest.
//! - [`jar`] liest einen Kopf, auch ohne die Schicht davor (Sitzungs-Extractoren, Übergang).
//!
//! Ein lesbares Paar besteht nur aus Bytes, die `to_str` annimmt; es wird danach genau wie bei
//! `axum_extra` gelesen. Ein Name wird nie um Nicht-ASCII gekürzt: `\u{2000}__Host-lifeline_sid`
//! ist kein `__Host-lifeline_sid` (`tests/cookie_praefix.rs`).

use axum::extract::Request;
use axum::http::header::COOKIE;
use axum::http::{HeaderMap, HeaderValue};
use axum::middleware::Next;
use axum::response::Response;
use axum_extra::extract::cookie::CookieJar;

/// Ob `HeaderValue::to_str` das Byte annimmt: sichtbares ASCII, Leerzeichen oder Tab.
fn lesbar(b: u8) -> bool {
    b == b'\t' || (0x20..0x7f).contains(&b)
}

/// Die lesbaren Paare eines `Cookie`-Kopfs in ihrer Reihenfolge, je ohne Rand. Ein Paar mit einem
/// unlesbaren Byte fällt weg, leere Stücke auch.
pub fn lesbare_paare(kopf: &[u8]) -> impl Iterator<Item = &str> {
    kopf.split(|&b| b == b';')
        .filter(|paar| paar.iter().all(|&b| lesbar(b)))
        .filter_map(|paar| std::str::from_utf8(paar).ok())
        .map(|paar| paar.trim_matches(|c| c == ' ' || c == '\t'))
        .filter(|paar| !paar.is_empty())
}

/// Der Kopf ohne seine unlesbaren Paare. `None`, wenn keines lesbar ist.
pub fn gesaeubert(kopf: &HeaderValue) -> Option<HeaderValue> {
    if kopf.to_str().is_ok() {
        return Some(kopf.clone());
    }
    let paare: Vec<&str> = lesbare_paare(kopf.as_bytes()).collect();
    if paare.is_empty() {
        return None;
    }
    HeaderValue::from_str(&paare.join("; ")).ok()
}

/// Ersetzt die `Cookie`-Köpfe durch ihre gesäuberte Fassung; ein Kopf ohne lesbares Paar fällt
/// weg. Köpfe, die schon lesbar sind, bleiben unberührt.
pub fn saeubern(headers: &mut HeaderMap) {
    if headers.get_all(COOKIE).iter().all(|k| k.to_str().is_ok()) {
        return;
    }
    let neu: Vec<HeaderValue> = headers
        .get_all(COOKIE)
        .iter()
        .filter_map(gesaeubert)
        .collect();
    headers.remove(COOKIE);
    for kopf in neu {
        headers.append(COOKIE, kopf);
    }
}

/// Die Cookies der Anfrage; ein unlesbares Paar fehlt, die übrigen bleiben.
pub fn jar(headers: &HeaderMap) -> CookieJar {
    if headers.get_all(COOKIE).iter().all(|k| k.to_str().is_ok()) {
        return CookieJar::from_headers(headers);
    }
    let mut nur_cookies = HeaderMap::new();
    for kopf in headers.get_all(COOKIE).iter().filter_map(gesaeubert) {
        nur_cookies.append(COOKIE, kopf);
    }
    CookieJar::from_headers(&nur_cookies)
}

/// Middleware: säubert die `Cookie`-Köpfe (s. Moduldoku). Liegt außerhalb von allem, was Cookies
/// liest (`app.rs`).
pub async fn schicht(mut req: Request, next: Next) -> Response {
    saeubern(req.headers_mut());
    next.run(req).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kopf(roh: &str) -> HeaderValue {
        HeaderValue::from_bytes(roh.as_bytes()).unwrap()
    }

    #[test]
    fn unlesbares_paar_verliert_nur_sich_selbst() {
        let roh = "a=1; zugeworfen=\u{2000}x; __Host-lifeline_sid=abc; b\u{00e4}=2; c=3";
        assert_eq!(
            lesbare_paare(roh.as_bytes()).collect::<Vec<_>>(),
            ["a=1", "__Host-lifeline_sid=abc", "c=3"]
        );
        let mut headers = HeaderMap::new();
        headers.append(COOKIE, kopf(roh));
        let jar = jar(&headers);
        assert_eq!(jar.get("__Host-lifeline_sid").unwrap().value(), "abc");
        assert_eq!(jar.get("a").unwrap().value(), "1");
        assert!(jar.get("zugeworfen").is_none());
    }

    #[test]
    fn name_wird_nicht_um_unicode_gekuerzt() {
        let mut headers = HeaderMap::new();
        headers.append(COOKIE, kopf("\u{2000}__Host-lifeline_sid=abc"));
        assert!(jar(&headers).get("__Host-lifeline_sid").is_none());
        saeubern(&mut headers);
        assert!(headers.get(COOKIE).is_none());
    }

    #[test]
    fn steuerzeichen_gelten_als_unlesbar() {
        let roh = b"a=1; b=\x01; c=\xff; d=4";
        assert_eq!(lesbare_paare(roh).collect::<Vec<_>>(), ["a=1", "d=4"]);
    }

    #[test]
    fn lesbarer_kopf_bleibt_wie_er_ist() {
        let mut headers = HeaderMap::new();
        headers.append(COOKIE, kopf("a=1;b=2"));
        headers.append(COOKIE, kopf("c=%20"));
        let vorher = headers.clone();
        saeubern(&mut headers);
        assert_eq!(headers, vorher);
        assert_eq!(jar(&headers).get("c").unwrap().value(), " ");
    }

    #[test]
    fn saeubern_ersetzt_jeden_kopf_einzeln() {
        let mut headers = HeaderMap::new();
        headers.append(COOKIE, kopf("a=1"));
        headers.append(COOKIE, kopf("x=\u{3000}; b=2"));
        headers.append(COOKIE, kopf("y=\u{00a0}"));
        saeubern(&mut headers);
        let werte: Vec<_> = headers
            .get_all(COOKIE)
            .iter()
            .map(|k| k.to_str().unwrap().to_string())
            .collect();
        assert_eq!(werte, ["a=1", "b=2"]);
    }
}
