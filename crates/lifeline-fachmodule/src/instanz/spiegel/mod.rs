//! Spiegel und Anträge (LLH-1492, Change `polrv1lt-spiegel-antraege`, Specs `einsatz-spiegel` und
//! `spiegel-antraege`): Eine gekoppelte Instanz, die einen Einsatz nicht führt, hält ihn als
//! Lesekopie in denselben Tabellen wie ihre eigenen Einsätze. Nachgeholt wird über den Stand im
//! Änderungslog je Einsatz; geschrieben wird am Spiegel nur als Antrag an den Führer.
//!
//! - [`art`]: welche Tabellen gespiegelt werden, ihre Kategorie und die Trigger (D1, D3, D10).
//!
//! Änderungslog und Schreibschutz sitzen in Triggern, damit kein Schreibweg sie umgeht.

pub mod abbildung;
pub mod abgleich;
pub mod anhang;
pub mod antrag;
pub mod art;
mod ausgelassen;
pub mod bruchstelle;
pub mod fuehrung;
pub mod hinweis;
pub mod katalog;
pub mod kontingent;
pub mod lebensende;
pub mod liefern;
pub mod nachtrag;
mod nummer;
pub mod paket;
pub mod schema;
pub mod takt;
pub mod uebernehmen;
pub mod werte;

use crate::wire_enum::wire_enum;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

pub use crate::einsatz::spiegel_bausteine::{
    EinsatzSpiegelAnzeige, SpiegelSpalten, OHNE_STELLVERTRETER,
};
/// Beendet den Abgleich der Einsätze einer widerrufenen Org-Zuordnung (D14): Spiegel bleiben
/// lesbar und geschützt, offene Anträge an sie sind abgelehnt, gemerkte Stände des Gegenübers
/// fallen weg. Läuft in der Transaktion des Widerrufs, an beiden Seiten.
pub async fn beende_fuer_zuordnung(
    conn: &mut sqlx::SqliteConnection,
    kopplung_org_id: i64,
    jetzt: &str,
) -> Result<(), crate::error::AppError> {
    sqlx::query(
        "UPDATE spiegel_antrag SET zustand = 'abgelehnt', grund = 'Kopplung widerrufen.', \
         geaendert_at = ? WHERE zustand IN ('ausstehend', 'zugestellt') AND einsatz_id IN \
         (SELECT einsatz_id FROM einsatz_spiegel WHERE kopplung_org_id = ?)",
    )
    .bind(jetzt)
    .bind(kopplung_org_id)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "UPDATE einsatz_spiegel SET beendet_at = ? WHERE kopplung_org_id = ? AND beendet_at IS NULL",
    )
    .bind(jetzt)
    .bind(kopplung_org_id)
    .execute(&mut *conn)
    .await?;
    sqlx::query("DELETE FROM spiegel_ziel WHERE kopplung_org_id = ?")
        .bind(kopplung_org_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

pub use crate::einsatz::spiegel_bausteine::loeschen_unter_merker;

/// Nachricht, mit der die Schutz-Trigger abbrechen; `AppError` macht daraus 409 (D10).
pub const SCHUTZ_NACHRICHT: &str = crate::db::schutz::EINSATZ_IST_SPIEGEL;

// In Fach A (LLH-2699, ADR-0204): der Archivbau braucht die Kategorien.
pub use crate::einsatz::spiegel_bausteine::SpiegelKategorie;

wire_enum! {
    /// Freigabestufe eines Einsatzes (D2): welche Kategorien gespiegelt werden. Gebaut ist nur
    /// `alles`; eine spiegelnde Seite übernimmt einen Einsatz mit unbekannter Stufe nicht weiter.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
    pub enum Freigabestufe {
        Alles => "alles",
    }
}

impl Freigabestufe {
    /// Ob diese Stufe die Kategorie `k` spiegelt. Lesende Ansichten am Spiegel (Lagebild für
    /// Externe, LLH-1496) zeigen ein Feld nur, wenn seine Kategorie übertragen wird.
    pub fn liefert(&self, _k: SpiegelKategorie) -> bool {
        match self {
            Freigabestufe::Alles => true,
        }
    }
}

#[cfg(test)]
mod tests;
