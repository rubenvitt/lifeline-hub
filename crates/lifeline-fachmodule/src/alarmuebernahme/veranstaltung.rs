//! Veranstaltungen als Einsatzvorschläge (Design-Doc D15, LLH-1192 Teil 3).
//!
//! Ein Adapter `veranstaltungen_abruf` hält je Veranstaltung ihren letzten Stand in
//! `veranstaltung_extern` (LLH-2097). Nach jeder Übernahme gleicht [`abgleichen_tx`] in derselben
//! Transaktion die Vorschläge des Adapters an diesen Stand an:
//!
//! - **zugesagt**, Ende nicht vorbei, noch kein Vorschlag: ein neuer, offener Vorschlag.
//! - **zugesagt**, offener oder von der Quelle beendeter Vorschlag mit anderem Fingerabdruck: die
//!   Felder werden überschrieben; ein beendeter ist wieder offen (es hatte kein Mensch entschieden).
//! - **angefragt, abgesagt, entfernt** bei offenem Vorschlag: von der Quelle beendet (`abbruch`).
//! - Ein angenommener, verknüpfter oder verworfener Vorschlag bleibt, wie ein Mensch ihn
//!   entschieden hat.
//!
//! Der Abgleich vergleicht den Fingerabdruck der Veranstaltung mit dem am Vorschlag und schreibt
//! nur bei einem Unterschied; ein unveränderter Lauf schreibt nichts. Weil er jeden Lauf über alle
//! Veranstaltungen geht, holt er auch die nach, die vor diesem Teil schon zugesagt waren.
//!
//! Veranstaltungen lösen keinen Hinweis aus: Sie sind geplant, das Band auf „Einsätze“ zeigt sie
//! live.

use std::collections::HashMap;

use sqlx::SqliteConnection;

use super::repo::QuelleArt;
use crate::error::AppError;
use crate::veranstaltung_extern::vertrag::{VeranstaltungsArt, VeranstaltungsStatus};

/// Eine Zeile von `veranstaltung_extern`, so weit der Abgleich sie braucht.
#[derive(Debug, sqlx::FromRow)]
struct Stand {
    extern_id: String,
    name: String,
    art: VeranstaltungsArt,
    status: VeranstaltungsStatus,
    ort: String,
    veranstalter: String,
    bemerkung: String,
    beginn_at: String,
    ende_at: String,
    fingerabdruck: String,
}

/// Ein Vorschlag des Adapters: id, Zustand und Fingerabdruck beim letzten Abgleich.
type Vorschlaege = HashMap<String, (i64, String, Option<String>)>;

fn leer_ist_none(text: &str) -> Option<&str> {
    let t = text.trim();
    (!t.is_empty()).then_some(t)
}

/// Gleicht die Vorschläge eines Adapters an seine Veranstaltungen an (Modulkopf). Liefert die Zahl
/// der angelegten, geänderten und beendeten Vorschläge.
pub async fn abgleichen_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    adapter_id: &str,
    adapter_name: &str,
    jetzt: &str,
) -> Result<i64, AppError> {
    let staende: Vec<Stand> = sqlx::query_as(
        "SELECT extern_id, name, art, status, ort, veranstalter, bemerkung, beginn_at, ende_at, \
         fingerabdruck FROM veranstaltung_extern WHERE adapter_id = ? ORDER BY extern_id",
    )
    .bind(adapter_id)
    .fetch_all(&mut *conn)
    .await?;
    let zeilen: Vec<(String, i64, String, Option<String>)> = sqlx::query_as(
        "SELECT external_id, id, zustand, quelle_fingerabdruck FROM einsatzvorschlag \
         WHERE zugang_id = ? AND quelle_art = ? AND external_id IS NOT NULL",
    )
    .bind(adapter_id)
    .bind(QuelleArt::Veranstaltung.as_str())
    .fetch_all(&mut *conn)
    .await?;
    let vorschlaege: Vorschlaege = zeilen
        .into_iter()
        .map(|(ext, id, zustand, fp)| (ext, (id, zustand, fp)))
        .collect();

    let mut geschrieben = 0i64;
    for s in &staende {
        let zugesagt = s.status == VeranstaltungsStatus::Zugesagt;
        let geschah = match vorschlaege.get(&s.extern_id) {
            None if zugesagt && s.ende_at.as_str() >= jetzt => {
                anlegen_tx(conn, org_id, adapter_id, adapter_name, s, jetzt).await?;
                true
            }
            Some((id, zustand, fp)) if zugesagt && fp.as_deref() != Some(&s.fingerabdruck) => {
                match zustand.as_str() {
                    "offen" | "beendet" => {
                        fortschreiben_tx(conn, *id, adapter_name, s, jetzt).await?;
                        true
                    }
                    _ => false,
                }
            }
            Some((id, zustand, _)) if !zugesagt && zustand == "offen" => {
                beenden_tx(conn, *id, &s.fingerabdruck, jetzt).await?;
                true
            }
            _ => false,
        };
        if geschah {
            geschrieben += 1;
        }
    }
    Ok(geschrieben)
}

async fn anlegen_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    adapter_id: &str,
    adapter_name: &str,
    s: &Stand,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO einsatzvorschlag (org_id, quelle_art, zugang_id, quelle_name, profil, \
         external_id, meldung, ort_text, bezeichnung, veranstaltung_art, veranstalter, \
         beginn_geplant_at, ende_geplant_at, quelle_fingerabdruck, letzte_meldung_at, \
         angelegt_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(org_id)
    .bind(QuelleArt::Veranstaltung.as_str())
    .bind(adapter_id)
    .bind(adapter_name)
    .bind(&s.extern_id)
    .bind(leer_ist_none(&s.bemerkung))
    .bind(leer_ist_none(&s.ort))
    .bind(&s.name)
    .bind(s.art.as_str())
    .bind(leer_ist_none(&s.veranstalter))
    .bind(&s.beginn_at)
    .bind(&s.ende_at)
    .bind(&s.fingerabdruck)
    .bind(jetzt)
    .bind(jetzt)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Überschreibt die Felder mit dem neuen Stand; ein von der Quelle beendeter Vorschlag ist danach
/// wieder offen.
async fn fortschreiben_tx(
    conn: &mut SqliteConnection,
    id: i64,
    adapter_name: &str,
    s: &Stand,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE einsatzvorschlag SET quelle_name = ?, meldung = ?, ort_text = ?, \
         bezeichnung = ?, veranstaltung_art = ?, veranstalter = ?, beginn_geplant_at = ?, \
         ende_geplant_at = ?, quelle_fingerabdruck = ?, letzte_meldung_at = ?, \
         meldungen_anzahl = meldungen_anzahl + 1, zustand = 'offen', beendet_durch = NULL, \
         geschlossen_at = NULL \
         WHERE id = ? AND zustand IN ('offen', 'beendet')",
    )
    .bind(adapter_name)
    .bind(leer_ist_none(&s.bemerkung))
    .bind(leer_ist_none(&s.ort))
    .bind(&s.name)
    .bind(s.art.as_str())
    .bind(leer_ist_none(&s.veranstalter))
    .bind(&s.beginn_at)
    .bind(&s.ende_at)
    .bind(&s.fingerabdruck)
    .bind(jetzt)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Von der Quelle beendet: abgesagt, entfernt oder nicht mehr zugesagt.
async fn beenden_tx(
    conn: &mut SqliteConnection,
    id: i64,
    fingerabdruck: &str,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE einsatzvorschlag SET zustand = 'beendet', beendet_durch = 'abbruch', \
         geschlossen_at = ?, quelle_fingerabdruck = ?, letzte_meldung_at = ? \
         WHERE id = ? AND zustand = 'offen'",
    )
    .bind(jetzt)
    .bind(fingerabdruck)
    .bind(jetzt)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Der Adapter wird gelöscht: seine offenen Vorschläge sind von der Quelle beendet. Liefert ihre
/// Zahl (Live-Ereignis nach dem Commit, wenn größer null).
pub async fn quelle_geloescht_tx(
    conn: &mut SqliteConnection,
    adapter_id: &str,
    jetzt: &str,
) -> Result<u64, AppError> {
    Ok(sqlx::query(
        "UPDATE einsatzvorschlag SET zustand = 'beendet', beendet_durch = 'abbruch', \
         geschlossen_at = ? WHERE zugang_id = ? AND quelle_art = ? AND zustand = 'offen'",
    )
    .bind(jetzt)
    .bind(adapter_id)
    .bind(QuelleArt::Veranstaltung.as_str())
    .execute(&mut *conn)
    .await?
    .rows_affected())
}

#[cfg(test)]
mod tests;
