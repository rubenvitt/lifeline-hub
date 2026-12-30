//! Bestätigung der eigenen Sitzung (LLH-2174): Wer einen Passkey anlegen will, weist sich in
//! dieser Sitzung erneut aus. Dieser Teil trägt den Passwortweg (mit Code bei aktivem zweiten
//! Faktor) und das Lesen des Fensters; der Zeitpunkt selbst steht in
//! [`crate::auth::bestaetigung`].
//!
//! **Statuscodes** (Konvention `crates/lifeline-kern/src/error.rs`): leeres Passwort 400, abgeschalteter
//! Passwort-Provider und Passkey-Pflicht 403, falsches Passwort oder falscher Code 422 (die
//! Sitzung ist gültig, ein 401 ließe die Sitzungswache abmelden), fehlender Code bei aktivem
//! zweiten Faktor 422 mit `grund: "code_noetig"`, gesperrte Quelle oder gesperrter zweiter
//! Faktor 429. Jede Abweisung eines Faktors steht als `bestaetigung_abgewiesen` im Auth-Audit;
//! ein fehlender Code ist keine Abweisung und schreibt nichts.

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use utoipa::ToSchema;
use webauthn_rs::prelude::{PublicKeyCredential, RequestChallengeResponse};

use crate::app::AppState;
use crate::auth::session::{AktuelleSitzung, CurrentUser, SichererTransport};
use crate::auth::{Benutzer, PASSWORT_HASH_KEIN_LOKALES, PASSWORT_HASH_SSO_ONLY};
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp};
use crate::routes::auth::{passwort_provider_aktiv, pruefe_eigenes_passwort, PasswortPruefung};
use crate::wire_enum::wire_enum;

wire_enum! {
    /// Weg, auf dem sich eine Person in ihrer Sitzung bestätigen kann.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum ConfirmMethod {
        Password => "password",
        Passkey => "passkey",
        Sso => "sso",
    }
}

/// Body von `POST /api/auth/confirm`.
#[derive(Debug, Deserialize, ToSchema)]
pub struct ConfirmRequest {
    pub password: String,
    /// Code des zweiten Faktors; Pflicht, wenn das Konto TOTP aktiv hat.
    pub code: Option<String>,
}

/// Antwort von `GET /api/auth/confirm`.
#[derive(Debug, Serialize, ToSchema)]
pub struct ConfirmStatus {
    /// Ende des Fensters (UTC), `null` wenn die Sitzung gerade nicht bestätigt ist.
    pub confirmed_until: Option<String>,
    /// Wege, auf denen dieses Konto sich bestätigen kann.
    pub methods: Vec<ConfirmMethod>,
    /// Ob der Passwortweg einen Code des zweiten Faktors verlangt.
    pub code_required: bool,
}

const MELDUNG_SITZUNG: &str = "Diese Sitzung lässt sich nicht bestätigen.";

/// Die Wege, auf denen sich `benutzer` bestätigen kann.
///
/// `password`: lokales Passwort vorhanden, Passwort-Provider aktiv und keine Passkey-Pflicht mit
/// Passkey (deren Hash liegt auf einem ELW, ADR-0016). `passkey`: mindestens ein Passkey und der
/// Provider `webauthn` aktiv. `sso`: OIDC-Bindung und aktiver Provider `oidc`.
pub async fn methoden(
    pool: &SqlitePool,
    benutzer: &Benutzer,
) -> Result<Vec<ConfirmMethod>, AppError> {
    let provider = crate::auth::provider::registry::liste(pool).await?;
    let aktiv = |id: &str| provider.iter().any(|p| p.id == id && p.aktiviert);
    let passkeys = crate::auth::webauthn::storage::anzahl(pool, benutzer.id).await?;
    let mut wege = Vec::new();

    let lokales_passwort = benutzer.passwort_hash != PASSWORT_HASH_SSO_ONLY
        && benutzer.passwort_hash != PASSWORT_HASH_KEIN_LOKALES;
    if lokales_passwort
        && aktiv(crate::auth::provider::ID_PASSWORT)
        && !(passkeys > 0
            && crate::instanz::stammdaten::geheimnis::is_passkey_pflichtig(pool, benutzer).await?)
    {
        wege.push(ConfirmMethod::Password);
    }
    if passkeys > 0 && aktiv(crate::auth::provider::ID_WEBAUTHN) {
        wege.push(ConfirmMethod::Passkey);
    }
    let oidc_gebunden: bool = sqlx::query_scalar(
        "SELECT oidc_subject IS NOT NULL AND oidc_subject != '' FROM benutzer WHERE id = ?",
    )
    .bind(benutzer.id)
    .fetch_one(pool)
    .await?;
    if oidc_gebunden && aktiv(crate::auth::provider::ID_OIDC) {
        wege.push(ConfirmMethod::Sso);
    }
    Ok(wege)
}

async fn abgewiesen(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    peer_ip: Option<std::net::IpAddr>,
    provider: &'static str,
) {
    crate::auth::audit::schreibe(
        pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::BestaetigungAbgewiesen,
            benutzername: Some(&benutzer.benutzername),
            benutzer_id: Some(benutzer.id),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider,
        },
    )
    .await;
}

/// GET /api/auth/confirm — bis wann die Sitzung bestätigt ist und welche Wege das Konto hat.
pub async fn status(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    AktuelleSitzung(sitzung): AktuelleSitzung,
) -> Result<Json<ConfirmStatus>, AppError> {
    let confirmed_until = match sitzung {
        Some(s) => crate::auth::bestaetigung::bestaetigt_bis(&state.pool, &s.0).await?,
        None => None,
    };
    let code_required: bool =
        sqlx::query_scalar("SELECT totp_aktiviert FROM benutzer WHERE id = ?")
            .bind(benutzer.id)
            .fetch_one(&state.pool)
            .await?;
    Ok(Json(ConfirmStatus {
        confirmed_until,
        methods: methoden(&state.pool, &benutzer).await?,
        code_required,
    }))
}

/// POST /api/auth/confirm — bestätigt die aktuelle Sitzung mit dem eigenen Passwort (und dem
/// Code des zweiten Faktors). Reihenfolge der Prüfungen siehe Moduldoku.
pub async fn bestaetigen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    AktuelleSitzung(sitzung): AktuelleSitzung,
    PeerIp(peer_ip): PeerIp,
    JsonBody(req): JsonBody<ConfirmRequest>,
) -> Result<StatusCode, AppError> {
    let Some(sitzung) = sitzung else {
        return Err(AppError::UnprocessableEntity(MELDUNG_SITZUNG.to_string()));
    };
    passwort_provider_aktiv(&state.pool).await?;
    // Kein `pflicht`: ein Passwort wird nicht getrimmt.
    if req.password.is_empty() {
        return Err(AppError::Validation(
            "Passwort darf nicht leer sein".to_string(),
        ));
    }

    match pruefe_eigenes_passwort(&state.pool, &benutzer, peer_ip, &req.password).await {
        Ok(()) => {}
        Err(PasswortPruefung::Falsch) => {
            tracing::warn!(
                benutzer_id = benutzer.id,
                peer_ip = ?peer_ip,
                "Bestätigung abgewiesen: Passwort falsch"
            );
            abgewiesen(
                &state.pool,
                &benutzer,
                peer_ip,
                crate::auth::provider::ID_PASSWORT,
            )
            .await;
            return Err(AppError::UnprocessableEntity(
                "Das Passwort stimmt nicht.".to_string(),
            ));
        }
        Err(PasswortPruefung::Fehler(e)) => return Err(e),
    }

    // Passkey-Pflicht: Passwort-Hash und TOTP-Geheimnis dieser Admins liegen auf einem ELW.
    crate::instanz::stammdaten::geheimnis::check_passkey_pflicht(&state.pool, &benutzer).await?;

    let (secret, aktiviert): (Option<String>, bool) =
        sqlx::query_as("SELECT totp_secret, totp_aktiviert FROM benutzer WHERE id = ?")
            .bind(benutzer.id)
            .fetch_one(&state.pool)
            .await?;
    if aktiviert {
        let Some(code) = req.code.as_deref().map(str::trim).filter(|c| !c.is_empty()) else {
            return Err(AppError::UnprocessableGrund {
                meldung: "Bitte den Code des zweiten Faktors angeben.".to_string(),
                grund: "code_noetig",
            });
        };
        let jetzt = crate::routes::auth::jetzt_unix();
        let jetzt_i64 = i64::try_from(jetzt).unwrap_or(i64::MAX);
        // Zählt den Versuch vorab, atomar mit der Prüfung der Sperre (`schutz::versuch_beginnen`).
        if !crate::auth::totp::schutz::versuch_beginnen(&state.pool, benutzer.id, jetzt_i64).await?
        {
            return Err(AppError::TooManyRequests(format!(
                "Zu viele falsche Codes. Bitte in höchstens {} Minuten erneut versuchen.",
                crate::auth::totp::schutz::SPERRE_SEKUNDEN / 60
            )));
        }
        let gueltig = match secret
            .as_deref()
            .and_then(|s| crate::auth::totp::pruefe_code_schritt(s, code, jetzt))
        {
            Some(schritt) => {
                crate::auth::totp::schutz::schritt_annehmen(&state.pool, benutzer.id, schritt)
                    .await?
            }
            None => false,
        };
        if !gueltig {
            if let Some(ip) = peer_ip {
                crate::auth::rate_limit::fehlversuch(ip, Some(&benutzer.benutzername));
            }
            tracing::warn!(
                benutzer_id = benutzer.id,
                peer_ip = ?peer_ip,
                "Bestätigung abgewiesen: Code falsch"
            );
            abgewiesen(
                &state.pool,
                &benutzer,
                peer_ip,
                crate::auth::provider::ID_PASSWORT,
            )
            .await;
            return Err(AppError::UnprocessableEntity("Code ungültig".to_string()));
        }
        crate::auth::totp::schutz::erfolg(&state.pool, benutzer.id).await?;
    }

    crate::auth::bestaetigung::bestaetigen(&state.pool, &sitzung.0).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Cookie mit dem Schlüssel der Bestätigungs-Zeremonie; trägt nie die Zeremonie selbst.
const WEBAUTHN_CONFIRM_COOKIE: &str = "webauthn_confirm";
const COOKIE_PFAD: &str = "/api/auth/confirm";

const MELDUNG_KEIN_PASSKEY: &str = "Für dieses Konto ist kein Passkey hinterlegt.";
const MELDUNG_ABGELAUFEN: &str = "Bestätigung abgelaufen oder unbekannt.";
const MELDUNG_PASSKEY_FEHLGESCHLAGEN: &str = "Bestätigung mit Passkey fehlgeschlagen.";

fn confirm_cookie(key: String, secure: bool) -> Cookie<'static> {
    Cookie::build((WEBAUTHN_CONFIRM_COOKIE, key))
        .http_only(true)
        .same_site(SameSite::Lax)
        .secure(secure)
        .path(COOKIE_PFAD)
        .build()
}

/// Gehört der in der Assertion genannte Passkey (`gefunden`: Besitzer laut Datenbank) der
/// Person, die bestätigt (`erwartet`)? Ein unbekannter Passkey gilt als fremd.
fn pruefe_besitz(erwartet: i64, gefunden: Option<i64>) -> Result<(), ()> {
    match gefunden {
        Some(id) if id == erwartet => Ok(()),
        _ => Err(()),
    }
}

/// POST /api/auth/confirm/passkey/start — beginnt eine Assertion über die eigenen Passkeys;
/// 404, wenn `webauthn` nicht aktiv ist, 422 ohne Passkey am Konto. Der Zustand liegt im
/// Zeremonie-Speicher, höchstens einer je Person (AUTH-07); der Client bekommt nur den
/// Schlüssel im Cookie `webauthn_confirm`.
pub async fn passkey_start(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    SichererTransport(secure): SichererTransport,
    jar: CookieJar,
) -> Result<(CookieJar, Json<RequestChallengeResponse>), AppError> {
    if !crate::routes::auth::webauthn_aktiv(&state.pool).await? {
        return Err(AppError::NotFound);
    }
    let webauthn = crate::auth::webauthn::webauthn().ok_or(AppError::NotFound)?;
    let passkeys =
        crate::auth::webauthn::storage::passkeys_fuer_benutzer(&state.pool, benutzer.id).await?;
    if passkeys.is_empty() {
        return Err(AppError::UnprocessableEntity(
            MELDUNG_KEIN_PASSKEY.to_string(),
        ));
    }
    let (rcr, auth) = webauthn
        .start_passkey_authentication(&passkeys)
        .map_err(|e| AppError::Internal(format!("WebAuthn-Start fehlgeschlagen: {e}")))?;

    let key = crate::auth::session::neuer_token();
    crate::auth::webauthn::state::speichere_je_person(
        benutzer.id,
        key.clone(),
        crate::auth::webauthn::state::CeremonyZustand::Bestaetigung {
            auth,
            benutzer_id: benutzer.id,
        },
    )
    .map_err(crate::routes::auth::anmeldungen_voll)?;
    Ok((jar.add(confirm_cookie(key, secure)), Json(rcr)))
}

/// POST /api/auth/confirm/passkey/finish — prüft die Assertion und bestätigt die Sitzung.
///
/// Reihenfolge: 404 bei inaktivem Provider; Sitzungskennung (422 ohne); Eintrag **synchron**
/// entnehmen, bevor ein `.await` läuft (!Send, `webauthn/state.rs`): fehlendes Cookie oder
/// unbekannter Eintrag 422 ohne Audit-Eintrag, denn es lief keine Zeremonie. Ab da schreibt jede
/// Abweisung (fremder Eintrag, Bibliothek lehnt ab, Passkey einer anderen Person)
/// `bestaetigung_abgewiesen`. Erfolg: Counter zurückschreiben (Klon-Erkennung, „zuletzt
/// benutzt“), dann bestätigen, 204.
pub async fn passkey_finish(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    AktuelleSitzung(sitzung): AktuelleSitzung,
    PeerIp(peer_ip): PeerIp,
    jar: CookieJar,
    JsonBody(body): JsonBody<PublicKeyCredential>,
) -> Result<(CookieJar, StatusCode), AppError> {
    if !crate::routes::auth::webauthn_aktiv(&state.pool).await? {
        return Err(AppError::NotFound);
    }
    let webauthn = crate::auth::webauthn::webauthn().ok_or(AppError::NotFound)?;
    let Some(sitzung) = sitzung else {
        return Err(AppError::UnprocessableEntity(MELDUNG_SITZUNG.to_string()));
    };

    // Synchron, vor jedem `.await`: der Guard des Speichers ist bei der Rückkehr frei.
    let eintrag = jar
        .get(WEBAUTHN_CONFIRM_COOKIE)
        .and_then(|c| crate::auth::webauthn::state::entnehme(c.value()));
    let jar = jar.remove(
        Cookie::build((WEBAUTHN_CONFIRM_COOKIE, ""))
            .path(COOKIE_PFAD)
            .build(),
    );
    let Some(crate::auth::webauthn::state::CeremonyZustand::Bestaetigung { auth, benutzer_id }) =
        eintrag
    else {
        return Err(AppError::UnprocessableEntity(
            MELDUNG_ABGELAUFEN.to_string(),
        ));
    };

    let abweisen = || async {
        tracing::warn!(
            benutzer_id = benutzer.id,
            peer_ip = ?peer_ip,
            "Bestätigung abgewiesen: Passkey"
        );
        abgewiesen(
            &state.pool,
            &benutzer,
            peer_ip,
            crate::auth::provider::ID_WEBAUTHN,
        )
        .await;
        AppError::UnprocessableEntity(MELDUNG_PASSKEY_FEHLGESCHLAGEN.to_string())
    };

    if benutzer_id != benutzer.id {
        return Err(abweisen().await);
    }
    let ergebnis = match webauthn.finish_passkey_authentication(&body, &auth) {
        Ok(r) => r,
        Err(e) => {
            if matches!(
                e,
                webauthn_rs::prelude::WebauthnError::CredentialPossibleCompromise
            ) {
                tracing::warn!(
                    benutzer_id = benutzer.id,
                    "Bestätigung abgelehnt: möglicher Klon (Counter-Regression) erkannt"
                );
            }
            return Err(abweisen().await);
        }
    };

    let gefunden = crate::auth::webauthn::storage::passkey_je_credential_id(
        &state.pool,
        ergebnis.cred_id().as_ref(),
    )
    .await?;
    if pruefe_besitz(benutzer.id, gefunden.as_ref().map(|(id, _)| *id)).is_err() {
        return Err(abweisen().await);
    }
    let Some((_, mut passkey)) = gefunden else {
        return Err(abweisen().await);
    };
    if passkey.update_credential(&ergebnis).is_none() {
        return Err(AppError::Internal(
            "WebAuthn: credential_id-Mismatch beim Counter-Update".to_string(),
        ));
    }
    crate::auth::webauthn::storage::aktualisiere_counter(&state.pool, &passkey).await?;

    crate::auth::bestaetigung::bestaetigen(&state.pool, &sitzung.0).await?;
    Ok((jar, StatusCode::NO_CONTENT))
}

#[cfg(test)]
mod tests {
    use super::pruefe_besitz;

    #[test]
    fn pruefe_besitz_laesst_den_eigenen_passkey_zu() {
        assert!(pruefe_besitz(7, Some(7)).is_ok());
    }

    #[test]
    fn pruefe_besitz_weist_fremden_passkey_ab() {
        assert!(pruefe_besitz(7, Some(8)).is_err());
    }

    #[test]
    fn pruefe_besitz_weist_unbekannten_passkey_ab() {
        assert!(pruefe_besitz(7, None).is_err());
    }
}
