//! Gespielte Stellen (LLH-2718, ADR-0205): Trainingsmodus 4/11, der Rahmen, in dem eine Stelle
//! „spielt, als wäre sie besetzt“.
//!
//! - **Wer schreibt:** je Rolle ein eigenes Konto ([`konto`]); UHS und Einheit schreiben unter
//!   einer internen Gerätekopplung ihres Einsatzes, nur über die Routen ihrer Funktionsansicht
//!   ([`akteur`]). Die Marke „gespielt“ ist das Verfasserkonto: [`gespielt_von_sql`].
//! - **Was sie tut:** ein Ablaufmodell je Stellenart ([`modell`], Teile 5–7) rechnet in festen
//!   Schritten von [`SCHRITT_MS`] Übungszeit; Zufall nur über den Startwert ([`zufall`]), Namen
//!   und Wortlaut aus [`namen`] und [`text`].
//! - **Wann:** [`takt`] ruft der Takt der Regie (LLH-2717) für jede laufende Übung. Er holt die
//!   Schritte bis zur Übungszeit jetzt nach, höchstens [`SCHRITTE_JE_TAKT`] je Aufruf. Wann er
//!   läuft, ändert den Ablauf nicht; Pause hält alles an, ein Sprung holt nach.
//! - **Gespielt oder besetzt:** je Rolle umschaltbar ([`gespielt_setzen`]), auch während der Übung.
//!
//! Den Zustand je Stelle hält `uebung_rolle` (`lauf_ms`, `zufall`, `lauf`); er übersteht einen
//! Neustart und geht mit dem Spiegel. Kein Timer hier (ADR-0205): der Takt kommt von außen.

pub mod akteur;
pub mod einheit;
pub mod konto;
pub mod modell;
pub mod namen;
pub mod text;
pub mod zufall;

use axum::Router;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::{SqliteConnection, SqlitePool};

use self::modell::{Ablaufmodell, Handlung, Modelle, Schritt, Stelle};
use self::zufall::Zufall;
use super::drehbuch::Rollenart;
use super::{parse_ms, uebungszeit_ms, Uebungseinsatz};
use crate::error::AppError;

/// Schrittweite der Ablaufmodelle in Übungszeit.
pub const SCHRITT_MS: i64 = 10_000;

/// Höchstens so viele Schritte je Stelle und Aufruf; den Rest holt der nächste Takt nach. Ein
/// Sprung um eine Stunde braucht so 360 Schritte, also sechs Takte.
pub const SCHRITTE_JE_TAKT: i64 = 60;

/// Größter Lauf (`uebung_rolle.lauf`), wie der CHECK der Migration 0495.
pub const LAUF_BYTES_MAX: usize = 16 * 1024;

/// So viele abgewiesene Handlungen hält der Lauf einer Stelle für Regie und Auswertung.
const ABGEWIESEN_MAX: usize = 10;

/// SQL-Ausdruck: die Rolle der gespielten Stelle, deren Konto in der Spalte steht, „Übungsregie“
/// für das Konto der Regie (digitale Einlagen, LLH-2717), sonst NULL. Die Marke „gespielt“ am
/// Lesen (Meldung, ETB-Eintrag, Person …): der Verfasser ist ein Konto des Trainingsmodus. Am Hub
/// bildet der Spiegel beide Seiten auf denselben Stellvertreter ab.
macro_rules! gespielt_von_sql {
    ($spalte:literal) => {
        concat!(
            "COALESCE((SELECT ur.rolle FROM uebung_rolle ur WHERE ur.konto_id = ",
            $spalte,
            "), (SELECT 'Übungsregie' FROM uebung ue WHERE ue.regie_konto_id = ",
            $spalte,
            "))"
        )
    };
}
pub(crate) use gespielt_von_sql;

/// Derselbe Ausdruck wie [`gespielt_von_sql`] für Abfragen außerhalb dieses Crates, die ein
/// einziges Literal sein müssen und ihn deshalb ausschreiben: Ihr Test vergleicht mit diesem
/// Wert (Handstatus der Einheit, LLH-2720).
pub fn gespielt_von(spalte: &str) -> String {
    format!(
        "COALESCE((SELECT ur.rolle FROM uebung_rolle ur WHERE ur.konto_id = {spalte}), \
         (SELECT 'Übungsregie' FROM uebung ue WHERE ue.regie_konto_id = {spalte}))"
    )
}

/// Der Lauf einer Stelle, wie er in `uebung_rolle.lauf` steht: der Zustand des Modells, sein
/// Zustandstext für die Regie und die zuletzt abgewiesenen Handlungen.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
struct Lauf {
    #[serde(default)]
    modell: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    lage: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    abgewiesen: Vec<Abgewiesen>,
}

/// Eine abgewiesene Handlung (Status nicht 2xx): Übungszeit, Anfrage, Antwort, Anlass.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Abgewiesen {
    pub ms: i64,
    pub methode: String,
    pub pfad: String,
    pub status: u16,
    pub anlass: String,
}

/// Eine ausgeführte Handlung, für Log und Tests.
#[derive(Debug, Clone, PartialEq)]
pub struct Ausgefuehrt {
    pub rolle: String,
    pub uebungszeit_ms: i64,
    pub handlung: Handlung,
    pub status: u16,
}

/// Was ein Takt getan hat.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct TaktBericht {
    /// Gelaufene Schritte je Rolle, in Reihenfolge.
    pub schritte: Vec<(String, i64)>,
    pub handlungen: Vec<Ausgefuehrt>,
}

/// Eine Stelle während eines Takts: ihre Zeile, ihr Modell und ihr Lauf bis zum Schreiben.
struct Spieler<'m> {
    r: RolleZeile,
    stelle: Stelle,
    modell: &'m dyn Ablaufmodell,
    lauf: Lauf,
    zufall: Zufall,
    naechster: i64,
    zuletzt: Option<i64>,
    n: i64,
}

/// Eine Rolle, wie der Takt sie liest.
#[derive(sqlx::FromRow)]
struct RolleZeile {
    id: i64,
    rolle: String,
    art: String,
    uhs_id: Option<i64>,
    einheit_id: Option<i64>,
    gespielt: bool,
    lauf_ms: Option<i64>,
    zufall: Option<i64>,
    lauf: Option<String>,
    kopplung_id: Option<i64>,
}

/// Ein Takt der gespielten Stellen einer Übung, mit den Ablaufmodellen dieses Stands.
pub async fn takt(
    pool: &SqlitePool,
    router: &Router,
    uebung_id: i64,
    jetzt: DateTime<Utc>,
) -> Result<(), AppError> {
    takt_mit(pool, router, uebung_id, jetzt, &modell::Standardmodelle)
        .await
        .map(|_| ())
}

/// Ein Takt mit gegebenen Modellen (Tests: Probemodell). Läuft die Übung nicht, ist der Einsatz
/// kein Übungseinsatz mehr, geführt woanders oder der Trainingsmodus aus, tut er nichts.
pub async fn takt_mit(
    pool: &SqlitePool,
    router: &Router,
    uebung_id: i64,
    jetzt: DateTime<Utc>,
    modelle: &dyn Modelle,
) -> Result<TaktBericht, AppError> {
    let mut bericht = TaktBericht::default();
    let kopf: Option<(i64, String, i64, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT einsatz_id, zustand, uebungszeit_ms, laeuft_seit, drehbuch FROM uebung WHERE id = ?",
    )
    .bind(uebung_id)
    .fetch_optional(pool)
    .await?;
    let Some((einsatz_id, zustand, stand_ms, laeuft_seit, drehbuch)) = kopf else {
        return Ok(bericht);
    };
    if zustand != super::UebungZustand::Laeuft.as_str() {
        return Ok(bericht);
    }
    let jetzt_ms = uebungszeit_ms(stand_ms, laeuft_seit.as_deref().and_then(parse_ms), jetzt);
    let drehbuch: Value = drehbuch
        .as_deref()
        .and_then(|d| serde_json::from_str(d).ok())
        .unwrap_or(Value::Null);
    let startwert = drehbuch["seed"].as_u64().unwrap_or(0);

    let zu_spielen = |r: &RolleZeile| {
        r.gespielt && Rollenart::parse(&r.art).is_some_and(|art| modelle.fuer(art).is_some())
    };
    let mut rollen = {
        let mut conn = pool.acquire().await?;
        if !darf_spielen(&mut conn, einsatz_id).await? {
            return Ok(bericht);
        }
        rollen_laden(&mut conn, uebung_id).await?
    };
    rollen.retain(|r| zu_spielen(r));
    if rollen.is_empty() {
        return Ok(bericht);
    }
    // Konten und Kopplungen fehlen nur beim ersten Takt (oder für eine neu gespielte Rolle).
    if rollen.iter().any(|r| r.kopplung_id.is_none()) {
        let ids: Vec<i64> = rollen.iter().map(|r| r.id).collect();
        rollen = crate::write_retry!(pool, |conn| {
            let merkmal = super::check_uebungseinsatz(conn, einsatz_id).await?;
            for id in &ids {
                konto::kopplung_der_rolle(conn, &merkmal, *id).await?;
            }
            rollen_laden(conn, uebung_id).await
        })?;
        rollen.retain(|r| zu_spielen(r));
    }

    let jetzt_text = crate::zeit::formatiere_utc(jetzt);
    let mut spieler: Vec<Spieler<'_>> = rollen
        .into_iter()
        .filter_map(|r| {
            let art = Rollenart::parse(&r.art)?;
            let modell = modelle.fuer(art)?;
            let stelle = Stelle {
                einsatz_id,
                rolle: r.rolle.clone(),
                art,
                uhs_id: r.uhs_id,
                einheit_id: r.einheit_id,
                parameter: parameter(&drehbuch, &r.rolle),
            };
            let lauf: Lauf = r
                .lauf
                .as_deref()
                .and_then(|l| serde_json::from_str(l).ok())
                .unwrap_or_default();
            let zufall = r
                .zufall
                .map(Zufall::aus_stand)
                .unwrap_or_else(|| Zufall::fuer_rolle(startwert, &r.rolle));
            Some(Spieler {
                naechster: r.lauf_ms.map_or(0, |ms| ms + SCHRITT_MS),
                zuletzt: None,
                n: 0,
                r,
                stelle,
                modell,
                lauf,
                zufall,
            })
        })
        .collect();

    // Schritt für Schritt über alle Stellen: zuerst die früheste Übungszeit, bei Gleichstand die
    // Rolle in Reihenfolge der Besetzung. So hängt die Reihenfolge der Handlungen nicht davon ab,
    // wann und wie oft der Takt läuft.
    while let Some(i) = spieler
        .iter()
        .enumerate()
        .filter(|(_, s)| s.naechster <= jetzt_ms && s.n < SCHRITTE_JE_TAKT)
        .min_by_key(|(i, s)| (s.naechster, *i))
        .map(|(i, _)| i)
    {
        let s = &mut spieler[i];
        let schritt = Schritt {
            nr: s.naechster / SCHRITT_MS,
            uebungszeit_ms: s.naechster,
            jetzt: jetzt_text.clone(),
        };
        bericht.schritte.push((s.r.rolle.clone(), schritt.nr));
        schritt_spielen(
            router,
            s.modell,
            &s.stelle,
            s.r.kopplung_id,
            &mut s.lauf,
            &mut s.zufall,
            schritt,
            &mut bericht,
        )
        .await;
        s.zuletzt = Some(s.naechster);
        s.naechster += SCHRITT_MS;
        s.n += 1;
    }

    for mut s in spieler {
        let Some(lauf_ms) = s.zuletzt else {
            continue;
        };
        s.lauf.lage = s.modell.lage(&s.stelle, &s.lauf.modell);
        let text = serde_json::to_string(&s.lauf).map_err(|e| AppError::Internal(e.to_string()))?;
        // Ein zu großer Lauf bleibt beim alten Stand; die Schritte zählen trotzdem, damit die
        // Stelle nicht dieselben Handlungen noch einmal schickt.
        let text = if text.len() > LAUF_BYTES_MAX {
            tracing::warn!(rolle = %s.r.rolle, bytes = text.len(), "Lauf der gespielten Stelle zu groß");
            None
        } else {
            Some(text)
        };
        let stand = s.zufall.stand();
        let id = s.r.id;
        crate::write_retry!(pool, |conn| {
            sqlx::query(
                "UPDATE uebung_rolle SET lauf_ms = ?, zufall = ?, lauf = COALESCE(?, lauf) \
                 WHERE id = ?",
            )
            .bind(lauf_ms)
            .bind(stand)
            .bind(&text)
            .bind(id)
            .execute(&mut *conn)
            .await?;
            Ok::<_, AppError>(())
        })?;
    }
    Ok(bericht)
}

/// Ein Schritt einer Stelle: Handlungen rechnen, nacheinander ausführen, Antworten zurückgeben.
/// Eine abgewiesene Handlung bricht nichts ab; sie steht im Log und im Lauf der Stelle.
#[allow(clippy::too_many_arguments)]
async fn schritt_spielen(
    router: &Router,
    modell: &dyn Ablaufmodell,
    stelle: &Stelle,
    kopplung_id: Option<i64>,
    lauf: &mut Lauf,
    zufall: &mut Zufall,
    schritt: Schritt,
    bericht: &mut TaktBericht,
) {
    let ms = schritt.uebungszeit_ms;
    for h in modell.schritt(stelle, &mut lauf.modell, zufall, schritt) {
        let ergebnis = akteur::ausfuehren(router, kopplung_id, &h).await;
        if !ergebnis.status.is_success() {
            tracing::info!(
                rolle = %stelle.rolle,
                methode = %h.methode,
                pfad = %h.pfad,
                status = ergebnis.status.as_u16(),
                anlass = %h.anlass,
                "Handlung der gespielten Stelle abgewiesen"
            );
            if lauf.abgewiesen.len() >= ABGEWIESEN_MAX {
                lauf.abgewiesen.remove(0);
            }
            lauf.abgewiesen.push(Abgewiesen {
                ms,
                methode: h.methode.to_string(),
                pfad: h.pfad.clone(),
                status: ergebnis.status.as_u16(),
                anlass: h.anlass.clone(),
            });
        }
        modell.antwort(stelle, &mut lauf.modell, &h, &ergebnis);
        bericht.handlungen.push(Ausgefuehrt {
            rolle: stelle.rolle.clone(),
            uebungszeit_ms: ms,
            status: ergebnis.status.as_u16(),
            handlung: h,
        });
    }
}

/// Ob der Einsatz die Stellen spielen lässt: der Prüfpunkt des Trainingsmodus ohne Schreiben.
async fn darf_spielen(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<bool, AppError> {
    match super::check_uebungseinsatz(conn, einsatz_id).await {
        Ok(_) => Ok(true),
        Err(e @ (AppError::Database(_) | AppError::Internal(_))) => Err(e),
        Err(_) => Ok(false),
    }
}

async fn rollen_laden(
    conn: &mut SqliteConnection,
    uebung_id: i64,
) -> Result<Vec<RolleZeile>, AppError> {
    Ok(sqlx::query_as::<_, RolleZeile>(
        "SELECT ur.id, ur.rolle, ur.art, ur.uhs_id, ur.einheit_id, ur.gespielt = 1 AS gespielt, \
                ur.lauf_ms, ur.zufall, ur.lauf, \
                (SELECT k.id FROM geraet_kopplung k \
                  WHERE k.uebung_rolle_id = ur.id AND k.widerrufen_at IS NULL) AS kopplung_id \
         FROM uebung_rolle ur WHERE ur.uebung_id = ? ORDER BY ur.nr",
    )
    .bind(uebung_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Parameter der Rolle aus dem Drehbuch (`cast[].model`), leer ohne.
fn parameter(drehbuch: &Value, rolle: &str) -> Map<String, Value> {
    drehbuch["cast"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|r| {
            r["role"]
                .as_str()
                .is_some_and(|n| n.to_lowercase() == rolle.to_lowercase())
        })
        .and_then(|r| r["model"].as_object().cloned())
        .unwrap_or_default()
}

/// Schaltet die Rolle `nr` der offenen Übung zwischen gespielt und besetzt, auch während sie
/// läuft. Zurück auf gespielt setzt die Stelle bei der Übungszeit jetzt fort, ohne die besetzte
/// Zeit nachzuholen. Ein ETB-Eintrag hält den Wechsel fest; seine Kennung kommt zurück (`None`,
/// wenn die Rolle schon so stand). Keine offene Übung 422, unbekannte Rolle 404.
pub async fn gespielt_setzen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    nr: i64,
    gespielt: bool,
    jetzt: DateTime<Utc>,
    von: i64,
) -> Result<Option<i64>, AppError> {
    let einsatz_id = uebungseinsatz.einsatz_id();
    let uebung: Option<(i64, i64, Option<String>)> = sqlx::query_as(
        "SELECT id, uebungszeit_ms, laeuft_seit FROM uebung \
         WHERE einsatz_id = ? AND zustand <> 'beendet'",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((uebung_id, stand_ms, laeuft_seit)) = uebung else {
        return Err(AppError::UnprocessableEntity("Keine offene Übung".into()));
    };
    let rolle: Option<(i64, String, bool)> = sqlx::query_as(
        "SELECT id, rolle, gespielt = 1 FROM uebung_rolle WHERE uebung_id = ? AND nr = ?",
    )
    .bind(uebung_id)
    .bind(nr)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((rolle_id, rolle, bisher)) = rolle else {
        return Err(AppError::NotFound);
    };
    if bisher == gespielt {
        return Ok(None);
    }
    if gespielt {
        // Der Schritt, in dem die Übungszeit jetzt liegt, gilt als gelaufen: weiter geht es mit
        // dem nächsten. Vor T+0 bleibt der Lauf leer und beginnt beim Start mit Schritt 0.
        let jetzt_ms = uebungszeit_ms(stand_ms, laeuft_seit.as_deref().and_then(parse_ms), jetzt);
        let lauf_ms = (jetzt_ms > 0).then(|| jetzt_ms / SCHRITT_MS * SCHRITT_MS);
        sqlx::query(
            "UPDATE uebung_rolle SET gespielt = 1, lauf_ms = COALESCE(?, lauf_ms) WHERE id = ?",
        )
        .bind(lauf_ms)
        .bind(rolle_id)
        .execute(&mut *conn)
        .await?;
    } else {
        sqlx::query("UPDATE uebung_rolle SET gespielt = 0 WHERE id = ?")
            .bind(rolle_id)
            .execute(&mut *conn)
            .await?;
    }
    sqlx::query("UPDATE uebung SET geaendert_at = datetime('now') WHERE id = ?")
        .bind(uebung_id)
        .execute(&mut *conn)
        .await?;
    let inhalt = if gespielt {
        format!("Übung: {rolle} wird ab jetzt gespielt.")
    } else {
        format!("Übung: {rolle} wird ab jetzt besetzt.")
    };
    let startwert = crate::einsatz::einstellungen::etb_startwert(&mut *conn, einsatz_id).await?;
    let etb_id = crate::etb::repo::anlegen_tx(
        &mut *conn,
        einsatz_id,
        von,
        startwert,
        crate::etb::repo::EintragDaten {
            typ: crate::etb::TYP_SYSTEM,
            inhalt: &inhalt,
            von: None,
            an: None,
            meldeweg: None,
            veranlassung: None,
            ereigniszeit: None,
            erfasst_lokal_at: None,
            berichtigt_eintrag_id: None,
        },
    )
    .await?;
    Ok(Some(etb_id))
}

#[cfg(test)]
mod tests;
