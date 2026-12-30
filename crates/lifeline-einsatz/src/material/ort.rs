//! Teil von `material::ort` in Fach A (LLH-2700, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use sqlx::SqliteConnection;

/// Ein Ort eines Postens; die ID ist die Zeile des Ziels im Einsatz.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MaterialOrt {
    /// `einsatz_einheit.id`
    Einheit(i64),
    /// `einsatz_fahrzeug.id` (Beladung)
    Fahrzeug(i64),
    /// `uhs.id`
    Uhs(i64),
    /// `bereitstellungsraum.id`
    Bereitstellungsraum(i64),
}

impl MaterialOrt {
    /// Der Ort aus den vier Spalten (`einheit_id`, `einsatz_fahrzeug_id`, `uhs_id`, `br_id`);
    /// `None` = ohne Ort. Die Datenbank lässt höchstens einen zu.
    pub fn aus_spalten(
        einheit_id: Option<i64>,
        einsatz_fahrzeug_id: Option<i64>,
        uhs_id: Option<i64>,
        br_id: Option<i64>,
    ) -> Option<Self> {
        einheit_id
            .map(Self::Einheit)
            .or(einsatz_fahrzeug_id.map(Self::Fahrzeug))
            .or(uhs_id.map(Self::Uhs))
            .or(br_id.map(Self::Bereitstellungsraum))
    }

    /// Die vier Spalten eines Orts in der Folge `einheit_id`, `einsatz_fahrzeug_id`, `uhs_id`,
    /// `br_id`.
    pub fn spalten(ort: Option<Self>) -> [Option<i64>; 4] {
        let mut s = [None; 4];
        match ort {
            Some(Self::Einheit(id)) => s[0] = Some(id),
            Some(Self::Fahrzeug(id)) => s[1] = Some(id),
            Some(Self::Uhs(id)) => s[2] = Some(id),
            Some(Self::Bereitstellungsraum(id)) => s[3] = Some(id),
            None => {}
        }
        s
    }
}

/// Wie viele Posten des Einsatzes liegen noch an diesem Ort? Gezählt wird nur Material im Einsatz
/// (`beendet_at IS NULL`). Storno von UHS und Bereitstellungsraum lehnt ab, solange es welche gibt
/// (LLH-1249), sonst zeigte ein Posten auf einen stornierten Ort.
pub async fn count_posten_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ort: MaterialOrt,
) -> Result<i64, AppError> {
    let (spalte, id) = match ort {
        MaterialOrt::Einheit(id) => ("einheit_id", id),
        MaterialOrt::Fahrzeug(id) => ("einsatz_fahrzeug_id", id),
        MaterialOrt::Uhs(id) => ("uhs_id", id),
        MaterialOrt::Bereitstellungsraum(id) => ("br_id", id),
    };
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT COUNT(*) FROM einsatz_material \
         WHERE einsatz_id = ? AND {spalte} = ? AND beendet_at IS NULL"
    )))
    .bind(einsatz_id)
    .bind(id)
    .fetch_one(&mut *conn)
    .await?)
}
