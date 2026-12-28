//! Teil von `helfer::push` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fuehrung` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use crate::ios_push::relais::Umgebung;
use sqlx::SqliteConnection;

/// Löscht die Anmeldung der Kopplung (Abmelden, Token ungültig, Ende der Kopplung). Dasselbe wie
/// `loeschen::<HelferPushAnmeldung>` ohne Token in `lifeline-fachmodule`, wo Halter und Versand
/// liegen (LLH-2699, ADR-0204).
pub async fn delete_registration(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM helfer_push_anmeldung WHERE kopplung_id = ?")
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Eine Push-Anmeldung, wie die App sie schickt (`PUT /api/devices/me/push`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HelferPushAnmeldung {
    pub kopplung_id: i64,
    /// Kennung der Anmeldung (AAD der Verschlüsselung, ADR-0090).
    pub kennung: String,
    pub token: String,
    pub umgebung: Umgebung,
    pub schluessel: [u8; 32],
    /// iOS erlaubt der App Critical Alerts (LLH-2158); nur dann geht ein Auftrag mit der
    /// Relais-Stufe `kritisch`.
    pub kritisch: bool,
}

/// Die Push-Anmeldung eines Helfergeräts für Alarme (`PUT /api/helper-devices/me/push`,
/// ADR-0176); Felder wie [`HelferPushAnmeldung`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HelferGeraetPush {
    pub geraet_id: i64,
    pub kennung: String,
    pub token: String,
    pub umgebung: Umgebung,
    pub schluessel: [u8; 32],
    pub kritisch: bool,
}
