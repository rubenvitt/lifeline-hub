//! Lesen der Helferstunden (LLH-2115): Personen des Einsatzes, ihre Perioden aus der Zeitachse und
//! die Frage, ob sie eine Kennung einer Quelle tragen. Schreibt nichts.

use std::collections::HashMap;

use super::{zeilen, Helferstunden, HelferstundenPerson};
use crate::einsatz::{Einsatz, EinsatzStatus};
use crate::error::AppError;
use crate::person::pass::csv_feld;
use crate::zeitachse::repo::perioden_personal;
use crate::zeitdarstellung::Zeitstil;

/// Die Helferstunden eines abgeschlossenen Einsatzes. Am aktiven Einsatz 422: die Stunden stehen
/// erst mit dem Abschluss fest (Statuscode-Konvention: der Zustand passt nicht).
///
/// Geführt sind aktive und entlassene Personen, nie stornierte (wie der Einsatzbericht,
/// LLH-1079); ihre Perioden kommen aus derselben Quelle wie die Personal-Seite.
pub async fn laden(pool: &sqlx::SqlitePool, einsatz: &Einsatz) -> Result<Helferstunden, AppError> {
    let closed_at = match (&einsatz.status, &einsatz.abgeschlossen_at) {
        (EinsatzStatus::Abgeschlossen, Some(at)) => at.clone(),
        _ => {
            return Err(AppError::UnprocessableEntity(
                "Die Helferstunden stehen erst nach dem Abschluss des Einsatzes fest".into(),
            ))
        }
    };

    let personen: Vec<(i64, String, bool)> = sqlx::query_as(
        "SELECT ep.id, ep.snap_name, \
                EXISTS (SELECT 1 FROM stammdaten_kennung sk \
                        WHERE ep.personal_id IS NOT NULL AND sk.personal_id = ep.personal_id) \
         FROM einsatz_personal ep \
         WHERE ep.einsatz_id = ? AND (ep.beendet_als IS NULL OR ep.beendet_als <> 'storniert')",
    )
    .bind(einsatz.id)
    .fetch_all(pool)
    .await?;

    let mut perioden: HashMap<i64, Vec<crate::zeitachse::Einsatzperiode>> =
        perioden_personal(pool, einsatz.id)
            .await?
            .into_iter()
            .map(|p| (p.personal_id, p.perioden))
            .collect();

    let mut persons = Vec::new();
    let mut without_timeline = 0;
    for (personnel_id, name, has_source_id) in personen {
        let periods = zeilen(
            &perioden.remove(&personnel_id).unwrap_or_default(),
            &closed_at,
        );
        if periods.is_empty() {
            without_timeline += 1;
            continue;
        }
        let minutes = periods.iter().map(|p| p.minutes).sum();
        persons.push(HelferstundenPerson {
            personnel_id,
            name,
            has_source_id,
            minutes,
            periods,
        });
    }
    persons.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then(a.personnel_id.cmp(&b.personnel_id))
    });
    let minutes = persons.iter().map(|p| p.minutes).sum();
    Ok(Helferstunden {
        closed_at,
        minutes,
        persons,
        without_timeline,
    })
}

/// Die Helferstunden als CSV, eine Zeile je Periode, Zeiten in der Schreibweise `stil`. `stunden`
/// mit Komma zum Nachtragen in einer Mitgliederverwaltung, `vermerk` nennt „bis Abschluss“ und
/// „ohne Kennung“.
pub fn csv(h: &Helferstunden, stil: &Zeitstil) -> String {
    let mut csv = String::from("name;beginn;ende;dauer;stunden;vermerk\n");
    for p in &h.persons {
        for z in &p.periods {
            let mut vermerk = Vec::new();
            if z.until_closure {
                vermerk.push("bis Abschluss");
            }
            if !p.has_source_id {
                vermerk.push("ohne Kennung");
            }
            csv.push_str(&format!(
                "{};{};{};{};{};{}\n",
                csv_feld(&p.name),
                csv_feld(&stil.zeitpunkt_text(&z.start_at)),
                csv_feld(&stil.zeitpunkt_text(&z.end_at)),
                super::dauer_text(z.minutes),
                super::stunden_text(z.minutes),
                csv_feld(&vermerk.join(", ")),
            ));
        }
    }
    csv
}
