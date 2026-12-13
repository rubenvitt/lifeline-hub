//! Karte der Planung (LLH-2582, ADR-0181): Flächen, Linien und freie taktische Zeichen, die schon
//! vor dem Einsatz an einer Planung gezeichnet werden. Die Übernahme legt sie auf der Lagekarte
//! des neuen Einsatzes an (`lage_zone`, `freies_zeichen`), die Kopie nimmt sie mit, die Löschfrist
//! der Planung räumt sie (CASCADE).
//!
//! **Eigene Tabellen, dieselben Prüfungen.** `planung_zone` und `planung_zeichen` hängen nur an der
//! Planung; Typ × Geometrie, Stützpunkte, Kreis, Farbe und Zeichenbeschreibung prüfen dieselben
//! Funktionen wie am Einsatz ([`crate::lage_zone`], [`crate::freies_zeichen::pruefung`]). Nur
//! reine Zeichnung (Entscheidung Ruben, 12.12.2026): Gefahrengebiet und Evakuierungsbezirk gibt es
//! nur im Einsatz (422).
//!
//! Jeder Schreibweg prüft in seiner Transaktion, dass die Planung nicht übernommen ist (409), und
//! zählt ihren Stand hoch (LLH-1610). Kein ETB: es gibt keinen Einsatz.

use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

use crate::abloesung::schichtplan::uebernahme::{PaketZeichen, PaketZone};
use crate::error::AppError;
use crate::lage_zone::{self, Kreis, LageZoneTyp};
use crate::write_retry;

/// Höchstzahl der Flächen und Linien je Planung (422 darüber).
pub const ZONEN_MAX: i64 = 500;
/// Höchstzahl der freien Zeichen je Planung (422 darüber).
pub const ZEICHEN_MAX: i64 = 500;
/// Bezeichnung eines freien Zeichens der Planung; so lang wie die einer Zone.
pub const ZEICHEN_LABEL_MAX: usize = lage_zone::LABEL_MAX;

/// Ob es den Zonentyp an einer Planung gibt: nur reine Zeichnung, ohne Matrix und Bezirk.
pub fn typ_in_planung(typ: LageZoneTyp) -> bool {
    matches!(
        typ,
        LageZoneTyp::Absperrbereich
            | LageZoneTyp::Absperrgrenze
            | LageZoneTyp::Sperrgebiet
            | LageZoneTyp::FreieSkizze
    )
}

/// Prüft einen Zonentyp für die Planung: unbekannt 400 (Feld), Gefahrengebiet oder
/// Evakuierungsbezirk 422 (gibt es nur im Einsatz).
pub fn pruefe_typ(typ: &str) -> Result<LageZoneTyp, AppError> {
    let t = crate::routes::support::parse_enum(
        LageZoneTyp::parse,
        typ,
        format!("Unbekannter Zonen-Typ: {typ}"),
    )?;
    if !typ_in_planung(t) {
        return Err(AppError::UnprocessableEntity(format!(
            "{} gibt es nur im Einsatz",
            lage_zone::typ_label(typ)
        )));
    }
    Ok(t)
}

/// Eine Fläche oder Linie der Planung.
// Kein `Eq`: die Kreisangaben sind Gleitkommazahlen.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct PlanZone {
    pub id: i64,
    pub plan_id: i64,
    #[schema(value_type = LageZoneTyp)]
    pub kind: LageZoneTyp,
    /// `Polygon` oder `LineString`.
    pub geometry_type: String,
    /// GeoJSON-Geometrie als Text, wie an der Lagezone.
    pub geometry: String,
    pub label: Option<String>,
    /// `#rrggbb`, nur an einer freien Skizze.
    pub color: Option<String>,
    pub note: Option<String>,
    /// Kreis um einen Punkt: alle drei gesetzt oder alle leer (wie an der Lagezone).
    pub circle_center_lat: Option<f64>,
    pub circle_center_lon: Option<f64>,
    pub circle_radius_m: Option<f64>,
    pub created_at: String,
    pub updated_at: String,
}

/// Ein freies taktisches Zeichen der Planung.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct PlanSymbol {
    pub id: i64,
    pub plan_id: i64,
    pub lat: f64,
    pub lon: f64,
    /// Kanonische Zeichenbeschreibung (`serializeAnySpec`), wie am freien Zeichen des Einsatzes.
    pub symbol_spec: String,
    pub label: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

// ---------------------------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------------------------

#[derive(sqlx::FromRow)]
struct ZonenZeile {
    id: i64,
    planung_id: i64,
    #[sqlx(try_from = "String")]
    typ: LageZoneTyp,
    geometrie_typ: String,
    geometrie: String,
    label: Option<String>,
    farbe: Option<String>,
    notiz: Option<String>,
    kreis_mitte_lat: Option<f64>,
    kreis_mitte_lon: Option<f64>,
    kreis_radius_m: Option<f64>,
    erstellt_at: String,
    geaendert_at: String,
}

impl ZonenZeile {
    fn kreis(&self) -> Option<Kreis> {
        match (
            self.kreis_mitte_lat,
            self.kreis_mitte_lon,
            self.kreis_radius_m,
        ) {
            (Some(mitte_lat), Some(mitte_lon), Some(radius_m)) => Some(Kreis {
                mitte_lat,
                mitte_lon,
                radius_m,
            }),
            _ => None,
        }
    }
}

impl From<ZonenZeile> for PlanZone {
    fn from(z: ZonenZeile) -> Self {
        PlanZone {
            id: z.id,
            plan_id: z.planung_id,
            kind: z.typ,
            geometry_type: z.geometrie_typ,
            geometry: z.geometrie,
            label: z.label,
            color: z.farbe,
            note: z.notiz,
            circle_center_lat: z.kreis_mitte_lat,
            circle_center_lon: z.kreis_mitte_lon,
            circle_radius_m: z.kreis_radius_m,
            created_at: z.erstellt_at,
            updated_at: z.geaendert_at,
        }
    }
}

const ZONE_SPALTEN: &str = "id, planung_id, typ, geometrie_typ, geometrie, label, farbe, notiz, \
    kreis_mitte_lat, kreis_mitte_lon, kreis_radius_m, erstellt_at, geaendert_at";

#[derive(sqlx::FromRow)]
struct ZeichenZeile {
    id: i64,
    planung_id: i64,
    lat: f64,
    lon: f64,
    zeichen_spec: String,
    label: Option<String>,
    erstellt_at: String,
    geaendert_at: String,
}

impl From<ZeichenZeile> for PlanSymbol {
    fn from(z: ZeichenZeile) -> Self {
        PlanSymbol {
            id: z.id,
            plan_id: z.planung_id,
            lat: z.lat,
            lon: z.lon,
            symbol_spec: z.zeichen_spec,
            label: z.label,
            created_at: z.erstellt_at,
            updated_at: z.geaendert_at,
        }
    }
}

const ZEICHEN_SPALTEN: &str =
    "id, planung_id, lat, lon, zeichen_spec, label, erstellt_at, geaendert_at";

async fn zonen_zeilen_tx(
    conn: &mut SqliteConnection,
    planung_id: i64,
) -> Result<Vec<ZonenZeile>, AppError> {
    Ok(sqlx::query_as::<_, ZonenZeile>(sqlx::AssertSqlSafe(format!(
        "SELECT {ZONE_SPALTEN} FROM planung_zone WHERE planung_id = ? ORDER BY id"
    )))
    .bind(planung_id)
    .fetch_all(&mut *conn)
    .await?)
}

async fn zeichen_zeilen_tx(
    conn: &mut SqliteConnection,
    planung_id: i64,
) -> Result<Vec<ZeichenZeile>, AppError> {
    Ok(
        sqlx::query_as::<_, ZeichenZeile>(sqlx::AssertSqlSafe(format!(
            "SELECT {ZEICHEN_SPALTEN} FROM planung_zeichen WHERE planung_id = ? ORDER BY id"
        )))
        .bind(planung_id)
        .fetch_all(&mut *conn)
        .await?,
    )
}

/// Alle Flächen und Linien der Planung, älteste zuerst. Den Zugriff prüft der Aufrufer.
pub async fn zonen(pool: &SqlitePool, planung_id: i64) -> Result<Vec<PlanZone>, AppError> {
    let mut conn = pool.acquire().await?;
    Ok(zonen_zeilen_tx(&mut conn, planung_id)
        .await?
        .into_iter()
        .map(PlanZone::from)
        .collect())
}

/// Alle freien Zeichen der Planung, älteste zuerst. Den Zugriff prüft der Aufrufer.
pub async fn zeichen(pool: &SqlitePool, planung_id: i64) -> Result<Vec<PlanSymbol>, AppError> {
    let mut conn = pool.acquire().await?;
    Ok(zeichen_zeilen_tx(&mut conn, planung_id)
        .await?
        .into_iter()
        .map(PlanSymbol::from)
        .collect())
}

async fn zone_laden_tx(
    conn: &mut SqliteConnection,
    planung_id: i64,
    id: i64,
) -> Result<ZonenZeile, AppError> {
    sqlx::query_as::<_, ZonenZeile>(sqlx::AssertSqlSafe(format!(
        "SELECT {ZONE_SPALTEN} FROM planung_zone WHERE id = ? AND planung_id = ?"
    )))
    .bind(id)
    .bind(planung_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

async fn zeichen_laden_tx(
    conn: &mut SqliteConnection,
    planung_id: i64,
    id: i64,
) -> Result<ZeichenZeile, AppError> {
    sqlx::query_as::<_, ZeichenZeile>(sqlx::AssertSqlSafe(format!(
        "SELECT {ZEICHEN_SPALTEN} FROM planung_zeichen WHERE id = ? AND planung_id = ?"
    )))
    .bind(id)
    .bind(planung_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

// ---------------------------------------------------------------------------------------------
// Flächen und Linien schreiben
// ---------------------------------------------------------------------------------------------

/// Eine neue Zone, geprüft und normalisiert von der Route: Typ für die Planung, Geometrie (oder
/// die Kreisnäherung des Servers), Längen, Farbe nur an der freien Skizze.
#[derive(Debug, Clone)]
pub struct NeueZone {
    pub typ: LageZoneTyp,
    pub geometrie_typ: &'static str,
    pub geometrie: String,
    pub label: Option<String>,
    pub farbe: Option<String>,
    pub notiz: Option<String>,
    pub kreis: Option<Kreis>,
}

/// Legt eine Zone an. Fremd oder unbekannt 404, übernommen 409, voll 422.
pub async fn zone_anlegen(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    benutzer_id: i64,
    neu: &NeueZone,
) -> Result<PlanZone, AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let bisher: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM planung_zone WHERE planung_id = ?")
                .bind(planung_id)
                .fetch_one(&mut *conn)
                .await?;
        if bisher >= ZONEN_MAX {
            return Err(AppError::UnprocessableEntity(format!(
                "Eine Planung hat höchstens {ZONEN_MAX} Flächen und Linien"
            )));
        }
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO planung_zone (planung_id, typ, geometrie_typ, geometrie, label, farbe, \
                notiz, kreis_mitte_lat, kreis_mitte_lon, kreis_radius_m, erstellt_von) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(planung_id)
        .bind(neu.typ.as_str())
        .bind(neu.geometrie_typ)
        .bind(&neu.geometrie)
        .bind(&neu.label)
        .bind(&neu.farbe)
        .bind(&neu.notiz)
        .bind(neu.kreis.map(|k| k.mitte_lat))
        .bind(neu.kreis.map(|k| k.mitte_lon))
        .bind(neu.kreis.map(|k| k.radius_m))
        .bind(benutzer_id)
        .fetch_one(&mut *conn)
        .await?;
        Ok(PlanZone::from(zone_laden_tx(conn, planung_id, id).await?))
    })
}

/// Änderung einer Zone; jedes Feld für sich hat die Route schon geprüft (400). `None` lässt das
/// Feld stehen, `Some(None)` leert es.
#[derive(Debug, Clone, Default)]
pub struct ZonenAenderung {
    pub typ: Option<LageZoneTyp>,
    pub label: Option<Option<String>>,
    /// Normalisiert (`#rrggbb`, klein); zählt nur, wenn die Zone danach eine freie Skizze ist.
    pub farbe: Option<Option<String>>,
    pub notiz: Option<Option<String>>,
    pub kreis_radius_m: Option<f64>,
    pub kreis_mitte: Option<(f64, f64)>,
    /// Neue Geometrie derselben Klasse (punktweise Bearbeitung); nimmt die Kreisangaben.
    pub geometrie: Option<String>,
}

/// Der neue Stand einer Zone nach einer Änderung.
#[derive(Debug, Clone, PartialEq)]
struct ZonenStand {
    typ: LageZoneTyp,
    geometrie: String,
    label: Option<String>,
    farbe: Option<String>,
    notiz: Option<String>,
    kreis: Option<Kreis>,
}

/// Wendet eine Änderung auf den gespeicherten Stand an, mit den Prüfungen des Zusammenhangs (422)
/// wie an der Lagezone: Typ passt zur gespeicherten Geometrie, Kreisangaben nur an einem Kreis
/// und nie zusammen mit einer Geometrie, die Geometrie bleibt in ihrer Klasse.
fn wende_an(vorher: &ZonenZeile, a: &ZonenAenderung) -> Result<ZonenStand, AppError> {
    let kreis_wunsch = a.kreis_radius_m.is_some() || a.kreis_mitte.is_some();
    if kreis_wunsch && a.geometrie.is_some() {
        return Err(AppError::UnprocessableEntity(
            "Kreisangaben und Geometrie schließen sich aus".into(),
        ));
    }
    let typ = a.typ.unwrap_or(vorher.typ);
    if !lage_zone::geometrie_klasse_passt(typ.as_str(), &vorher.geometrie_typ) {
        return Err(AppError::UnprocessableEntity(format!(
            "Typ {} ist mit der vorhandenen Geometrie ({}) nicht zulässig",
            typ.as_str(),
            vorher.geometrie_typ
        )));
    }
    let mut kreis = vorher.kreis();
    let mut geometrie = vorher.geometrie.clone();
    if kreis_wunsch {
        let Some(k) = kreis else {
            return Err(AppError::UnprocessableEntity(
                "Die Zone ist kein Kreis; Radius und Mitte lassen sich nicht setzen".into(),
            ));
        };
        let (mitte_lat, mitte_lon) = a.kreis_mitte.unwrap_or((k.mitte_lat, k.mitte_lon));
        let neu = Kreis {
            mitte_lat,
            mitte_lon,
            radius_m: a.kreis_radius_m.unwrap_or(k.radius_m),
        };
        if neu != k {
            geometrie = lage_zone::kreis_polygon(neu.mitte_lat, neu.mitte_lon, neu.radius_m);
            kreis = Some(neu);
        }
    }
    if let Some(g) = &a.geometrie {
        let v: serde_json::Value = serde_json::from_str(g).map_err(|_| {
            AppError::UnprocessableEntity("geometrie ist kein gültiges JSON".into())
        })?;
        if v.get("type").and_then(|t| t.as_str()) != Some(vorher.geometrie_typ.as_str()) {
            return Err(AppError::UnprocessableEntity(format!(
                "geometrie.type passt nicht zur vorhandenen Geometrie ({})",
                vorher.geometrie_typ
            )));
        }
        lage_zone::pruefe_geometrie_struktur(&v, "geometrie")?;
        geometrie = g.clone();
        kreis = None;
    }
    let label = match &a.label {
        Some(l) => l.clone(),
        None => vorher.label.clone(),
    };
    let notiz = match &a.notiz {
        Some(n) => n.clone(),
        None => vorher.notiz.clone(),
    };
    // Die Farbe trägt nur eine freie Skizze; ein Wechsel weg davon leert sie.
    let farbe = if typ != LageZoneTyp::FreieSkizze {
        None
    } else {
        match &a.farbe {
            Some(f) => f.clone(),
            None => vorher.farbe.clone(),
        }
    };
    Ok(ZonenStand {
        typ,
        geometrie,
        label,
        farbe,
        notiz,
        kreis,
    })
}

/// Ändert eine Zone. Unbekannt 404, übernommen 409, Widerspruch zum Bestand 422.
pub async fn zone_aendern(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    id: i64,
    aenderung: &ZonenAenderung,
) -> Result<PlanZone, AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let vorher = zone_laden_tx(conn, planung_id, id).await?;
        let s = wende_an(&vorher, aenderung)?;
        sqlx::query(
            "UPDATE planung_zone SET typ = ?, geometrie = ?, label = ?, farbe = ?, notiz = ?, \
                kreis_mitte_lat = ?, kreis_mitte_lon = ?, kreis_radius_m = ?, \
                geaendert_at = datetime('now') \
             WHERE id = ? AND planung_id = ?",
        )
        .bind(s.typ.as_str())
        .bind(&s.geometrie)
        .bind(&s.label)
        .bind(&s.farbe)
        .bind(&s.notiz)
        .bind(s.kreis.map(|k| k.mitte_lat))
        .bind(s.kreis.map(|k| k.mitte_lon))
        .bind(s.kreis.map(|k| k.radius_m))
        .bind(id)
        .bind(planung_id)
        .execute(&mut *conn)
        .await?;
        Ok(PlanZone::from(zone_laden_tx(conn, planung_id, id).await?))
    })
}

/// Löscht eine Zone. Unbekannt 404, übernommen 409.
pub async fn zone_loeschen(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    id: i64,
) -> Result<(), AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let geloescht = sqlx::query("DELETE FROM planung_zone WHERE id = ? AND planung_id = ?")
            .bind(id)
            .bind(planung_id)
            .execute(&mut *conn)
            .await?
            .rows_affected();
        if geloescht == 0 {
            return Err(AppError::NotFound);
        }
        Ok(())
    })
}

// ---------------------------------------------------------------------------------------------
// Freie Zeichen schreiben
// ---------------------------------------------------------------------------------------------

/// Ein neues freies Zeichen, geprüft von der Route (Koordinate in WGS84, Beschreibung, Länge).
#[derive(Debug, Clone)]
pub struct NeuesZeichen {
    pub lat: f64,
    pub lon: f64,
    pub zeichen_spec: String,
    pub label: Option<String>,
}

/// Legt ein freies Zeichen an. Fremd oder unbekannt 404, übernommen 409, voll 422.
pub async fn zeichen_anlegen(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    benutzer_id: i64,
    neu: &NeuesZeichen,
) -> Result<PlanSymbol, AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let bisher: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM planung_zeichen WHERE planung_id = ?")
                .bind(planung_id)
                .fetch_one(&mut *conn)
                .await?;
        if bisher >= ZEICHEN_MAX {
            return Err(AppError::UnprocessableEntity(format!(
                "Eine Planung hat höchstens {ZEICHEN_MAX} freie Zeichen"
            )));
        }
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO planung_zeichen (planung_id, lat, lon, zeichen_spec, label, erstellt_von) \
             VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(planung_id)
        .bind(neu.lat)
        .bind(neu.lon)
        .bind(&neu.zeichen_spec)
        .bind(&neu.label)
        .bind(benutzer_id)
        .fetch_one(&mut *conn)
        .await?;
        Ok(PlanSymbol::from(
            zeichen_laden_tx(conn, planung_id, id).await?,
        ))
    })
}

/// Ändert Beschreibung und/oder Bezeichnung eines Zeichens; der Ort bleibt (wie am Einsatz).
/// Unbekannt 404, übernommen 409.
pub async fn zeichen_aendern(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    id: i64,
    zeichen_spec: Option<&str>,
    label: Option<Option<&str>>,
) -> Result<PlanSymbol, AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let vorher = zeichen_laden_tx(conn, planung_id, id).await?;
        sqlx::query(
            "UPDATE planung_zeichen SET zeichen_spec = ?, label = ?, geaendert_at = datetime('now') \
             WHERE id = ? AND planung_id = ?",
        )
        .bind(zeichen_spec.unwrap_or(&vorher.zeichen_spec))
        .bind(match label {
            Some(l) => l,
            None => vorher.label.as_deref(),
        })
        .bind(id)
        .bind(planung_id)
        .execute(&mut *conn)
        .await?;
        Ok(PlanSymbol::from(
            zeichen_laden_tx(conn, planung_id, id).await?,
        ))
    })
}

/// Löscht ein freies Zeichen. Unbekannt 404, übernommen 409.
pub async fn zeichen_loeschen(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    id: i64,
) -> Result<(), AppError> {
    write_retry!(pool, |conn| {
        super::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let geloescht = sqlx::query("DELETE FROM planung_zeichen WHERE id = ? AND planung_id = ?")
            .bind(id)
            .bind(planung_id)
            .execute(&mut *conn)
            .await?
            .rows_affected();
        if geloescht == 0 {
            return Err(AppError::NotFound);
        }
        Ok(())
    })
}

// ---------------------------------------------------------------------------------------------
// Übernahme und Kopie
// ---------------------------------------------------------------------------------------------

/// Die Zeichnungen der Planung, wie die Übernahme sie in den Einsatz bringt.
pub(crate) async fn paket_tx(
    conn: &mut SqliteConnection,
    planung_id: i64,
) -> Result<(Vec<PaketZone>, Vec<PaketZeichen>), AppError> {
    let zonen = zonen_zeilen_tx(conn, planung_id)
        .await?
        .into_iter()
        .map(|z| PaketZone {
            kreis: z.kreis(),
            typ: z.typ,
            geometrie_typ: z.geometrie_typ,
            geometrie: z.geometrie,
            label: z.label,
            farbe: z.farbe,
            notiz: z.notiz,
        })
        .collect();
    let zeichen = zeichen_zeilen_tx(conn, planung_id)
        .await?
        .into_iter()
        .map(|z| PaketZeichen {
            lat: z.lat,
            lon: z.lon,
            zeichen_spec: z.zeichen_spec,
            label: z.label,
        })
        .collect();
    Ok((zonen, zeichen))
}

/// Kopiert die Zeichnungen einer Planung an eine andere (Kopie, LLH-2299): Orte bleiben, wer
/// kopiert, gilt als Urheber.
pub(crate) async fn kopieren_tx(
    conn: &mut SqliteConnection,
    von: i64,
    nach: i64,
    benutzer_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO planung_zone (planung_id, typ, geometrie_typ, geometrie, label, farbe, notiz, \
            kreis_mitte_lat, kreis_mitte_lon, kreis_radius_m, erstellt_von) \
         SELECT ?, typ, geometrie_typ, geometrie, label, farbe, notiz, kreis_mitte_lat, \
            kreis_mitte_lon, kreis_radius_m, ? \
         FROM planung_zone WHERE planung_id = ? ORDER BY id",
    )
    .bind(nach)
    .bind(benutzer_id)
    .bind(von)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "INSERT INTO planung_zeichen (planung_id, lat, lon, zeichen_spec, label, erstellt_von) \
         SELECT ?, lat, lon, zeichen_spec, label, ? \
         FROM planung_zeichen WHERE planung_id = ? ORDER BY id",
    )
    .bind(nach)
    .bind(benutzer_id)
    .bind(von)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn zeile(typ: LageZoneTyp, geometrie_typ: &str, kreis: Option<Kreis>) -> ZonenZeile {
        ZonenZeile {
            id: 1,
            planung_id: 1,
            typ,
            geometrie_typ: geometrie_typ.into(),
            geometrie:
                r#"{"type":"Polygon","coordinates":[[[10,51],[10.1,51],[10,51.1],[10,51]]]}"#.into(),
            label: Some("Bühne".into()),
            farbe: Some("#ff0000".into()),
            notiz: None,
            kreis_mitte_lat: kreis.map(|k| k.mitte_lat),
            kreis_mitte_lon: kreis.map(|k| k.mitte_lon),
            kreis_radius_m: kreis.map(|k| k.radius_m),
            erstellt_at: String::new(),
            geaendert_at: String::new(),
        }
    }

    #[test]
    fn nur_reine_zeichnung_gibt_es_in_der_planung() {
        assert!(pruefe_typ("freie_skizze").is_ok());
        assert!(pruefe_typ("absperrgrenze").is_ok());
        assert!(matches!(
            pruefe_typ("gefahrengebiet"),
            Err(AppError::UnprocessableEntity(_))
        ));
        assert!(matches!(
            pruefe_typ("evakuierungsbezirk"),
            Err(AppError::UnprocessableEntity(_))
        ));
        assert!(matches!(
            pruefe_typ("quatsch"),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn typwechsel_weg_von_der_skizze_leert_die_farbe() {
        let v = zeile(LageZoneTyp::FreieSkizze, "Polygon", None);
        let s = wende_an(
            &v,
            &ZonenAenderung {
                typ: Some(LageZoneTyp::Sperrgebiet),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(s.farbe, None);
        assert_eq!(s.label.as_deref(), Some("Bühne"));
    }

    #[test]
    fn linie_kann_kein_absperrbereich_werden() {
        let v = zeile(LageZoneTyp::Absperrgrenze, "LineString", None);
        let fehler = wende_an(
            &v,
            &ZonenAenderung {
                typ: Some(LageZoneTyp::Absperrbereich),
                ..Default::default()
            },
        );
        assert!(matches!(fehler, Err(AppError::UnprocessableEntity(_))));
    }

    #[test]
    fn radius_nur_an_einem_kreis() {
        let v = zeile(LageZoneTyp::Sperrgebiet, "Polygon", None);
        let fehler = wende_an(
            &v,
            &ZonenAenderung {
                kreis_radius_m: Some(100.0),
                ..Default::default()
            },
        );
        assert!(matches!(fehler, Err(AppError::UnprocessableEntity(_))));
    }

    #[test]
    fn neuer_radius_rechnet_die_flaeche_neu_und_punkte_nehmen_den_kreis() {
        let k = Kreis {
            mitte_lat: 51.0,
            mitte_lon: 10.0,
            radius_m: 100.0,
        };
        let v = zeile(LageZoneTyp::Sperrgebiet, "Polygon", Some(k));
        let s = wende_an(
            &v,
            &ZonenAenderung {
                kreis_radius_m: Some(250.0),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(s.kreis.map(|k| k.radius_m), Some(250.0));
        assert_eq!(s.geometrie, lage_zone::kreis_polygon(51.0, 10.0, 250.0));

        let frei = r#"{"type":"Polygon","coordinates":[[[10,51],[10.2,51],[10,51.2],[10,51]]]}"#;
        let s = wende_an(
            &v,
            &ZonenAenderung {
                geometrie: Some(frei.into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(s.kreis, None);
        assert_eq!(s.geometrie, frei);
    }

    #[test]
    fn geometrie_bleibt_in_ihrer_klasse() {
        let v = zeile(LageZoneTyp::Sperrgebiet, "Polygon", None);
        let fehler = wende_an(
            &v,
            &ZonenAenderung {
                geometrie: Some(r#"{"type":"LineString","coordinates":[[10,51],[10,52]]}"#.into()),
                ..Default::default()
            },
        );
        assert!(matches!(fehler, Err(AppError::UnprocessableEntity(_))));
    }
}
