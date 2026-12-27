//! „Als Kopie anlegen“ (LLH-2299, Entscheidung Ruben 08.12.2026): eine Planung, auch eine schon
//! übernommene, als neue, beschreibbare Planung der Organisation. Der Rückweg nach einer falschen
//! Übernahme (die Kopie lässt sich wieder übernehmen) und der Weg für wiederkehrende Dienste.
//!
//! **Alles kommt mit:** Kopf (mit neuer Bezeichnung), Grenzwerte, Posten, Blöcke mit Soll,
//! Qualifikationssoll und Notiz, Helfer, Einteilungen (Stamm und Helfer) und Ablauf. Helfer
//! bekommen neue Zeilen und damit neue Kennungen (`uebernahme::helfer_kennung`), eine Übernahme der
//! Kopie stößt also nicht auf die Helfer des früheren Einsatzes. Die Übernahme selbst kommt nicht
//! mit: die Kopie ist offen.
//!
//! **Um ganze Tage verschoben:** Mit `erster_tag` rücken Zeitraum, Blöcke und Programmpunkte um
//! dieselbe Zahl von Tagen, gerechnet in der Zone der Organisation; die Uhrzeit bleibt, auch über
//! eine Zeitumstellung. Eine Uhrzeit, die es am Zieltag nicht gibt (Lücke der Sommerzeit), rückt
//! um die Lücke vor; eine doppelte nimmt die erste.
//!
//! Alles in EINER Transaktion; Bezeichnung doppelt 409, mehr als `PLANUNGEN_MAX` 422, ein Zeitraum
//! außerhalb des Jahresbereichs 400.

use std::collections::HashMap;

use chrono::{DateTime, Duration, LocalResult, NaiveDate, TimeZone, Utc};
use chrono_tz::Tz;
use sqlx::{SqliteConnection, SqlitePool};

use super::repo::{self, KopfEingabe};
use crate::einsatz::Einsatzart;
use crate::error::AppError;
use crate::write_retry;
use crate::zeit;

/// Was die Kopie anders hat als ihre Quelle.
#[derive(Debug, Clone)]
pub struct KopieEingabe {
    /// Schon geprüft (Pflicht, Länge).
    pub bezeichnung: String,
    /// Der erste Tag der Kopie in der Zone der Organisation; ohne bleiben die Zeiten.
    pub erster_tag: Option<NaiveDate>,
}

/// Verschiebt einen UTC-Zeitpunkt um `tage` Kalendertage in `zone`, mit derselben Uhrzeit.
fn verschiebe(zeitpunkt: DateTime<Utc>, zone: Tz, tage: i64) -> Result<DateTime<Utc>, AppError> {
    let lokal = zeitpunkt.with_timezone(&zone).naive_local() + Duration::days(tage);
    let ziel = match zone.from_local_datetime(&lokal) {
        LocalResult::Single(t) | LocalResult::Ambiguous(t, _) => t,
        // In der Lücke der Sommerzeit: um die Lücke (höchstens eine Stunde) nach vorn.
        LocalResult::None => zone
            .from_local_datetime(&(lokal + Duration::hours(1)))
            .earliest()
            .ok_or_else(|| AppError::Validation("Zeitpunkt nicht darstellbar".into()))?,
    };
    Ok(ziel.with_timezone(&Utc))
}

/// Verschiebt einen gespeicherten Zeitpunkt (`YYYY-MM-DD HH:MM:SS`, UTC).
fn verschiebe_text(text: &str, zone: Tz, tage: i64) -> Result<String, AppError> {
    if tage == 0 {
        return Ok(text.to_string());
    }
    let t = zeit::parse_utc(text)
        .ok_or_else(|| AppError::Internal(format!("Zeitpunkt der Planung: {text}")))?;
    Ok(zeit::formatiere_utc(verschiebe(t, zone, tage)?))
}

/// Verschiebt einen Zeitraum; liegt das Ende danach nicht mehr hinter dem Beginn (Lücke der
/// Sommerzeit trifft nur den Beginn), behält er seine Dauer.
fn verschiebe_spanne(
    von: &str,
    bis: &str,
    zone: Tz,
    tage: i64,
) -> Result<(String, String), AppError> {
    let (neu_von, neu_bis) = (
        verschiebe_text(von, zone, tage)?,
        verschiebe_text(bis, zone, tage)?,
    );
    if neu_bis > neu_von {
        return Ok((neu_von, neu_bis));
    }
    let dauer = zeit::parse_utc(bis)
        .zip(zeit::parse_utc(von))
        .map(|(b, v)| b - v)
        .ok_or_else(|| AppError::Internal("Zeitraum der Planung".into()))?;
    let start = zeit::parse_utc(&neu_von)
        .ok_or_else(|| AppError::Internal("Zeitraum der Planung".into()))?;
    Ok((neu_von, zeit::formatiere_utc(start + dauer)))
}

/// Tage zwischen dem ersten Tag der Quelle (in `zone`) und `erster_tag`.
fn tage_bis(von: &str, zone: Tz, erster_tag: Option<NaiveDate>) -> Result<i64, AppError> {
    let Some(ziel) = erster_tag else { return Ok(0) };
    let beginn = zeit::parse_utc(von)
        .ok_or_else(|| AppError::Internal(format!("Beginn der Planung: {von}")))?
        .with_timezone(&zone)
        .date_naive();
    Ok((ziel - beginn).num_days())
}

type PostenRoh = (i64,);
type SchichtRoh = (i64, Option<i64>, String, String);
type PersonRoh = (i64, Option<i64>, Option<i64>);

/// Legt die Kopie an und liefert ihre Kennung. Quelle fremd oder unbekannt 404.
pub async fn kopieren(
    pool: &SqlitePool,
    org_id: i64,
    benutzer_id: i64,
    quelle_id: i64,
    e: &KopieEingabe,
) -> Result<i64, AppError> {
    write_retry!(pool, |conn| {
        kopieren_tx(conn, org_id, benutzer_id, quelle_id, e).await
    })
}

async fn kopieren_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    benutzer_id: i64,
    quelle_id: i64,
    e: &KopieEingabe,
) -> Result<i64, AppError> {
    let k = repo::kopf_tx(conn, org_id, quelle_id).await?;
    let zone = repo::zeitstil_org(conn, org_id).await?.zone;
    let tage = tage_bis(&k.von, zone, e.erster_tag)?;
    let (von, bis) = verschiebe_spanne(&k.von, &k.bis, zone, tage)?;
    let von = zeit::im_jahresbereich(von, "Beginn")?;
    let bis = zeit::im_jahresbereich(bis, "Ende")?;
    let id = repo::create_tx(
        conn,
        org_id,
        benutzer_id,
        &KopfEingabe {
            bezeichnung: e.bezeichnung.clone(),
            einsatzart: Einsatzart::parse(&k.einsatzart).ok_or_else(|| {
                AppError::Internal(format!("Planung {quelle_id} ohne Einsatzart"))
            })?,
            ort: k.ort.clone(),
            koordinate: k.ort_lat.zip(k.ort_lon),
            von,
            bis,
            max_dienst: k.max_dienst_min,
            min_ruhe: k.min_ruhe_min,
        },
    )
    .await?;

    // Posten in ihrer Reihenfolge; jede Spalte außer der Planung wie in der Quelle.
    let posten: Vec<PostenRoh> =
        sqlx::query_as("SELECT id FROM planung_posten WHERE planung_id = ? ORDER BY sortier, id")
            .bind(quelle_id)
            .fetch_all(&mut *conn)
            .await?;
    let mut posten_neu: HashMap<i64, i64> = HashMap::with_capacity(posten.len());
    for (alt,) in posten {
        let neu: i64 = sqlx::query_scalar(
            "INSERT INTO planung_posten (planung_id, bezeichnung, abschnitt, art, \
                einheit_vorlage_id, fahrzeug_id, uhs_typ, sortier, schichtlaenge_min, soll_anzahl, \
                quali_soll) \
             SELECT ?, bezeichnung, abschnitt, art, einheit_vorlage_id, fahrzeug_id, uhs_typ, \
                sortier, schichtlaenge_min, soll_anzahl, quali_soll \
             FROM planung_posten WHERE id = ? RETURNING id",
        )
        .bind(id)
        .bind(alt)
        .fetch_one(&mut *conn)
        .await?;
        posten_neu.insert(alt, neu);
    }

    let helfer: Vec<(i64,)> =
        sqlx::query_as("SELECT id FROM planung_helfer WHERE planung_id = ? ORDER BY id")
            .bind(quelle_id)
            .fetch_all(&mut *conn)
            .await?;
    let mut helfer_neu: HashMap<i64, i64> = HashMap::with_capacity(helfer.len());
    for (alt,) in helfer {
        let neu: i64 = sqlx::query_scalar(
            "INSERT INTO planung_helfer (planung_id, name, telefon, organisation, \
                qualifikationen, angelegt_von) \
             SELECT ?, name, telefon, organisation, qualifikationen, ? \
             FROM planung_helfer WHERE id = ? RETURNING id",
        )
        .bind(id)
        .bind(benutzer_id)
        .bind(alt)
        .fetch_one(&mut *conn)
        .await?;
        helfer_neu.insert(alt, neu);
    }

    let schichten: Vec<SchichtRoh> = sqlx::query_as(
        "SELECT id, posten_id, von, bis FROM planung_schicht WHERE planung_id = ? ORDER BY von, id",
    )
    .bind(quelle_id)
    .fetch_all(&mut *conn)
    .await?;
    let personen: Vec<PersonRoh> = sqlx::query_as(
        "SELECT sp.schicht_id, sp.personal_id, sp.helfer_id FROM planung_schicht_person sp \
         JOIN planung_schicht s ON s.id = sp.schicht_id WHERE s.planung_id = ? ORDER BY sp.rowid",
    )
    .bind(quelle_id)
    .fetch_all(&mut *conn)
    .await?;
    for (alt, posten_id, s_von, s_bis) in schichten {
        let posten_id = match posten_id {
            Some(p) => Some(*posten_neu.get(&p).ok_or_else(|| {
                AppError::Internal(format!("Block {alt} mit fremdem Posten {p}"))
            })?),
            None => None,
        };
        let (s_von, s_bis) = verschiebe_spanne(&s_von, &s_bis, zone, tage)?;
        let neu: i64 = sqlx::query_scalar(
            "INSERT INTO planung_schicht (planung_id, posten_id, von, bis, soll_anzahl, \
                quali_soll, notiz, angelegt_von) \
             SELECT ?, ?, ?, ?, soll_anzahl, quali_soll, notiz, ? \
             FROM planung_schicht WHERE id = ? RETURNING id",
        )
        .bind(id)
        .bind(posten_id)
        .bind(&s_von)
        .bind(&s_bis)
        .bind(benutzer_id)
        .bind(alt)
        .fetch_one(&mut *conn)
        .await?;
        for (_, personal_id, helfer_id) in personen.iter().filter(|p| p.0 == alt) {
            let helfer_id = match helfer_id {
                Some(h) => Some(*helfer_neu.get(h).ok_or_else(|| {
                    AppError::Internal(format!("Block {alt} mit fremdem Helfer {h}"))
                })?),
                None => None,
            };
            sqlx::query(
                "INSERT INTO planung_schicht_person (schicht_id, personal_id, helfer_id) \
                 VALUES (?, ?, ?)",
            )
            .bind(neu)
            .bind(personal_id)
            .bind(helfer_id)
            .execute(&mut *conn)
            .await?;
        }
    }

    let punkte: Vec<(String, String)> = sqlx::query_as(
        "SELECT bezeichnung, zeitpunkt_at FROM planung_programmpunkt WHERE planung_id = ? \
         ORDER BY zeitpunkt_at, id",
    )
    .bind(quelle_id)
    .fetch_all(&mut *conn)
    .await?;
    for (bezeichnung, zeitpunkt) in punkte {
        sqlx::query(
            "INSERT INTO planung_programmpunkt (planung_id, bezeichnung, zeitpunkt_at, \
                angelegt_von) VALUES (?, ?, ?, ?)",
        )
        .bind(id)
        .bind(&bezeichnung)
        .bind(verschiebe_text(&zeitpunkt, zone, tage)?)
        .bind(benutzer_id)
        .execute(&mut *conn)
        .await?;
    }
    // Zeichnungen der Karte (LLH-2582): Orte bleiben, nur die Zeit verschiebt die Kopie.
    super::karte::kopieren_tx(conn, quelle_id, id, benutzer_id).await?;
    Ok(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono_tz::Europe::Berlin;

    fn utc(s: &str) -> DateTime<Utc> {
        zeit::parse_utc(s).unwrap()
    }

    #[test]
    fn ein_jahr_spaeter_bleibt_die_uhrzeit() {
        // 26.06.2027 10:00 Berlin (Sommerzeit) → 24.06.2028 10:00 Berlin.
        let tage = tage_bis(
            "2027-06-26 08:00:00",
            Berlin,
            NaiveDate::from_ymd_opt(2028, 6, 24),
        )
        .unwrap();
        assert_eq!(tage, 364);
        assert_eq!(
            verschiebe_text("2027-06-26 08:00:00", Berlin, tage).unwrap(),
            "2028-06-24 08:00:00"
        );
    }

    #[test]
    fn ueber_die_zeitumstellung_bleibt_die_wanduhr() {
        // So 24.03.2030 10:00 MEZ (09:00 UTC) → So 31.03.2030 10:00 MESZ (08:00 UTC).
        assert_eq!(
            verschiebe(utc("2030-03-24 09:00:00"), Berlin, 7).unwrap(),
            utc("2030-03-31 08:00:00")
        );
    }

    #[test]
    fn erster_tag_zaehlt_in_der_zone() {
        // 31.12.2027 23:30 UTC ist in Berlin schon der 01.01.2028.
        let tage = tage_bis(
            "2027-12-31 23:30:00",
            Berlin,
            NaiveDate::from_ymd_opt(2028, 1, 2),
        )
        .unwrap();
        assert_eq!(tage, 1);
        assert_eq!(tage_bis("2027-12-31 23:30:00", Berlin, None).unwrap(), 0);
    }

    #[test]
    fn luecke_der_sommerzeit_rueckt_vor_und_die_spanne_haelt() {
        // 02:30 am 31.03.2030 gibt es in Berlin nicht: 03:30 MESZ (01:30 UTC).
        let (von, bis) =
            verschiebe_spanne("2030-03-24 01:30:00", "2030-03-24 01:45:00", Berlin, 7).unwrap();
        assert_eq!(von, "2030-03-31 01:30:00");
        assert!(bis > von, "{von} – {bis}");
    }
}
