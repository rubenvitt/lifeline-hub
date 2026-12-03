//! Verweise der Vermittlung zwischen Hub und ELW (LLH-2392, ADR-0153), Muster
//! `spiegel::nachtrag::schluessel_lokal`: Eine Meldung oder ein Entscheid nennt Ziel, Person,
//! Auftrag oder Empfänger nie mit einer lokalen ID, sondern als [`Verweis`] mit dem Schlüssel
//! beim Absender und, wenn die Zeile vom Empfänger stammt, auch mit dessen Schlüssel (`gegen`,
//! aus `spiegel_herkunft`). Der Empfänger nimmt zuerst `gegen`, sonst die Herkunft seiner
//! Spiegelzeile.
//!
//! Am Hub stammen alle Zeilen des Spiegels vom ELW: `gegen` ist dort der Schlüssel des ELW. Am
//! ELW gibt es für eigene Zeilen keine Herkunft, `gegen` fehlt, und der Hub findet die Zeile
//! über seine Herkunft.

use crate::error::AppError;
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;

/// Ein Verweis auf eine Zeile eines Einsatzes in einer Meldung oder einem Entscheid.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Verweis {
    /// Eine der Tabellen aus [`TABELLEN`] (Wire-Name, nicht der Tabellenname).
    pub tabelle: String,
    /// Schlüssel der Zeile beim Absender.
    pub schluessel: String,
    /// Schlüssel der Zeile beim Empfänger, wenn sie von dort stammt (`spiegel_herkunft`).
    #[serde(default)]
    pub gegen: Option<String>,
}

/// Die Tabellen, auf die ein Verweis zeigen darf, als `(Wire-Name, Tabelle, Bedingung)`. Die
/// Bedingung prüft mit genau zwei `?` (ID, Einsatz), dass die Zeile im Einsatz liegt.
const TABELLEN: &[(&str, &str, &str)] = &[
    (
        "einheit",
        "einsatz_einheit",
        "SELECT EXISTS (SELECT 1 FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?)",
    ),
    (
        "fahrzeug",
        "einsatz_fahrzeug",
        "SELECT EXISTS (SELECT 1 FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?)",
    ),
    (
        "person",
        "einsatz_personal",
        "SELECT EXISTS (SELECT 1 FROM einsatz_personal WHERE id = ? AND einsatz_id = ?)",
    ),
    (
        "auftrag",
        "auftrag",
        "SELECT EXISTS (SELECT 1 FROM auftrag WHERE id = ? AND einsatz_id = ?)",
    ),
    (
        "auftrag_empfaenger",
        "auftrag_empfaenger",
        "SELECT EXISTS (SELECT 1 FROM auftrag_empfaenger ae JOIN auftrag a ON a.id = ae.auftrag_id \
         WHERE ae.id = ? AND a.einsatz_id = ?)",
    ),
];

/// Tabelle und Bedingung zu einem Wire-Namen; jeder andere ist 400.
fn tabelle(wire: &str) -> Result<(&'static str, &'static str), AppError> {
    TABELLEN
        .iter()
        .find(|(w, _, _)| *w == wire)
        .map(|(_, t, b)| (*t, *b))
        .ok_or_else(|| AppError::Validation("Verweis auf eine unbekannte Tabelle".into()))
}

/// Ob die Zeile `id` der Tabelle im Einsatz liegt.
async fn liegt_im_einsatz(
    conn: &mut SqliteConnection,
    bedingung: &'static str,
    einsatz_id: i64,
    id: i64,
) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(bedingung)
        .bind(id)
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?)
}

/// Der Verweis auf die eigene Zeile `id` der Tabelle `tabelle` (Wire-Name) im Einsatz. `gegen`
/// trägt den Schlüssel beim Gegenüber, wenn die Zeile ein Spiegel von dort ist. 400 für eine
/// Tabelle außerhalb von [`TABELLEN`].
pub async fn nach_aussen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    tabelle: &str,
    id: i64,
) -> Result<Verweis, AppError> {
    let (name, _) = self::tabelle(tabelle)?;
    let schluessel = id.to_string();
    let gegen: Option<String> = sqlx::query_scalar(
        "SELECT fremder_schluessel FROM spiegel_herkunft \
         WHERE einsatz_id = ? AND art = ? AND lokaler_schluessel = ?",
    )
    .bind(einsatz_id)
    .bind(name)
    .bind(&schluessel)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(Verweis {
        tabelle: tabelle.to_owned(),
        schluessel,
        gegen,
    })
}

/// Die eigene Zeile zu einem Verweis des Gegenübers: `gegen`, wenn es eine Zeile dieses Einsatzes
/// nennt, sonst die Herkunft des Spiegels (`spiegel_herkunft`), wenn die Zeile im Einsatz liegt.
/// `None`, solange die Zeile hier noch nicht angekommen ist (der Aufrufer quittiert dann nicht).
/// 400 für eine Tabelle außerhalb von [`TABELLEN`].
pub async fn nach_innen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    v: &Verweis,
) -> Result<Option<i64>, AppError> {
    let (name, bedingung) = tabelle(&v.tabelle)?;
    if let Some(id) = v.gegen.as_deref().and_then(|g| g.parse::<i64>().ok()) {
        if liegt_im_einsatz(conn, bedingung, einsatz_id, id).await? {
            return Ok(Some(id));
        }
    }
    let Some(lokal) =
        crate::instanz::spiegel::abbildung::einsatz_lokal(conn, einsatz_id, name, &v.schluessel)
            .await?
    else {
        return Ok(None);
    };
    let Ok(id) = lokal.parse::<i64>() else {
        return Ok(None);
    };
    Ok(liegt_im_einsatz(conn, bedingung, einsatz_id, id)
        .await?
        .then_some(id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::SqlitePool;

    /// Zwei Einsätze mit je einer Einheit; die Einheit von A ist Spiegel der fremden Zeile `"77"`.
    async fn grundlage() -> (SqlitePool, i64, i64, i64, i64) {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let mut ids = Vec::new();
        for name in ["A", "B"] {
            let e: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, ?) RETURNING id",
            )
            .bind(name)
            .fetch_one(&pool)
            .await
            .unwrap();
            let u: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Trupp') RETURNING id",
            )
            .bind(e)
            .fetch_one(&pool)
            .await
            .unwrap();
            ids.push((e, u));
        }
        let ((a, ua), (b, ub)) = (ids[0], ids[1]);
        sqlx::query(
            "INSERT INTO spiegel_herkunft (einsatz_id, art, fremder_schluessel, lokaler_schluessel) \
             VALUES (?, 'einsatz_einheit', '77', ?)",
        )
        .bind(a)
        .bind(ua.to_string())
        .execute(&pool)
        .await
        .unwrap();
        (pool, a, ua, b, ub)
    }

    #[tokio::test]
    async fn abbildung_nach_aussen_traegt_die_herkunft() {
        let (pool, a, ua, b, ub) = grundlage().await;
        let mut conn = pool.acquire().await.unwrap();
        let v = nach_aussen(&mut conn, a, "einheit", ua).await.unwrap();
        assert_eq!(
            v,
            Verweis {
                tabelle: "einheit".into(),
                schluessel: ua.to_string(),
                gegen: Some("77".into()),
            }
        );
        let v = nach_aussen(&mut conn, b, "einheit", ub).await.unwrap();
        assert_eq!(v.gegen, None, "eigene Zeile ohne Herkunft");
        let json = serde_json::to_value(&v).unwrap();
        assert_eq!(json["tabelle"], "einheit");
        let ohne_gegen: Verweis =
            serde_json::from_value(serde_json::json!({"tabelle": "einheit", "schluessel": "1"}))
                .unwrap();
        assert_eq!(ohne_gegen.gegen, None, "`gegen` ist optional");
    }

    #[tokio::test]
    async fn abbildung_nach_innen_nimmt_gegen_dann_herkunft() {
        let (pool, a, ua, b, ub) = grundlage().await;
        let mut conn = pool.acquire().await.unwrap();
        let verweis = |schluessel: &str, gegen: Option<String>| Verweis {
            tabelle: "einheit".into(),
            schluessel: schluessel.into(),
            gegen,
        };
        // Über die Herkunft des Spiegels.
        assert_eq!(
            nach_innen(&mut conn, a, &verweis("77", None))
                .await
                .unwrap(),
            Some(ua)
        );
        // `gegen` nennt die eigene Zeile direkt.
        assert_eq!(
            nach_innen(&mut conn, b, &verweis("x", Some(ub.to_string())))
                .await
                .unwrap(),
            Some(ub)
        );
        // `gegen` aus einem anderen Einsatz trifft nicht; ohne Herkunft bleibt es offen.
        assert_eq!(
            nach_innen(&mut conn, b, &verweis("77", Some(ua.to_string())))
                .await
                .unwrap(),
            None,
            "nie die Zeile eines anderen Einsatzes"
        );
        assert_eq!(
            nach_innen(&mut conn, a, &verweis("78", None))
                .await
                .unwrap(),
            None,
            "noch nicht gespiegelt"
        );
    }

    #[tokio::test]
    async fn abbildung_kennt_nur_erlaubte_tabellen() {
        let (pool, a, ua, _, _) = grundlage().await;
        let mut conn = pool.acquire().await.unwrap();
        for t in [
            "einheit",
            "fahrzeug",
            "person",
            "auftrag",
            "auftrag_empfaenger",
        ] {
            assert!(nach_aussen(&mut conn, a, t, 1).await.is_ok(), "{t}");
        }
        for t in ["einsatz_einheit", "benutzer", "etb_eintrag", ""] {
            assert!(matches!(
                nach_aussen(&mut conn, a, t, ua).await,
                Err(AppError::Validation(_))
            ));
            let v = Verweis {
                tabelle: t.into(),
                schluessel: "77".into(),
                gegen: None,
            };
            assert!(matches!(
                nach_innen(&mut conn, a, &v).await,
                Err(AppError::Validation(_))
            ));
        }
    }
}
