//! Datenbankzugriff der Übernahmen. Schreibwege laufen in der Transaktion des Aufrufers
//! (`BEGIN IMMEDIATE`), damit Übernahme, Bearbeiter einer Meldung und ETB-Eintrag zusammen gelten.

use super::{UebernahmeAnzeige, UebernahmeBezugTyp, FRIST_MINUTEN, OHNE_STELLE};
use crate::error::AppError;
use crate::zeit;
use crate::zeitdarstellung::{zeitstil_laden, Zeitstil};
use sqlx::{SqliteConnection, SqlitePool};

/// Eine Zeile samt Name des Kontos.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Uebernahme {
    pub id: i64,
    pub bezug_typ: UebernahmeBezugTyp,
    pub bezug_id: i64,
    pub benutzer_id: i64,
    pub benutzer_name: String,
    pub stelle: String,
    pub uebernommen_at: String,
    pub frist_at: String,
    pub beendet_at: Option<String>,
}

impl Uebernahme {
    /// Läuft sie zu `jetzt` noch? Eine abgelaufene Frist zählt wie beendet.
    fn is_laufend(&self, jetzt: &str) -> bool {
        self.beendet_at.is_none() && self.frist_at.as_str() > jetzt
    }

    /// Die Antwort für das Konto `benutzer_id`.
    pub fn into_anzeige(self, benutzer_id: i64) -> UebernahmeAnzeige {
        UebernahmeAnzeige {
            id: self.id,
            reference_type: self.bezug_typ,
            reference_id: self.bezug_id,
            role: self.stelle,
            user_name: self.benutzer_name,
            since: self.uebernommen_at,
            until: self.frist_at,
            mine: self.benutzer_id == benutzer_id,
        }
    }
}

macro_rules! uebernahme_sql {
    ($rest:literal) => {
        concat!(
            "SELECT u.id, u.bezug_typ, u.bezug_id, u.benutzer_id, b.anzeigename AS benutzer_name, \
             u.stelle, u.uebernommen_at, u.frist_at, u.beendet_at \
             FROM uebernahme u JOIN benutzer b ON b.id = u.benutzer_id WHERE ",
            $rest
        )
    };
}

fn frist_nach(jetzt: &str, minuten: i64) -> Result<String, AppError> {
    zeit::plus_minuten(jetzt, minuten)
        .ok_or_else(|| AppError::Internal(format!("Zeitpunkt nicht lesbar: {jetzt}")))
}

/// Die laufenden Übernahmen des Einsatzes, älteste zuerst. Rechte je Bezug prüft der Aufrufer.
pub async fn list_laufende(
    pool: &SqlitePool,
    einsatz_id: i64,
    jetzt: &str,
) -> Result<Vec<Uebernahme>, AppError> {
    Ok(sqlx::query_as(uebernahme_sql!(
        "u.einsatz_id = ? AND u.beendet_at IS NULL AND u.frist_at > ? ORDER BY u.id"
    ))
    .bind(einsatz_id)
    .bind(jetzt)
    .fetch_all(pool)
    .await?)
}

/// Eine Übernahme dieses Einsatzes, auch eine beendete; fremd oder unbekannt ist 404.
pub async fn load<'c, E>(exec: E, einsatz_id: i64, id: i64) -> Result<Uebernahme, AppError>
where
    E: sqlx::Executor<'c, Database = sqlx::Sqlite>,
{
    sqlx::query_as(uebernahme_sql!("u.einsatz_id = ? AND u.id = ?"))
        .bind(einsatz_id)
        .bind(id)
        .fetch_optional(exec)
        .await?
        .ok_or(AppError::NotFound)
}

/// Bezeichnung des Bezugs für das ETB, nur mit Nummer: „Auftrag 6“, „Person R-009“. Eine Ablösung
/// hat keine Nummer und nennt die Einheit wie ihre übrigen Einträge. Gehört der Bezug nicht zu
/// diesem Einsatz, ist es 404.
pub async fn load_bezeichnung_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
) -> Result<String, AppError> {
    let sql = match typ {
        UebernahmeBezugTyp::Meldung => {
            "SELECT 'Meldung ' || lfd_nr FROM meldung WHERE id = ? AND einsatz_id = ?"
        }
        UebernahmeBezugTyp::Auftrag => {
            "SELECT 'Auftrag ' || lfd_nr FROM auftrag WHERE id = ? AND einsatz_id = ?"
        }
        UebernahmeBezugTyp::Abloesung => {
            "SELECT 'Ablösung von «' || e.name || '»' FROM einsatz_abloesung a \
             JOIN einsatz_einheit e ON e.id = a.einheit_id WHERE a.id = ? AND a.einsatz_id = ?"
        }
        UebernahmeBezugTyp::Person => {
            let nr: Option<i64> = sqlx::query_scalar(
                "SELECT registrier_nr FROM einsatz_person WHERE id = ? AND einsatz_id = ?",
            )
            .bind(bezug_id)
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?;
            return nr
                .map(|nr| format!("Person {}", crate::person::registrier_anzeige(nr)))
                .ok_or(AppError::NotFound);
        }
    };
    sqlx::query_scalar(sql)
        .bind(bezug_id)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(AppError::NotFound)
}

/// Stelle des Kontos im Einsatz: die Kurzform der Führungsfunktion, sonst [`OHNE_STELLE`].
pub async fn load_stelle_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
) -> Result<String, AppError> {
    Ok(
        crate::einsatz::funktion::kurz_fuer(conn, einsatz_id, benutzer_id)
            .await?
            .unwrap_or_else(|| OHNE_STELLE.to_string()),
    )
}

/// Übernimmt den Bezug für [`FRIST_MINUTEN`]. Läuft schon eine Übernahme, auch die eigene, ist es
/// 409 mit Stelle und Uhrzeit in der Darstellung des Einsatzes. Eine abgelaufene endet hier, ohne
/// ETB-Eintrag. An einer Meldung wird das Konto auch Bearbeiter (Plan F6).
pub async fn start_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<Uebernahme, AppError> {
    let bisher: Option<Uebernahme> = sqlx::query_as(uebernahme_sql!(
        "u.einsatz_id = ? AND u.bezug_typ = ? AND u.bezug_id = ? AND u.beendet_at IS NULL"
    ))
    .bind(einsatz_id)
    .bind(typ.as_str())
    .bind(bezug_id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(u) = bisher {
        if u.is_laufend(jetzt) {
            let stil = zeitstil_laden(&mut *conn, einsatz_id).await?;
            return Err(AppError::Conflict(conflict_text(&u, &stil)));
        }
        end_tx(conn, u.id, jetzt).await?;
    }
    let stelle = load_stelle_tx(conn, einsatz_id, benutzer_id).await?;
    let id = sqlx::query(
        "INSERT INTO uebernahme \
         (einsatz_id, bezug_typ, bezug_id, benutzer_id, stelle, uebernommen_at, frist_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(einsatz_id)
    .bind(typ.as_str())
    .bind(bezug_id)
    .bind(benutzer_id)
    .bind(stelle)
    .bind(jetzt)
    .bind(frist_nach(jetzt, FRIST_MINUTEN)?)
    .execute(&mut *conn)
    .await?
    .last_insert_rowid();
    if typ == UebernahmeBezugTyp::Meldung {
        sqlx::query("UPDATE meldung SET bearbeiter_id = ? WHERE id = ?")
            .bind(benutzer_id)
            .bind(bezug_id)
            .execute(&mut *conn)
            .await?;
    }
    load(&mut *conn, einsatz_id, id).await
}

fn conflict_text(u: &Uebernahme, stil: &Zeitstil) -> String {
    let uhrzeit = zeit::parse_utc(&u.uebernommen_at)
        .map(|t| stil.uhrzeit(t))
        .unwrap_or_else(|| u.uebernommen_at.clone());
    if u.stelle == OHNE_STELLE {
        format!("Schon übernommen seit {uhrzeit} ({OHNE_STELLE})")
    } else {
        format!("{} hat das schon übernommen, seit {uhrzeit}", u.stelle)
    }
}

/// Lädt eine Übernahme zum Schreiben; abgelaufen oder beendet ist 409.
async fn load_laufende_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    jetzt: &str,
) -> Result<Uebernahme, AppError> {
    let u = load(&mut *conn, einsatz_id, id).await?;
    if u.is_laufend(jetzt) {
        Ok(u)
    } else {
        Err(AppError::Conflict(
            "Die Übernahme ist schon abgelaufen oder beendet".into(),
        ))
    }
}

/// „Noch dran“: die Frist endet `minuten` nach `jetzt`, auch wenn sie bisher später lag.
pub async fn extend_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    minuten: i64,
    jetzt: &str,
) -> Result<Uebernahme, AppError> {
    load_laufende_tx(conn, einsatz_id, id, jetzt).await?;
    sqlx::query("UPDATE uebernahme SET frist_at = ? WHERE id = ?")
        .bind(frist_nach(jetzt, minuten)?)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    load(&mut *conn, einsatz_id, id).await
}

/// Gibt eine laufende Übernahme zurück. An einer Meldung fällt der Bearbeiter weg, wenn er noch
/// der ist, der übernommen hatte (Plan F6).
pub async fn return_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    jetzt: &str,
) -> Result<Uebernahme, AppError> {
    let u = load_laufende_tx(conn, einsatz_id, id, jetzt).await?;
    end_tx(conn, id, jetzt).await?;
    if u.bezug_typ == UebernahmeBezugTyp::Meldung {
        sqlx::query("UPDATE meldung SET bearbeiter_id = NULL WHERE id = ? AND bearbeiter_id = ?")
            .bind(u.bezug_id)
            .bind(u.benutzer_id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(u)
}

/// Beendet die Übernahme, wenn ihre Frist zu `jetzt` vorbei ist, und liefert, ob sie es war. An
/// einer Meldung fällt der Bearbeiter weg wie beim Zurückgeben; an einer erledigten bleibt er
/// stehen, er hat sie bearbeitet.
pub(super) async fn expire_tx(
    conn: &mut SqliteConnection,
    id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    let beendet: Option<(UebernahmeBezugTyp, i64, i64)> = sqlx::query_as(
        "UPDATE uebernahme SET beendet_at = ?1 \
         WHERE id = ?2 AND beendet_at IS NULL AND frist_at <= ?1 \
         RETURNING bezug_typ, bezug_id, benutzer_id",
    )
    .bind(jetzt)
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((typ, bezug_id, benutzer_id)) = beendet else {
        return Ok(false);
    };
    if typ == UebernahmeBezugTyp::Meldung {
        sqlx::query(
            "UPDATE meldung SET bearbeiter_id = NULL \
             WHERE id = ? AND bearbeiter_id = ? AND status <> 'erledigt'",
        )
        .bind(bezug_id)
        .bind(benutzer_id)
        .execute(&mut *conn)
        .await?;
    }
    Ok(true)
}

async fn end_tx(conn: &mut SqliteConnection, id: i64, jetzt: &str) -> Result<(), AppError> {
    sqlx::query("UPDATE uebernahme SET beendet_at = ? WHERE id = ?")
        .bind(jetzt)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Beendet eine offene Übernahme des Bezugs, ohne ETB-Eintrag und ohne den Bearbeiter
/// anzufassen: wenn jemand die Meldung auf anderem Weg zuweist (Plan F6). Die Kennung eines Bezugs
/// gilt über alle Einsätze.
pub async fn end_for_bezug_tx(
    conn: &mut SqliteConnection,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE uebernahme SET beendet_at = ? \
         WHERE bezug_typ = ? AND bezug_id = ? AND beendet_at IS NULL",
    )
    .bind(jetzt)
    .bind(typ.as_str())
    .bind(bezug_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Löscht **alle** Übernahmen eines Bezugs, auch beendete, bevor seine Zeile gelöscht wird
/// (Muster `erinnerung::repo::loesche_auto_tx`). Eine stehen gebliebene zeigte auf nichts oder auf
/// die nächste Zeile mit derselben Kennung, und am Spiegel hielte „Bezug fehlt“ den Stand fest. Wer
/// übernommen hatte, steht im ETB.
pub async fn delete_for_bezug_tx(
    conn: &mut SqliteConnection,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM uebernahme WHERE bezug_typ = ? AND bezug_id = ?")
        .bind(typ.as_str())
        .bind(bezug_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Eine Handlung am Bezug hält die Übernahme wach (Regel 21): die Frist liegt danach mindestens
/// [`FRIST_MINUTEN`] nach `jetzt`. Sie wird nie kürzer; eine abgelaufene oder beendete Übernahme
/// lebt nicht wieder auf.
pub async fn touch_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    typ: UebernahmeBezugTyp,
    bezug_id: i64,
    jetzt: &str,
) -> Result<(), AppError> {
    let frist = frist_nach(jetzt, FRIST_MINUTEN)?;
    sqlx::query(
        "UPDATE uebernahme SET frist_at = ?1 \
         WHERE einsatz_id = ?2 AND bezug_typ = ?3 AND bezug_id = ?4 AND beendet_at IS NULL \
           AND frist_at > ?5 AND frist_at < ?1",
    )
    .bind(frist)
    .bind(einsatz_id)
    .bind(typ.as_str())
    .bind(bezug_id)
    .bind(jetzt)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
