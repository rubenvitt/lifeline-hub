//! Die Seite des Hubs (LLH-2392, ADR-0153): Ein Helfergerät meldet sich an seiner Heimat für
//! einen Spiegel an, und die Heimat vermittelt die Kopplung an das ELW, das den Einsatz führt.
//!
//! - [`is_vermittelbar`]: ob ein Spiegel über eine Standardkopplung läuft, deren ELW die
//!   Fähigkeit `helfer_vermittlung` nennt. Sonst bleibt `join` 409 `relay_unsupported`.
//! - Die vermittelte Kopplung lebt am Hub wie eine lokale (Gerätekonto, Sitzung, Push); Ziel-IDs
//!   sind die des Spiegels. Jede Handlung des Geräts geht zusätzlich als Meldung in den Ausgang
//!   ([`super::ausgang`]), Verweise über [`super::abbildung`].

use super::abbildung::{self, Verweis};
use crate::error::AppError;
use crate::geraet::repo::HelferZielSpalte;
use crate::helfer::anmeldung::{qualifikationen_liste, Profil};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;

/// Kennung einer Instanzkopplung (`instanz_kopplung.id`).
pub type InstanzKopplungId = i64;

/// Bedingung in SQL über die Instanzkopplung `ik`: Sie trägt die Vermittlung. Eine aktive
/// Standardkopplung, in der diese Instanz die erreichte Seite ist und das ELW beim letzten Melden
/// die Fähigkeit genannt hat. Eine Direktkopplung vermittelt nie.
pub const KOPPLUNG_VERMITTELT_SQL: &str = "(ik.art = 'standard' AND ik.richtung = 'wird_gemeldet' \
     AND ik.zustand = 'aktiv' AND ik.gegenueber_helfer_vermittlung = 1)";

/// Die Instanzkopplung, über die der Einsatz vermittelt wird, wenn er ein laufender Spiegel ist,
/// dessen Org-Zuordnung zu einer Standardkopplung mit Richtung `WirdGemeldet` gehört, deren ELW
/// die Fähigkeit `helfer_vermittlung` nennt. `None` für einen lokalen Einsatz, einen
/// eingefrorenen Spiegel, eine Direktkopplung, ein ELW ohne die Fähigkeit und, solange diese
/// Instanz die Vermittlung selbst nicht kennt ([`super::is_aktiv`]).
pub async fn is_vermittelbar(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<InstanzKopplungId>, AppError> {
    if !super::is_aktiv() {
        return Ok(None);
    }
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT ik.id FROM einsatz e \
         JOIN einsatz_spiegel es ON es.einsatz_id = e.id \
         JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         JOIN instanz_kopplung ik ON ik.id = iko.kopplung_id \
         WHERE e.id = ? AND e.spiegel <> 0 AND es.beendet_at IS NULL \
           AND iko.widerrufen_at IS NULL AND {KOPPLUNG_VERMITTELT_SQL}"
    )))
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Die Instanzkopplung, an die die Helfer-Kopplung vermittelt ist (`vermittelt_an`); `None` für
/// eine lokale. 404 für eine unbekannte Kopplung.
pub async fn load_vermittelt_an(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Option<InstanzKopplungId>, AppError> {
    let zeile: Option<Option<i64>> =
        sqlx::query_scalar("SELECT vermittelt_an FROM geraet_kopplung WHERE id = ?")
            .bind(kopplung_id)
            .fetch_optional(&mut *conn)
            .await?;
    zeile.ok_or(AppError::NotFound)
}

/// Der Verweis auf ein Ziel des Spiegels für das ELW.
pub async fn ziel_verweis(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: HelferZielSpalte,
) -> Result<Verweis, AppError> {
    let (tabelle, id) = match ziel {
        HelferZielSpalte::Einheit(id) => ("einheit", id),
        HelferZielSpalte::Fahrzeug(id) => ("fahrzeug", id),
    };
    abbildung::nach_aussen(conn, einsatz_id, tabelle, id).await
}

/// `daten` der Meldung `angemeldet`: Profil, Wunschziel und Ortungswunsch, wie das ELW die ferne
/// Kopplung anlegt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AngemeldetDaten {
    pub name: String,
    #[serde(default)]
    pub qualifikationen: Vec<String>,
    #[serde(default)]
    pub telefon: Option<String>,
    #[serde(default)]
    pub ziel: Option<Verweis>,
    #[serde(default)]
    pub ortung_gewuenscht: bool,
    #[serde(default)]
    pub person_gewuenscht: bool,
    /// Ablauf der Kopplung am Hub (`zeit::FORMAT`, UTC).
    pub laeuft_ab_at: String,
}

/// `daten` der Meldung `angemeldet` als JSON ([`AngemeldetDaten`]).
pub fn angemeldet_daten(
    profil: &Profil,
    ziel: Option<Verweis>,
    ortung_gewuenscht: bool,
    person_gewuenscht: bool,
    laeuft_ab_at: &str,
) -> serde_json::Value {
    serde_json::json!(AngemeldetDaten {
        name: profil.name.clone(),
        qualifikationen: qualifikationen_liste(profil.qualifikationen.as_deref()),
        telefon: profil.telefon.clone(),
        ziel,
        ortung_gewuenscht,
        person_gewuenscht,
        laeuft_ab_at: laeuft_ab_at.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn angemeldet_daten_tragen_profil_und_ziel() {
        let profil = Profil {
            name: "Max M.".into(),
            qualifikationen: Some("Sanitäter,Gruppenführer".into()),
            telefon: None,
        };
        let ziel = Verweis {
            tabelle: "einheit".into(),
            schluessel: "3".into(),
            gegen: Some("9".into()),
        };
        let daten = angemeldet_daten(
            &profil,
            Some(ziel.clone()),
            true,
            false,
            "2026-12-03 10:00:00",
        );
        assert_eq!(daten["name"], "Max M.");
        assert_eq!(
            daten["qualifikationen"],
            serde_json::json!(["Sanitäter", "Gruppenführer"])
        );
        assert!(daten["telefon"].is_null());
        assert_eq!(daten["ortung_gewuenscht"], true);
        assert_eq!(daten["person_gewuenscht"], false);
        let zurueck: AngemeldetDaten = serde_json::from_value(daten).unwrap();
        assert_eq!(zurueck.ziel, Some(ziel));
        assert_eq!(zurueck.laeuft_ab_at, "2026-12-03 10:00:00");
    }
}
