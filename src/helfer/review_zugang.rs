//! Review-Zugang der Helfer-App (LLH-2405, ADR-0157, Spec
//! `docs/superpowers/specs/2026-12-04-wfgllaqq-review-zugang-helfer-app-design.md`).
//!
//! Für die Prüfung der Helfer-App durch die App-Stores hält ein Testserver mit dem Startschalter
//! `--review-zugang-code` selbst einen Einsatz mit einer Helfer-Einladung ohne Ablauf und
//! bestätigt Anmeldungen darüber ohne Einsatzleitung. Ohne den Schalter tut dieses Modul nichts,
//! außer eine übrig gebliebene Review-Einladung zu widerrufen.
//!
//! - [`Schalter`]: der Startschalter. Er hält nur den SHA-256 des Codes, nie den Code.
//! - [`sichern`]: richtet Review-Einsatz und Review-Einladung ein und hält sie; [`start`] ruft es
//!   beim Start und danach alle [`TAKT`].
//!
//! Die Marke `helfer_einladung.review_zugang` setzt nur dieses Modul (ADR-0157).

use crate::app::AppState;
use crate::error::AppError;
use crate::geraet::code;
use sqlx::{SqliteConnection, SqlitePool};
use std::sync::Arc;
use std::time::Duration;

/// So lange nach dem Einlösen wartet die Vorbestätigung: die Antwort auf das Einlösen bleibt
/// `unbestaetigt`, die App geht ihren gewohnten Weg über „Wartet auf Bestätigung“.
pub const BESTAETIGEN_NACH: Duration = Duration::from_secs(2);
/// So lange nach der Bestätigung kommt der Beispielauftrag.
pub const AUFTRAG_NACH: Duration = Duration::from_secs(30);

/// Der Startschalter `--review-zugang-code` (`LIFELINE_REVIEW_ZUGANG_CODE`). Vorgabe aus.
#[derive(Clone, Default)]
pub struct Schalter(Option<Arc<Aktiv>>);

struct Aktiv {
    code_hash: String,
    bestaetigen_nach: Duration,
    auftrag_nach: Duration,
}

impl std::fmt::Debug for Schalter {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(if self.is_an() {
            "Schalter(an)"
        } else {
            "Schalter(aus)"
        })
    }
}

impl Schalter {
    /// Baut den Schalter aus der Startoption: ohne Wert, leer oder nur Leerzeichen ist er aus.
    /// Ein Wert, der nicht die Form eines Einladungscodes hat, ist ein Fehler (der Start bricht
    /// ab); die Meldung nennt den Wert nicht.
    pub fn aus_code(roh: Option<&str>) -> Result<Self, String> {
        let Some(roh) = roh.map(str::trim).filter(|r| !r.is_empty()) else {
            return Ok(Self(None));
        };
        let normal = code::normalisiere(roh).ok_or_else(|| {
            "LIFELINE_REVIEW_ZUGANG_CODE hat nicht die Form eines Einladungscodes \
             (8 Zeichen aus dem Code-Alphabet)."
                .to_string()
        })?;
        Ok(Self(Some(Arc::new(Aktiv {
            code_hash: code::hash(&normal),
            bestaetigen_nach: BESTAETIGEN_NACH,
            auftrag_nach: AUFTRAG_NACH,
        }))))
    }

    /// Derselbe Schalter mit anderen Fristen; nur Tests rufen das, um nicht zu warten.
    pub fn mit_fristen(self, bestaetigen_nach: Duration, auftrag_nach: Duration) -> Self {
        Self(self.0.map(|a| {
            Arc::new(Aktiv {
                code_hash: a.code_hash.clone(),
                bestaetigen_nach,
                auftrag_nach,
            })
        }))
    }

    pub fn is_an(&self) -> bool {
        self.0.is_some()
    }

    /// SHA-256 des Codes; `None` ohne Schalter.
    pub fn code_hash(&self) -> Option<&str> {
        self.0.as_deref().map(|a| a.code_hash.as_str())
    }

    /// (Wartezeit bis zur Bestätigung, danach bis zum Beispielauftrag); `None` ohne Schalter.
    pub fn fristen(&self) -> Option<(Duration, Duration)> {
        self.0
            .as_deref()
            .map(|a| (a.bestaetigen_nach, a.auftrag_nach))
    }
}

// ---------- Einrichten und Halten ----------

/// Bezeichnung und Stichwort des Einsatzes, den der Server für die Prüfung hält.
pub const EINSATZ_BEZEICHNUNG: &str = "App-Review (Testzugang)";
/// Die eine Einheit des Review-Einsatzes: das Ziel, das die Prüfer beim Anmelden wählen.
pub const EINHEIT_NAME: &str = "Review-Team";
/// `laeuft_ab_at` der Review-Einladung: sie läuft nicht ab.
pub const OHNE_ABLAUF: &str = "9999-12-31 23:59:59";
/// Abstand der Läufe von [`sichern`] nach dem Start.
pub const TAKT: Duration = Duration::from_secs(60);

/// Erster ETB-Eintrag des Review-Einsatzes.
const ETB_ANLAGE: &str = "Review-Zugang: Diesen Einsatz hält der Server für die Prüfung der \
     Helfer-App durch die App-Stores. Anmeldungen über seine Einladung bestätigt der Server ohne \
     Einsatzleitung.";

/// SQL-Bedingung „der Einsatz `e` ist ein Review-Einsatz“: an ihm hängt eine Einladung mit Marke,
/// auch eine widerrufene. Literal für `concat!` (`einsatz::verlaesst_instanz_sql!`).
macro_rules! review_einsatz_sql {
    () => {
        "EXISTS (SELECT 1 FROM helfer_einladung rz \
                 WHERE rz.einsatz_id = e.id AND rz.review_zugang = 1)"
    };
}
pub(crate) use review_einsatz_sql;

/// Widerruf einer Review-Einladung: `code_hash` ist über die ganze Tabelle eindeutig, auch über
/// widerrufene Zeilen. Der Grabstein (kein SHA-256, löst nie ein) gibt den Code frei, damit er
/// sich wieder einrichten lässt; die Zeile bleibt mit ihrer Marke an ihrem Einsatz.
const WIDERRUFEN_SQL: &str = "widerrufen_at = COALESCE(widerrufen_at, datetime('now')), \
     code_hash = 'review-widerrufen-' || id";

/// Was ein Lauf von [`sichern`] vorgefunden oder getan hat.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Gesichert {
    /// Ohne Schalter: so viele Review-Einladungen hat der Lauf widerrufen.
    Aus { widerrufen: u64 },
    /// Review-Einsatz und Review-Einladung stehen.
    Eingerichtet { einsatz_id: i64, einladung_id: i64 },
    /// Die älteste Organisation hat keinen aktiven System-Admin; nichts eingerichtet.
    KeinAdmin,
    /// Eine gewöhnliche Einladung trägt den Code des Schalters; nichts eingerichtet.
    CodeVergeben,
}

/// Richtet den Review-Zugang ein und hält ihn (Design-Doc, „Einrichten und Halten“, Schritte 1
/// bis 4); ohne Schalter widerruft es jede Review-Einladung. Eine Transaktion, idempotent.
pub async fn sichern(pool: &SqlitePool, schalter: &Schalter) -> Result<Gesichert, AppError> {
    let hash = schalter.code_hash().map(str::to_string);
    crate::write_retry!(pool, |conn| {
        // Eine Review-Einladung, die ein anderer Weg widerrufen hat (Wiederöffnen des Einsatzes,
        // `einladung::widerrufe_offene`), hält ihren Code noch fest.
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE helfer_einladung SET {WIDERRUFEN_SQL} \
             WHERE review_zugang = 1 AND widerrufen_at IS NOT NULL \
               AND code_hash NOT LIKE 'review-widerrufen-%'"
        )))
        .execute(&mut *conn)
        .await?;
        let Some(hash) = hash.as_deref() else {
            let widerrufen = sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE helfer_einladung SET {WIDERRUFEN_SQL} \
                 WHERE review_zugang = 1 AND widerrufen_at IS NULL"
            )))
            .execute(&mut *conn)
            .await?
            .rows_affected();
            return Ok(Gesichert::Aus { widerrufen });
        };
        let Some((ersteller, org_id)) = find_ersteller(conn).await? else {
            return Ok(Gesichert::KeinAdmin);
        };
        let vergeben: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM helfer_einladung \
                            WHERE code_hash = ? AND review_zugang = 0)",
        )
        .bind(hash)
        .fetch_one(&mut *conn)
        .await?;
        if vergeben {
            return Ok(Gesichert::CodeVergeben);
        }
        let einsatz_id = match find_review_einsatz(conn, org_id).await? {
            Some(id) => id,
            None => create_review_einsatz(conn, ersteller, org_id).await?,
        };
        // Höchstens eine Review-Einladung ist nicht widerrufen: die an diesem Einsatz mit diesem
        // Code.
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE helfer_einladung SET {WIDERRUFEN_SQL} \
             WHERE review_zugang = 1 AND widerrufen_at IS NULL \
               AND NOT (einsatz_id = ? AND code_hash = ?)"
        )))
        .bind(einsatz_id)
        .bind(hash)
        .execute(&mut *conn)
        .await?;
        let vorhanden: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM helfer_einladung \
             WHERE review_zugang = 1 AND widerrufen_at IS NULL AND einsatz_id = ? AND code_hash = ?",
        )
        .bind(einsatz_id)
        .bind(hash)
        .fetch_optional(&mut *conn)
        .await?;
        let einladung_id = match vorhanden {
            Some(id) => id,
            None => {
                sqlx::query_scalar(
                    "INSERT INTO helfer_einladung \
                       (einsatz_id, code_hash, laeuft_ab_at, erstellt_von, erstellt_at, review_zugang) \
                     VALUES (?, ?, ?, ?, datetime('now'), 1) RETURNING id",
                )
                .bind(einsatz_id)
                .bind(hash)
                .bind(OHNE_ABLAUF)
                .bind(ersteller)
                .fetch_one(&mut *conn)
                .await?
            }
        };
        // Der Zähler begrenzt, wie viele Anmeldungen zugleich laufen, nicht wie viele es je gab.
        sqlx::query(
            "UPDATE helfer_einladung SET einloesungen = \
               (SELECT COUNT(*) FROM geraet_kopplung gk \
                WHERE gk.einladung_id = helfer_einladung.id AND gk.widerrufen_at IS NULL \
                  AND gk.laeuft_ab_at > datetime('now')) \
             WHERE id = ?",
        )
        .bind(einladung_id)
        .execute(&mut *conn)
        .await?;
        Ok(Gesichert::Eingerichtet {
            einsatz_id,
            einladung_id,
        })
    })
}

/// Ersteller von Einsatz und Einladung und Bestätiger der Kopplungen: der älteste aktive
/// System-Admin der ältesten Organisation. Liefert `(benutzer_id, org_id)`.
async fn find_ersteller(conn: &mut SqliteConnection) -> Result<Option<(i64, i64)>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT b.id, b.org_id FROM benutzer b \
         WHERE b.org_id = (SELECT MIN(id) FROM organisation) \
           AND b.system_rolle = ? AND b.aktiv = 1 AND {} AND {} \
         ORDER BY b.id LIMIT 1",
        crate::geraet::repo::OHNE_GERAETEKONTEN,
        crate::instanz::spiegel::OHNE_STELLVERTRETER
    )))
    .bind(crate::auth::ROLLE_ADMIN)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Der jüngste Review-Einsatz der Organisation, an dem sich einladen lässt: aktiv, nicht
/// gelöscht, kein Spiegel. Auch einer, dessen Einladung widerrufen ist (Schalter aus und wieder
/// an ergibt keinen zweiten).
async fn find_review_einsatz(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<Option<i64>, AppError> {
    Ok(sqlx::query_scalar(concat!(
        "SELECT e.id FROM einsatz e \
         WHERE e.org_id = ? AND e.status = 'aktiv' AND e.geloescht_at IS NULL AND e.spiegel = 0 \
           AND ",
        review_einsatz_sql!(),
        " ORDER BY e.id DESC LIMIT 1"
    ))
    .bind(org_id)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Legt den Review-Einsatz an: eine Einheit, Selbstanmeldung der Helfergeräte zu (er erscheint
/// nicht in deren Liste), und der erste ETB-Eintrag sagt, was er ist.
async fn create_review_einsatz(
    conn: &mut SqliteConnection,
    ersteller: i64,
    org_id: i64,
) -> Result<i64, AppError> {
    let daten = crate::einsatz::repo::NeuerEinsatzDaten {
        bezeichnung: EINSATZ_BEZEICHNUNG,
        stichwort: Some(EINSATZ_BEZEICHNUNG),
        einsatzart: Some(crate::einsatz::Einsatzart::Uebung.as_str()),
        begonnen_at: None,
        ort: Default::default(),
        vorlage_id: None,
    };
    let einsatz_id =
        crate::einsatz::repo::anlegen_tx(conn, &daten, ersteller, chrono::Utc::now()).await?;
    sqlx::query("UPDATE einsatz SET helfer_selbstanmeldung = 0 WHERE id = ?")
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?;
    let einheit = crate::einheit::repo::EinheitDaten {
        name: EINHEIT_NAME,
        abschnitt_id: None,
        ueber_einheit_id: None,
        typ_id: None,
        soll_fuehrer: None,
        soll_unterfuehrer: None,
        soll_mannschaft: None,
        quali_soll: None,
        bemerkung: None,
        funkrufname: None,
        sortier: 0,
        tz_fachaufgabe: None,
        tz_organisation: None,
    };
    crate::einheit::repo::anlegen_tx(conn, einsatz_id, org_id, &einheit, ersteller).await?;
    let startwert = crate::einsatz::einstellungen::etb_startwert(&mut *conn, einsatz_id).await?;
    crate::etb::system_audit_tx(conn, einsatz_id, ersteller, startwert, ETB_ANLAGE).await?;
    Ok(einsatz_id)
}

/// Beim Start, nach den Migrationen: ein Lauf von [`sichern`]; mit Schalter danach alle [`TAKT`].
/// Ein Fehler hält den Start nicht an, der nächste Lauf versucht es wieder.
pub async fn start(state: &AppState) {
    let mut zuletzt = lauf(state, None).await;
    if !state.review_zugang.is_an() {
        return;
    }
    let state = state.clone();
    tokio::spawn(async move {
        let mut takt = tokio::time::interval(TAKT);
        takt.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        takt.tick().await;
        loop {
            takt.tick().await;
            zuletzt = lauf(&state, zuletzt).await;
        }
    });
}

/// Ein Lauf des Takts. Meldet ein Ergebnis nur, wenn es sich gegenüber `zuletzt` geändert hat
/// (kein WARN alle 60 Sekunden), und liefert es für den nächsten Lauf.
async fn lauf(state: &AppState, zuletzt: Option<Gesichert>) -> Option<Gesichert> {
    let ergebnis = match sichern(&state.pool, &state.review_zugang).await {
        Ok(e) => e,
        Err(e) => {
            tracing::warn!(fehler = %e, "Review-Zugang: Einrichten fehlgeschlagen");
            return zuletzt;
        }
    };
    if Some(ergebnis) != zuletzt {
        match ergebnis {
            Gesichert::Aus { widerrufen: 0 } => {}
            Gesichert::Aus { widerrufen } => tracing::info!(
                widerrufen,
                "Review-Zugang ist aus: Review-Einladung widerrufen"
            ),
            Gesichert::Eingerichtet { einsatz_id, .. } => {
                tracing::info!(einsatz_id, "Review-Zugang eingerichtet")
            }
            Gesichert::KeinAdmin => tracing::warn!(
                "Review-Zugang nicht eingerichtet: die älteste Organisation hat keinen aktiven \
                 System-Admin"
            ),
            Gesichert::CodeVergeben => tracing::warn!(
                "Review-Zugang nicht eingerichtet: Code schon vergeben, bitte einen anderen wählen"
            ),
        }
    }
    Some(ergebnis)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schalter_ohne_wert_ist_aus() {
        for roh in [None, Some(""), Some("  ")] {
            assert!(!Schalter::aus_code(roh).unwrap().is_an(), "{roh:?}");
        }
        assert!(!Schalter::default().is_an());
    }

    #[test]
    fn schalter_normalisiert_wie_die_app() {
        let a = Schalter::aus_code(Some("rev1-ew23")).unwrap();
        let b = Schalter::aus_code(Some(" REV1EW23 ")).unwrap();
        assert!(a.is_an());
        assert_eq!(a.code_hash(), Some(code::hash("REV1EW23").as_str()));
        assert_eq!(a.code_hash(), b.code_hash());
    }

    #[test]
    fn falsche_form_nennt_den_wert_nicht() {
        let fehler = Schalter::aus_code(Some("geheim!")).unwrap_err();
        assert!(!fehler.contains("geheim"), "{fehler}");
        assert!(fehler.contains("LIFELINE_REVIEW_ZUGANG_CODE"), "{fehler}");
    }

    #[test]
    fn debug_zeigt_keinen_hash() {
        let an = Schalter::aus_code(Some("REV1EW23")).unwrap();
        assert_eq!(format!("{an:?}"), "Schalter(an)");
        assert_eq!(format!("{:?}", Schalter::default()), "Schalter(aus)");
    }

    #[test]
    fn fristen_sind_vorgabe_und_im_test_stellbar() {
        let an = Schalter::aus_code(Some("REV1EW23")).unwrap();
        assert_eq!(an.fristen(), Some((BESTAETIGEN_NACH, AUFTRAG_NACH)));
        let kurz = an.mit_fristen(Duration::ZERO, Duration::from_millis(5));
        assert_eq!(kurz.fristen(), Some((Duration::ZERO, Duration::from_millis(5))));
    }
}
