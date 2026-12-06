//! Handstatus einer Einheit ohne Fahrzeug in der Transaktion des Aufrufers: geteilt von der Route
//! (`routes/einsatz_einheit.rs`, `handstatus_setzen`) und dem Demo-Import (LLH-2316).

use crate::error::AppError;
use crate::katalog::StatusKategorie;
use crate::status_ruecknahme::HandStatusRuecknahmeBeleg;
use crate::zeitachse::repo::Beruehrt;
use sqlx::SqliteConnection;

/// Was das Setzen geschrieben hat; die Live-Meldungen daraus schickt der Aufrufer nach dem Commit.
#[derive(Debug, Default)]
pub struct HandstatusGeschrieben {
    pub beruehrt: Beruehrt,
    pub wieder_verfuegbar: bool,
    pub etb_id: Option<i64>,
    /// Beleg für „Rückgängig“ (LLH-1986), nur bei einem echten Wechsel.
    pub beleg: Option<HandStatusRuecknahmeBeleg>,
}

/// Setzt den Handstatus (Prüfungen von Einsatz, Einheit und Katalog beim Aufrufer): Zeitachse,
/// System-ETB und das Ergebnis für Live-Meldungen und „wieder verfügbar“.
pub async fn setzen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    eid: i64,
    status_id: Option<i64>,
    benutzer_id: i64,
    startwert: i64,
    jetzt: &str,
) -> Result<HandstatusGeschrieben, AppError> {
    let mut g = HandstatusGeschrieben::default();
    let Some(w) = super::repo::setze_hand_status_tx(
        conn,
        einsatz_id,
        eid,
        status_id,
        Some(benutzer_id),
        jetzt,
    )
    .await?
    else {
        return Ok(g);
    };
    g.beleg = w.zuruecknehmbar.then(|| HandStatusRuecknahmeBeleg {
        vorher_status_id: w.vorher_id,
        status_id,
        gesetzt_at: jetzt.to_string(),
    });
    g.wieder_verfuegbar =
        StatusKategorie::wird_wieder_verfuegbar(w.vorher_kategorie, w.nachher_kategorie);
    // LFH-552: ein markierter Handstatus wirkt wie ein Wechsel an der Einheit.
    if let Some(sid) = status_id {
        if let Some((_, ereignis, b)) = crate::zeitachse::repo::aus_einheit_handstatus_tx(
            conn,
            einsatz_id,
            benutzer_id,
            eid,
            sid,
            jetzt,
        )
        .await?
        {
            super::repo::merke_status_ereignis_tx(conn, einsatz_id, eid, ereignis).await?;
            g.beruehrt = b;
        }
    }
    g.etb_id = Some(
        crate::etb::system_audit_tx(
            conn,
            einsatz_id,
            benutzer_id,
            startwert,
            &format!(
                "Einheit «{}»: Status «{}» → «{}»",
                w.name,
                w.vorher.as_deref().unwrap_or("—"),
                w.nachher.as_deref().unwrap_or("—")
            ),
        )
        .await?,
    );
    Ok(g)
}
