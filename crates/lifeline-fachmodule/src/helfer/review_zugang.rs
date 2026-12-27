//! Review-Zugang der Helfer-App (LLH-2405, ADR-0158, Spec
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
//! Die Marke `helfer_einladung.review_zugang` setzt nur dieses Modul (ADR-0158).

use crate::app_zustand::AppState;
use crate::error::AppError;
use crate::geraet::code;
use crate::helfer::bestaetigung::{self, Aufnahme, Bestaetigt, Bestaetigung, KraftWahl};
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
     Einsatzverwaltung.";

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
        // Ein anderer Code als der des Schalters gilt ab jetzt nicht mehr, auch wenn sich der neue
        // unten nicht einrichten lässt (Codewechsel nach einem Leck).
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE helfer_einladung SET {WIDERRUFEN_SQL} \
             WHERE review_zugang = 1 AND widerrufen_at IS NULL AND code_hash <> ?"
        )))
        .bind(hash)
        .execute(&mut *conn)
        .await?;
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
    if matches!(ergebnis, Gesichert::Eingerichtet { .. }) {
        match nachzuegler(state).await {
            Ok(0) => {}
            Ok(anzahl) => tracing::info!(anzahl, "Review-Zugang: wartende Helfer nachbestätigt"),
            Err(e) => tracing::warn!(fehler = %e, "Review-Zugang: Nachbestätigen fehlgeschlagen"),
        }
    }
    Some(ergebnis)
}

// ---------- Vorbestätigung und Beispielauftrag ----------

/// Wortlaut des 409 an den Einladungsrouten eines Review-Einsatzes.
pub const VERWALTET: &str = "Die Einladung dieses Einsatzes verwaltet der Server (Review-Zugang).";

/// 409 mit [`VERWALTET`], wenn der Schalter gesetzt und der Einsatz ein Review-Einsatz ist: seine
/// Einladung legt nur [`sichern`] an und widerruft nur [`sichern`]. Ohne Schalter ist ein
/// früherer Review-Einsatz ein gewöhnlicher Einsatz.
pub async fn fordere_nicht_verwaltet(
    conn: &mut SqliteConnection,
    schalter: &Schalter,
    einsatz_id: i64,
) -> Result<(), AppError> {
    if !schalter.is_an() {
        return Ok(());
    }
    let verwaltet: bool = sqlx::query_scalar(concat!(
        "SELECT EXISTS (SELECT 1 FROM einsatz e WHERE e.id = ? AND ",
        review_einsatz_sql!(),
        ")"
    ))
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    if verwaltet {
        return Err(AppError::Conflict(VERWALTET.into()));
    }
    Ok(())
}

/// Text des Beispielauftrags, deutsch mit englischem Zusatz für die Prüfer.
pub const AUFTRAG_TEXT: &str = "Beispielauftrag für die App-Prüfung: Bitte am Sammelpunkt \
     melden. (Sample task for app review: please report to the assembly point.)";

/// Eine Helfer-Kopplung aus der Review-Einladung ([`is_review_kopplung`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq, sqlx::FromRow)]
pub struct ReviewKopplung {
    pub einsatz_id: i64,
    pub org_id: i64,
    /// Ersteller der Review-Einladung; steht als `bestaetigt_von` und als Ersteller des Auftrags.
    pub ersteller: i64,
}

/// Die EINE Bedingung der Vorbestätigung (ADR-0158): der Schalter ist gesetzt, und die Kopplung
/// stammt aus einer nicht widerrufenen Einladung mit Marke und dem Code des Schalters am Einsatz
/// der Kopplung. Die Marke allein reicht nie. Ein Helfergerät und eine vermittelte Kopplung
/// haben keine Einladung.
pub async fn is_review_kopplung(
    conn: &mut SqliteConnection,
    schalter: &Schalter,
    kopplung_id: i64,
) -> Result<Option<ReviewKopplung>, AppError> {
    let Some(hash) = schalter.code_hash() else {
        return Ok(None);
    };
    Ok(sqlx::query_as(
        "SELECT gk.einsatz_id, e.org_id, h.erstellt_von AS ersteller \
         FROM geraet_kopplung gk \
         JOIN helfer_einladung h ON h.id = gk.einladung_id AND h.einsatz_id = gk.einsatz_id \
         JOIN einsatz e ON e.id = gk.einsatz_id \
         WHERE gk.id = ? AND gk.ansicht = 'helfer' \
           AND h.review_zugang = 1 AND h.widerrufen_at IS NULL AND h.code_hash = ?",
    )
    .bind(kopplung_id)
    .bind(hash)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Bestätigt eine wartende Kopplung der Review-Einladung wie „Aufnehmen“ der Leitung: Ziel wie
/// gewählt, Kraft aus dem Profil, Ortungsgerät genau dann, wenn die Kraft „Mich orten lassen“
/// gewählt hat (der jüngste Prüfer übernimmt die Rolle). `true` nur, wenn dieser Aufruf sie
/// bestätigt hat; hat die Leitung schon bestätigt oder abgelehnt, bleibt alles, wie es ist.
pub async fn bestaetige(state: &AppState, kopplung_id: i64) -> Result<bool, AppError> {
    let schalter = &state.review_zugang;
    let vorab = {
        let mut conn = state.pool.acquire().await?;
        is_review_kopplung(&mut conn, schalter, kopplung_id).await?
    };
    let Some(vorab) = vorab else {
        return Ok(false);
    };
    let katalog: Vec<String> =
        crate::personal::qualifikation_repo::liste(&state.pool, vorab.org_id)
            .await?
            .into_iter()
            .map(|q| q.label)
            .collect();
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        // In der Transaktion erneut: Schalter, Marke und Zustand können sich geändert haben.
        let Some(rk) = is_review_kopplung(conn, schalter, kopplung_id).await? else {
            return Ok(None);
        };
        let stand = bestaetigung::stand(conn, rk.einsatz_id, kopplung_id).await?;
        if !stand.ist_unbestaetigt() {
            return Ok(None);
        }
        let ziel = stand.ziel();
        let ortungsgeraet = stand.ortung_gewuenscht && ziel.is_some();
        let eingabe = Bestaetigung {
            ziel,
            // Je Versuch neu: `write_retry!` kann den Block wiederholen.
            kraft: KraftWahl::Aufnahme(Aufnahme {
                staerke_position: None,
                funktion: None,
                katalog: katalog.clone(),
            }),
            org_id: rk.org_id,
            ortungsgeraet,
            ersetzen: true,
            von: rk.ersteller,
        };
        match bestaetigung::bestaetigen(conn, &stand, eingabe).await? {
            Bestaetigt::Ja {
                ziel_name,
                ersetzt,
                alte_person,
                kraft,
                ..
            } => {
                let mut text = format!(
                    "Helfer „{}“ automatisch bestätigt und aufgenommen (Review-Zugang).",
                    stand.anzeigename
                );
                text.push_str(&bestaetigung::ortungsgeraet_satz(
                    ziel_name.as_deref(),
                    ortungsgeraet,
                    ersetzt.as_deref(),
                ));
                let startwert =
                    crate::einsatz::einstellungen::etb_startwert(&mut *conn, rk.einsatz_id).await?;
                let etb_id = crate::etb::system_audit_tx(
                    conn,
                    rk.einsatz_id,
                    rk.ersteller,
                    startwert,
                    &text,
                )
                .await?;
                Ok(Some((rk.einsatz_id, etb_id, alte_person, kraft)))
            }
            // Mit `ersetzen` und nur gewünschter Ortung nicht erreichbar; nichts geschrieben.
            Bestaetigt::Belegt { .. } | Bestaetigt::OrtungNichtGewuenscht => Err(
                AppError::Internal("Review-Zugang: Bestätigung unerwartet abgewiesen".into()),
            ),
        }
    })?;
    let Some((einsatz_id, etb_id, alte_person, kraft)) = ergebnis else {
        return Ok(false);
    };
    // Dieselben Live-Meldungen wie die Route der Leitung (`routes::helfer::bestaetigen`).
    state.live.publiziere(einsatz_id, etb_id);
    state.live.publiziere_helfer(einsatz_id, kopplung_id);
    if let Some(pid) = alte_person {
        crate::ortung::publiziere(state, einsatz_id, crate::ortung::Ortungsziel::Person(pid));
    }
    if let Some(k) = kraft {
        crate::personal::status_setzen::sse_personal(state, einsatz_id, k.ep_id);
        if let Some(eid) = k.einheit_id {
            crate::einheit::status_setzen::sse_einheit(state, einsatz_id, eid);
        }
        if let Some(fid) = k.fahrzeug_id {
            crate::fahrzeug::status_setzen::sse_fahrzeug(state, einsatz_id, fid);
        }
    }
    tracing::info!(kopplung_id, einsatz_id, "Review-Zugang: Helfer bestätigt");
    Ok(true)
}

/// Legt den Beispielauftrag an die Person der Kopplung an und stellt ihn zu. An die Einheit
/// ginge er an jeden, der gerade über den Review-Zugang angemeldet ist. `None`, wenn die Kopplung
/// nicht mehr aktiv ist, keine Person hat, der Einsatz nicht mehr aktiv ist oder die Person ihn
/// schon bekommen hat.
pub async fn beispielauftrag(state: &AppState, kopplung_id: i64) -> Result<Option<i64>, AppError> {
    let schalter = &state.review_zugang;
    let vorab = {
        let mut conn = state.pool.acquire().await?;
        is_review_kopplung(&mut conn, schalter, kopplung_id).await?
    };
    let Some(vorab) = vorab else {
        return Ok(None);
    };
    let einst =
        crate::einsatz::einstellungen::laden_oder_default(&state.pool, vorab.einsatz_id).await?;
    let jetzt = crate::zeit::jetzt();
    let angelegt = crate::write_retry!(&state.pool, |conn| {
        let Some(rk) = is_review_kopplung(conn, schalter, kopplung_id).await? else {
            return Ok(None);
        };
        let person: Option<Option<i64>> = sqlx::query_scalar(
            "SELECT gk.person_id FROM geraet_kopplung gk \
             JOIN einsatz e ON e.id = gk.einsatz_id \
             WHERE gk.id = ? AND gk.helfer_zustand = 'aktiv' AND gk.widerrufen_at IS NULL \
               AND gk.laeuft_ab_at > datetime('now') \
               AND e.status = 'aktiv' AND e.geloescht_at IS NULL AND e.spiegel = 0",
        )
        .bind(kopplung_id)
        .fetch_optional(&mut *conn)
        .await?;
        let Some(person_id) = person.flatten() else {
            return Ok(None);
        };
        let schon: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM auftrag a \
                            JOIN auftrag_empfaenger ae ON ae.auftrag_id = a.id \
                            WHERE a.einsatz_id = ? AND ae.person_id = ? AND a.auftrag_text = ?)",
        )
        .bind(rk.einsatz_id)
        .bind(person_id)
        .bind(AUFTRAG_TEXT)
        .fetch_one(&mut *conn)
        .await?;
        if schon {
            return Ok(None);
        }
        let daten = crate::auftrag::repo::AuftragDaten {
            auftrag_text: AUFTRAG_TEXT,
            absicht: None,
            lage: None,
            ort: None,
            ort_punkt: None,
            zeit: None,
            mittel: None,
            verbindung: None,
            sicherheit: None,
            weg: None,
            prioritaet: crate::auftrag::PRIO_NORMAL,
            richtung: crate::kommunikation::Richtung::Intern.as_str(),
            frist_at: None,
            erteilt_at: &jetzt,
            empfaenger: vec![crate::auftrag::repo::EmpfaengerEingabe {
                empfaenger_typ: crate::auftrag::EMPF_PERSON.to_string(),
                abschnitt_id: None,
                einheit_id: None,
                person_id: Some(person_id),
                fahrzeug_id: None,
                funktion_text: None,
                funktion: None,
                extern_kategorie: None,
                extern_bezeichnung: None,
            }],
        };
        let id = crate::auftrag::repo::anlegen_tx(
            conn,
            rk.einsatz_id,
            rk.ersteller,
            einst.auftrag_startwert(),
            einst.etb_startwert(),
            true,
            &daten,
        )
        .await?;
        Ok(Some((id, rk)))
    })?;
    let Some((auftrag_id, rk)) = angelegt else {
        return Ok(None);
    };
    // Wie nach jedem erteilten Auftrag: ETB live, Benachrichtigung, Zustellung an die Helfer-App.
    crate::auftrag::nach_erteilung(state, rk.einsatz_id, auftrag_id, rk.ersteller, &jetzt).await?;
    Ok(Some(auftrag_id))
}

/// Vom Einlösen gerufen (`routes::helfer::einloesen`), nach dessen Commit. Mit Schalter und an
/// einer Kopplung der Review-Einladung startet eine Aufgabe im Hintergrund: warten, bestätigen,
/// warten, Beispielauftrag. Die Antwort auf das Einlösen bleibt `unbestaetigt`. Fehler sind nur
/// eine Warnzeile; geht die Aufgabe mit einem Neustart verloren, bestätigt [`nachzuegler`].
pub fn nach_einloesen(state: &AppState, kopplung_id: i64) {
    let Some((bestaetigen_nach, _)) = state.review_zugang.fristen() else {
        return;
    };
    let state = state.clone();
    tokio::spawn(async move {
        let review = async {
            let mut conn = state.pool.acquire().await?;
            is_review_kopplung(&mut conn, &state.review_zugang, kopplung_id).await
        }
        .await;
        match review {
            Ok(Some(_)) => {}
            Ok(None) => return,
            Err(e) => {
                tracing::warn!(kopplung_id, fehler = %e, "Review-Zugang: Prüfung fehlgeschlagen");
                return;
            }
        }
        tokio::time::sleep(bestaetigen_nach).await;
        bestaetige_und_beauftrage(&state, kopplung_id).await;
    });
}

/// Bestätigt und schickt, wenn dieser Aufruf bestätigt hat, nach der zweiten Frist den
/// Beispielauftrag: je Kopplung höchstens einer.
async fn bestaetige_und_beauftrage(state: &AppState, kopplung_id: i64) {
    match bestaetige(state, kopplung_id).await {
        Ok(true) => {}
        Ok(false) => return,
        Err(e) => {
            tracing::warn!(kopplung_id, fehler = %e, "Review-Zugang: Bestätigung fehlgeschlagen");
            return;
        }
    }
    let Some((_, auftrag_nach)) = state.review_zugang.fristen() else {
        return;
    };
    tokio::time::sleep(auftrag_nach).await;
    if let Err(e) = beispielauftrag(state, kopplung_id).await {
        tracing::warn!(kopplung_id, fehler = %e, "Review-Zugang: Beispielauftrag fehlgeschlagen");
    }
}

/// Schritt 5 von „Einrichten und Halten“: Kopplungen der Review-Einladung, die länger als die
/// Frist der Vorbestätigung `unbestaetigt` sind (ein Neustart zwischen Anmeldung und
/// Bestätigung), werden bestätigt; der Beispielauftrag folgt wie sonst. Liefert, wie viele.
pub async fn nachzuegler(state: &AppState) -> Result<u64, AppError> {
    let schalter = &state.review_zugang;
    let (Some(hash), Some((bestaetigen_nach, _))) = (schalter.code_hash(), schalter.fristen())
    else {
        return Ok(0);
    };
    let wartende: Vec<i64> = sqlx::query_scalar(
        "SELECT gk.id FROM geraet_kopplung gk \
         JOIN helfer_einladung h ON h.id = gk.einladung_id AND h.einsatz_id = gk.einsatz_id \
         WHERE h.review_zugang = 1 AND h.widerrufen_at IS NULL AND h.code_hash = ? \
           AND gk.ansicht = 'helfer' AND gk.helfer_zustand = 'unbestaetigt' \
           AND gk.widerrufen_at IS NULL AND gk.laeuft_ab_at > datetime('now') \
           AND gk.erstellt_at <= datetime('now', ?) \
         ORDER BY gk.id",
    )
    .bind(hash)
    .bind(format!("-{} seconds", bestaetigen_nach.as_secs()))
    .fetch_all(&state.pool)
    .await?;
    let mut bestaetigt = 0;
    for kopplung_id in wartende {
        let state = state.clone();
        // Dieselbe Folge wie nach dem Einlösen, ohne die erste Frist.
        if bestaetige(&state, kopplung_id).await? {
            bestaetigt += 1;
            tokio::spawn(async move {
                let Some((_, auftrag_nach)) = state.review_zugang.fristen() else {
                    return;
                };
                tokio::time::sleep(auftrag_nach).await;
                if let Err(e) = beispielauftrag(&state, kopplung_id).await {
                    tracing::warn!(kopplung_id, fehler = %e, "Review-Zugang: Beispielauftrag fehlgeschlagen");
                }
            });
        }
    }
    Ok(bestaetigt)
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
        assert_eq!(
            kurz.fristen(),
            Some((Duration::ZERO, Duration::from_millis(5)))
        );
    }
}
