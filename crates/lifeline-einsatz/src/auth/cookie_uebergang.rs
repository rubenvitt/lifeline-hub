//! Übergang des Sitzungs-Cookies auf `__Host-lifeline_sid` (LLH-2397, ADR-0180).
//!
//! Unter TLS setzt und liest der Server nur noch `__Host-lifeline_sid`
//! ([`session::session_cookie_name`]). Eine Sitzung von vor dem Update steckt im Browser, in der
//! Hülle oder auf einem gekoppelten Tablet aber noch unter `lifeline_sid`. Damit sie nicht endet,
//! nimmt diese Schicht sie unter TLS noch an, solange `session.alter_name_bis` in der Zukunft liegt
//! (Migration 0460 setzt es für den Bestand auf 30 Tage nach dem Update, neue Sitzungen haben NULL):
//!
//! 1. Sie hängt das Cookie unter dem neuen Namen an die Anfrage an. Jeder Leser dahinter kennt
//!    unter TLS nur den neuen Namen.
//! 2. An die Antwort hängt sie dieselbe Sitzung als `__Host-lifeline_sid` und das Löschen des
//!    alten Cookies, außer die Route setzt das Sitzungs-Cookie selbst (Anmelden, Abmelden).
//! 3. Beim ersten Mal rückt die Frist auf [`FENSTER_SEKUNDEN`] heran: die Anfragen, die eine Seite
//!    gleichzeitig mit dem alten Cookie losgeschickt hat, gehen noch durch. Danach zählt für diese
//!    Sitzung nur der neue Name, ein zugeworfenes altes Cookie ist wirkungslos.
//!
//! Eine neue Sitzung hat keine Frist; ihr altes Cookie unter TLS gilt wie keins.

use crate::app_zustand::AppState;
use crate::auth::session::{self, hash_token, SESSION_COOKIE, SESSION_COOKIE_TLS};
use axum::extract::{Request, State};
use axum::http::header::{COOKIE, SET_COOKIE};
use axum::http::HeaderValue;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum_extra::extract::cookie::Cookie;
use sqlx::SqlitePool;

/// Wie lange eine Sitzung nach dem ersten Umschreiben noch unter dem alten Namen kommen darf:
/// Zeit für die Anfragen, die beim Laden einer Seite gleichzeitig unterwegs sind.
pub const FENSTER_SEKUNDEN: i64 = 120;

/// Was eine Sitzung im Übergang für das neue Cookie braucht.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lebensdauer {
    /// Personensitzung: Restlaufzeit bis zur Höchstdauer, in Sekunden.
    Person(i64),
    /// Gerätesitzung (Gerät, Helfer): wie beim Koppeln.
    Geraet,
}

/// Middleware, s. Moduldoku. Ohne TLS, mit neuem Cookie oder ohne altes Cookie läuft die Anfrage
/// unverändert durch.
pub async fn cookie_uebergang(
    State(state): State<AppState>,
    mut req: Request,
    next: Next,
) -> Response {
    let secure = session::cookie_secure() || session::weitergeleitet_als_https(req.headers());
    if !secure {
        return next.run(req).await;
    }
    let jar = crate::auth::cookie_kopf::jar(req.headers());
    if jar.get(SESSION_COOKIE_TLS).is_some() {
        return next.run(req).await;
    }
    let Some(token) = jar.get(SESSION_COOKIE).map(|c| c.value().to_string()) else {
        return next.run(req).await;
    };
    let lebensdauer = match annehmen(&state.pool, &token).await {
        Ok(Some(l)) => l,
        Ok(None) => return next.run(req).await,
        Err(e) => return crate::error::AppError::from(e).into_response(),
    };
    // Der Token ist 64 Hex-Zeichen (`session::neuer_token`); ein anderer Wert fände keine Sitzung.
    let Ok(kopf) = HeaderValue::from_str(&format!("{SESSION_COOKIE_TLS}={token}")) else {
        return next.run(req).await;
    };
    req.headers_mut().append(COOKIE, kopf);

    let mut antwort = next.run(req).await;
    if setzt_sitzungs_cookie(&antwort) {
        return antwort;
    }
    let neu = match lebensdauer {
        Lebensdauer::Person(sekunden) => crate::auth::sitzung_cookie::session_cookie_fuer(
            token,
            true,
            time::Duration::seconds(sekunden.max(0)),
        ),
        Lebensdauer::Geraet => crate::auth::sitzung_cookie::geraet_session_cookie(token, true),
    };
    let mut alt = Cookie::build((SESSION_COOKIE, "")).path("/").build();
    alt.make_removal();
    for c in [neu, alt] {
        if let Ok(wert) = HeaderValue::from_str(&c.encoded().to_string()) {
            antwort.headers_mut().append(SET_COOKIE, wert);
        }
    }
    antwort
}

/// Ob die Route das Sitzungs-Cookie selbst setzt oder räumt; dann gilt ihr Wort.
fn setzt_sitzungs_cookie(antwort: &Response) -> bool {
    antwort.headers().get_all(SET_COOKIE).iter().any(|v| {
        v.to_str().is_ok_and(|s| {
            s.starts_with(&format!("{SESSION_COOKIE_TLS}="))
                || s.starts_with(&format!("{SESSION_COOKIE}="))
        })
    })
}

/// Nimmt eine Sitzung unter dem alten Namen an, wenn ihre Frist noch läuft, und rückt die Frist
/// beim ersten Mal auf [`FENSTER_SEKUNDEN`] heran. `None`: unbekannt, abgelaufen oder neu.
pub async fn annehmen(pool: &SqlitePool, token: &str) -> Result<Option<Lebensdauer>, sqlx::Error> {
    let hash = hash_token(token);
    let fenster = format!("+{FENSTER_SEKUNDEN} seconds");
    let zeile: Option<(Option<i64>, i64, bool)> = sqlx::query_as(
        "SELECT kopplung_id, \
                CAST((julianday(COALESCE(hoechstens_bis, expires_at)) - julianday('now')) \
                     * 86400 AS INTEGER), \
                alter_name_bis > datetime('now', ?2) \
         FROM session \
         WHERE token_hash = ?1 AND alter_name_bis > datetime('now') \
           AND expires_at > datetime('now')",
    )
    .bind(&hash)
    .bind(&fenster)
    .fetch_optional(pool)
    .await?;
    let Some((kopplung_id, rest, erstmals)) = zeile else {
        return Ok(None);
    };
    if erstmals {
        sqlx::query(
            "UPDATE session SET alter_name_bis = datetime('now', ?2) \
             WHERE token_hash = ?1 AND alter_name_bis > datetime('now', ?2)",
        )
        .bind(&hash)
        .bind(&fenster)
        .execute(pool)
        .await?;
    }
    Ok(Some(match kopplung_id {
        Some(_) => Lebensdauer::Geraet,
        None => Lebensdauer::Person(rest),
    }))
}
