//! Speicher der Skizzen (LLH-2583, ADR-0182): Kopf in `skizze`, Zeichnungen über den Kern
//! [`crate::zeichnung`] (`Ablage::Skizze`). Den Lesezugriff prüft [`super::zugriff`]; jeder
//! Schreibweg prüft in seiner Transaktion noch einmal, dass die Skizze dem Konto gehört
//! ([`schreibbar_tx`]), und rückt `geaendert_at` vor (die Liste sortiert danach).

use sqlx::{SqliteConnection, SqlitePool};

use super::{Sketch, SketchSymbol, SketchTransferResult, SketchZone, SKIZZEN_MAX};
use crate::auth::Benutzer;
use crate::error::AppError;
use crate::write_retry;
use crate::zeichnung::{self, Ablage, NeueZone, NeuesZeichen, ZonenAenderung};

/// Spalten einer [`Sketch`]; gebunden werden Konto, Admin-Merkmal, Konto (in dieser Reihenfolge).
const SKETCH_SELECT: &str = "SELECT s.id, s.name, s.geteilt AS shared, \
        (s.erstellt_von = ?) AS is_own, b.anzeigename AS created_by_name, \
        (s.erstellt_von = ? OR (s.geteilt = 1 AND ?)) AS can_delete, \
        (SELECT COUNT(*) FROM skizze_zone z WHERE z.skizze_id = s.id) AS zone_count, \
        (SELECT COUNT(*) FROM skizze_zeichen z WHERE z.skizze_id = s.id) AS symbol_count, \
        s.erstellt_at AS created_at, s.geaendert_at AS updated_at \
    FROM skizze s JOIN benutzer b ON b.id = s.erstellt_von";

/// Die Skizzen, die `benutzer` lesen darf: eigene und geteilte der Organisation, zuletzt
/// geänderte zuerst.
pub async fn liste(pool: &SqlitePool, benutzer: &Benutzer) -> Result<Vec<Sketch>, AppError> {
    Ok(sqlx::query_as::<_, Sketch>(sqlx::AssertSqlSafe(format!(
        "{SKETCH_SELECT} WHERE s.org_id = ? AND (s.erstellt_von = ? OR s.geteilt = 1) \
         ORDER BY s.geaendert_at DESC, s.id DESC"
    )))
    .bind(benutzer.id)
    .bind(benutzer.id)
    .bind(benutzer.ist_admin())
    .bind(benutzer.org_id)
    .bind(benutzer.id)
    .fetch_all(pool)
    .await?)
}

async fn laden_tx(
    conn: &mut SqliteConnection,
    benutzer: &Benutzer,
    id: i64,
) -> Result<Sketch, AppError> {
    sqlx::query_as::<_, Sketch>(sqlx::AssertSqlSafe(format!(
        "{SKETCH_SELECT} WHERE s.id = ? AND s.org_id = ? AND (s.erstellt_von = ? OR s.geteilt = 1)"
    )))
    .bind(benutzer.id)
    .bind(benutzer.id)
    .bind(benutzer.ist_admin())
    .bind(id)
    .bind(benutzer.org_id)
    .bind(benutzer.id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Eine Skizze, wie `benutzer` sie sieht (404, wenn er sie nicht lesen darf).
pub async fn laden(pool: &SqlitePool, benutzer: &Benutzer, id: i64) -> Result<Sketch, AppError> {
    let mut conn = pool.acquire().await?;
    laden_tx(&mut conn, benutzer, id).await
}

/// Die Skizze gehört `benutzer_id` und besteht noch (404 sonst); rückt `geaendert_at` vor.
pub async fn schreibbar_tx(
    conn: &mut SqliteConnection,
    skizze_id: i64,
    benutzer_id: i64,
) -> Result<(), AppError> {
    let getroffen = sqlx::query(
        "UPDATE skizze SET geaendert_at = datetime('now') WHERE id = ? AND erstellt_von = ?",
    )
    .bind(skizze_id)
    .bind(benutzer_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if getroffen == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Legt eine Skizze mit allem Gezeichneten in einem Zug an („Ablegen“). Mehr als
/// [`SKIZZEN_MAX`] je Konto oder mehr Zeichnungen als je Skizze erlaubt: 422, nichts geschrieben.
pub async fn anlegen(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    name: &str,
    zonen: &[NeueZone],
    zeichen: &[NeuesZeichen],
) -> Result<Sketch, AppError> {
    write_retry!(pool, |conn| {
        let bisher: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM skizze WHERE erstellt_von = ?")
            .bind(benutzer.id)
            .fetch_one(&mut *conn)
            .await?;
        if bisher >= SKIZZEN_MAX {
            return Err(AppError::UnprocessableEntity(format!(
                "Ein Konto hat höchstens {SKIZZEN_MAX} Skizzen"
            )));
        }
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO skizze (org_id, name, erstellt_von) VALUES (?, ?, ?) RETURNING id",
        )
        .bind(benutzer.org_id)
        .bind(name)
        .bind(benutzer.id)
        .fetch_one(&mut *conn)
        .await?;
        zeichnung::anlegen_tx(conn, Ablage::Skizze(id), benutzer.id, zonen, zeichen).await?;
        laden_tx(conn, benutzer, id).await
    })
}

/// Name und/oder Teilen ändern; nur der Ersteller (den Zugriff prüft die Route, hier noch einmal
/// in der Transaktion).
pub async fn aendern(
    pool: &SqlitePool,
    benutzer: &Benutzer,
    id: i64,
    name: Option<&str>,
    geteilt: Option<bool>,
) -> Result<Sketch, AppError> {
    write_retry!(pool, |conn| {
        schreibbar_tx(conn, id, benutzer.id).await?;
        sqlx::query(
            "UPDATE skizze SET name = COALESCE(?, name), geteilt = COALESCE(?, geteilt) \
             WHERE id = ?",
        )
        .bind(name)
        .bind(geteilt)
        .bind(id)
        .execute(&mut *conn)
        .await?;
        laden_tx(conn, benutzer, id).await
    })
}

/// Löscht eine Skizze samt Zeichnungen (CASCADE). Das Recht ([`super::zugriff::SkizzeKopf::darf_loeschen`])
/// prüft die Route.
pub async fn loeschen(pool: &SqlitePool, id: i64) -> Result<(), AppError> {
    let geloescht = sqlx::query("DELETE FROM skizze WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?
        .rows_affected();
    if geloescht == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Zeichnungen
// ---------------------------------------------------------------------------------------------

/// Alle Flächen und Linien der Skizze. Den Lesezugriff prüft der Aufrufer.
pub async fn zonen(pool: &SqlitePool, id: i64) -> Result<Vec<SketchZone>, AppError> {
    let mut conn = pool.acquire().await?;
    Ok(zeichnung::zonen_tx(&mut conn, Ablage::Skizze(id))
        .await?
        .into_iter()
        .map(SketchZone::from)
        .collect())
}

/// Alle freien Zeichen der Skizze. Den Lesezugriff prüft der Aufrufer.
pub async fn zeichen(pool: &SqlitePool, id: i64) -> Result<Vec<SketchSymbol>, AppError> {
    let mut conn = pool.acquire().await?;
    Ok(zeichnung::zeichen_tx(&mut conn, Ablage::Skizze(id))
        .await?
        .into_iter()
        .map(SketchSymbol::from)
        .collect())
}

pub async fn zone_anlegen(
    pool: &SqlitePool,
    id: i64,
    benutzer_id: i64,
    neu: &NeueZone,
) -> Result<SketchZone, AppError> {
    write_retry!(pool, |conn| {
        schreibbar_tx(conn, id, benutzer_id).await?;
        let z = zeichnung::zone_anlegen_tx(conn, Ablage::Skizze(id), benutzer_id, neu).await?;
        Ok(SketchZone::from(z))
    })
}

pub async fn zone_aendern(
    pool: &SqlitePool,
    id: i64,
    benutzer_id: i64,
    zone_id: i64,
    aenderung: &ZonenAenderung,
) -> Result<SketchZone, AppError> {
    write_retry!(pool, |conn| {
        schreibbar_tx(conn, id, benutzer_id).await?;
        let z = zeichnung::zone_aendern_tx(conn, Ablage::Skizze(id), zone_id, aenderung).await?;
        Ok(SketchZone::from(z))
    })
}

pub async fn zone_loeschen(
    pool: &SqlitePool,
    id: i64,
    benutzer_id: i64,
    zone_id: i64,
) -> Result<(), AppError> {
    write_retry!(pool, |conn| {
        schreibbar_tx(conn, id, benutzer_id).await?;
        zeichnung::zone_loeschen_tx(conn, Ablage::Skizze(id), zone_id).await
    })
}

pub async fn zeichen_anlegen(
    pool: &SqlitePool,
    id: i64,
    benutzer_id: i64,
    neu: &NeuesZeichen,
) -> Result<SketchSymbol, AppError> {
    write_retry!(pool, |conn| {
        schreibbar_tx(conn, id, benutzer_id).await?;
        let z = zeichnung::zeichen_anlegen_tx(conn, Ablage::Skizze(id), benutzer_id, neu).await?;
        Ok(SketchSymbol::from(z))
    })
}

pub async fn zeichen_aendern(
    pool: &SqlitePool,
    id: i64,
    benutzer_id: i64,
    zeichen_id: i64,
    zeichen_spec: Option<&str>,
    label: Option<Option<&str>>,
    erwartet: &zeichnung::ZeichenAltwerte,
) -> Result<SketchSymbol, AppError> {
    write_retry!(pool, |conn| {
        schreibbar_tx(conn, id, benutzer_id).await?;
        let z = zeichnung::zeichen_aendern_tx(
            conn,
            Ablage::Skizze(id),
            zeichen_id,
            zeichen_spec,
            label,
            erwartet,
        )
        .await?;
        Ok(SketchSymbol::from(z))
    })
}

pub async fn zeichen_loeschen(
    pool: &SqlitePool,
    id: i64,
    benutzer_id: i64,
    zeichen_id: i64,
) -> Result<(), AppError> {
    write_retry!(pool, |conn| {
        schreibbar_tx(conn, id, benutzer_id).await?;
        zeichnung::zeichen_loeschen_tx(conn, Ablage::Skizze(id), zeichen_id).await
    })
}

// ---------------------------------------------------------------------------------------------
// Übernahme
// ---------------------------------------------------------------------------------------------

fn leer() -> AppError {
    AppError::UnprocessableEntity("Die Skizze ist leer".into())
}

/// Kopiert die Zeichnungen der Skizze an eine Planung (LLH-2583): Planung nicht übernommen (409),
/// Grenzen der Planung (422), leere Skizze 422. Den Lesezugriff auf die Skizze und das
/// Planungsrecht prüft die Route.
pub async fn in_planung(
    pool: &SqlitePool,
    org_id: i64,
    planung_id: i64,
    skizze_id: i64,
    benutzer_id: i64,
) -> Result<SketchTransferResult, AppError> {
    write_retry!(pool, |conn| {
        crate::planung::repo::schreibbar_tx(conn, org_id, planung_id).await?;
        let (zones, symbols) = zeichnung::kopieren_tx(
            conn,
            Ablage::Skizze(skizze_id),
            Ablage::Planung(planung_id),
            benutzer_id,
        )
        .await?;
        if zones + symbols == 0 {
            return Err(leer());
        }
        Ok(SketchTransferResult { zones, symbols })
    })
}

/// Was die Übernahme in einen Einsatz geschrieben hat: Zonen, Zeichen, ETB-Eintrag.
#[derive(Debug, Clone, Default)]
pub struct InEinsatz {
    pub zone_ids: Vec<i64>,
    pub zeichen_ids: Vec<i64>,
    pub etb_id: i64,
}

/// ETB-Wortlaut der Übernahme: Name der Skizze und die Anzahl.
pub fn etb_text(name: &str, zonen: usize, zeichen: usize) -> String {
    let mut teile = Vec::new();
    if zonen > 0 {
        teile.push(if zonen == 1 {
            "1 Zone".to_string()
        } else {
            format!("{zonen} Zonen")
        });
    }
    if zeichen > 0 {
        teile.push(if zeichen == 1 {
            "1 freies Zeichen".to_string()
        } else {
            format!("{zeichen} freie Zeichen")
        });
    }
    format!(
        "Skizze „{name}“ auf die Lagekarte übernommen: {}",
        teile.join(", ")
    )
}

/// Legt die Zeichnungen der Skizze auf der Lagekarte des Einsatzes an (alle Ansichten, ohne
/// Bezirk), über die Anlegewege der Lagekarte und mit einem System-ETB-Eintrag, alles in einer
/// Transaktion. Leere Skizze 422. Recht am Einsatz und Lesezugriff auf die Skizze prüft die Route.
pub async fn in_einsatz(
    pool: &SqlitePool,
    einsatz_id: i64,
    skizze_id: i64,
    name: &str,
    benutzer_id: i64,
) -> Result<InEinsatz, AppError> {
    let startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    write_retry!(pool, |conn| {
        let (zonen, zeichen) = zeichnung::paket_tx(conn, Ablage::Skizze(skizze_id)).await?;
        if zonen.is_empty() && zeichen.is_empty() {
            return Err(leer());
        }
        let mut aus = InEinsatz::default();
        for z in &zonen {
            aus.zone_ids.push(
                crate::lage_zone::repo::anlegen_tx(
                    &mut *conn,
                    einsatz_id,
                    crate::lage_zone::repo::ZoneNeu {
                        typ: z.typ.as_str(),
                        geometrie_typ: &z.geometrie_typ,
                        geometrie: &z.geometrie,
                        label: z.label.as_deref(),
                        farbe: z.farbe.as_deref(),
                        notiz: z.notiz.as_deref(),
                        ansicht_id: None,
                        evakuierungsbezirk_id: None,
                        kreis: z.kreis,
                        erstellt_von: benutzer_id,
                    },
                )
                .await?,
            );
        }
        for z in &zeichen {
            aus.zeichen_ids.push(
                crate::freies_zeichen::repo::anlegen_tx(
                    &mut *conn,
                    einsatz_id,
                    crate::freies_zeichen::repo::ZeichenNeu {
                        lat: z.lat,
                        lon: z.lon,
                        zeichen_spec: &z.zeichen_spec,
                        label: z.label.as_deref(),
                        ansicht_id: None,
                        erstellt_von: benutzer_id,
                    },
                )
                .await?,
            );
        }
        // Neuer Weg ins ETB: die Grenze selbst prüfen (`src/AGENTS.md`, `etb::INHALT_MAX`).
        let text = etb_text(name, zonen.len(), zeichen.len());
        if text.chars().count() > crate::etb::INHALT_MAX {
            return Err(AppError::Validation("ETB-Text zu lang".into()));
        }
        aus.etb_id =
            crate::etb::system_audit_tx(conn, einsatz_id, benutzer_id, startwert, &text).await?;
        Ok(aus)
    })
}
