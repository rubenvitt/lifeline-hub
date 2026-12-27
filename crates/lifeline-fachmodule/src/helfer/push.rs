//! Push-Anmeldung der iOS-Helfer-App (Spec
//! `docs/superpowers/specs/2026-11-25-c19brpvf-helfer-pager-design.md`, ADR-0111, ADR-0176). Zwei
//! Halter, je höchstens eine Anmeldung: eine Helfer-Kopplung (Aufträge, `helfer_push_anmeldung`),
//! mit der Kopplung gelöscht (`ON DELETE CASCADE`) und von jedem Endweg geräumt
//! ([`delete_registration`], [`delete_ended`]), und ein freigeschaltetes Helfergerät (Alarme,
//! `helfer_geraet_push`), das sie bis zu Sperre oder Entfernen behält. Kein Verweis auf Benutzer
//! oder Sitzung.

use crate::error::AppError;
use crate::ios_push::relais::Umgebung;
use sqlx::{SqliteConnection, SqlitePool};

/// Eine Push-Anmeldung, wie die App sie schickt (`PUT /api/devices/me/push`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HelferPushAnmeldung {
    pub kopplung_id: i64,
    /// Kennung der Anmeldung (AAD der Verschlüsselung, ADR-0090).
    pub kennung: String,
    pub token: String,
    pub umgebung: Umgebung,
    pub schluessel: [u8; 32],
    /// iOS erlaubt der App Critical Alerts (LLH-2158); nur dann geht ein Auftrag mit der
    /// Relais-Stufe `kritisch`.
    pub kritisch: bool,
}

/// Die Push-Anmeldung eines Helfergeräts für Alarme (`PUT /api/helper-devices/me/push`,
/// ADR-0176); Felder wie [`HelferPushAnmeldung`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HelferGeraetPush {
    pub geraet_id: i64,
    pub kennung: String,
    pub token: String,
    pub umgebung: Umgebung,
    pub schluessel: [u8; 32],
    pub kritisch: bool,
}

/// Was Speicher und Versand (`ios_push::helfer`) von einer Anmeldung brauchen, gleich wem sie
/// gehört.
pub trait HelferPush: Clone + Send + 'static {
    /// Tabelle und Spalte des Halters.
    const ORT: (&'static str, &'static str);
    /// Kopplung bzw. Gerät.
    fn halter(&self) -> i64;
    fn kennung(&self) -> &str;
    fn token(&self) -> &str;
    fn umgebung(&self) -> Umgebung;
    fn schluessel(&self) -> &[u8; 32];
    fn kritisch(&self) -> bool;
    fn aus_zeile(z: Zeile, schluessel: [u8; 32]) -> Self;
}

impl HelferPush for HelferPushAnmeldung {
    const ORT: (&'static str, &'static str) = ("helfer_push_anmeldung", "kopplung_id");
    fn halter(&self) -> i64 {
        self.kopplung_id
    }
    fn kennung(&self) -> &str {
        &self.kennung
    }
    fn token(&self) -> &str {
        &self.token
    }
    fn umgebung(&self) -> Umgebung {
        self.umgebung
    }
    fn schluessel(&self) -> &[u8; 32] {
        &self.schluessel
    }
    fn kritisch(&self) -> bool {
        self.kritisch
    }
    fn aus_zeile(z: Zeile, schluessel: [u8; 32]) -> Self {
        Self {
            kopplung_id: z.halter,
            umgebung: z.umgebung(),
            kennung: z.kennung,
            token: z.token,
            schluessel,
            kritisch: z.kritisch,
        }
    }
}

impl HelferPush for HelferGeraetPush {
    const ORT: (&'static str, &'static str) = ("helfer_geraet_push", "geraet_id");
    fn halter(&self) -> i64 {
        self.geraet_id
    }
    fn kennung(&self) -> &str {
        &self.kennung
    }
    fn token(&self) -> &str {
        &self.token
    }
    fn umgebung(&self) -> Umgebung {
        self.umgebung
    }
    fn schluessel(&self) -> &[u8; 32] {
        &self.schluessel
    }
    fn kritisch(&self) -> bool {
        self.kritisch
    }
    fn aus_zeile(z: Zeile, schluessel: [u8; 32]) -> Self {
        Self {
            geraet_id: z.halter,
            umgebung: z.umgebung(),
            kennung: z.kennung,
            token: z.token,
            schluessel,
            kritisch: z.kritisch,
        }
    }
}

fn umgebung_text(u: Umgebung) -> &'static str {
    match u {
        Umgebung::Sandbox => "sandbox",
        Umgebung::Production => "production",
    }
}

/// Legt die Anmeldung des Halters an oder ersetzt sie.
async fn speichern<A: HelferPush>(pool: &SqlitePool, a: &A) -> Result<(), AppError> {
    let (tabelle, spalte) = A::ORT;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO {tabelle} \
           ({spalte}, kennung, token, umgebung, schluessel, kritisch, angelegt_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT ({spalte}) DO UPDATE SET kennung = excluded.kennung, \
           token = excluded.token, umgebung = excluded.umgebung, \
           schluessel = excluded.schluessel, kritisch = excluded.kritisch, \
           angelegt_at = excluded.angelegt_at"
    )))
    .bind(a.halter())
    .bind(a.kennung())
    .bind(a.token())
    .bind(umgebung_text(a.umgebung()))
    .bind(a.schluessel().as_slice())
    .bind(a.kritisch())
    .bind(crate::zeit::jetzt())
    .execute(pool)
    .await?;
    Ok(())
}

/// Löscht die Anmeldung des Halters; mit `token` nur, wenn sie noch dieses Token trägt.
async fn loeschen<A: HelferPush>(
    conn: &mut SqliteConnection,
    halter: i64,
    token: Option<&str>,
) -> Result<(), AppError> {
    let (tabelle, spalte) = A::ORT;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM {tabelle} WHERE {spalte} = ?1 AND (?2 IS NULL OR token = ?2)"
    )))
    .bind(halter)
    .bind(token)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Eine gespeicherte Anmeldung, der Halter als `halter`.
#[derive(sqlx::FromRow)]
pub struct Zeile {
    halter: i64,
    kennung: String,
    token: String,
    umgebung: String,
    schluessel: Vec<u8>,
    kritisch: bool,
}

impl Zeile {
    fn umgebung(&self) -> Umgebung {
        match self.umgebung.as_str() {
            "production" => Umgebung::Production,
            _ => Umgebung::Sandbox,
        }
    }
}

/// Die Anmeldungen der Halter `ids`; eine Zeile mit kaputtem Schlüssel fällt weg.
async fn laden<A: HelferPush>(pool: &SqlitePool, ids: &[i64]) -> Result<Vec<A>, AppError> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let (tabelle, spalte) = A::ORT;
    let ids = serde_json::to_string(ids).map_err(|e| AppError::Internal(e.to_string()))?;
    let zeilen: Vec<Zeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {spalte} AS halter, kennung, token, umgebung, schluessel, kritisch \
         FROM {tabelle} WHERE {spalte} IN (SELECT value FROM json_each(?)) ORDER BY {spalte}"
    )))
    .bind(ids)
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .filter_map(|mut z| {
            let schluessel = std::mem::take(&mut z.schluessel).try_into().ok()?;
            Some(A::aus_zeile(z, schluessel))
        })
        .collect())
}

/// Legt die Anmeldung der Kopplung an oder ersetzt sie.
pub async fn save_registration(pool: &SqlitePool, a: &HelferPushAnmeldung) -> Result<(), AppError> {
    speichern(pool, a).await
}

/// Löscht die Anmeldung der Kopplung (Abmelden, Token ungültig, Ende der Kopplung).
pub async fn delete_registration(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<(), AppError> {
    loeschen::<HelferPushAnmeldung>(conn, kopplung_id, None).await
}

/// Die Anmeldungen der Kopplungen `kopplung_ids`; eine Zeile mit kaputtem Schlüssel fällt weg.
pub async fn load_registrations(
    pool: &SqlitePool,
    kopplung_ids: &[i64],
) -> Result<Vec<HelferPushAnmeldung>, AppError> {
    laden(pool, kopplung_ids).await
}

/// Löscht die Anmeldung nur, wenn sie noch dieses Token trägt: das Relais meldete es ungültig, die
/// App kann inzwischen ein neues angemeldet haben. Für beide Halter.
pub async fn delete_with_token<A: HelferPush>(
    conn: &mut SqliteConnection,
    halter: i64,
    token: &str,
) -> Result<(), AppError> {
    loeschen::<A>(conn, halter, Some(token)).await
}

/// Legt die Anmeldung des Geräts an oder ersetzt sie (ADR-0176).
pub async fn save_device_registration(
    pool: &SqlitePool,
    a: &HelferGeraetPush,
) -> Result<(), AppError> {
    speichern(pool, a).await
}

/// Löscht die Anmeldung des Geräts (Abmelden, Sperre).
pub async fn delete_device_registration(
    conn: &mut SqliteConnection,
    geraet_id: i64,
) -> Result<(), AppError> {
    loeschen::<HelferGeraetPush>(conn, geraet_id, None).await
}

/// Die Anmeldungen der Geräte `geraet_ids`; eine Zeile mit kaputtem Schlüssel fällt weg.
pub async fn load_device_registrations(
    pool: &SqlitePool,
    geraet_ids: &[i64],
) -> Result<Vec<HelferGeraetPush>, AppError> {
    laden(pool, geraet_ids).await
}

/// Räumt Anmeldungen beendeter Kopplungen: widerrufen, abgelaufen, abgelehnt, oder ihr Einsatz ist
/// nicht mehr aktiv oder gelöscht. Liefert die Zahl der gelöschten Zeilen.
pub async fn delete_ended(conn: &mut SqliteConnection) -> Result<u64, AppError> {
    let r = sqlx::query(
        "DELETE FROM helfer_push_anmeldung WHERE kopplung_id IN ( \
           SELECT gk.id FROM geraet_kopplung gk JOIN einsatz e ON e.id = gk.einsatz_id \
           WHERE gk.widerrufen_at IS NOT NULL OR gk.laeuft_ab_at <= datetime('now') \
              OR gk.helfer_zustand = 'abgelehnt' \
              OR e.status <> 'aktiv' OR e.geloescht_at IS NOT NULL)",
    )
    .execute(&mut *conn)
    .await?;
    Ok(r.rows_affected())
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn einsatz(pool: &SqlitePool) -> i64 {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Push') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap()
    }

    async fn kopplung(pool: &SqlitePool, einsatz: i64, name: &str) -> i64 {
        let benutzer: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, \
               system_rolle, org_rolle) VALUES (1, ?, ?, '', 'keiner', 'keine') RETURNING id",
        )
        .bind(name)
        .bind(format!("geraet-{name}"))
        .fetch_one(pool)
        .await
        .unwrap();
        sqlx::query_scalar(
            "INSERT INTO geraet_kopplung (einsatz_id, benutzer_id, ansicht, bezeichnung, \
               erstellt_von, laeuft_ab_at, helfer_zustand) \
             VALUES (?, ?, 'helfer', ?, ?, datetime('now', '+1 hour'), 'aktiv') RETURNING id",
        )
        .bind(einsatz)
        .bind(benutzer)
        .bind(name)
        .bind(benutzer)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    fn anmeldung(kopplung_id: i64, token: &str) -> HelferPushAnmeldung {
        HelferPushAnmeldung {
            kopplung_id,
            kennung: format!("k-{token}"),
            token: token.into(),
            umgebung: Umgebung::Sandbox,
            schluessel: [7; 32],
            kritisch: false,
        }
    }

    #[tokio::test]
    async fn speichern_ersetzt_die_anmeldung_der_kopplung() {
        let pool = crate::db::test_pool().await;
        let e = einsatz(&pool).await;
        let k = kopplung(&pool, e, "a").await;
        save_registration(&pool, &anmeldung(k, "aa")).await.unwrap();
        save_registration(&pool, &anmeldung(k, "bb")).await.unwrap();
        let a = load_registrations(&pool, &[k]).await.unwrap();
        assert_eq!(a, vec![anmeldung(k, "bb")]);
    }

    #[tokio::test]
    async fn kritisch_kommt_mit_der_anmeldung_und_geht_mit_der_naechsten() {
        let pool = crate::db::test_pool().await;
        let e = einsatz(&pool).await;
        let k = kopplung(&pool, e, "a").await;
        let kritisch = HelferPushAnmeldung {
            kritisch: true,
            ..anmeldung(k, "aa")
        };
        save_registration(&pool, &kritisch).await.unwrap();
        assert_eq!(
            load_registrations(&pool, &[k]).await.unwrap(),
            vec![kritisch]
        );
        save_registration(&pool, &anmeldung(k, "aa")).await.unwrap();
        let a = load_registrations(&pool, &[k]).await.unwrap();
        assert!(
            !a[0].kritisch,
            "die nächste Anmeldung ohne Freigabe nimmt sie zurück"
        );
    }

    #[tokio::test]
    async fn delete_ended_raeumt_widerrufene_abgelaufene_und_beendete_einsaetze() {
        let pool = crate::db::test_pool().await;
        let e = einsatz(&pool).await;
        let aktiv = kopplung(&pool, e, "aktiv").await;
        let widerrufen = kopplung(&pool, e, "widerrufen").await;
        let abgelaufen = kopplung(&pool, e, "abgelaufen").await;
        let abgelehnt = kopplung(&pool, e, "abgelehnt").await;
        let e2 = einsatz(&pool).await;
        let beendet = kopplung(&pool, e2, "beendet").await;
        for (k, t) in [
            (aktiv, "a1"),
            (widerrufen, "a2"),
            (abgelaufen, "a3"),
            (abgelehnt, "a4"),
            (beendet, "a5"),
        ] {
            save_registration(&pool, &anmeldung(k, t)).await.unwrap();
        }
        let setze = |sql: &'static str, id: i64| {
            let pool = pool.clone();
            async move {
                sqlx::query(sql).bind(id).execute(&pool).await.unwrap();
            }
        };
        setze(
            "UPDATE geraet_kopplung SET widerrufen_at = datetime('now') WHERE id = ?",
            widerrufen,
        )
        .await;
        setze(
            "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
            abgelaufen,
        )
        .await;
        setze(
            "UPDATE geraet_kopplung SET helfer_zustand = 'abgelehnt' WHERE id = ?",
            abgelehnt,
        )
        .await;
        setze(
            "UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?",
            e2,
        )
        .await;
        let mut conn = pool.acquire().await.unwrap();
        assert_eq!(delete_ended(&mut conn).await.unwrap(), 4);
        drop(conn);
        let rest = load_registrations(&pool, &[aktiv, widerrufen, abgelaufen, abgelehnt, beendet])
            .await
            .unwrap();
        assert_eq!(rest, vec![anmeldung(aktiv, "a1")]);
    }

    #[tokio::test]
    async fn anmeldung_faellt_mit_der_kopplung() {
        let pool = crate::db::test_pool().await;
        let e = einsatz(&pool).await;
        let k = kopplung(&pool, e, "weg").await;
        save_registration(&pool, &anmeldung(k, "cc")).await.unwrap();
        sqlx::query("DELETE FROM geraet_kopplung WHERE id = ?")
            .bind(k)
            .execute(&pool)
            .await
            .unwrap();
        assert!(load_registrations(&pool, &[k]).await.unwrap().is_empty());
    }
}
