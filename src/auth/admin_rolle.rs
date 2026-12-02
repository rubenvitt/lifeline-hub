//! Startbefehle `admin-rolle-vergeben` und `admin-rolle-entziehen` (LLH-2358, ADR-0140): geben einer
//! Org einen System-Admin, auch an einer Instanz mit mehreren Orgs, wo die Benutzerverwaltung die
//! Rolle nicht vergibt (ADR-0134), und nehmen ihn zurück. Laufen nur mit Zugang zur Maschine
//! (Startbefehl gegen die Datenbank), nie über HTTP. Wer die Maschine bedient, ist Betreiber im
//! Sinn von ADR-0135.
//!
//! Ein Konto vom Hub ist hier nur lesbar (Schutz-Trigger aus `0306_stammdaten_verteilung.sql`).
//! Die Befehle setzen deshalb wie die Übernahme den Merker `stammdaten_uebernahme`, nur für ihre
//! eigene Transaktion.

use crate::auth::admin_audit::{self, AdminAktion, Ziel, ZugangsAngaben};
use crate::auth::{SystemRolle, ROLLE_ADMIN, ROLLE_KEINER};
use crate::error::AppError;
use sqlx::{SqliteConnection, SqlitePool};

/// Name des Akteurs in der Admin-Spur: keine Person dieser Instanz.
pub const AKTEUR: &str = "Befehl am Server";

/// Ergebnis für die Ausgabe am Terminal.
#[derive(Debug)]
pub struct Ergebnis {
    /// Name der Org des Kontos.
    pub organisation: String,
    /// Die Rolle stand schon so; nur die Markierung ist neu bzw. aufgehoben.
    pub unveraendert: bool,
}

struct Konto {
    id: i64,
    org_id: i64,
    benutzername: String,
    rolle: String,
    aktiv: bool,
    organisation: String,
}

async fn lade(conn: &mut SqliteConnection, benutzername: &str) -> Result<Konto, AppError> {
    let benutzername = crate::auth::benutzername::normalisiere(benutzername)?.to_string();
    let ziel: Option<(i64, i64, String, bool, String)> = sqlx::query_as(
        "SELECT b.id, b.org_id, b.system_rolle, b.aktiv, o.name \
           FROM benutzer b JOIN organisation o ON o.id = b.org_id \
          WHERE b.benutzername = ?",
    )
    .bind(&benutzername)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((id, org_id, rolle, aktiv, organisation)) = ziel else {
        return Err(AppError::UnprocessableEntity(format!(
            "Kein Konto „{benutzername}“."
        )));
    };
    Ok(Konto {
        id,
        org_id,
        benutzername,
        rolle,
        aktiv,
        organisation,
    })
}

/// Schreibt Rolle und Markierung, auch an einem Konto vom Hub.
async fn setze(
    conn: &mut SqliteConnection,
    id: i64,
    rolle: &str,
    am_server: bool,
) -> Result<(), AppError> {
    sqlx::query("INSERT OR IGNORE INTO stammdaten_uebernahme (id) VALUES (1)")
        .execute(&mut *conn)
        .await?;
    sqlx::query("UPDATE benutzer SET system_rolle = ?, system_rolle_am_server = ? WHERE id = ?")
        .bind(rolle)
        .bind(am_server)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    sqlx::query("DELETE FROM stammdaten_uebernahme")
        .execute(&mut *conn)
        .await?;
    Ok(())
}

async fn spur_rolle(pool: &SqlitePool, k: &Konto, neu: SystemRolle) {
    admin_audit::schreibe_ohne_akteur(
        pool,
        AdminAktion::RolleGeaendert,
        k.org_id,
        AKTEUR,
        Ziel::Benutzer {
            id: k.id,
            benutzername: &k.benutzername,
        },
        Some(ZugangsAngaben {
            system_rolle_vorher: SystemRolle::parse(&k.rolle),
            system_rolle: Some(neu),
            ..Default::default()
        }),
        None,
    )
    .await;
}

/// Macht ein aktives Konto zum System-Admin seiner Org und markiert die Rolle als am Server
/// vergeben: Lieferungen vom Hub ändern sie danach nicht mehr, bis die Benutzerverwaltung oder
/// [`admin_rolle_entziehen`] sie ändert. Die Sitzungen bleiben; die Rolle wirkt mit der nächsten
/// Anfrage.
pub async fn admin_rolle_vergeben(
    pool: &SqlitePool,
    benutzername: &str,
) -> Result<Ergebnis, AppError> {
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    let k = lade(&mut tx, benutzername).await?;
    if !k.aktiv {
        return Err(AppError::UnprocessableEntity(
            "Das Konto ist deaktiviert; reaktivieren kann es die Benutzerverwaltung oder der Hub."
                .into(),
        ));
    }
    setze(&mut tx, k.id, ROLLE_ADMIN, true).await?;
    tx.commit().await?;

    let unveraendert = k.rolle == ROLLE_ADMIN;
    if !unveraendert {
        spur_rolle(pool, &k, SystemRolle::Admin).await;
    }
    Ok(Ergebnis {
        organisation: k.organisation,
        unveraendert,
    })
}

/// Nimmt einem Konto die System-Rolle `admin` und hebt die Markierung auf; danach entscheidet
/// wieder der Hub über die Rolle. Wie in der Benutzerverwaltung bleibt der letzte aktive Admin
/// seiner Org (LFH-1123), und wer kein Admin mehr ist, verliert seine Unterschriftsschlüssel
/// (LLH-1490).
pub async fn admin_rolle_entziehen(
    pool: &SqlitePool,
    benutzername: &str,
) -> Result<Ergebnis, AppError> {
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    let k = lade(&mut tx, benutzername).await?;
    let unveraendert = k.rolle != ROLLE_ADMIN;
    if !unveraendert && k.aktiv {
        let andere: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM benutzer \
              WHERE system_rolle = ? AND aktiv = 1 AND org_id = ? AND id <> ?",
        )
        .bind(ROLLE_ADMIN)
        .bind(k.org_id)
        .bind(k.id)
        .fetch_one(&mut *tx)
        .await?;
        if andere == 0 {
            return Err(AppError::UnprocessableEntity(format!(
                "„{}“ ist der letzte aktive Admin der Organisation „{}“.",
                k.benutzername, k.organisation
            )));
        }
    }
    let rolle = if unveraendert {
        k.rolle.as_str()
    } else {
        ROLLE_KEINER
    };
    setze(&mut tx, k.id, rolle, false).await?;
    let schluessel = if unveraendert {
        Vec::new()
    } else {
        crate::auth::unterschrift::repo::alle_des_benutzers_widerrufen(
            &mut tx,
            k.id,
            &crate::zeit::jetzt(),
        )
        .await?
    };
    tx.commit().await?;

    if !unveraendert {
        spur_rolle(pool, &k, SystemRolle::Keiner).await;
        for fp in schluessel {
            admin_audit::schreibe_ohne_akteur(
                pool,
                AdminAktion::UnterschriftWiderrufen,
                k.org_id,
                AKTEUR,
                Ziel::Unterschrift(&k.benutzername),
                Some(ZugangsAngaben {
                    fingerabdruck: Some(fp),
                    ..Default::default()
                }),
                None,
            )
            .await;
        }
    }
    Ok(Ergebnis {
        organisation: k.organisation,
        unveraendert,
    })
}
