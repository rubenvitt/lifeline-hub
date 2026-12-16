//! Persistenz des Informationstelefons (LFH-554).
//!
//! **Statuscodes:** 400 für unbekannte Enum-Werte (Route); 422 für „Rückruf nötig“ ohne
//! Rückrufnummer und für einen Statuswechsel auf den bestehenden Status; 404 für einen fremden
//! Anruf; 409 für das Bearbeiten auf einer überholten Fassung (LLH-2311). Kein ETB-Eintrag: das
//! Protokoll ist selbst der Nachweis, darum legt jede Änderung die bisherige Fassung ab.

use sqlx::{QueryBuilder, Sqlite, SqliteConnection, SqlitePool};

use super::{
    InfotelefonAnliegen, InfotelefonAnrufAnzeige, InfotelefonFassungAnzeige, InfotelefonStatus,
    InfotelefonZaehler,
};
use crate::error::AppError;
use crate::kommunikation::{Blaettern, FensterSeite};
use crate::routes::support::hoechstens;

/// Eingabe „Anruf erfassen“. Anliegen und Eingang hat die Route gelesen und normalisiert.
#[derive(Debug, Clone)]
pub struct AnrufEingabe {
    pub anliegen: InfotelefonAnliegen,
    pub notiz: Option<String>,
    pub anrufer_name: Option<String>,
    pub rueckruf: Option<String>,
    pub rueckruf_noetig: bool,
    pub eingang_at: String,
    /// Kennung des Geräts für ein vorgemerktes Erfassen (LLH-2494): der Unique-Index je Einsatz
    /// macht das Nachsenden idempotent.
    pub client_id: Option<String>,
}

#[derive(sqlx::FromRow)]
struct Zeile {
    id: i64,
    einsatz_id: i64,
    anliegen: String,
    notiz: Option<String>,
    anrufer_name: Option<String>,
    rueckruf: Option<String>,
    status: String,
    eingang_at: String,
    erledigt_von_id: Option<i64>,
    erledigt_von_name: Option<String>,
    erledigt_at: Option<String>,
    angelegt_von_id: i64,
    angelegt_at: String,
    fassung: i64,
    bearbeitet_at: Option<String>,
    bearbeitet_von_id: Option<i64>,
    bearbeitet_von_name: Option<String>,
}

impl TryFrom<Zeile> for InfotelefonAnrufAnzeige {
    type Error = AppError;
    fn try_from(z: Zeile) -> Result<Self, AppError> {
        Ok(Self {
            id: z.id,
            einsatz_id: z.einsatz_id,
            anliegen: InfotelefonAnliegen::parse(&z.anliegen).ok_or_else(|| {
                AppError::Internal(format!("Unbekanntes Anliegen: {}", z.anliegen))
            })?,
            notiz: z.notiz,
            anrufer_name: z.anrufer_name,
            rueckruf: z.rueckruf,
            status: InfotelefonStatus::parse(&z.status)
                .ok_or_else(|| AppError::Internal(format!("Unbekannter Status: {}", z.status)))?,
            eingang_at: z.eingang_at,
            erledigt_von_id: z.erledigt_von_id,
            erledigt_von_name: z.erledigt_von_name,
            erledigt_at: z.erledigt_at,
            angelegt_von_id: z.angelegt_von_id,
            angelegt_at: z.angelegt_at,
            fassung: z.fassung,
            bearbeitet_at: z.bearbeitet_at,
            bearbeitet_von_id: z.bearbeitet_von_id,
            bearbeitet_von_name: z.bearbeitet_von_name,
        })
    }
}

macro_rules! anruf_select {
    () => {
        "SELECT a.id, a.einsatz_id, a.anliegen, a.notiz, a.anrufer_name, a.rueckruf, a.status, \
                a.eingang_at, a.erledigt_von_id, b.anzeigename AS erledigt_von_name, \
                a.erledigt_at, a.angelegt_von_id, a.angelegt_at, a.fassung, a.bearbeitet_at, \
                a.bearbeitet_von_id, c.anzeigename AS bearbeitet_von_name \
         FROM infotelefon_anruf a LEFT JOIN benutzer b ON b.id = a.erledigt_von_id \
         LEFT JOIN benutzer c ON c.id = a.bearbeitet_von_id "
    };
}

/// Filter des Protokolls. Liste und Zählung lesen ihn über dieselbe [`filter_clause`]
/// (LLH-732, design.md D1); der Cursor gehört nicht dazu.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct AnrufFilter {
    pub status: Option<InfotelefonStatus>,
}

/// `WHERE` über Einsatz und Filter, Alias `a` für `infotelefon_anruf`.
fn filter_clause(qb: &mut QueryBuilder<Sqlite>, einsatz_id: i64, filter: &AnrufFilter) {
    qb.push(" WHERE a.einsatz_id = ");
    qb.push_bind(einsatz_id);
    if let Some(status) = filter.status {
        qb.push(" AND a.status = ");
        qb.push_bind(status.as_str());
    }
}

/// Eine Seite des Protokolls: jüngster Eingang zuerst, Gleichstand über die Kennung, ab dem
/// Cursor `(eingang_at, id)` (ein nachgetragener Anruf hat frühen Eingang und hohe Kennung).
/// `Vor` liest die Seite darunter, `Nach` die Seite direkt darüber (LLH-1886); geliefert wird
/// beide Male absteigend.
pub async fn list_page(
    pool: &SqlitePool,
    einsatz_id: i64,
    filter: &AnrufFilter,
    seite: &FensterSeite,
) -> Result<Vec<InfotelefonAnrufAnzeige>, AppError> {
    let mut qb = QueryBuilder::<Sqlite>::new(anruf_select!());
    filter_clause(&mut qb, einsatz_id, filter);
    let (cursor, vergleich) = match &seite.cursor {
        Some(Blaettern::Vor(c)) => (Some(c), "<"),
        Some(Blaettern::Nach(c)) => (Some(c), ">"),
        None => (None, "<"),
    };
    if let Some(c) = cursor {
        qb.push(format!(" AND (a.eingang_at {vergleich} "));
        qb.push_bind(c.zeit.clone());
        qb.push(" OR (a.eingang_at = ");
        qb.push_bind(c.zeit.clone());
        qb.push(format!(" AND a.id {vergleich} "));
        qb.push_bind(c.id);
        qb.push("))");
    }
    // Nach oben: aufsteigend lesen, damit die Seite DIREKT über dem Cursor beginnt, dann umdrehen.
    let nach_oben = matches!(seite.cursor, Some(Blaettern::Nach(_)));
    if nach_oben {
        qb.push(" ORDER BY a.eingang_at ASC, a.id ASC LIMIT ");
    } else {
        qb.push(" ORDER BY a.eingang_at DESC, a.id DESC LIMIT ");
    }
    qb.push_bind(seite.limit);
    let mut zeilen = qb.build_query_as::<Zeile>().fetch_all(pool).await?;
    if nach_oben {
        zeilen.reverse();
    }
    zeilen.into_iter().map(TryInto::try_into).collect()
}

/// Zählt die Anrufe, die die Liste mit demselben Filter über alle Seiten liefert (LLH-732).
pub async fn count(
    pool: &SqlitePool,
    einsatz_id: i64,
    filter: &AnrufFilter,
) -> Result<InfotelefonZaehler, AppError> {
    let mut qb = QueryBuilder::<Sqlite>::new(
        "SELECT a.anliegen, a.status, COUNT(*) FROM infotelefon_anruf a",
    );
    filter_clause(&mut qb, einsatz_id, filter);
    qb.push(" GROUP BY a.anliegen, a.status");
    let zeilen: Vec<(String, String, i64)> = qb.build_query_as().fetch_all(pool).await?;
    InfotelefonZaehler::from_rows(&zeilen)
}

/// Lädt einen Anruf. `NotFound`, wenn er nicht zum Einsatz gehört.
pub async fn laden(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    id: i64,
) -> Result<InfotelefonAnrufAnzeige, AppError> {
    sqlx::query_as::<_, Zeile>(concat!(
        anruf_select!(),
        "WHERE a.einsatz_id = ? AND a.id = ?"
    ))
    .bind(einsatz_id)
    .bind(id)
    .fetch_optional(executor)
    .await?
    .ok_or(AppError::NotFound)?
    .try_into()
}

/// Der Anruf, den ein Gerät mit dieser `client_id` in diesem Einsatz schon erfasst hat
/// (LLH-2494, Replay eines vorgemerkten Anrufs).
pub async fn nach_client_id(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    client_id: &str,
) -> Result<Option<InfotelefonAnrufAnzeige>, AppError> {
    sqlx::query_as::<_, Zeile>(concat!(
        anruf_select!(),
        "WHERE a.einsatz_id = ? AND a.client_id = ?"
    ))
    .bind(einsatz_id)
    .bind(client_id)
    .fetch_optional(executor)
    .await?
    .map(TryInto::try_into)
    .transpose()
}

fn text_opt(s: Option<&str>) -> Option<String> {
    s.map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string)
}

/// Grenzen der Freitexte (400; LFH-937, design.md D6), getrimmt: Notiz, Name, Rückrufnummer.
fn pruefe_texte(
    notiz: Option<&str>,
    anrufer_name: Option<&str>,
    rueckruf: Option<&str>,
) -> Result<(Option<String>, Option<String>, Option<String>), AppError> {
    let notiz = text_opt(notiz);
    let anrufer_name = text_opt(anrufer_name);
    let rueckruf = text_opt(rueckruf);
    for (wert, feld, max) in [
        (&notiz, "Notiz", super::NOTIZ_MAX),
        (&anrufer_name, "Anrufername", super::KURZ_MAX),
        (&rueckruf, "Rückruf", super::KURZ_MAX),
    ] {
        if let Some(w) = wert {
            hoechstens(w, feld, max)?;
        }
    }
    Ok((notiz, anrufer_name, rueckruf))
}

/// Die Felder eines Anrufs, getrimmt und geprüft.
pub struct GepruefterAnruf {
    notiz: Option<String>,
    anrufer_name: Option<String>,
    rueckruf: Option<String>,
    status: InfotelefonStatus,
}

/// Prüft die Eingabe ohne Datenbank: Grenzen (400), dann der Zusammenhang (422). Die Route ruft
/// sie vor dem Replay und vor dem Zustand des Einsatzes (LLH-2494, Muster Eintreffen).
pub fn pruefe_eingabe(e: &AnrufEingabe) -> Result<GepruefterAnruf, AppError> {
    // Grenzen vor dem Zusammenhang (400 vor 422; LFH-937, design.md D6).
    let (notiz, anrufer_name, rueckruf) = pruefe_texte(
        e.notiz.as_deref(),
        e.anrufer_name.as_deref(),
        e.rueckruf.as_deref(),
    )?;
    if e.rueckruf_noetig && rueckruf.is_none() {
        return Err(AppError::UnprocessableEntity(
            "Für einen Rückruf fehlt die Rückrufnummer".into(),
        ));
    }
    let status = if e.rueckruf_noetig {
        InfotelefonStatus::Offen
    } else {
        InfotelefonStatus::Erledigt
    };
    Ok(GepruefterAnruf {
        notiz,
        anrufer_name,
        rueckruf,
        status,
    })
}

/// Erfasst einen Anruf. Mit Rückrufbedarf beginnt er `offen` und braucht eine Nummer (sonst
/// 422), ohne beginnt er `erledigt`. Liefert die Kennung.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    e: &AnrufEingabe,
) -> Result<i64, AppError> {
    let GepruefterAnruf {
        notiz,
        anrufer_name,
        rueckruf,
        status,
    } = pruefe_eingabe(e)?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO infotelefon_anruf \
            (einsatz_id, anliegen, notiz, anrufer_name, rueckruf, status, eingang_at, \
             angelegt_von_id, client_id) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(e.anliegen.as_str())
    .bind(notiz)
    .bind(anrufer_name)
    .bind(rueckruf)
    .bind(status.as_str())
    .bind(&e.eingang_at)
    .bind(benutzer_id)
    .bind(&e.client_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(id)
}

/// Erledigt einen offenen Rückruf oder öffnet einen erledigten wieder. Wiederöffnen verlangt
/// eine Rückrufnummer (422 ohne); derselbe Status ist 422.
pub async fn status_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    benutzer_id: i64,
    ziel: InfotelefonStatus,
) -> Result<(), AppError> {
    let alt = laden(&mut *conn, einsatz_id, id).await?;
    if alt.status == ziel {
        return Err(AppError::UnprocessableEntity(format!(
            "Der Anruf steht bereits auf „{}“",
            ziel.as_str()
        )));
    }
    match ziel {
        InfotelefonStatus::Erledigt => {
            sqlx::query(
                "UPDATE infotelefon_anruf SET status = 'erledigt', erledigt_von_id = ?, \
                    erledigt_at = ? WHERE einsatz_id = ? AND id = ?",
            )
            .bind(benutzer_id)
            .bind(crate::zeit::jetzt())
            .bind(einsatz_id)
            .bind(id)
            .execute(&mut *conn)
            .await?;
        }
        InfotelefonStatus::Offen => {
            if alt.rueckruf.is_none() {
                return Err(AppError::UnprocessableEntity(
                    "Ohne Rückrufnummer gibt es keinen offenen Rückruf".into(),
                ));
            }
            sqlx::query(
                "UPDATE infotelefon_anruf SET status = 'offen', erledigt_von_id = NULL, \
                    erledigt_at = NULL WHERE einsatz_id = ? AND id = ?",
            )
            .bind(einsatz_id)
            .bind(id)
            .execute(&mut *conn)
            .await?;
        }
    }
    Ok(())
}

/// Eingabe „Anruf bearbeiten“ (LLH-2311): die ganze bearbeitbare Fassung und die Fassung, auf
/// der die Person gearbeitet hat. Anliegen und Eingang hat die Route gelesen und normalisiert.
#[derive(Debug, Clone)]
pub struct AnrufAenderung {
    pub anliegen: InfotelefonAnliegen,
    pub notiz: Option<String>,
    pub anrufer_name: Option<String>,
    pub rueckruf: Option<String>,
    pub eingang_at: String,
    pub fassung: i64,
}

/// Prüft eine Änderung ohne Datenbank: die Grenzen der Freitexte (400).
pub fn pruefe_aenderung(a: &AnrufAenderung) -> Result<(), AppError> {
    pruefe_texte(
        a.notiz.as_deref(),
        a.anrufer_name.as_deref(),
        a.rueckruf.as_deref(),
    )?;
    Ok(())
}

/// Ergebnis von [`bearbeiten_tx`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Bearbeitet {
    /// Eine neue Fassung ist entstanden.
    Geaendert,
    /// Die Eingabe gleicht der laufenden Fassung: nichts geschrieben.
    Unveraendert,
}

/// Bearbeitet einen Anruf (LLH-2311). Die laufende Fassung muss die sein, auf der die Person
/// gearbeitet hat (409 sonst, mit dem Namen dessen, der inzwischen geändert hat). Ein offener
/// Rückruf behält seine Rückrufnummer (422). Gleicht die Eingabe der laufenden Fassung, bleibt
/// alles, wie es ist; sonst kommt die bisherige Fassung nach `infotelefon_anruf_fassung`, und der
/// Anruf trägt die neue mit Fassungsnummer + 1. Der Status bleibt bei der Statuswahl.
pub async fn bearbeiten_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
    benutzer_id: i64,
    a: &AnrufAenderung,
) -> Result<Bearbeitet, AppError> {
    let (notiz, anrufer_name, rueckruf) = pruefe_texte(
        a.notiz.as_deref(),
        a.anrufer_name.as_deref(),
        a.rueckruf.as_deref(),
    )?;
    let alt = laden(&mut *conn, einsatz_id, id).await?;
    if alt.fassung != a.fassung {
        let wer = alt
            .bearbeitet_von_name
            .as_deref()
            .map(|n| format!(" von {n}"))
            .unwrap_or_default();
        return Err(AppError::Conflict(format!(
            "Der Anruf wurde inzwischen{wer} geändert"
        )));
    }
    if alt.status == InfotelefonStatus::Offen && rueckruf.is_none() {
        return Err(AppError::UnprocessableEntity(
            "Ein offener Rückruf braucht seine Rückrufnummer".into(),
        ));
    }
    if alt.anliegen == a.anliegen
        && alt.notiz == notiz
        && alt.anrufer_name == anrufer_name
        && alt.rueckruf == rueckruf
        && alt.eingang_at == a.eingang_at
    {
        return Ok(Bearbeitet::Unveraendert);
    }
    let jetzt = crate::zeit::jetzt();
    sqlx::query(
        "INSERT INTO infotelefon_anruf_fassung \
            (einsatz_id, anruf_id, fassung, anliegen, notiz, anrufer_name, rueckruf, eingang_at, \
             ersetzt_at, ersetzt_von_id) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(einsatz_id)
    .bind(id)
    .bind(alt.fassung)
    .bind(alt.anliegen.as_str())
    .bind(&alt.notiz)
    .bind(&alt.anrufer_name)
    .bind(&alt.rueckruf)
    .bind(&alt.eingang_at)
    .bind(&jetzt)
    .bind(benutzer_id)
    .execute(&mut *conn)
    .await?;
    let geaendert = sqlx::query(
        "UPDATE infotelefon_anruf SET anliegen = ?, notiz = ?, anrufer_name = ?, rueckruf = ?, \
            eingang_at = ?, fassung = fassung + 1, bearbeitet_at = ?, bearbeitet_von_id = ? \
         WHERE einsatz_id = ? AND id = ? AND fassung = ?",
    )
    .bind(a.anliegen.as_str())
    .bind(notiz)
    .bind(anrufer_name)
    .bind(rueckruf)
    .bind(&a.eingang_at)
    .bind(&jetzt)
    .bind(benutzer_id)
    .bind(einsatz_id)
    .bind(id)
    .bind(alt.fassung)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert != 1 {
        // Unter der Schreibsperre der Transaktion nicht zu erreichen; der Schutz bleibt am Ort.
        return Err(AppError::Conflict(
            "Der Anruf wurde inzwischen geändert".into(),
        ));
    }
    Ok(Bearbeitet::Geaendert)
}

#[derive(sqlx::FromRow)]
struct FassungZeile {
    fassung: i64,
    anliegen: String,
    notiz: Option<String>,
    anrufer_name: Option<String>,
    rueckruf: Option<String>,
    eingang_at: String,
    ersetzt_at: String,
    ersetzt_von_id: i64,
    ersetzt_von_name: Option<String>,
}

/// Die abgelösten Fassungen eines Anrufs, älteste zuerst (LLH-2311). 404 für einen fremden Anruf.
pub async fn fassungen(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
) -> Result<Vec<InfotelefonFassungAnzeige>, AppError> {
    laden(pool, einsatz_id, id).await?;
    let zeilen: Vec<FassungZeile> = sqlx::query_as(
        "SELECT f.fassung, f.anliegen, f.notiz, f.anrufer_name, f.rueckruf, f.eingang_at, \
                f.ersetzt_at, f.ersetzt_von_id, b.anzeigename AS ersetzt_von_name \
         FROM infotelefon_anruf_fassung f LEFT JOIN benutzer b ON b.id = f.ersetzt_von_id \
         WHERE f.einsatz_id = ? AND f.anruf_id = ? ORDER BY f.fassung",
    )
    .bind(einsatz_id)
    .bind(id)
    .fetch_all(pool)
    .await?;
    zeilen
        .into_iter()
        .map(|z| {
            Ok(InfotelefonFassungAnzeige {
                fassung: z.fassung,
                anliegen: InfotelefonAnliegen::parse(&z.anliegen).ok_or_else(|| {
                    AppError::Internal(format!("Unbekanntes Anliegen: {}", z.anliegen))
                })?,
                notiz: z.notiz,
                anrufer_name: z.anrufer_name,
                rueckruf: z.rueckruf,
                eingang_at: z.eingang_at,
                ersetzt_at: z.ersetzt_at,
                ersetzt_von_id: z.ersetzt_von_id,
                ersetzt_von_name: z.ersetzt_von_name,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests;
