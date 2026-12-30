//! Schreiben und Lesen der Übung (LLH-2715). Jeder Wechsel ist ein `UPDATE … WHERE zustand = ?`:
//! Stimmt der Zustand nicht (mehr), ändert er keine Zeile und antwortet 422. So bleibt ein
//! gleichzeitiger Doppelklick an zwei Geräten ohne Wirkung auf die Uhr.

use chrono::{DateTime, Utc};
use sqlx::SqliteConnection;

use super::besetzung::RollenZuordnung;
use super::drehbuch::Drehbuch;
use super::uhr::uhr_anhaengen;
use super::{
    format_ms, parse_ms, uebungszeit_ms, UebungAnzeige, UebungEnde, UebungZustand, Uebungseinsatz,
};
use crate::error::AppError;

#[derive(sqlx::FromRow)]
struct Zeile {
    id: i64,
    zustand: String,
    uebungszeit_ms: i64,
    laeuft_seit: Option<String>,
}

impl Zeile {
    fn zustand(&self) -> Result<UebungZustand, AppError> {
        UebungZustand::parse(&self.zustand)
            .ok_or_else(|| AppError::Internal(format!("Ungültiger Übungszustand {}", self.zustand)))
    }

    fn anzeige(&self) -> Result<UebungAnzeige, AppError> {
        Ok(UebungAnzeige {
            id: self.id,
            state: self.zustand()?,
            exercise_time_ms: self.uebungszeit_ms,
            running_since: self
                .laeuft_seit
                .as_deref()
                .and_then(parse_ms)
                .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
        })
    }

    fn clock_now(&self, jetzt: DateTime<Utc>) -> i64 {
        uebungszeit_ms(
            self.uebungszeit_ms,
            self.laeuft_seit.as_deref().and_then(parse_ms),
            jetzt,
        )
    }
}

async fn load_open_row(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<Zeile>, AppError> {
    Ok(sqlx::query_as::<_, Zeile>(
        "SELECT id, zustand, uebungszeit_ms, laeuft_seit FROM uebung \
         WHERE einsatz_id = ? AND zustand <> 'beendet'",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Die nicht beendete Übung des Einsatzes, sonst `None`.
pub async fn load_open(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<UebungAnzeige>, AppError> {
    load_open_row(conn, einsatz_id)
        .await?
        .map(|z| z.anzeige())
        .transpose()
}

fn kein_uebergang(zustand: UebungZustand, was: &str) -> AppError {
    let wie = match zustand {
        UebungZustand::Vorbereitet => "vorbereitet",
        UebungZustand::Laeuft => "läuft",
        UebungZustand::Pausiert => "angehalten",
        UebungZustand::Beendet => "beendet",
    };
    AppError::UnprocessableEntity(format!("Die Übung ist {wie}; {was} geht nicht"))
}

/// Die offene Übung, deren Zustand einer aus `erlaubt` ist; sonst 422 (keine offene Übung oder
/// falscher Zustand).
async fn load_open_in(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erlaubt: &[UebungZustand],
    was: &str,
) -> Result<Zeile, AppError> {
    let Some(zeile) = load_open_row(conn, einsatz_id).await? else {
        return Err(AppError::UnprocessableEntity(format!(
            "Keine offene Übung; {was} geht nicht"
        )));
    };
    let zustand = zeile.zustand()?;
    if !erlaubt.contains(&zustand) {
        return Err(kein_uebergang(zustand, was));
    }
    Ok(zeile)
}

/// Schreibt den neuen Stand, nur wenn die Zeile noch im gelesenen Zustand steht, und hängt ihn an
/// den Verlauf der Uhr (LLH-2724).
async fn transition(
    conn: &mut SqliteConnection,
    zeile: &Zeile,
    zustand: UebungZustand,
    stand_ms: i64,
    laeuft_seit: Option<String>,
    erster_start: Option<String>,
    jetzt: DateTime<Utc>,
) -> Result<UebungAnzeige, AppError> {
    let geaendert = sqlx::query(concat!(
        "UPDATE uebung SET zustand = ?, uebungszeit_ms = ?, laeuft_seit = ?, \
                gestartet_at = COALESCE(gestartet_at, ?), geaendert_at = datetime('now'), \
                uhr_verlauf = ",
        uhr_anhaengen!(),
        " WHERE id = ? AND zustand = ?"
    ))
    .bind(zustand.as_str())
    .bind(stand_ms)
    .bind(&laeuft_seit)
    .bind(erster_start)
    .bind(format_ms(jetzt))
    .bind(stand_ms)
    .bind(laeuft_seit.is_some())
    .bind(zeile.id)
    .bind(&zeile.zustand)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert == 0 {
        return Err(AppError::UnprocessableEntity(
            "Die Übung hat sich inzwischen geändert".into(),
        ));
    }
    Ok(UebungAnzeige {
        id: zeile.id,
        state: zustand,
        exercise_time_ms: stand_ms,
        running_since: laeuft_seit
            .as_deref()
            .and_then(parse_ms)
            .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
    })
}

/// Legt eine Übung im Zustand `vorbereitet` an; 409, wenn schon eine offen ist. Mit Drehbuch
/// (LLH-2716) legt sie dessen Abschrift samt Rollen und Einlagen ab und prüft die Zuordnung der
/// Rollen zu den Stellen des Einsatzes (422).
pub async fn vorbereiten(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    benutzer_id: Option<i64>,
    drehbuch: Option<(&Drehbuch, &[RollenZuordnung])>,
) -> Result<UebungAnzeige, AppError> {
    let einsatz_id = uebungseinsatz.einsatz_id();
    if load_open_row(conn, einsatz_id).await?.is_some() {
        return Err(AppError::Conflict(
            "Im Einsatz gibt es schon eine offene Übung".into(),
        ));
    }
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO uebung (einsatz_id, angelegt_von) VALUES (?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .fetch_one(&mut *conn)
    .await?;
    if let Some((drehbuch, zuordnung)) = drehbuch {
        super::besetzung::ablegen(conn, uebungseinsatz, id, drehbuch, zuordnung).await?;
    }
    Ok(UebungAnzeige {
        id,
        state: UebungZustand::Vorbereitet,
        exercise_time_ms: 0,
        running_since: None,
    })
}

/// Startet die vorbereitete Übung bei T+0 (oder beim gesprungenen Stand).
pub async fn starten(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    jetzt: DateTime<Utc>,
) -> Result<UebungAnzeige, AppError> {
    let zeile = load_open_in(
        conn,
        uebungseinsatz.einsatz_id(),
        &[UebungZustand::Vorbereitet],
        "Starten",
    )
    .await?;
    let seit = format_ms(jetzt);
    transition(
        conn,
        &zeile,
        UebungZustand::Laeuft,
        zeile.uebungszeit_ms,
        Some(seit.clone()),
        Some(seit),
        jetzt,
    )
    .await
}

/// Hält die laufende Uhr an und schreibt den aufgelaufenen Stand fest.
pub async fn anhalten(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    jetzt: DateTime<Utc>,
) -> Result<UebungAnzeige, AppError> {
    let zeile = load_open_in(
        conn,
        uebungseinsatz.einsatz_id(),
        &[UebungZustand::Laeuft],
        "Anhalten",
    )
    .await?;
    let stand = zeile.clock_now(jetzt);
    transition(
        conn,
        &zeile,
        UebungZustand::Pausiert,
        stand,
        None,
        None,
        jetzt,
    )
    .await
}

/// Lässt die angehaltene Uhr ab ihrem Stand weiterlaufen.
pub async fn fortsetzen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    jetzt: DateTime<Utc>,
) -> Result<UebungAnzeige, AppError> {
    let zeile = load_open_in(
        conn,
        uebungseinsatz.einsatz_id(),
        &[UebungZustand::Pausiert],
        "Fortsetzen",
    )
    .await?;
    transition(
        conn,
        &zeile,
        UebungZustand::Laeuft,
        zeile.uebungszeit_ms,
        Some(format_ms(jetzt)),
        None,
        jetzt,
    )
    .await
}

/// Springt vorwärts auf `ziel_ms`. Läuft die Uhr, zählt sie ab dem Sprung weiter; steht sie,
/// bleibt sie stehen. Ein Ziel vor der Übungszeit jetzt ist 422.
pub async fn springen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    ziel_ms: i64,
    jetzt: DateTime<Utc>,
) -> Result<UebungAnzeige, AppError> {
    let zeile = load_open_in(
        conn,
        uebungseinsatz.einsatz_id(),
        &[UebungZustand::Laeuft, UebungZustand::Pausiert],
        "Springen",
    )
    .await?;
    if ziel_ms < zeile.clock_now(jetzt) {
        return Err(AppError::UnprocessableEntity(
            "Die Übungszeit springt nur vorwärts".into(),
        ));
    }
    let zustand = zeile.zustand()?;
    let laeuft_seit = (zustand == UebungZustand::Laeuft).then(|| format_ms(jetzt));
    transition(conn, &zeile, zustand, ziel_ms, laeuft_seit, None, jetzt).await
}

/// Beendet die offene Übung des Einsatzes, ohne Prüfpunkt: Beenden geht immer (auch bei
/// ausgeschaltetem Schalter, geänderter Art oder beim Abschluss). `true`, wenn eine endete.
pub async fn beenden(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    grund: UebungEnde,
    jetzt: DateTime<Utc>,
) -> Result<bool, AppError> {
    let Some(zeile) = load_open_row(conn, einsatz_id).await? else {
        return Ok(false);
    };
    let stand = zeile.clock_now(jetzt);
    let geaendert = sqlx::query(concat!(
        "UPDATE uebung SET zustand = 'beendet', uebungszeit_ms = ?, laeuft_seit = NULL, \
                beendet_at = ?, beendet_grund = ?, geaendert_at = datetime('now'), \
                uhr_verlauf = ",
        uhr_anhaengen!(),
        " WHERE id = ? AND zustand = ?"
    ))
    .bind(stand)
    .bind(crate::zeit::formatiere_utc(jetzt))
    .bind(grund.as_str())
    .bind(format_ms(jetzt))
    .bind(stand)
    .bind(false)
    .bind(zeile.id)
    .bind(&zeile.zustand)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert == 1 {
        // Die gespielten Stellen schweigen mit dem Ende (LLH-2718).
        super::spieler::konto::widerrufen(conn, zeile.id).await?;
    }
    Ok(geaendert == 1)
}
