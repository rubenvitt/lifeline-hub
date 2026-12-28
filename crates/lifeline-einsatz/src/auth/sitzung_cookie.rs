//! Sitzungs-Cookies (LLH-2322, LLH-2397, LLH-2698): für die Anmelde-Routen und den Übergang alter
//! Cookies (`auth::cookie_uebergang`).

use crate::auth::session::{self};
use axum_extra::extract::cookie::{Cookie, SameSite};

/// Baut das Session-Cookie; `Secure` folgt dem Transport (`SichererTransport`, LFH-603). Pur, damit beide Zweige ohne den
/// prozessweiten OnceLock testbar sind.
///
/// Persistent mit `Max-Age` = Höchstdauer der Sitzung (LFH-779, LLH-2322): ohne Ablaufangabe
/// verwerfen Webviews (Tauri-Hülle) und Browser das Cookie beim Prozessende, und nach jedem
/// Neustart stünde der Login da. Das Cookie wird beim Gleiten nicht erneuert und hält deshalb bis
/// zur Höchstdauer; endet die Sitzung früher (Leerlauf, Abmelden, Konto sperren, Passwortwechsel),
/// läuft es in eine 401.
pub fn session_cookie(token: String, secure: bool) -> Cookie<'static> {
    session_cookie_fuer(
        token,
        secure,
        time::Duration::days(session::HOECHSTDAUER_TAGE),
    )
}

/// Lebensdauer des Cookies einer gekoppelten Gerätesitzung (Gerät, Helfer, LLH-2322): sie gleitet
/// nicht und hängt an der Kopplung, ihr Cookie bleibt deshalb bei sieben Tagen wie vorher.
pub const GERAET_COOKIE_TAGE: i64 = 7;

/// Wie [`session_cookie`], für eine gekoppelte Gerätesitzung ([`GERAET_COOKIE_TAGE`]).
pub fn geraet_session_cookie(token: String, secure: bool) -> Cookie<'static> {
    session_cookie_fuer(token, secure, time::Duration::days(GERAET_COOKIE_TAGE))
}

/// Wie [`session_cookie`], aber mit der Restlaufzeit bis zur geerbten Höchstdauer (Anmeldung im
/// Systembrowser, LLH-2176, LLH-2322): das Cookie lebt nie länger als die Sitzung dahinter.
///
/// Der Name folgt dem Transport ([`session::session_cookie_name`], LLH-2397): unter TLS
/// `__Host-lifeline_sid`, das `Secure`, `Path=/` und kein `Domain` verlangt, wie hier gesetzt.
pub fn session_cookie_fuer(
    token: String,
    secure: bool,
    max_age: time::Duration,
) -> Cookie<'static> {
    Cookie::build((session::session_cookie_name(secure), token))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(secure)
        .path("/")
        .max_age(max_age)
        .build()
}
