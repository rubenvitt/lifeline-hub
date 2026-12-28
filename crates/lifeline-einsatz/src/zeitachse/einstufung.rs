//! Einstufung der laufenden Dienststrecke einer Einheit gegen die Grenzwerte des Schichtplans und
//! der Hinweis „Dienst zu lang“ (LLH-2277, Entwurf `/mnt/project-files/LLH-2277/entwurf.md` 1b,
//! Spec `benachrichtigungen`, „Dienst zu lang“).
//!
//! **Dieselbe Regel wie der Client:** `frontend/src/kraefte/zeitachse.ts`, `stufeEin` (LLH-730),
//! und wie der Plan-Befund `dienst` (`abloesung::schichtplan::pruefung`, `dienststrecken`): eine
//! Lücke trennt zwei Strecken nur, wenn sie größer als null und mindestens die Mindestruhe ist.
//! `zu lang` heißt: die laufende Strecke (vom Beginn ihrer ersten Periode bis jetzt) ist echt
//! länger als der Höchstdienst. Der Client rechnet die Anzeige gegen seine Uhr weiter; der Server
//! braucht die Regel nur für den Hinweis. Wer eine Seite ändert, ändert alle drei.
//!
//! **Je Strecke genau einmal:** der Merker `einsatz_einheit.dienst_zu_lang_beginn_at` hält den
//! Beginn der Strecke, deren Überschreitung gemeldet ist; er wird VOR dem Melden per Vergleich
//! gesetzt (Muster `meldung::rueckmeldung`). Eine neue Strecke (nach ausreichender Ruhe) hat einen
//! anderen Beginn und meldet wieder.
//!
//! **An wen:** alle mit dem Modul Ablösung (`Adressat::ModulLeser("abloesung")`, wie Vorwarnung
//! und Planungshinweis); Bezug ist die Einheit. „Ruhe zu kurz“ meldet nichts: sie entsteht durch
//! eine bewusste Eingabe, wer sie setzt, sieht die Einstufung.

use chrono::{DateTime, Duration, Utc};
use sqlx::SqlitePool;

use super::Einsatzperiode;
use crate::abloesung::schichtplan::SchichtplanGrenzwerte;
use crate::benachrichtigung::{
    melden, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::error::AppError;
use crate::live::LiveHub;

/// Einstufung der laufenden Periode wie `stufeEin` im Client.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Einstufung {
    /// Die laufende Strecke ist echt länger als der Höchstdienst; ab `beginn_at`.
    ZuLang { beginn_at: String },
    /// Die Lücke vor der offenen Periode liegt über null und unter der Mindestruhe (nur, wenn
    /// nicht schon zu lang).
    RuheZuKurz,
}

/// Beginn der laufenden Dienststrecke, wenn sie zum Zeitpunkt `jetzt` echt länger als der
/// Höchstdienst ist; sonst, ohne offene Periode oder ohne Perioden `None`.
pub fn zu_lang_seit(
    perioden: &[Einsatzperiode],
    grenzwerte: SchichtplanGrenzwerte,
    jetzt: DateTime<Utc>,
) -> Option<String> {
    match stufe_ein(perioden, grenzwerte, jetzt)? {
        Einstufung::ZuLang { beginn_at } => Some(beginn_at),
        Einstufung::RuheZuKurz => None,
    }
}

/// Einstufung der laufenden Periode zum Zeitpunkt `jetzt`; ohne offene Periode, ohne Perioden
/// oder ohne Befund `None`.
pub fn stufe_ein(
    perioden: &[Einsatzperiode],
    grenzwerte: SchichtplanGrenzwerte,
    jetzt: DateTime<Utc>,
) -> Option<Einstufung> {
    let mut folge: Vec<(&Einsatzperiode, DateTime<Utc>, Option<DateTime<Utc>>)> = perioden
        .iter()
        .filter_map(|p| {
            let von = crate::zeit::parse_utc(&p.beginn_at)?;
            let bis = p.ende_at.as_deref().and_then(crate::zeit::parse_utc);
            Some((p, von, bis))
        })
        .collect();
    folge.sort_by_key(|(_, von, _)| *von);
    let (offen, _, offen_bis) = folge.last()?;
    if offen.ende_at.is_some() || offen_bis.is_some() {
        return None;
    }
    // Geprüft (LLH-2339): Ein Wert über dem darstellbaren Bereich trennt nie.
    let ruhe = Duration::try_minutes(grenzwerte.min_ruhe_minuten).unwrap_or(Duration::MAX);
    let (mut beginn, mut beginn_von, erstes_bis) = folge[0];
    let mut ende = erstes_bis.unwrap_or(jetzt);
    for &(p, von, bis) in &folge[1..] {
        let luecke = von - ende;
        if luecke > Duration::zero() && luecke >= ruhe {
            beginn = p;
            beginn_von = von;
        }
        ende = ende.max(bis.unwrap_or(jetzt));
    }
    let strecke = (jetzt - beginn_von).num_minutes();
    if strecke > grenzwerte.max_dienst_minuten {
        return Some(Einstufung::ZuLang {
            beginn_at: beginn.beginn_at.clone(),
        });
    }
    // Die Lücke vor der offenen Periode: über null und unter der Mindestruhe.
    let n = folge.len();
    let (_, offen_von, _) = folge[n - 1];
    let vorher_ende = (n > 1).then(|| folge[n - 2].2).flatten()?;
    let luecke = offen_von - vorher_ende;
    (luecke > Duration::zero() && luecke < ruhe).then_some(Einstufung::RuheZuKurz)
}

/// Ein Lauf für den Zeitpunkt `jetzt` über alle laufenden Einsätze: meldet jede neu zu lange
/// Dienststrecke einer Einheit. Liefert die Zahl der Meldungen (Einheiten). Ein Fehler in einem
/// Einsatz wird geloggt und hält die anderen nicht auf.
pub async fn zu_lange_melden(pool: &SqlitePool, live: &LiveHub, jetzt: DateTime<Utc>) -> usize {
    // Spiegel bleiben aus (LLH-1492, design.md D10): ihre Hinweise kommen vom Führer.
    let einsaetze: Vec<i64> = match sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT id FROM einsatz WHERE status = 'aktiv' AND geloescht_at IS NULL \
           AND geschwaerzt_at IS NULL AND {} ORDER BY id",
        crate::einsatz::spiegel_filter::nicht_gespiegelt("einsatz.id")
    )))
    .fetch_all(pool)
    .await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("Dienststrecken nicht geprüft: {e}");
            return 0;
        }
    };
    let mut anzahl = 0;
    for einsatz_id in einsaetze {
        match melden_fuer(pool, live, einsatz_id, jetzt).await {
            Ok(n) => anzahl += n,
            Err(e) => tracing::warn!(einsatz_id, fehler = %e, "Dienststrecken nicht geprüft"),
        }
    }
    anzahl
}

async fn melden_fuer(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    jetzt: DateTime<Utc>,
) -> Result<usize, AppError> {
    let perioden = super::repo::perioden_einheiten(pool, einsatz_id).await?;
    if perioden.is_empty() {
        return Ok(0);
    }
    let grenzwerte = crate::abloesung::schichtplan::repo::grenzwerte(pool, einsatz_id).await?;
    let mut anzahl = 0;
    for p in perioden {
        let Some(beginn) = zu_lang_seit(&p.perioden, grenzwerte, jetzt) else {
            continue;
        };
        // Aufgelöste Einheiten bleiben still; der Vergleich lässt eine schon gemeldete Strecke aus.
        let gemerkt = sqlx::query(
            "UPDATE einsatz_einheit SET dienst_zu_lang_beginn_at = ?1 \
             WHERE id = ?2 AND einsatz_id = ?3 AND aufgeloest_at IS NULL \
               AND dienst_zu_lang_beginn_at IS NOT ?1",
        )
        .bind(&beginn)
        .bind(p.einheit_id)
        .bind(einsatz_id)
        .execute(pool)
        .await?
        .rows_affected()
            == 1;
        if !gemerkt {
            continue;
        }
        melden(
            pool,
            live,
            Anlass::neu(
                einsatz_id,
                BenachrichtigungArt::DienstZuLang,
                Bezug::neu(BenachrichtigungBezugTyp::Einheit, p.einheit_id),
            )
            .an(Adressat::ModulLeser("abloesung")),
        )
        .await;
        anzahl += 1;
    }
    Ok(anzahl)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::zeitachse::ZeitachseArt;

    fn t(s: &str) -> DateTime<Utc> {
        crate::zeit::parse_utc(s).unwrap()
    }

    fn p(von: &str, bis: Option<&str>) -> Einsatzperiode {
        Einsatzperiode {
            beginn_at: von.to_string(),
            anker: ZeitachseArt::Eintreffen,
            eintreffen_at: Some(von.to_string()),
            ende_at: bis.map(str::to_string),
            ende_art: bis.map(|_| ZeitachseArt::Abloesung),
        }
    }

    const G: SchichtplanGrenzwerte = SchichtplanGrenzwerte {
        max_dienst_minuten: 12 * 60,
        min_ruhe_minuten: 8 * 60,
        max_dienst_eigen: false,
        min_ruhe_eigen: false,
    };

    #[test]
    fn zu_lang_erst_echt_ueber_dem_hoechstdienst() {
        let perioden = [p("2026-12-03 06:00:00", None)];
        assert_eq!(zu_lang_seit(&perioden, G, t("2026-12-03 18:00:00")), None);
        assert_eq!(
            zu_lang_seit(&perioden, G, t("2026-12-03 18:01:00")).as_deref(),
            Some("2026-12-03 06:00:00")
        );
    }

    #[test]
    fn kurze_ruhe_trennt_nicht_lange_ruhe_beginnt_neue_strecke() {
        // 06–12, 2 h Ruhe, ab 14: eine Strecke ab 06.
        let kurz = [
            p("2026-12-03 06:00:00", Some("2026-12-03 12:00:00")),
            p("2026-12-03 14:00:00", None),
        ];
        assert_eq!(
            zu_lang_seit(&kurz, G, t("2026-12-03 18:30:00")).as_deref(),
            Some("2026-12-03 06:00:00")
        );
        // 06–08, 8 h Ruhe, ab 16: die neue Strecke ist erst 2,5 h alt.
        let lang = [
            p("2026-12-03 06:00:00", Some("2026-12-03 08:00:00")),
            p("2026-12-03 16:00:00", None),
        ];
        assert_eq!(zu_lang_seit(&lang, G, t("2026-12-03 18:30:00")), None);
    }

    #[test]
    fn ruhe_zu_kurz_nur_ohne_zu_lang() {
        let kurz = [
            p("2026-12-03 06:00:00", Some("2026-12-03 08:00:00")),
            p("2026-12-03 10:00:00", None),
        ];
        assert_eq!(
            stufe_ein(&kurz, G, t("2026-12-03 11:00:00")),
            Some(Einstufung::RuheZuKurz)
        );
        assert!(matches!(
            stufe_ein(&kurz, G, t("2026-12-03 18:01:00")),
            Some(Einstufung::ZuLang { .. })
        ));
        // Lücke null (Ablösung und neues Eintreffen in derselben Minute): keine Ruhe-Einstufung.
        let nahtlos = [
            p("2026-12-03 06:00:00", Some("2026-12-03 08:00:00")),
            p("2026-12-03 08:00:00", None),
        ];
        assert_eq!(stufe_ein(&nahtlos, G, t("2026-12-03 09:00:00")), None);
    }

    #[test]
    fn ohne_offene_periode_keine_einstufung() {
        let zu = [p("2026-12-03 00:00:00", Some("2026-12-03 20:00:00"))];
        assert_eq!(zu_lang_seit(&zu, G, t("2026-12-03 21:00:00")), None);
        assert_eq!(zu_lang_seit(&[], G, t("2026-12-03 21:00:00")), None);
    }
}
