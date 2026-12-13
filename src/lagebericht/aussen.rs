//! Wohin die Zusammenfassung eines Lagevortrags zur Information geht und ob sie Namen aus dem
//! Einsatz nennt (LLH-2334). Die freigegebene Zusammenfassung liest
//! [`crate::routes::lagemonitor::lagemeldung`] für jeden Link des Lagebilds für Externe der
//! Stufe „Lagebild“ und jeden externen Lagemonitor, an dieser Instanz wie an jedem Spiegel des
//! Einsatzes; was ein Spiegel ausgibt, nennt er mit seinem Stand im Abgleich (LLH-2586).

use std::collections::HashSet;

use sqlx::{SqliteConnection, SqlitePool};

use crate::error::AppError;
use crate::instanz::spiegel::paket::AussenZahl;

/// Empfänger der Zusammenfassung und Namen aus dem Einsatz im Text. Wire englisch.
#[derive(Debug, serde::Serialize, utoipa::ToSchema)]
pub struct OutboundCheck {
    /// Gültige Links des Lagebilds für Externe der Stufe „Lagebild“.
    pub links: i64,
    /// Aktive Anbindungen mit „Lage lesen“, für die der Einsatz freigegeben ist.
    pub monitors: i64,
    /// Gekoppelte Instanzen, die den Einsatz spiegeln, mit ihren eigenen Links und Monitoren
    /// (LLH-2586); nach Name geordnet.
    pub mirrors: Vec<MirrorRecipients>,
    /// Wörter des Texts, die ein Name einer Person oder des Personals im Einsatz sind, in der
    /// Schreibweise des Texts. Nur was schon im Text steht: kein Zugriff aufs Personenregister.
    pub names: Vec<String>,
}

/// Empfänger an einem Spiegel des Einsatzes, wie er sie beim letzten Abgleich genannt hat
/// (LLH-2586). Wire englisch.
#[derive(Debug, serde::Serialize, utoipa::ToSchema)]
pub struct MirrorRecipients {
    /// Name der gekoppelten Instanz.
    pub instance: String,
    /// Ihre gültigen Links der Stufe „Lagebild“; fehlt, solange sie keine Zahl genannt hat
    /// (älterer Stand, vor dem ersten Abgleich).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub links: Option<i64>,
    /// Ihre aktiven Anbindungen mit „Lage lesen“; fehlt wie `links`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub monitors: Option<i64>,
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

/// Empfänger der freigegebenen Zusammenfassung an dieser Instanz: gültige Links der Stufe
/// „Lagebild“ und aktive Anbindungen mit „Lage lesen“, für die der Einsatz freigegeben ist. Ein
/// Spiegel zählt so für den Führer mit ([`crate::instanz::spiegel::paket::EinsatzStand::aussen`]).
pub async fn zaehle(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<AussenZahl, AppError> {
    let links: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT COUNT(*) FROM lagebild_freigabe f JOIN einsatz e ON e.id = f.einsatz_id \
         WHERE f.einsatz_id = ? AND f.stufe = 'lagebild' AND {}",
        crate::lagebild_extern::GUELTIG
    )))
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    let monitors: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM maschinenzugang_freigabe mf \
         JOIN maschinenzugang z ON z.id = mf.zugang_id \
         WHERE mf.einsatz_id = ? AND z.zustand = 'aktiv' \
           AND (z.gueltig_bis IS NULL OR z.gueltig_bis > datetime('now')) \
           AND EXISTS (SELECT 1 FROM json_each(z.scopes) WHERE value = 'lage:read')",
    )
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(AussenZahl { links, monitors })
}

/// Die Spiegel des Einsatzes an Kopplungen, die nicht widerrufen sind, mit dem, was sie zuletzt
/// gemeldet haben (`spiegel_ziel`). Ein Spiegel sieht nicht, was an einem anderen hinausgeht;
/// er hat dort nichts freizugeben.
async fn spiegel(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<MirrorRecipients>, AppError> {
    let zeilen: Vec<(String, Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT k.gegenueber_name, MAX(z.aussen_links), MAX(z.aussen_monitore) \
         FROM spiegel_ziel z \
         JOIN instanz_kopplung_org o ON o.id = z.kopplung_org_id \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE z.einsatz_id = ? AND o.widerrufen_at IS NULL \
         GROUP BY k.id ORDER BY k.gegenueber_name, k.id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen
        .into_iter()
        .map(|(instance, links, monitors)| {
            // Beide oder keine: eine halbe Meldung gilt als keine.
            let (links, monitors) = match (links, monitors) {
                (Some(l), Some(m)) => (Some(l), Some(m)),
                _ => (None, None),
            };
            MirrorRecipients {
                instance,
                links,
                monitors,
            }
        })
        .collect())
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
    let mut conn = pool.acquire().await?;
    let hier = zaehle(&mut conn, einsatz_id).await?;
    let mirrors = spiegel(&mut conn, einsatz_id).await?;
    drop(conn);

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
        links: hier.links,
        monitors: hier.monitors,
        mirrors,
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
