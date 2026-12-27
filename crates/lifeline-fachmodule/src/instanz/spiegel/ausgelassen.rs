//! Ausgelassene Zeilen am Spiegel und die Zeilen, die an ihnen hängen (LLH-2346, Variante B, von
//! Ruben am 02.12.2026 gewählt).
//!
//! Eine neue Zeile ohne gültigen Pflicht-Zeitpunkt (LLH-2339), eine nach der Prüfung abgelehnte
//! und eine Zeile „zu groß“ (LLH-1630) legt der Spiegel nicht an; der Stand rückt über sie hinweg.
//! Sie kommt erst wieder, wenn der Führer sie ändert. Eine Zeile, die auf sie verweist, käme dann
//! aber nicht mit, denn ihr Stand liegt darunter. Deshalb:
//!
//! - [`merken`]: Die ausgelassene Zeile steht in `spiegel_ausgelassen`.
//! - [`nachholen_merken`]: Wartet eine Zeile mit Pflichtverweis auf sie, hält sie den Stand nicht
//!   fest; ebenso eine Zeile, deren nullbarer Verweis auf sie leer bleibt. Ihr Stand kommt als
//!   `nachholen_ab` an den Eintrag (der kleinste zählt). Eine wartende Zeile gilt selbst als
//!   ausgelassen, damit eine Zeile, die wiederum auf sie zeigt, ebenso wenig festhält.
//! - [`erledigen`]: Kommt die Zeile gültig an, fällt der Eintrag weg. Lag `nachholen_ab` vor dieser
//!   Lieferung, nennt die Funktion ihn: Der Spiegel setzt seinen Stand davor zurück, und der
//!   nächste Abgleich bringt die abhängigen Zeilen erneut (wie `katalog_ab`, LLH-1629). Eine
//!   Löschung räumt den Eintrag ohne Rücksprung.

use sqlx::SqliteConnection;
use std::collections::HashSet;

/// Art und Schlüssel einer Zeile beim Führer.
pub type Schluessel = (String, String);

/// Die ausgelassenen Zeilen eines Spiegels.
pub async fn laden(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<HashSet<Schluessel>, sqlx::Error> {
    let zeilen: Vec<Schluessel> = sqlx::query_as(
        "SELECT art, fremder_schluessel FROM spiegel_ausgelassen WHERE einsatz_id = ?",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen.into_iter().collect())
}

/// Merkt eine ausgelassene Zeile; ein vorhandener Eintrag behält sein `nachholen_ab`.
pub async fn merken(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    art: &str,
    schluessel: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO spiegel_ausgelassen (einsatz_id, art, fremder_schluessel) VALUES (?, ?, ?) \
         ON CONFLICT DO NOTHING",
    )
    .bind(einsatz_id)
    .bind(art)
    .bind(schluessel)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Eine Zeile mit Stand `stand` hängt an der ausgelassenen Zeile: Sie kommt wieder, sobald diese
/// gültig ankommt.
pub async fn nachholen_merken(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    art: &str,
    schluessel: &str,
    stand: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO spiegel_ausgelassen (einsatz_id, art, fremder_schluessel, nachholen_ab) \
         VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO UPDATE SET \
         nachholen_ab = MIN(COALESCE(nachholen_ab, ?4), ?4)",
    )
    .bind(einsatz_id)
    .bind(art)
    .bind(schluessel)
    .bind(stand)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Räumt die Einträge der Zeilen, die diese Lieferung angelegt, geändert oder gelöscht hat
/// (`geschrieben`, `geloescht`). Liefert den kleinsten `nachholen_ab` einer geschriebenen Zeile,
/// der nicht über `seit` liegt: Abhängige Zeilen mit höherem Stand lagen in dieser Lieferung und
/// fanden ihr Ziel schon in den Runden der Übernahme.
pub async fn erledigen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    geschrieben: &[Schluessel],
    geloescht: &[Schluessel],
    seit: i64,
) -> Result<Option<i64>, sqlx::Error> {
    let mut zurueck: Option<i64> = None;
    for (art, schluessel) in geschrieben.iter().chain(geloescht) {
        let ab: Option<Option<i64>> = sqlx::query_scalar(
            "DELETE FROM spiegel_ausgelassen \
             WHERE einsatz_id = ? AND art = ? AND fremder_schluessel = ? RETURNING nachholen_ab",
        )
        .bind(einsatz_id)
        .bind(art)
        .bind(schluessel)
        .fetch_optional(&mut *conn)
        .await?;
        let Some(Some(ab)) = ab else {
            continue;
        };
        let ist_geloescht = geloescht.iter().any(|g| g.0 == *art && g.1 == *schluessel);
        if !ist_geloescht && ab <= seit {
            zurueck = Some(zurueck.map_or(ab, |z| z.min(ab)));
        }
    }
    Ok(zurueck)
}

/// Setzt den Stand des Spiegels vor `ab` zurück (nie unter 0).
pub async fn stand_zuruecksetzen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ab: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE einsatz_spiegel SET stand = MAX(0, MIN(stand, ?1 - 1)) WHERE einsatz_id = ?2",
    )
    .bind(ab)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
