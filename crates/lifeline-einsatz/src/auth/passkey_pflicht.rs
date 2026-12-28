//! Wann für ein Admin-Konto die Passkey-Pflicht gilt (ADR-0120, Spec `passwort-anmeldung`,
//! design.md D7). Liegt in Fach A, weil die Anmelde-Registry es braucht; die Instanzkopplung
//! (`instanz::stammdaten::geheimnis`) gibt es unter altem Pfad weiter (LLH-2699, ADR-0204).

use crate::error::AppError;
use sqlx::SqlitePool;

/// Ob die Org eines Kontos hier ihre Geheimnisse verteilt: diese Instanz ist für sie die
/// erreichte Seite einer aktiven Kopplung, die Geheimnisse trägt (Spec `passwort-anmeldung`,
/// design.md D7; LLH-1497: `traegt(Fluss::Geheimnisse)`, eine Direktkopplung vor Ort nie).
pub async fn is_org_verteilend(pool: &SqlitePool, org_id: i64) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM instanz_kopplung_org o \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE o.org_id = ? AND o.widerrufen_at IS NULL \
           AND k.richtung = 'wird_gemeldet' AND k.zustand IN ('aktiv', 'angebahnt') \
           AND k.art = 'standard')",
    )
    .bind(org_id)
    .fetch_one(pool)
    .await?)
}

/// Ob für dieses Konto die Passkey-Pflicht gilt, sobald es einen Passkey hat: ein System-Admin
/// einer verteilenden Org, oder einer, dessen Hash an einen ELW ging. Auch nach einem Widerruf:
/// der Hash bleibt dort (die Zeilen gehören danach der Instanz), also bleibt er hier wertlos. Erst
/// „ELW verloren“ räumt die Lieferspur, weil der gelieferte Hash dann ohnehin nicht mehr gilt.
pub async fn is_passkey_pflichtig(
    pool: &SqlitePool,
    benutzer: &crate::auth::Benutzer,
) -> Result<bool, AppError> {
    if benutzer.system_rolle != crate::auth::SystemRolle::Admin {
        return Ok(false);
    }
    let je_geliefert: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM instanz_geheimnis_lieferung WHERE benutzer_id = ?)",
    )
    .bind(benutzer.id)
    .fetch_one(pool)
    .await?;
    Ok(je_geliefert || is_org_verteilend(pool, benutzer.org_id).await?)
}
