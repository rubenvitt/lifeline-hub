//! FMS-Status der Fahrzeuge aus Divera 24/7 (LLH-2670, Entwurf
//! `docs/superpowers/specs/2026-12-29-tb1cme4p-divera-fahrzeugstatus-design.md`).
//!
//! Die Adapterart `divera_fms` (`adapter::arten::divera_fms`) liest `GET
//! /api/v2/pull/vehicle-status`. Die Übernahme hält in der Transaktion des Laufs die Liste der
//! Divera-Fahrzeuge fest (`divera_fahrzeug`, Migration 0508) und setzt nach dem Commit den Status
//! der zugeordneten Stammfahrzeuge in jedem laufenden Einsatz, in dem sie disponiert und nicht
//! entlassen sind:
//!
//! - Katalogeintrag ist der erste aktive Eintrag des Fahrzeug-Statuskatalogs der Org mit dem
//!   FMS-Anker des Divera-Status; ohne einen solchen ändert sich nichts.
//! - Gesetzt wird nur, wenn der Status in Divera jünger ist als „Status seit“ im Einsatz (ein
//!   fehlendes „seit“ gilt als älter) und sich der Status unterscheidet. Ein Wechsel von Hand
//!   bleibt so stehen, bis Divera einen neuen Status meldet.
//! - Erfasser ist das Anbindungskonto des Adapters (`adapter.konto_id`), mit dem Namen des
//!   Adapters; es wird beim ersten Wechsel angelegt.
//!
//! Besatzung, Statusnotiz und Position aus der Antwort werden nicht gelesen.

use std::collections::HashMap;

use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

use crate::adapter::art::Uebernahme;
use crate::adapter::repo::Adapter;
use crate::error::AppError;
use crate::live::LiveHub;

/// Höchstlänge von Funkrufname und Typ, wie Divera sie liefert; länger wird abgeschnitten.
pub const NAME_MAX: usize = 120;

/// Ein Fahrzeug aus der Antwort von Divera.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiveraFahrzeug {
    pub divera_id: i64,
    pub name: String,
    pub typ: Option<String>,
    /// FMS-Status 0–9; `None`, wenn Divera keinen oder einen anderen Wert meldet.
    pub fms: Option<i64>,
    /// Zeitpunkt des Status in Divera (Unix-Sekunden); `None` ohne Status.
    pub fms_ts: Option<i64>,
}

/// Die Antwort passt nicht zu `GET /api/v2/pull/vehicle-status`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AntwortUngueltig;

fn ganzzahl(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => n.as_i64(),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

fn text(v: Option<&Value>) -> Option<String> {
    let s = v?.as_str()?.trim();
    (!s.is_empty()).then(|| s.chars().take(NAME_MAX).collect())
}

/// Liest die Fahrzeuge aus der Antwort (`{"success": true, "data": [ … ]}`). Ein Eintrag ohne
/// Kennung oder Funkrufname fällt weg; `data` als Objekt je Kennung geht auch.
pub fn fahrzeuge_aus(antwort: &[u8]) -> Result<Vec<DiveraFahrzeug>, AntwortUngueltig> {
    let wurzel: Value = serde_json::from_slice(antwort).map_err(|_| AntwortUngueltig)?;
    if wurzel.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(AntwortUngueltig);
    }
    let eintraege: Vec<&Value> = match wurzel.get("data") {
        Some(Value::Array(a)) => a.iter().collect(),
        Some(Value::Object(o)) => o.values().collect(),
        Some(Value::Null) | None => Vec::new(),
        _ => return Err(AntwortUngueltig),
    };
    let mut fahrzeuge: Vec<DiveraFahrzeug> = Vec::new();
    for e in eintraege {
        let (Some(divera_id), Some(name)) = (ganzzahl(e.get("id")), text(e.get("name"))) else {
            continue;
        };
        if fahrzeuge.iter().any(|f| f.divera_id == divera_id) {
            continue;
        }
        let fms_ts = ganzzahl(e.get("fmsstatus_ts")).filter(|t| *t > 0);
        let fms = ganzzahl(e.get("fmsstatus"))
            .filter(|s| (0..=9).contains(s))
            .filter(|_| fms_ts.is_some());
        fahrzeuge.push(DiveraFahrzeug {
            divera_id,
            name,
            typ: text(e.get("shortname")),
            fms,
            fms_ts: fms.and(fms_ts),
        });
    }
    Ok(fahrzeuge)
}

/// Schlüssel zum Vergleich von Funkrufnamen: ohne Leerraum, ohne Groß/klein.
pub fn namensschluessel(name: &str) -> String {
    name.chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Die Übernahme eines Abrufs.
pub struct DiveraFmsUebernahme {
    fahrzeuge: Vec<DiveraFahrzeug>,
}

impl DiveraFmsUebernahme {
    pub fn new(fahrzeuge: Vec<DiveraFahrzeug>) -> Self {
        DiveraFmsUebernahme { fahrzeuge }
    }
}

impl Uebernahme for DiveraFmsUebernahme {
    fn anzahl(&self) -> i64 {
        self.fahrzeuge.len() as i64
    }

    fn uebernehmen<'a>(
        &'a self,
        conn: &'a mut SqliteConnection,
        adapter: &'a Adapter,
    ) -> BoxFuture<'a, Result<i64, AppError>> {
        Box::pin(async move { liste_speichern(conn, &adapter.id, &self.fahrzeuge).await })
    }

    fn nach_commit<'a>(
        &'a self,
        pool: &'a SqlitePool,
        live: &'a LiveHub,
        adapter: &'a Adapter,
    ) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            if let Err(e) = status_uebernehmen(pool, live, adapter).await {
                tracing::warn!(adapter = %adapter.id, "FMS-Status aus Divera nicht übernommen: {e}");
            }
        })
    }
}

/// Hält die Fahrzeuge der Antwort fest: neue kommen dazu, bekannte bekommen Name, Typ und
/// Status neu, fehlende werden als „nicht mehr in Divera“ markiert. Die Zuordnung bleibt.
/// Liefert, wie viele Zeilen neu sind oder einen anderen Status haben.
pub async fn liste_speichern(
    conn: &mut SqliteConnection,
    adapter_id: &str,
    fahrzeuge: &[DiveraFahrzeug],
) -> Result<i64, AppError> {
    let jetzt = crate::zeit::jetzt();
    let mut geaendert = 0;
    for f in fahrzeuge {
        let vorher: Option<(Option<i64>, Option<i64>)> = sqlx::query_as(
            "SELECT fms, fms_ts FROM divera_fahrzeug WHERE adapter_id = ? AND divera_id = ?",
        )
        .bind(adapter_id)
        .bind(f.divera_id)
        .fetch_optional(&mut *conn)
        .await?;
        if vorher != Some((f.fms, f.fms_ts)) {
            geaendert += 1;
        }
        sqlx::query(
            "INSERT INTO divera_fahrzeug (adapter_id, divera_id, name, typ, fms, fms_ts, in_divera, \
                                          gesehen_at) \
             VALUES (?, ?, ?, ?, ?, ?, 1, ?) \
             ON CONFLICT (adapter_id, divera_id) DO UPDATE SET \
               name = excluded.name, typ = excluded.typ, fms = excluded.fms, \
               fms_ts = excluded.fms_ts, in_divera = 1, gesehen_at = excluded.gesehen_at",
        )
        .bind(adapter_id)
        .bind(f.divera_id)
        .bind(&f.name)
        .bind(&f.typ)
        .bind(f.fms)
        .bind(f.fms_ts)
        .bind(&jetzt)
        .execute(&mut *conn)
        .await?;
    }
    let ids = serde_json::to_string(&fahrzeuge.iter().map(|f| f.divera_id).collect::<Vec<_>>())
        .map_err(|e| AppError::Internal(e.to_string()))?;
    sqlx::query(
        "UPDATE divera_fahrzeug SET in_divera = 0 \
         WHERE adapter_id = ? AND in_divera = 1 \
           AND divera_id NOT IN (SELECT value FROM json_each(?))",
    )
    .bind(adapter_id)
    .bind(ids)
    .execute(&mut *conn)
    .await?;
    Ok(geaendert)
}

/// Ein Statuswechsel, den Divera auslöst.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Wechsel {
    einsatz_id: i64,
    ef_id: i64,
    status_id: i64,
}

/// Die Wechsel, die anstehen: zugeordnete Fahrzeuge mit Status in laufenden Einsätzen, in denen
/// das Stammfahrzeug disponiert und nicht entlassen ist, mit Gegenstück im Katalog, jünger als
/// „Status seit“ und anders als der Status im Einsatz.
async fn anstehende_wechsel(
    pool: &SqlitePool,
    adapter_id: &str,
    org_id: i64,
) -> Result<Vec<Wechsel>, AppError> {
    let zeilen: Vec<(i64, i64, Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT ef.einsatz_id, ef.id, ef.status_id, \
                (SELECT s.id FROM fahrzeug_status s \
                 WHERE s.org_id = e.org_id AND s.aktiv = 1 AND s.fms_anker = d.fms \
                 ORDER BY s.sortier, s.id LIMIT 1) \
         FROM divera_fahrzeug d \
         JOIN einsatz_fahrzeug ef ON ef.fahrzeug_id = d.fahrzeug_id AND ef.beendet_at IS NULL \
         JOIN einsatz e ON e.id = ef.einsatz_id AND e.org_id = ? AND e.status = 'aktiv' \
                       AND e.spiegel = 0 \
         WHERE d.adapter_id = ? AND d.in_divera = 1 AND d.fahrzeug_id IS NOT NULL \
           AND d.fms IS NOT NULL AND d.fms_ts IS NOT NULL \
           AND (ef.status_seit IS NULL OR ef.status_seit < datetime(d.fms_ts, 'unixepoch')) \
         ORDER BY ef.einsatz_id, ef.id",
    )
    .bind(org_id)
    .bind(adapter_id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .filter_map(|(einsatz_id, ef_id, jetzt, neu)| {
            let status_id = neu?;
            (jetzt != Some(status_id)).then_some(Wechsel {
                einsatz_id,
                ef_id,
                status_id,
            })
        })
        .collect())
}

/// Das Anbindungskonto des Adapters, bei Bedarf angelegt; sein Name folgt dem des Adapters.
pub async fn anbindungskonto(pool: &SqlitePool, adapter: &Adapter) -> Result<i64, AppError> {
    crate::write_retry!(pool, |conn| {
        let zeile: Option<(Option<i64>, String)> =
            sqlx::query_as("SELECT konto_id, name FROM adapter WHERE id = ?")
                .bind(&adapter.id)
                .fetch_optional(&mut *conn)
                .await?;
        let Some((konto, name)) = zeile else {
            return Err(AppError::NotFound);
        };
        let konto = match konto {
            Some(k) => k,
            None => {
                let k =
                    crate::geraet::repo::geraetekonto_anlegen(&mut *conn, adapter.org_id, &name)
                        .await?;
                sqlx::query("UPDATE adapter SET konto_id = ? WHERE id = ?")
                    .bind(k)
                    .bind(&adapter.id)
                    .execute(&mut *conn)
                    .await?;
                k
            }
        };
        sqlx::query("UPDATE benutzer SET anzeigename = ? WHERE id = ? AND anzeigename <> ?")
            .bind(&name)
            .bind(konto)
            .bind(&name)
            .execute(&mut *conn)
            .await?;
        Ok(konto)
    })
}

/// Setzt nach dem Commit eines Laufs die Status aus Divera (Regeln oben). Ein einzelner Wechsel,
/// der scheitert (etwa weil das Fahrzeug gerade entlassen wurde), hält die anderen nicht auf.
/// Liefert, wie viele Status gesetzt wurden.
pub async fn status_uebernehmen(
    pool: &SqlitePool,
    live: &LiveHub,
    adapter: &Adapter,
) -> Result<usize, AppError> {
    let wechsel = anstehende_wechsel(pool, &adapter.id, adapter.org_id).await?;
    if wechsel.is_empty() {
        return Ok(0);
    }
    let konto = anbindungskonto(pool, adapter).await?;
    let mut gesetzt = 0;
    for w in wechsel {
        match crate::fahrzeug::status_setzen::status_setzen_mit(
            pool,
            live,
            w.einsatz_id,
            w.ef_id,
            w.status_id,
            konto,
        )
        .await
        {
            Ok(true) => gesetzt += 1,
            Ok(false) => {}
            Err(e) => tracing::warn!(
                adapter = %adapter.id,
                einsatz = w.einsatz_id,
                "FMS-Status aus Divera nicht gesetzt: {e}"
            ),
        }
    }
    Ok(gesetzt)
}

// ---------- Zuordnung in der Verwaltung ----------

/// Ein Divera-Fahrzeug in der Verwaltung des Adapters.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct DiveraFahrzeugZeile {
    /// Kennung in Divera.
    pub divera_id: i64,
    /// Funkrufname in Divera.
    pub name: String,
    /// Fahrzeugtyp in Divera (Kurzform).
    #[serde(rename = "vehicle_type")]
    pub typ: Option<String>,
    /// Zugeordnetes Stammfahrzeug.
    pub vehicle_id: Option<i64>,
    /// Vorschlag ohne Zuordnung: das Stammfahrzeug mit gleichem Funkrufnamen (ohne Leerraum,
    /// Groß/klein egal), wenn es genau eines gibt und es noch frei ist.
    pub suggested_vehicle_id: Option<i64>,
    /// Letzter FMS-Status in Divera (0–9).
    pub fms: Option<i64>,
    /// Zeitpunkt dieses Status (UTC, Format der Datenbank).
    pub fms_at: Option<String>,
    /// Ob das Fahrzeug in der letzten Antwort von Divera stand.
    pub in_divera: bool,
    /// Ob der Status ein Gegenstück im Fahrzeug-Statuskatalog der Org hat.
    pub has_catalog_status: bool,
}

/// Ein Stammfahrzeug zur Auswahl.
#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct StammfahrzeugWahl {
    pub id: i64,
    pub funkrufname: String,
    pub fahrzeugtyp: Option<String>,
}

/// Die Zuordnung eines Adapters: Divera-Fahrzeuge und Stammfahrzeuge der Org.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct DiveraZuordnung {
    /// Die Fahrzeuge aus Divera, zuerst die der letzten Antwort.
    pub divera_vehicles: Vec<DiveraFahrzeugZeile>,
    /// Die Stammfahrzeuge der Org zur Auswahl.
    pub vehicles: Vec<StammfahrzeugWahl>,
}

/// Eine Zuordnung, wie die Verwaltung sie speichert.
#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ZuordnungEintrag {
    pub divera_id: i64,
    pub vehicle_id: Option<i64>,
}

/// Liest die Zuordnung eines Adapters.
pub async fn zuordnung_laden(
    pool: &SqlitePool,
    adapter_id: &str,
    org_id: i64,
) -> Result<DiveraZuordnung, AppError> {
    type Zeile = (
        i64,
        String,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<i64>,
        bool,
        bool,
    );
    let zeilen: Vec<Zeile> = sqlx::query_as(
        "SELECT d.divera_id, d.name, d.typ, d.fahrzeug_id, d.fms, d.fms_ts, d.in_divera, \
                EXISTS (SELECT 1 FROM fahrzeug_status s WHERE s.org_id = ? AND s.aktiv = 1 \
                          AND s.fms_anker = d.fms) \
         FROM divera_fahrzeug d WHERE d.adapter_id = ? \
         ORDER BY d.in_divera DESC, d.name COLLATE NOCASE, d.divera_id",
    )
    .bind(org_id)
    .bind(adapter_id)
    .fetch_all(pool)
    .await?;
    let fleet: Vec<StammfahrzeugWahl> = sqlx::query_as(
        "SELECT id, funkrufname, fahrzeugtyp FROM fahrzeug WHERE org_id = ? \
         ORDER BY funkrufname COLLATE NOCASE, id",
    )
    .bind(org_id)
    .fetch_all(pool)
    .await?;
    // Vorschlag: gleicher Schlüssel, genau ein Stammfahrzeug, noch keinem zugeordnet.
    let mut je_schluessel: HashMap<String, Vec<i64>> = HashMap::new();
    for f in &fleet {
        je_schluessel
            .entry(namensschluessel(&f.funkrufname))
            .or_default()
            .push(f.id);
    }
    let vergeben: Vec<i64> = zeilen.iter().filter_map(|z| z.3).collect();
    let divera = zeilen
        .into_iter()
        .map(
            |(divera_id, name, typ, fahrzeug_id, fms, fms_ts, in_divera, katalog)| {
                let suggested_vehicle_id = if fahrzeug_id.is_none() {
                    je_schluessel
                        .get(&namensschluessel(&name))
                        .filter(|ids| ids.len() == 1)
                        .map(|ids| ids[0])
                        .filter(|id| !vergeben.contains(id))
                } else {
                    None
                };
                DiveraFahrzeugZeile {
                    divera_id,
                    name,
                    typ,
                    vehicle_id: fahrzeug_id,
                    suggested_vehicle_id,
                    fms,
                    fms_at: fms_ts
                        .and_then(|t| chrono::DateTime::from_timestamp(t, 0))
                        .map(crate::zeit::formatiere_utc),
                    in_divera,
                    has_catalog_status: fms.is_some() && katalog,
                }
            },
        )
        .collect();
    Ok(DiveraZuordnung {
        divera_vehicles: divera,
        vehicles: fleet,
    })
}

/// Speichert die Zuordnung (nur die genannten Divera-Fahrzeuge). Ein Stammfahrzeug muss zur Org
/// gehören und darf nur an einem Divera-Fahrzeug hängen; sonst 400 und nichts geändert.
pub async fn zuordnung_speichern(
    conn: &mut SqliteConnection,
    adapter_id: &str,
    org_id: i64,
    eintraege: &[ZuordnungEintrag],
) -> Result<(), AppError> {
    let mut gewaehlt: Vec<i64> = Vec::new();
    for e in eintraege {
        if let Some(v) = e.vehicle_id {
            if gewaehlt.contains(&v) {
                return Err(AppError::Validation(
                    "Ein Stammfahrzeug kann nur einem Divera-Fahrzeug zugeordnet sein".into(),
                ));
            }
            gewaehlt.push(v);
            let in_org: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM fahrzeug WHERE id = ? AND org_id = ?)",
            )
            .bind(v)
            .bind(org_id)
            .fetch_one(&mut *conn)
            .await?;
            if !in_org {
                return Err(AppError::Validation("Stammfahrzeug unbekannt".into()));
            }
        }
        let bekannt: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM divera_fahrzeug WHERE adapter_id = ? AND divera_id = ?)",
        )
        .bind(adapter_id)
        .bind(e.divera_id)
        .fetch_one(&mut *conn)
        .await?;
        if !bekannt {
            return Err(AppError::Validation("Divera-Fahrzeug unbekannt".into()));
        }
    }
    // Erst lösen, dann setzen: so stößt ein Tausch zweier Fahrzeuge nicht an UNIQUE.
    for e in eintraege {
        sqlx::query(
            "UPDATE divera_fahrzeug SET fahrzeug_id = NULL WHERE adapter_id = ? AND divera_id = ?",
        )
        .bind(adapter_id)
        .bind(e.divera_id)
        .execute(&mut *conn)
        .await?;
    }
    for e in eintraege.iter().filter(|e| e.vehicle_id.is_some()) {
        let belegt: Option<i64> = sqlx::query_scalar(
            "SELECT divera_id FROM divera_fahrzeug WHERE adapter_id = ? AND fahrzeug_id = ?",
        )
        .bind(adapter_id)
        .bind(e.vehicle_id)
        .fetch_optional(&mut *conn)
        .await?;
        if belegt.is_some() {
            return Err(AppError::Validation(
                "Ein Stammfahrzeug kann nur einem Divera-Fahrzeug zugeordnet sein".into(),
            ));
        }
        sqlx::query(
            "UPDATE divera_fahrzeug SET fahrzeug_id = ? WHERE adapter_id = ? AND divera_id = ?",
        )
        .bind(e.vehicle_id)
        .bind(adapter_id)
        .bind(e.divera_id)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
