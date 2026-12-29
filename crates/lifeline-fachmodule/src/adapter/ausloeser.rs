//! Ein Webhook stößt den Abruf eines Adapters an (LLH-2669, Migration `*_adapter_ausloeser.sql`).
//!
//! Divera 24/7 ruft bei „Erstellung“ und „Aktualisierung“ eines Alarms eine Adresse auf. Der
//! Inhalt ist nicht dokumentiert; der Aufruf ist hier nur ein **Auslöser**: Er zieht den nächsten
//! Abruf des Adapters vor (`naechster_abruf_at`), den der Lauf ([`super::lauf`]) dann wie jeden
//! anderen macht, mit Freigabe, Ablage und Wartezeit. Nichts wird aus dem Aufruf angelegt.
//!
//! - Je Adapter höchstens eine Adresse; gespeichert wird nur der Hash des Schlüssels, der die
//!   Form eines Einwurf-Schlüssels hat (`public_api::einwurf`), damit Maskierung im Log,
//!   TLS-Pflicht und Sperre der Quelle unverändert greifen. Die Route steht in
//!   `public_api::einwurf::routen` (`/api/v1/intake/{schluessel}/trigger`).
//! - Vorgezogen wird frühestens [`ABSTAND_S`] nach dem letzten erfolgreichen Abruf; mehrere
//!   Aufrufe darin werden einer. In der Wartezeit nach einem Fehler und angehalten wird nichts
//!   vorgezogen.
//! - Kam ein Aufruf, während der Lauf gerade abrief, holt [`nachholen`] einen Abruf nach: Der
//!   laufende hatte die Änderung vielleicht noch nicht gesehen.
//! - Ein gewechselter oder entfernter Schlüssel bleibt als Hash bekannt
//!   (`adapter_ausloeser_abgeloest`), auch nach dem Löschen des Adapters.

use chrono::{DateTime, Duration, Utc};
use sqlx::SqliteConnection;

use super::repo::Adapter;
use crate::public_api::einwurf;
use crate::zeit;

/// Abstand eines vorgezogenen Abrufs zum letzten erfolgreichen, in Sekunden.
pub const ABSTAND_S: i64 = 10;

/// Die Adresse eines Adapters, wie die Verwaltung sie sieht. Nie der Schlüssel.
#[derive(Debug, Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct Ausloeser {
    pub angelegt_at: String,
    pub angelegt_von_name: Option<String>,
    /// Letzter Aufruf mit gültigem Schlüssel, gedrosselte nicht mitgezählt.
    pub zuletzt_at: Option<String>,
}

/// Was ein Schlüssel ist.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Gefunden {
    /// Die gültige Adresse dieses Adapters.
    Gueltig {
        adapter_id: String,
        org_id: i64,
    },
    /// Gewechselt oder entfernt: bekannt, aber ungültig (zählt nicht als Fehlversuch).
    Abgeloest,
    Unbekannt,
}

/// Die Adresse eines Adapters, falls er eine hat.
pub async fn load(
    conn: &mut SqliteConnection,
    adapter_id: &str,
) -> Result<Option<Ausloeser>, sqlx::Error> {
    sqlx::query_as(
        "SELECT angelegt_at, (SELECT anzeigename FROM benutzer WHERE id = angelegt_von) \
             AS angelegt_von_name, zuletzt_at \
         FROM adapter_ausloeser WHERE adapter_id = ?",
    )
    .bind(adapter_id)
    .fetch_optional(conn)
    .await
}

/// Legt den Hash der bisherigen Adresse ab und entfernt sie. `true`, wenn es eine gab.
pub async fn entfernen(
    conn: &mut SqliteConnection,
    a: &Adapter,
    jetzt: &str,
) -> Result<bool, sqlx::Error> {
    sqlx::query(
        "INSERT OR IGNORE INTO adapter_ausloeser_abgeloest (schluessel_hash, org_id, adapter_id, \
             abgeloest_at) \
         SELECT schluessel_hash, ?, adapter_id, ? FROM adapter_ausloeser WHERE adapter_id = ?",
    )
    .bind(a.org_id)
    .bind(jetzt)
    .bind(&a.id)
    .execute(&mut *conn)
    .await?;
    Ok(
        sqlx::query("DELETE FROM adapter_ausloeser WHERE adapter_id = ?")
            .bind(&a.id)
            .execute(&mut *conn)
            .await?
            .rows_affected()
            > 0,
    )
}

/// Gibt dem Adapter eine neue Adresse und liefert ihren Schlüssel; eine bisherige gilt ab dem
/// Commit nicht mehr. Der Schlüssel verlässt den Server nur hier.
pub async fn erzeugen(
    conn: &mut SqliteConnection,
    a: &Adapter,
    von: i64,
    jetzt: &str,
) -> Result<String, sqlx::Error> {
    entfernen(conn, a, jetzt).await?;
    let schluessel = einwurf::neuer_schluessel();
    sqlx::query(
        "INSERT INTO adapter_ausloeser (adapter_id, schluessel_hash, angelegt_at, angelegt_von) \
         VALUES (?, ?, ?, ?)",
    )
    .bind(&a.id)
    .bind(einwurf::hash(&schluessel))
    .bind(jetzt)
    .bind(von)
    .execute(&mut *conn)
    .await?;
    Ok(schluessel)
}

/// Sucht einen Schlüssel über seinen Hash.
pub async fn find_by_schluessel(
    conn: &mut SqliteConnection,
    schluessel: &str,
) -> Result<Gefunden, sqlx::Error> {
    if !einwurf::has_schluessel_form(schluessel) {
        return Ok(Gefunden::Unbekannt);
    }
    let hash = einwurf::hash(schluessel);
    let gueltig: Option<(String, i64)> = sqlx::query_as(
        "SELECT x.adapter_id, a.org_id FROM adapter_ausloeser x \
         JOIN adapter a ON a.id = x.adapter_id WHERE x.schluessel_hash = ?",
    )
    .bind(&hash)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some((adapter_id, org_id)) = gueltig {
        return Ok(Gefunden::Gueltig { adapter_id, org_id });
    }
    let abgeloest: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM adapter_ausloeser_abgeloest WHERE schluessel_hash = ?")
            .bind(&hash)
            .fetch_optional(&mut *conn)
            .await?;
    Ok(if abgeloest.is_some() {
        Gefunden::Abgeloest
    } else {
        Gefunden::Unbekannt
    })
}

/// Ein Aufruf mit gültigem Schlüssel: vermerkt ihn und zieht den nächsten Abruf vor, frühestens
/// [`ABSTAND_S`] nach dem letzten erfolgreichen. `true`, wenn der Abruf jetzt früher kommt. Nichts
/// zieht vor, wenn der Adapter angehalten ist oder in der Wartezeit nach einem Fehler steht, und
/// nichts, wenn er ohnehin schon fällig ist.
pub async fn ausloesen(
    conn: &mut SqliteConnection,
    adapter_id: &str,
    jetzt: DateTime<Utc>,
) -> Result<bool, sqlx::Error> {
    let jetzt_text = zeit::formatiere_utc(jetzt);
    sqlx::query(
        "UPDATE adapter_ausloeser SET zuletzt_at = ?1, angefordert_at = ?1 WHERE adapter_id = ?2",
    )
    .bind(&jetzt_text)
    .bind(adapter_id)
    .execute(&mut *conn)
    .await?;
    let letzter: Option<Option<String>> =
        sqlx::query_scalar("SELECT letzter_erfolg_at FROM adapter WHERE id = ?")
            .bind(adapter_id)
            .fetch_optional(&mut *conn)
            .await?;
    let Some(letzter) = letzter else {
        return Ok(false);
    };
    let frueh = frueheste(letzter.as_deref(), jetzt);
    Ok(sqlx::query(
        "UPDATE adapter SET naechster_abruf_at = ?1 \
         WHERE id = ?2 AND zustand = 'aktiv' AND fehler_seit IS NULL \
           AND naechster_abruf_at > ?1",
    )
    .bind(zeit::formatiere_utc(frueh))
    .bind(adapter_id)
    .execute(&mut *conn)
    .await?
    .rows_affected()
        > 0)
}

/// Frühester vorgezogener Abruf: jetzt, aber nicht vor [`ABSTAND_S`] nach dem letzten Erfolg.
fn frueheste(letzter_erfolg_at: Option<&str>, jetzt: DateTime<Utc>) -> DateTime<Utc> {
    letzter_erfolg_at
        .and_then(zeit::parse_utc)
        .map(|t| t + Duration::seconds(ABSTAND_S))
        .filter(|t| *t > jetzt)
        .unwrap_or(jetzt)
}

/// Nach einem erfolgreichen Abruf, in der Transaktion des Laufs: Kam seit `beginn` ein Aufruf,
/// folgt [`ABSTAND_S`] nach `ende` noch ein Abruf (der laufende kann die Änderung verpasst haben).
/// Gleiche Sekunde zählt mit: lieber ein Abruf zu viel als eine Aktualisierung bis zum Intervall
/// verpasst.
pub async fn nachholen(
    conn: &mut SqliteConnection,
    adapter_id: &str,
    beginn: &str,
    ende: &str,
) -> Result<bool, sqlx::Error> {
    let Some(frueh) = zeit::parse(ende).map(|t| zeit::formatiere(t + Duration::seconds(ABSTAND_S)))
    else {
        return Ok(false);
    };
    Ok(sqlx::query(
        "UPDATE adapter SET naechster_abruf_at = ?1 \
         WHERE id = ?2 AND naechster_abruf_at > ?1 \
           AND EXISTS (SELECT 1 FROM adapter_ausloeser \
                       WHERE adapter_id = ?2 AND angefordert_at >= ?3)",
    )
    .bind(frueh)
    .bind(adapter_id)
    .bind(beginn)
    .execute(&mut *conn)
    .await?
    .rows_affected()
        > 0)
}

#[cfg(test)]
mod tests;
