//! „Beispielmail prüfen“ an einer Anbindung „Postfach“ (LLH-1195, Design-Doc
//! `docs/superpowers/specs/2026-12-24-h102pt2t-postfach-alarme-design.md`, Ziel 7).
//!
//! Liest eine Mail (Quelltext) nach den Einstellungen der Anbindung: Absender freigegeben, Profil,
//! erkannte Felder. Speichert nichts, sendet nichts, schreibt keinen Versuch und keinen Eintrag in
//! die Admin-Spur; wie „Verbindung prüfen“ nur für den Admin der eigenen Org.

use axum::extract::State;
use axum::Json;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::adapter::postfach::art::{self as postfach, Stand, CODE};
use crate::adapter::postfach::mail::{self, Absenderliste, MailProfil, MAIL_MAX};
use crate::adapter::repo::Adapter;
use crate::alarmuebernahme::freitext::Bezeichnungen;
use crate::alarmuebernahme::{AlarmArt, Einsatzort};
use crate::app::AppState;
use crate::auth::session::AdminUser;
use crate::error::AppError;
use crate::extract::{JsonBody, PfadParam};

/// Größter Body der Route: eine Mail bis [`MAIL_MAX`], als Base64 und mit Rahmen.
pub const MAIL_TEST_BODY_MAX: usize = MAIL_MAX * 4 / 3 + 64 * 1024;

/// Mails, die ein Postfach liegen ließ (Absender nicht freigegeben, zu groß, unlesbar).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct AdapterAbgewiesen {
    pub count: i64,
    /// UTC, `zeit::FORMAT`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_at: Option<String>,
    /// Absender der letzten; nur für den System-Admin (wie die Einstellungen).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_sender: Option<String>,
}

/// Die Zählung aus dem Stand eines Postfachs; `None` bei anderen Arten und ohne Abgewiesene.
pub fn abgewiesen(a: &Adapter, mit_absender: bool) -> Option<AdapterAbgewiesen> {
    if a.art != CODE {
        return None;
    }
    let z = Stand::lesen(a.art_stand.as_deref()).abgewiesen;
    (z.anzahl > 0).then(|| AdapterAbgewiesen {
        count: z.anzahl,
        last_at: z.zuletzt_at,
        last_sender: z.absender.filter(|_| mit_absender),
    })
}

/// Die Mail: als Text (eingefügter Quelltext) oder als Base64 (Datei, auch mit 8-Bit-Inhalt).
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct PostfachMailTestEingabe {
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub base64: Option<String>,
}

/// Was die Anbindung aus der Mail liest.
#[derive(Debug, Serialize, ToSchema)]
pub struct PostfachMailTest {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sender: Option<String>,
    /// Der Absender steht in der Liste der Anbindung.
    pub sender_allowed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    pub profile: MailProfil,
    /// Name des gelesenen Anhangs (Anhangprofile).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attachment: Option<String>,
    /// Was erkannt wurde; fehlt, wenn die Mail nichts Brauchbares trägt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alarm: Option<PostfachMailTestAlarm>,
}

/// Die erkannten Felder in der Normalform.
#[derive(Debug, Serialize, ToSchema)]
pub struct PostfachMailTestAlarm {
    pub kind: AlarmArt,
    pub is_test: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub external_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einsatznummer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stichwort: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldung: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldebild: Option<String>,
    pub ort: Einsatzort,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lat: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lon: Option<f64>,
    /// UTC, `zeit::FORMAT`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alarmiert_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldender_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldender_telefon: Option<String>,
}

fn roh_aus(eingabe: PostfachMailTestEingabe) -> Result<Vec<u8>, AppError> {
    let roh = match (eingabe.text, eingabe.base64) {
        (Some(t), None) => t.into_bytes(),
        (None, Some(b)) => STANDARD
            .decode(b.split_whitespace().collect::<String>())
            .map_err(|_| AppError::Validation("base64: kein gültiges Base64".into()))?,
        _ => {
            return Err(AppError::Validation(
                "Genau eines von „text“ und „base64“ angeben".into(),
            ))
        }
    };
    if roh.iter().all(u8::is_ascii_whitespace) {
        return Err(AppError::Validation("Die Mail ist leer".into()));
    }
    if roh.len() > MAIL_MAX {
        return Err(AppError::PayloadTooLarge("Die Mail ist zu groß.".into()));
    }
    Ok(roh)
}

/// POST /api/admin/adapter/{id}/mail-test — „Beispielmail prüfen“ (nur Art `postfach`, sonst
/// 422). Speichert nichts.
pub async fn mail_test(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PfadParam(id): PfadParam<String>,
    JsonBody(eingabe): JsonBody<PostfachMailTestEingabe>,
) -> Result<Json<PostfachMailTest>, AppError> {
    let roh = roh_aus(eingabe)?;
    let mut conn = state.pool.acquire().await?;
    let a = crate::adapter::repo::load_in_org(&mut conn, admin.org_id, &id)
        .await?
        .ok_or(AppError::NotFound)?;
    if a.art != CODE {
        return Err(AppError::UnprocessableEntity(
            "Nur eine Anbindung „Postfach“ liest Mails.".into(),
        ));
    }
    let einstellungen = a.einstellungen();
    let profil = postfach::profil(&einstellungen).ok_or_else(|| {
        AppError::UnprocessableEntity("Die Anbindung hat kein gültiges Profil.".into())
    })?;
    let zone = postfach::org_zone(&mut conn, admin.org_id).await?;
    drop(conn);
    let Some(depesche) = mail::lesen(&roh) else {
        return Err(AppError::UnprocessableEntity(
            "Der Text ist keine lesbare Mail.".into(),
        ));
    };
    let liste = einstellungen
        .get("absender")
        .and_then(serde_json::Value::as_str)
        .and_then(|l| Absenderliste::lesen(l).ok());
    let sender_allowed = match (&liste, depesche.absender.as_deref()) {
        (Some(l), Some(absender)) => l.erlaubt(absender),
        _ => false,
    };
    let gedeutet = mail::deuten(&depesche, profil, &Bezeichnungen::aus(&einstellungen), zone);
    let attachment = match profil {
        MailProfil::Freitext => None,
        _ => serde_json::from_str::<serde_json::Value>(&gedeutet.inhalt.rohdaten)
            .ok()
            .and_then(|r| r.get("anhang").and_then(|n| n.as_str()).map(str::to_string)),
    };
    Ok(Json(PostfachMailTest {
        sender: depesche.absender,
        sender_allowed,
        subject: depesche.betreff,
        message_id: depesche.message_id,
        profile: profil,
        attachment,
        alarm: gedeutet.alarm.map(|a| PostfachMailTestAlarm {
            kind: a.art,
            is_test: a.is_test,
            external_id: a.external_id,
            einsatznummer: a.einsatznummer,
            stichwort: a.stichwort,
            meldung: a.meldung,
            meldebild: a.meldebild,
            ort: a.ort,
            lat: a.koordinate.map(|k| k.lat),
            lon: a.koordinate.map(|k| k.lon),
            alarmiert_at: a.alarmiert_at,
            meldender_name: a.meldender_name,
            meldender_telefon: a.meldender_telefon,
        }),
    }))
}
