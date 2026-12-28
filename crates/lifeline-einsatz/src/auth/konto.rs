//! Schreibwege eines Benutzerkontos auf einer offenen Verbindung (`…_tx`), geteilt zwischen der
//! Benutzerverwaltung (`routes::benutzer`) und dem Demo-Import mit Übungskonten (LLH-2316,
//! ADR-0164). Wächter (letzter Admin, letzte Einsatzleitung) und Admin-Spur bleiben beim
//! Aufrufer; hier steht nur, was jeder Weg gleich schreiben muss.

use sqlx::SqliteConnection;

use crate::auth::{session, OrgRolle, SystemRolle};
use crate::error::AppError;

/// Ein neues Konto. Der Hash entsteht vorher, außerhalb der Transaktion (`hash_gedrosselt`).
pub struct NeuesKonto<'a> {
    pub org_id: i64,
    pub anzeigename: &'a str,
    /// Schon normalisiert (`auth::benutzername::normalisiere`).
    pub benutzername: &'a str,
    pub passwort_hash: &'a str,
    pub system_rolle: SystemRolle,
    pub org_rolle: OrgRolle,
}

/// Legt das Konto mit Änderungszwang beim ersten Anmelden an und liefert seine ID. Ein
/// vergebener Name (auch in anderer Schreibung, Migration 0151) ist ein `Conflict`.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    neu: &NeuesKonto<'_>,
) -> Result<i64, AppError> {
    let ergebnis = sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, \
                               passwort_wechsel_pflicht) \
         VALUES (?, ?, ?, ?, ?, ?, 1)",
    )
    .bind(neu.org_id)
    .bind(neu.anzeigename)
    .bind(neu.benutzername)
    .bind(neu.passwort_hash)
    .bind(neu.system_rolle.as_str())
    .bind(neu.org_rolle.as_str())
    .execute(&mut *conn)
    .await;
    if let Err(sqlx::Error::Database(db_err)) = &ergebnis {
        if db_err.is_unique_violation() {
            return Err(AppError::Conflict(
                "Benutzername ist bereits vergeben".into(),
            ));
        }
    }
    Ok(ergebnis?.last_insert_rowid())
}

/// Was beim Deaktivieren mitging; die Aufrufer melden es nach dem Commit (Live, Spur).
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct KontoDeaktiviert {
    /// Beendete Sitzungen (`live.melde_sitzung_ende`).
    pub sitzungen: Vec<String>,
    /// Fingerabdrücke widerrufener Unterschriftsschlüssel (Spur, LLH-1490).
    pub widerrufene_schluessel: Vec<String>,
}

/// Deaktiviert das Konto: `aktiv = 0`, Sitzungen und iOS-Anmeldungen enden (LLH-2040),
/// Unterschriftsschlüssel werden widerrufen (LLH-1490).
pub async fn deaktivieren_tx(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<KontoDeaktiviert, AppError> {
    sqlx::query("UPDATE benutzer SET aktiv = 0 WHERE id = ?")
        .bind(benutzer_id)
        .execute(&mut *conn)
        .await?;
    let sitzungen = session::konto_deaktiviert(&mut *conn, benutzer_id).await?;
    let widerrufene_schluessel = crate::auth::unterschrift::repo::alle_des_benutzers_widerrufen(
        &mut *conn,
        benutzer_id,
        jetzt,
    )
    .await?;
    Ok(KontoDeaktiviert {
        sitzungen,
        widerrufene_schluessel,
    })
}

/// Nimmt ein Konto mit neuem Einmalpasswort wieder in Betrieb: aktiv, neuer Hash,
/// Änderungszwang, alle Sitzungen enden. Liefert die beendeten Sitzungen.
pub(crate) async fn reaktivieren_tx(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    passwort_hash: &str,
) -> Result<Vec<String>, AppError> {
    sqlx::query(
        "UPDATE benutzer SET aktiv = 1, passwort_hash = ?, passwort_wechsel_pflicht = 1 WHERE id = ?",
    )
    .bind(passwort_hash)
    .bind(benutzer_id)
    .execute(&mut *conn)
    .await?;
    session::alle_loeschen(&mut *conn, benutzer_id).await
}

/// Konto zu einem Namen, ohne Rücksicht auf die Schreibung (wie der Index aus Migration 0151):
/// `(id, org_id)`.
pub(crate) async fn nach_namen_tx(
    conn: &mut SqliteConnection,
    benutzername: &str,
) -> Result<Option<(i64, i64)>, AppError> {
    Ok(
        sqlx::query_as("SELECT id, org_id FROM benutzer WHERE benutzername = ? COLLATE NOCASE")
            .bind(benutzername)
            .fetch_optional(&mut *conn)
            .await?,
    )
}

/// Das Zielkonto einer Admin-Route unter `/api/users/{id}…`: eine Person der Organisation des
/// Admins (LFH-1123). Ein Konto einer fremden Organisation ist 404 wie ein unbekanntes, sonst
/// sähe und änderte der Admin einer Org die Konten aller anderen. Ein Gerätekonto (LFH-892)
/// verwaltet die Einsatzleitung über seine Kopplung, nicht der Admin: auch 404. Ebenso ein
/// Stellvertreter eines Spiegels oder ein Platzhalter eines eingespielten Archivs
/// (`spiegel::OHNE_STELLVERTRETER`): sie sind keine Personen dieser Instanz. Geteilt mit den
/// Sitzungsrouten (`routes::sitzung`, LFH-1092).
pub async fn ziel_laden(
    pool: &sqlx::SqlitePool,
    admin: &crate::auth::Benutzer,
    id: i64,
) -> Result<crate::auth::Benutzer, AppError> {
    let ziel = sqlx::query_as::<_, crate::auth::Benutzer>(
        sqlx::AssertSqlSafe(format!(
            "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, aktiv, erstellt_at, neue_oberflaeche \
             FROM benutzer b WHERE id = ? AND org_id = ? AND {}",
            crate::instanz::spiegel::OHNE_STELLVERTRETER
        )),
    )
    .bind(id)
    .bind(admin.org_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)?;
    if crate::geraet::repo::ist_geraetekonto(pool, id).await? {
        return Err(AppError::NotFound);
    }
    Ok(ziel)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::provider::Anmeldeweg;

    async fn org(pool: &sqlx::SqlitePool) {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Org 1')")
            .execute(pool)
            .await
            .unwrap();
    }

    fn neu<'a>(name: &'a str) -> NeuesKonto<'a> {
        NeuesKonto {
            org_id: 1,
            anzeigename: "Übung",
            benutzername: name,
            passwort_hash: "hash",
            system_rolle: SystemRolle::Keiner,
            org_rolle: OrgRolle::Keine,
        }
    }

    #[tokio::test]
    async fn anlegen_tx_meldet_vergebenen_namen_als_konflikt() {
        let pool = crate::db::test_pool().await;
        org(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let id = anlegen_tx(&mut conn, &neu("uebung-a")).await.unwrap();
        let (pflicht, rolle): (i64, String) = sqlx::query_as(
            "SELECT passwort_wechsel_pflicht, system_rolle FROM benutzer WHERE id = ?",
        )
        .bind(id)
        .fetch_one(&mut *conn)
        .await
        .unwrap();
        assert_eq!((pflicht, rolle.as_str()), (1, "keiner"));
        assert!(matches!(
            anlegen_tx(&mut conn, &neu("UEBUNG-A")).await,
            Err(AppError::Conflict(_))
        ));
        assert_eq!(
            nach_namen_tx(&mut conn, "Uebung-A").await.unwrap(),
            Some((id, 1))
        );
    }

    #[tokio::test]
    async fn deaktivieren_tx_beendet_sitzungen_und_reaktivieren_nimmt_es_wieder() {
        let pool = crate::db::test_pool().await;
        org(&pool).await;
        let id = {
            let mut conn = pool.acquire().await.unwrap();
            anlegen_tx(&mut conn, &neu("uebung-b")).await.unwrap()
        };
        session::anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let sitzung: String =
            sqlx::query_scalar("SELECT kennung FROM session WHERE benutzer_id = ?")
                .bind(id)
                .fetch_one(&pool)
                .await
                .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let weg = deaktivieren_tx(&mut conn, id, "2026-12-06 08:00:00")
            .await
            .unwrap();
        assert_eq!(weg.sitzungen, vec![sitzung]);
        let aktiv: i64 = sqlx::query_scalar("SELECT aktiv FROM benutzer WHERE id = ?")
            .bind(id)
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        assert_eq!(aktiv, 0);

        let beendet = reaktivieren_tx(&mut conn, id, "neu").await.unwrap();
        assert!(beendet.is_empty());
        let (aktiv, hash, pflicht): (i64, String, i64) = sqlx::query_as(
            "SELECT aktiv, passwort_hash, passwort_wechsel_pflicht FROM benutzer WHERE id = ?",
        )
        .bind(id)
        .fetch_one(&mut *conn)
        .await
        .unwrap();
        assert_eq!((aktiv, hash.as_str(), pflicht), (1, "neu", 1));
    }
}
