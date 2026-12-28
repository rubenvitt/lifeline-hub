//! Helfergerät (LLH-2391, ADR-0153, Spec
//! `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, „Server“): das
//! eigene Handy einer helfenden Person, einmal je Organisation freigeschaltet. Es ist kein Konto
//! und hat keine Sitzung.
//!
//! - **Org-Einladung** (`helfer_org_einladung`): der Org-QR (`https://<server>/helfer-org#CODE`).
//!   Code wie die Helfer-Einladung (`geraet::code`, Crockford-Base32, nur als SHA-256), ohne
//!   Ablauf. Höchstens eine gültige je Organisation: eine neue widerruft die alte in derselben
//!   Transaktion ([`einladung_anlegen`]).
//! - **Antrag** ([`antrag_anlegen`]): Wer den Org-QR einlöst, legt ein Helfergerät im Zustand
//!   `beantragt` an und erhält den **Geräteschlüssel** (`llh_hg_` und 32 Zufallsbytes als Hex,
//!   einmal; gespeichert wird nur `hash_token`). Am Gerät steht kein Profil, nur der Name beim
//!   Antrag und der Gerätename, damit der Admin weiß, wessen Handy das ist.
//! - **Freischalten, Ablehnen, Sperren, Entsperren, Entfernen** durch den Admin der Organisation
//!   ([`schalten`], [`entfernen`]). Ein abgelehnter Antrag wird gelöscht.
//! - **Aufräumen** ([`unbenutzte_loeschen`], LLH-2454): der Aufbewahrungs-Purge löscht ein Gerät
//!   12 Monate nach dem letzten Kontakt, außer es hat eine offene Helfer-Kopplung.
//! - **Schlüssel an der Route:** [`HelferGeraetZugriff`] öffnet nur die Routen aus
//!   [`HELFERGERAET_ROUTEN`] und nur einem freigeschalteten Gerät; [`HelferGeraetSelbst`] lässt
//!   jeden Zustand durch und dient allein `GET /api/helper-devices/me`. Jede andere Route liest
//!   nur das Sitzungs-Cookie (`CurrentUser`) und antwortet einem Schlüssel ohne Cookie mit 401.
//! - Beide Tabellen sind instanzlokal und werden nicht gespiegelt.

use crate::auth::session::{hash_token, neuer_token};
use crate::error::AppError;
use crate::geraet::code;
use crate::helfer::anmeldung::check_text;
use crate::wire_enum::wire_enum;
use axum::extract::{FromRef, FromRequestParts, MatchedPath};
use axum::http::request::Parts;
use serde::{Deserialize, Serialize};
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// Präfix jedes Geräteschlüssels: in einem Log als Schlüssel eines Helfergeräts erkennbar.
pub const SCHLUESSEL_PRAEFIX: &str = "llh_hg_";

/// Längster `Authorization`-Wert nach `Bearer `, der als Schlüssel gelesen wird.
pub const SCHLUESSEL_MAX: usize = 128;

/// Längster Name beim Antrag in Zeichen (wie der Anzeigename einer Helfer-Kopplung).
pub const NAME_MAX: usize = crate::helfer::anmeldung::ANZEIGENAME_MAX;

/// Längster Gerätename in Zeichen.
pub const GERAETENAME_MAX: usize = 60;

/// Takt, in dem `zuletzt_gesehen_at` fortgeschrieben wird: eine Anfrage innerhalb einer Minute
/// nach der letzten schreibt nichts.
pub const ZULETZT_GESEHEN_TAKT_MINUTEN: i64 = 1;

/// Die Routen, die der Geräteschlüssel öffnet, als `(Methode, MatchedPath)` (ADR-0153). Eine neue
/// Route für Helfergeräte steht hier und nirgends sonst; der Extractor lehnt jede andere mit 401
/// ab.
pub const HELFERGERAET_ROUTEN: &[(&str, &str)] = &[
    ("GET", "/api/helper-devices/me"),
    ("GET", "/api/helper-devices/me/qualifications"),
    ("GET", "/api/helper-devices/me/incidents"),
    ("GET", "/api/helper-devices/me/incidents/{id}/targets"),
    ("POST", "/api/helper-devices/me/incidents/{id}/join"),
    // Sichtungen der Helfer-App: Einsätze zum Senden und Senden (LLH-2444, ADR-0156).
    ("GET", "/api/helper-devices/me/triage/incidents"),
    ("POST", "/api/helper-devices/me/incidents/{id}/triage"),
    // Rückkanal: Stand der eigenen Patienten (LLH-2451).
    ("POST", "/api/helper-devices/me/incidents/{id}/triage/state"),
    // Alarmierung (ADR-0176): Push-Anmeldung des Geräts und Live-Strom.
    ("PUT", "/api/helper-devices/me/push"),
    ("DELETE", "/api/helper-devices/me/push"),
    ("GET", "/api/helper-devices/me/live"),
    // Antworten, Zustellnachweis und Probealarm am Gerät.
    ("GET", "/api/helper-devices/me/alarms"),
    ("POST", "/api/helper-devices/me/alarms/{id}/response"),
    ("POST", "/api/helper-devices/me/alarms/{id}/delivered"),
    ("POST", "/api/helper-devices/me/test-alarm"),
];

/// Wert von `reason` im 409, wenn die Selbstanmeldung am Einsatz aus ist.
pub const GRUND_SELBSTANMELDUNG_GESCHLOSSEN: &str = "enrollment_closed";

/// Wert von `reason` im 409 des Beitretens an einem Spiegel, den die Heimat nicht vermitteln kann
/// (Direktkopplung oder ein ELW ohne die Fähigkeit `helfer_vermittlung`, LLH-2392).
pub const GRUND_VERMITTLUNG_FEHLT: &str = "relay_unsupported";

/// Höchstens so viele Geräte im Zustand `beantragt` je Organisation (LLH-2398). Wer den Org-QR
/// kennt, legt sonst mit wechselnden Adressen beliebig viele Anträge an, und echte gehen in der
/// Liste des Admins unter. Freischalten, Ablehnen und Entfernen geben sofort Platz frei.
pub const ANTRAEGE_OFFEN_MAX: i64 = 100;

/// Wert von `reason` im 422 des Antrags, wenn die Organisation [`ANTRAEGE_OFFEN_MAX`] offene
/// Anträge hat.
pub const GRUND_ANTRAEGE_VOLL: &str = "requests_limit";

/// Höchstens so viele neue Kopplungen je Helfergerät in [`BEITRITTE_FENSTER_MINUTEN`]
/// (LLH-2398): jedes Beitreten legt ein Kopplungskonto an.
pub const BEITRITTE_MAX: i64 = 10;

/// Fenster der Beitrittsdrossel in Minuten.
pub const BEITRITTE_FENSTER_MINUTEN: i64 = 60;

/// Wert von `reason` im 429 des Beitretens über [`BEITRITTE_MAX`].
pub const GRUND_BEITRITTE_GEDROSSELT: &str = "join_limit";

/// So lange nennt `GET /api/helper-devices/me` den Grund der zuletzt beendeten Kopplung
/// ([`load_letzter_ende_grund`]).
pub const LETZTES_ENDE_STUNDEN: i64 = 24;

/// Ein Spiegel-Einsatz gilt als erreichbar, wenn sich die führende Instanz in dieser Frist
/// gemeldet hat (`instanz_kopplung.zuletzt_gesehen_at`, Spec „Erreichbarkeit“: 3 min).
pub const ERREICHBAR_SEKUNDEN: i64 = 180;

wire_enum! {
    /// Zustand eines Helfergeräts. Gespeichert deutsch (`helfer_geraet.zustand`, CHECK in
    /// Migration 0414, [`GeraetZustand::spalte`]), auf dem Draht englisch.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    pub enum GeraetZustand {
        /// Beantragt, der Admin hat noch nicht freigeschaltet (`beantragt`).
        Beantragt => "pending",
        /// Freigeschaltet: der Schlüssel öffnet die Routen des Helfergeräts (`freigeschaltet`).
        Freigeschaltet => "approved",
        /// Vom Admin gesperrt (`gesperrt`).
        Gesperrt => "blocked",
    }
}

impl GeraetZustand {
    /// Wert in `helfer_geraet.zustand`.
    pub const fn spalte(self) -> &'static str {
        match self {
            GeraetZustand::Beantragt => "beantragt",
            GeraetZustand::Freigeschaltet => "freigeschaltet",
            GeraetZustand::Gesperrt => "gesperrt",
        }
    }

    /// Liest einen Wert aus `helfer_geraet.zustand`.
    pub fn aus_spalte(wert: &str) -> Option<Self> {
        Self::ALLE.into_iter().find(|z| z.spalte() == wert)
    }
}

/// Erzeugt einen neuen Geräteschlüssel: [`SCHLUESSEL_PRAEFIX`] und 32 Zufallsbytes als Hex.
pub fn neuer_schluessel() -> String {
    format!("{SCHLUESSEL_PRAEFIX}{}", neuer_token())
}

/// Prüft Name und Gerätename eines Antrags (400 leer, zu lang oder mit Steuerzeichen) und
/// liefert beide getrimmt. Der Handler ruft das vor der Schreibtransaktion,
/// [`antrag_anlegen`] noch einmal.
pub fn check_antrag(name: &str, geraetename: &str) -> Result<(String, String), AppError> {
    Ok((
        check_text(name, "Der Name", NAME_MAX)?,
        check_text(geraetename, "Der Gerätename", GERAETENAME_MAX)?,
    ))
}

/// Legt einen neuen Org-QR an und widerruft einen gültigen alten derselben Organisation. Liefert
/// den Code (8 Zeichen), den nur diese Antwort trägt.
pub async fn einladung_anlegen(
    conn: &mut SqliteConnection,
    org_id: i64,
    von: i64,
) -> Result<String, AppError> {
    einladung_widerrufen(conn, org_id).await?;
    let code = code::neu();
    sqlx::query(
        "INSERT INTO helfer_org_einladung (org_id, code_hash, erstellt_von, erstellt_at) \
         VALUES (?, ?, ?, datetime('now'))",
    )
    .bind(org_id)
    .bind(code::hash(&code))
    .bind(von)
    .execute(&mut *conn)
    .await?;
    Ok(code)
}

/// Stand des gültigen Org-QR (`GET /api/helper-devices/invitations`): wann er erstellt wurde und
/// wie oft er eingelöst ist. Den Code trägt nur die Antwort auf das Anlegen.
#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct HelferGeraetEinladungStand {
    /// Erstellt, UTC im SQLite-Format.
    pub created_at: String,
    /// Wie oft ein Antrag den Code eingelöst hat.
    pub redemptions: i64,
    /// Höchstzahl offener Anträge der Organisation ([`ANTRAEGE_OFFEN_MAX`], LLH-2398); ab ihr
    /// weist der Server neue Anträge mit 422 `requests_limit` ab.
    pub pending_limit: i64,
}

/// Der gültige (nicht widerrufene) Org-QR der Organisation; `None`, wenn es keinen gibt.
pub async fn einladung_stand(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<Option<HelferGeraetEinladungStand>, AppError> {
    Ok(sqlx::query_as(
        "SELECT erstellt_at AS created_at, einloesungen AS redemptions, ? AS pending_limit \
         FROM helfer_org_einladung WHERE org_id = ? AND widerrufen_at IS NULL",
    )
    .bind(ANTRAEGE_OFFEN_MAX)
    .bind(org_id)
    .fetch_optional(pool)
    .await?)
}

/// Führende Stelle eines Spiegels: der Name der gekoppelten Gegenstelle; `None` an einem
/// eigenen Einsatz (wie `led_by` in [`einsaetze`], dort aus derselben Spalte).
pub async fn fuehrende_gegenstelle(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Option<String>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT ik.gegenueber_name FROM einsatz_spiegel es \
         JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         JOIN instanz_kopplung ik ON ik.id = iko.kopplung_id \
         WHERE es.einsatz_id = ?",
    )
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?)
}

/// Widerruft den gültigen Org-QR der Organisation. Liefert, ob einer gültig war.
pub async fn einladung_widerrufen(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<bool, AppError> {
    let n = sqlx::query(
        "UPDATE helfer_org_einladung SET widerrufen_at = datetime('now') \
         WHERE org_id = ? AND widerrufen_at IS NULL",
    )
    .bind(org_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    Ok(n > 0)
}

/// Beantragt die Freischaltung eines Geräts mit dem Code des Org-QR und liefert
/// `(geraet_id, schluessel)`. Der Schlüssel verlässt den Server nur hier.
///
/// 400, wenn Name oder Gerätename leer, zu lang ([`NAME_MAX`], [`GERAETENAME_MAX`]) oder mit
/// Steuerzeichen sind (vor jeder Prüfung des Codes); 401 einheitlich, wenn der Code unbekannt,
/// widerrufen oder keiner ist.
pub async fn antrag_anlegen(
    conn: &mut SqliteConnection,
    code: &str,
    name: &str,
    geraetename: &str,
    geteilt: bool,
) -> Result<(i64, String), AppError> {
    let (name, geraetename) = check_antrag(name, geraetename)?;
    let code = code::normalisiere(code).ok_or(AppError::Unauthorized)?;
    let org_id: i64 = sqlx::query_scalar(
        "UPDATE helfer_org_einladung SET einloesungen = einloesungen + 1 \
         WHERE code_hash = ? AND widerrufen_at IS NULL RETURNING org_id",
    )
    .bind(code::hash(&code))
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::Unauthorized)?;
    check_antraege_frei(conn, org_id).await?;
    let schluessel = neuer_schluessel();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO helfer_geraet \
             (org_id, schluessel_hash, name_bei_antrag, geraetename, geteilt, zustand, beantragt_at) \
         VALUES (?, ?, ?, ?, ?, ?, datetime('now')) RETURNING id",
    )
    .bind(org_id)
    .bind(hash_token(&schluessel))
    .bind(&name)
    .bind(&geraetename)
    .bind(geteilt)
    .bind(GeraetZustand::Beantragt.spalte())
    .fetch_one(&mut *conn)
    .await?;
    Ok((id, schluessel))
}

/// 422 [`GRUND_ANTRAEGE_VOLL`], wenn die Organisation schon [`ANTRAEGE_OFFEN_MAX`] offene Anträge
/// hat; ein Schritt der Transaktion des Antrags, die dann zurückrollt (der Zähler des Org-QR
/// steigt nicht). Kein Fehlversuch der Adresse: das ist kein Rateversuch (LLH-2398).
async fn check_antraege_frei(conn: &mut SqliteConnection, org_id: i64) -> Result<(), AppError> {
    let offen: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM helfer_geraet WHERE org_id = ? AND zustand = ?")
            .bind(org_id)
            .bind(GeraetZustand::Beantragt.spalte())
            .fetch_one(&mut *conn)
            .await?;
    if offen < ANTRAEGE_OFFEN_MAX {
        return Ok(());
    }
    // Ein Schwall abgewiesener Anträge schreibt eine Zeile je Minute, nicht eine je Anfrage.
    static VOLL: crate::log_drossel::Sammelzeile = crate::log_drossel::Sammelzeile::neu();
    if let Some(f) = VOLL.zaehlen() {
        tracing::warn!(
            org_id,
            anzahl = f.anzahl,
            seit_s = f.seit_s,
            "Antrag eines Helfergeräts über der Obergrenze offener Anträge abgewiesen, Sammelzeile"
        );
    }
    Err(AppError::HelferAbgewiesen {
        status: axum::http::StatusCode::UNPROCESSABLE_ENTITY,
        meldung: "Bei deiner Organisation liegen zu viele offene Anträge. Bitte die Verwaltung, \
                  sie zu bearbeiten."
            .into(),
        reason: GRUND_ANTRAEGE_VOLL,
        retry_after_s: None,
    })
}

/// 429 [`GRUND_BEITRITTE_GEDROSSELT`], wenn das Gerät in den letzten
/// [`BEITRITTE_FENSTER_MINUTEN`] schon [`BEITRITTE_MAX`] Kopplungen angelegt hat (LLH-2398); ein
/// Schritt der Schreibtransaktion des Beitretens, die zwei gleichzeitige Beitritte serialisiert.
/// Gezählt aus `geraet_kopplung`, also auch nach einem Neustart und mit vermittelten Kopplungen.
/// `Retry-After` nennt die Sekunden, bis die älteste Kopplung im Fenster herausfällt.
pub async fn check_beitritt_frei(
    conn: &mut SqliteConnection,
    geraet_id: i64,
) -> Result<(), AppError> {
    let fenster = format!("-{BEITRITTE_FENSTER_MINUTEN} minutes");
    // Die BEITRITTE_MAX-jüngste Kopplung im Fenster: gibt es sie, ist die Grenze erreicht, und
    // sobald sie aus dem Fenster fällt, ist wieder Platz.
    let grenze: Option<i64> = sqlx::query_scalar(
        "SELECT CAST(strftime('%s', erstellt_at, ?) - strftime('%s', 'now') AS INTEGER) \
         FROM geraet_kopplung \
         WHERE helfer_geraet_id = ? AND erstellt_at > datetime('now', ?) \
         ORDER BY erstellt_at DESC, id DESC LIMIT 1 OFFSET ?",
    )
    .bind(format!("+{BEITRITTE_FENSTER_MINUTEN} minutes"))
    .bind(geraet_id)
    .bind(&fenster)
    .bind(BEITRITTE_MAX - 1)
    .fetch_optional(&mut *conn)
    .await?;
    let Some(sekunden) = grenze else {
        return Ok(());
    };
    Err(AppError::HelferAbgewiesen {
        status: axum::http::StatusCode::TOO_MANY_REQUESTS,
        meldung: "Zu viele Anmeldungen von diesem Gerät. Bitte später erneut versuchen.".into(),
        reason: GRUND_BEITRITTE_GEDROSSELT,
        retry_after_s: Some(u64::try_from(sekunden).unwrap_or(0).max(1)),
    })
}

/// Ein Helfergerät, wie der Admin es sieht. Der Schlüssel steht nie darin.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct HelferGeraetAnzeige {
    pub id: i64,
    /// Name, den die Person beim Antrag angegeben hat.
    pub name: String,
    pub device_name: String,
    /// Geteiltes Gerät (Bereitschaftsgerät): kein Profil am Handy.
    pub shared: bool,
    pub state: GeraetZustand,
    /// UTC im SQLite-Format.
    pub requested_at: String,
    /// Zuletzt freigeschaltet, gesperrt oder entsperrt; fehlt bei einem Antrag.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub switched_at: Option<String>,
    /// Letzte Anfrage mit dem Schlüssel (Takt [`ZULETZT_GESEHEN_TAKT_MINUTEN`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_seen_at: Option<String>,
    /// Gruppen, in denen das Gerät ist (`helfer_geraet_gruppe`), nach Kennung.
    pub group_ids: Vec<i64>,
}

#[derive(sqlx::FromRow)]
struct AnzeigeZeile {
    id: i64,
    name_bei_antrag: String,
    geraetename: String,
    geteilt: bool,
    zustand: String,
    beantragt_at: String,
    geschaltet_at: Option<String>,
    zuletzt_gesehen_at: Option<String>,
    gruppen: String,
}

fn zustand_aus(id: i64, wert: &str) -> Result<GeraetZustand, AppError> {
    GeraetZustand::aus_spalte(wert)
        .ok_or_else(|| AppError::Internal(format!("Helfergerät {id} mit Zustand {wert}")))
}

/// Alle Helfergeräte der Organisation: Anträge zuerst, dann die jüngsten.
pub async fn liste(pool: &SqlitePool, org_id: i64) -> Result<Vec<HelferGeraetAnzeige>, AppError> {
    let zeilen: Vec<AnzeigeZeile> = sqlx::query_as(
        "SELECT id, name_bei_antrag, geraetename, geteilt <> 0 AS geteilt, zustand, \
                beantragt_at, geschaltet_at, zuletzt_gesehen_at, \
                (SELECT json_group_array(gruppe_id) FROM helfer_geraet_gruppe \
                 WHERE geraet_id = helfer_geraet.id) AS gruppen \
         FROM helfer_geraet WHERE org_id = ? \
         ORDER BY zustand = 'beantragt' DESC, beantragt_at DESC, id DESC",
    )
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    zeilen
        .into_iter()
        .map(|z| {
            Ok(HelferGeraetAnzeige {
                state: zustand_aus(z.id, &z.zustand)?,
                id: z.id,
                name: z.name_bei_antrag,
                device_name: z.geraetename,
                shared: z.geteilt,
                requested_at: z.beantragt_at,
                switched_at: z.geschaltet_at,
                last_seen_at: z.zuletzt_gesehen_at,
                group_ids: serde_json::from_str(&z.gruppen).map_err(|e| {
                    AppError::Internal(format!("Gruppen von Helfergerät {}: {e}", z.id))
                })?,
            })
        })
        .collect()
}

/// Was der Admin mit einem Helfergerät tut.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Schaltung {
    /// Antrag freischalten (`beantragt` → `freigeschaltet`).
    Freischalten,
    /// Antrag ablehnen: die Zeile wird gelöscht (nur `beantragt`).
    Ablehnen,
    /// Sperren (`freigeschaltet` → `gesperrt`).
    Sperren,
    /// Entsperren (`gesperrt` → `freigeschaltet`).
    Entsperren,
}

/// Führt eine [`Schaltung`] an einem Gerät der Organisation aus und liefert, ob sich etwas
/// geändert hat (dann schreibt der Aufrufer die Admin-Spur). Steht das Gerät schon im
/// Zielzustand, ändert sich nichts (`false`).
///
/// 404 für ein unbekanntes Gerät oder eines einer anderen Organisation; 422 für einen Übergang
/// außer der Reihe (einen Antrag sperren oder entsperren, ein freigeschaltetes oder gesperrtes
/// Gerät ablehnen, ein gesperrtes freischalten statt entsperren).
pub async fn schalten(
    conn: &mut SqliteConnection,
    org_id: i64,
    geraet_id: i64,
    schaltung: Schaltung,
    von: i64,
) -> Result<bool, AppError> {
    use GeraetZustand::{Beantragt, Freigeschaltet, Gesperrt};
    let zustand: String =
        sqlx::query_scalar("SELECT zustand FROM helfer_geraet WHERE id = ? AND org_id = ?")
            .bind(geraet_id)
            .bind(org_id)
            .fetch_optional(&mut *conn)
            .await?
            .ok_or(AppError::NotFound)?;
    let zustand = zustand_aus(geraet_id, &zustand)?;
    let ziel = match (schaltung, zustand) {
        (Schaltung::Ablehnen, Beantragt) => {
            sqlx::query("DELETE FROM helfer_geraet WHERE id = ?")
                .bind(geraet_id)
                .execute(&mut *conn)
                .await?;
            return Ok(true);
        }
        (Schaltung::Freischalten, Freigeschaltet)
        | (Schaltung::Sperren, Gesperrt)
        | (Schaltung::Entsperren, Freigeschaltet) => return Ok(false),
        (Schaltung::Freischalten, Beantragt) | (Schaltung::Entsperren, Gesperrt) => Freigeschaltet,
        (Schaltung::Sperren, Freigeschaltet) => Gesperrt,
        (Schaltung::Ablehnen, _) => {
            return Err(AppError::UnprocessableEntity(
                "Nur ein Antrag lässt sich ablehnen; ein freigeschaltetes Gerät sperren oder \
                 entfernen."
                    .into(),
            ))
        }
        (Schaltung::Sperren | Schaltung::Entsperren, Beantragt) => {
            return Err(AppError::UnprocessableEntity(
                "Ein Antrag wird freigeschaltet oder abgelehnt.".into(),
            ))
        }
        (Schaltung::Freischalten, Gesperrt) => {
            return Err(AppError::UnprocessableEntity(
                "Ein gesperrtes Gerät wird entsperrt.".into(),
            ))
        }
    };
    sqlx::query(
        "UPDATE helfer_geraet SET zustand = ?, geschaltet_von = ?, geschaltet_at = datetime('now') \
         WHERE id = ?",
    )
    .bind(ziel.spalte())
    .bind(von)
    .bind(geraet_id)
    .execute(&mut *conn)
    .await?;
    // Ein gesperrtes Gerät bekommt keinen Alarm-Push mehr; Entsperren verlangt eine neue Anmeldung.
    if ziel == Gesperrt {
        sqlx::query("DELETE FROM helfer_geraet_push WHERE geraet_id = ?")
            .bind(geraet_id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(true)
}

/// Entfernt ein Gerät der Organisation in jedem Zustand; der Schlüssel gilt danach nicht mehr.
/// Eine Helfer-Kopplung, die von ihm kam, bleibt (`geraet_kopplung.helfer_geraet_id` wird NULL),
/// ebenso seine Zeilen in Helfer-Alarmen mit Name und Antwort (`helfer_alarm_empfaenger`, LLH-2573).
/// 404 für ein unbekanntes oder fremdes Gerät.
pub async fn entfernen(
    conn: &mut SqliteConnection,
    org_id: i64,
    geraet_id: i64,
) -> Result<(), AppError> {
    let n = sqlx::query("DELETE FROM helfer_geraet WHERE id = ? AND org_id = ?")
        .bind(geraet_id)
        .bind(org_id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
    if n == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Ziel der Admin-Spur für ein Helfergerät: nur seine Kennung. Die Spur ist unveränderlich und
/// hält sich 365 Tage; den Gerätenamen hat die Person eingegeben, er bleibt draußen.
pub fn spur_ziel(geraet_id: i64) -> String {
    format!("Helfergerät #{geraet_id}")
}

// ---------- Aufräumen ohne Kontakt ----------

/// Monate ohne Kontakt, nach denen der Aufbewahrungs-Purge ein Helfergerät löscht (ADR-0153,
/// LLH-2454).
pub const OHNE_KONTAKT_MONATE: u32 = 12;

/// Handelnder der Admin-Spur, wenn der Purge ein Gerät löscht (wie „Befehl am Server“).
pub const AUFRAEUMEN_AKTEUR: &str = "Aufräumen nach 12 Monaten ohne Kontakt";

/// Bedingung „ohne Kontakt seit [`OHNE_KONTAKT_MONATE`]“ für `helfer_geraet g`, mit `?1` = jetzt
/// (DB-Format) und `?2` = Monats-Modifikator. Letzter Kontakt ist der jüngste Zeitpunkt aus
/// Anfrage mit dem Schlüssel, offener Live-Verbindung des Helfer-Alarms (sie schreibt nur
/// `live_verbunden_at`), Freischaltung bzw. Sperre und Antrag. Ein Gerät mit offener
/// Helfer-Kopplung bleibt, wie alt sein letzter Kontakt auch ist.
const OHNE_KONTAKT_SQL: &str = "\
    max(COALESCE(g.zuletzt_gesehen_at, ''), COALESCE(g.live_verbunden_at, ''), \
        COALESCE(g.geschaltet_at, ''), g.beantragt_at) < datetime(?1, ?2) \
    AND NOT EXISTS (SELECT 1 FROM geraet_kopplung k \
                    WHERE k.helfer_geraet_id = g.id AND k.ansicht = 'helfer' \
                      AND k.widerrufen_at IS NULL AND k.laeuft_ab_at > ?1)";

/// Löscht die Helfergeräte jeder Organisation, die seit [`OHNE_KONTAKT_MONATE`] keinen Kontakt
/// hatten, in jedem Zustand (LLH-2454). Die Folgen sind die von [`entfernen`]. Je Gerät eine
/// Transaktion mit dem Eintrag der Admin-Spur: Aktion „Helfergerät entfernt“, Ziel nur die
/// Kennung ([`spur_ziel`]), als Handelnder [`AUFRAEUMEN_AKTEUR`]. Liefert die gelöschten Geräte
/// als `(org_id, geraet_id)`; ein Gerät, das zwischen Auswahl und Löschen Kontakt hatte, bleibt.
/// Ein Fehler an einem Gerät hält die übrigen nicht auf.
pub async fn unbenutzte_loeschen(
    pool: &SqlitePool,
    jetzt: chrono::DateTime<chrono::Utc>,
) -> Result<Vec<(i64, i64)>, AppError> {
    let jetzt_s = crate::zeit::formatiere_utc(jetzt);
    let frist = format!("-{OHNE_KONTAKT_MONATE} months");
    let faellig: Vec<(i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT g.org_id, g.id FROM helfer_geraet g WHERE {OHNE_KONTAKT_SQL} ORDER BY g.id"
    )))
    .bind(&jetzt_s)
    .bind(&frist)
    .fetch_all(pool)
    .await?;
    let mut geloescht = Vec::with_capacity(faellig.len());
    for (org_id, id) in faellig {
        let ziel = spur_ziel(id);
        let weg: Result<bool, AppError> = crate::write_retry!(pool, |conn| {
            let n = sqlx::query(sqlx::AssertSqlSafe(format!(
                "DELETE FROM helfer_geraet AS g WHERE g.id = ?3 AND {OHNE_KONTAKT_SQL}"
            )))
            .bind(&jetzt_s)
            .bind(&frist)
            .bind(id)
            .execute(&mut *conn)
            .await?
            .rows_affected();
            if n > 0 {
                crate::auth::admin_audit::schreibe_ohne_akteur_tx(
                    &mut *conn,
                    crate::auth::admin_audit::AdminAktion::HelfergeraetEntfernt,
                    org_id,
                    AUFRAEUMEN_AKTEUR,
                    crate::auth::admin_audit::Ziel::Helfergeraet(&ziel),
                )
                .await?;
            }
            Ok(n > 0)
        });
        match weg {
            Ok(true) => geloescht.push((org_id, id)),
            Ok(false) => {}
            Err(e) => tracing::warn!(geraet_id = id, "Helfergerät nicht aufgeräumt: {e}"),
        }
    }
    Ok(geloescht)
}

// ---------- Liste und Ziele des Geräts ----------

/// Ein laufender Einsatz in der Liste eines Helfergeräts (ADR-0153): nur Stichwort, Ort, Beginn
/// und führende Stelle, kein weiterer Einsatzkopf.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct HelferGeraetEinsatz {
    pub id: i64,
    /// Einsatzstichwort; ohne Stichwort die Bezeichnung des Einsatzes.
    pub keyword: String,
    /// Einsatzort als Text; fehlt ohne Ort.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    /// Beginn (`begonnen_at`), UTC im SQLite-Format.
    pub started_at: String,
    /// Führende Stelle: diese Instanz (`instanz::name`) oder bei einem Spiegel der Name der
    /// gekoppelten Gegenstelle (`instanz_kopplung.gegenueber_name`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub led_by: Option<String>,
    /// Spiegel: eine andere Instanz führt, die Heimat vermittelt die Anmeldung.
    pub relayed: bool,
    /// Die führende Stelle hat sich in den letzten [`ERREICHBAR_SEKUNDEN`] gemeldet; an einem
    /// eigenen Einsatz immer `true`.
    pub reachable: bool,
    /// Ein Beitreten ist möglich: an einem eigenen Einsatz immer, an einem Spiegel nur, wenn die
    /// Heimat ihn vermitteln kann (`vermittlung::hub::is_vermittelbar`, LLH-2392). Sonst zeigt
    /// die App „Anmeldung nur vor Ort per QR“.
    pub relay_supported: bool,
}

#[derive(sqlx::FromRow)]
struct EinsatzZeile {
    id: i64,
    keyword: String,
    location: Option<String>,
    started_at: String,
    relayed: bool,
    gegenstelle: Option<String>,
    gegenstelle_erreichbar: bool,
    vermittelbar: bool,
}

/// Ein Einsatz in der Liste „An Hub senden“ der Sichtung (LLH-2444, E8/E15).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct SichtungsZiel {
    pub id: i64,
    /// Einsatzstichwort; ohne Stichwort die Bezeichnung.
    pub keyword: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    /// Beginn (`begonnen_at`), UTC im SQLite-Format.
    pub started_at: String,
    /// Führende Stelle wie in [`HelferGeraetEinsatz::led_by`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub led_by: Option<String>,
    /// Senden direkt möglich: nur an einen Einsatz, den diese Instanz selbst führt (E8). Bleibt
    /// für einen Spiegel `false`, damit eine App vor LLH-2450 ihn weiter gesperrt zeigt.
    pub sendable: bool,
    /// Ein Spiegel, an den der Hub die Sichtungen an die führende Stelle weiterreicht (LLH-2450,
    /// ADR-0184): Das ELW hat die Fähigkeiten `helfer_vermittlung` und `helfer_sichtung`. Senden
    /// geht, die Antwort kommt erst mit einer Wiederholung (202 `relayed`).
    pub relayable: bool,
    /// Die führende Stelle hat sich in den letzten [`ERREICHBAR_SEKUNDEN`] gemeldet; an einem
    /// eigenen Einsatz immer `true`. Nur ein Hinweis, Senden geht trotzdem.
    pub reachable: bool,
}

#[derive(sqlx::FromRow)]
struct ZielZeile {
    id: i64,
    keyword: String,
    location: Option<String>,
    started_at: String,
    relayed: bool,
    gegenstelle: Option<String>,
    gegenstelle_erreichbar: bool,
    vermittelbar: bool,
}

/// Die Einsätze, an die ein Helfergerät Sichtungen senden kann (LLH-2444, E15): alle aktiven
/// der Organisation mit Modul „Personen“, unabhängig von der Selbstanmeldung, jüngster Beginn
/// zuerst. Ein Spiegel steht mit `sendable: false` darin (E8), `relayable`, wenn der Hub an
/// sein ELW weiterreicht (LLH-2450); ein eingefrorener Spiegel fehlt wie in [`einsaetze`].
pub async fn sichtungsziele(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<Vec<SichtungsZiel>, AppError> {
    let zeilen: Vec<ZielZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT e.id, COALESCE(NULLIF(TRIM(e.stichwort), ''), e.bezeichnung) AS keyword, \
                NULLIF(TRIM(e.einsatzort), '') AS location, e.begonnen_at AS started_at, \
                e.spiegel <> 0 AS relayed, ik.gegenueber_name AS gegenstelle, \
                COALESCE(ik.zustand = 'aktiv' AND ik.zuletzt_gesehen_at > datetime('now', ?), 0) \
                    AS gegenstelle_erreichbar, \
                COALESCE({} AND ik.gegenueber_helfer_sichtung <> 0, 0) AS vermittelbar \
         FROM einsatz e \
         LEFT JOIN einsatz_spiegel es ON es.einsatz_id = e.id \
         LEFT JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         LEFT JOIN instanz_kopplung ik ON ik.id = iko.kopplung_id \
         WHERE e.org_id = ? AND e.status = 'aktiv' AND e.geloescht_at IS NULL \
           AND (e.spiegel = 0 OR (es.beendet_at IS NULL AND iko.id IS NOT NULL \
                                  AND iko.widerrufen_at IS NULL)) \
         ORDER BY e.begonnen_at DESC, e.id DESC",
        crate::helfer::vermittlung::hub::KOPPLUNG_VERMITTELT_SQL
    )))
    .bind(format!("-{ERREICHBAR_SEKUNDEN} seconds"))
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    let personen = <crate::einsatz::modul::Personen as crate::einsatz::modul::ModulMarker>::KEY
        .expect("Personen ist ein Modul");
    let sichtung_vermittelbar = crate::helfer::vermittlung::sichtung::is_aktiv();
    let mut ziele = Vec::with_capacity(zeilen.len());
    for z in zeilen {
        if crate::einsatz::berechtigung::load_ausgeblendete_module(pool, z.id, org_id)
            .await?
            .contains(personen)
        {
            continue;
        }
        ziele.push(SichtungsZiel {
            id: z.id,
            keyword: z.keyword,
            location: z.location,
            started_at: z.started_at,
            led_by: if z.relayed {
                z.gegenstelle
            } else {
                Some(crate::instanz::name().to_string())
            },
            sendable: !z.relayed,
            relayable: z.relayed && z.vermittelbar && sichtung_vermittelbar,
            reachable: !z.relayed || z.gegenstelle_erreichbar,
        });
    }
    Ok(ziele)
}

/// Die laufenden Einsätze der Organisation mit offener Selbstanmeldung, eigene und Spiegel,
/// jüngster Beginn zuerst. Beendete, gelöschte, geschlossene und fremde fehlen, ebenso ein
/// eingefrorener Spiegel: sein Abgleich ist beendet (`einsatz_spiegel.beendet_at`, etwa nach einem
/// Führungswechsel an eine hier nicht gekoppelte Instanz) oder seine Org-Zuordnung widerrufen
/// bzw. entfernt. Er bleibt `aktiv`, läuft aber nicht mehr (wie `spiegel::takt`).
pub async fn einsaetze(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<Vec<HelferGeraetEinsatz>, AppError> {
    let zeilen: Vec<EinsatzZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT e.id, COALESCE(NULLIF(TRIM(e.stichwort), ''), e.bezeichnung) AS keyword, \
                NULLIF(TRIM(e.einsatzort), '') AS location, e.begonnen_at AS started_at, \
                e.spiegel <> 0 AS relayed, ik.gegenueber_name AS gegenstelle, \
                COALESCE(ik.zustand = 'aktiv' AND ik.zuletzt_gesehen_at > datetime('now', ?), 0) \
                    AS gegenstelle_erreichbar, \
                COALESCE({}, 0) AS vermittelbar \
         FROM einsatz e \
         LEFT JOIN einsatz_spiegel es ON es.einsatz_id = e.id \
         LEFT JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         LEFT JOIN instanz_kopplung ik ON ik.id = iko.kopplung_id \
         WHERE e.org_id = ? AND e.status = 'aktiv' AND e.geloescht_at IS NULL \
           AND e.helfer_selbstanmeldung = 1 \
           AND (e.spiegel = 0 OR (es.beendet_at IS NULL AND iko.id IS NOT NULL \
                                  AND iko.widerrufen_at IS NULL)) \
         ORDER BY e.begonnen_at DESC, e.id DESC",
        crate::helfer::vermittlung::hub::KOPPLUNG_VERMITTELT_SQL
    )))
    .bind(format!("-{ERREICHBAR_SEKUNDEN} seconds"))
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    let vermittlung_aktiv = crate::helfer::vermittlung::is_aktiv();
    Ok(zeilen
        .into_iter()
        .map(|z| HelferGeraetEinsatz {
            id: z.id,
            keyword: z.keyword,
            location: z.location,
            started_at: z.started_at,
            led_by: if z.relayed {
                z.gegenstelle
            } else {
                Some(crate::instanz::name().to_string())
            },
            reachable: !z.relayed || z.gegenstelle_erreichbar,
            relay_supported: !z.relayed || (vermittlung_aktiv && z.vermittelbar),
            relayed: z.relayed,
        })
        .collect())
}

/// Wie der Einsatz für die Selbstanmeldung eines Geräts steht.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SelbstanmeldungStand {
    /// Laufend, eigene Organisation, Selbstanmeldung an. `vermittelt`: ein Spiegel, den eine
    /// andere Instanz führt; Beitreten nur, wenn er vermittelbar ist
    /// (`vermittlung::hub::is_vermittelbar`), sonst 409 `relay_unsupported`.
    Offen { vermittelt: bool },
    /// Laufend, eigene Organisation, Selbstanmeldung aus (409 `enrollment_closed`).
    Geschlossen,
}

/// Prüft einen Einsatz für ein Gerät der Organisation. 404, wenn er unbekannt, beendet, gelöscht,
/// ein eingefrorener Spiegel (wie in [`einsaetze`]) oder einer anderen Organisation ist; die Antwort
/// verrät nicht, welches davon. Liest über den Pool oder in der Schreibtransaktion.
pub async fn selbstanmeldung_stand<'c, E>(
    db: E,
    org_id: i64,
    einsatz_id: i64,
) -> Result<SelbstanmeldungStand, AppError>
where
    E: sqlx::Executor<'c, Database = sqlx::Sqlite>,
{
    let (offen, vermittelt): (bool, bool) = sqlx::query_as(
        "SELECT e.helfer_selbstanmeldung <> 0, e.spiegel <> 0 FROM einsatz e \
         LEFT JOIN einsatz_spiegel es ON es.einsatz_id = e.id \
         LEFT JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         WHERE e.id = ? AND e.org_id = ? AND e.status = 'aktiv' AND e.geloescht_at IS NULL \
           AND (e.spiegel = 0 OR (es.beendet_at IS NULL AND iko.id IS NOT NULL \
                                  AND iko.widerrufen_at IS NULL))",
    )
    .bind(einsatz_id)
    .bind(org_id)
    .fetch_optional(db)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(if offen {
        SelbstanmeldungStand::Offen { vermittelt }
    } else {
        SelbstanmeldungStand::Geschlossen
    })
}

/// Eine offene Helfer-Kopplung eines Helfergeräts.
#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct OffeneKopplung {
    pub kopplung_id: i64,
    pub einsatz_id: i64,
    /// Das Gerätekonto der Kopplung; es steht als Handelnder an ihrer Abmeldung.
    pub benutzer_id: i64,
}

/// Die offenen (nicht beendeten, nicht abgelaufenen) Helfer-Kopplungen eines Helfergeräts. Es gibt
/// höchstens eine: ein neues Beitreten beendet die alte in derselben Transaktion.
pub async fn offene_kopplungen(
    conn: &mut SqliteConnection,
    geraet_id: i64,
) -> Result<Vec<OffeneKopplung>, AppError> {
    Ok(sqlx::query_as(
        "SELECT id AS kopplung_id, einsatz_id, benutzer_id FROM geraet_kopplung \
         WHERE helfer_geraet_id = ? AND ansicht = 'helfer' AND widerrufen_at IS NULL \
           AND laeuft_ab_at > datetime('now') \
         ORDER BY id",
    )
    .bind(geraet_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Der gemerkte Grund (`geraet_kopplung.ende_grund`, LLH-2392), mit dem die jüngste Helfer-Kopplung
/// des Geräts in den letzten [`LETZTES_ENDE_STUNDEN`] beendet wurde. Maßgeblich ist allein die
/// jüngste Kopplung (höchste `id`): Ist sie offen, abgelaufen oder am Status beendet (beides ohne
/// `widerrufen_at`), liegt ihr Widerruf länger zurück oder trägt sie keinen Grund (etwa ein
/// Widerruf durch die Leitung), ist es `None`. Der Grund einer älteren Kopplung gilt nie.
pub async fn load_letzter_ende_grund(
    pool: &SqlitePool,
    geraet_id: i64,
) -> Result<Option<crate::helfer::anmeldung::HelferEndeGrund>, AppError> {
    let grund: Option<Option<String>> = sqlx::query_scalar(
        "SELECT CASE WHEN widerrufen_at > datetime('now', ?) THEN ende_grund END \
         FROM geraet_kopplung \
         WHERE helfer_geraet_id = ? AND ansicht = 'helfer' \
         ORDER BY id DESC LIMIT 1",
    )
    .bind(format!("-{LETZTES_ENDE_STUNDEN} hours"))
    .bind(geraet_id)
    .fetch_optional(pool)
    .await?;
    // Ein Wert, den diese Version nicht kennt, gilt wie keiner (CHECK in Migration 0417).
    Ok(grund
        .flatten()
        .and_then(|g| crate::helfer::anmeldung::HelferEndeGrund::parse(&g)))
}

/// Prüft in der Schreibtransaktion des Aufrufers, dass das Gerät noch freigeschaltet ist. Der
/// Extractor ([`HelferGeraetZugriff`]) liest den Zustand vor der Transaktion; sperrt oder
/// entfernt der Admin das Gerät dazwischen, ist `join` 401 wie mit einem gesperrten Schlüssel,
/// nicht eine verletzte Fremdschlüssel-Bedingung (500).
pub async fn check_freigeschaltet(
    conn: &mut SqliteConnection,
    geraet_id: i64,
) -> Result<(), AppError> {
    let freigeschaltet: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM helfer_geraet WHERE id = ? AND zustand = ?)",
    )
    .bind(geraet_id)
    .bind(GeraetZustand::Freigeschaltet.spalte())
    .fetch_one(&mut *conn)
    .await?;
    if freigeschaltet {
        Ok(())
    } else {
        Err(AppError::Unauthorized)
    }
}

/// Anzeigename des Gerätekontos eines Helfergeräts (LLH-2444): Erfasser im Hub.
pub fn konto_anzeigename(geraetename: &str) -> String {
    format!("Helfer-App · {geraetename}")
}

/// Das Gerätekonto des Helfergeräts (LLH-2444, ADR-0156): Erfasser der Betroffenen, die das
/// Gerät per Sichtung sendet. Fehlt es, legt es ein Konto der Org ohne Rolle und ohne
/// Anmeldung an und merkt es sich am Gerät (`helfer_geraet.konto_id`). Auf der offenen
/// Verbindung des Aufrufers (Schreibtransaktion).
pub async fn konto_tx(conn: &mut SqliteConnection, geraet_id: i64) -> Result<i64, AppError> {
    let (konto, org_id, geraetename): (Option<i64>, i64, String) =
        sqlx::query_as("SELECT konto_id, org_id, geraetename FROM helfer_geraet WHERE id = ?")
            .bind(geraet_id)
            .fetch_optional(&mut *conn)
            .await?
            .ok_or(AppError::Unauthorized)?;
    if let Some(konto) = konto {
        return Ok(konto);
    }
    let konto = crate::geraet::repo::geraetekonto_anlegen(
        &mut *conn,
        org_id,
        &konto_anzeigename(&geraetename),
    )
    .await?;
    sqlx::query("UPDATE helfer_geraet SET konto_id = ? WHERE id = ?")
        .bind(konto)
        .bind(geraet_id)
        .execute(&mut *conn)
        .await?;
    Ok(konto)
}

// ---------- Schlüssel an der Route ----------

/// Schlüssel aus `Authorization: Bearer llh_hg_…`; `None` bei jeder anderen Form.
fn schluessel_aus(parts: &Parts) -> Option<&str> {
    parts
        .headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|s| s.starts_with(SCHLUESSEL_PRAEFIX) && s.len() <= SCHLUESSEL_MAX)
}

/// Die eine Route, an der [`HelferGeraetSelbst`] ein Gerät in jedem Zustand durchlässt.
pub const SELBST_ROUTE: (&str, &str) = ("GET", "/api/helper-devices/me");

/// Ob `(methode, pfad)` in [`HELFERGERAET_ROUTEN`] steht.
pub fn is_helfergeraet_route(methode: &str, pfad: &str) -> bool {
    HELFERGERAET_ROUTEN
        .iter()
        .any(|(m, p)| *m == methode && *p == pfad)
}

/// Ob `(methode, pfad)` die [`SELBST_ROUTE`] ist.
pub fn is_selbst_route(methode: &str, pfad: &str) -> bool {
    (methode, pfad) == SELBST_ROUTE
}

#[derive(sqlx::FromRow)]
struct SchluesselZeile {
    id: i64,
    org_id: i64,
    geteilt: bool,
    zustand: String,
    geschaltet_von: Option<i64>,
    gesehen_veraltet: bool,
}

/// Das Gerät zum Schlüssel der Anfrage, in jedem Zustand. 401, wenn `route_erlaubt` die Route
/// nicht nimmt, der Schlüssel fehlt, eine fremde Form hat oder unbekannt ist.
/// Schreibt `zuletzt_gesehen_at` höchstens einmal je [`ZULETZT_GESEHEN_TAKT_MINUTEN`].
///
/// Ein falscher Schlüssel zählt nicht als Fehlversuch der Adresse: er trägt 256 Bit, und ein
/// entferntes Gerät, das weiter fragt, sperrte sonst die Wache hinter derselben Adresse für den
/// Antrag aus.
async fn geraet_zur_anfrage(
    parts: &Parts,
    pool: &SqlitePool,
    route_erlaubt: fn(&str, &str) -> bool,
) -> Result<SchluesselZeile, AppError> {
    let route = parts
        .extensions
        .get::<MatchedPath>()
        .map(MatchedPath::as_str)
        .ok_or(AppError::Unauthorized)?;
    if !route_erlaubt(parts.method.as_str(), route) {
        return Err(AppError::Unauthorized);
    }
    let schluessel = schluessel_aus(parts).ok_or(AppError::Unauthorized)?;
    let zeile: SchluesselZeile = sqlx::query_as(
        "SELECT id, org_id, geteilt <> 0 AS geteilt, zustand, geschaltet_von, \
                COALESCE(zuletzt_gesehen_at < datetime('now', ?), 1) AS gesehen_veraltet \
         FROM helfer_geraet WHERE schluessel_hash = ?",
    )
    .bind(format!("-{ZULETZT_GESEHEN_TAKT_MINUTEN} minutes"))
    .bind(hash_token(schluessel))
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::Unauthorized)?;
    if zeile.gesehen_veraltet {
        if let Err(e) = sqlx::query(
            "UPDATE helfer_geraet SET zuletzt_gesehen_at = datetime('now') WHERE id = ?",
        )
        .bind(zeile.id)
        .execute(pool)
        .await
        {
            tracing::warn!(error = %e, "Helfergerät: zuletzt gesehen nicht fortgeschrieben");
        }
    }
    Ok(zeile)
}

/// Extractor der Routen eines Helfergeräts: ein **freigeschaltetes** Gerät per
/// `Authorization: Bearer llh_hg_…`, nur an einer Route aus [`HELFERGERAET_ROUTEN`]. Alles andere
/// ist 401, ohne zu sagen, warum (fehlt, unbekannt, beantragt, gesperrt, entfernt, fremde Route).
/// Ein Sitzungs-Cookie zählt hier nicht.
#[derive(Debug, Clone, Copy)]
pub struct HelferGeraetZugriff {
    pub geraet_id: i64,
    pub org_id: i64,
    /// Geteiltes Gerät: die App fragt das Profil bei jeder Anmeldung ab.
    pub geteilt: bool,
    /// Der Admin, der das Gerät zuletzt freigeschaltet hat; eine Helfer-Kopplung des Geräts trägt
    /// ihn als `erstellt_von`.
    pub geschaltet_von: i64,
}

impl<S> FromRequestParts<S> for HelferGeraetZugriff
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let z =
            geraet_zur_anfrage(parts, &SqlitePool::from_ref(state), is_helfergeraet_route).await?;
        if zustand_aus(z.id, &z.zustand)? != GeraetZustand::Freigeschaltet {
            return Err(AppError::Unauthorized);
        }
        let geschaltet_von = z.geschaltet_von.ok_or_else(|| {
            AppError::Internal(format!("Helfergerät {} freigeschaltet ohne Admin", z.id))
        })?;
        Ok(HelferGeraetZugriff {
            geraet_id: z.id,
            org_id: z.org_id,
            geteilt: z.geteilt,
            geschaltet_von,
        })
    }
}

/// Extractor allein für `GET /api/helper-devices/me` ([`SELBST_ROUTE`]): das Gerät zum Schlüssel
/// **in jedem Zustand**, damit die App „wartet auf Freischaltung“ und „gesperrt“ zeigen kann. An
/// jeder anderen Route, auch einer aus [`HELFERGERAET_ROUTEN`], ist er 401: ein beantragtes oder
/// gesperrtes Gerät käme sonst durch, stünde er dort versehentlich. Jede andere Route nimmt
/// [`HelferGeraetZugriff`].
#[derive(Debug, Clone, Copy)]
pub struct HelferGeraetSelbst {
    pub geraet_id: i64,
    pub org_id: i64,
    pub geteilt: bool,
    pub zustand: GeraetZustand,
}

impl<S> FromRequestParts<S> for HelferGeraetSelbst
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let z = geraet_zur_anfrage(parts, &SqlitePool::from_ref(state), is_selbst_route).await?;
        Ok(HelferGeraetSelbst {
            zustand: zustand_aus(z.id, &z.zustand)?,
            geraet_id: z.id,
            org_id: z.org_id,
            geteilt: z.geteilt,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn konto_tx_legt_einmal_an() {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Test-Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let g: i64 = sqlx::query_scalar(
            "INSERT INTO helfer_geraet (org_id, schluessel_hash, name_bei_antrag, geraetename, \
                geteilt, zustand, beantragt_at) \
             VALUES (1, 'h', 'Anna', 'iPhone 13', 0, 'freigeschaltet', '2026-12-04 07:00:00') \
             RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let vorher: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benutzer")
            .fetch_one(&pool)
            .await
            .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let a = konto_tx(&mut conn, g).await.unwrap();
        let b = konto_tx(&mut conn, g).await.unwrap();
        drop(conn);
        assert_eq!(a, b);
        let nachher: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benutzer")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(nachher, vorher + 1);
        let (name, sys, org, org_id): (String, String, String, i64) = sqlx::query_as(
            "SELECT anzeigename, system_rolle, org_rolle, org_id FROM benutzer WHERE id = ?",
        )
        .bind(a)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(name, "Helfer-App · iPhone 13");
        assert_eq!((sys.as_str(), org.as_str(), org_id), ("keiner", "keine", 1));
    }

    /// Stichtag der Aufräum-Tests; die Grenze liegt bei 2026-12-17 12:00:00.
    fn stichtag() -> chrono::DateTime<chrono::Utc> {
        chrono::DateTime::parse_from_rfc3339("2027-12-17T12:00:00Z")
            .unwrap()
            .to_utc()
    }

    async fn org(pool: &SqlitePool) {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Test-Orga')")
            .execute(pool)
            .await
            .unwrap();
    }

    /// Ein Gerät mit Namen „Anna“ und Gerätenamen „iPhone 13“, Zeitpunkte wie angegeben.
    async fn geraet_mit(
        pool: &SqlitePool,
        zustand: &str,
        beantragt: &str,
        geschaltet: Option<&str>,
        gesehen: Option<&str>,
        live: Option<&str>,
    ) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO helfer_geraet (org_id, schluessel_hash, name_bei_antrag, geraetename, \
                geteilt, zustand, beantragt_at, geschaltet_at, zuletzt_gesehen_at, \
                live_verbunden_at) \
             VALUES (1, lower(hex(randomblob(16))), 'Anna', 'iPhone 13', 0, ?, ?, ?, ?, ?) \
             RETURNING id",
        )
        .bind(zustand)
        .bind(beantragt)
        .bind(geschaltet)
        .bind(gesehen)
        .bind(live)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    async fn vorhanden(pool: &SqlitePool) -> Vec<i64> {
        sqlx::query_scalar("SELECT id FROM helfer_geraet ORDER BY id")
            .fetch_all(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn ohne_kontakt_seit_12_monaten_geloescht_mit_kontakt_bleibt() {
        let pool = crate::db::test_pool().await;
        org(&pool).await;
        let alt = "2026-01-02 08:00:00";
        // Gelöscht: letzter Kontakt 12 Monate und einen Tag zurück, in jedem Zustand.
        let gesehen_alt = geraet_mit(
            &pool,
            "freigeschaltet",
            alt,
            Some(alt),
            Some("2026-12-16 12:00:00"),
            None,
        )
        .await;
        let antrag_alt = geraet_mit(&pool, "beantragt", alt, None, None, None).await;
        let gesperrt_alt = geraet_mit(&pool, "gesperrt", alt, Some(alt), None, None).await;
        // Bleibt: Kontakt vor 11 Monaten, über den Schlüssel, die Live-Verbindung oder ein
        // Entsperren; ebenso ein Gerät knapp innerhalb der Frist.
        let gesehen_jung = geraet_mit(
            &pool,
            "freigeschaltet",
            alt,
            Some(alt),
            Some("2027-01-17 12:00:00"),
            None,
        )
        .await;
        let live_jung = geraet_mit(
            &pool,
            "freigeschaltet",
            alt,
            Some(alt),
            Some(alt),
            Some("2027-12-01 18:00:00"),
        )
        .await;
        let entsperrt_jung = geraet_mit(
            &pool,
            "freigeschaltet",
            alt,
            Some("2027-03-01 09:00:00"),
            None,
            None,
        )
        .await;
        let knapp = geraet_mit(&pool, "beantragt", "2026-12-17 12:00:01", None, None, None).await;

        let weg = unbenutzte_loeschen(&pool, stichtag()).await.unwrap();
        assert_eq!(
            weg,
            [(1, gesehen_alt), (1, antrag_alt), (1, gesperrt_alt)],
            "gelöscht"
        );
        assert_eq!(
            vorhanden(&pool).await,
            [gesehen_jung, live_jung, entsperrt_jung, knapp]
        );

        // Spur je Gerät: nur die Kennung, kein Name, keine Person als Handelnder.
        let spur: Vec<(String, Option<i64>, String, String, i64)> = sqlx::query_as(
            "SELECT aktion, akteur_id, akteur_name, ziel, org_id FROM admin_audit ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let erwartet: Vec<_> = [gesehen_alt, antrag_alt, gesperrt_alt]
            .into_iter()
            .map(|id| {
                (
                    "helfergeraet_entfernt".to_string(),
                    None,
                    AUFRAEUMEN_AKTEUR.to_string(),
                    format!("Helfergerät #{id}"),
                    1,
                )
            })
            .collect();
        assert_eq!(spur, erwartet);
        let mit_namen: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM admin_audit WHERE COALESCE(detail, '') || ziel || akteur_name \
             LIKE '%Anna%' OR COALESCE(detail, '') || ziel || akteur_name LIKE '%iPhone%'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(mit_namen, 0);

        // Ein zweiter Lauf findet nichts mehr.
        assert!(unbenutzte_loeschen(&pool, stichtag())
            .await
            .unwrap()
            .is_empty());
    }

    #[tokio::test]
    async fn offene_helfer_kopplung_haelt_das_geraet() {
        let pool = crate::db::test_pool().await;
        org(&pool).await;
        let einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let alt = "2026-01-02 08:00:00";
        let mut ids = Vec::new();
        // Offen, widerrufen, abgelaufen.
        for (konto, widerrufen, ablauf) in [
            (11, None, "2028-01-01 00:00:00"),
            (12, Some("2027-12-10 10:00:00"), "2028-01-01 00:00:00"),
            (13, None, "2027-12-17 11:59:59"),
        ] {
            let g = geraet_mit(&pool, "freigeschaltet", alt, Some(alt), Some(alt), None).await;
            sqlx::query(
                "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
                 VALUES (?, 1, 'Helfer', ?, 'x')",
            )
            .bind(konto)
            .bind(format!("helfer-{konto}"))
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
                 erstellt_von, erstellt_at, laeuft_ab_at, helfer_zustand, helfer_geraet_id, \
                 widerrufen_at) \
                 VALUES (?, ?, 'helfer', 'Anna', ?, ?, ?, 'aktiv', ?, ?)",
            )
            .bind(einsatz)
            .bind(konto)
            .bind(konto)
            .bind(alt)
            .bind(ablauf)
            .bind(g)
            .bind(widerrufen)
            .execute(&pool)
            .await
            .unwrap();
            ids.push(g);
        }

        let weg = unbenutzte_loeschen(&pool, stichtag()).await.unwrap();
        assert_eq!(weg, [(1, ids[1]), (1, ids[2])]);
        assert_eq!(vorhanden(&pool).await, [ids[0]]);
        // Die Kopplungen bleiben, nur ohne Gerät (wie beim Entfernen durch den Admin).
        let kopplungen: Vec<Option<i64>> =
            sqlx::query_scalar("SELECT helfer_geraet_id FROM geraet_kopplung ORDER BY id")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(kopplungen, [Some(ids[0]), None, None]);
    }

    #[test]
    fn zustand_spalte_und_draht() {
        for z in GeraetZustand::ALLE {
            assert_eq!(GeraetZustand::aus_spalte(z.spalte()), Some(z));
            assert_eq!(GeraetZustand::parse(z.as_str()), Some(z));
        }
        assert_eq!(GeraetZustand::aus_spalte("pending"), None);
    }

    #[test]
    fn selbst_route_steht_in_der_liste_und_ist_die_einzige() {
        let (m, p) = SELBST_ROUTE;
        assert!(is_helfergeraet_route(m, p));
        assert!(is_selbst_route(m, p));
        for (m, p) in HELFERGERAET_ROUTEN.iter().filter(|r| **r != SELBST_ROUTE) {
            assert!(!is_selbst_route(m, p), "{m} {p}");
        }
        assert!(!is_selbst_route("POST", "/api/helper-devices/me"));
    }

    #[test]
    fn schluessel_hat_praefix_und_32_byte() {
        let s = neuer_schluessel();
        assert!(s.starts_with(SCHLUESSEL_PRAEFIX));
        assert_eq!(s.len(), SCHLUESSEL_PRAEFIX.len() + 64);
        assert!(s.len() <= SCHLUESSEL_MAX);
        assert_ne!(s, neuer_schluessel());
    }
}
