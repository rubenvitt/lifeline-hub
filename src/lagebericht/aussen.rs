//! Wohin die Zusammenfassung eines Lagevortrags zur Information geht und ob sie Namen aus dem
//! Einsatz nennt (LLH-2334). Die freigegebene Zusammenfassung liest
//! [`crate::routes::lagemonitor::lagemeldung`] für jeden Link des Lagebilds für Externe der
//! Stufe „Lagebild“ und jeden externen Lagemonitor.

use std::collections::HashSet;

use sqlx::SqlitePool;

use crate::error::AppError;

/// Empfänger der Zusammenfassung und Namen aus dem Einsatz im Text. Wire englisch.
#[derive(Debug, serde::Serialize, utoipa::ToSchema)]
pub struct OutboundCheck {
    /// Gültige Links des Lagebilds für Externe der Stufe „Lagebild“.
    pub links: i64,
    /// Aktive Anbindungen mit „Lage lesen“, für die der Einsatz freigegeben ist.
    pub monitors: i64,
    /// Wörter des Texts, die ein Name einer Person oder des Personals im Einsatz sind, in der
    /// Schreibweise des Texts. Nur was schon im Text steht: kein Zugriff aufs Personenregister.
    pub names: Vec<String>,
}

/// Der Text der Zusammenfassung, wie er im Formular steht. Wire englisch.
#[derive(serde::Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct OutboundCheckRequest {
    #[serde(default)]
    pub text: String,
}

/// Längster geprüfter Text in Zeichen; eine Zusammenfassung ist ein Absatz, kein Wörterbuch.
pub const TEXT_MAX: usize = 10_000;

/// Kürzere Wörter („Li“, „Ma“) träfen zu oft Allerweltswörter.
const MIN_BUCHSTABEN: usize = 3;

fn woerter(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= MIN_BUCHSTABEN)
}

/// Die Wörter von `text`, die als ganzes Wort (Groß/klein egal) in einem der `namen` stehen; in
/// der Reihenfolge des Texts, jedes einmal.
pub fn namen_im_text(text: &str, namen: &[String]) -> Vec<String> {
    let bekannt: HashSet<String> = namen
        .iter()
        .flat_map(|n| woerter(n))
        .map(str::to_lowercase)
        .collect();
    let mut gesehen = HashSet::new();
    woerter(text)
        .filter(|w| {
            let klein = w.to_lowercase();
            bekannt.contains(&klein) && gesehen.insert(klein)
        })
        .map(str::to_string)
        .collect()
}

/// Aus welchen Quellen die Namen kommen dürfen: nur, was der Aufrufer selbst lesen darf, sonst
/// verriete ein eingetippter Name, ob jemand im Einsatz geführt wird.
pub struct Namensquellen {
    /// `einsatz_person` (Modul „personen“: Betroffene, Betreuung).
    pub personen: bool,
    /// `einsatz_personal` (Modul „personal“).
    pub personal: bool,
}

pub async fn pruefe(
    pool: &SqlitePool,
    einsatz_id: i64,
    text: &str,
    quellen: Namensquellen,
) -> Result<OutboundCheck, AppError> {
    if text.chars().count() > TEXT_MAX {
        return Err(AppError::Validation(format!(
            "text ist zu lang (max. {TEXT_MAX} Zeichen)"
        )));
    }
    let links: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT COUNT(*) FROM lagebild_freigabe f JOIN einsatz e ON e.id = f.einsatz_id \
         WHERE f.einsatz_id = ? AND f.stufe = 'lagebild' AND {}",
        crate::lagebild_extern::GUELTIG
    )))
    .bind(einsatz_id)
    .fetch_one(pool)
    .await?;

    // Gezählt wird nur an dieser Instanz: Freigeben geht nicht an einem Spiegel, und was ein
    // Spiegel an seinen eigenen Links zeigt, sieht die führende Stelle nicht.
    let monitors: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM maschinenzugang_freigabe mf \
         JOIN maschinenzugang z ON z.id = mf.zugang_id \
         WHERE mf.einsatz_id = ? AND z.zustand = 'aktiv' \
           AND (z.gueltig_bis IS NULL OR z.gueltig_bis > datetime('now')) \
           AND EXISTS (SELECT 1 FROM json_each(z.scopes) WHERE value = 'lage:read')",
    )
    .bind(einsatz_id)
    .fetch_one(pool)
    .await?;

    let names = if text.trim().is_empty() {
        Vec::new()
    } else {
        let mut namen: Vec<String> = Vec::new();
        if quellen.personen {
            namen.extend(
                sqlx::query_scalar::<_, String>(
                    "SELECT COALESCE(vorname, '') || ' ' || COALESCE(name, '') \
                     FROM einsatz_person WHERE einsatz_id = ? AND storniert_at IS NULL",
                )
                .bind(einsatz_id)
                .fetch_all(pool)
                .await?,
            );
        }
        if quellen.personal {
            namen.extend(
                sqlx::query_scalar::<_, String>(
                    "SELECT snap_name FROM einsatz_personal WHERE einsatz_id = ?",
                )
                .bind(einsatz_id)
                .fetch_all(pool)
                .await?,
            );
        }
        namen_im_text(text, &namen)
    };

    Ok(OutboundCheck {
        links,
        monitors,
        names,
    })
}

#[cfg(test)]
mod tests {
    use super::namen_im_text;

    fn n(namen: &[&str]) -> Vec<String> {
        namen.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn trifft_ganze_woerter_gross_und_klein_egal() {
        let namen = n(&["Erika Müller"]);
        assert_eq!(
            namen_im_text("Herr Müller ist versorgt", &namen),
            ["Müller"]
        );
        assert_eq!(
            namen_im_text("MÜLLER und erika", &namen),
            ["MÜLLER", "erika"]
        );
        assert_eq!(namen_im_text("Müller, müller.", &namen), ["Müller"]);
    }

    #[test]
    fn kein_treffer_in_laengeren_woertern_kurzen_namen_oder_leerem_text() {
        assert!(namen_im_text("Müllerstraße gesperrt", &n(&["Müller"])).is_empty());
        assert!(namen_im_text("Li ist da", &n(&["Li Wang"])).is_empty());
        assert!(namen_im_text("", &n(&["Müller"])).is_empty());
    }
}
