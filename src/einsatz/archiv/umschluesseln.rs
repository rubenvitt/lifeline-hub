//! Archive an die aktuellen Archiv-Schlüssel der Org neu verschlüsseln (LLH-2638, ADR-0190).
//!
//! Ein Block ist an die Schlüssel verschlüsselt, die beim Archivieren geprüft waren
//! (`empfaenger_fingerabdruecke`). Trägt die Org einen quantensicheren Schlüssel (`age1pq1…`)
//! ein, gehen neue Blöcke nur noch an die pq-Schlüssel (`org::archiv_empfaenger::gepruefte`);
//! die alten bleiben an den klassischen. Der Server hat nur die öffentlichen Schlüssel, darum
//! erledigt das der Befehl `lifeline-hub archiv umschluesseln --identitaet …` mit einem privaten
//! Schlüssel, der die alten Blöcke öffnet, im Muster von `loeschersuchen`:
//!
//! 1. **Bauen** ohne Schreibsperre: jeden Block, dessen Schlüssel nicht mehr den geprüften der
//!    Org entsprechen, entschlüsseln und an sie neu verschlüsseln. Der Inhalt bleibt Byte für
//!    Byte gleich; es wird nichts migriert oder geschwärzt.
//! 2. **Ablegen** in einer Transaktion: Sind die Blöcke unverändert, ersetzt der Lauf Inhalt,
//!    `sha256`, Größe und Fingerabdrücke (Nummer und Frist bleiben), führt eingespielte Kopien
//!    auf den neuen `sha256` nach und schreibt die Admin-Spur. Sonst ändert er nichts.
//!
//! Der neue `sha256` sperrt ältere Downloads an dieser Installation (`einspielen::hier_geloescht`):
//! wer einen Block wieder einspielen will, lädt ihn neu herunter.

use super::bauen;
use crate::auth::admin_audit::{self, AdminAktion, Ziel};
use crate::backup::verschluesselung::Schluessel;
use crate::error::AppError;
use sqlx::SqlitePool;
use std::collections::BTreeSet;

/// Wer umschlüsselt, in der Admin-Spur.
const BEFEHL: &str = "Befehl archiv umschluesseln";

/// Was ein Lauf an einem Einsatz umgeschlüsselt hat.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Umgeschluesselt {
    pub einsatz_id: i64,
    /// Einsatznummer bzw. `#<id>`.
    pub einsatz_kennung: String,
    /// Zahl der neu verschlüsselten Blöcke.
    pub bloecke: usize,
}

/// Die Fingerabdrücke eines Blocks als Menge (die Spalte ist ein JSON-Array).
fn menge(json: &str) -> BTreeSet<String> {
    serde_json::from_str::<Vec<String>>(json)
        .unwrap_or_default()
        .into_iter()
        .collect()
}

/// Die geprüften Schlüssel einer Org: die Empfänger und ihre Fingerabdrücke.
async fn ziel(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<(Vec<crate::age_schluessel::Empfaenger>, Vec<String>), AppError> {
    let gepruefte = crate::org::archiv_empfaenger::gepruefte(pool, org_id).await?;
    Ok(gepruefte.into_iter().unzip())
}

/// Einsätze mit mindestens einem Block, dessen Schlüssel nicht den geprüften der Org
/// entsprechen, aufsteigend; mit `org` nur die dieser Organisation, mit `einsatz` nur dieser.
/// Eine Org ohne geprüften Schlüssel liefert keinen (ihre Blöcke lassen sich nicht neu
/// verschlüsseln).
pub async fn kandidaten(
    pool: &SqlitePool,
    org: Option<i64>,
    einsatz: Option<i64>,
) -> Result<Vec<i64>, AppError> {
    let zeilen: Vec<(i64, i64, String)> = sqlx::query_as(
        "SELECT a.einsatz_id, e.org_id, a.empfaenger_fingerabdruecke FROM einsatz_archiv a \
           JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE (?1 IS NULL OR e.org_id = ?1) AND (?2 IS NULL OR a.einsatz_id = ?2) \
         ORDER BY a.einsatz_id, a.block",
    )
    .bind(org)
    .bind(einsatz)
    .fetch_all(pool)
    .await?;
    let mut je_org: std::collections::HashMap<i64, BTreeSet<String>> = Default::default();
    let mut ergebnis: Vec<i64> = Vec::new();
    for (einsatz_id, org_id, fingerabdruecke) in zeilen {
        if ergebnis.last() == Some(&einsatz_id) {
            continue;
        }
        let soll = match je_org.get(&org_id) {
            Some(s) => s,
            None => {
                let (_, f) = ziel(pool, org_id).await?;
                je_org.entry(org_id).or_insert(f.into_iter().collect())
            }
        };
        if !soll.is_empty() && menge(&fingerabdruecke) != *soll {
            ergebnis.push(einsatz_id);
        }
    }
    Ok(ergebnis)
}

/// Ein neu verschlüsselter Block.
struct NeuerBlock {
    zeile: i64,
    alt_sha256: String,
    datei: bauen::Zwischendatei,
    groesse: i64,
    sha256: String,
}

/// Die neu verschlüsselten Blöcke eines Einsatzes, bereit zur Ablage.
pub struct Bau {
    einsatz_id: i64,
    org_id: i64,
    einsatz_kennung: String,
    bloecke: Vec<NeuerBlock>,
    fingerabdruecke: String,
}

/// Schlüsselt die Blöcke eines archivierten Einsatzes um. `Ok(None)`, wenn alle schon an den
/// geprüften Schlüsseln liegen oder sich das Archiv während des Baus geändert hat (dann baut der
/// nächste Aufruf neu). Ein Schlüssel, der einen Block nicht öffnet, und eine Org ohne geprüften
/// Archiv-Schlüssel sind Fehler; beides ändert nichts.
pub async fn umschluesseln(
    pool: &SqlitePool,
    einsatz_id: i64,
    schluessel: &Schluessel,
) -> Result<Option<Umgeschluesselt>, AppError> {
    match neu_bauen(pool, einsatz_id, schluessel).await? {
        Some(bau) => ablegen(pool, bau).await,
        None => Ok(None),
    }
}

/// Schritt 1, ohne Schreibsperre: die Blöcke mit veralteten Schlüsseln neu verschlüsseln.
pub async fn neu_bauen(
    pool: &SqlitePool,
    einsatz_id: i64,
    schluessel: &Schluessel,
) -> Result<Option<Bau>, AppError> {
    let Some((org_id, nummer)): Option<(i64, Option<String>)> =
        sqlx::query_as("SELECT org_id, einsatznummer_intern FROM einsatz WHERE id = ?")
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?
    else {
        return Ok(None);
    };
    let (schluessel_neu, fingerabdruecke) = ziel(pool, org_id).await?;
    if schluessel_neu.is_empty() {
        return Err(AppError::Validation(
            "Die Organisation hat keinen geprüften Archiv-Schlüssel; die Blöcke lassen sich \
             nicht neu verschlüsseln."
                .into(),
        ));
    }
    let soll: BTreeSet<String> = fingerabdruecke.iter().cloned().collect();
    let fingerabdruecke = serde_json::to_string(&fingerabdruecke)
        .map_err(|e| AppError::Internal(format!("Archiv: {e}")))?;
    // Erst nur die Kennzeichen; die Inhalte einzeln, damit nie mehr als ein Block im Speicher
    // liegt (wie beim Löschersuchen).
    let alte: Vec<(i64, i64, String, String)> = sqlx::query_as(
        "SELECT id, block, sha256, empfaenger_fingerabdruecke FROM einsatz_archiv \
         WHERE einsatz_id = ? ORDER BY block",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let verzeichnis = bauen::verzeichnis(pool).await?;
    let mut bloecke = Vec::new();
    for (zeile, block, alt_sha256, alt_fingerabdruecke) in alte {
        if menge(&alt_fingerabdruecke) == soll {
            continue;
        }
        let Some(inhalt): Option<Vec<u8>> =
            sqlx::query_scalar("SELECT inhalt FROM einsatz_archiv WHERE id = ? AND sha256 = ?")
                .bind(zeile)
                .bind(&alt_sha256)
                .fetch_optional(pool)
                .await?
        else {
            // Inzwischen gelöscht oder ersetzt: der nächste Aufruf baut neu.
            return Ok(None);
        };
        let teil = format!("{}{block}", bauen::TEIL_UMSCHLUESSELN);
        let klar = bauen::entschluesseln(&inhalt, schluessel, &verzeichnis, einsatz_id, &teil)
            .map_err(|e| match e {
                AppError::Validation(m) => AppError::Validation(format!("Block {block}: {m}")),
                andere => andere,
            })?;
        drop(inhalt);
        let (datei, groesse, sha256) = bauen::verschluesseln(
            klar,
            &verzeichnis,
            einsatz_id,
            &format!("{teil}-age"),
            &schluessel_neu,
        )
        .await?;
        bloecke.push(NeuerBlock {
            zeile,
            alt_sha256,
            datei,
            groesse,
            sha256,
        });
    }
    if bloecke.is_empty() {
        return Ok(None);
    }
    Ok(Some(Bau {
        einsatz_id,
        org_id,
        einsatz_kennung: crate::aufbewahrung::antrag::einsatz_kennung(
            nummer.as_deref(),
            einsatz_id,
        ),
        bloecke,
        fingerabdruecke,
    }))
}

/// Schritt 2, in einer Transaktion: prüfen, dass die Blöcke noch dem Stand des Baus entsprechen,
/// dann ersetzen und die Spur schreiben. `Ok(None)`, wenn nicht.
pub async fn ablegen(pool: &SqlitePool, bau: Bau) -> Result<Option<Umgeschluesselt>, AppError> {
    let Bau {
        einsatz_id,
        org_id,
        einsatz_kennung,
        bloecke,
        fingerabdruecke,
    } = bau;
    let anzahl = bloecke.len();
    let abgelegt = crate::write_retry!(pool, |conn| {
        // Erst prüfen, dann schreiben: unter BEGIN IMMEDIATE schreibt niemand dazwischen.
        for b in &bloecke {
            let da: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM einsatz_archiv \
                 WHERE id = ? AND einsatz_id = ? AND sha256 = ?)",
            )
            .bind(b.zeile)
            .bind(einsatz_id)
            .bind(&b.alt_sha256)
            .fetch_one(&mut *conn)
            .await?;
            if !da {
                return Ok(false);
            }
        }
        // Je Block einzeln gelesen, wie beim Archivieren: nie alle neuen Blöcke zugleich im
        // Speicher.
        for b in &bloecke {
            let inhalt = std::fs::read(b.datei.pfad())
                .map_err(|e| AppError::Internal(format!("Archiv: neuer Block lesen: {e}")))?;
            sqlx::query(
                "UPDATE einsatz_archiv SET sha256 = ?, groesse = ?, inhalt = ?, \
                    empfaenger_fingerabdruecke = ? WHERE id = ?",
            )
            .bind(&b.sha256)
            .bind(b.groesse)
            .bind(inhalt.as_slice())
            .bind(&fingerabdruecke)
            .bind(b.zeile)
            .execute(&mut *conn)
            .await?;
            // Eine hier eingespielte Kopie hat denselben Inhalt; ein späteres Löschersuchen
            // findet sie über den neuen `sha256` (`super::kopien_vormerken_tx`).
            sqlx::query("UPDATE einsatz_archiv_eingespielt SET sha256 = ? WHERE sha256 = ?")
                .bind(&b.sha256)
                .bind(&b.alt_sha256)
                .execute(&mut *conn)
                .await?;
        }
        admin_audit::schreibe_ohne_akteur_tx(
            &mut *conn,
            AdminAktion::ArchivUmgeschluesselt,
            org_id,
            BEFEHL,
            Ziel::Archiv(&einsatz_kennung),
        )
        .await?;
        Ok(true)
    })?;
    drop(bloecke);
    if !abgelegt {
        return Ok(None);
    }
    // Die alten Blöcke auch aus dem Write-Ahead-Log (wie nach dem Löschersuchen).
    if let Err(e) = crate::db::wal_zurueckschreiben(pool).await {
        tracing::warn!(
            einsatz_id,
            "Archiv: WAL nach dem Umschlüsseln nicht zurückgeschrieben: {e}"
        );
    }
    tracing::warn!(
        einsatz_id,
        bloecke = anzahl,
        "Archiv: Blöcke an die geprüften Archiv-Schlüssel neu verschlüsselt"
    );
    Ok(Some(Umgeschluesselt {
        einsatz_id,
        einsatz_kennung,
        bloecke: anzahl,
    }))
}

#[cfg(test)]
mod tests;
