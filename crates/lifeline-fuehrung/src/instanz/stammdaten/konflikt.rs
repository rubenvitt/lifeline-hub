//! Gleichnamige Konten an der meldenden Seite (LLH-2489, ADR-0185).
//!
//! Ein Konto vom Hub, dessen Benutzername hier schon vergeben ist, legt die Übernahme nicht an
//! ([`super::uebernehmen`]). Statt eines bloßen Hinweises merkt sie den Konflikt mit den Angaben
//! vom Hub. An der Kopplung entscheidet der Admin bewusst, nie still:
//!
//! - [`verknuepfen`]: dieselbe Person. Das lokale Konto bekommt die Herkunft des Hub-Kontos und
//!   behält seine ID, also Mitgliedschaften, Einträge und Passkeys. Name, Rollen, Passwort und
//!   zweiter Faktor kommen danach vom Hub, wie bei einem neu angelegten Konto vom Hub; seine
//!   Sitzungen enden.
//! - [`umbenennen`]: eine andere Person. Das lokale Konto bekommt einen neuen Benutzernamen, das
//!   Konto vom Hub kommt mit dem nächsten Abgleich als eigenes an.
//!
//! Beides gilt nur für ein Konto „nur hier“ der Org des Admins; ein Konto einer anderen Org oder
//! eines vom Hub bleibt ohne Ausweg an der Kopplung stehen. Danach gleicht die Org ihre Stammdaten
//! neu ab (die Route ruft `repo::reset_stammdaten`), und der Konflikt ist geräumt.

use super::herkunft;
use super::{StammdatenArt, StammdatenLieferung};
use crate::auth::PASSWORT_HASH_KEIN_LOKALES;
use crate::error::AppError;
use serde::Serialize;
use serde_json::Value;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// Warum ein Konflikt keinen Ausweg an der Kopplung hat.
pub const ANDERE_ORG: &str = "Gehört zu einer anderen Organisation";
/// Das gleichnamige Konto kommt selbst schon vom Hub (etwa am Hub gelöscht und neu angelegt).
pub const VOM_HUB: &str = "Kommt schon vom Hub";
/// Antwort, wenn der Admin sein eigenes Konto verknüpfen will: seine Sitzung endete, und ohne
/// verteiltes Passwort sperrte er sich aus.
pub const EIGENES_KONTO: &str = "Das eigene Konto verknüpft ein anderer Admin.";

/// Merkt den Konflikt eines gelieferten Kontos (ersetzt einen früheren derselben Zeile).
pub async fn merken(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    l: &StammdatenLieferung,
    daten: &Value,
    lokales_konto_id: i64,
) -> Result<(), AppError> {
    let text = |feld: &str| daten[feld].as_str().unwrap_or_default().to_string();
    sqlx::query(
        "INSERT INTO stammdaten_konto_konflikt (kopplung_org_id, fremder_schluessel, benutzername, \
         anzeigename, system_rolle, org_rolle, ursprung, lokales_konto_id) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT (kopplung_org_id, fremder_schluessel) DO UPDATE SET \
           benutzername = excluded.benutzername, anzeigename = excluded.anzeigename, \
           system_rolle = excluded.system_rolle, org_rolle = excluded.org_rolle, \
           ursprung = excluded.ursprung, lokales_konto_id = excluded.lokales_konto_id",
    )
    .bind(kopplung_org_id)
    .bind(&l.schluessel)
    .bind(text("benutzername"))
    .bind(crate::auth::truncate_anzeigename(&text("anzeigename")))
    .bind(text("system_rolle"))
    .bind(text("org_rolle"))
    .bind(herkunft::ursprung_gueltig(l.ursprung.as_deref()))
    .bind(lokales_konto_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Räumt den Konflikt einer Zeile, etwa weil der Hub das Konto gelöscht hat.
pub async fn delete(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    fremd: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "DELETE FROM stammdaten_konto_konflikt WHERE kopplung_org_id = ? AND fremder_schluessel = ?",
    )
    .bind(kopplung_org_id)
    .bind(fremd)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Räumt alle Konflikte einer Org-Zuordnung („Erneut abgleichen“, Widerruf).
pub async fn delete_fuer_zuordnung(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM stammdaten_konto_konflikt WHERE kopplung_org_id = ?")
        .bind(kopplung_org_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Das gleichnamige Konto hier, wie die Kopplung es zeigt.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct KontoKonfliktLokal {
    pub id: i64,
    pub anzeigename: String,
    pub system_rolle: String,
    pub org_rolle: String,
    pub aktiv: bool,
}

/// Ein Konto vom Hub, das wegen eines gleichnamigen Kontos hier nicht ankam (LLH-2489).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct KontoKonfliktAnzeige {
    /// Schlüssel des Kontos am Hub; nennt der Admin beim Verknüpfen und Umbenennen.
    pub schluessel: String,
    pub benutzername: String,
    /// Angaben vom Hub.
    pub anzeigename: String,
    pub system_rolle: String,
    pub org_rolle: String,
    /// Das Konto hier; fehlt bei einem Konto einer anderen Org.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lokal: Option<KontoKonfliktLokal>,
    /// Warum es keinen Ausweg an der Kopplung gibt; fehlt, wenn Verknüpfen und Umbenennen gehen.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sperre: Option<String>,
}

#[derive(sqlx::FromRow)]
struct KonfliktZeile {
    fremder_schluessel: String,
    benutzername: String,
    anzeigename: String,
    system_rolle: String,
    org_rolle: String,
    ursprung: Option<String>,
    lokales_konto_id: i64,
}

#[derive(sqlx::FromRow)]
struct LokalZeile {
    org_id: i64,
    benutzername: String,
    anzeigename: String,
    system_rolle: String,
    org_rolle: String,
    aktiv: bool,
}

async fn lokal_laden(conn: &mut SqliteConnection, id: i64) -> Result<Option<LokalZeile>, AppError> {
    Ok(sqlx::query_as(
        "SELECT org_id, benutzername, anzeigename, system_rolle, org_rolle, aktiv \
         FROM benutzer WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?)
}

async fn ist_vom_hub(conn: &mut SqliteConnection, id: i64) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM stammdaten_herkunft WHERE art = ? \
           AND lokaler_schluessel = CAST(? AS TEXT))",
    )
    .bind(StammdatenArt::Konto.as_str())
    .bind(id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Warum das lokale Konto keinen Ausweg hat, aus Sicht eines Admins der Org `org_id`.
async fn sperre_fuer(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    lokal: &LokalZeile,
) -> Result<Option<&'static str>, AppError> {
    if lokal.org_id != org_id {
        return Ok(Some(ANDERE_ORG));
    }
    if ist_vom_hub(conn, id).await? {
        return Ok(Some(VOM_HUB));
    }
    Ok(None)
}

/// Die Konflikte einer Org-Zuordnung für die Kopplung, nach Benutzername.
pub async fn list_anzeige(
    pool: &SqlitePool,
    kopplung_org_id: i64,
    org_id: i64,
) -> Result<Vec<KontoKonfliktAnzeige>, AppError> {
    let mut conn = pool.acquire().await?;
    let zeilen: Vec<KonfliktZeile> = sqlx::query_as(
        "SELECT fremder_schluessel, benutzername, anzeigename, system_rolle, org_rolle, ursprung, \
         lokales_konto_id FROM stammdaten_konto_konflikt WHERE kopplung_org_id = ? \
         ORDER BY benutzername COLLATE NOCASE, fremder_schluessel",
    )
    .bind(kopplung_org_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut aus = Vec::with_capacity(zeilen.len());
    for z in zeilen {
        let Some(lokal) = lokal_laden(&mut conn, z.lokales_konto_id).await? else {
            continue;
        };
        let sperre = sperre_fuer(&mut conn, org_id, z.lokales_konto_id, &lokal).await?;
        aus.push(KontoKonfliktAnzeige {
            schluessel: z.fremder_schluessel,
            benutzername: z.benutzername,
            anzeigename: z.anzeigename,
            system_rolle: z.system_rolle,
            org_rolle: z.org_rolle,
            lokal: (lokal.org_id == org_id).then(|| KontoKonfliktLokal {
                id: z.lokales_konto_id,
                anzeigename: lokal.anzeigename,
                system_rolle: lokal.system_rolle,
                org_rolle: lokal.org_rolle,
                aktiv: lokal.aktiv,
            }),
            sperre: sperre.map(str::to_string),
        });
    }
    Ok(aus)
}

/// Lädt einen Konflikt samt lokalem Konto und prüft, dass der Admin der Org `org_id` ihn lösen
/// darf: 404 ohne Konflikt, 422 mit Sperre, 409 wenn das Konto inzwischen anders heißt.
async fn loesbar(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    org_id: i64,
    fremd: &str,
) -> Result<(KonfliktZeile, LokalZeile), AppError> {
    let z: KonfliktZeile = sqlx::query_as(
        "SELECT fremder_schluessel, benutzername, anzeigename, system_rolle, org_rolle, ursprung, \
         lokales_konto_id FROM stammdaten_konto_konflikt \
         WHERE kopplung_org_id = ? AND fremder_schluessel = ?",
    )
    .bind(kopplung_org_id)
    .bind(fremd)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    // Schon angekommen (der nächste Abgleich räumt die Zeile): kein Ausweg mehr nötig.
    if herkunft::find_lokal(conn, kopplung_org_id, StammdatenArt::Konto, fremd)
        .await?
        .is_some()
    {
        return Err(AppError::Conflict(format!(
            "Konto „{}“ kommt schon vom Hub.",
            z.benutzername
        )));
    }
    let lokal = lokal_laden(conn, z.lokales_konto_id)
        .await?
        .ok_or(AppError::NotFound)?;
    if let Some(sperre) = sperre_fuer(conn, org_id, z.lokales_konto_id, &lokal).await? {
        return Err(AppError::UnprocessableEntity(format!("{sperre}.")));
    }
    // Wie der Index `benutzername COLLATE NOCASE`: nur ASCII ohne Groß-/Kleinschreibung.
    if !lokal.benutzername.eq_ignore_ascii_case(&z.benutzername) {
        return Err(AppError::Conflict(format!(
            "Konto „{}“ heißt hier inzwischen „{}“.",
            z.benutzername, lokal.benutzername
        )));
    }
    Ok((z, lokal))
}

/// Ergebnis eines Auswegs, für Spur und Sitzungsende.
#[derive(Debug)]
pub struct Geloest {
    pub konto_id: i64,
    /// Benutzername des lokalen Kontos vor der Aktion.
    pub benutzername: String,
    /// Beendete Sitzungen (nur beim Verknüpfen).
    pub sitzungen: Vec<String>,
}

/// Verknüpft das lokale Konto mit dem Konto vom Hub (dieselbe Person). Das eigene Konto des
/// handelnden Admins nicht (422): Er bliebe ohne Sitzung und womöglich ohne Passwort hier.
/// Läuft in der Transaktion des Aufrufers.
pub async fn verknuepfen(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    org_id: i64,
    fremd: &str,
    admin_id: i64,
) -> Result<Geloest, AppError> {
    let (z, lokal) = loesbar(conn, kopplung_org_id, org_id, fremd).await?;
    if z.lokales_konto_id == admin_id {
        return Err(AppError::UnprocessableEntity(EIGENES_KONTO.into()));
    }
    // Wie ein neues Konto vom Hub: Passwort und zweiter Faktor kommen mit dem Abgleich, ohne
    // verteilte Geheimnisse gilt hier keines (Einmalpasswort). Vor der Herkunft, solange die
    // Zeile noch der Instanz gehört.
    sqlx::query(
        "UPDATE benutzer SET passwort_hash = ?, totp_secret = NULL, totp_aktiviert = 0, \
         passwort_wechsel_pflicht = 0 WHERE id = ?",
    )
    .bind(PASSWORT_HASH_KEIN_LOKALES)
    .bind(z.lokales_konto_id)
    .execute(&mut *conn)
    .await?;
    herkunft::save(
        conn,
        kopplung_org_id,
        org_id,
        StammdatenArt::Konto,
        &z.fremder_schluessel,
        &z.lokales_konto_id.to_string(),
        z.ursprung.as_deref(),
    )
    .await?;
    // Das Merkmal des Geheimnisses gilt als nie geliefert, damit der Abgleich es übernimmt.
    herkunft::save_merkmal(conn, kopplung_org_id, &z.fremder_schluessel, None).await?;
    let sitzungen = crate::auth::session::alle_loeschen(conn, z.lokales_konto_id).await?;
    delete(conn, kopplung_org_id, fremd).await?;
    Ok(Geloest {
        konto_id: z.lokales_konto_id,
        benutzername: lokal.benutzername,
        sitzungen,
    })
}

/// Benennt das lokale Konto um (eine andere Person); das Konto vom Hub kommt mit dem nächsten
/// Abgleich. 409, wenn der neue Name vergeben ist. Läuft in der Transaktion des Aufrufers.
pub async fn umbenennen(
    conn: &mut SqliteConnection,
    kopplung_org_id: i64,
    org_id: i64,
    fremd: &str,
    neu: &str,
) -> Result<Geloest, AppError> {
    let (z, lokal) = loesbar(conn, kopplung_org_id, org_id, fremd).await?;
    let vergeben: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM benutzer WHERE benutzername = ? COLLATE NOCASE)",
    )
    .bind(neu)
    .fetch_one(&mut *conn)
    .await?;
    if vergeben {
        return Err(AppError::Conflict(format!(
            "Benutzername „{neu}“ ist schon vergeben."
        )));
    }
    sqlx::query("UPDATE benutzer SET benutzername = ? WHERE id = ?")
        .bind(neu)
        .bind(z.lokales_konto_id)
        .execute(&mut *conn)
        .await?;
    delete(conn, kopplung_org_id, fremd).await?;
    Ok(Geloest {
        konto_id: z.lokales_konto_id,
        benutzername: lokal.benutzername,
        sitzungen: Vec::new(),
    })
}
