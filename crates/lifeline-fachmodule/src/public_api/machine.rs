//! Anmeldung eines Fremdsystems an der öffentlichen API (LLH-1652, ADR-0193, Spec
//! `maschinenzugang`, design.md D3, D8): der Extractor [`MachineClient`].
//!
//! Jede Anfrage trägt `Authorization: Machine <jws>` (Profil `signatur::MACHINE`). Geprüft wird
//! vor dem Handler, in dieser Reihenfolge: Sperre der Quelle, Kopf, Zugang, Body, Signatur und
//! Bindung, Zustand, Drosselung, Wiederholung, Scope. Jede gescheiterte Anmeldung antwortet 401
//! ohne Grund; der Grund steht am Zugang (Seite „Anbindungen“), sofern der Zugang bekannt ist.

use super::drossel;
use super::error::{ApiError, ErrorCode};
use super::scope::{AblehnungGrund, Scope, ZugangZustand};
use super::zugang::{self, Zugang};
use crate::app_zustand::AppState;
use crate::auth::rate_limit;
use crate::extract::PeerIp;
use crate::instanz::identitaet::{self, Identitaet};
use crate::instanz::signatur::{self, MachineAblehnung, MachineAnfrage, MACHINE, UHR_TOLERANZ_S};
use crate::log_drossel::SammelzeileJe;
use axum::body::Bytes;
use axum::extract::{FromRequest, FromRequestParts, MatchedPath, Request};
use axum::http::header::AUTHORIZATION;
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use chrono::{TimeZone, Utc};
use serde::Serialize;

/// Was eine Route an Rechten verlangt. Jede Route mit [`MachineClient`] trägt genau eine davon als
/// Request-Extension (per `.layer(Extension(…))` am `routes!`); fehlt sie, lehnt der Extractor mit
/// 500 ab statt die Route offen zu lassen (design.md D8, fail closed).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScopeAnforderung {
    /// Jeder angemeldete Zugang (etwa `GET /api/v1/me`).
    Keine,
    Scope(Scope),
}

/// Ein angemeldetes Fremdsystem.
#[derive(Debug)]
pub struct MachineClient {
    pub zugang: Zugang,
    pub claims: MachineAnfrage,
    pub body: Bytes,
    /// Serverzeit minus `iat` der Anfrage in Sekunden: positiv, wenn die Uhr des Fremdsystems
    /// nachgeht.
    pub clock_offset_s: i64,
    identitaet: Identitaet,
    /// Mit einem hybriden Zugangsschlüssel angemeldet: die Antwort geht hybrid signiert hinaus
    /// (LLH-2654).
    hybrid: bool,
}

impl MachineClient {
    /// JSON-Antwort mit Antwortsignatur im Kopf `Lifeline-Signature` (design.md D3): an diesen
    /// Zugang gerichtet und über `req` an die `jti` der Anfrage gebunden.
    pub fn antwort<T: Serialize>(&self, status: StatusCode, wert: &T) -> Response {
        let body = serde_json::to_vec(wert).expect("Antwort ist serialisierbar");
        let signatur = signatur::sign_machine_antwort(
            &self.identitaet,
            &self.zugang.id,
            &self.claims.jti,
            status.as_u16(),
            &body,
            Utc::now().timestamp(),
            self.hybrid,
        );
        let mut resp = (
            status,
            [(axum::http::header::CONTENT_TYPE, "application/json")],
            body,
        )
            .into_response();
        if let Ok(wert) = HeaderValue::from_str(&signatur) {
            resp.headers_mut().insert(MACHINE.antwort_kopf, wert);
        }
        resp
    }
}

/// Höchstlänge einer `jti`; sie landet in `maschine_jti`.
pub const JTI_MAX: usize = 64;

/// Liest den `kid` aus dem Kopf eines Tokens, ohne `alg` und `typ` zu prüfen. Nur, um einem
/// bekannten Zugang den Grund einer Ablehnung zuzuordnen; geprüft wird damit nichts.
fn kid_ohne_pruefung(token: &str) -> Option<String> {
    let teil = token.split('.').next()?;
    if teil.len() > 1024 {
        return None;
    }
    let bytes = crate::instanz::basis32::parse_b64(teil)?;
    let wert: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    wert.get("kid")?.as_str().map(str::to_string)
}

fn unauthorized() -> Response {
    ApiError::new(ErrorCode::Unauthorized, "Anmeldung fehlgeschlagen").into_response()
}

/// Ist die Quelle auf den Maschinenwegen gesperrt ([`rate_limit::maschine`])? Für die Signatur
/// hier und den Einwurf. Die Logzeile ist eine Sammelzeile über alle Quellen beider Wege
/// (LLH-2320): höchstens eine je Minute, mit der Zahl der seither abgewiesenen Anfragen und der
/// gerade gesperrten Quellen. Mit einer Zeile je Quelle schriebe ein Fremder mit vielen Adressen
/// (ein IPv6-/48) je Adresse eine.
pub(crate) fn quelle_gesperrt(peer_ip: Option<std::net::IpAddr>) -> bool {
    static GESPERRT: crate::log_drossel::Sammelzeile = crate::log_drossel::Sammelzeile::neu();
    quelle_gesperrt_mit(peer_ip, &GESPERRT)
}

/// [`quelle_gesperrt`] mit übergebener Drossel, damit ein Test seine eigene Zeile sieht.
fn quelle_gesperrt_mit(
    peer_ip: Option<std::net::IpAddr>,
    drossel: &crate::log_drossel::Sammelzeile,
) -> bool {
    let Some(ip) = peer_ip else {
        return false;
    };
    if !rate_limit::maschine::ist_gesperrt(ip) {
        return false;
    }
    if let Some(rate_limit::SperrMeldung {
        anzahl,
        seit_s,
        quellen,
    }) = rate_limit::maschine::sperre_melden(drossel)
    {
        tracing::warn!(
            peer_ip = %ip,
            anzahl,
            seit_s,
            quellen,
            "Maschinenweg für gesperrte Quelle abgewiesen, Sammelzeile"
        );
    }
    true
}

fn rate_limited(retry_after_s: u64) -> Response {
    ApiError::rate_limited(retry_after_s).into_response()
}

fn intern(e: impl std::fmt::Display) -> Response {
    tracing::error!("Maschinenzugang: {e}");
    ApiError::from_code(ErrorCode::InternalError).into_response()
}

/// Zeilen „Anfrage eines Fremdsystems abgelehnt“, je Zugang (LLH-2192, API-03). Die Kennung
/// eines Zugangs ist kein Geheimnis (`kid`); wer sie kennt, löst mit beliebigem Token eine
/// Ablehnung je Anfrage aus. Der Schlüssel ist die Kennung eines angelegten Zugangs, also nicht
/// frei wählbar.
static ABGELEHNT: SammelzeileJe = SammelzeileJe::neu();

/// Zählt eine Ablehnung des Zugangs und schreibt die Zeile, wenn sie fällig ist; der Grund ist
/// der der fälligen Anfrage. `true`, wenn geschrieben.
fn ablehnung_melden(drossel: &SammelzeileJe, zugang_id: &str, grund: AblehnungGrund) -> bool {
    let Some(faellig) = drossel.zaehlen(zugang_id) else {
        return false;
    };
    tracing::info!(
        zugang = %zugang_id,
        grund = grund.as_str(),
        anzahl = faellig.anzahl,
        seit_s = faellig.seit_s,
        "Anfrage eines Fremdsystems abgelehnt (Sammelzeile, höchstens eine je Minute und Zugang)"
    );
    true
}

/// Lehnt eine Anfrage eines bekannten Zugangs ab und hält den Grund am Zugang fest.
///
/// Bewusst keine Drossel je Quelle (LLH-2192): Das Festhalten hat schon einen Vorrat je Zugang
/// (`zugang::ablehnung_festhalten`), die übrige Arbeit ist eine Signaturprüfung, und eine Sperre
/// je Quelle träfe hinter einer NAT-Adresse alle Fremdsysteme einer Wache, sobald eines mit
/// falscher Uhr anfragt (Modulkopf von `auth::rate_limit::maschine`).
async fn ablehnen(
    state: &AppState,
    zugang: &Zugang,
    grund: AblehnungGrund,
    abweichung_s: Option<i64>,
) -> Response {
    ablehnung_melden(&ABGELEHNT, &zugang.id, grund);
    if let Err(e) = zugang::ablehnung_festhalten(
        &state.pool,
        &zugang.id,
        grund,
        abweichung_s,
        &crate::zeit::jetzt(),
    )
    .await
    {
        tracing::warn!("Ablehnungsgrund nicht gespeichert: {e}");
    }
    unauthorized()
}

/// Prüft das Token gegen den bereitstehenden neuen Schlüssel, dann gegen den gebundenen. Liefert
/// die Claims, falls der neue Schlüssel gilt, ihn zum Übernehmen, und ob der geltende Schlüssel
/// hybrid ist. Ein hybrider Schlüssel nimmt nur `EdDSA+ML-DSA-65`, ein reiner Ed25519-Schlüssel
/// nur `EdDSA` (ADR-0193, [`zugang::pruefschluessel`]).
fn verify_mit_schluesseln(
    zugang: &Zugang,
    token: &str,
    eigene: &str,
    methode: &str,
    pfad: &str,
    body: &[u8],
    jetzt: i64,
) -> Result<(MachineAnfrage, Option<String>, bool), MachineAblehnung> {
    let mut letzter = MachineAblehnung {
        fehler: signatur::SignaturError::Signatur,
        abweichung_s: None,
    };
    let kandidaten = [
        (zugang.schluessel_neu.as_deref(), true),
        (zugang.schluessel.as_deref(), false),
    ];
    for (schluessel, ist_neu) in kandidaten {
        let Some(text) = schluessel else { continue };
        let Some(key) = zugang::pruefschluessel(text) else {
            continue;
        };
        match signatur::verify_machine_anfrage(
            token, &key, &zugang.id, eigene, methode, pfad, body, jetzt,
        ) {
            Ok(c) => {
                let hybrid = zugang::is_hybrid_schluessel(text);
                return Ok((c, ist_neu.then(|| text.to_string()), hybrid));
            }
            // Ein Fehler hinter der Signatur ist aussagekräftiger als „Signatur“ eines anderen
            // Schlüssels: er behält Vorrang.
            Err(a) if a.fehler != signatur::SignaturError::Signatur => letzter = a,
            Err(a) if letzter.fehler == signatur::SignaturError::Signatur => letzter = a,
            Err(_) => {}
        }
    }
    Err(letzter)
}

impl FromRequest<AppState> for MachineClient {
    type Rejection = Response;

    async fn from_request(req: Request, state: &AppState) -> Result<Self, Self::Rejection> {
        let (mut parts, body) = req.into_parts();
        let PeerIp(peer_ip) = match PeerIp::from_request_parts(&mut parts, state).await {
            Ok(p) => p,
            Err(never) => match never {},
        };

        // 1. Quelle gesperrt (Zähler für Maschinen, nie die Anmeldesperre).
        if quelle_gesperrt(peer_ip) {
            return Err(rate_limited(60));
        }

        // 2. Kopf und Token.
        let Some(token) = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix(MACHINE.schema))
            .and_then(|v| v.strip_prefix(' '))
            .map(str::to_string)
        else {
            return Err(unauthorized());
        };
        // Bei falschem `alg` oder `typ` den `kid` trotzdem lesen: ein bekannter Zugang bekommt
        // dann seinen Grund („form“), ein unbekannter zählt wie jeder unbekannte.
        let (kid, kopf_gilt) = match signatur::parse_kopf(&token, MACHINE.typ_anfrage) {
            Ok(kopf) => (kopf.kid, true),
            Err(_) => match kid_ohne_pruefung(&token) {
                Some(kid) => (kid, false),
                None => return Err(unauthorized()),
            },
        };

        // 3. Zugang.
        let geladen = {
            let mut conn = state.pool.acquire().await.map_err(intern)?;
            zugang::laden(&mut conn, &kid).await.map_err(intern)?
        };
        let Some(zugang) = geladen else {
            if let Some(ip) = peer_ip {
                rate_limit::maschine::fehlversuch(ip);
            }
            tracing::debug!(kid = %kid, "Anfrage mit unbekanntem Maschinenzugang");
            return Err(unauthorized());
        };
        if !kopf_gilt {
            return Err(ablehnen(state, &zugang, AblehnungGrund::Form, None).await);
        }

        // 4. Body, höchstens bis zur Grenze der öffentlichen API.
        let body = axum::body::to_bytes(body, crate::app_zustand::PUBLIC_API_BODY_MAX)
            .await
            .map_err(|_| ApiError::from_code(ErrorCode::PayloadTooLarge).into_response())?;

        // 5. Signatur und Bindung an Instanz, Methode, Pfad, Body und Zeit.
        let identitaet = identitaet::load_or_create(&state.pool)
            .await
            .map_err(intern)?;
        let pfad = parts
            .uri
            .path_and_query()
            .map(|p| p.as_str())
            .unwrap_or_else(|| parts.uri.path())
            .to_string();
        let jetzt = Utc::now().timestamp();
        let (claims, neuer_schluessel, hybrid) = match verify_mit_schluesseln(
            &zugang,
            &token,
            &identitaet.kennung,
            parts.method.as_str(),
            &pfad,
            &body,
            jetzt,
        ) {
            Ok(x) => x,
            Err(a) => {
                let grund = if zugang.schluessel.is_none() && zugang.schluessel_neu.is_none() {
                    AblehnungGrund::KeinSchluessel
                } else {
                    AblehnungGrund::aus_signatur(&a.fehler)
                };
                return Err(ablehnen(state, &zugang, grund, a.abweichung_s).await);
            }
        };

        // Die `jti` wird gespeichert: höchstens 64 Zeichen (Referenz-Clients: 22).
        if claims.jti.is_empty() || claims.jti.len() > JTI_MAX {
            return Err(ablehnen(state, &zugang, AblehnungGrund::Form, None).await);
        }

        // 6. Zustand: aktiv, nicht abgelaufen, Org nicht meldend gekoppelt.
        let jetzt_text = crate::zeit::jetzt();
        if zugang.zustand == ZugangZustand::Widerrufen {
            return Err(ablehnen(state, &zugang, AblehnungGrund::Widerrufen, None).await);
        }
        if zugang.is_abgelaufen(&jetzt_text) {
            return Err(ablehnen(state, &zugang, AblehnungGrund::Abgelaufen, None).await);
        }
        let hub = {
            let mut conn = state.pool.acquire().await.map_err(intern)?;
            zugang::hub_fuer_org(&mut conn, zugang.org_id)
                .await
                .map_err(intern)?
        };
        // Ausnahme: ein reiner Meldungszugang (`meldungen:write`) reicht Texte als Vorschläge ein,
        // auch an einer gekoppelten Instanz.
        if hub.is_some() && !super::scope::is_nur_meldungen(&zugang.scopes) {
            return Err(ablehnen(state, &zugang, AblehnungGrund::InstanzGekoppelt, None).await);
        }

        // 7. Drosselung je Zugang, vor dem Wiederholschutz: eine gedrosselte Anfrage verbraucht
        // ihre `jti` nicht.
        if let Err(warten) = drossel::try_take(&zugang.id) {
            return Err(rate_limited(drossel::retry_after_s(warten)));
        }

        // 8. Wiederholung.
        let Some(bis) = Utc
            .timestamp_opt(claims.exp.saturating_add(UHR_TOLERANZ_S), 0)
            .single()
            .map(crate::zeit::formatiere_utc)
        else {
            return Err(ablehnen(state, &zugang, AblehnungGrund::Uhr, None).await);
        };
        if !zugang::remember_jti(&state.pool, &zugang.id, &claims.jti, &bis)
            .await
            .map_err(intern)?
        {
            return Err(ablehnen(state, &zugang, AblehnungGrund::Wiederholung, None).await);
        }
        if let Some(neu) = neuer_schluessel {
            zugang::schluessel_neu_uebernehmen(&state.pool, &zugang.id, &neu)
                .await
                .map_err(intern)?;
        }

        // 9. Scope der Route; ohne Angabe fail closed.
        match parts.extensions.get::<ScopeAnforderung>().copied() {
            None => {
                return Err(intern(format!(
                    "Route ohne Scope-Angabe: {}",
                    parts.uri.path()
                )))
            }
            Some(ScopeAnforderung::Scope(s)) if !zugang.has_scope(s) => {
                return Err(ApiError::new(
                    ErrorCode::MissingScope,
                    format!("Dem Zugang fehlt das Recht „{}“.", s.as_str()),
                )
                .into_response());
            }
            Some(_) => {}
        }

        // 10. Abruf zählen (Routen-Vorlage, nie der konkrete Pfad).
        let route = parts
            .extensions
            .get::<MatchedPath>()
            .map(|m| m.as_str().to_string())
            .unwrap_or_else(|| parts.uri.path().to_string());
        if let Err(e) = zugang::abruf_zaehlen(&state.pool, &zugang.id, &route, &jetzt_text).await {
            tracing::warn!("Abruf eines Maschinenzugangs nicht gezählt: {e}");
        }

        Ok(MachineClient {
            clock_offset_s: jetzt.saturating_sub(claims.iat),
            zugang,
            claims,
            body,
            identitaet,
            hybrid,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Akzeptanzkriterium LLH-2320: 100 gesperrte Quellen (je ein IPv6-/64), die in derselben
    /// Minute je zehnmal anfragen, schreiben auf den Maschinenwegen genau eine WARN-Zeile mit der
    /// Zahl der gesperrten Quellen. Mutationsprobe: mit einer Zeile je Quelle stehen 100 da.
    #[test]
    fn gesperrte_quellen_schreiben_eine_sammelzeile() {
        let quellen: Vec<std::net::IpAddr> = (0..100u128)
            .map(|n| std::net::Ipv6Addr::from(0x2001_0db8_2322_u128 << 80 | n << 64 | 7).into())
            .collect();
        for ip in &quellen {
            for _ in 0..rate_limit::MAX_FEHLVERSUCHE {
                rate_limit::maschine::fehlversuch(*ip);
            }
        }

        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let drossel = crate::log_drossel::Sammelzeile::neu();
        for _ in 0..10 {
            for ip in &quellen {
                assert!(quelle_gesperrt_mit(Some(*ip), &drossel));
            }
        }
        assert!(!quelle_gesperrt_mit(
            Some("192.0.2.98".parse().unwrap()),
            &drossel
        ));
        assert!(!quelle_gesperrt_mit(None, &drossel));

        let log = puffer.text();
        let zeilen: Vec<&str> = log
            .lines()
            .filter(|z| z.contains("Maschinenweg für gesperrte Quelle abgewiesen"))
            .collect();
        assert_eq!(zeilen.len(), 1, "{log}");
        assert!(zeilen[0].contains("WARN"), "{log}");
        assert_eq!(crate::test_log::feld(zeilen[0], "anzahl"), Some(1), "{log}");
        // Andere Tests dürfen parallel weitere Quellen in derselben Tabelle sperren.
        let quellen_feld = crate::test_log::feld(zeilen[0], "quellen");
        assert!(quellen_feld.is_some_and(|n| n >= 100), "{log}");
    }

    fn zeilen(log: &str) -> Vec<&str> {
        log.lines()
            .filter(|z| z.contains("Anfrage eines Fremdsystems abgelehnt"))
            .collect()
    }

    /// Akzeptanzkriterium LLH-2192 (API-03): abgelehnte Anfragen eines bekannten Zugangs
    /// erscheinen als Sammelzeile je Zugang; ein lauter Zugang verdeckt keinen leisen.
    /// Mutationsprobe: ohne Drossel 100 Zeilen für `zugang-a`.
    #[test]
    fn ablehnungen_sind_eine_sammelzeile_je_zugang() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let drossel = SammelzeileJe::neu();
        for _ in 0..100 {
            ablehnung_melden(&drossel, "zugang-a", AblehnungGrund::Signatur);
        }
        ablehnung_melden(&drossel, "zugang-b", AblehnungGrund::Widerrufen);

        let log = puffer.text();
        let zeilen = zeilen(&log);
        assert_eq!(zeilen.len(), 2, "{log}");
        assert!(zeilen[0].contains("zugang-a") && zeilen[0].contains("signatur"));
        assert!(zeilen[1].contains("zugang-b") && zeilen[1].contains("widerrufen"));
    }
}
