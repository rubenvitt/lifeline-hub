use super::{ExterneStelle, ExterneStelleArt, Fachrichtungen, KrankenhausAuswahl};
use crate::error::AppError;
use crate::write_retry;
use sqlx::{SqliteConnection, SqlitePool};

const COLUMNS: &str =
    "id, bezeichnung, art, rufnummer, funkrufname, aktiv, zustaendig, fachrichtungen, ort";

/// Sortierung nach design.md D2: Gruppen in der Reihenfolge von [`ExterneStelleArt::ALLE`], darin
/// die zuständige Leitstelle vorn, dann alphabetisch.
const ORDER_BY: &str = "ORDER BY CASE art \
        WHEN 'leitstelle' THEN 0 WHEN 'polizei' THEN 1 WHEN 'behoerde' THEN 2 \
        WHEN 'hilfsorganisation' THEN 3 WHEN 'krankenhaus' THEN 4 ELSE 5 END, \
     zustaendig DESC, bezeichnung COLLATE NOCASE, id";

/// Felder einer neuen Stelle, schon getrimmt und geprüft.
#[derive(Debug)]
pub struct NeueStelle<'a> {
    pub bezeichnung: &'a str,
    pub art: ExterneStelleArt,
    pub rufnummer: Option<&'a str>,
    pub funkrufname: Option<&'a str>,
    pub zustaendig: bool,
    /// Nur bei Art `krankenhaus`, sonst leer (422).
    pub fachrichtungen: Fachrichtungen,
    pub ort: Option<&'a str>,
}

/// Teil-Patch (Tri-State): äußere `Option` = „im Patch?“; bei `rufnummer`/`funkrufname`/`ort`
/// setzt `Some(None)` NULL, `fachrichtungen` ersetzt die Liste als Ganzes.
#[derive(Debug, Default)]
pub struct StellePatch<'a> {
    pub bezeichnung: Option<&'a str>,
    pub art: Option<ExterneStelleArt>,
    pub rufnummer: Option<Option<&'a str>>,
    pub funkrufname: Option<Option<&'a str>>,
    pub aktiv: Option<bool>,
    pub zustaendig: Option<bool>,
    pub fachrichtungen: Option<Fachrichtungen>,
    pub ort: Option<Option<&'a str>>,
}

fn map_bezeichnung_conflict<T>(e: AppError) -> Result<T, AppError> {
    if let AppError::Database(sqlx::Error::Database(db)) = &e {
        if db.is_unique_violation() && db.message().contains("bezeichnung") {
            return Err(AppError::Conflict(
                "Eine externe Stelle mit dieser Bezeichnung gibt es schon".into(),
            ));
        }
    }
    Err(e)
}

const NUR_LEITSTELLE: &str = "Zuständig kann nur eine Stelle der Art Leitstelle sein";
const NUR_AKTIV: &str = "Zuständig kann nur eine aktive Stelle sein";
const NUR_KRANKENHAUS: &str = "Fachrichtungen und Ort gibt es nur bei einem Krankenhaus";

/// Fachrichtungen und Ort nur bei Art `krankenhaus` (LLH-2551), geprüft am Zustand nach dem
/// Schreiben; der CHECK der Tabelle ist das Netz.
fn check_krankenhaus(
    art: ExterneStelleArt,
    fachrichtungen: &Fachrichtungen,
    ort: Option<&str>,
) -> Result<(), AppError> {
    if art != ExterneStelleArt::Krankenhaus && (!fachrichtungen.0.is_empty() || ort.is_some()) {
        return Err(AppError::UnprocessableEntity(NUR_KRANKENHAUS.into()));
    }
    Ok(())
}

/// Alle Stellen der Organisation, mit `nur_aktive` ohne die inaktiven; sortiert nach D2.
pub async fn list(
    pool: &SqlitePool,
    org_id: i64,
    nur_aktive: bool,
) -> Result<Vec<ExterneStelle>, AppError> {
    let filter = if nur_aktive { "AND aktiv = 1" } else { "" };
    sqlx::query_as::<_, ExterneStelle>(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM org_externe_stelle WHERE org_id = ? {filter} {ORDER_BY}"
    )))
    .bind(org_id)
    .fetch_all(pool)
    .await
    .map_err(Into::into)
}

/// Die aktiven Krankenhäuser der Organisation, nach Bezeichnung (LLH-2551): Vorschläge für das Ziel
/// eines Transports.
pub async fn list_krankenhaeuser(
    pool: &SqlitePool,
    org_id: i64,
) -> Result<Vec<KrankenhausAuswahl>, AppError> {
    sqlx::query_as::<_, KrankenhausAuswahl>(
        "SELECT id, bezeichnung, ort, fachrichtungen FROM org_externe_stelle \
         WHERE org_id = ? AND aktiv = 1 AND art = 'krankenhaus' \
         ORDER BY bezeichnung COLLATE NOCASE, id",
    )
    .bind(org_id)
    .fetch_all(pool)
    .await
    .map_err(Into::into)
}

/// Eine Stelle der Organisation, auch inaktiv; `NotFound` bei fremder oder unbekannter id.
pub async fn load(pool: &SqlitePool, org_id: i64, id: i64) -> Result<ExterneStelle, AppError> {
    let mut conn = pool.acquire().await?;
    load_conn(&mut conn, org_id, id).await
}

pub(super) async fn load_conn(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
) -> Result<ExterneStelle, AppError> {
    sqlx::query_as::<_, ExterneStelle>(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM org_externe_stelle WHERE id = ? AND org_id = ?"
    )))
    .bind(id)
    .bind(org_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Nimmt allen übrigen Stellen der Organisation die Markierung „zuständig“.
async fn clear_zustaendig(
    conn: &mut SqliteConnection,
    org_id: i64,
    ausser: Option<i64>,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE org_externe_stelle SET zustaendig = 0, aktualisiert_at = datetime('now') \
         WHERE org_id = ?1 AND zustaendig = 1 AND (?2 IS NULL OR id <> ?2)",
    )
    .bind(org_id)
    .bind(ausser)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Legt eine Stelle an (aktiv). Mit `zustaendig` nur bei Art Leitstelle (sonst 422); die bisherige
/// Markierung entfällt in derselben Transaktion. Doppelte Bezeichnung → `Conflict`.
pub async fn create(
    pool: &SqlitePool,
    org_id: i64,
    daten: NeueStelle<'_>,
) -> Result<ExterneStelle, AppError> {
    if daten.zustaendig && daten.art != ExterneStelleArt::Leitstelle {
        return Err(AppError::UnprocessableEntity(NUR_LEITSTELLE.into()));
    }
    check_krankenhaus(daten.art, &daten.fachrichtungen, daten.ort)?;
    let fachrichtungen = daten.fachrichtungen.als_spalte();
    let ergebnis = write_retry!(pool, |conn| {
        if daten.zustaendig {
            clear_zustaendig(conn, org_id, None).await?;
        }
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO org_externe_stelle \
                (org_id, bezeichnung, art, rufnummer, funkrufname, zustaendig, fachrichtungen, ort) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        )
        .bind(org_id)
        .bind(daten.bezeichnung)
        .bind(daten.art.as_str())
        .bind(daten.rufnummer)
        .bind(daten.funkrufname)
        .bind(daten.zustaendig)
        .bind(fachrichtungen.as_deref())
        .bind(daten.ort)
        .fetch_one(&mut *conn)
        .await?;
        load_conn(conn, org_id, id).await
    });
    ergebnis.or_else(map_bezeichnung_conflict)
}

/// Teil-Patch einer Stelle der Organisation (`NotFound` bei fremder oder unbekannter id).
///
/// Die Markierung „zuständig“ wird am Zustand NACH dem Patch geprüft (design.md D3): eine
/// zuständige Stelle muss aktiv und Leitstelle sein, sonst 422. `aktiv: false` nimmt die
/// Markierung mit; zusammen mit `zustaendig: true` ist es 422. Wird eine Stelle zuständig,
/// verliert die bisherige die Markierung in derselben Transaktion. Fachrichtungen und Ort gelten
/// nur, wenn die Stelle nach dem Patch ein Krankenhaus ist, sonst 422 (LLH-2551).
pub async fn update(
    pool: &SqlitePool,
    org_id: i64,
    id: i64,
    patch: StellePatch<'_>,
) -> Result<ExterneStelle, AppError> {
    let ergebnis = write_retry!(pool, |conn| {
        let bisher = load_conn(conn, org_id, id).await?;
        let aktiv = patch.aktiv.unwrap_or(bisher.aktiv);
        let art = patch.art.unwrap_or(bisher.art);
        if patch.zustaendig == Some(true) && !aktiv {
            return Err(AppError::UnprocessableEntity(NUR_AKTIV.into()));
        }
        let zustaendig = aktiv && patch.zustaendig.unwrap_or(bisher.zustaendig);
        if zustaendig && art != ExterneStelleArt::Leitstelle {
            return Err(AppError::UnprocessableEntity(NUR_LEITSTELLE.into()));
        }
        let fachrichtungen = patch
            .fachrichtungen
            .clone()
            .unwrap_or_else(|| bisher.fachrichtungen.clone());
        let ort = match patch.ort {
            Some(neu) => neu.map(str::to_string),
            None => bisher.ort.clone(),
        };
        check_krankenhaus(art, &fachrichtungen, ort.as_deref())?;
        if zustaendig && !bisher.zustaendig {
            clear_zustaendig(conn, org_id, Some(id)).await?;
        }
        // Flag/Wert-Paare wie in `etb_baustein::repo::patche`: ein nicht gesendetes Feld bleibt,
        // `Some(None)` leert. Nummerierte Parameter gegen still vertauschte Nachbarn.
        sqlx::query(
            "UPDATE org_externe_stelle SET \
                bezeichnung = CASE WHEN ?1 IS NULL THEN bezeichnung ELSE ?2 END, \
                art = ?3, \
                rufnummer = CASE WHEN ?4 IS NULL THEN rufnummer ELSE ?5 END, \
                funkrufname = CASE WHEN ?6 IS NULL THEN funkrufname ELSE ?7 END, \
                aktiv = ?8, \
                zustaendig = ?9, \
                fachrichtungen = ?12, \
                ort = ?13, \
                aktualisiert_at = datetime('now') \
             WHERE id = ?10 AND org_id = ?11",
        )
        .bind(patch.bezeichnung.map(|_| 1_i64))
        .bind(patch.bezeichnung)
        .bind(art.as_str())
        .bind(patch.rufnummer.map(|_| 1_i64))
        .bind(patch.rufnummer.and_then(|v| v))
        .bind(patch.funkrufname.map(|_| 1_i64))
        .bind(patch.funkrufname.and_then(|v| v))
        .bind(aktiv)
        .bind(zustaendig)
        .bind(id)
        .bind(org_id)
        .bind(fachrichtungen.als_spalte())
        .bind(ort)
        .execute(&mut *conn)
        .await?;
        load_conn(conn, org_id, id).await
    });
    ergebnis.or_else(map_bezeichnung_conflict)
}
