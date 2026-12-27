use crate::app::AppState;
use crate::auth::geraet_bezeichnung::GeraetAngabe;
use crate::auth::provider::Anmeldeweg;
use crate::auth::session::{self, AktuelleSitzung, CurrentUser, SichererTransport, SitzungKennung};
use crate::auth::Benutzer;
use crate::error::AppError;
use crate::extract::PfadParam;
use crate::extract::{JsonBody, PeerIp};
use axum::extract::{Query, State};
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::Redirect;
use axum::Json;
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use openidconnect::core::{CoreAuthPrompt, CoreAuthenticationFlow};
use openidconnect::{CsrfToken, Nonce, PkceCodeChallenge, Scope, TokenResponse};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use utoipa::ToSchema;
use webauthn_rs::prelude::{
    CreationChallengeResponse, PublicKeyCredential, RegisterPublicKeyCredential,
    RequestChallengeResponse, WebauthnError,
};

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub benutzername: String,
    pub passwort: String,
}

/// Baut das Session-Cookie; `Secure` folgt dem Transport (`SichererTransport`, LFH-603). Pur, damit beide Zweige ohne den
/// prozessweiten OnceLock testbar sind.
///
/// Persistent mit `Max-Age` = Höchstdauer der Sitzung (LFH-779, LLH-2322): ohne Ablaufangabe
/// verwerfen Webviews (Tauri-Hülle) und Browser das Cookie beim Prozessende, und nach jedem
/// Neustart stünde der Login da. Das Cookie wird beim Gleiten nicht erneuert und hält deshalb bis
/// zur Höchstdauer; endet die Sitzung früher (Leerlauf, Abmelden, Konto sperren, Passwortwechsel),
/// läuft es in eine 401.
pub(crate) fn session_cookie(token: String, secure: bool) -> Cookie<'static> {
    session_cookie_fuer(
        token,
        secure,
        time::Duration::days(session::HOECHSTDAUER_TAGE),
    )
}

/// Lebensdauer des Cookies einer gekoppelten Gerätesitzung (Gerät, Helfer, LLH-2322): sie gleitet
/// nicht und hängt an der Kopplung, ihr Cookie bleibt deshalb bei sieben Tagen wie vorher.
const GERAET_COOKIE_TAGE: i64 = 7;

/// Wie [`session_cookie`], für eine gekoppelte Gerätesitzung ([`GERAET_COOKIE_TAGE`]).
pub(crate) fn geraet_session_cookie(token: String, secure: bool) -> Cookie<'static> {
    session_cookie_fuer(token, secure, time::Duration::days(GERAET_COOKIE_TAGE))
}

/// Ersetzt beim Abschluss einer Anmeldung das Sitzungs-Cookie (LLH-2322, D10): gehört die
/// Sitzung im alten Cookie derselben Person, endet sie, statt neben der neuen stehen zu bleiben;
/// die Sitzung einer anderen Person bleibt. Danach das neue Cookie mit [`session_cookie`].
async fn replace_sitzung_cookie(
    state: &AppState,
    jar: CookieJar,
    benutzer_id: i64,
    token: String,
    secure: bool,
) -> Result<CookieJar, AppError> {
    if let Some(alt) = session::sitzungs_token(&jar, secure) {
        let beendet = session::loeschen_wenn_von(&state.pool, alt, benutzer_id).await?;
        state.live.melde_sitzung_ende(beendet);
    }
    Ok(jar.add(session_cookie(token, secure)))
}

/// Wie [`session_cookie`], aber mit der Restlaufzeit bis zur geerbten Höchstdauer (Anmeldung im
/// Systembrowser, LLH-2176, LLH-2322): das Cookie lebt nie länger als die Sitzung dahinter.
///
/// Der Name folgt dem Transport ([`session::session_cookie_name`], LLH-2397): unter TLS
/// `__Host-lifeline_sid`, das `Secure`, `Path=/` und kein `Domain` verlangt, wie hier gesetzt.
pub(crate) fn session_cookie_fuer(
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

/// Cookie für den Pending-MFA-Key. Trägt nur den Schlüssel in `auth::totp::state`, nie die
/// `benutzer_id`; auf `/api/auth` beschränkt.
const MFA_PENDING_COOKIE: &str = "mfa_pending";

/// Baut das Pending-MFA-Cookie (HttpOnly, Lax, `secure` nach Transport, Pfad `/api/auth`).
fn mfa_pending_cookie(key: String, secure: bool) -> Cookie<'static> {
    Cookie::build((MFA_PENDING_COOKIE, key))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(secure)
        .path("/api/auth")
        .build()
}

/// Cookie für den Zwischenschritt nach einem Login mit Einmalpasswort (LFH-1121). Trägt nur den
/// Schlüssel in `auth::passwort_wechsel`, nie die `benutzer_id`; auf `/api/auth` beschränkt.
const PASSWORT_WECHSEL_COOKIE: &str = "passwort_wechsel";

/// Baut das Wechsel-Cookie (HttpOnly, Lax, `secure` nach Transport, Pfad `/api/auth`).
fn passwort_wechsel_cookie(key: String, secure: bool) -> Cookie<'static> {
    Cookie::build((PASSWORT_WECHSEL_COOKIE, key))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(secure)
        .path("/api/auth")
        .build()
}

/// Legt den Zwischenschritt „Neues Passwort festlegen“ für ein Konto unter Änderungszwang an
/// (LFH-1121, Design D1): keine Sitzung, nur das Wechsel-Cookie. Gerufen vom Passwort-Login und
/// nach bestandenem zweitem Faktor.
fn passwort_wechsel_beginnen(
    jar: CookieJar,
    benutzer: &Benutzer,
    nach_zweitfaktor: bool,
    secure: bool,
) -> Result<(CookieJar, Json<LoginAntwort>), AppError> {
    let key = session::neuer_token();
    crate::auth::passwort_wechsel::speichere(
        key.clone(),
        crate::auth::passwort_wechsel::Offen {
            benutzer_id: benutzer.id,
            passwort_hash: benutzer.passwort_hash.clone(),
            nach_zweitfaktor,
        },
    )
    .map_err(anmeldungen_voll)?;
    Ok((
        jar.add(passwort_wechsel_cookie(key, secure)),
        Json(LoginAntwort::PasswortWechselErforderlich {
            passwort_wechsel_erforderlich: true,
        }),
    ))
}

/// Abweisung eines Anmeldeabschlusses (TOTP, OIDC, Passkey; LFH-792). `benutzer` ist gesetzt,
/// sobald der Server die Identität selbst festgestellt hat (TOTP nach dem Passwortschritt, ein
/// deaktiviertes Konto nach geprüfter Signatur), nie aus einer bloßen Behauptung des Aufrufers.
struct Abgewiesen {
    fehler: AppError,
    /// `false`, wenn die Abweisung kein Anmeldeversuch war und deshalb keinen Eintrag schreibt:
    /// es lief keine Zeremonie (Cookie fehlt, State unbekannt oder verbraucht), oder der IdP war
    /// gestört. Sonst schriebe jede Anfrage ohne jeden Vorlauf eine Zeile, die 90 Tage bleibt.
    spur: bool,
    benutzer: Option<Benutzer>,
}

impl Abgewiesen {
    /// 401 eines Anmeldeversuchs ohne festgestellte Identität.
    fn anonym() -> Self {
        AppError::Unauthorized.into()
    }

    /// 401 eines Anmeldeversuchs für einen Benutzer, den der Server schon kennt.
    fn fuer(benutzer: Benutzer) -> Self {
        Self {
            fehler: AppError::Unauthorized,
            spur: true,
            benutzer: Some(benutzer),
        }
    }

    /// 401 ohne Audit-Eintrag (s. [`Abgewiesen::spur`]).
    fn ohne_spur() -> Self {
        Self {
            fehler: AppError::Unauthorized,
            spur: false,
            benutzer: None,
        }
    }
}

impl From<AppError> for Abgewiesen {
    fn from(fehler: AppError) -> Self {
        Self {
            fehler,
            spur: true,
            benutzer: None,
        }
    }
}

impl From<sqlx::Error> for Abgewiesen {
    fn from(fehler: sqlx::Error) -> Self {
        AppError::from(fehler).into()
    }
}

/// Schreibt genau einen Audit-Eintrag für den Abschluss einer Anmeldung (LFH-792): `login_ok`
/// bei Erfolg, `login_fehlgeschlagen` bei jedem 401 eines Anmeldeversuchs. Eine Abweisung ohne
/// laufende Zeremonie oder wegen eines gestörten IdP ([`Abgewiesen::ohne_spur`]) und jeder
/// andere Fehler (Provider aus, Datenbank) sind keine gescheiterten Anmeldeversuche und bleiben
/// ohne Eintrag.
///
/// Die Handler prüfen in einer inneren Funktion und rufen dies mit deren Ergebnis auf; so
/// hinterlässt jeder Rückweg der Prüfung eine Spur, auch einer, der später hinzukommt.
async fn audit_anmeldung(
    pool: &SqlitePool,
    provider: &str,
    peer_ip: Option<std::net::IpAddr>,
    ergebnis: Result<&Benutzer, &Abgewiesen>,
) {
    use crate::auth::audit::{schreibe, AuditEintrag, Ereignis};
    let (ereignis, benutzer) = match ergebnis {
        Ok(benutzer) => {
            tracing::info!(
                benutzer_id = benutzer.id,
                benutzername = %crate::auth::benutzername::fuer_protokoll(&benutzer.benutzername),
                peer_ip = ?peer_ip,
                provider,
                "Anmeldung erfolgreich"
            );
            (Ereignis::LoginOk, Some(benutzer))
        }
        Err(Abgewiesen {
            fehler: AppError::Unauthorized,
            spur: true,
            benutzer,
        }) => {
            tracing::warn!(
                benutzer_id = ?benutzer.as_ref().map(|b| b.id),
                peer_ip = ?peer_ip,
                provider,
                "Anmeldung fehlgeschlagen"
            );
            (Ereignis::LoginFehlgeschlagen, benutzer.as_ref())
        }
        Err(_) => return,
    };
    schreibe(
        pool,
        AuditEintrag {
            ereignis,
            benutzername: benutzer.map(|b| b.benutzername.as_str()),
            benutzer_id: benutzer.map(|b| b.id),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider,
        },
    )
    .await;
}

/// Antwort auf `POST /api/auth/login` und `POST /api/auth/totp/finish`. `#[serde(untagged)]`
/// serialisiert `Angemeldet` byte-identisch als nackte `BenutzerAnzeige`; nur ein TOTP-Nutzer
/// bekommt beim Login stattdessen `{"mfa_erforderlich":"totp"}`, ein Konto unter Änderungszwang
/// (LFH-1121) `{"passwort_wechsel_erforderlich":true}`, beide ohne Benutzer-Objekt und ohne
/// Session-Cookie. Nicht im Codegen registriert — die Frontend-Union ist handgepflegt.
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum LoginAntwort {
    Angemeldet(crate::auth::BenutzerAnzeige),
    MfaErforderlich { mfa_erforderlich: String },
    PasswortWechselErforderlich { passwort_wechsel_erforderlich: bool },
}

/// Wo eine gesperrte Quelle abgewiesen wird; bestimmt die Logzeile.
#[derive(Clone, Copy)]
enum GesperrterWeg {
    Anmeldung,
    Zweitfaktor,
}

/// 429 für eine gesperrte Quelle (`rate_limit`), mit gedrosselter Logzeile (LFH-925, LLH-2320):
/// höchstens eine je Weg und Minute über alle Quellen, mit der Zahl der seither abgewiesenen
/// Anfragen (`anzahl`) und der gerade gesperrten Quellen (`quellen`). Ohne Drossel schriebe jede
/// Anfrage einer gesperrten Quelle eine Zeile, und der Zweig ist für einen Fremden billig; mit
/// einer Drossel je Quelle schriebe jede seiner Quellen eine.
fn quelle_pruefen(peer_ip: Option<std::net::IpAddr>, weg: GesperrterWeg) -> Result<(), AppError> {
    quelle_pruefen_mit(peer_ip, weg, sperr_drossel(weg))
}

/// Die Sammelzeile des Wegs: je Weg eine eigene, sonst verschluckte die Zeile der Anmeldung die
/// des Zweitfaktors.
fn sperr_drossel(weg: GesperrterWeg) -> &'static crate::log_drossel::Sammelzeile {
    use crate::log_drossel::Sammelzeile;
    static ANMELDUNG: Sammelzeile = Sammelzeile::neu();
    static ZWEITFAKTOR: Sammelzeile = Sammelzeile::neu();
    match weg {
        GesperrterWeg::Anmeldung => &ANMELDUNG,
        GesperrterWeg::Zweitfaktor => &ZWEITFAKTOR,
    }
}

/// [`quelle_pruefen`] mit übergebener Drossel, damit ein Test seine eigene Zeile sieht.
fn quelle_pruefen_mit(
    peer_ip: Option<std::net::IpAddr>,
    weg: GesperrterWeg,
    drossel: &crate::log_drossel::Sammelzeile,
) -> Result<(), AppError> {
    use crate::auth::rate_limit::{ist_gesperrt, sperre_melden, SperrMeldung};
    let Some(ip) = peer_ip else {
        return Ok(());
    };
    if !ist_gesperrt(ip) {
        return Ok(());
    }
    if let Some(SperrMeldung {
        anzahl,
        seit_s,
        quellen,
    }) = sperre_melden(drossel)
    {
        match weg {
            GesperrterWeg::Anmeldung => tracing::warn!(
                peer_ip = %ip,
                anzahl,
                seit_s,
                quellen,
                "Anmeldeversuch abgewiesen: zu viele Fehlversuche aus dieser Quelle, Sammelzeile"
            ),
            GesperrterWeg::Zweitfaktor => tracing::warn!(
                peer_ip = %ip,
                anzahl,
                seit_s,
                quellen,
                "Zweitfaktor abgewiesen: zu viele Fehlversuche aus dieser Quelle, Sammelzeile"
            ),
        }
    }
    Err(AppError::TooManyRequests(
        "Zu viele fehlgeschlagene Anmeldeversuche. Bitte kurz warten.".to_string(),
    ))
}

/// POST /api/auth/login — prüft Anmeldedaten, legt Session an, setzt Cookie.
///
/// Ist der `passwort`-Provider in der Registry deaktiviert → 403. Heute hält der Aussperr-Guard
/// ihn aktiv, solange er der einzige admin-taugliche Provider ist; der Check sorgt dafür, dass
/// ein Deaktivieren serverseitig greift und nicht nur das Formular versteckt.
///
/// **Pending-State → Session:** nach erfolgreicher Passwortprüfung verzweigt der Handler auf
/// `totp_aktiviert` — **vor** `session::anlegen`. Ein TOTP-Nutzer bekommt keine Session, sondern
/// einen hochentropischen Pending-Key in `auth::totp::state` und ein HttpOnly-Cookie
/// `mfa_pending`. Der einzige Weg zur Session ist danach `/api/auth/totp/finish` mit gültigem
/// Zweitfaktor. Der Dev-Seed-Login nutzt denselben Handler und kann das nicht umgehen.
///
/// **Änderungszwang (LFH-1121):** steht das Konto unter `passwort_wechsel_pflicht`, gibt es nach
/// dem Passwort (und ggf. dem zweiten Faktor) ebenfalls keine Session, sondern den Zwischenschritt
/// [`passwort_festlegen`].
pub async fn login(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    GeraetAngabe(geraet): GeraetAngabe,
    jar: CookieJar,
    JsonBody(req): JsonBody<LoginRequest>,
) -> Result<(CookieJar, Json<LoginAntwort>), AppError> {
    // Erst der Name (LFH-921, LFH-981): Randleerzeichen fallen weg, ein überlanger Name endet hier
    // mit 400, bevor Sperre, Audit oder Log ihn sehen, und zählt nicht als Fehlversuch.
    let benutzername = crate::auth::benutzername::normalisiere(&req.benutzername)?;

    // Bremse vor jeder Passwort-Arbeit: ein gesperrter Aufrufer löst kein Hashing aus. Der Name
    // bleibt aus der Logzeile: sie entsteht bei Anfragen einer gesperrten Quelle.
    quelle_pruefen(peer_ip, GesperrterWeg::Anmeldung)?;

    let liste = crate::auth::provider::registry::liste(&state.pool).await?;
    let passwort_aktiv = liste
        .iter()
        .any(|p| p.id == crate::auth::provider::ID_PASSWORT && p.aktiviert);
    if !passwort_aktiv {
        return Err(AppError::Forbidden);
    }

    let benutzer = passwort_pruefen(
        &state.pool,
        peer_ip,
        benutzername,
        &req.passwort,
        &crate::auth::provider::password::Schranken::produktiv(),
    )
    .await?;
    // Passkey-Pflicht für Admins an einer Instanz, die Geheimnisse verteilt (LLH-1493, D7): nach
    // der Prüfung, damit nur wer das Passwort kennt den Grund erfährt; kein Fehlversuch.
    crate::instanz::stammdaten::geheimnis::check_passkey_pflicht(&state.pool, &benutzer).await?;

    let (totp_aktiviert, wechsel_pflicht): (bool, bool) = sqlx::query_as(
        "SELECT totp_aktiviert, passwort_wechsel_pflicht FROM benutzer WHERE id = ?",
    )
    .bind(benutzer.id)
    .fetch_one(&state.pool)
    .await?;

    if totp_aktiviert {
        // Keine Session, kein Session-Cookie (s. Doc oben). Kein Audit: angemeldet ist hier noch
        // niemand. Erfolg wie Fehlschlag des Zweitfaktors protokolliert `totp_finish` (LFH-792).
        //
        // Auch kein `rate_limit::erfolg` (LFH-791): angemeldet ist erst, wer den zweiten Faktor
        // besteht. Räumte schon das Passwort die Fehlversuche gegen dieses Konto, setzte jeder
        // Anlauf `login` → `totp/finish` den Zähler zurück, und der Code ließe sich ungebremst
        // raten. Geräumt wird in `totp_finish`.
        let key = session::neuer_token();
        crate::auth::totp::state::speichere(
            key.clone(),
            crate::auth::totp::state::Offen {
                benutzer_id: benutzer.id,
                passwort_hash: benutzer.passwort_hash.clone(),
            },
        )
        .map_err(anmeldungen_voll)?;
        let jar = jar.add(mfa_pending_cookie(key, secure));
        return Ok((
            jar,
            Json(LoginAntwort::MfaErforderlich {
                mfa_erforderlich: "totp".to_string(),
            }),
        ));
    }

    // Angemeldet; das räumt nur die Fehlversuche gegen dieses Konto (LFH-793). Auch vor dem
    // Zwischenschritt eines Einmalpassworts: danach gibt es kein ratbares Geheimnis mehr.
    if let Some(ip) = peer_ip {
        crate::auth::rate_limit::erfolg(ip, &benutzer.benutzername);
    }

    if wechsel_pflicht {
        // Keine Session und kein `login_ok` (LFH-1121): beides entsteht erst beim Festlegen.
        return passwort_wechsel_beginnen(jar, &benutzer, false, secure);
    }

    let token = session::anlegen(
        &state.pool,
        benutzer.id,
        geraet.as_deref(),
        Anmeldeweg::Passwort,
    )
    .await?;
    let jar = replace_sitzung_cookie(&state, jar, benutzer.id, token, secure).await?;
    tracing::info!(
        benutzer_id = benutzer.id,
        benutzername = %crate::auth::benutzername::fuer_protokoll(&benutzer.benutzername),
        peer_ip = ?peer_ip,
        "Anmeldung erfolgreich"
    );
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::LoginOk,
            benutzername: Some(&benutzer.benutzername),
            benutzer_id: Some(benutzer.id),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: crate::auth::provider::ID_PASSWORT,
        },
    )
    .await;
    let passkey_anzahl = crate::auth::webauthn::storage::anzahl(&state.pool, benutzer.id).await?;
    Ok((
        jar,
        Json(LoginAntwort::Angemeldet(
            benutzer.anzeige(totp_aktiviert, passkey_anzahl),
        )),
    ))
}

/// Der Passwortschritt von [`login`], mit injizierbaren Schranken für Tests.
///
/// **Nur ein 401 ist ein Fehlversuch** (LFH-921, Muster von [`passwort_aendern`]): er zählt für
/// die Sperre und schreibt `login_fehlgeschlagen`. Ein 503 aus Andrang oder KDF-Wartefrist geht
/// unverändert durch; zählte er, sperrte sich eine Anmeldewelle hinter einer NAT-IP genau in der
/// Lastspitze selbst aus, und das Audit sähe aus wie Brute-Force.
async fn passwort_pruefen(
    pool: &SqlitePool,
    peer_ip: Option<std::net::IpAddr>,
    benutzername: &str,
    passwort: &str,
    schranken: &crate::auth::provider::password::Schranken,
) -> Result<Benutzer, AppError> {
    match crate::auth::provider::password::anmelden_mit_schranken(
        pool,
        benutzername,
        passwort,
        schranken,
    )
    .await
    {
        Ok(b) => Ok(b),
        Err(AppError::Unauthorized) => {
            if let Some(ip) = peer_ip {
                crate::auth::rate_limit::fehlversuch(ip, Some(benutzername));
            }
            tracing::warn!(
                benutzername = ?crate::auth::benutzername::fuer_protokoll(benutzername),
                peer_ip = ?peer_ip,
                "Anmeldung fehlgeschlagen"
            );
            crate::auth::audit::schreibe(
                pool,
                crate::auth::audit::AuditEintrag {
                    ereignis: crate::auth::audit::Ereignis::LoginFehlgeschlagen,
                    // Der VERSUCHTE Name — er muss keinem Benutzer entsprechen.
                    benutzername: Some(benutzername),
                    benutzer_id: None,
                    peer_ip: peer_ip.map(|ip| ip.to_string()),
                    provider: crate::auth::provider::ID_PASSWORT,
                },
            )
            .await;
            Err(AppError::Unauthorized)
        }
        Err(e) => Err(e),
    }
}

/// POST /api/auth/logout — löscht die Session und entfernt das Cookie.
///
/// Nennt der Tab den Benutzer, den er anzeigt (`X-Erwarteter-Benutzer-Id`, LFH-387), und
/// gehört die noch gültige Sitzung inzwischen jemand anderem, antwortet der Logout 412 und
/// lässt Sitzung und Cookie stehen: ein veralteter Tab darf die Sitzung des neu angemeldeten
/// Benutzers nicht beenden. Eine tote Sitzung räumt der Logout wie bisher.
pub async fn logout(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    headers: HeaderMap,
    jar: CookieJar,
) -> Result<(CookieJar, StatusCode), AppError> {
    if let Some(token) = session::sitzungs_token(&jar, secure) {
        if let Ok((inhaber, geraet, kennung)) = session::sitzung_aus_token(&state.pool, token).await
        {
            session::pruefe_erwarteten_benutzer(&Method::POST, &headers, inhaber.id)?;
            // Nachgeholte Abmeldung (LLH-1535): nur die Sitzung, die der Tab gesehen hat.
            session::pruefe_erwartete_sitzung(&headers, kennung.as_ref())?;
            // „Abmelden“ in der Helfer-App beendet die Helfer-Kopplung (Spec Helfer-App,
            // „Enden“); andere Geräte koppelt nur die Leitung ab.
            if let Some(g) = geraet.filter(|g| g.ansicht == crate::geraet::Funktionsansicht::Helfer)
            {
                crate::routes::helfer::abmelden_durch_geraet(&state, &g, inhaber.id).await?;
            }
        }
        // Wer sich abmeldet, wird vor dem Löschen bestimmt — danach ist die Zuordnung weg.
        let (benutzer_id, anmeldeweg) = session::herkunft_zu_token(&state.pool, token).await;

        // Die iOS-Anmeldung dieser Sitzung geht mit (LLH-2040), in derselben Transaktion.
        let beendet = session::abmelden(&state.pool, token).await?;
        state.live.melde_sitzung_ende(beendet);

        tracing::info!(benutzer_id = ?benutzer_id, peer_ip = ?peer_ip, "Abmeldung");
        crate::auth::audit::schreibe(
            &state.pool,
            crate::auth::audit::AuditEintrag {
                ereignis: crate::auth::audit::Ereignis::Logout,
                benutzername: None,
                benutzer_id,
                peer_ip: peer_ip.map(|ip| ip.to_string()),
                provider: anmeldeweg.as_str(),
            },
        )
        .await;
    }
    let jar = session::sitzungs_cookie_raeumen(jar, secure);
    Ok((jar, StatusCode::NO_CONTENT))
}

/// GET /api/auth/me — der angemeldete Benutzer inkl. MFA-Status. `totp_aktiviert` wird
/// nachgeladen, weil `CurrentUser` die `totp_*`-Spalten nicht trägt.
pub async fn me(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    AktuelleSitzung(sitzung): AktuelleSitzung,
    geraet: Option<axum::Extension<crate::geraet::GeraetKontext>>,
) -> Result<Json<MeAntwort>, AppError> {
    let totp_aktiviert: bool =
        sqlx::query_scalar("SELECT totp_aktiviert FROM benutzer WHERE id = ?")
            .bind(benutzer.id)
            .fetch_one(&state.pool)
            .await?;
    let geraet = match geraet {
        None => None,
        Some(axum::Extension(g)) => {
            let k = crate::geraet::repo::laden(&state.pool, g.einsatz_id, g.kopplung_id).await?;
            Some(crate::routes::geraet::geraet_anzeige(
                &k,
                g.einsatz_id,
                g.kopplung_id,
            ))
        }
    };
    let passkey_anzahl = crate::auth::webauthn::storage::anzahl(&state.pool, benutzer.id).await?;
    let instanz_kennung = match crate::instanz::instanz_kennung_aktuell() {
        Some(k) => k.to_string(),
        // Ohne `main` (Tests): die Kennung aus der DB.
        None => {
            crate::instanz::identitaet::load_or_create(&state.pool)
                .await
                .map_err(|e| AppError::Internal(e.to_string()))?
                .kennung
        }
    };
    // Je Konto (LLH-2378, ADR-0179); die Anmeldung liest die Konto-Kennung mit. Fehlt sie doch,
    // aus der DB, nie still die instanzweite: die trennt keine Konten gleicher ID.
    let konto_kennung = match benutzer.konto_kennung.clone() {
        Some(k) => k,
        None => {
            sqlx::query_scalar::<_, String>(
                "SELECT konto_kennung FROM benutzer WHERE id = ? AND konto_kennung IS NOT NULL",
            )
            .bind(benutzer.id)
            .fetch_one(&state.pool)
            .await?
        }
    };
    let speicher_kennung =
        crate::instanz::identitaet::speicher_kennung_konto(&instanz_kennung, &konto_kennung);
    let speicher_kennung_instanz = crate::instanz::identitaet::speicher_kennung(&instanz_kennung);
    let sitzung = sitzung.map(|SitzungKennung(k)| k);
    // Vor `conn`: zwei gleichzeitig gehaltene Verbindungen erschöpfen einen kleinen Pool (503).
    let sitzung_endet_spaetestens = match &sitzung {
        Some(k) => session::hoechstens_bis_zu(&state.pool, k).await?,
        None => None,
    };
    let mut conn = state.pool.acquire().await?;
    let betreiber = state.betreiber.ist_betreiber(&mut conn, &benutzer).await?;
    Ok(Json(MeAntwort {
        benutzer: benutzer.anzeige(totp_aktiviert, passkey_anzahl),
        geraet,
        sitzung,
        sitzung_endet_spaetestens,
        speicher_kennung,
        speicher_kennung_instanz,
        betreiber,
    }))
}

/// Antwort von `GET /api/auth/me`: der Benutzer, bei einer Gerätesitzung (LFH-892) zusätzlich
/// die Kopplung. Eine Person bekommt `geraet: null`.
#[derive(Debug, Serialize, ToSchema)]
pub struct MeAntwort {
    #[serde(flatten)]
    pub benutzer: crate::auth::BenutzerAnzeige,
    pub geraet: Option<crate::geraet::GeraetAnzeige>,
    /// Öffentliche Kennung der Sitzung dieser Anfrage (LFH-1092, nie der Token-Hash). Ein Tab, der
    /// abgemeldet hat, dessen Server-Abmeldung aber scheiterte, erkennt daran die alte Sitzung und
    /// übernimmt sie nicht wieder (LLH-1535); jede neue Anmeldung bekommt eine neue Kennung. Fehlt
    /// bei Altsitzungen ohne Kennung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sitzung: Option<String>,
    /// Spätestens dann endet die Sitzung dieser Anfrage, auch bei Benutzung (LLH-2322): die
    /// Höchstdauer ab der Anmeldung, UTC im Format der Spalte. Der Client warnt davor und bietet
    /// „Erneuern“ an. Fehlt bei einem gekoppelten Gerät und bei Altsitzungen ohne Höchstdauer.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sitzung_endet_spaetestens: Option<String>,
    /// Speicherkennung dieses Kontos an dieser Instanz (LLH-2205, LLH-2378, ADR-0179): der Client
    /// bindet jeden Satz im Browserspeicher daran und sendet sie im Kopf
    /// `X-Offline-Queue-Instanz`. Abgeleitet aus Instanzidentität und fester Konto-Kennung, bleibt
    /// über Neustarts und eine Wiederherstellung gleich und unterscheidet Konten gleicher ID.
    pub speicher_kennung: String,
    /// Die instanzweite Speicherkennung von vor LLH-2378 (ADR-0128), nur für den Übergang: Sätze,
    /// die der Browser unter ihr aufhebt, übernimmt das Konto gleicher ID nach einer online
    /// bestätigten Prüfung und schreibt seine `speicher_kennung` ein.
    pub speicher_kennung_instanz: String,
    /// Ob das Konto Betreiber ist (LLH-2222, ADR-0135): nur dann zeigt die Verwaltung, was für den
    /// ganzen Server gilt (Datenträger, Anmeldewege schalten, Karten-Registry bearbeiten). Fehlt,
    /// wenn nicht.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[schema(required = false)]
    pub betreiber: bool,
}

#[derive(Debug, Deserialize)]
pub struct PasswortWechsel {
    pub altes_passwort: String,
    pub neues_passwort: String,
}

/// 403, wenn der Passwort-Provider abgeschaltet ist: ohne Passwort-Anmeldung gibt es weder
/// Passwortwechsel noch TOTP-Einrichtung, dieselbe Durchsetzung wie beim Login.
pub(crate) async fn passwort_provider_aktiv(pool: &SqlitePool) -> Result<(), AppError> {
    let liste = crate::auth::provider::registry::liste(pool).await?;
    if liste
        .iter()
        .any(|p| p.id == crate::auth::provider::ID_PASSWORT && p.aktiviert)
    {
        Ok(())
    } else {
        Err(AppError::Forbidden)
    }
}

/// Ausgang von [`pruefe_eigenes_passwort`]. `Falsch` trennt der Aufrufer ab, weil Meldung, Spur und
/// Audit je Endpunkt verschieden sind.
pub(crate) enum PasswortPruefung {
    Falsch,
    Fehler(AppError),
}

/// Prüft in einer gültigen Sitzung das eigene Passwort des Benutzers (Passwortwechsel LFH-471,
/// TOTP-Einrichtung LFH-1013). Derselbe gedrosselte Weg wie beim Login
/// (`provider::password::anmelden`: KDF-Gate, angeglichene Antwortzeit); eine gesperrte Quelle
/// bekommt 429 vor der Prüfung, ein Fehlversuch zählt in dieselbe Sperre je Quelle, ein Erfolg
/// räumt sie. Sonst wäre jeder dieser Endpunkte ein ungebremster Rateweg für jeden, der ein
/// Cookie hat. Ein SSO-only-Konto (Sentinel-Hash) ist hier `Falsch`.
pub(crate) async fn pruefe_eigenes_passwort(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    peer_ip: Option<std::net::IpAddr>,
    passwort: &str,
) -> Result<(), PasswortPruefung> {
    if let Some(ip) = peer_ip {
        if crate::auth::rate_limit::ist_gesperrt(ip) {
            return Err(PasswortPruefung::Fehler(AppError::TooManyRequests(
                "Zu viele fehlgeschlagene Versuche. Bitte kurz warten.".to_string(),
            )));
        }
    }
    match crate::auth::provider::password::anmelden(pool, &benutzer.benutzername, passwort).await {
        Ok(_) => {
            if let Some(ip) = peer_ip {
                crate::auth::rate_limit::erfolg(ip, &benutzer.benutzername);
            }
            Ok(())
        }
        Err(AppError::Unauthorized) => {
            if let Some(ip) = peer_ip {
                crate::auth::rate_limit::fehlversuch(ip, Some(&benutzer.benutzername));
            }
            Err(PasswortPruefung::Falsch)
        }
        Err(e) => Err(PasswortPruefung::Fehler(e)),
    }
}

/// POST /api/auth/password — der angemeldete Benutzer wechselt sein eigenes Passwort (LFH-471).
///
/// **Das alte Passwort ist Pflicht.** Ohne diese Prüfung machte ein übernommenes Session-Cookie
/// aus einer Sitzung ein Konto. Geprüft wird über denselben gedrosselten Weg wie beim Login
/// (`provider::password::anmelden`: KDF-Gate, angeglichene Antwortzeit); ein Fehlversuch zählt
/// in dieselbe Sperre je Quelle, sonst wäre dieser Endpunkt ein ungebremster Rateweg für jeden,
/// der ein Cookie hat.
///
/// **Statuscodes** (Konvention `crates/lifeline-kern/src/error.rs`): leeres Alt-Passwort oder zu kurzes neues → 400;
/// falsches Alt-Passwort → 422 (Zustand, wie „Code ungültig" bei TOTP) — ausdrücklich nicht 401,
/// denn die Sitzung ist gültig, und ein 401 ließe die Sitzungswache des Frontends abmelden.
/// Abgeschalteter Passwort-Provider → 403, dieselbe Durchsetzung wie beim Login. Ein SSO-only-
/// Konto hat kein Passwort, das es nennen könnte, und landet deshalb bei 422. Ein neues Passwort
/// aus bekannten Datenlecks → 422 (LLH-2284, `auth::passwort_pruefung`): die eingebettete Liste
/// vor allem anderen, der Leckdienst (`--passwort-leckpruefung`) erst nach dem richtigen
/// Alt-Passwort; beides ohne Eintrag in `auth_audit`, wie die übrigen Eingabefehler.
///
/// **Sitzungen:** alle ANDEREN Sitzungen des Benutzers enden, in derselben Transaktion wie der
/// neue Hash. Der Wechsel ist die Antwort auf ein verratenes oder geteiltes Passwort; eine damit
/// eröffnete Sitzung dürfte sonst bis zu [`session::LEERLAUF_TAGE`] Tage weiterlaufen. Die eigene
/// Sitzung bleibt, sonst würfe der Wechsel den Handelnden aus dem laufenden Einsatz. Passkeys
/// und der TOTP-Zweitfaktor bleiben unberührt: sie hängen nicht am Passwort.
///
/// **Audit (LFH-827):** beide Ausgänge der Alt-Passwort-Prüfung landen in `auth_audit` —
/// `passwort_geaendert` nach dem Commit, `passwort_wechsel_abgewiesen` beim falschen
/// Alt-Passwort. Was vorher scheitert (400, 403, 429), hat kein Passwort geprüft und schreibt
/// nichts; die 429 steht über die Fehlversuche davor schon in der Spur.
pub async fn passwort_aendern(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
    JsonBody(req): JsonBody<PasswortWechsel>,
) -> Result<StatusCode, AppError> {
    passwort_provider_aktiv(&state.pool).await?;

    // Kein `pflicht`: ein Passwort wird nicht getrimmt.
    if req.altes_passwort.is_empty() {
        return Err(AppError::Validation(
            "Altes Passwort darf nicht leer sein".to_string(),
        ));
    }
    crate::auth::passwort_pruefung::pruefe_sofort(&req.neues_passwort)?;

    match pruefe_eigenes_passwort(&state.pool, &benutzer, peer_ip, &req.altes_passwort).await {
        Ok(()) => {}
        Err(PasswortPruefung::Falsch) => {
            tracing::warn!(
                benutzer_id = benutzer.id,
                peer_ip = ?peer_ip,
                "Passwortwechsel abgewiesen: altes Passwort falsch"
            );
            crate::auth::audit::schreibe(
                &state.pool,
                crate::auth::audit::AuditEintrag {
                    ereignis: crate::auth::audit::Ereignis::PasswortWechselAbgewiesen,
                    benutzername: Some(&benutzer.benutzername),
                    benutzer_id: Some(benutzer.id),
                    peer_ip: peer_ip.map(|ip| ip.to_string()),
                    provider: crate::auth::provider::ID_PASSWORT,
                },
            )
            .await;
            return Err(AppError::UnprocessableEntity(
                "Das bisherige Passwort stimmt nicht.".to_string(),
            ));
        }
        Err(PasswortPruefung::Fehler(e)) => return Err(e),
    }

    // Leckdienst erst nach dem alten Passwort (ADR-0167): kein falscher Versuch fragt ihn ab.
    state
        .passwort_leckpruefung
        .pruefe(&req.neues_passwort)
        .await?;

    // Argon2 unter dem KDF-Gate und auf dem Blocking-Pool (LFH-921).
    let hash = crate::auth::provider::password::hash_gedrosselt(&req.neues_passwort).await?;

    // `CurrentUser` hat die Sitzung eben aufgelöst; das Cookie ist also da.
    let token = session::sitzungs_token(&jar, secure)
        .map(str::to_string)
        .ok_or(AppError::Unauthorized)?;

    let mut tx = state.pool.begin().await?;
    // Hebt einen offenen Änderungszwang mit auf (LFH-1121, Design D7): wer sich per Passkey
    // angemeldet und das Passwort hier gewechselt hat, kennt nun ein eigenes.
    sqlx::query("UPDATE benutzer SET passwort_hash = ?, passwort_wechsel_pflicht = 0 WHERE id = ?")
        .bind(&hash)
        .bind(benutzer.id)
        .execute(&mut *tx)
        .await?;
    let beendet = session::andere_loeschen(&mut tx, benutzer.id, &token).await?;
    tx.commit().await?;
    let anzahl_beendet = beendet.len();
    state.live.melde_sitzung_ende(beendet);

    tracing::info!(
        benutzer_id = benutzer.id,
        peer_ip = ?peer_ip,
        andere_sitzungen_beendet = anzahl_beendet,
        "Passwort gewechselt"
    );
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::PasswortGeaendert,
            benutzername: Some(&benutzer.benutzername),
            benutzer_id: Some(benutzer.id),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: crate::auth::provider::ID_PASSWORT,
        },
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

/// Body von `POST /api/auth/password/set` (LFH-1121).
#[derive(Debug, Deserialize)]
pub struct PasswortFestlegen {
    pub neues_passwort: String,
}

/// Prüft den entnommenen Zwischenschritt gegen das Konto und das neue Passwort; liefert Konto und
/// neuen Hash. 401, wenn das Konto fehlt, deaktiviert ist, nicht mehr unter Zwang steht oder sein
/// Passwort sich seit dem Login geändert hat; 422, wenn das neue dem bisherigen gleicht oder der
/// Leckdienst es kennt.
async fn festlegen_pruefen(
    pool: &SqlitePool,
    leck: &crate::auth::passwort_pruefung::Leckpruefung,
    offen: &crate::auth::passwort_wechsel::Offen,
    neues_passwort: &str,
) -> Result<(Benutzer, String), AppError> {
    let benutzer = sqlx::query_as::<_, Benutzer>(
        "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, \
         aktiv, erstellt_at, neue_oberflaeche FROM benutzer WHERE id = ? AND passwort_wechsel_pflicht = 1",
    )
    .bind(offen.benutzer_id)
    .fetch_optional(pool)
    .await?
    .filter(|b| b.aktiv && b.passwort_hash == offen.passwort_hash)
    .ok_or(AppError::Unauthorized)?;
    if crate::auth::provider::password::gleicht_gedrosselt(neues_passwort, &offen.passwort_hash)
        .await?
    {
        return Err(AppError::UnprocessableEntity(
            "Das neue Passwort muss sich vom bisherigen unterscheiden.".to_string(),
        ));
    }
    // Leckdienst erst nach der Prüfung des Zwischenschritts (ADR-0167).
    leck.pruefe(neues_passwort).await?;
    let hash = crate::auth::provider::password::hash_gedrosselt(neues_passwort).await?;
    Ok((benutzer, hash))
}

/// POST /api/auth/password/set — der Schritt nach einem Login mit Einmalpasswort (LFH-1121,
/// Spec `konto-einmalpasswort`, Design D3). Mit gültigem Wechsel-Cookie setzt er das neue
/// Passwort, hebt den Änderungszwang auf und legt erst dann die Session an.
///
/// - Passwort-Provider aus → 403; Länge außerhalb 8–128 → 400, vor der Entnahme des Schlüssels.
/// - Ohne, mit unbekanntem oder abgelaufenem Cookie → 401.
/// - Das neue Passwort gleicht dem bisherigen oder ist aus bekannten Datenlecks bekannt
///   (eingebettete Liste, mit `--passwort-leckpruefung` auch der Leckdienst; LLH-2284) → 422. Der
///   Schlüssel wird dann (wie bei einem 503) wieder eingelegt, damit die Person ohne neuen Login
///   korrigieren kann.
/// - Hat die Administration seit dem Login ein neues Einmalpasswort vergeben, findet das `UPDATE`
///   den gemerkten Hash nicht mehr → 401; nur das aktuelle Einmalpasswort führt zur Session.
///
/// Spur: `passwort_geaendert`, dazu `login_ok`, wenn nicht schon der zweite Faktor die Anmeldung
/// protokolliert hat.
pub async fn passwort_festlegen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    GeraetAngabe(geraet): GeraetAngabe,
    jar: CookieJar,
    JsonBody(req): JsonBody<PasswortFestlegen>,
) -> Result<(CookieJar, Json<crate::auth::BenutzerAnzeige>), AppError> {
    passwort_provider_aktiv(&state.pool).await?;
    crate::auth::passwort_pruefung::pruefe_sofort(&req.neues_passwort)?;

    let key = jar
        .get(PASSWORT_WECHSEL_COOKIE)
        .map(|c| c.value().to_string())
        .ok_or(AppError::Unauthorized)?;
    let offen = crate::auth::passwort_wechsel::entnehme(&key).ok_or(AppError::Unauthorized)?;

    let (benutzer, hash) = match festlegen_pruefen(
        &state.pool,
        &state.passwort_leckpruefung,
        &offen,
        &req.neues_passwort,
    )
    .await
    {
        Ok(geprueft) => geprueft,
        Err(AppError::Unauthorized) => return Err(AppError::Unauthorized),
        Err(fehler) => {
            // Korrigierbar (422, 503): derselbe Schritt gilt weiter, mit frischem Ablauf.
            crate::auth::passwort_wechsel::speichere(key, offen).map_err(anmeldungen_voll)?;
            return Err(fehler);
        }
    };

    let geaendert = sqlx::query(
        "UPDATE benutzer SET passwort_hash = ?, passwort_wechsel_pflicht = 0 \
         WHERE id = ? AND passwort_wechsel_pflicht = 1 AND passwort_hash = ?",
    )
    .bind(&hash)
    .bind(benutzer.id)
    .bind(&offen.passwort_hash)
    .execute(&state.pool)
    .await?
    .rows_affected();
    if geaendert == 0 {
        return Err(AppError::Unauthorized);
    }

    // Derselbe Weg wie im `login_ok` dieser Anmeldung (LFH-1152): mit zweitem Faktor `totp`.
    let anmeldeweg = if offen.nach_zweitfaktor {
        Anmeldeweg::Totp
    } else {
        Anmeldeweg::Passwort
    };
    let token = session::anlegen(&state.pool, benutzer.id, geraet.as_deref(), anmeldeweg).await?;
    let jar = replace_sitzung_cookie(&state, jar, benutzer.id, token, secure)
        .await?
        .remove(
            Cookie::build((PASSWORT_WECHSEL_COOKIE, ""))
                .path("/api/auth")
                .build(),
        );

    tracing::info!(
        benutzer_id = benutzer.id,
        peer_ip = ?peer_ip,
        "Passwort nach Einmalpasswort festgelegt"
    );
    let mut ereignisse = vec![crate::auth::audit::Ereignis::PasswortGeaendert];
    if !offen.nach_zweitfaktor {
        ereignisse.push(crate::auth::audit::Ereignis::LoginOk);
    }
    for ereignis in ereignisse {
        crate::auth::audit::schreibe(
            &state.pool,
            crate::auth::audit::AuditEintrag {
                ereignis,
                benutzername: Some(&benutzer.benutzername),
                benutzer_id: Some(benutzer.id),
                peer_ip: peer_ip.map(|ip| ip.to_string()),
                provider: crate::auth::provider::ID_PASSWORT,
            },
        )
        .await;
    }

    let totp_aktiviert: bool =
        sqlx::query_scalar("SELECT totp_aktiviert FROM benutzer WHERE id = ?")
            .bind(benutzer.id)
            .fetch_one(&state.pool)
            .await?;
    let mut benutzer = benutzer;
    benutzer.passwort_hash = hash;
    let passkey_anzahl = crate::auth::webauthn::storage::anzahl(&state.pool, benutzer.id).await?;
    Ok((jar, Json(benutzer.anzeige(totp_aktiviert, passkey_anzahl))))
}

/// Öffentliche Projektion der Provider-Liste: nur aktivierte (LFH-277). Dieselbe DTO wie der
/// Admin-Endpoint.
fn public_provider_projektion(
    liste: Vec<crate::auth::provider::AuthProviderAnzeige>,
) -> Vec<crate::auth::provider::AuthProviderAnzeige> {
    liste.into_iter().filter(|p| p.aktiviert).collect()
}

/// GET /api/auth/providers — öffentlich, NUR aktivierte Provider (Login-UI).
pub async fn providers(
    State(state): State<AppState>,
) -> Result<Json<Vec<crate::auth::provider::AuthProviderAnzeige>>, AppError> {
    let liste = crate::auth::provider::registry::liste(&state.pool).await?;
    Ok(Json(public_provider_projektion(liste)))
}

/// GET /api/auth/providers/admin — volle Liste inkl. deaktivierter Provider für den
/// Admin-Bereich. Lesen darf auch die Org-Führungskraft (`darf_admin_bereich`), die Sektion
/// „Anmeldeverfahren" zeigt ihr die Liste nur lesend; Schalten bleibt Admin-only (LFH-435).
pub async fn providers_admin(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<crate::auth::provider::AuthProviderAnzeige>>, AppError> {
    if !benutzer.darf_admin_bereich() {
        return Err(AppError::Forbidden);
    }
    let liste = crate::auth::provider::registry::liste(&state.pool).await?;
    Ok(Json(liste))
}

#[derive(Debug, Deserialize)]
pub struct ProviderSchaltenRequest {
    pub aktiviert: bool,
}

/// PUT /api/auth/providers/{id} — Provider an/aus. Nur für den Betreiber (LLH-2222). Guard gegen Aussperren.
///
/// Jeder erfolgreiche Aufruf steht in der Admin-Spur (LFH-1005), auch wenn der Zustand schon
/// stimmte: protokolliert wird die Handlung des Admins.
pub async fn provider_schalten(
    State(state): State<AppState>,
    crate::auth::session::BetreiberUser(admin): crate::auth::session::BetreiberUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<String>,
    JsonBody(req): JsonBody<ProviderSchaltenRequest>,
) -> Result<Json<Vec<crate::auth::provider::AuthProviderAnzeige>>, AppError> {
    use crate::auth::admin_audit::{schreibe, AdminAktion, AdminEintrag, Ziel};
    crate::auth::provider::registry::schalten(&state.pool, &id, req.aktiviert).await?;
    schreibe(
        &state.pool,
        AdminEintrag {
            aktion: if req.aktiviert {
                AdminAktion::AnmeldewegAktiviert
            } else {
                AdminAktion::AnmeldewegDeaktiviert
            },
            akteur: &admin,
            ziel: Ziel::Anmeldeweg(&id),
            angaben: None,
            peer_ip,
        },
    )
    .await;
    let liste = crate::auth::provider::registry::liste(&state.pool).await?;
    Ok(Json(liste))
}

#[derive(Debug, Deserialize)]
pub struct OidcStartQuery {
    von: Option<String>,
}

/// Ziel-Pfad nach erfolgreichem OIDC-Login aus `?von=` (Vorgabe `/einsaetze`), weil der
/// OIDC-Flow die SPA per Browser-Redirect verlässt. Nur App-lokale Pfade werden übernommen
/// (Open-Redirect-Schutz). Abgelehnt werden neben `//…` auch Backslashes und Control-Zeichen:
/// Browser entfernen Tab/Newline und machen aus `/\` ein protokoll-relatives `//` (WHATWG-URL),
/// beides sonst ein Bypass. Pfade dieser App enthalten beides nie.
///
/// Länger als [`ZIEL_PFAD_MAX`] fällt ebenfalls auf die Vorgabe zurück (LFH-919): der Pfad liegt
/// bis zum Callback im State-Speicher, und ohne Grenze trüge jeder Start bis zum URI-Maximum von
/// rund 64 KiB hinein. Gekürzt wird nicht, ein abgeschnittener Pfad führte irgendwohin.
fn ziel_pfad_aus_query(von: Option<String>) -> String {
    match von {
        Some(pfad)
            if pfad.len() <= ZIEL_PFAD_MAX
                && pfad.starts_with('/')
                && !pfad.starts_with("//")
                && !pfad.contains('\\')
                && !pfad.chars().any(|c| c.is_control()) =>
        {
            pfad
        }
        _ => "/einsaetze".to_string(),
    }
}

/// Höchstlänge des Ziel-Pfads nach dem OIDC-Login in Bytes; Pfade dieser App sind ASCII und weit
/// kürzer (der längste trägt die `challenge` der Mac-App, rund 70).
const ZIEL_PFAD_MAX: usize = 512;

/// Der Zeremonie-Speicher ist voll (LFH-919): kein neuer Anmeldeablauf, bis Einträge ablaufen.
pub(crate) fn anmeldungen_voll(_: crate::auth::ablauf_speicher::Voll) -> AppError {
    tracing::warn!("Anmeldeablauf abgewiesen: Zeremonie-Speicher voll");
    AppError::ServiceUnavailable(
        "Gerade laufen zu viele Anmeldungen. Bitte kurz warten.".to_string(),
    )
}

/// Drossel der öffentlichen Anmelde-Starts je Quelle (LFH-919, `auth/start_drossel.rs`). Ohne
/// bekannte Adresse (Router-Tests ohne `ConnectInfo`) wird nicht gedrosselt.
fn start_drosseln(peer_ip: Option<std::net::IpAddr>) -> Result<(), AppError> {
    match peer_ip {
        Some(ip) if !crate::auth::start_drossel::start_erlaubt(ip) => {
            tracing::warn!(peer_ip = %ip, "Anmelde-Start abgewiesen: zu viele Starts aus dieser Quelle");
            Err(AppError::TooManyRequests(
                "Zu viele Anmeldeversuche. Bitte kurz warten.".to_string(),
            ))
        }
        _ => Ok(()),
    }
}

/// Binding-Cookie für den OIDC-`state` (Session-Fixation-Schutz, LFH-277). `oidc_callback`
/// verlangt zusätzlich zum State-Store, dass der Cookie-Wert exakt dem `state`-Query
/// entspricht; der Store allein bindet den `state` an keinen Browser, und ein Angreifer könnte
/// einen selbst erzeugten `state` in den Browser eines Opfers injizieren.
const OIDC_STATE_COOKIE: &str = "oidc_state";

/// Name des OIDC-Binding-Cookies unter TLS (LLH-2397, ADR-0180), wie beim Sitzungs-Cookie.
const OIDC_STATE_COOKIE_TLS: &str = "__Host-oidc_state";

/// Name des OIDC-Binding-Cookies nach Transport; gesetzt und gelesen wird nur dieser.
fn oidc_state_cookie_name(secure: bool) -> &'static str {
    if secure {
        OIDC_STATE_COOKIE_TLS
    } else {
        OIDC_STATE_COOKIE
    }
}

/// Baut das HttpOnly-Binding-Cookie für den OIDC-`state`, pfadweit, weil der Callback unter
/// einem anderen Pfad liegt als `start`.
///
/// **SameSite=Lax, nicht Strict:** der Callback kommt als Cross-Site-Top-Level-Redirect vom IdP;
/// unter `Strict` fehlte das Cookie dort, und jeder OIDC-Login schlüge fehl.
///
/// Kein `max_age`: das Cookie wird auf jedem Rückgabepfad von `oidc_callback` geräumt, und die
/// TTL des State-Stores begrenzt einen offenen Flow ohnehin.
fn baue_oidc_state_cookie(state: String, secure: bool) -> Cookie<'static> {
    Cookie::build((oidc_state_cookie_name(secure), state))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(secure)
        .path("/")
        .build()
}

/// Removal-Cookie für `OIDC_STATE_COOKIE` (gleicher `path`); eigene Funktion, weil
/// `oidc_callback` es auf jedem Rückgabepfad braucht.
fn raeume_oidc_state_cookie(secure: bool) -> Cookie<'static> {
    Cookie::build((oidc_state_cookie_name(secure), ""))
        .path("/")
        .secure(secure)
        .build()
}

/// True nur, wenn der Binding-Cookie-Wert exakt dem `state`-Query entspricht (LFH-277).
fn oidc_state_binding_ok(cookie_state: Option<&str>, state_query: &str) -> bool {
    cookie_state == Some(state_query)
}

/// GET /api/auth/oidc/start — Authorization-Redirect zum OIDC-Provider. Ist `oidc` nicht
/// konfiguriert oder deaktiviert → 404. Ein IdP-/Discovery-Fehler wird kein 500, sondern ein
/// Redirect auf die Login-Seite mit generischem Hinweis. Setzt das `oidc_state`-Binding-Cookie.
///
/// Gedrosselte Quelle und voller State-Speicher (LFH-919) enden ebenfalls in diesem Redirect statt
/// in 429/503: der Start ist eine Top-Level-Navigation, ein JSON-Fehler stünde als nackte Seite
/// im Browser.
pub async fn oidc_start(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
    Query(query): Query<OidcStartQuery>,
) -> Result<(CookieJar, Redirect), AppError> {
    let liste = crate::auth::provider::registry::liste(&state.pool).await?;
    let oidc_aktiv = liste
        .iter()
        .any(|p| p.id == crate::auth::provider::ID_OIDC && p.aktiviert);
    if !oidc_aktiv {
        return Err(AppError::NotFound);
    }
    if start_drosseln(peer_ip).is_err() {
        return Ok((jar, oidc_fehler_redirect()));
    }

    let ziel_pfad = ziel_pfad_aus_query(query.von);
    Ok(oidc_autorisieren(jar, secure, ziel_pfad, None, oidc_fehler_redirect()).await)
}

/// Gemeinsamer Bau des Authorization-Redirects für [`oidc_start`] und [`oidc_confirm`]: Client,
/// PKCE, State-Eintrag und Binding-Cookie. Mit `bestaetigung` fordert er den IdP zur erneuten
/// Anmeldung auf (`prompt=login`, `max_age=0`). Jeder Fehler (IdP, voller State-Speicher) endet
/// in `bei_fehler`, ohne Binding-Cookie.
async fn oidc_autorisieren(
    jar: CookieJar,
    secure: bool,
    ziel_pfad: String,
    bestaetigung: Option<crate::auth::oidc::bestaetigung::SsoBestaetigung>,
    bei_fehler: Redirect,
) -> (CookieJar, Redirect) {
    let Ok(client) = crate::auth::oidc::oidc_client(crate::auth::oidc::oidc_settings()).await
    else {
        return (jar, bei_fehler);
    };

    let (pkce_challenge, pkce_verifier) = PkceCodeChallenge::new_random_sha256();
    let erneut = bestaetigung.is_some();
    let mut anfrage = client
        .authorize_url(
            CoreAuthenticationFlow::AuthorizationCode,
            CsrfToken::new_random,
            Nonce::new_random,
        )
        .add_scope(Scope::new("openid".to_string()))
        .add_scope(Scope::new("profile".to_string()))
        .set_pkce_challenge(pkce_challenge);
    if erneut {
        anfrage = anfrage
            .add_prompt(CoreAuthPrompt::Login)
            .set_max_age(std::time::Duration::ZERO);
    }
    let (auth_url, csrf, nonce) = anfrage.url();

    // Synchron, kein Guard über ein `.await`. Voll: noch kein Binding-Cookie.
    let gespeichert = crate::auth::oidc::state::speichere(
        csrf.secret().clone(),
        crate::auth::oidc::state::StateEintrag {
            nonce: nonce.secret().clone(),
            pkce_verifier: pkce_verifier.secret().clone(),
            ziel_pfad,
            bestaetigung,
            gestartet_at: chrono::Utc::now(),
        },
    )
    .map_err(anmeldungen_voll);
    if gespeichert.is_err() {
        return (jar, bei_fehler);
    }

    // Binding-Cookie, s. `baue_oidc_state_cookie`.
    let jar = jar.add(baue_oidc_state_cookie(csrf.secret().clone(), secure));
    (jar, Redirect::to(auth_url.as_str()))
}

/// Hängt `parameter` (`name=wert`) an den App-Pfad, mit `?` oder `&` je nachdem, ob er schon
/// eine Query trägt.
fn mit_query_parameter(pfad: &str, parameter: &str) -> String {
    let trenner = if pfad.contains('?') { '&' } else { '?' };
    format!("{pfad}{trenner}{parameter}")
}

/// Ausgang einer Bestätigung für die Rückkehr in die App.
fn bestaetigung_ziel(ziel_pfad: &str, erfolg: bool) -> Redirect {
    let parameter = if erfolg {
        "bestaetigt=1"
    } else {
        "bestaetigung=fehlgeschlagen"
    };
    Redirect::to(&mit_query_parameter(ziel_pfad, parameter))
}

/// GET /api/auth/oidc/confirm?von=<pfad> — bestätigt die aktuelle Sitzung über den IdP: Redirect
/// zum IdP mit `prompt=login` und `max_age=0`. Ist `oidc` nicht aktiv → 404; ohne Sitzung → 401
/// (Extractor). Ohne Sitzungskennung oder bei IdP-Störung geht es mit
/// `bestaetigung=fehlgeschlagen` zurück zu `von`. Der Callback ([`oidc_callback`]) schließt die
/// Bestätigung ab.
pub async fn oidc_confirm(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    AktuelleSitzung(sitzung): AktuelleSitzung,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
    Query(query): Query<OidcStartQuery>,
) -> Result<(CookieJar, Redirect), AppError> {
    let liste = crate::auth::provider::registry::liste(&state.pool).await?;
    let oidc_aktiv = liste
        .iter()
        .any(|p| p.id == crate::auth::provider::ID_OIDC && p.aktiviert);
    if !oidc_aktiv {
        return Err(AppError::NotFound);
    }
    let von = ziel_pfad_aus_query(query.von);
    let Some(sitzung) = sitzung else {
        return Ok((jar, bestaetigung_ziel(&von, false)));
    };
    let fehler = bestaetigung_ziel(&von, false);
    Ok(oidc_autorisieren(
        jar,
        secure,
        von,
        Some(crate::auth::oidc::bestaetigung::SsoBestaetigung {
            benutzer_id: benutzer.id,
            kennung: sitzung.0,
        }),
        fehler,
    )
    .await)
}

/// Alle Felder optional: der IdP kann statt `code`/`state` ein `error` liefern (RFC 6749
/// 4.1.2.1, z. B. abgelehnte Zustimmung). Als Pflichtfelder lehnte der `Query`-Extractor das mit
/// einem rohen 400 ab, statt auf die Login-Seite umzuleiten.
#[derive(Debug, Deserialize)]
pub struct OidcCallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

/// Generischer Fehler-Redirect des OIDC-Callbacks: jeder Fehler (state, Token, Discovery,
/// `id_token`, deaktiviertes Konto) endet in derselben Meldung, ohne IdP-/Validierungsdetail.
fn oidc_fehler_redirect() -> Redirect {
    Redirect::to("/login?fehler=oidc")
}

/// Redirect für ein bekanntes, inaktives SSO-Konto (LLH-2177): neu angelegt und noch nicht
/// freigeschaltet, oder später deaktiviert. Die Person hat sich beim IdP ausgewiesen; die
/// Anmeldeseite sagt ihr, dass ein Admin das Konto freischalten muss.
fn oidc_freischaltung_redirect() -> Redirect {
    Redirect::to("/login?fehler=oidc-freischaltung")
}

/// GET /api/auth/oidc/callback — Token-Tausch, `id_token`-Validierung, JIT-Provisioning,
/// Session. **Security-kritisch**, die Reihenfolge ist bewusst:
///
/// 1. Registry-Prüfung wie `oidc_start` → 404.
/// 2. IdP-Error oder fehlendes `code`/`state`: State-Eintrag noch konsumieren, dann
///    generischer Redirect.
/// 3. **Binding-Check (LFH-277):** den `oidc_state`-Cookie-Wert lesen, BEVOR er aus dem `jar`
///    geräumt wird (danach sähe `get` nichts mehr). Ab dem Räumen trägt jeder Rückgabepfad das
///    Removal-Cookie. Passt der Wert nicht zum `state`-Query → Redirect, OHNE den
///    State-Store-Eintrag zu konsumieren — der legitime Flow des Opfer-Browsers bleibt nutzbar.
/// 4. `state::entnehme` synchron und vor jedem Netzzugriff; `None` → Redirect.
/// 5. Token-Tausch.
/// 6. `id_token`-Validierung (Signatur/JWKS, `nonce`, `iss`, `aud`, `exp`).
/// 7. JIT-Provisioning (Match nur über `(issuer, sub)`).
/// 8. `finde_oder_provisioniere` ignoriert `benutzer.aktiv` — ein inaktives Konto wird HIER
///    abgewiesen. Neue SSO-Konten sind inaktiv, bis ein Admin sie freischaltet (LLH-2177); sie
///    und deaktivierte Konten bekommen [`oidc_freischaltung_redirect`].
/// 9. Session, Cookie, Redirect auf den bereits geprüften `ziel_pfad`.
///
/// Der Erfolg und jede Abweisung eines Anmeldeversuchs hinterlassen genau einen Eintrag im
/// Auth-Audit ([`audit_anmeldung`], LFH-792); eine Abweisung ohne laufende Zeremonie, ein
/// abgeschalteter Provider und Serverfehler keinen.
///
/// Jeder Fehler ab Schritt 2 außer Punkt 8 endet im selben generischen Redirect; nur Datenbankfehler
/// propagieren als `AppError` (generisches 500, ohne IdP-Details).
pub async fn oidc_callback(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    GeraetAngabe(geraet): GeraetAngabe,
    jar: CookieJar,
    Query(query): Query<OidcCallbackQuery>,
) -> Result<(CookieJar, Redirect), AppError> {
    let liste = crate::auth::provider::registry::liste(&state.pool).await?;
    let oidc_aktiv = liste
        .iter()
        .any(|p| p.id == crate::auth::provider::ID_OIDC && p.aktiviert);
    if !oidc_aktiv {
        return Err(AppError::NotFound);
    }

    // Binding-Check (Punkt 3 oben): den Cookie-Wert VOR dem Räumen lesen, sonst schlüge jede
    // Anmeldung fehl. Ab hier trägt jeder Rückgabepfad das geräumte Cookie.
    let cookie_state = jar
        .get(oidc_state_cookie_name(secure))
        .map(|c| c.value().to_string());
    let jar = jar.remove(raeume_oidc_state_cookie(secure));

    let ausgang = oidc_anmelden(
        &state.pool,
        query,
        cookie_state.as_deref(),
        geraet.as_deref(),
    )
    .await;
    // Eine Bestätigung ist keine Anmeldung: kein Login-Audit, keine neue Sitzung, das
    // Sitzungs-Cookie bleibt unberührt (nur der Binding-Cookie ist oben schon geräumt).
    let ergebnis = match ausgang {
        Ok(OidcAusgang::Bestaetigung(b)) => {
            if let Some(benutzer_id) = b.abgewiesen_fuer {
                audit_sso_bestaetigung_abgewiesen(&state.pool, benutzer_id, peer_ip).await;
            }
            return Ok((jar, bestaetigung_ziel(&b.ziel_pfad, b.erfolg)));
        }
        Ok(OidcAusgang::Anmeldung(angemeldet)) => Ok(angemeldet),
        Err(abgewiesen) => Err(abgewiesen),
    };
    audit_anmeldung(
        &state.pool,
        crate::auth::provider::ID_OIDC,
        peer_ip,
        ergebnis.as_ref().map(|(benutzer, _, _)| benutzer),
    )
    .await;
    match ergebnis {
        Ok((benutzer, token, ziel_pfad)) => {
            let jar = replace_sitzung_cookie(&state, jar, benutzer.id, token, secure).await?;
            Ok((jar, Redirect::to(&ziel_pfad)))
        }
        // Nur Punkt 8 weist ein Konto ab, das der Server selbst festgestellt hat.
        Err(Abgewiesen {
            fehler: AppError::Unauthorized,
            benutzer: Some(_),
            ..
        }) => Ok((jar, oidc_freischaltung_redirect())),
        Err(Abgewiesen {
            fehler: AppError::Unauthorized,
            ..
        }) => Ok((jar, oidc_fehler_redirect())),
        Err(abgewiesen) => Err(abgewiesen.fehler),
    }
}

/// Ausgang des Callbacks: eine Anmeldung (Benutzer, Sitzungs-Token, Ziel-Pfad) oder das Ende einer
/// Bestätigung (LLH-2174).
enum OidcAusgang {
    Anmeldung((Benutzer, String, String)),
    Bestaetigung(BestaetigungsAusgang),
}

struct BestaetigungsAusgang {
    ziel_pfad: String,
    erfolg: bool,
    /// Der Benutzer, dessen Bestätigung abgewiesen wurde und dafür einen Audit-Eintrag
    /// bekommt; `None` bei Erfolg und bei einem gestörten IdP (kein Versuch der Person).
    abgewiesen_fuer: Option<i64>,
}

/// `bestaetigung_abgewiesen` mit Provider `oidc` für den erwarteten Benutzer.
async fn audit_sso_bestaetigung_abgewiesen(
    pool: &SqlitePool,
    benutzer_id: i64,
    peer_ip: Option<std::net::IpAddr>,
) {
    let benutzername: Option<String> =
        sqlx::query_scalar("SELECT benutzername FROM benutzer WHERE id = ?")
            .bind(benutzer_id)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten();
    crate::auth::audit::schreibe(
        pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::BestaetigungAbgewiesen,
            benutzername: benutzername.as_deref(),
            benutzer_id: Some(benutzer_id),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: crate::auth::provider::ID_OIDC,
        },
    )
    .await;
}

/// Schritte 2–9 von [`oidc_callback`]: liefert Benutzer, Session-Token und Zielpfad, oder das Ende
/// einer Bestätigung. Jede Abweisung einer Anmeldung ist ein 401, den der Aufrufer in den
/// generischen Redirect übersetzt.
async fn oidc_anmelden(
    pool: &SqlitePool,
    query: OidcCallbackQuery,
    cookie_state: Option<&str>,
    geraet: Option<&str>,
) -> Result<OidcAusgang, Abgewiesen> {
    // IdP-Error-Callback oder Query ohne `code`/`state`. Ein gespeicherter State-Eintrag wird
    // konsumiert, damit er nicht bis zum TTL-Ablauf in der Map hängt.
    let (Some(code), Some(state_key), None) = (query.code, query.state.clone(), query.error) else {
        // Antwortet der IdP auf eine laufende Anmeldung (Abbruch, verweigerte Zustimmung), ist das
        // ein gescheiterter Versuch. Ohne gespeicherten State lief keiner: ein solcher Aufruf
        // lässt sich von jeder fremden Seite aus dem Browser eines Besuchers auslösen.
        let eintrag = query
            .state
            .as_deref()
            .and_then(crate::auth::oidc::state::entnehme);
        if let Some(eintrag) = eintrag {
            // Eine abgebrochene Bestätigung führt zurück in die App, ohne Login-Audit.
            if eintrag.bestaetigung.is_some() {
                return Ok(OidcAusgang::Bestaetigung(BestaetigungsAusgang {
                    ziel_pfad: eintrag.ziel_pfad,
                    erfolg: false,
                    abgewiesen_fuer: None,
                }));
            }
            return Err(Abgewiesen::anonym());
        }
        return Err(Abgewiesen::ohne_spur());
    };

    if !oidc_state_binding_ok(cookie_state, &state_key) {
        // Kein `state::entnehme`: ein Binding-Fehlschlag darf den State-Store-Eintrag nicht
        // verbrennen. Ohne passendes Cookie lief in diesem Browser keine Anmeldung.
        return Err(Abgewiesen::ohne_spur());
    }

    // Synchron und VOR Token-Tausch/Discovery: ein unbekannter oder abgelaufener `state` muss vor
    // jedem Netzzugriff kurzschließen. Kein Test pinnt diese Reihenfolge.
    let Some(eintrag) = crate::auth::oidc::state::entnehme(&state_key) else {
        return Err(Abgewiesen::ohne_spur());
    };

    let geprueft = oidc_idp_pruefen(code, eintrag.pkce_verifier, eintrag.nonce).await;

    if let Some(bestaetigung) = eintrag.bestaetigung {
        return oidc_bestaetigung_abschliessen(
            pool,
            &bestaetigung,
            geprueft,
            eintrag.gestartet_at,
            eintrag.ziel_pfad,
        )
        .await
        .map(OidcAusgang::Bestaetigung)
        .map_err(Into::into);
    }
    let (oidc_claims, auth_time) = geprueft?;

    let benutzer =
        crate::auth::oidc::provisioning::finde_oder_provisioniere(pool, &oidc_claims).await?;

    // Punkt 8 oben.
    if !benutzer.aktiv {
        return Err(Abgewiesen::fuer(benutzer));
    }

    // Bestätigt ist die neue Sitzung nur, wenn sich die Person nach dem Start beim IdP angemeldet
    // hat; eine stille Wiederanmeldung (ohne oder mit alter `auth_time`) bestätigt nichts.
    let frisch = crate::auth::oidc::bestaetigung::auth_time_frisch(
        auth_time,
        eintrag.gestartet_at,
        chrono::Utc::now(),
    );
    let token = session::anlegen_mit(pool, benutzer.id, geraet, Anmeldeweg::Oidc, frisch).await?;
    Ok(OidcAusgang::Anmeldung((benutzer, token, eintrag.ziel_pfad)))
}

/// Discovery, Token-Tausch und `id_token`-Validierung (Punkte 5 und 6 von [`oidc_callback`]);
/// liefert die Claims und die `auth_time` des IdP.
///
/// Die `let … else`-Arme verwerfen den Fehlerinhalt bewusst. Ein `?` reichte Token-/IdP-Details
/// über `AppError::ServiceUnavailable` in die Antwort durch. Discovery, Token-Tausch und eine
/// Antwort ohne `id_token` scheitern am IdP oder an der Konfiguration, nicht am Anmeldenden: kein
/// Eintrag, sonst erschiene ein IdP-Ausfall als Welle gescheiterter Anmeldungen. Das `warn!`
/// steht in `auth::oidc`. Ein ungültiges Token ist ein gescheiterter Versuch und schreibt einen
/// Eintrag.
async fn oidc_idp_pruefen(
    code: String,
    pkce_verifier: String,
    nonce: String,
) -> Result<
    (
        crate::auth::oidc::provisioning::OidcClaims,
        Option<chrono::DateTime<chrono::Utc>>,
    ),
    Abgewiesen,
> {
    let Ok(client) = crate::auth::oidc::oidc_client(crate::auth::oidc::oidc_settings()).await
    else {
        return Err(Abgewiesen::ohne_spur());
    };

    let Ok(token_response) =
        crate::auth::oidc::tausche_code_gegen_token(&client, code, pkce_verifier).await
    else {
        return Err(Abgewiesen::ohne_spur());
    };

    let Some(id_token) = token_response.id_token() else {
        return Err(Abgewiesen::ohne_spur());
    };

    // Signatur (JWKS), `nonce`, `iss`, `aud`, `exp` — s. Punkt 6.
    let Ok(claims) = id_token.claims(&client.id_token_verifier(), &Nonce::new(nonce)) else {
        return Err(Abgewiesen::anonym());
    };

    // `name` ist ein lokalisierter Claim; ohne Sprachpräferenz der Default-Wert, sonst der erste.
    let name = claims.name().and_then(|localized| {
        localized
            .get(None)
            .or_else(|| localized.iter().next().map(|(_, wert)| wert))
    });

    let oidc_claims = crate::auth::oidc::provisioning::OidcClaims {
        issuer: claims.issuer().as_str().to_string(),
        subject: claims.subject().as_str().to_string(),
        preferred_username: claims.preferred_username().map(|u| u.as_str().to_string()),
        name: name.map(|n| n.as_str().to_string()),
    };
    Ok((oidc_claims, claims.auth_time()))
}

/// Schließt eine Bestätigung ab (LLH-2174): das Konto wird nur über `(issuer, subject)` gesucht,
/// nie provisioniert; passt es zur Sitzung und liegt `auth_time` nach dem Start des Flows, gilt
/// die Sitzung als bestätigt. Eine Abweisung der Person steht im Audit, ein gestörter IdP nicht.
async fn oidc_bestaetigung_abschliessen(
    pool: &SqlitePool,
    bestaetigung: &crate::auth::oidc::bestaetigung::SsoBestaetigung,
    geprueft: Result<
        (
            crate::auth::oidc::provisioning::OidcClaims,
            Option<chrono::DateTime<chrono::Utc>>,
        ),
        Abgewiesen,
    >,
    gestartet_at: chrono::DateTime<chrono::Utc>,
    ziel_pfad: String,
) -> Result<BestaetigungsAusgang, AppError> {
    let abgewiesen = |ziel_pfad: String, mit_spur: bool| BestaetigungsAusgang {
        ziel_pfad,
        erfolg: false,
        abgewiesen_fuer: mit_spur.then_some(bestaetigung.benutzer_id),
    };
    let (claims, auth_time) = match geprueft {
        Ok(ok) => ok,
        Err(Abgewiesen {
            fehler: AppError::Unauthorized,
            spur,
            ..
        }) => return Ok(abgewiesen(ziel_pfad, spur)),
        Err(andere) => return Err(andere.fehler),
    };
    let gefunden =
        crate::auth::oidc::provisioning::finde_benutzer_id(pool, &claims.issuer, &claims.subject)
            .await?;
    match crate::auth::oidc::bestaetigung::pruefe_sso_bestaetigung(
        bestaetigung,
        gefunden,
        auth_time,
        gestartet_at,
        chrono::Utc::now(),
    ) {
        Ok(()) => {
            crate::auth::bestaetigung::bestaetigen(pool, &bestaetigung.kennung).await?;
            Ok(BestaetigungsAusgang {
                ziel_pfad,
                erfolg: true,
                abgewiesen_fuer: None,
            })
        }
        Err(_) => Ok(abgewiesen(ziel_pfad, true)),
    }
}

/// Cookie für den Registrierungs-State-Key. Trägt nur den Schlüssel in `auth::webauthn::state`,
/// nie die Zeremonie selbst; auf `/api/auth/webauthn` beschränkt.
const WEBAUTHN_REG_COOKIE: &str = "webauthn_reg";

/// Baut das Registrierungs-State-Cookie (HttpOnly, Lax, `secure` nach Transport).
fn webauthn_reg_cookie(key: String, secure: bool) -> Cookie<'static> {
    Cookie::build((WEBAUTHN_REG_COOKIE, key))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(secure)
        .path("/api/auth/webauthn")
        .build()
}

/// Ist der `webauthn`-Provider konfiguriert und nicht ausgeschaltet? Sonst liefern die
/// Endpoints 404 statt eines Flows, der mitten in der Zeremonie scheitert.
pub(crate) async fn webauthn_aktiv(pool: &SqlitePool) -> Result<bool, AppError> {
    let liste = crate::auth::provider::registry::liste(pool).await?;
    Ok(liste
        .iter()
        .any(|p| p.id == crate::auth::provider::ID_WEBAUTHN && p.aktiviert))
}

/// `grund` des 422, wenn die Sitzung für das Anlegen eines Passkeys nicht bestätigt ist
/// (LLH-2174); das Frontend öffnet daraufhin den Bestätigungsdialog.
pub const GRUND_BESTAETIGUNG_NOETIG: &str = "bestaetigung_noetig";

/// Längste Bezeichnung eines Passkeys in Zeichen; Spiegel in `frontend/src/api/eingabegrenzen.ts`
/// (`src/AGENTS.md`, „Eingabegrenzen“).
pub const PASSKEY_LABEL_MAX: usize = 80;

/// Body von `POST /api/auth/webauthn/register/start`; fehlt er, bleibt die Bezeichnung leer.
#[derive(Debug, Default, Deserialize)]
pub struct RegisterStartRequest {
    pub label: Option<String>,
}

/// POST /api/auth/webauthn/register/start — beginnt eine Passkey-Registrierung für den
/// angemeldeten Nutzer; 404, wenn `webauthn` nicht aktiv ist.
///
/// `exclude_credentials` enthält die bereits registrierten Passkeys, damit derselbe
/// Authenticator nicht zweimal registriert wird (die UNIQUE-Spalte finge es sonst erst als 409
/// ab). Der Zeremonie-State bleibt serverseitig; der Client bekommt nur dessen Schlüssel im
/// Cookie `webauthn_reg`.
pub async fn webauthn_register_start(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    AktuelleSitzung(sitzung): AktuelleSitzung,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
    req: Option<JsonBody<RegisterStartRequest>>,
) -> Result<(CookieJar, Json<CreationChallengeResponse>), AppError> {
    if !webauthn_aktiv(&state.pool).await? {
        return Err(AppError::NotFound);
    }
    // AUTH-01: nur innerhalb des Bestätigungsfensters der Sitzung. Ohne Sitzungskennung gilt
    // sie als nicht bestätigt.
    let bestaetigt = match &sitzung {
        Some(s) => crate::auth::bestaetigung::ist_bestaetigt(&state.pool, &s.0).await?,
        None => false,
    };
    if !bestaetigt {
        return Err(AppError::UnprocessableGrund {
            meldung: "Vor dem Anlegen eines Passkeys ist eine erneute Bestätigung nötig."
                .to_string(),
            grund: GRUND_BESTAETIGUNG_NOETIG,
        });
    }
    let label = req
        .and_then(|JsonBody(r)| r.label)
        .map(|l| l.trim().to_string())
        .unwrap_or_default();
    if label.chars().count() > PASSKEY_LABEL_MAX {
        return Err(AppError::Validation(format!(
            "Die Bezeichnung darf höchstens {PASSKEY_LABEL_MAX} Zeichen lang sein."
        )));
    }
    let webauthn = crate::auth::webauthn::webauthn().ok_or(AppError::NotFound)?;

    let handle = crate::auth::webauthn::user_handle(&state.pool, benutzer.id).await?;
    let vorhandene =
        crate::auth::webauthn::storage::passkeys_fuer_benutzer(&state.pool, benutzer.id).await?;
    let exclude: Vec<_> = vorhandene.iter().map(|p| p.cred_id().clone()).collect();
    let exclude = if exclude.is_empty() {
        None
    } else {
        Some(exclude)
    };

    // Nicht clientauslösbar (alle Eingaben aus der eigenen DB): `Internal` hält das Detail aus der
    // Antwort.
    let (ccr, reg) = webauthn
        .start_passkey_registration(
            handle,
            &benutzer.benutzername,
            &benutzer.anzeigename,
            exclude,
        )
        .map_err(|e| {
            AppError::Internal(format!("WebAuthn-Registrierung konnte nicht starten: {e}"))
        })?;

    let key = session::neuer_token();
    crate::auth::webauthn::state::speichere_je_person(
        benutzer.id,
        key.clone(),
        crate::auth::webauthn::state::CeremonyZustand::Registrierung {
            reg,
            benutzer_id: benutzer.id,
            label,
        },
    )
    .map_err(anmeldungen_voll)?;

    let jar = jar.add(webauthn_reg_cookie(key, secure));
    Ok((jar, Json(ccr)))
}

/// POST /api/auth/webauthn/register/finish — schließt die Passkey-Registrierung ab; 404, wenn
/// `webauthn` nicht aktiv ist.
///
/// `entnehme` läuft synchron vor jedem `.await` (!Send). Ein fehlendes Cookie und ein
/// unbekannter, verbrauchter, fremder oder auf eine andere Zeremonie-Art zeigender Key sind ein
/// Zustand und enden im selben generischen 422 (`src/AGENTS.md`, Statuscode-Konvention). Eine doppelte
/// `credential_id` liefert `speichere_passkey` bereits als 409.
pub async fn webauthn_register_finish(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PeerIp(peer_ip): PeerIp,
    jar: CookieJar,
    JsonBody(body): JsonBody<RegisterPublicKeyCredential>,
) -> Result<(CookieJar, StatusCode), AppError> {
    if !webauthn_aktiv(&state.pool).await? {
        return Err(AppError::NotFound);
    }
    let webauthn = crate::auth::webauthn::webauthn().ok_or(AppError::NotFound)?;

    let key = jar
        .get(WEBAUTHN_REG_COOKIE)
        .map(|c| c.value().to_string())
        .ok_or_else(|| AppError::UnprocessableEntity("Keine laufende Registrierung".to_string()))?;

    // Synchron, Guard vor jedem folgenden `.await` freigegeben.
    let (reg, label) = match crate::auth::webauthn::state::entnehme(&key) {
        Some(crate::auth::webauthn::state::CeremonyZustand::Registrierung {
            reg,
            benutzer_id,
            label,
        }) if benutzer_id == benutzer.id => (reg, label),
        _ => {
            return Err(AppError::UnprocessableEntity(
                "Registrierung abgelaufen oder unbekannt".to_string(),
            ))
        }
    };

    // Ein Fehler hier ist ein Zeremonie-/Client-Fehler. Die `webauthn-rs`-Meldungen sind statisch
    // und PII-frei und dürfen an den Client (anders als OIDC-Details).
    let passkey = webauthn
        .finish_passkey_registration(&body, &reg)
        .map_err(|e| AppError::Validation(format!("WebAuthn-Registrierung fehlgeschlagen: {e}")))?;

    crate::auth::webauthn::storage::speichere_passkey(&state.pool, benutzer.id, &passkey, &label)
        .await?;
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::PasskeyRegistriert,
            benutzername: Some(&benutzer.benutzername),
            benutzer_id: Some(benutzer.id),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: crate::auth::provider::ID_WEBAUTHN,
        },
    )
    .await;

    let jar = jar.remove(
        Cookie::build((WEBAUTHN_REG_COOKIE, ""))
            .path("/api/auth/webauthn")
            .build(),
    );
    Ok((jar, StatusCode::CREATED))
}

/// Cookie für den Authentifizierungs-State-Key; trägt nur den Schlüssel, nie die Zeremonie.
const WEBAUTHN_AUTH_COOKIE: &str = "webauthn_auth";

/// Baut das Authentifizierungs-State-Cookie (HttpOnly, Lax, `secure` nach Transport).
fn webauthn_auth_cookie(key: String, secure: bool) -> Cookie<'static> {
    Cookie::build((WEBAUTHN_AUTH_COOKIE, key))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(secure)
        .path("/api/auth/webauthn")
        .build()
}

#[derive(Debug, Deserialize)]
pub struct WebauthnAuthStartRequest {
    pub benutzername: String,
}

/// POST /api/auth/webauthn/auth/start — beginnt eine passwortlose Passkey-Authentifizierung
/// (öffentlich); 404, wenn `webauthn` nicht aktiv ist.
///
/// **Keine Benutzer-Enumeration:** unbekannter oder inaktiver Name, Benutzer ohne Passkey und
/// jeder weitere Fehler vor dem Start enden im selben 401 (wie `password::anmelden`).
/// Protokoll-inhärent verrät `allowCredentials` Anzahl/IDs der Credentials, sobald ein Nutzer
/// Passkeys hat; verhindert wird, dass Status oder Fehlertext die Fälle unterscheiden. Der
/// discoverable Login hat diesen Tradeoff nicht.
///
/// Gedrosselt je Quelle (429, `auth/start_drossel.rs`); ist der Zeremonie-Speicher voll, 503
/// (LFH-919).
pub async fn webauthn_auth_start(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
    JsonBody(req): JsonBody<WebauthnAuthStartRequest>,
) -> Result<(CookieJar, Json<RequestChallengeResponse>), AppError> {
    if !webauthn_aktiv(&state.pool).await? {
        return Err(AppError::NotFound);
    }
    let webauthn = crate::auth::webauthn::webauthn().ok_or(AppError::NotFound)?;
    start_drosseln(peer_ip)?;
    // Wie beim Passwort-Login (LFH-921, LFH-981): getrimmt, Höchstlänge, ohne Schreibweise.
    let benutzername = crate::auth::benutzername::normalisiere(&req.benutzername)?;

    let benutzer = sqlx::query_as::<_, Benutzer>(
        "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, \
         aktiv, erstellt_at, neue_oberflaeche FROM benutzer WHERE benutzername = ? COLLATE NOCASE AND aktiv = 1",
    )
    .bind(benutzername)
    .fetch_optional(&state.pool)
    .await?;

    // Derselbe generische Fehler für alle Fälle (keine Enumeration, s. Doc oben).
    let Some(benutzer) = benutzer else {
        return Err(AppError::Unauthorized);
    };

    let passkeys =
        crate::auth::webauthn::storage::passkeys_fuer_benutzer(&state.pool, benutzer.id).await?;
    if passkeys.is_empty() {
        return Err(AppError::Unauthorized);
    }

    let (rcr, auth_state) = webauthn
        .start_passkey_authentication(&passkeys)
        .map_err(|_| AppError::Unauthorized)?;

    let key = session::neuer_token();
    crate::auth::webauthn::state::speichere(
        key.clone(),
        crate::auth::webauthn::state::CeremonyZustand::Authentifizierung(auth_state),
    )
    .map_err(anmeldungen_voll)?;

    let jar = jar.add(webauthn_auth_cookie(key, secure));
    Ok((jar, Json(rcr)))
}

/// POST /api/auth/webauthn/auth/finish — schließt die Passkey-Authentifizierung ab
/// (öffentlich). **Security-kritisch**, Reihenfolge bewusst:
///
/// 1. 404, wenn `webauthn` nicht aktiv ist.
/// 2. `entnehme` synchron vor jedem `.await` (!Send). Fehlendes Cookie, unbekannter oder
///    verbrauchter Key oder falsche Zeremonie-Art → 401.
/// 3. `finish_passkey_authentication` — prüft auch Counter/Klon (s. u.). Jeder Fehler → 401.
/// 4. Counter-Writeback: gespeicherten Passkey laden, `update_credential`, per
///    `storage::aktualisiere_counter` persistieren.
/// 5. Ein inzwischen deaktiviertes Konto bekommt trotz gültiger Signatur keine Session.
/// 6. Session anlegen, Cookie setzen, `webauthn_auth`-Cookie entfernen, 200.
///
/// Der Erfolg und jede Abweisung eines Anmeldeversuchs hinterlassen genau einen Eintrag im
/// Auth-Audit ([`audit_anmeldung`], LFH-792); eine Abweisung ohne laufende Zeremonie, ein
/// abgeschalteter Provider und Serverfehler keinen.
///
/// # Counter-Prüfung in webauthn-rs 0.5
///
/// `WebauthnBuilder::build()` setzt `require_valid_counter_value: true` fest. Ist
/// `auth_data.counter <= cred.counter` und einer der beiden > 0, liefert die Bibliothek
/// `CredentialPossibleCompromise` statt eines Ergebnisses — ein Klon/Replay scheitert, bevor
/// dieser Handler zurückschreibt; der Check wird hier nicht nachgebaut. Passkeys, die nie einen
/// Counter führen (viele synchronisierte Platform-Passkeys), überspringen den Vergleich
/// protokollbedingt.
///
/// Das Zurückschreiben ist trotzdem Pflicht: nur so sieht der nächste Versuch den höheren
/// Counter als Vergleichsbasis.
pub async fn webauthn_auth_finish(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    GeraetAngabe(geraet): GeraetAngabe,
    jar: CookieJar,
    JsonBody(body): JsonBody<PublicKeyCredential>,
) -> Result<(CookieJar, StatusCode), AppError> {
    if !webauthn_aktiv(&state.pool).await? {
        return Err(AppError::NotFound);
    }
    let webauthn = crate::auth::webauthn::webauthn().ok_or(AppError::NotFound)?;

    let key = jar.get(WEBAUTHN_AUTH_COOKIE).map(|c| c.value().to_string());
    let ergebnis =
        webauthn_auth_pruefen(&state.pool, webauthn, key, &body, geraet.as_deref()).await;
    audit_anmeldung(
        &state.pool,
        crate::auth::provider::ID_WEBAUTHN,
        peer_ip,
        ergebnis.as_ref().map(|(benutzer, _)| benutzer),
    )
    .await;
    let (benutzer, token) = ergebnis.map_err(|abgewiesen| abgewiesen.fehler)?;

    let jar = replace_sitzung_cookie(&state, jar, benutzer.id, token, secure).await?;
    let jar = jar.remove(
        Cookie::build((WEBAUTHN_AUTH_COOKIE, ""))
            .path("/api/auth/webauthn")
            .build(),
    );
    Ok((jar, StatusCode::OK))
}

/// Schritte 2–6 von [`webauthn_auth_finish`]: liefert Benutzer und Session-Token.
async fn webauthn_auth_pruefen(
    pool: &SqlitePool,
    webauthn: &webauthn_rs::prelude::Webauthn,
    key: Option<String>,
    body: &PublicKeyCredential,
    geraet: Option<&str>,
) -> Result<(Benutzer, String), Abgewiesen> {
    // Ohne Cookie oder mit unbekanntem Key lief keine Zeremonie: kein Eintrag.
    let key = key.ok_or_else(Abgewiesen::ohne_spur)?;

    // Synchron, Guard vor jedem folgenden `.await` freigegeben (Punkt 2).
    let auth_state = match crate::auth::webauthn::state::entnehme(&key) {
        Some(crate::auth::webauthn::state::CeremonyZustand::Authentifizierung(auth_state)) => {
            auth_state
        }
        _ => return Err(Abgewiesen::ohne_spur()),
    };

    // Counter-/Klon-Check in der Bibliothek, s. Doc oben.
    let auth_result = match webauthn.finish_passkey_authentication(body, &auth_state) {
        Ok(r) => r,
        Err(WebauthnError::CredentialPossibleCompromise) => {
            // Nur ins Log (Signal für ein mögliches Klon-Gerät); der Client bekommt das generische
            // 401.
            tracing::warn!("WebAuthn-Login abgelehnt: möglicher Klon (Counter-Regression) erkannt");
            return Err(Abgewiesen::anonym());
        }
        Err(_) => return Err(Abgewiesen::anonym()),
    };

    // Counter-Writeback, Punkt 4.
    let gefunden = crate::auth::webauthn::storage::passkey_je_credential_id(
        pool,
        auth_result.cred_id().as_ref(),
    )
    .await?;
    let Some((benutzer_id, mut passkey)) = gefunden else {
        return Err(Abgewiesen::anonym());
    };

    // `update_credential` liefert `None` nur bei `cred_id`-Mismatch — unerreichbar, weil der
    // Passkey über genau diese `cred_id` geladen wurde. Deshalb 500 statt 401.
    if passkey.update_credential(&auth_result).is_none() {
        return Err(AppError::Internal(
            "WebAuthn: credential_id-Mismatch beim Counter-Update".to_string(),
        )
        .into());
    }
    crate::auth::webauthn::storage::aktualisiere_counter(pool, &passkey).await?;

    let benutzer = sqlx::query_as::<_, Benutzer>(
        "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, \
         aktiv, erstellt_at, neue_oberflaeche FROM benutzer WHERE id = ?",
    )
    .bind(benutzer_id)
    .fetch_optional(pool)
    .await?;

    // Deaktiviertes Konto → keine Session (Punkt 5).
    let Some(benutzer) = benutzer else {
        return Err(Abgewiesen::anonym());
    };
    if !benutzer.aktiv {
        return Err(Abgewiesen::fuer(benutzer));
    }

    let token = session::anlegen(pool, benutzer.id, geraet, Anmeldeweg::Webauthn).await?;
    Ok((benutzer, token))
}

/// Cookie für den discoverable-State-Key (LFH-313). Ein eigener Name, damit benutzergebundene
/// und discoverable Flows schon transportseitig disjunkt sind.
const WEBAUTHN_DISC_COOKIE: &str = "webauthn_disc";

/// Baut das discoverable-State-Cookie (analog `webauthn_auth_cookie`).
fn webauthn_disc_cookie(key: String, secure: bool) -> Cookie<'static> {
    Cookie::build((WEBAUTHN_DISC_COOKIE, key))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(secure)
        .path("/api/auth/webauthn")
        .build()
}

/// POST /api/auth/webauthn/discoverable/start — beginnt eine **usernameless**
/// Passkey-Zeremonie (öffentlich, LFH-313). Kein Body: der Authenticator entdeckt den Benutzer
/// selbst, die Antwort verrät nichts über Konten oder Passkeys. 404, wenn `webauthn` nicht aktiv
/// ist. Gedrosselt je Quelle (429, `auth/start_drossel.rs`); ist der Zeremonie-Speicher voll, 503
/// (LFH-919).
///
/// `mediation` wird auf `None` gesetzt: die Bibliothek setzt `Conditional` (Autofill), gewollt
/// ist der Button-Flow. Das Frontend reicht ohnehin nur `rcr.publicKey` weiter; das Nullen
/// sichert ein künftiges Frontend ab, das den ganzen Wrapper übergäbe.
pub async fn webauthn_discoverable_start(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
) -> Result<(CookieJar, Json<RequestChallengeResponse>), AppError> {
    if !webauthn_aktiv(&state.pool).await? {
        return Err(AppError::NotFound);
    }
    let webauthn = crate::auth::webauthn::webauthn().ok_or(AppError::NotFound)?;
    start_drosseln(peer_ip)?;

    // Ohne Nutzerbezug ist ein Fehler hier ein echter Serverfehler (500).
    let (mut rcr, disc_state) = webauthn.start_discoverable_authentication().map_err(|e| {
        AppError::Internal(format!("WebAuthn-Discoverable-Start fehlgeschlagen: {e}"))
    })?;
    rcr.mediation = None;

    let key = session::neuer_token();
    crate::auth::webauthn::state::speichere(
        key.clone(),
        crate::auth::webauthn::state::CeremonyZustand::AuthentifizierungDiscoverable(disc_state),
    )
    .map_err(anmeldungen_voll)?;

    let jar = jar.add(webauthn_disc_cookie(key, secure));
    Ok((jar, Json(rcr)))
}

/// POST /api/auth/webauthn/discoverable/finish — schließt den usernameless Login ab
/// (öffentlich, LFH-313). **Security-kritisch**, Ablauf wie `webauthn_auth_finish`, außer bei
/// der Benutzer-Auflösung:
///
/// 1. 404, wenn `webauthn` aus; `entnehme` synchron und nur für die Variante
///    `AuthentifizierungDiscoverable`, sonst 401.
/// 2. `identify_discoverable_authentication` liefert User-Handle und Credential-ID aus der
///    Assertion.
/// 3. Benutzer per `benutzer_je_user_handle` (nur aktive) → sonst 401; von dessen Passkeys genau
///    den mit dieser Credential-ID nehmen, sonst 401.
/// 4. `finish_discoverable_authentication_v2` prüft Signatur und Counter/Klon; jeder Fehler → 401.
/// 5. Counter-Writeback über die genutzte `cred_id`; der darüber gefundene Benutzer MUSS der
///    per Handle aufgelöste sein.
/// 6. Aktiv-Check, Session, Cookies, 200.
///
/// Der Erfolg und jede Abweisung eines Anmeldeversuchs hinterlassen genau einen Eintrag im
/// Auth-Audit ([`audit_anmeldung`], LFH-792); eine Abweisung ohne laufende Zeremonie, ein
/// abgeschalteter Provider und Serverfehler keinen.
pub async fn webauthn_discoverable_finish(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    GeraetAngabe(geraet): GeraetAngabe,
    jar: CookieJar,
    JsonBody(body): JsonBody<PublicKeyCredential>,
) -> Result<(CookieJar, StatusCode), AppError> {
    if !webauthn_aktiv(&state.pool).await? {
        return Err(AppError::NotFound);
    }
    let webauthn = crate::auth::webauthn::webauthn().ok_or(AppError::NotFound)?;

    let key = jar.get(WEBAUTHN_DISC_COOKIE).map(|c| c.value().to_string());
    let ergebnis =
        webauthn_discoverable_pruefen(&state.pool, webauthn, key, &body, geraet.as_deref()).await;
    audit_anmeldung(
        &state.pool,
        crate::auth::provider::ID_WEBAUTHN,
        peer_ip,
        ergebnis.as_ref().map(|(benutzer, _)| benutzer),
    )
    .await;
    let (benutzer, token) = ergebnis.map_err(|abgewiesen| abgewiesen.fehler)?;

    let jar = replace_sitzung_cookie(&state, jar, benutzer.id, token, secure).await?;
    let jar = jar.remove(
        Cookie::build((WEBAUTHN_DISC_COOKIE, ""))
            .path("/api/auth/webauthn")
            .build(),
    );
    Ok((jar, StatusCode::OK))
}

/// Schritte 1–6 von [`webauthn_discoverable_finish`] ohne den Provider-Check: liefert Benutzer
/// und Session-Token.
async fn webauthn_discoverable_pruefen(
    pool: &SqlitePool,
    webauthn: &webauthn_rs::prelude::Webauthn,
    key: Option<String>,
    body: &PublicKeyCredential,
    geraet: Option<&str>,
) -> Result<(Benutzer, String), Abgewiesen> {
    // Ohne Cookie oder mit unbekanntem Key lief keine Zeremonie: kein Eintrag.
    let key = key.ok_or_else(Abgewiesen::ohne_spur)?;

    // Synchron, Guard vor jedem folgenden `.await` freigegeben.
    let disc_state = match crate::auth::webauthn::state::entnehme(&key) {
        Some(crate::auth::webauthn::state::CeremonyZustand::AuthentifizierungDiscoverable(s)) => s,
        _ => return Err(Abgewiesen::ohne_spur()),
    };

    let Ok((handle, cred_id)) = webauthn.identify_discoverable_authentication(body) else {
        return Err(Abgewiesen::anonym());
    };

    // Unbekannt oder inaktiv → generischer 401.
    let benutzer_id = crate::auth::webauthn::benutzer_je_user_handle(pool, handle)
        .await?
        .ok_or_else(Abgewiesen::anonym)?;

    // Genau der Passkey des Benutzers, dessen Credential-ID der Browser meldet; einen anderen
    // nimmt `finish_discoverable_authentication_v2` nicht an. Kein Treffer → 401.
    let passkeys =
        crate::auth::webauthn::storage::passkeys_fuer_benutzer(pool, benutzer_id).await?;
    let Some(passkey) = passkeys
        .into_iter()
        .find(|p| p.cred_id().as_slice() == cred_id)
    else {
        return Err(Abgewiesen::anonym());
    };
    // Counter-/Klon-Check in der Bibliothek, wie im Passkey-Flow. `Passkey` reicht seinen
    // `Credential` selbst durch (`CredentialRef`); die Umwandlung `Credential::from` gäbe es nur
    // mit `danger-credential-internals`, das nur die Tests einschalten (Cargo.toml).
    let auth_result = match webauthn
        .finish_discoverable_authentication_v2(body, disc_state, &passkey)
    {
        Ok(r) => r,
        Err(WebauthnError::CredentialPossibleCompromise) => {
            tracing::warn!(
                    "WebAuthn-Discoverable-Login abgelehnt: möglicher Klon (Counter-Regression) erkannt"
                );
            return Err(Abgewiesen::anonym());
        }
        Err(_) => return Err(Abgewiesen::anonym()),
    };

    // Counter-Writeback über die genutzte `cred_id`; der gefundene Benutzer muss der per Handle
    // aufgelöste sein, sonst 401.
    let gefunden = crate::auth::webauthn::storage::passkey_je_credential_id(
        pool,
        auth_result.cred_id().as_ref(),
    )
    .await?;
    let Some((cred_benutzer_id, mut passkey)) = gefunden else {
        return Err(Abgewiesen::anonym());
    };
    if cred_benutzer_id != benutzer_id {
        return Err(Abgewiesen::anonym());
    }

    if passkey.update_credential(&auth_result).is_none() {
        return Err(AppError::Internal(
            "WebAuthn: credential_id-Mismatch beim Counter-Update".to_string(),
        )
        .into());
    }
    crate::auth::webauthn::storage::aktualisiere_counter(pool, &passkey).await?;

    let benutzer = sqlx::query_as::<_, Benutzer>(
        "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, \
         aktiv, erstellt_at, neue_oberflaeche FROM benutzer WHERE id = ?",
    )
    .bind(benutzer_id)
    .fetch_optional(pool)
    .await?;
    let Some(benutzer) = benutzer else {
        return Err(Abgewiesen::anonym());
    };
    if !benutzer.aktiv {
        return Err(Abgewiesen::fuer(benutzer));
    }

    let token = session::anlegen(pool, benutzer.id, geraet, Anmeldeweg::Webauthn).await?;
    Ok((benutzer, token))
}

/// Antwort auf `POST /api/auth/totp/enroll/start` (LFH-43, Task 4): das frisch erzeugte,
/// noch NICHT aktive TOTP-Secret. `otpauth_url` ist für den QR-Code-Scan gedacht,
/// `secret_base32` als Klartext-Fallback zum manuellen Eintragen in die Authenticator-App.
#[derive(Debug, Serialize, ToSchema)]
pub struct TotpEnrollStart {
    pub otpauth_url: String,
    pub secret_base32: String,
}

/// Body von `POST /api/auth/totp/enroll/start` (Request-DTO, handgepflegt, nicht im Codegen):
/// das aktuelle Passwort (LFH-1013).
#[derive(Debug, Deserialize)]
pub struct TotpEnrollStartRequest {
    pub passwort: String,
}

/// Body von `POST /api/auth/totp/enroll/finish` (Request-DTO, handgepflegt, nicht im Codegen).
#[derive(Debug, Deserialize)]
pub struct TotpEnrollFinishRequest {
    pub code: String,
}

/// Antwort auf `POST /api/auth/totp/enroll/finish` (LFH-43, Task 4): die frisch erzeugten
/// Recovery-Codes im KLARTEXT — werden NUR HIER, EINMALIG zurückgegeben. Ab dem nächsten
/// Request existieren nur noch ihre sha256-Hashes in `totp_recovery_code`
/// (`totp::storage::speichere_recovery_codes`); ein Verlust dieser Antwort ist nicht
/// rekonstruierbar (Betriebs-Hinweis: Frontend muss die Codes eindringlich anzeigen).
#[derive(Debug, Serialize, ToSchema)]
pub struct TotpEnrollFinish {
    pub recovery_codes: Vec<String>,
}

/// Aktueller Unix-Zeitstempel für TOTP. Tests erzeugen ihren Vergleichscode mit eigenem
/// `SystemTime::now()`; der ±1-Schritt-Skew deckt die Differenz ab.
pub(crate) fn jetzt_unix() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Meldung, wenn ein Enrollment auf ein schon aktives TOTP trifft (422, Zustand).
const TOTP_BEREITS_AKTIV: &str =
    "Zwei-Faktor-Anmeldung ist bereits aktiv; neu einrichten geht nur nach einem Admin-Reset";

/// POST /api/auth/totp/enroll/start — beginnt ein TOTP-Enrollment oder beginnt ein noch nicht
/// abgeschlossenes neu. Das neue Secret wird sofort gespeichert, aber erst `enroll/finish`
/// aktiviert MFA.
///
/// Bei aktivem TOTP → 422, nichts wird geschrieben (LFH-794): sonst schaltete jeder mit einer
/// fremden Session (unbeaufsichtigter Fükw, entwendetes Tablet) den Zweitfaktor still ab oder
/// tauschte ihn gegen seinen eigenen. Neu einrichten geht nur nach dem Admin-Reset
/// (`routes::benutzer`), wie es die Profilseite sagt. Bedingung und Schreiben stehen in EINEM
/// `UPDATE`, damit kein paralleler Abschluss dazwischenfällt.
///
/// **Das aktuelle Passwort ist Pflicht (LFH-1013).** Ohne diese Prüfung richtete dieselbe fremde
/// Session auf einem Konto OHNE TOTP ihren eigenen Authenticator ein: der Eigentümer wäre bis zum
/// Admin-Reset ausgesperrt, und die Recovery-Codes lägen beim Angreifer. Geprüft wird wie beim
/// Passwortwechsel ([`pruefe_eigenes_passwort`]), erst danach entsteht ein Secret; `enroll/finish`
/// braucht dieses Secret und prüft deshalb nicht noch einmal das Passwort, begrenzt aber Frist und
/// Versuche (LLH-2175). Statuscodes wie dort: Provider aus
/// 403, leer 400, gesperrte Quelle 429, falsch 422 (nicht 401, die Sitzung ist gültig). Ein
/// SSO-only-Konto kann kein Passwort nennen und landet bei 422; TOTP schützt ohnehin nur den
/// Passwort-Login.
///
/// **Frist und Audit (LLH-2175):** Der Start setzt `totp_einrichtung_seit` und räumt Zähler und
/// Sperre aus `totp::schutz`; `enroll/finish` nimmt das Secret nur in der Frist und für wenige
/// Versuche an. Ein falsches Passwort schreibt `zweitfaktor_einrichtung_abgewiesen` in
/// `auth_audit` (Anmeldeweg `passwort`); 400, 403 und 429 haben kein Passwort geprüft und schreiben
/// nichts, wie beim Passwortwechsel.
pub async fn totp_enroll_start(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(req): JsonBody<TotpEnrollStartRequest>,
) -> Result<Json<TotpEnrollStart>, AppError> {
    passwort_provider_aktiv(&state.pool).await?;
    // Kein `pflicht`: ein Passwort wird nicht getrimmt.
    if req.passwort.is_empty() {
        return Err(AppError::Validation(
            "Passwort darf nicht leer sein".to_string(),
        ));
    }
    match pruefe_eigenes_passwort(&state.pool, &benutzer, peer_ip, &req.passwort).await {
        Ok(()) => {}
        Err(PasswortPruefung::Falsch) => {
            tracing::warn!(
                benutzer_id = benutzer.id,
                peer_ip = ?peer_ip,
                "TOTP-Einrichtung abgewiesen: Passwort falsch"
            );
            crate::auth::audit::schreibe(
                &state.pool,
                crate::auth::audit::AuditEintrag {
                    ereignis: crate::auth::audit::Ereignis::ZweitfaktorEinrichtungAbgewiesen,
                    benutzername: Some(&benutzer.benutzername),
                    benutzer_id: Some(benutzer.id),
                    peer_ip: peer_ip.map(|ip| ip.to_string()),
                    provider: crate::auth::provider::ID_PASSWORT,
                },
            )
            .await;
            return Err(AppError::UnprocessableEntity(
                "Das Passwort stimmt nicht.".to_string(),
            ));
        }
        Err(PasswortPruefung::Fehler(e)) => return Err(e),
    }

    let secret = crate::auth::totp::neues_secret();

    // Ein neues Secret beginnt ohne verbrauchten Zeitschritt (LFH-791), mit frischer Frist und
    // leerem Zähler (LLH-2175): wer das Passwort genannt hat, wartet nicht auf eine Sperre aus
    // verworfenen Versuchen. Nur bei `totp_aktiviert = 0`; bei aktivem TOTP gehören Zähler und
    // Sperre der Anmeldung.
    let geschrieben = sqlx::query(
        "UPDATE benutzer SET totp_secret = ?, totp_letzter_schritt = NULL, \
                totp_einrichtung_seit = ?, totp_fehlversuche = 0, totp_gesperrt_bis = NULL \
         WHERE id = ? AND totp_aktiviert = 0",
    )
    .bind(&secret)
    .bind(crate::zeit::jetzt())
    .bind(benutzer.id)
    .execute(&state.pool)
    .await?
    .rows_affected();
    if geschrieben != 1 {
        return Err(AppError::UnprocessableEntity(
            TOTP_BEREITS_AKTIV.to_string(),
        ));
    }

    let otpauth_url = crate::auth::totp::otpauth_url(&secret, &benutzer.benutzername)?;
    Ok(Json(TotpEnrollStart {
        otpauth_url,
        secret_base32: secret,
    }))
}

/// Meldung, wenn `enroll/finish` keine offene Einrichtung findet: nie begonnen, abgelaufen oder
/// nach zu vielen Fehlversuchen verworfen (LLH-2175). Sie verrät, ob ein Secret offen war; bei
/// höchstens [`crate::auth::totp::schutz::MAX_FEHLVERSUCHE`] Versuchen ist das wertlos, und wer
/// einrichtet, erfährt, was zu tun ist.
const TOTP_KEINE_EINRICHTUNG: &str = "Keine offene Einrichtung. Bitte neu beginnen.";

/// POST /api/auth/totp/enroll/finish — schließt ein Enrollment ab. `totp_secret` wird frisch
/// gelesen, weil `CurrentUser` die `totp_*`-Spalten nicht trägt.
///
/// Schon aktives TOTP → 422, ohne neue Recovery-Codes (ein zweiter Abschluss ersetzte sonst die
/// gerade angezeigten). Ein gültiger Code aktiviert MFA, erzeugt zehn Klartext-Recovery-Codes und
/// ersetzt alte; MFA wird nie ohne gültigen Code aktiviert.
///
/// **Frist und Fehlversuche (LLH-2175, AUTH-04).** Das Passwort hat `enroll/start` geprüft; hier
/// schützt nur, dass das Secret geheim ist. Das trägt nur, solange Raten nicht lohnt, denn wer eine
/// fremde Sitzung hält, schickt beliebig viele Codes. Deshalb:
/// 1. Kein Secret → 422 [`TOTP_KEINE_EINRICHTUNG`]. Fehlt `totp_einrichtung_seit` oder liegt er
///    mehr als [`crate::auth::totp::schutz::EINRICHTUNG_FRIST_SEKUNDEN`] zurück → das gelesene
///    Secret verwerfen, 422 wie zuvor. Ohne Audit: kein Code geprüft.
/// 2. Der Versuch zählt vorab im Zähler aus `totp::schutz`, atomar gegen gleichzeitige Anfragen.
///    Läuft die Sperre schon, wird das Secret verworfen (422 wie in 1).
/// 3. Falscher Code → `auth_audit` `zweitfaktor_einrichtung_abgewiesen` (Anmeldeweg `totp`). Hat er
///    die Schwelle erreicht, ist das Secret verworfen (422 wie in 1), sonst 422 „Code ungültig“.
/// 4. Richtiger Code → Aktivieren und Codes speichern in EINER Transaktion (LFH-794), nur wenn das
///    gelesene Secret noch gilt: ein gleichzeitig verworfenes oder neu begonnenes aktiviert nichts.
///    Dasselbe `UPDATE` räumt den Zähler; danach `zweitfaktor_aktiviert`.
pub async fn totp_enroll_finish(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(req): JsonBody<TotpEnrollFinishRequest>,
) -> Result<Json<TotpEnrollFinish>, AppError> {
    use crate::auth::totp::schutz;

    let jetzt = jetzt_unix();
    let jetzt_i64 = i64::try_from(jetzt).unwrap_or(i64::MAX);
    let keine_einrichtung = || AppError::UnprocessableEntity(TOTP_KEINE_EINRICHTUNG.to_string());

    let (secret, aktiviert, in_frist): (Option<String>, bool, bool) = sqlx::query_as(
        "SELECT totp_secret, totp_aktiviert, \
                COALESCE(totp_einrichtung_seit >= datetime('now', ?), 0) \
         FROM benutzer WHERE id = ?",
    )
    .bind(format!("-{} seconds", schutz::EINRICHTUNG_FRIST_SEKUNDEN))
    .bind(benutzer.id)
    .fetch_one(&state.pool)
    .await?;
    if aktiviert {
        return Err(AppError::UnprocessableEntity(
            TOTP_BEREITS_AKTIV.to_string(),
        ));
    }
    let Some(secret) = secret else {
        return Err(keine_einrichtung());
    };
    if !in_frist {
        schutz::einrichtung_verwerfen(&state.pool, benutzer.id, &secret).await?;
        return Err(keine_einrichtung());
    }

    if !schutz::versuch_beginnen(&state.pool, benutzer.id, jetzt_i64).await? {
        tracing::warn!(
            benutzer_id = benutzer.id,
            peer_ip = ?peer_ip,
            "TOTP-Einrichtung verworfen: zu viele falsche Codes"
        );
        schutz::einrichtung_verwerfen(&state.pool, benutzer.id, &secret).await?;
        return Err(keine_einrichtung());
    }

    let audit = |ereignis| crate::auth::audit::AuditEintrag {
        ereignis,
        benutzername: Some(&benutzer.benutzername),
        benutzer_id: Some(benutzer.id),
        peer_ip: peer_ip.map(|ip| ip.to_string()),
        provider: crate::auth::totp::PROVIDER,
    };

    let Some(schritt) = crate::auth::totp::pruefe_code_schritt(&secret, &req.code, jetzt) else {
        tracing::warn!(
            benutzer_id = benutzer.id,
            peer_ip = ?peer_ip,
            "TOTP-Einrichtung abgewiesen: Code falsch"
        );
        crate::auth::audit::schreibe(
            &state.pool,
            audit(crate::auth::audit::Ereignis::ZweitfaktorEinrichtungAbgewiesen),
        )
        .await;
        if schutz::einrichtung_verwerfen_wenn_gesperrt(&state.pool, benutzer.id, jetzt_i64).await? {
            return Err(keine_einrichtung());
        }
        return Err(AppError::UnprocessableEntity("Code ungültig".to_string()));
    };
    let schritt = i64::try_from(schritt)
        .map_err(|_| AppError::Internal("TOTP-Zeitschritt außerhalb von i64".to_string()))?;

    let codes = crate::auth::totp::neue_recovery_codes();
    crate::write_retry!(&state.pool, |conn| {
        // Auch der Enrollment-Code gilt genau einmal (LFH-791): wer ihn beim Einrichten
        // mitliest, kommt damit nicht durch den Login (`totp::schutz`, Replay-Schutz). Zähler und
        // Sperre räumt dasselbe `UPDATE` (wie `schutz::erfolg`): ein Schritt nach dem Commit, der
        // scheitert, ließe TOTP aktiv, aber die Recovery-Codes nie beim Nutzer ankommen.
        let aktiviert = sqlx::query(
            "UPDATE benutzer SET totp_aktiviert = 1, totp_letzter_schritt = ?, \
                    totp_einrichtung_seit = NULL, totp_fehlversuche = 0, totp_gesperrt_bis = NULL \
             WHERE id = ? AND totp_aktiviert = 0 AND totp_secret = ?",
        )
        .bind(schritt)
        .bind(benutzer.id)
        .bind(&secret)
        .execute(&mut *conn)
        .await?
        .rows_affected();
        if aktiviert != 1 {
            return Err(keine_einrichtung());
        }
        crate::auth::totp::storage::speichere_recovery_codes(conn, benutzer.id, &codes).await?;
        Ok(())
    })?;

    crate::auth::audit::schreibe(
        &state.pool,
        audit(crate::auth::audit::Ereignis::ZweitfaktorAktiviert),
    )
    .await;

    Ok(Json(TotpEnrollFinish {
        recovery_codes: codes,
    }))
}

/// Body von `POST /api/auth/totp/finish` (handgepflegt). Trägt weder Passwort noch
/// Benutzername — die Identität kommt ausschließlich aus dem Pending-State.
#[derive(Debug, Deserialize)]
pub struct TotpFinishRequest {
    pub code: String,
}

/// POST /api/auth/totp/finish — zweiter Schritt des Passwort→TOTP-Logins (öffentlich,
/// **Security-kritisch**). Die Identität kommt AUSSCHLIESSLICH aus dem `mfa_pending`-State.
///
/// 1. `entnehme` synchron vor jedem `.await` (!Send) und single-use. Fehlendes Cookie oder
///    unbekannter/abgelaufener/verbrauchter Key → 401.
/// 2. `benutzer` frisch per `id` laden. Deaktiviertes Konto oder fehlendes `totp_secret` (etwa
///    nach einem Admin-Reset zwischen `login` und `finish`) → 401.
/// 3. Hat der Code die Recovery-Form (`totp::ist_recovery_form`), EIN atomarer
///    `verbrauche_recovery_code`; sonst `totp::pruefe_code_schritt` samt Replay-Schutz
///    (`schutz::schritt_annehmen`). `false` → 401, ohne zu verraten, welcher Weg scheiterte.
/// 4. Erst dann Session und Cookie, `mfa_pending` entfernen, 200 mit `BenutzerAnzeige`.
///
/// **Bremsen (LFH-791):** Eine gesperrte Quelle (`rate_limit`) bekommt 429, bevor der
/// Pending-Key verbraucht wird; ein gesperrter zweiter Faktor (`totp::schutz`) 429 vor der
/// Codeprüfung, auch für einen gültigen TOTP-Code. Jeder TOTP-Versuch zählt je Benutzer schon
/// vor der Codeprüfung (atomar mit der Sperrprüfung); Recovery-Codes zählen dort nicht und
/// sperren nicht mit. Jeder falsche Code zählt je Quelle.
/// Erst ein bestandener zweiter Faktor räumt beides — `login` räumt bei TOTP-Konten nichts.
///
/// Der Erfolg und jede Abweisung eines Anmeldeversuchs hinterlassen genau einen Eintrag im
/// Auth-Audit ([`audit_anmeldung`], LFH-792); eine Abweisung ohne laufende Zeremonie, eine
/// Sperre (429), ein abgeschalteter Provider und Serverfehler keinen.
pub async fn totp_finish(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    GeraetAngabe(geraet): GeraetAngabe,
    jar: CookieJar,
    JsonBody(req): JsonBody<TotpFinishRequest>,
) -> Result<(CookieJar, Json<LoginAntwort>), AppError> {
    quelle_pruefen(peer_ip, GesperrterWeg::Zweitfaktor)?;

    let key = jar.get(MFA_PENDING_COOKIE).map(|c| c.value().to_string());
    let ergebnis = totp_pruefen(&state.pool, key, &req.code, peer_ip, geraet.as_deref()).await;
    audit_anmeldung(
        &state.pool,
        crate::auth::totp::PROVIDER,
        peer_ip,
        ergebnis.as_ref().map(|(benutzer, _)| benutzer),
    )
    .await;
    let (benutzer, weiter) = ergebnis.map_err(|abgewiesen| abgewiesen.fehler)?;

    let jar = jar.remove(
        Cookie::build((MFA_PENDING_COOKIE, ""))
            .path("/api/auth")
            .build(),
    );
    let token = match weiter {
        NachZweitfaktor::Sitzung(token) => token,
        // Erst der zweite Faktor, dann der Wechsel (LFH-1121, Design D2).
        NachZweitfaktor::PasswortWechsel => {
            return passwort_wechsel_beginnen(jar, &benutzer, true, secure);
        }
    };
    let jar = replace_sitzung_cookie(&state, jar, benutzer.id, token, secure).await?;
    // Der Pending-State entsteht nur im TOTP-Zweig von `login`; der Status ist hier sicher `true`.
    let passkey_anzahl = crate::auth::webauthn::storage::anzahl(&state.pool, benutzer.id).await?;
    Ok((
        jar,
        Json(LoginAntwort::Angemeldet(
            benutzer.anzeige(true, passkey_anzahl),
        )),
    ))
}

/// Wie es nach bestandenem zweitem Faktor weitergeht.
enum NachZweitfaktor {
    /// Session angelegt, mit ihrem Token.
    Sitzung(String),
    /// Das Konto steht unter Änderungszwang (LFH-1121): noch keine Session.
    PasswortWechsel,
}

/// Schritte 1–4 von [`totp_finish`]: liefert Benutzer und Session-Token, oder statt des Tokens
/// den Zwischenschritt eines Kontos unter Änderungszwang (LFH-1121). Ab Schritt 2 steht der
/// Benutzer fest (er hat den Passwortschritt bestanden), und jede Abweisung nennt ihn.
async fn totp_pruefen(
    pool: &SqlitePool,
    key: Option<String>,
    code: &str,
    peer_ip: Option<std::net::IpAddr>,
    geraet: Option<&str>,
) -> Result<(Benutzer, NachZweitfaktor), Abgewiesen> {
    // Ohne Cookie oder mit unbekanntem Key lief keine Zeremonie: kein Eintrag.
    let key = key.ok_or_else(Abgewiesen::ohne_spur)?;

    // Synchron, Guard vor jedem folgenden `.await` freigegeben (Punkt 1).
    let offen = crate::auth::totp::state::entnehme(&key).ok_or_else(Abgewiesen::ohne_spur)?;
    let benutzer_id = offen.benutzer_id;

    let benutzer = sqlx::query_as::<_, Benutzer>(
        "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, \
         aktiv, erstellt_at, neue_oberflaeche FROM benutzer WHERE id = ?",
    )
    .bind(benutzer_id)
    .fetch_optional(pool)
    .await?;
    let Some(benutzer) = benutzer else {
        return Err(Abgewiesen::anonym());
    };
    if !benutzer.aktiv {
        return Err(Abgewiesen::fuer(benutzer));
    }
    // Das Passwort, das der erste Schritt geprüft hat, gilt nicht mehr (LFH-1121): etwa weil die
    // Administration dazwischen ein neues Einmalpasswort vergeben hat. Sonst führte ein ersetztes
    // Einmalpasswort samt zweitem Faktor doch noch in den Wechsel.
    if benutzer.passwort_hash != offen.passwort_hash {
        return Err(Abgewiesen::fuer(benutzer));
    }

    let secret: Option<String> =
        sqlx::query_scalar("SELECT totp_secret FROM benutzer WHERE id = ?")
            .bind(benutzer_id)
            .fetch_one(pool)
            .await?;
    let Some(secret) = secret else {
        return Err(Abgewiesen::fuer(benutzer));
    };

    let jetzt = jetzt_unix();
    let jetzt_i64 = i64::try_from(jetzt).unwrap_or(i64::MAX);

    let gueltig = if crate::auth::totp::ist_recovery_form(code) {
        // Recovery-Codes umgehen die Sperre des zweiten Faktors (s. `totp::schutz`); die Sperre
        // je Quelle in `totp_finish` gilt auch für sie.
        crate::auth::totp::storage::verbrauche_recovery_code(pool, benutzer_id, code).await?
    } else {
        // Zählt den Versuch vorab, in derselben Anweisung wie die Prüfung der Sperre: sonst kämen
        // gleichzeitige Anfragen alle an der Sperre vorbei (`schutz::versuch_beginnen`). Die
        // Sperre ist ein 429 und schreibt keinen Eintrag, wie die gesperrte Quelle beim Passwort.
        if !crate::auth::totp::schutz::versuch_beginnen(pool, benutzer_id, jetzt_i64).await? {
            tracing::warn!(
                benutzer_id,
                peer_ip = ?peer_ip,
                "Zweitfaktor abgewiesen: zu viele falsche Codes für dieses Konto"
            );
            return Err(AppError::TooManyRequests(format!(
                "Zu viele falsche Codes. Bitte in höchstens {} Minuten erneut anmelden oder einen \
                 Recovery-Code verwenden.",
                crate::auth::totp::schutz::SPERRE_SEKUNDEN / 60
            ))
            .into());
        }
        // Ein gültiger TOTP-Code gilt nur, wenn sein Zeitschritt noch nicht verbraucht ist
        // (RFC 6238 §5.2).
        match crate::auth::totp::pruefe_code_schritt(&secret, code, jetzt) {
            Some(schritt) => {
                crate::auth::totp::schutz::schritt_annehmen(pool, benutzer_id, schritt).await?
            }
            None => false,
        }
    };
    if !gueltig {
        if let Some(ip) = peer_ip {
            crate::auth::rate_limit::fehlversuch(ip, Some(&benutzer.benutzername));
        }
        tracing::warn!(
            benutzer_id,
            peer_ip = ?peer_ip,
            "Zweitfaktor fehlgeschlagen"
        );
        return Err(Abgewiesen::fuer(benutzer));
    }

    crate::auth::totp::schutz::erfolg(pool, benutzer_id).await?;
    if let Some(ip) = peer_ip {
        crate::auth::rate_limit::erfolg(ip, &benutzer.benutzername);
    }

    let wechsel_pflicht: bool =
        sqlx::query_scalar("SELECT passwort_wechsel_pflicht FROM benutzer WHERE id = ?")
            .bind(benutzer_id)
            .fetch_one(pool)
            .await?;
    if wechsel_pflicht {
        return Ok((benutzer, NachZweitfaktor::PasswortWechsel));
    }

    let token = session::anlegen(pool, benutzer.id, geraet, Anmeldeweg::Totp).await?;
    Ok((benutzer, NachZweitfaktor::Sitzung(token)))
}

/// Body von `POST /api/auth/app-code` (LFH-818).
#[derive(Debug, Deserialize)]
pub struct AppCodeAnfrage {
    pub challenge: String,
}

/// Antwort von `POST /api/auth/app-code`: der Einmalcode für den Rücksprung in die App (Mac oder iOS).
#[derive(Debug, Serialize, ToSchema)]
pub struct AppCode {
    pub code: String,
}

/// Body von `POST /api/auth/app-code/redeem` (LFH-818).
#[derive(Debug, Deserialize)]
pub struct AppCodeEinloesen {
    pub code: String,
    pub verifier: String,
}

/// POST /api/auth/app-code — stellt aus der bestehenden Browsersitzung einen Einmalcode aus,
/// gebunden an die `challenge` der macOS-Hülle (LFH-818). Die Webanwendung ruft das erst nach
/// der ausdrücklichen Bestätigung auf `/app-anmeldung` auf. Ohne Sitzung 401, `challenge` in
/// falscher Form 400.
///
/// Ein neuer Code macht den offenen Code derselben Person ungültig; sind schon
/// `huelle::state::OBERGRENZE` Codes anderer Personen offen, 429 (LFH-919).
///
/// Der Code merkt sich die ausstellende Sitzung (LLH-2176): Die eingelöste endet mit ihr. Ohne
/// eigene Sitzung (etwa ein Antrag eines Spiegels) 401.
pub async fn app_code_ausstellen(
    CurrentUser(benutzer): CurrentUser,
    AktuelleSitzung(sitzung): AktuelleSitzung,
    JsonBody(req): JsonBody<AppCodeAnfrage>,
) -> Result<Json<AppCode>, AppError> {
    let Some(SitzungKennung(sitzung_kennung)) = sitzung else {
        return Err(AppError::Unauthorized);
    };
    if !crate::auth::huelle::pkce::challenge_gueltig(&req.challenge) {
        return Err(AppError::Validation(
            "challenge muss aus 43 base64url-Zeichen bestehen".to_string(),
        ));
    }
    let code = session::neuer_token();
    crate::auth::huelle::state::speichere(
        code.clone(),
        crate::auth::huelle::state::CodeEintrag {
            benutzer_id: benutzer.id,
            challenge: req.challenge,
            sitzung_kennung,
        },
    )
    .map_err(|_| {
        tracing::warn!("Einmalcode abgewiesen: zu viele offene Codes");
        AppError::TooManyRequests("Zu viele offene Anmeldungen. Bitte kurz warten.".to_string())
    })?;
    Ok(Json(AppCode { code }))
}

/// POST /api/auth/app-code/redeem — löst einen Einmalcode mit dem `verifier` ein und legt im
/// anfragenden Cookie-Speicher (Webview der Hülle) eine eigene Sitzung an (LFH-818).
///
/// Reihenfolge: Form (400) → Sperre der Adresse (429) → Code entnehmen (damit verbraucht, gleich
/// wie es ausgeht) → `verifier`, aktives Konto und lebende ausstellende Sitzung. Die neue Sitzung
/// endet mit der ausstellenden, damit eine Kette aus Codes keine Anmeldung verlängert (LLH-2176).
/// Jedes Scheitern danach ist einheitlich 401,
/// damit die Antwort keinen Grund verrät (unbekannt, abgelaufen, verbraucht, falsch gebunden,
/// deaktiviert); Herleitung: `openspec/changes/archive/2026-09-30-lfh-818-anmeldung-im-systembrowser/design.md`,
/// Entscheidung 5.
pub async fn app_code_einloesen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    SichererTransport(secure): SichererTransport,
    GeraetAngabe(geraet): GeraetAngabe,
    jar: CookieJar,
    JsonBody(req): JsonBody<AppCodeEinloesen>,
) -> Result<(CookieJar, StatusCode), AppError> {
    use crate::auth::huelle::{pkce, state as codes, PROVIDER};

    if !codes::code_gueltig(&req.code) || !pkce::verifier_gueltig(&req.verifier) {
        return Err(AppError::Validation(
            "code oder verifier hat nicht die erwartete Form".to_string(),
        ));
    }
    if let Some(ip) = peer_ip {
        if crate::auth::rate_limit::code::ist_gesperrt(
            crate::auth::rate_limit::code::Weg::AppCode,
            ip,
        ) {
            return Err(AppError::TooManyRequests(
                "Zu viele fehlgeschlagene Anmeldeversuche. Bitte kurz warten.".to_string(),
            ));
        }
    }

    // Synchron entnommen, der Guard ist vor dem ersten `.await` frei.
    let eintrag = codes::entnehme(&req.code);
    let gebunden = eintrag
        .as_ref()
        .filter(|e| pkce::passt(&req.verifier, &e.challenge));
    let angemeldet = match gebunden {
        Some(e) => {
            let benutzer = sqlx::query_as::<_, Benutzer>(
                "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, \
             org_rolle, aktiv, erstellt_at, neue_oberflaeche FROM benutzer WHERE id = ? AND aktiv = 1",
            )
            .bind(e.benutzer_id)
            .fetch_optional(&state.pool)
            .await?;
            match benutzer {
                Some(b) => session::ende_lebender_sitzung(&state.pool, b.id, &e.sitzung_kennung)
                    .await?
                    .map(|ende| (b, ende)),
                None => None,
            }
        }
        None => None,
    };
    let Some((benutzer, ende)) = angemeldet else {
        if let Some(ip) = peer_ip {
            // Eigener Zähler des App-Codes (AUTH-12): er sperrt nicht die Passwort-Anmeldung.
            crate::auth::rate_limit::code::fehlversuch(
                crate::auth::rate_limit::code::Weg::AppCode,
                ip,
            );
        }
        tracing::warn!(peer_ip = ?peer_ip, "Anmeldung aus dem Browser abgewiesen");
        crate::auth::audit::schreibe(
            &state.pool,
            crate::auth::audit::AuditEintrag {
                ereignis: crate::auth::audit::Ereignis::LoginFehlgeschlagen,
                benutzername: None,
                benutzer_id: eintrag.map(|e| e.benutzer_id),
                peer_ip: peer_ip.map(|ip| ip.to_string()),
                provider: PROVIDER,
            },
        )
        .await;
        return Err(AppError::Unauthorized);
    };

    if let Some(ip) = peer_ip {
        crate::auth::rate_limit::erfolg(ip, &benutzer.benutzername);
    }
    // Eine übrig gebliebene Sitzung im Webview würde sonst verwaist in der Tabelle stehen.
    if let Some(alt) = session::sitzungs_token(&jar, secure) {
        let beendet = session::loeschen(&state.pool, alt).await?;
        state.live.melde_sitzung_ende(beendet);
    }
    let token = session::anlegen_bis(
        &state.pool,
        benutzer.id,
        geraet.as_deref(),
        Anmeldeweg::Systembrowser,
        &ende.hoechstens_bis,
    )
    .await?;
    let jar = jar.add(session_cookie_fuer(
        token,
        secure,
        time::Duration::seconds(ende.rest_sekunden),
    ));
    tracing::info!(
        benutzer_id = benutzer.id,
        benutzername = %crate::auth::benutzername::fuer_protokoll(&benutzer.benutzername),
        peer_ip = ?peer_ip,
        "Anmeldung aus dem Browser eingelöst"
    );
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::LoginOk,
            benutzername: Some(&benutzer.benutzername),
            benutzer_id: Some(benutzer.id),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: PROVIDER,
        },
    )
    .await;
    Ok((jar, StatusCode::NO_CONTENT))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_cookie_secure_folgt_parameter() {
        // Beide Zweige, ohne OnceLock.
        assert_eq!(session_cookie("t".into(), true).secure(), Some(true));
        assert_ne!(session_cookie("t".into(), false).secure(), Some(true));
    }

    #[test]
    fn session_cookie_heisst_unter_tls_host() {
        // LLH-2397: unter TLS `__Host-` mit allem, was das Präfix verlangt; ohne TLS der alte Name.
        let c = session_cookie("t".into(), true);
        assert_eq!(c.name(), "__Host-lifeline_sid");
        assert_eq!(c.secure(), Some(true));
        assert_eq!(c.path(), Some("/"));
        assert_eq!(c.domain(), None);
        assert_eq!(c.http_only(), Some(true));
        assert_eq!(session_cookie("t".into(), false).name(), "lifeline_sid");
        assert_eq!(
            geraet_session_cookie("t".into(), true).name(),
            "__Host-lifeline_sid"
        );
    }

    #[test]
    fn session_cookie_lebt_bis_zur_hoechstdauer() {
        // LFH-779: ohne Max-Age verwirft eine Webview das Cookie beim Neustart. LLH-2322: die
        // Sitzung gleitet bis zur Höchstdauer, das Cookie muss so lange halten.
        assert_eq!(
            session_cookie("t".into(), false).max_age(),
            Some(time::Duration::days(30))
        );
    }

    #[test]
    fn geraet_cookie_lebt_sieben_tage() {
        // LLH-2322: eine Gerätesitzung gleitet nicht; ihr Cookie bleibt bei sieben Tagen.
        assert_eq!(
            geraet_session_cookie("t".into(), false).max_age(),
            Some(time::Duration::days(7))
        );
    }

    #[test]
    fn mit_query_parameter_waehlt_trenner_nach_vorhandener_query() {
        assert_eq!(mit_query_parameter("/a", "bestaetigt=1"), "/a?bestaetigt=1");
        assert_eq!(
            mit_query_parameter("/a?x=1", "bestaetigt=1"),
            "/a?x=1&bestaetigt=1"
        );
    }

    #[test]
    fn ziel_pfad_aus_query_akzeptiert_app_lokale_pfade() {
        assert_eq!(
            ziel_pfad_aus_query(Some("/einsaetze".to_string())),
            "/einsaetze"
        );
        assert_eq!(ziel_pfad_aus_query(Some("/uhs/5".to_string())), "/uhs/5");
        assert_eq!(ziel_pfad_aus_query(Some("/".to_string())), "/");
    }

    /// Die Bestätigung für die Mac-App (LFH-818) trägt ihre `challenge` als Query; OIDC muss sie
    /// unverändert zurückführen.
    #[test]
    fn ziel_pfad_aus_query_behaelt_die_query() {
        let ziel = "/app-anmeldung?challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(ziel_pfad_aus_query(Some(ziel.to_string())), ziel);
    }

    /// Der Pfad liegt bis zum Callback im State-Speicher; ohne Grenze trüge jeder Start bis zu
    /// rund 64 KiB hinein (LFH-919).
    #[test]
    fn ziel_pfad_aus_query_faellt_bei_ueberlaenge_auf_die_vorgabe_zurueck() {
        let grenzfall = format!("/{}", "a".repeat(ZIEL_PFAD_MAX - 1));
        assert_eq!(ziel_pfad_aus_query(Some(grenzfall.clone())), grenzfall);
        let zu_lang = format!("/{}", "a".repeat(ZIEL_PFAD_MAX));
        assert_eq!(ziel_pfad_aus_query(Some(zu_lang)), "/einsaetze");
        let riesig = format!("/{}", "a".repeat(60 * 1024));
        assert_eq!(ziel_pfad_aus_query(Some(riesig)), "/einsaetze");
    }

    #[test]
    fn ziel_pfad_aus_query_lehnt_open_redirect_versuche_ab() {
        // Protokoll-relativ.
        assert_eq!(
            ziel_pfad_aus_query(Some("//evil.com".to_string())),
            "/einsaetze"
        );
        // Browser normalisieren "/\evil.com" zu einer protokoll-relativen URL.
        assert_eq!(
            ziel_pfad_aus_query(Some("/\\evil.com".to_string())),
            "/einsaetze"
        );
        assert_eq!(ziel_pfad_aus_query(Some("/x\\y".to_string())), "/einsaetze");
        // Browser entfernen Tab/CR/LF beim Parsen — "/\t/evil.com" würde zu "//evil.com".
        assert_eq!(
            ziel_pfad_aus_query(Some("/\t/evil.com".to_string())),
            "/einsaetze"
        );
        assert_eq!(
            ziel_pfad_aus_query(Some("/\r/evil.com".to_string())),
            "/einsaetze"
        );
        assert_eq!(
            ziel_pfad_aus_query(Some("/\n/evil.com".to_string())),
            "/einsaetze"
        );
        // Kein führender Slash — absolute fremde URL.
        assert_eq!(
            ziel_pfad_aus_query(Some("https://evil.com".to_string())),
            "/einsaetze"
        );
        assert_eq!(ziel_pfad_aus_query(None), "/einsaetze");
        assert_eq!(ziel_pfad_aus_query(Some(String::new())), "/einsaetze");
    }

    // ===== OIDC-state-Cookie-Bindung (LFH-277) =====

    #[test]
    fn oidc_state_cookie_ist_httponly_lax_und_pfadweit() {
        let c = baue_oidc_state_cookie("abc123".to_string(), true);
        assert_eq!(c.name(), OIDC_STATE_COOKIE_TLS);
        assert_eq!(c.domain(), None);
        assert_eq!(c.value(), "abc123");
        assert_eq!(c.http_only(), Some(true));
        // Lax, nicht Strict: der Cross-Site-Redirect vom IdP muss das Cookie mitschicken.
        assert_eq!(c.same_site(), Some(SameSite::Lax));
        assert_eq!(c.path(), Some("/"));
        assert_eq!(c.secure(), Some(true));
    }

    #[test]
    fn oidc_state_cookie_secure_folgt_parameter() {
        // Beide Zweige, ohne OnceLock.
        assert_eq!(
            baue_oidc_state_cookie("x".into(), true).secure(),
            Some(true)
        );
        assert_ne!(
            baue_oidc_state_cookie("x".into(), false).secure(),
            Some(true)
        );
    }

    #[test]
    fn oidc_state_removal_cookie_leert_wert_und_pfad() {
        let c = raeume_oidc_state_cookie(false);
        assert_eq!(c.name(), OIDC_STATE_COOKIE);
        assert_eq!(c.value(), "");
        assert_eq!(c.path(), Some("/"));
        // Unter TLS räumt es `__Host-oidc_state`; das Löschen trägt selbst `Secure` (LLH-2397).
        let c = raeume_oidc_state_cookie(true);
        assert_eq!(c.name(), OIDC_STATE_COOKIE_TLS);
        assert_eq!(c.secure(), Some(true));
        assert_eq!(c.path(), Some("/"));
    }

    #[test]
    fn oidc_state_cookie_heisst_ohne_tls_wie_bisher() {
        assert_eq!(
            baue_oidc_state_cookie("x".into(), false).name(),
            OIDC_STATE_COOKIE
        );
    }

    #[test]
    fn binding_match_nur_bei_gleichem_state() {
        assert!(oidc_state_binding_ok(Some("s1"), "s1"));
        assert!(!oidc_state_binding_ok(Some("anders"), "s1"));
        assert!(!oidc_state_binding_ok(None, "s1"));
    }

    // ===== Public-vs-Admin-Provider-Projektion (LFH-277) =====

    #[tokio::test]
    async fn public_providers_verbergen_deaktivierte_admin_zeigt_sie() {
        crate::auth::provider::registry::set_oidc_konfiguriert(true);
        let pool = crate::db::test_pool().await;
        crate::auth::provider::registry::schalten(&pool, crate::auth::provider::ID_OIDC, false)
            .await
            .unwrap();

        let public = public_provider_projektion(
            crate::auth::provider::registry::liste(&pool).await.unwrap(),
        );
        assert!(public.iter().all(|p| p.aktiviert), "public: nur aktivierte");
        assert!(
            !public.iter().any(|p| p.id == "oidc"),
            "public: deaktiviertes oidc nicht sichtbar"
        );

        let admin = crate::auth::provider::registry::liste(&pool).await.unwrap();
        assert!(
            admin.iter().any(|p| p.id == "oidc" && !p.aktiviert),
            "admin: deaktiviertes oidc sichtbar"
        );
    }

    /// Schranken, die jeden KDF-Platz sofort verweigern (wie ein volles Gate nach der Wartefrist).
    fn volles_gate() -> crate::auth::provider::password::Schranken {
        use std::sync::Arc;
        use tokio::sync::Semaphore;
        crate::auth::provider::password::Schranken {
            andrang: Arc::new(Semaphore::new(32)),
            kdf: Arc::new(Semaphore::new(0)),
            wartefrist: std::time::Duration::from_millis(20),
        }
    }

    async fn pool_mit_max() -> SqlitePool {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Max', 'max', ?)",
        )
        .bind(crate::auth::password::hash("geheim123").unwrap())
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    async fn fehlgeschlagen_im_audit(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar(
            "SELECT COUNT(*) FROM auth_audit WHERE ereignis = 'login_fehlgeschlagen'",
        )
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// Spec `passwort-anmeldung`, „Überlast in der Anmeldewelle“ (LFH-921): ein 503 aus dem
    /// KDF-Gate ist kein Fehlversuch. Mutationsprobe: mit dem alten `Err(e)`-Arm, der jeden
    /// Fehler zählte, ist die Quelle nach zehn 503 gesperrt und das Audit voll.
    #[tokio::test]
    async fn ueberlast_zaehlt_nicht_als_fehlversuch() {
        let pool = pool_mit_max().await;
        let ip: std::net::IpAddr = "198.51.100.21".parse().unwrap();

        for i in 0..12 {
            let err = passwort_pruefen(&pool, Some(ip), "max", "geheim123", &volles_gate())
                .await
                .unwrap_err();
            assert!(
                matches!(err, AppError::ServiceUnavailable(_)),
                "Versuch {i}: 503 bleibt 503, war {err:?}"
            );
        }

        assert!(
            !crate::auth::rate_limit::ist_gesperrt(ip),
            "Überlast darf die Quelle nicht sperren"
        );
        assert_eq!(fehlgeschlagen_im_audit(&pool).await, 0);
    }

    /// Akzeptanzkriterium LLH-2320: 100 gesperrte Quellen (je ein IPv6-/64), die in derselben
    /// Minute je zehnmal anfragen, schreiben je Weg genau eine WARN-Zeile; sie nennt die Zahl
    /// der gesperrten Quellen. Mutationsprobe: mit einer Zeile je Quelle stehen 100 Zeilen da.
    #[tokio::test]
    async fn gesperrte_quellen_schreiben_je_weg_eine_sammelzeile() {
        let quellen: Vec<std::net::IpAddr> = (0..100u128)
            .map(|n| std::net::Ipv6Addr::from(0x2001_0db8_2320_u128 << 80 | n << 64 | 7).into())
            .collect();
        for ip in &quellen {
            for _ in 0..crate::auth::rate_limit::MAX_FEHLVERSUCHE {
                crate::auth::rate_limit::fehlversuch(*ip, None);
            }
        }

        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let anmeldung = crate::log_drossel::Sammelzeile::neu();
        let zweitfaktor = crate::log_drossel::Sammelzeile::neu();
        for _ in 0..10 {
            for ip in &quellen {
                for (weg, drossel) in [
                    (GesperrterWeg::Anmeldung, &anmeldung),
                    (GesperrterWeg::Zweitfaktor, &zweitfaktor),
                ] {
                    let err = quelle_pruefen_mit(Some(*ip), weg, drossel).unwrap_err();
                    assert!(matches!(err, AppError::TooManyRequests(_)), "{err:?}");
                }
            }
        }
        let log = puffer.text();
        for text in [
            "Anmeldeversuch abgewiesen: zu viele Fehlversuche aus dieser Quelle",
            "Zweitfaktor abgewiesen: zu viele Fehlversuche aus dieser Quelle",
        ] {
            let zeilen: Vec<&str> = log.lines().filter(|z| z.contains(text)).collect();
            assert_eq!(zeilen.len(), 1, "{text}: {log}");
            assert!(zeilen[0].contains("WARN"), "{log}");
            assert_eq!(crate::test_log::feld(zeilen[0], "anzahl"), Some(1), "{log}");
            // Andere Tests sperren parallel weitere Quellen in derselben Tabelle.
            let quellen_feld = crate::test_log::feld(zeilen[0], "quellen");
            assert!(quellen_feld.is_some_and(|n| n >= 100), "{log}");
        }
    }

    /// LLH-2320: Anmeldung und Zweitfaktor haben je eine eigene Sammelzeile. Mutationsprobe: zeigen
    /// beide Wege auf dieselbe Drossel, verschluckt die Zeile der Anmeldung die des Zweitfaktors.
    #[test]
    fn anmeldung_und_zweitfaktor_haben_je_eine_drossel() {
        assert!(!std::ptr::eq(
            sperr_drossel(GesperrterWeg::Anmeldung),
            sperr_drossel(GesperrterWeg::Zweitfaktor)
        ));
    }

    /// Gegenprobe: ein falsches Passwort zählt weiter und steht im Audit.
    #[tokio::test]
    async fn falsches_passwort_zaehlt_weiter() {
        let pool = pool_mit_max().await;
        let ip: std::net::IpAddr = "198.51.100.22".parse().unwrap();
        let schranken = crate::auth::provider::password::Schranken::produktiv();

        for _ in 0..crate::auth::rate_limit::MAX_FEHLVERSUCHE {
            let err = passwort_pruefen(&pool, Some(ip), "Max", "falsch", &schranken)
                .await
                .unwrap_err();
            assert!(matches!(err, AppError::Unauthorized), "{err:?}");
        }

        assert!(crate::auth::rate_limit::ist_gesperrt(ip));
        assert_eq!(
            fehlgeschlagen_im_audit(&pool).await,
            crate::auth::rate_limit::MAX_FEHLVERSUCHE as i64
        );
    }
}
