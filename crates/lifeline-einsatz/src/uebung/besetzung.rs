//! Drehbuch und Besetzung einer Übung (LLH-2716). Beim Vorbereiten legt die Übung eine Abschrift
//! des Drehbuchs ab (`uebung.drehbuch`), dazu je Rolle eine Zeile `uebung_rolle` mit der
//! zugeordneten Stelle des Einsatzes und je Einlage eine Zeile `uebung_einlage`. Schreiben nur mit
//! [`Uebungseinsatz`] (ADR-0205).

use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

use super::drehbuch::{Drehbuch, Rollenart};
use super::{UebungZustand, Uebungseinsatz};
use crate::error::AppError;

/// Zuordnung einer Rolle des Drehbuchs zu einer Stelle des Einsatzes: UHS-Rollen nennen
/// `uhs_id`, Einheiten-Rollen `unit_id`, die Leitstelle keine.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct RollenZuordnung {
    pub role: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uhs_id: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit_id: Option<i64>,
}

/// Eine Rolle der Übung mit ihrer Stelle.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct UebungRolle {
    pub nr: i64,
    pub role: String,
    pub kind: Rollenart,
    /// Zugeordnete UHS; fehlt bei UHS-Rollen, wenn die UHS inzwischen entfallen ist.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub uhs_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit_id: Option<i64>,
    /// Die App spielt die Stelle (LLH-2718); `false` heißt besetzt: Menschen arbeiten dort.
    pub played: bool,
    /// Kurzer Zustandstext des Ablaufmodells („4 von 10 Plätzen belegt“); fehlt, solange die
    /// Stelle nichts getan hat oder kein Modell sie spielt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
    /// Faktenblatt der Stelle (LLH-2722): woraus sie Rückfragen beantwortet, je Fakt ein Satzteil
    /// („2 von 8 Behandlungsplätzen frei“); leer, solange die Stelle nichts getan hat.
    pub facts: Vec<String>,
    /// Wie der Wortlaut der Stelle bisher entstand (LLH-2723): so oft vom Sprachmodell, so oft vom
    /// Textbaustein. Fehlt, solange sie nichts gemeldet hat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wording: Option<WortlautZaehler>,
}

/// Wie oft eine gespielte Stelle ihren Wortlaut vom Sprachmodell und wie oft vom Textbaustein
/// bekam (LLH-2723). Wire englisch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
pub struct WortlautZaehler {
    pub model: u32,
    pub template: u32,
}

/// Drehbuch und Besetzung der offenen Übung, für die, die sie leiten.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct UebungBesetzung {
    /// Titel des Drehbuchs; fehlt bei einer Übung ohne Drehbuch.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub script_title: Option<String>,
    pub inject_count: i64,
    pub cast: Vec<UebungRolle>,
    /// Schalter der Regie (LLH-2723): das Sprachmodell der Org formuliert den Wortlaut der
    /// gespielten Stellen, wenn sie eins hat.
    pub language_model: bool,
    /// Ob die Org eine nutzbare Anbindung Sprachmodell hat; setzt die Route (`routes::uebung`),
    /// sonst `false`.
    pub language_model_available: bool,
}

/// Geprüfte Stelle je Rolle in Reihenfolge der Besetzung: (uhs_id, einheit_id).
type Stellen = Vec<(Option<i64>, Option<i64>)>;

fn fehler(m: String) -> AppError {
    AppError::UnprocessableEntity(m)
}

/// Prüft die Zuordnung gegen Drehbuch und Einsatz: jede Rolle höchstens einmal genannt, jede
/// UHS- und Einheiten-Rolle genau eine passende Stelle dieses Einsatzes, jede Stelle höchstens
/// eine Rolle, die Leitstelle ohne Stelle. Alles andere 422 mit der Rolle.
async fn pruefe(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    drehbuch: &Drehbuch,
    zuordnung: &[RollenZuordnung],
) -> Result<Stellen, AppError> {
    for (i, z) in zuordnung.iter().enumerate() {
        if !drehbuch
            .cast
            .iter()
            .any(|r| r.role.to_lowercase() == z.role.trim().to_lowercase())
        {
            return Err(fehler(format!(
                "Rolle „{}“ steht nicht im Drehbuch",
                z.role.trim()
            )));
        }
        if zuordnung[..i]
            .iter()
            .any(|a| a.role.trim().to_lowercase() == z.role.trim().to_lowercase())
        {
            return Err(fehler(format!(
                "Rolle „{}“ ist doppelt zugeordnet",
                z.role.trim()
            )));
        }
    }
    let mut stellen = Vec::with_capacity(drehbuch.cast.len());
    for rolle in &drehbuch.cast {
        let z = zuordnung
            .iter()
            .find(|z| z.role.trim().to_lowercase() == rolle.role.to_lowercase());
        let (uhs, einheit) = (z.and_then(|z| z.uhs_id), z.and_then(|z| z.unit_id));
        let name = &rolle.role;
        let stelle = match rolle.kind {
            Rollenart::Leitstelle => {
                if uhs.is_some() || einheit.is_some() {
                    return Err(fehler(format!("Die Rolle „{name}“ bekommt keine Stelle")));
                }
                (None, None)
            }
            Rollenart::Uhs => {
                let (Some(id), None) = (uhs, einheit) else {
                    return Err(fehler(format!("Der Rolle „{name}“ fehlt eine UHS")));
                };
                let da: bool = sqlx::query_scalar(
                    "SELECT EXISTS (SELECT 1 FROM uhs WHERE id = ? AND einsatz_id = ? \
                     AND storniert_at IS NULL)",
                )
                .bind(id)
                .bind(einsatz_id)
                .fetch_one(&mut *conn)
                .await?;
                if !da {
                    return Err(fehler(format!(
                        "Die UHS der Rolle „{name}“ gehört nicht zu diesem Einsatz"
                    )));
                }
                (Some(id), None)
            }
            Rollenart::Einheit => {
                let (None, Some(id)) = (uhs, einheit) else {
                    return Err(fehler(format!("Der Rolle „{name}“ fehlt eine Einheit")));
                };
                let da: bool = sqlx::query_scalar(
                    "SELECT EXISTS (SELECT 1 FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?)",
                )
                .bind(id)
                .bind(einsatz_id)
                .fetch_one(&mut *conn)
                .await?;
                if !da {
                    return Err(fehler(format!(
                        "Die Einheit der Rolle „{name}“ gehört nicht zu diesem Einsatz"
                    )));
                }
                (None, Some(id))
            }
        };
        if stelle != (None, None) && stellen.contains(&stelle) {
            return Err(fehler(format!(
                "Die Stelle der Rolle „{name}“ ist schon einer anderen Rolle zugeordnet"
            )));
        }
        stellen.push(stelle);
    }
    Ok(stellen)
}

/// Legt Abschrift, Rollen und Einlagen an der eben angelegten Übung `uebung_id` ab.
pub(super) async fn ablegen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    uebung_id: i64,
    drehbuch: &Drehbuch,
    zuordnung: &[RollenZuordnung],
) -> Result<(), AppError> {
    let stellen = pruefe(conn, uebungseinsatz.einsatz_id(), drehbuch, zuordnung).await?;
    sqlx::query("UPDATE uebung SET drehbuch = ? WHERE id = ?")
        .bind(drehbuch.speicherform())
        .bind(uebung_id)
        .execute(&mut *conn)
        .await?;
    for (i, (rolle, (uhs, einheit))) in drehbuch.cast.iter().zip(stellen).enumerate() {
        sqlx::query(
            "INSERT INTO uebung_rolle (uebung_id, nr, rolle, art, uhs_id, einheit_id) \
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(uebung_id)
        .bind(i as i64 + 1)
        .bind(&rolle.role)
        .bind(rolle.kind.as_str())
        .bind(uhs)
        .bind(einheit)
        .execute(&mut *conn)
        .await?;
    }
    for (i, e) in drehbuch.injects.iter().enumerate() {
        let erwartet: Vec<&str> = e.expect.iter().map(|r| r.as_str()).collect();
        sqlx::query(
            "INSERT INTO uebung_einlage (uebung_id, nr, zeit_ms, weg, absender_rolle, \
                absender_name, empfaenger, wortlaut, erwartet, erwartet_notiz, notiz) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(uebung_id)
        .bind(i as i64 + 1)
        .bind(e.at_ms)
        .bind(e.channel.as_str())
        .bind(&e.from.role)
        .bind(&e.from.name)
        .bind(&e.to)
        .bind(&e.text)
        .bind(serde_json::to_string(&erwartet).unwrap_or_else(|_| "[]".into()))
        .bind(&e.expect_note)
        .bind(&e.note)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// Ändert die Zuordnung der vorbereiteten Übung; nach dem Start steht sie (422). Ohne Drehbuch
/// gibt es nichts zuzuordnen (422).
pub async fn zuordnung_aendern(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    zuordnung: &[RollenZuordnung],
) -> Result<UebungBesetzung, AppError> {
    let einsatz_id = uebungseinsatz.einsatz_id();
    let zeile: Option<(i64, String, Option<String>)> = sqlx::query_as(
        "SELECT id, zustand, drehbuch FROM uebung WHERE einsatz_id = ? AND zustand <> 'beendet'",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((uebung_id, zustand, drehbuch)) = zeile else {
        return Err(fehler("Keine offene Übung".into()));
    };
    if zustand != UebungZustand::Vorbereitet.as_str() {
        return Err(fehler(
            "Die Zuordnung steht, sobald die Übung gestartet ist".into(),
        ));
    }
    let Some(drehbuch) = drehbuch else {
        return Err(fehler("Die Übung hat kein Drehbuch".into()));
    };
    let drehbuch = super::drehbuch::repo::aus_speicher(&drehbuch)?;
    let stellen = pruefe(conn, einsatz_id, &drehbuch, zuordnung).await?;
    // Erst leeren, dann setzen: ein Tausch zweier Stellen verletzt sonst kurz die Eindeutigkeit.
    sqlx::query("UPDATE uebung_rolle SET uhs_id = NULL, einheit_id = NULL WHERE uebung_id = ?")
        .bind(uebung_id)
        .execute(&mut *conn)
        .await?;
    for (i, (uhs, einheit)) in stellen.into_iter().enumerate() {
        sqlx::query(
            "UPDATE uebung_rolle SET uhs_id = ?, einheit_id = ? WHERE uebung_id = ? AND nr = ?",
        )
        .bind(uhs)
        .bind(einheit)
        .bind(uebung_id)
        .bind(i as i64 + 1)
        .execute(&mut *conn)
        .await?;
    }
    sqlx::query("UPDATE uebung SET geaendert_at = datetime('now') WHERE id = ?")
        .bind(uebung_id)
        .execute(&mut *conn)
        .await?;
    laden(conn, einsatz_id)
        .await?
        .ok_or_else(|| AppError::Internal("Übung nach dem Zuordnen verschwunden".into()))
}

/// Schaltet „Sprachmodell formuliert“ der offenen Übung (LLH-2723), auch während sie läuft; keine
/// offene Übung 422.
pub async fn sprachmodell_setzen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &super::Uebungseinsatz,
    an: bool,
) -> Result<UebungBesetzung, AppError> {
    let einsatz_id = uebungseinsatz.einsatz_id();
    let n = sqlx::query(
        "UPDATE uebung SET sprachmodell = ?, geaendert_at = datetime('now') \
         WHERE einsatz_id = ? AND zustand <> 'beendet'",
    )
    .bind(an)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if n == 0 {
        return Err(fehler("Keine offene Übung".into()));
    }
    laden(conn, einsatz_id)
        .await?
        .ok_or_else(|| AppError::Internal("Übung nach dem Umschalten verschwunden".into()))
}

/// Drehbuch und Besetzung der offenen Übung; `None` ohne offene Übung.
pub async fn laden(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<UebungBesetzung>, AppError> {
    let zeile: Option<(i64, Option<String>, bool)> = sqlx::query_as(
        "SELECT id, json_extract(drehbuch, '$.title'), sprachmodell = 1 FROM uebung \
         WHERE einsatz_id = ? AND zustand <> 'beendet'",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((uebung_id, script_title, language_model)) = zeile else {
        return Ok(None);
    };
    #[allow(clippy::type_complexity)]
    let rollen: Vec<(
        i64,
        String,
        String,
        Option<i64>,
        Option<i64>,
        bool,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT nr, rolle, art, uhs_id, einheit_id, gespielt = 1, json_extract(lauf, '$.lage'), \
             json_extract(lauf, '$.fakten'), json_extract(lauf, '$.wortlaut') \
             FROM uebung_rolle WHERE uebung_id = ? ORDER BY nr",
    )
    .bind(uebung_id)
    .fetch_all(&mut *conn)
    .await?;
    let inject_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM uebung_einlage WHERE uebung_id = ?")
            .bind(uebung_id)
            .fetch_one(&mut *conn)
            .await?;
    let cast = rollen
        .into_iter()
        .map(
            |(nr, role, art, uhs_id, unit_id, played, state, fakten, wortlaut)| {
                Ok(UebungRolle {
                    nr,
                    role,
                    kind: Rollenart::parse(&art)
                        .ok_or_else(|| AppError::Internal(format!("Ungültige Rollenart {art}")))?,
                    uhs_id,
                    unit_id,
                    played,
                    state,
                    // Ein kaputter Lauf zeigt kein Faktenblatt, statt die Besetzung zu verweigern.
                    facts: fakten
                        .and_then(|f| serde_json::from_str(&f).ok())
                        .unwrap_or_default(),
                    wording: wortlaut
                        .and_then(|w| {
                            serde_json::from_str::<super::spieler::wortlaut::Zaehler>(&w).ok()
                        })
                        .filter(|z| !z.ist_leer())
                        .map(|z| WortlautZaehler {
                            model: z.modell,
                            template: z.baustein,
                        }),
                })
            },
        )
        .collect::<Result<_, AppError>>()?;
    Ok(Some(UebungBesetzung {
        script_title,
        inject_count,
        cast,
        language_model,
        language_model_available: false,
    }))
}
