//! Passkeys sehen und entfernen (LLH-2174, Spec
//! `docs/superpowers/specs/2026-11-30-oz07v00m-passkey-bestaetigung-design.md`).
//!
//! Eine Person sieht und entfernt ihre eigenen Passkeys (`/api/auth/passkeys…`), ein Admin die
//! einer Person seiner Organisation (`/api/users/{id}/passkeys…`). Entfernen braucht keine
//! Bestätigung; ein Passkey ist nur ein Weg hinein, und wer ihn loswerden will, soll das können.
//! Die Ausnahme ist die Passkey-Pflicht (ADR-0016): dort bleibt immer ein Passkey. Prüfung und
//! Löschen laufen in einer Transaktion; schlägt die Prüfung an, ändert sich nichts.

use crate::app::AppState;
use crate::auth::admin_audit::{self, AdminAktion, AdminEintrag, Ziel, ZugangsAngaben};
use crate::auth::session::{self, AdminUser, AktuelleSitzung, Auswahl, CurrentUser};
use crate::auth::webauthn::storage::{self, PasskeyZeile};
use crate::auth::{Benutzer, PASSWORT_HASH_KEIN_LOKALES, PASSWORT_HASH_SSO_ONLY};
use crate::error::AppError;
use crate::extract::{PeerIp, PfadParam};
use crate::write_retry;
use axum::extract::{Query, State};
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

/// `grund` des 422, wenn unter der Passkey-Pflicht der letzte Passkey bliebe.
pub const GRUND_LETZTER_PASSKEY: &str = "letzter_passkey_unter_pflicht";

const MELDUNG_EIGEN: &str = "Unter der Passkey-Pflicht bleibt mindestens ein Passkey. \
                             Zuerst einen neuen Passkey anlegen.";
const MELDUNG_ADMIN: &str = "Unter der Passkey-Pflicht bleibt mindestens ein Passkey. \
                             Stattdessen ein Einmalpasswort vergeben; es entfernt die Passkeys und ersetzt das Passwort.";

const MELDUNG_EIGENES_KONTO: &str = "Die eigenen Passkeys werden im Profil verwaltet.";

/// Ein Passkey in der Liste: ohne Schlüsseldaten.
#[derive(Debug, Serialize, ToSchema)]
pub struct PasskeyAnzeige {
    pub id: i64,
    #[schema(required)]
    pub label: Option<String>,
    /// UTC im SQLite-Format `YYYY-MM-DD HH:MM:SS`.
    pub created_at: String,
    /// UTC im SQLite-Format; `null`, solange der Passkey nie zur Anmeldung diente.
    #[schema(required)]
    pub last_used_at: Option<String>,
}

impl From<PasskeyZeile> for PasskeyAnzeige {
    fn from(z: PasskeyZeile) -> Self {
        Self {
            id: z.id,
            label: z.label,
            created_at: z.erstellt_at,
            last_used_at: z.zuletzt_benutzt_at,
        }
    }
}

/// Antwort der Entfernen-Routen.
#[derive(Debug, Serialize, ToSchema)]
pub struct PasskeysEntfernt {
    pub passkeys_removed: i64,
    pub sessions_ended: i64,
}

#[derive(Debug, Deserialize)]
pub struct EntfernenParams {
    /// Zusätzlich Sitzungen beenden; fehlt der Parameter, bleiben sie.
    #[serde(default)]
    end_sessions: bool,
}

/// 422, wenn das Konto unter der Pflicht steht und nach dem Löschen kein Passkey bliebe. Läuft
/// nach dem Löschen in derselben Transaktion.
///
/// Die Pflicht hält den Passwort-Login mit dem gelieferten Hash zu (ADR-0016). Ein Konto ohne
/// nutzbares lokales Passwort (`PASSWORT_HASH_SSO_ONLY`, `PASSWORT_HASH_KEIN_LOKALES`) hat keinen
/// solchen Hash; dort darf auch der letzte Passkey gehen.
async fn pruefe_pflicht(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    pflichtig: bool,
    meldung: &str,
) -> Result<(), AppError> {
    if !pflichtig {
        return Ok(());
    }
    let hash: String = sqlx::query_scalar("SELECT passwort_hash FROM benutzer WHERE id = ?")
        .bind(benutzer_id)
        .fetch_one(&mut *conn)
        .await?;
    if hash == PASSWORT_HASH_SSO_ONLY || hash == PASSWORT_HASH_KEIN_LOKALES {
        return Ok(());
    }
    if storage::anzahl(&mut *conn, benutzer_id).await? == 0 {
        return Err(AppError::UnprocessableGrund {
            meldung: meldung.into(),
            grund: GRUND_LETZTER_PASSKEY,
        });
    }
    Ok(())
}

/// GET /api/auth/passkeys — die eigenen Passkeys.
pub async fn eigene_liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<PasskeyAnzeige>>, AppError> {
    Ok(Json(liste(&state, benutzer.id).await?))
}

async fn liste(state: &AppState, benutzer_id: i64) -> Result<Vec<PasskeyAnzeige>, AppError> {
    Ok(storage::liste(&state.pool, benutzer_id)
        .await?
        .into_iter()
        .map(PasskeyAnzeige::from)
        .collect())
}

/// DELETE /api/auth/passkeys/{passkey_id}?end_sessions=bool — einen eigenen Passkey entfernen.
/// Fremde oder unbekannte ID 404; unter der Passkey-Pflicht der letzte 422. Mit `end_sessions`
/// enden in derselben Transaktion alle anderen Sitzungen der Person (wie „Alle anderen beenden“).
pub async fn eigener_entfernen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    CurrentUser(benutzer): CurrentUser,
    AktuelleSitzung(aktuell): AktuelleSitzung,
    PfadParam(passkey_id): PfadParam<i64>,
    Query(params): Query<EntfernenParams>,
) -> Result<Json<PasskeysEntfernt>, AppError> {
    let pflichtig =
        crate::instanz::stammdaten::geheimnis::is_passkey_pflichtig(&state.pool, &benutzer).await?;
    let aktuell = aktuell.map(|k| k.0);
    // Passkey und andere Sitzungen in einer Transaktion (Spec): scheitert das Beenden, bleibt der
    // Passkey, und die Person kann es wiederholen.
    let beendet = write_retry!(&state.pool, |conn| {
        if !storage::entferne(conn, benutzer.id, passkey_id).await? {
            return Err(AppError::NotFound);
        }
        pruefe_pflicht(conn, benutzer.id, pflichtig, MELDUNG_EIGEN).await?;
        if params.end_sessions {
            session::beenden_tx(conn, benutzer.id, Auswahl::AlleAusser(aktuell.as_deref())).await
        } else {
            Ok(Vec::new())
        }
    })?;
    crate::auth::audit::schreibe(
        &state.pool,
        crate::auth::audit::AuditEintrag {
            ereignis: crate::auth::audit::Ereignis::PasskeyEntfernt,
            benutzername: Some(&benutzer.benutzername),
            benutzer_id: Some(benutzer.id),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            provider: crate::auth::provider::ID_WEBAUTHN,
        },
    )
    .await;
    // Live-Ende und Spur je Sitzung wie „Alle anderen beenden“, nach dem Commit.
    let sessions_ended = i64::from(
        crate::routes::sitzung::nach_dem_beenden(&state, &benutzer, None, peer_ip, beendet)
            .await
            .beendet,
    );
    Ok(Json(PasskeysEntfernt {
        passkeys_removed: 1,
        sessions_ended,
    }))
}

/// Das Ziel einer Admin-Route: Person der eigenen Org (sonst 404), nie das eigene Konto (422,
/// wie beim Einmalpasswort). Die eigenen Passkeys verwaltet der Admin im Profil, mit dessen
/// Meldungen und ohne die eigene Sitzung zu beenden.
async fn admin_ziel(state: &AppState, admin: &Benutzer, id: i64) -> Result<Benutzer, AppError> {
    let ziel = crate::routes::benutzer::ziel_laden(&state.pool, admin, id).await?;
    if ziel.id == admin.id {
        return Err(AppError::UnprocessableEntity(MELDUNG_EIGENES_KONTO.into()));
    }
    Ok(ziel)
}

/// GET /api/users/{id}/passkeys — die Passkeys einer Person. Admin-only.
pub async fn admin_liste(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<Vec<PasskeyAnzeige>>, AppError> {
    let ziel = admin_ziel(&state, &admin, id).await?;
    Ok(Json(liste(&state, ziel.id).await?))
}

/// DELETE /api/users/{id}/passkeys/{passkey_id}?end_sessions=bool — ein Passkey einer Person.
pub async fn admin_entfernen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    AdminUser(admin): AdminUser,
    PfadParam((id, passkey_id)): PfadParam<(i64, i64)>,
    Query(params): Query<EntfernenParams>,
) -> Result<Json<PasskeysEntfernt>, AppError> {
    let ziel = admin_ziel(&state, &admin, id).await?;
    entfernen_als_admin(
        &state,
        &admin,
        &ziel,
        peer_ip,
        Some(passkey_id),
        params.end_sessions,
    )
    .await
    .map(Json)
}

/// DELETE /api/users/{id}/passkeys?end_sessions=bool — alle Passkeys einer Person. Ohne Passkeys
/// 200 mit 0; `end_sessions` beendet die Sitzungen trotzdem. Ein Spureintrag nur, wenn sich etwas
/// geändert hat.
pub async fn admin_alle_entfernen(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    AdminUser(admin): AdminUser,
    PfadParam(id): PfadParam<i64>,
    Query(params): Query<EntfernenParams>,
) -> Result<Json<PasskeysEntfernt>, AppError> {
    let ziel = admin_ziel(&state, &admin, id).await?;
    entfernen_als_admin(&state, &admin, &ziel, peer_ip, None, params.end_sessions)
        .await
        .map(Json)
}

/// Einer (`Some`) oder alle (`None`) Passkeys des Ziels, mit Pflichtprüfung, optional allen
/// Sitzungen des Kontos und einem Eintrag der Admin-Spur, in einer Transaktion.
async fn entfernen_als_admin(
    state: &AppState,
    admin: &Benutzer,
    ziel: &Benutzer,
    peer_ip: Option<std::net::IpAddr>,
    passkey_id: Option<i64>,
    end_sessions: bool,
) -> Result<PasskeysEntfernt, AppError> {
    let pflichtig =
        crate::instanz::stammdaten::geheimnis::is_passkey_pflichtig(&state.pool, ziel).await?;
    let (entfernt, beendet) = write_retry!(&state.pool, |conn| {
        let entfernt = match passkey_id {
            Some(passkey_id) => {
                if !storage::entferne(conn, ziel.id, passkey_id).await? {
                    return Err(AppError::NotFound);
                }
                1
            }
            None => storage::entferne_alle(conn, ziel.id).await?,
        };
        if entfernt > 0 {
            pruefe_pflicht(conn, ziel.id, pflichtig, MELDUNG_ADMIN).await?;
        }
        let beendet = if end_sessions {
            session::alle_loeschen(conn, ziel.id).await?
        } else {
            Vec::new()
        };
        Ok((entfernt, beendet))
    })?;
    let sessions_ended = beendet.len() as i64;
    if entfernt == 0 && sessions_ended == 0 {
        return Ok(PasskeysEntfernt {
            passkeys_removed: 0,
            sessions_ended: 0,
        });
    }
    state.live.melde_sitzung_ende(beendet);
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::PasskeysEntfernt,
            akteur: admin,
            ziel: Ziel::Benutzer {
                id: ziel.id,
                benutzername: &ziel.benutzername,
            },
            angaben: Some(ZugangsAngaben {
                // Ohne Passkeys (nur Sitzungen beendet) fehlt die Angabe statt einer 0.
                passkeys_entfernt: (entfernt > 0).then_some(entfernt),
                sitzungen_beendet: Some(sessions_ended),
                ..ZugangsAngaben::default()
            }),
            peer_ip,
        },
    )
    .await;
    Ok(PasskeysEntfernt {
        passkeys_removed: entfernt,
        sessions_ended,
    })
}
