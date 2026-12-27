//! Ende der Ortung einer Helfer-Kopplung (Spec
//! `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, „Personenposition“): endet
//! die Kopplung, löscht der Server die Position an der zugeordneten Person (`lat`/`lon` auf NULL,
//! Quelle bleibt als Hinweis). Einheit und Fahrzeug behalten den letzten Lagestand.
//!
//! - [`beende_ortung`] ruft die gemeinsame Endstelle `geraet::repo::beenden` für jede beendete
//!   Kopplung: Widerruf durch die Leitung, Abmelden in der App, Ablehnung, Auflösen der Einheit
//!   oder des Abschnitts, Wiederöffnen und Spiegel-Ende.
//! - [`beende_ortung_im_einsatz`] ruft der Einsatzabschluss; er beendet Kopplungen nur über den
//!   Status.
//! - [`raeume_abgelaufene`] löscht die Personenposition abgelaufener Kopplungen; der Ablauf-Takt
//!   (`geraet::ablauf`) und die Schreibwege der Leitung rufen es, denn ein Ablauf schreibt sonst
//!   nichts.
//! - [`raeume_profil_beendeter`] und [`leere_telefon_im_einsatz`] leeren das Telefon des Profils
//!   (LLH-2453), das nur der laufenden Kopplung dient: der Ablauf-Takt für jede beendete
//!   Kopplung, der Einsatzabschluss für seinen Einsatz. Die übrigen Endwege leert die gemeinsame
//!   Endstelle `geraet::repo::beenden`. Am Hub fällt mit dem Takt auch das übrige Profil der
//!   vermittelten Kopplung.
//! - [`beende_alle_im_einsatz`] ruft der Führungswechsel, bevor dieser Einsatz zum Spiegel wird
//!   (`instanz::spiegel::fuehrung::werde_spiegel`): Abgabe, Übergabe oder Übernahme durch
//!   andere. Helfer-Kopplungen und Personenpositionen gehören der führenden Instanz.
//! - An einem Spiegel schreibt keiner dieser Wege in gespiegelte Zeilen (Personenposition): sie
//!   gehören der führenden Instanz. Nur [`raeume_profil_beendeter`] erreicht dort die
//!   vermittelte Kopplung, die nicht gespiegelt wird und dieser Instanz gehört.
//! - Das Live-Ereignis meldet der Aufrufer nach dem Commit (`routes::helfer::melde_helfer_ende`).

use crate::einsatz::spiegel_filter::nicht_gespiegelt;
use crate::error::AppError;
use crate::ortung::{self, Ortungsziel};
use sqlx::SqliteConnection;

/// Bedingung „keine andere offene Helfer-Kopplung hält dieselbe Person“ (Alias `gk`).
const KEINE_ANDERE_OFFENE: &str = "NOT EXISTS (SELECT 1 FROM geraet_kopplung o \
     WHERE o.ansicht = 'helfer' AND o.person_id = gk.person_id AND o.id <> gk.id \
       AND o.widerrufen_at IS NULL AND o.laeuft_ab_at > datetime('now'))";

/// Löscht die Position der Person einer (eben beendeten) Helfer-Kopplung. Liefert die Person,
/// wenn gelöscht wurde; eine andere Ansicht, eine Kopplung ohne Person, ein Spiegel oder eine
/// Person, die eine andere offene Helfer-Kopplung noch ortet, ergeben `None`.
pub async fn beende_ortung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Option<i64>, AppError> {
    let person: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT gk.person_id FROM geraet_kopplung gk \
         WHERE gk.id = ? AND gk.ansicht = 'helfer' AND gk.person_id IS NOT NULL \
           AND {} AND {KEINE_ANDERE_OFFENE}",
        nicht_gespiegelt("gk.einsatz_id")
    )))
    .bind(kopplung_id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(pid) = person {
        ortung::loesche_position(conn, Ortungsziel::Person(pid)).await?;
    }
    Ok(person)
}

/// Löscht beim Abschluss die Positionen aller Personen, die eine nicht widerrufene
/// Helfer-Kopplung des Einsatzes ortet. Liefert die Personen.
pub async fn beende_ortung_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<i64>, AppError> {
    let personen: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT gk.person_id FROM geraet_kopplung gk \
         WHERE gk.einsatz_id = ? AND gk.ansicht = 'helfer' AND gk.person_id IS NOT NULL \
           AND gk.widerrufen_at IS NULL AND {}",
        nicht_gespiegelt("gk.einsatz_id")
    )))
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    for pid in &personen {
        ortung::loesche_position(conn, Ortungsziel::Person(*pid)).await?;
    }
    Ok(personen)
}

/// Bedingung „die Helfer-Kopplung `gk` ist beendet“ (Join `e` auf ihren Einsatz): widerrufen,
/// abgelaufen, abgelehnt, oder ihr Einsatz ist nicht mehr aktiv oder gelöscht; dieselbe wie
/// `helfer::push::delete_ended`.
const BEENDET: &str = "(gk.widerrufen_at IS NOT NULL OR gk.laeuft_ab_at <= datetime('now') \
     OR gk.helfer_zustand = 'abgelehnt' OR e.status <> 'aktiv' OR e.geloescht_at IS NOT NULL)";

/// Bedingung „`gk` ist die vermittelte Kopplung am Hub“ (LLH-2392): an eine Instanzkopplung
/// vermittelt, oder mit ferner Kennung, aber ohne eigene Instanzkopplung (die ferne Kopplung am
/// ELW trägt sie; `vermittelt_an` fällt mit der Instanzkopplung per `ON DELETE SET NULL`).
const VERMITTELT_AM_HUB: &str = "(gk.vermittelt_an IS NOT NULL \
     OR (gk.ferne_kennung IS NOT NULL AND gk.instanz_kopplung_id IS NULL))";

/// Was [`raeume_profil_beendeter`] geleert hat.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ProfilGeraeumt {
    /// Kopplungen, deren Telefon fiel.
    pub telefon: u64,
    /// Vermittelte Kopplungen am Hub, deren Profil fiel.
    pub vermittelt: u64,
}

/// Leert das Profil beendeter Helfer-Kopplungen (LLH-2453); der Ablauf-Takt ruft es, denn ein
/// Ablauf schreibt sonst nichts, und ein zweiter Lauf findet nichts mehr:
///
/// - das Telefon jeder beendeten Kopplung: es dient nur der laufenden;
/// - an der vermittelten Kopplung am Hub zusätzlich Name, Qualifikationen und quittierten Stand.
///   Der Hub ist nur Übermittler, die Akte führt das ELW, und am Hub erreicht keine Schwärzung
///   den Spiegel; die Liste nennt danach „Helfer“ (`bezeichnung`).
///
/// Die vermittelte Kopplung wird nicht gespiegelt und gehört dieser Instanz; deshalb gilt das
/// auch an einem Spiegel.
pub async fn raeume_profil_beendeter(
    conn: &mut SqliteConnection,
) -> Result<ProfilGeraeumt, AppError> {
    let telefon = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE geraet_kopplung SET telefon = NULL WHERE id IN ( \
           SELECT gk.id FROM geraet_kopplung gk JOIN einsatz e ON e.id = gk.einsatz_id \
           WHERE gk.ansicht = 'helfer' AND gk.telefon IS NOT NULL AND {BEENDET})"
    )))
    .execute(&mut *conn)
    .await?
    .rows_affected();
    let vermittelt = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE geraet_kopplung \
         SET anzeigename = NULL, qualifikationen = NULL, vermittlung_quittiert = NULL \
         WHERE id IN ( \
           SELECT gk.id FROM geraet_kopplung gk JOIN einsatz e ON e.id = gk.einsatz_id \
           WHERE gk.ansicht = 'helfer' AND {VERMITTELT_AM_HUB} AND {BEENDET} \
             AND (gk.anzeigename IS NOT NULL OR gk.qualifikationen IS NOT NULL \
                  OR gk.vermittlung_quittiert IS NOT NULL))"
    )))
    .execute(&mut *conn)
    .await?
    .rows_affected();
    Ok(ProfilGeraeumt {
        telefon,
        vermittelt,
    })
}

/// Leert beim Abschluss das Telefon jeder Helfer-Kopplung des Einsatzes (LLH-2453): mit dem
/// Einsatz endet jede, über den Status, in derselben Transaktion.
pub async fn leere_telefon_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE geraet_kopplung SET telefon = NULL \
         WHERE einsatz_id = ? AND ansicht = 'helfer' AND telefon IS NOT NULL",
    )
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Beendet vor einer Abgabe der Führung jede offene Helfer-Kopplung des Einsatzes, lokale wie
/// ferne (LLH-2392), mit dem Grund `lead_changed`; über die gemeinsame Endstelle fallen dabei
/// die Personenpositionen lokal. Der Aufruf muss vor dem Anlegen des Spiegels stehen, danach
/// schreibt kein Weg mehr an den Einsatz. Liefert die beendeten Kopplungen.
pub async fn beende_alle_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Vec<i64>, AppError> {
    crate::geraet::repo::widerrufe_helfer_im_einsatz(
        conn,
        einsatz_id,
        Some(crate::helfer::anmeldung::HelferEndeGrund::LeadChanged),
    )
    .await
}

/// Eine abgelaufene Helfer-Kopplung, deren Personenposition [`raeume_abgelaufene`] gelöscht hat.
#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::FromRow)]
pub struct Geraeumt {
    pub einsatz_id: i64,
    pub kopplung_id: i64,
    pub person_id: i64,
}

/// Löscht die Personenposition abgelaufener, nicht widerrufener Helfer-Kopplungen aktiver
/// Einsätze (`einsatz_id`: nur dieser Einsatz). Gelöscht wird nur eine Position der Quelle
/// `helfer` und nur, wenn keine andere offene Helfer-Kopplung die Person ortet; ein zweiter Lauf
/// findet deshalb nichts mehr.
pub async fn raeume_abgelaufene(
    conn: &mut SqliteConnection,
    einsatz_id: Option<i64>,
) -> Result<Vec<Geraeumt>, AppError> {
    let geraeumt: Vec<Geraeumt> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT gk.einsatz_id, gk.id AS kopplung_id, gk.person_id \
         FROM geraet_kopplung gk \
         JOIN einsatz e ON e.id = gk.einsatz_id \
         JOIN einsatz_personal ep ON ep.id = gk.person_id \
         WHERE gk.ansicht = 'helfer' AND gk.widerrufen_at IS NULL \
           AND gk.laeuft_ab_at <= datetime('now') \
           AND (?1 IS NULL OR gk.einsatz_id = ?1) \
           AND e.status = 'aktiv' AND e.geloescht_at IS NULL \
           AND ep.lat IS NOT NULL AND ep.position_quelle = 'helfer' \
           AND {} AND {KEINE_ANDERE_OFFENE} \
         ORDER BY gk.einsatz_id, gk.id",
        nicht_gespiegelt("gk.einsatz_id")
    )))
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    for g in &geraeumt {
        ortung::loesche_position(conn, Ortungsziel::Person(g.person_id)).await?;
    }
    Ok(geraeumt)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::SqlitePool;

    async fn einsatz(pool: &SqlitePool) -> i64 {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        sqlx::query_scalar("INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'E') RETURNING id")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    /// Eine offene Helfer-Kopplung mit vollem Profil; `vermittelt`: am Hub an Instanzkopplung 1.
    async fn kopplung(pool: &SqlitePool, einsatz: i64, name: &str, vermittelt: bool) -> i64 {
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
               erstellt_von, laeuft_ab_at, helfer_zustand, anzeigename, qualifikationen, telefon, \
               vermittelt_an, ferne_kennung, vermittlung_quittiert) \
             VALUES (?1, ?2, 'helfer', 'Helfer', ?2, datetime('now', '+1 hour'), 'aktiv', ?3, \
                     'Sanitäter', '0151 1', ?4, ?5, ?6) RETURNING id",
        )
        .bind(einsatz)
        .bind(benutzer)
        .bind(name)
        .bind(vermittelt.then_some(1))
        .bind(vermittelt.then(|| format!("00000000-0000-4000-8000-00000000000{}", name.len())))
        .bind(vermittelt.then_some("{\"zustand\":\"aktiv\"}"))
        .fetch_one(pool)
        .await
        .unwrap()
    }

    type Profil = (
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    );

    async fn profil(pool: &SqlitePool, id: i64) -> Profil {
        sqlx::query_as(
            "SELECT anzeigename, qualifikationen, telefon, vermittlung_quittiert \
             FROM geraet_kopplung WHERE id = ?",
        )
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    async fn raeumen(pool: &SqlitePool) -> ProfilGeraeumt {
        let mut conn = pool.acquire().await.unwrap();
        raeume_profil_beendeter(&mut conn).await.unwrap()
    }

    fn voll(name: &str, quittiert: bool) -> Profil {
        (
            Some(name.into()),
            Some("Sanitäter".into()),
            Some("0151 1".into()),
            quittiert.then(|| "{\"zustand\":\"aktiv\"}".into()),
        )
    }

    /// LLH-2453: Das Telefon fällt mit jedem Ende (Widerruf, Ablauf, Ablehnung, Abschluss), das
    /// übrige Profil bleibt an Kopplungen dieser Instanz; offene bleiben ganz.
    #[tokio::test]
    async fn telefon_faellt_mit_jedem_ende() {
        let pool = crate::db::test_pool().await;
        let e = einsatz(&pool).await;
        let offen = kopplung(&pool, e, "offen", false).await;
        let widerrufen = kopplung(&pool, e, "widerrufen", false).await;
        let abgelaufen = kopplung(&pool, e, "abgelaufen", false).await;
        let abgelehnt = kopplung(&pool, e, "abgelehnt", false).await;
        let e2 = einsatz(&pool).await;
        let abgeschlossen = kopplung(&pool, e2, "abgeschlossen", false).await;
        for (sql, id) in [
            ("UPDATE geraet_kopplung SET widerrufen_at = datetime('now') WHERE id = ?", widerrufen),
            (
                "UPDATE geraet_kopplung SET laeuft_ab_at = datetime('now', '-1 minute') WHERE id = ?",
                abgelaufen,
            ),
            ("UPDATE geraet_kopplung SET helfer_zustand = 'abgelehnt' WHERE id = ?", abgelehnt),
            ("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?", e2),
        ] {
            sqlx::query(sql).bind(id).execute(&pool).await.unwrap();
        }

        assert_eq!(
            raeumen(&pool).await,
            ProfilGeraeumt {
                telefon: 4,
                vermittelt: 0
            }
        );
        assert_eq!(profil(&pool, offen).await, voll("offen", false));
        for (id, name) in [
            (widerrufen, "widerrufen"),
            (abgelaufen, "abgelaufen"),
            (abgelehnt, "abgelehnt"),
            (abgeschlossen, "abgeschlossen"),
        ] {
            let (a, q, t, _) = profil(&pool, id).await;
            assert_eq!(
                (a.as_deref(), q.as_deref(), t),
                (Some(name), Some("Sanitäter"), None)
            );
        }
        assert_eq!(
            raeumen(&pool).await,
            ProfilGeraeumt::default(),
            "zweiter Lauf leer"
        );
    }

    /// LLH-2453 (H1): Am Hub fällt mit dem Ende der vermittelten Kopplung ihr ganzes Profil, auch
    /// am Spiegel; die offene vermittelte bleibt ganz.
    #[tokio::test]
    async fn vermittelte_kopplung_verliert_am_ende_das_profil() {
        let pool = crate::db::test_pool().await;
        let e = einsatz(&pool).await;
        sqlx::query(
            "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, zustand) VALUES (1, 'elw', 's', 'ELW', 'wird_gemeldet', 'aktiv')",
        )
        .execute(&pool)
        .await
        .unwrap();
        let offen = kopplung(&pool, e, "a", true).await;
        let beendet = kopplung(&pool, e, "bb", true).await;
        let lokal = kopplung(&pool, e, "ccc", false).await;
        crate::instanz::spiegel::kontingent::testhilfe::als_spiegel(&pool, e, 1).await;
        sqlx::query(
            "UPDATE geraet_kopplung SET widerrufen_at = datetime('now') WHERE id IN (?, ?)",
        )
        .bind(beendet)
        .bind(lokal)
        .execute(&pool)
        .await
        .unwrap();

        assert_eq!(
            raeumen(&pool).await,
            ProfilGeraeumt {
                telefon: 2,
                vermittelt: 1
            }
        );
        assert_eq!(profil(&pool, offen).await, voll("a", true));
        assert_eq!(profil(&pool, beendet).await, (None, None, None, None));
        let (a, q, t, _) = profil(&pool, lokal).await;
        assert_eq!(
            (a.as_deref(), q.as_deref(), t),
            (Some("ccc"), Some("Sanitäter"), None),
            "eine Kopplung dieser Instanz behält Name und Qualifikationen"
        );
        assert_eq!(
            raeumen(&pool).await,
            ProfilGeraeumt::default(),
            "zweiter Lauf leer"
        );
    }
}
