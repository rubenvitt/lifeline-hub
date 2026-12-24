//! Speicher der Android-Anmeldungen (`migrations/0480_android_push.sql`).

use crate::benachrichtigung::BenachrichtigungArt;
use crate::error::AppError;
use crate::web_push::repo::{stumm_bereinigt, Wahl};
use sha2::{Digest, Sha256};
use sqlx::types::Json;
use sqlx::{SqliteConnection, SqlitePool};

/// Eine Anmeldung, wie Stand und Strom sie brauchen. Ohne Geheimnis: der Server kennt nur dessen
/// Hash, und der steht in keiner Struktur, die ein Log erreicht.
#[derive(Debug, Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct Anmeldung {
    pub id: i64,
    pub kennung: String,
    pub benutzer_id: i64,
    pub inhalt: bool,
    pub stumm: Json<Vec<String>>,
}

impl Anmeldung {
    /// Ob `art` auf dem Gerät stumm ist; über einen Alarm entscheidet der Strom.
    pub fn ist_stumm(&self, art: BenachrichtigungArt) -> bool {
        self.stumm.iter().any(|a| a == art.as_str())
    }
}

/// SHA-256 des Geheimnisses als Hex; nur das steht in der Datenbank.
pub fn geheimnis_hash(geheimnis: &str) -> String {
    Sha256::digest(geheimnis.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn gleich(a: &str, b: &str) -> bool {
    a.len() == b.len() && openssl::memcmp::eq(a.as_bytes(), b.as_bytes())
}

/// Meldet ein Gerät für die Sitzung `token_hash` an. Dieselbe Kennung ersetzt die alte Anmeldung
/// (neue Wahl, neues Konto auf demselben Gerät). Gehört die Kennung einem anderen Konto, ersetzt
/// sie nur dasselbe Gerät: es beweist sich mit seinem Geheimnis (Vergleich in konstanter Zeit).
/// Sonst `UnprocessableEntity`, und nichts ändert sich.
pub async fn anmelden(
    pool: &SqlitePool,
    benutzer_id: i64,
    token_hash: &str,
    kennung: &str,
    geheimnis: &str,
    wahl: &Wahl,
) -> Result<(), AppError> {
    let stumm: Vec<&str> = stumm_bereinigt(&wahl.stumm)
        .iter()
        .map(BenachrichtigungArt::as_str)
        .collect();
    let hash = geheimnis_hash(geheimnis);
    let mut tx = pool.begin().await?;
    let vorhanden: Option<(i64, String)> = sqlx::query_as(
        "SELECT benutzer_id, geheimnis_hash FROM android_push_anmeldung WHERE kennung = ?",
    )
    .bind(kennung)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((konto, alter_hash)) = vorhanden {
        if konto != benutzer_id && !gleich(&alter_hash, &hash) {
            return Err(AppError::UnprocessableEntity(
                "Die Kennung gehört zu einem anderen Gerät.".into(),
            ));
        }
    }
    sqlx::query(
        "INSERT INTO android_push_anmeldung \
             (kennung, benutzer_id, session_token_hash, geheimnis_hash, inhalt, stumm) \
         VALUES (?, ?, ?, ?, ?, ?) \
         ON CONFLICT(kennung) DO UPDATE SET benutzer_id = excluded.benutzer_id, \
             session_token_hash = excluded.session_token_hash, \
             geheimnis_hash = excluded.geheimnis_hash, inhalt = excluded.inhalt, \
             stumm = excluded.stumm",
    )
    .bind(kennung)
    .bind(benutzer_id)
    .bind(token_hash)
    .bind(&hash)
    .bind(wahl.inhalt)
    .bind(Json(stumm))
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

/// Meldet die eigene Anmeldung ab (idempotent).
pub async fn abmelden(pool: &SqlitePool, benutzer_id: i64, kennung: &str) -> Result<(), AppError> {
    sqlx::query("DELETE FROM android_push_anmeldung WHERE benutzer_id = ? AND kennung = ?")
        .bind(benutzer_id)
        .bind(kennung)
        .execute(pool)
        .await?;
    Ok(())
}

/// Die Anmeldung zu Kennung und Geheimnis, wenn das Geheimnis stimmt und das Konto noch aktiv
/// ist; sonst `None` (unbekannt, falsches Geheimnis, deaktiviert, Gerätekonto).
pub async fn pruefen(
    pool: &SqlitePool,
    kennung: &str,
    geheimnis: &str,
) -> Result<Option<Anmeldung>, AppError> {
    let zeile: Option<(i64, String, i64, bool, Json<Vec<String>>, String)> = sqlx::query_as(
        "SELECT a.id, a.kennung, a.benutzer_id, a.inhalt, a.stumm, a.geheimnis_hash \
         FROM android_push_anmeldung a JOIN benutzer b ON b.id = a.benutzer_id \
         WHERE a.kennung = ? AND b.aktiv = 1 \
           AND NOT EXISTS (SELECT 1 FROM geraet_kopplung g WHERE g.benutzer_id = b.id)",
    )
    .bind(kennung)
    .fetch_optional(pool)
    .await?;
    Ok(
        zeile.and_then(|(id, kennung, benutzer_id, inhalt, stumm, hash)| {
            gleich(&hash, &geheimnis_hash(geheimnis)).then_some(Anmeldung {
                id,
                kennung,
                benutzer_id,
                inhalt,
                stumm,
            })
        }),
    )
}

/// Meldet ohne Sitzung ab, gegen das Geheimnis des Geräts. Eine unbekannte Kennung und ein
/// falsches Geheimnis ändern nichts; der Aufrufer antwortet in jedem Fall gleich.
pub async fn abmelden_mit_geheimnis(
    pool: &SqlitePool,
    kennung: &str,
    geheimnis: &str,
) -> Result<(), AppError> {
    let hash: Option<String> =
        sqlx::query_scalar("SELECT geheimnis_hash FROM android_push_anmeldung WHERE kennung = ?")
            .bind(kennung)
            .fetch_optional(pool)
            .await?;
    if hash.is_some_and(|h| gleich(&h, &geheimnis_hash(geheimnis))) {
        sqlx::query("DELETE FROM android_push_anmeldung WHERE kennung = ?")
            .bind(kennung)
            .execute(pool)
            .await?;
    }
    Ok(())
}

/// Die Anmeldung dieses Nutzers mit dieser Kennung.
pub async fn anmeldung(
    pool: &SqlitePool,
    benutzer_id: i64,
    kennung: &str,
) -> Result<Option<Anmeldung>, AppError> {
    Ok(sqlx::query_as::<_, Anmeldung>(
        "SELECT id, kennung, benutzer_id, inhalt, stumm \
         FROM android_push_anmeldung WHERE benutzer_id = ? AND kennung = ?",
    )
    .bind(benutzer_id)
    .bind(kennung)
    .fetch_optional(pool)
    .await?)
}

/// Ob die Anmeldung dieses Nutzers mit dieser Kennung an der Sitzung `token_hash` hängt.
pub async fn an_sitzung(
    pool: &SqlitePool,
    benutzer_id: i64,
    kennung: &str,
    token_hash: &str,
) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM android_push_anmeldung \
         WHERE benutzer_id = ? AND kennung = ? AND session_token_hash = ?)",
    )
    .bind(benutzer_id)
    .bind(kennung)
    .bind(token_hash)
    .fetch_one(pool)
    .await?)
}

/// Besteht die Anmeldung `id` noch mit demselben Geheimnis und aktivem Konto? Der Strom fragt
/// das im Takt und endet, sobald nicht.
pub async fn besteht(pool: &SqlitePool, id: i64, kennung: &str) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM android_push_anmeldung a \
         JOIN benutzer b ON b.id = a.benutzer_id \
         WHERE a.id = ? AND a.kennung = ? AND b.aktiv = 1)",
    )
    .bind(id)
    .bind(kennung)
    .fetch_one(pool)
    .await?)
}

/// Die aktuelle Wahl der Anmeldung `id` (Inhalt, stumme Arten); `None`, wenn sie fehlt.
pub async fn wahl(pool: &SqlitePool, id: i64) -> Result<Option<Anmeldung>, AppError> {
    Ok(sqlx::query_as::<_, Anmeldung>(
        "SELECT id, kennung, benutzer_id, inhalt, stumm FROM android_push_anmeldung WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?)
}

/// Löscht die Anmeldungen, die an diesen Sitzungen hängen (Logout, „Sitzungen beenden“).
pub async fn loeschen_fuer_sitzungen(
    conn: &mut SqliteConnection,
    token_hashes: &[String],
) -> Result<(), AppError> {
    if token_hashes.is_empty() {
        return Ok(());
    }
    let liste = serde_json::to_string(token_hashes).expect("Textliste serialisierbar");
    sqlx::query(
        "DELETE FROM android_push_anmeldung \
         WHERE session_token_hash IN (SELECT value FROM json_each(?))",
    )
    .bind(liste)
    .execute(conn)
    .await?;
    Ok(())
}

/// Löscht alle Anmeldungen eines Nutzers.
pub async fn loeschen_fuer_benutzer(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
) -> Result<(), AppError> {
    sqlx::query("DELETE FROM android_push_anmeldung WHERE benutzer_id = ?")
        .bind(benutzer_id)
        .execute(conn)
        .await?;
    Ok(())
}

/// Löscht alle Anmeldungen eines Nutzers außer denen an der Sitzung `behaltener_hash` („alle
/// anderen Sitzungen beenden“), wie bei iOS samt denen ohne Sitzung. `None` löscht alle.
pub async fn loeschen_fuer_benutzer_ausser(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    behaltener_hash: Option<&str>,
) -> Result<(), AppError> {
    sqlx::query(
        "DELETE FROM android_push_anmeldung \
         WHERE benutzer_id = ? AND (? IS NULL OR session_token_hash IS NOT ?)",
    )
    .bind(benutzer_id)
    .bind(behaltener_hash)
    .bind(behaltener_hash)
    .execute(conn)
    .await?;
    Ok(())
}
