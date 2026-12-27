//! Position senden (Spec Helfer-App, „Ablauf“ Schritt 5, „Ein Ortungsgerät je Ziel“,
//! „Senden, Takt, ohne Netz“): was eine Sendung der Helfer-App an `PUT /api/devices/me/position`
//! schreibt.
//!
//! - An das Ziel (Einheit oder Fahrzeug) nur als Ortungsgerät, an die Person nur mit
//!   Zuordnung, „Mich als Person orten“ der Kraft (`person_gewuenscht`, LLH-2391: Zuordnen ist
//!   kein Orten) und „Auch Personen orten“ der Organisation. Quelle `helfer`, der Zeitpunkt des
//!   Geräts geklemmt ([`ortung::klemme_zeitpunkt`]); ein älterer als der gespeicherte wird
//!   verworfen ([`ortung::schreibe_position`]).
//! - Pausiert schreibt eine Position nichts: sie kann eine verspätete Wiederholung von vor der
//!   Pause sein. Fortsetzen geht nur ausdrücklich (`paused: false`).
//! - Pausieren löscht die Personenposition; Einheit und Fahrzeug behalten den letzten Stand.
//! - Ohne „Mich orten lassen“ bei der Anmeldung ([`load_sendekontext`], LLH-2391) nimmt die
//!   Route weder Position noch Pause an (403 `tracking_not_requested`).
//! - An einer vermittelten Kopplung des Hubs (LLH-2392, ADR-0153) gehört der Einsatz dem ELW:
//!   [`check_vermittelt`] prüft eine Sendung wie [`senden`], schreibt aber keine Position (die
//!   Route merkt sie in `vermittlung::positionen`), und [`pausieren`] löscht am Spiegel nichts.

use crate::einsatz::spiegel_filter::nicht_gespiegelt;
use crate::error::AppError;
use crate::ortung::{self, Ortungsziel, Positionsquelle};
use sqlx::{SqliteConnection, SqlitePool};

/// Warum eine Sendung abgewiesen wird; Wert von `reason` in der Antwort.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Abweisung {
    /// 409: die Leitung hat noch nicht bestätigt; nichts gespeichert, der Dienst läuft weiter.
    Unbestaetigt,
    /// 403: weder Ortungsgerät noch Person mit Personenortung.
    KeineRolle,
    /// 403: das Ziel ist aufgelöst oder weg.
    ZielEntfernt,
}

impl Abweisung {
    pub fn grund(self) -> &'static str {
        match self {
            Self::Unbestaetigt => "unconfirmed",
            Self::KeineRolle => "no_role",
            Self::ZielEntfernt => "target_removed",
        }
    }
}

/// Die Antwort an die App, `{error, reason}` mit [`Abweisung::grund`] (LLH-2589). Die Route wandelt
/// erst nach dem Commit um: [`senden`] vermerkt vor `target_removed` den letzten Zugriff.
impl From<Abweisung> for AppError {
    fn from(a: Abweisung) -> Self {
        use axum::http::StatusCode;
        let (status, meldung) = match a {
            Abweisung::Unbestaetigt => (
                StatusCode::CONFLICT,
                "Die Leitung hat die Anmeldung noch nicht bestätigt",
            ),
            Abweisung::KeineRolle => (
                StatusCode::FORBIDDEN,
                "Dieses Gerät ortet weder ein Ziel noch eine Person",
            ),
            Abweisung::ZielEntfernt => (StatusCode::FORBIDDEN, "Das Ziel gibt es nicht mehr"),
        };
        crate::helfer::abweisung::abgewiesen(status, meldung, a.grund())
    }
}

/// Ergebnis einer Sendung, die nicht abgewiesen wurde.
#[derive(Debug, Default)]
pub struct Gesendet {
    /// Mindestens ein Ziel hat die Position übernommen.
    pub gespeichert: bool,
    /// Ziele, deren Position sich geändert hat (Live-Ereignis der Lagekarte nach dem Commit).
    pub geaendert: Vec<Ortungsziel>,
}

#[derive(sqlx::FromRow)]
struct Stand {
    helfer_zustand: Option<String>,
    ortungsgeraet: bool,
    einheit_id: Option<i64>,
    fahrzeug_id: Option<i64>,
    person_id: Option<i64>,
    /// „Mich als Person orten“ bei der Anmeldung; ohne geht keine Position an die Person.
    person_gewuenscht: bool,
    pausiert: bool,
    /// Hub: Kennung beim ELW einer vermittelten Kopplung (LLH-2392); sonst `None`.
    ferne_kennung: Option<String>,
}

async fn stand(conn: &mut SqliteConnection, kopplung_id: i64) -> Result<Stand, AppError> {
    sqlx::query_as(
        "SELECT helfer_zustand, ortungsgeraet <> 0 AS ortungsgeraet, einheit_id, fahrzeug_id, \
                person_id, person_gewuenscht <> 0 AS person_gewuenscht, \
                pausiert_at IS NOT NULL AS pausiert, \
                CASE WHEN vermittelt_an IS NOT NULL THEN ferne_kennung END AS ferne_kennung \
         FROM geraet_kopplung WHERE id = ? AND ansicht = 'helfer'",
    )
    .bind(kopplung_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Was die Route einer Sendung vor der Transaktion braucht, in einer Abfrage.
#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct Sendekontext {
    /// Die Kraft hat bei der Anmeldung „Mich orten lassen“ gewählt. Der Wert ändert sich nach
    /// dem Anlegen nicht; die Route prüft ihn vor allem anderen.
    pub ortung_gewuenscht: bool,
    /// Organisation des Einsatzes, für „Ortung im Einsatz“.
    pub org_id: i64,
    /// Hub: die Kopplung ist an das ELW vermittelt, das den Einsatz führt (LLH-2392).
    pub vermittelt: bool,
}

/// Lädt den [`Sendekontext`] einer Helfer-Kopplung; unbekannt → 404.
pub async fn load_sendekontext(
    pool: &SqlitePool,
    kopplung_id: i64,
) -> Result<Sendekontext, AppError> {
    sqlx::query_as(
        "SELECT gk.ortung_gewuenscht <> 0 AS ortung_gewuenscht, e.org_id, \
                gk.vermittelt_an IS NOT NULL AS vermittelt \
         FROM geraet_kopplung gk JOIN einsatz e ON e.id = gk.einsatz_id \
         WHERE gk.id = ? AND gk.ansicht = 'helfer'",
    )
    .bind(kopplung_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

async fn zugriff_vermerken(conn: &mut SqliteConnection, kopplung_id: i64) -> Result<(), AppError> {
    sqlx::query("UPDATE geraet_kopplung SET letzter_zugriff_at = datetime('now') WHERE id = ?")
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Schreibt eine Position (ein Schritt der Transaktion). `personen` ist „Auch Personen orten“
/// der Organisation. Koordinate und Zeitpunkt prüft der Aufrufer vorher (422).
pub async fn senden(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    kopplung_id: i64,
    personen: bool,
    lat: f64,
    lon: f64,
    zeitpunkt: &str,
) -> Result<Result<Gesendet, Abweisung>, AppError> {
    let s = stand(conn, kopplung_id).await?;
    if s.helfer_zustand.as_deref() != Some("aktiv") {
        return Ok(Err(Abweisung::Unbestaetigt));
    }
    // Ziele in Schreibreihenfolge; `None` = die Rolle besteht, das Ziel aber nicht mehr.
    let mut ziele: Vec<Option<Ortungsziel>> = Vec::new();
    if s.ortungsgeraet {
        ziele.push(match (s.einheit_id, s.fahrzeug_id) {
            (Some(id), _) => Some(Ortungsziel::Einheit(id)),
            (None, Some(id)) => Some(Ortungsziel::Fahrzeug(id)),
            (None, None) => None,
        });
    }
    if personen && s.person_gewuenscht {
        if let Some(pid) = s.person_id {
            ziele.push(Some(Ortungsziel::Person(pid)));
        }
    }
    if ziele.is_empty() {
        return Ok(Err(Abweisung::KeineRolle));
    }
    zugriff_vermerken(conn, kopplung_id).await?;
    if s.pausiert {
        return Ok(Ok(Gesendet::default()));
    }
    let zeitpunkt = ortung::klemme_zeitpunkt(zeitpunkt, &crate::zeit::jetzt());
    let mut ergebnis = Gesendet::default();
    let mut erreichbar = false;
    for ziel in ziele.into_iter().flatten() {
        match ortung::schreibe_position(
            conn,
            einsatz_id,
            ziel,
            lat,
            lon,
            &zeitpunkt,
            Positionsquelle::Helfer,
        )
        .await
        {
            Ok(geschrieben) => {
                erreichbar = true;
                if geschrieben {
                    ergebnis.gespeichert = true;
                    ergebnis.geaendert.push(ziel);
                }
            }
            // Aufgelöst (409) oder weg (404): dieses Ziel zählt nicht mehr.
            Err(AppError::NotFound | AppError::Conflict(_)) => {}
            Err(e) => return Err(e),
        }
    }
    if !erreichbar {
        return Ok(Err(Abweisung::ZielEntfernt));
    }
    Ok(Ok(ergebnis))
}

/// Prüft eine Sendung an einer vermittelten Kopplung des Hubs (ein Schritt der Transaktion) wie
/// [`senden`], ohne eine Position zu schreiben: Den Einsatz führt das ELW, sein Spiegel nimmt am
/// Hub nichts an. `personen` ist „Auch Personen orten“ der Organisation am Hub; die Person hat
/// die Leitung am ELW zugeordnet, der Hub kennt sie aus dem Entscheid (`person_id`, Spiegelzeile).
/// `Ok(Ok(Some(kennung)))`: weiterreichen unter der Kennung beim ELW; `Ok(Ok(None))`: pausiert,
/// nichts weiterreichen.
pub async fn check_vermittelt(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    personen: bool,
) -> Result<Result<Option<String>, Abweisung>, AppError> {
    let s = stand(conn, kopplung_id).await?;
    let Some(kennung) = s.ferne_kennung else {
        return Err(AppError::Internal(format!(
            "Helfer-Kopplung {kopplung_id} ist nicht vermittelt"
        )));
    };
    if s.helfer_zustand.as_deref() != Some("aktiv") {
        return Ok(Err(Abweisung::Unbestaetigt));
    }
    let ziel = s.einheit_id.is_some() || s.fahrzeug_id.is_some();
    let person = personen && s.person_gewuenscht && s.person_id.is_some();
    if !(s.ortungsgeraet || person) {
        return Ok(Err(Abweisung::KeineRolle));
    }
    if s.ortungsgeraet && !ziel && !person {
        return Ok(Err(Abweisung::ZielEntfernt));
    }
    zugriff_vermerken(conn, kopplung_id).await?;
    Ok(Ok((!s.pausiert).then_some(kennung)))
}

/// Ergebnis von [`pausieren`].
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Pausiert {
    /// Der Zustand hat sich geändert; nur dann erfährt es die Leitung.
    pub geaendert: bool,
    /// Die Person, deren Position das Pausieren gelöscht hat (Live-Ereignis nach dem Commit).
    pub person: Option<i64>,
}

/// Pausiert oder setzt fort (ein Schritt der Transaktion), erst ab `aktiv` (LLH-2193, GER-09):
/// vorher gibt es keine Ortung, die pausieren könnte. Pausieren löscht die Position der
/// zugeordneten Person. Steht die Kopplung schon so, ändert sich nichts außer dem letzten Zugriff;
/// eine zweite Pause behält so den ersten Zeitpunkt. An einer vermittelten Kopplung des Hubs
/// (LLH-2392) setzt es nur `pausiert_at`: Die Person steht im Spiegel, löschen tut das ELW.
pub async fn pausieren(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    pausiert: bool,
) -> Result<Result<Pausiert, Abweisung>, AppError> {
    let s = stand(conn, kopplung_id).await?;
    if s.helfer_zustand.as_deref() != Some("aktiv") {
        return Ok(Err(Abweisung::Unbestaetigt));
    }
    if s.pausiert == pausiert {
        zugriff_vermerken(conn, kopplung_id).await?;
        return Ok(Ok(Pausiert::default()));
    }
    sqlx::query(
        "UPDATE geraet_kopplung \
         SET pausiert_at = CASE WHEN ? THEN datetime('now') END, \
             letzter_zugriff_at = datetime('now') \
         WHERE id = ?",
    )
    .bind(pausiert)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    let person = match (pausiert, s.person_id) {
        (true, Some(pid)) if s.ferne_kennung.is_none() => {
            ortung::loesche_position(conn, Ortungsziel::Person(pid)).await?;
            Some(pid)
        }
        _ => None,
    };
    Ok(Ok(Pausiert {
        geaendert: true,
        person,
    }))
}

/// Löscht die Personenpositionen aller laufenden Helfer der Organisation (ein Schritt der
/// Transaktion), wenn „Auch Personen orten“ oder „Ortung im Einsatz“ ausgeht. Liefert
/// `(einsatz_id, person_id)` für die Live-Ereignisse nach dem Commit. Spiegel bleiben aus
/// (LLH-2392, Review Focus 1): ihre Personen gehören der führenden Instanz, und der
/// Schutz-Trigger brach sonst den ganzen Schalter mit 409 ab.
pub async fn personen_der_org_loeschen(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<Vec<(i64, i64)>, AppError> {
    let personen: Vec<(i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT gk.einsatz_id, gk.person_id FROM geraet_kopplung gk \
         JOIN einsatz e ON e.id = gk.einsatz_id \
         WHERE e.org_id = ? AND gk.ansicht = 'helfer' AND gk.person_id IS NOT NULL \
           AND gk.widerrufen_at IS NULL AND gk.laeuft_ab_at > datetime('now') AND {} \
         ORDER BY gk.id",
        nicht_gespiegelt("gk.einsatz_id")
    )))
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    for (_, pid) in &personen {
        ortung::loesche_position(conn, Ortungsziel::Person(*pid)).await?;
    }
    Ok(personen)
}
