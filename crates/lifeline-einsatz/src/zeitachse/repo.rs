//! Persistenz der Kräfte-Zeitachse (LFH-552).
//!
//! **Append-only:** außer der Streichung (die drei `gestrichen_*`-Spalten plus `streichgrund`,
//! einmalig per `WHERE gestrichen_at IS NULL`) schreibt dieses Repo kein UPDATE und kein
//! DELETE. Der Guard `repo_ist_append_only` liest diese Datei.
//!
//! **Alles läuft auf einer offenen Transaktion** (`…_tx`): Statuswechsel, Nachtrag, Vollzug der
//! Ablösung und Streichung schreiben die Zeitachse im selben Commit wie ihr Anlass. Ein
//! Ereignis an einer Einheit schreibt den Fan-out auf ihre Personen immer mit
//! ([`schreibe_tx`]), dazu die Kopplung an die Ablösung (LLH-1128, `abloesung::kopplung`):
//! Eintreffen beginnt, Entlassung beendet die Schicht, ihre Streichung öffnet sie wieder.

use crate::zeitdarstellung::Zeitstil;
use sqlx::{SqliteConnection, SqlitePool};

use super::perioden::{self, Ereignis, Verstoss};
use super::{
    EinheitPerioden, PersonPerioden, ZeitachseAnzeige, ZeitachseArt, ZeitachseEreignis,
    ZeitachseQuelle,
};
use crate::error::AppError;

/// Die Kraft, der ein Ereignis gehört.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kraft {
    /// `einsatz_einheit.id`
    Einheit(i64),
    /// `einsatz_personal.id`
    Person(i64),
}

impl Kraft {
    pub fn spalte(self) -> &'static str {
        match self {
            Kraft::Einheit(_) => "einheit_id",
            Kraft::Person(_) => "personal_id",
        }
    }

    pub fn id(self) -> i64 {
        match self {
            Kraft::Einheit(id) | Kraft::Person(id) => id,
        }
    }
}

/// Ergebnis eines Schreibversuchs. `Ausgelassen` trägt den Verstoß: der Statuswechsel
/// verschluckt ihn, der Nachtrag macht daraus eine 422.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Schreibergebnis {
    Geschrieben(i64),
    Ausgelassen(Verstoss),
}

/// Was ein Schreibvorgang außer der Kraft selbst noch berührt hat — für die Live-Events.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Beruehrt {
    pub personen: Vec<i64>,
    /// ETB-Einträge der Kopplung an die Ablösung (Schicht begonnen, beendet oder wieder
    /// laufend). Nicht leer → nach dem Commit Kurzruf und `LiveEvent::Abloesung`
    /// (`routes::abloesung::publish_kopplung`).
    pub abloesung: Vec<i64>,
    /// Anlässe der Hinweise zur ablösenden Einheit (LLH-1131, `abloesung::hinweis`); gemeldet
    /// nach dem Commit über `routes::abloesung::publish_kopplung`.
    pub hinweise: Vec<crate::benachrichtigung::Anlass>,
}

// ── Lesen innerhalb der Transaktion ─────────────────────────────────────────────────────────

/// Nicht gestrichene Ereignisse einer Kraft.
pub async fn bestand_tx(
    conn: &mut SqliteConnection,
    kraft: Kraft,
) -> Result<Vec<Ereignis>, AppError> {
    let zeilen: Vec<(i64, String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id, art, zeitpunkt_at FROM einsatz_kraft_zeitachse \
         WHERE {} = ? AND gestrichen_at IS NULL",
        kraft.spalte()
    )))
    .bind(kraft.id())
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen
        .into_iter()
        .filter_map(|(id, art, zeitpunkt_at)| {
            ZeitachseArt::parse(&art).map(|art| Ereignis {
                id,
                art,
                zeitpunkt_at,
            })
        })
        .collect())
}

/// `NotFound`, wenn die Kraft nicht zum Einsatz gehört. Liefert ihren Namen für ETB-Texte.
pub async fn kraft_name_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    kraft: Kraft,
) -> Result<String, AppError> {
    let name: Option<String> = match kraft {
        Kraft::Einheit(id) => {
            sqlx::query_scalar("SELECT name FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?")
                .bind(id)
                .bind(einsatz_id)
                .fetch_optional(&mut *conn)
                .await?
        }
        Kraft::Person(id) => {
            sqlx::query_scalar(
                "SELECT COALESCE(p.name, ep.snap_name) FROM einsatz_personal ep \
                 LEFT JOIN personal p ON p.id = ep.personal_id \
                 WHERE ep.id = ? AND ep.einsatz_id = ?",
            )
            .bind(id)
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?
        }
    };
    name.ok_or(AppError::NotFound)
}

// ── Schreiben ───────────────────────────────────────────────────────────────────────────────

/// Eingabe eines Ereignisses.
#[derive(Debug, Clone, Copy)]
pub struct Neu<'a> {
    pub art: ZeitachseArt,
    pub zeitpunkt_at: &'a str,
    pub quelle: ZeitachseQuelle,
    pub notiz: Option<&'a str>,
}

/// Der eine INSERT der Zeitachse (Guard `repo_ist_append_only`). Ohne Prüfung: der Aufrufer hat
/// die Perioden-Regeln schon geprüft, einzeln ([`schreibe_einzeln_tx`]) oder am Ergebnis
/// ([`trage_periode_nach_tx`]).
pub async fn insert_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    neu: Neu<'_>,
    ursprung_id: Option<i64>,
) -> Result<i64, AppError> {
    let (einheit_id, personal_id) = match kraft {
        Kraft::Einheit(id) => (Some(id), None),
        Kraft::Person(id) => (None, Some(id)),
    };
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_kraft_zeitachse \
            (einsatz_id, einheit_id, personal_id, art, zeitpunkt_at, quelle, ursprung_id, notiz, \
             erfasst_von) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(einheit_id)
    .bind(personal_id)
    .bind(neu.art.as_str())
    .bind(neu.zeitpunkt_at)
    .bind(neu.quelle.as_str())
    .bind(ursprung_id)
    .bind(neu.notiz)
    .bind(benutzer_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(id)
}

/// Ein gestrichenes Ereignis samt Fan-out-Kette.
#[derive(Debug, Clone)]
pub struct Gestrichen {
    pub art: ZeitachseArt,
    pub zeitpunkt_at: String,
    pub beruehrt: Beruehrt,
}

/// 422 aus einem Verstoß der Kraft selbst; der Zeitpunkt im Zeitstil des Einsatzes (LLH-1541).
/// Der Stil wird erst im Fehlerfall geladen, der Schreibweg bleibt ohne Zusatzabfrage.
pub async fn verstoss_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    v: &Verstoss,
) -> Result<AppError, AppError> {
    let stil = crate::zeitdarstellung::zeitstil_laden(&mut *conn, einsatz_id).await?;
    Ok(AppError::UnprocessableEntity(v.text(&stil)))
}

/// Eine Berichtigung des Zeitpunkts (LLH-1455).
#[derive(Debug, Clone)]
pub struct Berichtigt {
    pub art: ZeitachseArt,
    /// Zeitpunkt des alten, jetzt gestrichenen Ereignisses.
    pub alt_at: String,
    /// Das neue Ereignis an der Kraft.
    pub id: i64,
    pub beruehrt: Beruehrt,
}

/// Eine nachgetragene Periode (LLH-1538).
#[derive(Debug, Clone)]
pub struct PeriodeNachgetragen {
    /// Die neuen Ereignisse an der Kraft in Zeitfolge.
    pub ids: Vec<i64>,
    pub beruehrt: Beruehrt,
}

// ── Aus Statuswechseln ──────────────────────────────────────────────────────────────────────

// ── Kopplung an die Ablösung (LFH-635) ──────────────────────────────────────────────────────

/// Das nicht gestrichene Eintreffen der offenen Periode einer Einheit (Beginn einer neuen
/// Schicht ohne Beginn, MODIFIED `kraefte-abloesung`).
pub async fn offenes_eintreffen_tx(
    conn: &mut SqliteConnection,
    einheit_id: i64,
) -> Result<Option<String>, AppError> {
    let bestand = bestand_tx(conn, Kraft::Einheit(einheit_id)).await?;
    let p = perioden::bilde_nachsichtig(&bestand);
    Ok(perioden::offenes_eintreffen(&p).map(str::to_string))
}

/// Die nicht gestrichene Alarmierung, mit der die offene Periode einer Einheit beginnt (Hinweis
/// „ablösende Einheit alarmiert“, LLH-1131); `None` ohne offene Periode oder wenn sie mit dem
/// Eintreffen beginnt.
pub async fn offene_alarmierung_tx(
    conn: &mut SqliteConnection,
    einheit_id: i64,
) -> Result<Option<String>, AppError> {
    let bestand = bestand_tx(conn, Kraft::Einheit(einheit_id)).await?;
    let p = perioden::bilde_nachsichtig(&bestand);
    Ok(perioden::offene_alarmierung(&p).map(str::to_string))
}

/// Ob die Einheit eine offene Einsatzperiode hat (Ende der Schicht mit der Entlassung,
/// LLH-1128).
pub async fn has_offene_periode_tx(
    conn: &mut SqliteConnection,
    einheit_id: i64,
) -> Result<bool, AppError> {
    has_offene_periode_kraft_tx(conn, Kraft::Einheit(einheit_id)).await
}

/// Wie [`has_offene_periode_tx`] für jede Kraft, auch eine Person (LLH-1263: eine entlassene
/// Person bleibt nach einer Berichtigung ohne offene Periode).
pub async fn has_offene_periode_kraft_tx(
    conn: &mut SqliteConnection,
    kraft: Kraft,
) -> Result<bool, AppError> {
    let bestand = bestand_tx(conn, kraft).await?;
    Ok(perioden::bilde_nachsichtig(&bestand)
        .last()
        .is_some_and(|p| p.ende_at.is_none()))
}

/// Grund der Streichung bei der Rücknahme eines Vollzugs.
pub const GRUND_ABLOESUNG_ZURUECK: &str = "Ablösung zurückgenommen";

// ── Lesen ───────────────────────────────────────────────────────────────────────────────────

#[derive(sqlx::FromRow)]
struct Zeile {
    id: i64,
    #[sqlx(try_from = "String")]
    art: ZeitachseArt,
    zeitpunkt_at: String,
    #[sqlx(try_from = "String")]
    quelle: ZeitachseQuelle,
    ursprung_id: Option<i64>,
    ursprung_einheit_name: Option<String>,
    notiz: Option<String>,
    erfasst_von: i64,
    erfasst_at: String,
    gestrichen_at: Option<String>,
    gestrichen_von: Option<i64>,
    streichgrund: Option<String>,
}

/// Zeitachse einer Kraft: Ereignisse nach `(zeitpunkt, id)`, gestrichene eingeschlossen, und die
/// Perioden der nicht gestrichenen. `NotFound`, wenn die Kraft nicht zum Einsatz gehört.
pub async fn laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    kraft: Kraft,
) -> Result<ZeitachseAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    kraft_name_tx(&mut conn, einsatz_id, kraft).await?;
    let zeilen: Vec<Zeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT z.id, z.art, z.zeitpunkt_at, z.quelle, z.ursprung_id, \
                ue.name AS ursprung_einheit_name, z.notiz, z.erfasst_von, z.erfasst_at, \
                z.gestrichen_at, z.gestrichen_von, z.streichgrund \
         FROM einsatz_kraft_zeitachse z \
         LEFT JOIN einsatz_kraft_zeitachse u ON u.id = z.ursprung_id \
         LEFT JOIN einsatz_einheit ue ON ue.id = u.einheit_id \
         WHERE z.einsatz_id = ? AND z.{} = ? \
         ORDER BY z.zeitpunkt_at, z.id",
        kraft.spalte()
    )))
    .bind(einsatz_id)
    .bind(kraft.id())
    .fetch_all(&mut *conn)
    .await?;
    let gueltig: Vec<Ereignis> = zeilen
        .iter()
        .filter(|z| z.gestrichen_at.is_none())
        .map(|z| Ereignis {
            id: z.id,
            art: z.art,
            zeitpunkt_at: z.zeitpunkt_at.clone(),
        })
        .collect();
    let perioden = perioden::bilde_nachsichtig(&gueltig);
    let ereignisse = zeilen
        .into_iter()
        .map(|z| ZeitachseEreignis {
            id: z.id,
            art: z.art,
            zeitpunkt_at: z.zeitpunkt_at,
            quelle: z.quelle,
            ursprung_id: z.ursprung_id,
            ursprung_einheit_name: z.ursprung_einheit_name,
            notiz: z.notiz,
            erfasst_von: z.erfasst_von,
            erfasst_at: z.erfasst_at,
            gestrichen_at: z.gestrichen_at,
            gestrichen_von: z.gestrichen_von,
            streichgrund: z.streichgrund,
        })
        .collect();
    Ok(ZeitachseAnzeige {
        ereignisse,
        perioden,
    })
}

/// Nicht gestrichene Ereignisse aller Kräfte einer Spalte, gruppiert nach Kraft-ID.
async fn gruppiert(
    pool: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    spalte: &str,
) -> Result<Vec<(i64, Vec<Ereignis>)>, AppError> {
    let zeilen: Vec<(i64, i64, String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {spalte}, id, art, zeitpunkt_at FROM einsatz_kraft_zeitachse \
         WHERE einsatz_id = ? AND {spalte} IS NOT NULL AND gestrichen_at IS NULL \
         ORDER BY {spalte}, zeitpunkt_at, id"
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut gruppen: Vec<(i64, Vec<Ereignis>)> = Vec::new();
    for (kraft, id, art, zeitpunkt_at) in zeilen {
        let Some(art) = ZeitachseArt::parse(&art) else {
            continue;
        };
        let e = Ereignis {
            id,
            art,
            zeitpunkt_at,
        };
        match gruppen.last_mut() {
            Some((k, v)) if *k == kraft => v.push(e),
            _ => gruppen.push((kraft, vec![e])),
        }
    }
    Ok(gruppen)
}

/// Perioden je Einheit des Einsatzes (nur Einheiten mit Ereignissen) — für das Meldebild.
pub async fn perioden_einheiten(
    pool: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
) -> Result<Vec<EinheitPerioden>, AppError> {
    Ok(gruppiert(pool, einsatz_id, "einheit_id")
        .await?
        .into_iter()
        .map(|(einheit_id, folge)| EinheitPerioden {
            einheit_id,
            perioden: perioden::bilde_nachsichtig(&folge),
        })
        .collect())
}

/// Perioden je Person des Einsatzes (nur Personen mit Ereignissen) — für die Personal-Seite.
pub async fn perioden_personal(
    pool: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
) -> Result<Vec<PersonPerioden>, AppError> {
    Ok(gruppiert(pool, einsatz_id, "personal_id")
        .await?
        .into_iter()
        .map(|(personal_id, folge)| PersonPerioden {
            personal_id,
            perioden: perioden::bilde_nachsichtig(&folge),
        })
        .collect())
}

// ── ETB-Texte ───────────────────────────────────────────────────────────────────────────────

/// Vermerk an einer entlassenen Person (LLH-1263, design.md D4).
const BERICHTIGT: &str = "berichtigt nach Entlassung";

/// „Zeitachse: Einheit «Florian 1» eingetroffen 300640sep26 (nachgetragen)" — die Zeit in der
/// Darstellung des Einsatzes ([`Zeitstil`], LLH-1061). An einer entlassenen Person
/// (`is_berichtigung`) „(nachgetragen, berichtigt nach Entlassung)".
pub fn etb_text_nachtrag(
    kraft: Kraft,
    name: &str,
    art: ZeitachseArt,
    zeitpunkt_at: &str,
    stil: Zeitstil,
    is_berichtigung: bool,
) -> String {
    let vermerk = if is_berichtigung {
        format!("nachgetragen, {BERICHTIGT}")
    } else {
        "nachgetragen".into()
    };
    format!(
        "Zeitachse: {} «{name}» {} {} ({vermerk})",
        kraft_wort(kraft),
        art.partizip(),
        stil.zeitpunkt_text(zeitpunkt_at)
    )
}

/// „Zeitachse: Einheit «Florian 1» eingetroffen 300640sep26 gestrichen — Grund: …", an einer
/// entlassenen Person (`is_berichtigung`) „… gestrichen (berichtigt nach Entlassung) — Grund: …".
pub fn etb_text_streichung(
    kraft: Kraft,
    name: &str,
    art: ZeitachseArt,
    zeitpunkt_at: &str,
    grund: &str,
    stil: Zeitstil,
    is_berichtigung: bool,
) -> String {
    let vermerk = if is_berichtigung {
        format!(" ({BERICHTIGT})")
    } else {
        String::new()
    };
    format!(
        "Zeitachse: {} «{name}» {} {} gestrichen{vermerk} — Grund: {grund}",
        kraft_wort(kraft),
        art.partizip(),
        stil.zeitpunkt_text(zeitpunkt_at)
    )
}

/// „Zeitachse: Einheit «Florian 1» eingetroffen berichtigt von 300640sep26 auf 300630sep26 —
/// Grund: …" (LLH-1455, design.md D6), an einer entlassenen Person (`is_nach_entlassung`)
/// „… auf … (nach Entlassung) — Grund: …".
#[allow(clippy::too_many_arguments)]
pub fn etb_text_berichtigung(
    kraft: Kraft,
    name: &str,
    art: ZeitachseArt,
    alt_at: &str,
    neu_at: &str,
    grund: &str,
    stil: Zeitstil,
    is_nach_entlassung: bool,
) -> String {
    let vermerk = if is_nach_entlassung {
        " (nach Entlassung)"
    } else {
        ""
    };
    format!(
        "Zeitachse: {} «{name}» {} berichtigt von {} auf {}{vermerk} — Grund: {grund}",
        kraft_wort(kraft),
        art.partizip(),
        stil.zeitpunkt_text(alt_at),
        stil.zeitpunkt_text(neu_at)
    )
}

/// „Zeitachse: Einheit «Florian 1» Einsatzperiode nachgetragen: alarmiert 300610sep26,
/// eingetroffen 300640sep26, entlassen 301400sep26“ (LLH-1538, design.md D5), an einer
/// entlassenen Person (`is_berichtigung`) mit „ (berichtigt nach Entlassung)“.
pub fn etb_text_periode(
    kraft: Kraft,
    name: &str,
    neu: &perioden::NeuePeriode,
    stil: Zeitstil,
    is_berichtigung: bool,
) -> String {
    let teile: Vec<String> = neu
        .ereignisse()
        .into_iter()
        .map(|(art, z)| format!("{} {}", art.partizip(), stil.zeitpunkt_text(z)))
        .collect();
    let vermerk = if is_berichtigung {
        format!(" ({BERICHTIGT})")
    } else {
        String::new()
    };
    format!(
        "Zeitachse: {} «{name}» Einsatzperiode nachgetragen: {}{vermerk}",
        kraft_wort(kraft),
        teile.join(", ")
    )
}

fn kraft_wort(kraft: Kraft) -> &'static str {
    match kraft {
        Kraft::Einheit(_) => "Einheit",
        Kraft::Person(_) => "Person",
    }
}
