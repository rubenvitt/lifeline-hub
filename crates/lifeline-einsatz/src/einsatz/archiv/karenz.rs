//! Löschersuchen für eine Person in der Karenz nach dem Archivieren (LLH-2635, ADR-0189).
//!
//! Bis Phase B ihn schwärzt, hat ein archivierter Einsatz noch seinen Klartext. Ein fälliger
//! Personen-Antrag braucht dann keinen Archiv-Schlüssel: Der Lauf schwärzt die Person im Klartext
//! und baut die Blöcke daraus neu, mit derselben Nummer und Frist, an die heute geprüften
//! Schlüssel. Den allgemeinen Vollzug (`aufbewahrung::antrag::faellige`) überspringt der Antrag,
//! weil der Einsatz ein Archiv hat; den Befehl `archiv loeschersuchen` auch, weil er noch nicht
//! geschwärzt ist.
//!
//! 1. **Bauen** ohne Schreibsperre: Vollkopie des Einsatzes, die Personen der fälligen Anträge
//!    darin schwärzen (`loeschersuchen::schwaerzen`, wie am Einsatz), je bestehendem Block neu
//!    bauen und verschlüsseln.
//! 2. **Ablegen** in einer Transaktion: Stehen Anträge, Blöcke und Stand des Einsatzes noch wie
//!    beim Bau, ersetzt der Lauf jeden Block, merkt eingespielte Kopien der alten zum Abräumen
//!    vor, schwärzt die Personen im Klartext und schreibt Anträge und ETB. Sonst ändert er nichts;
//!    der nächste Lauf baut neu.
//!
//! Hat die Org keinen geprüften Archiv-Schlüssel mehr, lassen sich die Blöcke nicht neu bauen:
//! dann verwirft der Lauf das Archiv, statt die Person darin zu lassen.

use super::{bauen, loeschersuchen};
use crate::einsatz::aufbewahrung_kategorie as kategorie;
use crate::error::AppError;
use chrono::{DateTime, Utc};
use sqlx::SqlitePool;

/// Einsätze in der Karenz nach dem Archivieren mit fälligen Personen-Anträgen, aufsteigend.
pub async fn faellige_einsaetze(
    pool: &SqlitePool,
    jetzt: DateTime<Utc>,
) -> Result<Vec<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT DISTINCT s.einsatz_id FROM schwaerzung_antrag s \
           JOIN einsatz e ON e.id = s.einsatz_id \
         WHERE s.ziel_art NOT IN ('einsatz', 'medienkontakt') \
           AND s.zurueckgenommen_at IS NULL AND s.vollzogen_at IS NULL AND s.faellig_at <= ? \
           AND e.geschwaerzt_at IS NULL \
           AND EXISTS (SELECT 1 FROM einsatz_archiv a WHERE a.einsatz_id = s.einsatz_id) \
         ORDER BY s.einsatz_id",
    )
    .bind(crate::zeit::formatiere_utc(jetzt))
    .fetch_all(pool)
    .await?)
}

/// Ein Block, wie er beim Bau in der Ablage stand.
struct AlterBlock {
    zeile: i64,
    block: i64,
    gueltig_bis: Option<String>,
    sha256: String,
}

/// Ein neu gebauter Block für eine bestehende Zeile.
struct NeuerBlock {
    zeile: i64,
    block: bauen::Block,
}

/// Vollzieht die fälligen Personen-Anträge eines archivierten Einsatzes in der Karenz. Liefert
/// die Kennungen der ETB-Einträge, einen je Antrag; leer, wenn es nichts zu tun gab oder sich
/// etwas während des Baus geändert hat. Verteilt wird nicht: der Einsatz ist gesperrt.
pub async fn vollziehen(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: DateTime<Utc>,
) -> Result<Vec<i64>, AppError> {
    let jetzt_s = crate::zeit::formatiere_utc(jetzt);
    let antraege = loeschersuchen::faellige_antraege(pool, einsatz_id, &jetzt_s).await?;
    if antraege.is_empty() {
        return Ok(Vec::new());
    }
    let alte: Vec<AlterBlock> = sqlx::query_as::<_, (i64, i64, Option<String>, String)>(
        "SELECT id, block, gueltig_bis, sha256 FROM einsatz_archiv WHERE einsatz_id = ? \
         ORDER BY block",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?
    .into_iter()
    .map(|(zeile, block, gueltig_bis, sha256)| AlterBlock {
        zeile,
        block,
        gueltig_bis,
        sha256,
    })
    .collect();
    if alte.is_empty() {
        return Ok(Vec::new());
    }
    let org_id: i64 = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_one(pool)
        .await?;
    let empfaenger = crate::org::archiv_empfaenger::gepruefte(pool, org_id).await?;
    let stand_vorher = super::stand(pool, einsatz_id).await?;

    // Schritt 1: bauen, ohne Schreibsperre. Ohne geprüften Schlüssel gibt es nichts zu bauen.
    let neu = if empfaenger.is_empty() {
        None
    } else {
        Some(bauen_ohne_personen(pool, einsatz_id, &antraege, &alte, &empfaenger, jetzt).await?)
    };
    let fingerabdruecke = serde_json::to_string(
        &empfaenger
            .iter()
            .map(|(_, f)| f.as_str())
            .collect::<Vec<_>>(),
    )
    .map_err(|e| AppError::Internal(format!("Archiv: {e}")))?;

    // Schritt 2: ablegen, in einer Transaktion.
    let etb_startwert = crate::einsatz::einstellungen::etb_startwert(pool, einsatz_id).await?;
    let etb_ids = crate::write_retry!(pool, |conn| {
        // Erst prüfen, dann schreiben: unter BEGIN IMMEDIATE schreibt niemand dazwischen.
        let jetzt_offen =
            loeschersuchen::faellige_antraege(&mut *conn, einsatz_id, &jetzt_s).await?;
        let gleich = jetzt_offen.len() == antraege.len()
            && jetzt_offen.iter().zip(&antraege).all(|(a, b)| a.id == b.id);
        let zeilen: Vec<(i64, String)> = sqlx::query_as(
            "SELECT id, sha256 FROM einsatz_archiv WHERE einsatz_id = ? ORDER BY block",
        )
        .bind(einsatz_id)
        .fetch_all(&mut *conn)
        .await?;
        let unveraendert = zeilen.len() == alte.len()
            && zeilen
                .iter()
                .zip(&alte)
                .all(|((id, sha), a)| *id == a.zeile && *sha == a.sha256);
        let geschwaerzt: Option<String> =
            sqlx::query_scalar("SELECT geschwaerzt_at FROM einsatz WHERE id = ?")
                .bind(einsatz_id)
                .fetch_one(&mut *conn)
                .await?;
        if !gleich
            || !unveraendert
            || geschwaerzt.is_some()
            || super::stand(&mut *conn, einsatz_id).await? != stand_vorher
        {
            return Ok(Vec::new());
        }
        let alte_sha: Vec<String> = alte.iter().map(|a| a.sha256.clone()).collect();
        super::kopien_vormerken_tx(&mut *conn, &alte_sha).await?;
        let archiv = match &neu {
            Some(bloecke) => {
                // Ein abgelaufener Block, den Phase N noch nicht gelöscht hat, ist nicht neu
                // gebaut: er geht jetzt, mit der Person.
                let behalten: Vec<i64> = bloecke.iter().map(|b| b.zeile).collect();
                for a in alte.iter().filter(|a| !behalten.contains(&a.zeile)) {
                    sqlx::query("DELETE FROM einsatz_archiv WHERE id = ?")
                        .bind(a.zeile)
                        .execute(&mut *conn)
                        .await?;
                }
                // Je Block einzeln gelesen, wie beim Archivieren: nie alle zugleich im Speicher.
                for b in bloecke {
                    sqlx::query(
                        "UPDATE einsatz_archiv SET sha256 = ?, groesse = ?, inhalt = ?, \
                            empfaenger_fingerabdruecke = ? WHERE id = ?",
                    )
                    .bind(&b.block.sha256)
                    .bind(b.block.groesse)
                    .bind(b.block.inhalt()?)
                    .bind(&fingerabdruecke)
                    .bind(b.zeile)
                    .execute(&mut *conn)
                    .await?;
                }
                crate::aufbewahrung::antrag::ArchivInKarenz::NeuGebaut(bloecke.len())
            }
            None => {
                super::alle_loeschen_tx(&mut *conn, einsatz_id).await?;
                crate::aufbewahrung::antrag::ArchivInKarenz::Verworfen(alte.len())
            }
        };
        let mut etb_ids = Vec::with_capacity(antraege.len());
        for a in &antraege {
            etb_ids.push(
                crate::aufbewahrung::antrag::in_karenz_vollziehen_tx(
                    &mut *conn,
                    a.id,
                    a.art,
                    a.person_id,
                    etb_startwert,
                    &jetzt_s,
                    archiv,
                )
                .await?,
            );
        }
        Ok(etb_ids)
    })?;
    drop(neu);
    if etb_ids.is_empty() {
        return Ok(etb_ids);
    }
    // Die alten Blöcke auch aus dem Write-Ahead-Log (LFH-725, wie nach einer Schwärzung).
    if let Err(e) = crate::db::wal_zurueckschreiben(pool).await {
        tracing::warn!(
            einsatz_id,
            "Archiv: WAL nach dem Löschersuchen in der Karenz nicht zurückgeschrieben: {e}"
        );
    }
    tracing::warn!(
        einsatz_id,
        antraege = etb_ids.len(),
        "Archiv: Löschersuchen in der Karenz vollzogen, Blöcke neu gebaut"
    );
    Ok(etb_ids)
}

/// Baut die noch gültigen Blöcke aus dem Klartext neu, die Personen der Anträge geschwärzt. Je
/// Block die Kategorien wie beim Archivieren (`bauen::plane_bloecke`): die, deren Frist mit dem
/// Block davor endet; für den ersten gültigen die schon abgelaufenen.
async fn bauen_ohne_personen(
    pool: &SqlitePool,
    einsatz_id: i64,
    antraege: &[loeschersuchen::Antrag],
    alte: &[AlterBlock],
    empfaenger: &[(crate::age_schluessel::Empfaenger, String)],
    jetzt: DateTime<Utc>,
) -> Result<Vec<NeuerBlock>, AppError> {
    let jetzt_s = crate::zeit::formatiere_utc(jetzt);
    let kategorien: Vec<(crate::einsatz::retention::Datenkategorie, String)> =
        kategorie::laden(pool, einsatz_id)
            .await?
            .into_iter()
            .filter_map(|k| k.frist_bis.map(|f| (k.kategorie, f)))
            .collect();
    let schluessel: Vec<crate::age_schluessel::Empfaenger> =
        empfaenger.iter().map(|(r, _)| r.clone()).collect();

    let voll = bauen::vollkopie(pool, einsatz_id).await?;
    {
        let kopie = bauen::oeffnen(voll.pfad(), false).await?;
        let geschwaerzt = loeschersuchen::schwaerzen(&kopie, einsatz_id, antraege).await;
        kopie.close().await;
        geschwaerzt?;
    }
    let mut vorher = jetzt_s.clone();
    let mut bloecke = Vec::with_capacity(alte.len());
    for a in alte {
        if a.gueltig_bis
            .as_deref()
            .is_some_and(|g| g <= jetzt_s.as_str())
        {
            continue;
        }
        let plan = bauen::BlockPlan {
            block: a.block,
            gueltig_bis: a.gueltig_bis.clone(),
            geschwaerzt: kategorien
                .iter()
                .filter(|(_, f)| f.as_str() <= vorher.as_str())
                .map(|(k, _)| *k)
                .collect(),
        };
        if let Some(g) = &a.gueltig_bis {
            vorher.clone_from(g);
        }
        bloecke.push(NeuerBlock {
            zeile: a.zeile,
            block: bauen::baue_block(&voll, einsatz_id, plan, &schluessel, jetzt).await?,
        });
    }
    Ok(bloecke)
}

#[cfg(test)]
mod tests;
