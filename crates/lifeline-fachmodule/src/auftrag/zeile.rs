//! Annehmen, Ablehnen und Erledigt je Empfängerzeile (LLH-2154, Design-Doc
//! `docs/superpowers/specs/2026-11-27-fxopkzab-helfer-auftrag-ablauf-design.md`). Die Zeilenachse
//! liegt an `auftrag_empfaenger` wie die Quittung (ADR-0111: kein eigener Speicher); die
//! Auftragsachse (`kommunikation_status`) folgt daraus:
//!
//! - Annehmen und Ablehnen schließen die Quittung ein. Die erste Annahme setzt einen offenen
//!   Auftrag auf „in Bearbeitung“.
//! - Ist nach einem Schritt keine Zeile mehr offen (weder abgelehnt noch erledigt) und mindestens
//!   eine erledigt, ist der Auftrag erledigt: Vollzug über [`repo::melde_vollzug_tx`] mit
//!   ETB-Meldung und Benachrichtigung wie am Auftrag. Abgelehnte Zeilen zählen nicht.
//! - Eine erledigte Zeile, nach der noch andere offen sind, schreibt eine ETB-Meldung „Teil
//!   erledigt“.
//!
//! Ein aufgehobener oder schon erledigter Auftrag nimmt keinen Schritt an (422), geprüft in
//! derselben Transaktion wie das Schreiben (Muster LLH-1681). Derselbe Schritt noch einmal ist
//! ein No-op (200), damit ein Doppeltipp nichts verdoppelt. Wer die Zeile besitzt, prüft der
//! Handler.

use crate::app_zustand::AppState;
use crate::auftrag::repo;
use crate::error::AppError;
use crate::helfer::status_folgt::{self, Richtung};
use crate::kommunikation::{OBJEKT_AUFTRAG, VOLLZUG_IN_ARBEIT, VOLLZUG_OFFEN};
use crate::live::LiveEvent;
use crate::zeit::jetzt;
use sqlx::SqliteConnection;

/// Höchstlänge des Grunds beim Ablehnen.
pub const ABLEHNUNGSGRUND_MAX: usize = 500;
/// Höchstlänge der Rückmeldung beim Erledigen.
pub const RUECKMELDUNG_MAX: usize = 2_000;

/// Ein Schritt an der eigenen Zeile.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Schritt {
    Annehmen,
    Ablehnen { grund: Option<String> },
    Erledigen { rueckmeldung: Option<String> },
}

/// Was ein Schritt bewirkt hat; die Wirkungen nach dem Commit liest [`ausfuehren`] daraus.
#[derive(Debug, Default)]
struct Wirkung {
    geaendert: bool,
    erste_quittung: bool,
    vollzogen: bool,
    etb_ids: Vec<i64>,
    auftraggeber_id: i64,
}

#[derive(sqlx::FromRow)]
struct Stand {
    org_id: i64,
    lfd_nr: Option<i64>,
    erstellt_von_id: i64,
    aufgehoben: bool,
    abgenommen: bool,
    vollzug: String,
    snap_anzeige: String,
    quittiert: bool,
    angenommen: bool,
    abgelehnt: bool,
    erledigt: bool,
}

async fn stand_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    auftrag_id: i64,
    empfaenger_id: i64,
) -> Result<Stand, AppError> {
    sqlx::query_as::<_, Stand>(
        "SELECT e.org_id, a.lfd_nr, a.erstellt_von_id, a.aufgehoben_at IS NOT NULL AS aufgehoben, \
                a.abgenommen_at IS NOT NULL AS abgenommen, \
                COALESCE(ks.vollzug_status, 'offen') AS vollzug, ae.snap_anzeige, \
                ae.quittiert_at IS NOT NULL AS quittiert, \
                ae.angenommen_at IS NOT NULL AS angenommen, \
                ae.abgelehnt_at IS NOT NULL AS abgelehnt, ae.erledigt_at IS NOT NULL AS erledigt \
         FROM auftrag_empfaenger ae JOIN auftrag a ON a.id = ae.auftrag_id \
         JOIN einsatz e ON e.id = a.einsatz_id \
         LEFT JOIN kommunikation_status ks ON ks.objekt_typ = ? AND ks.objekt_id = a.id \
         WHERE ae.id = ? AND a.id = ? AND a.einsatz_id = ?",
    )
    .bind(OBJEKT_AUFTRAG)
    .bind(empfaenger_id)
    .bind(auftrag_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// 422, wenn der Auftrag keinen Schritt mehr annimmt.
fn fordere_offen(s: &Stand) -> Result<(), AppError> {
    if s.aufgehoben {
        return Err(AppError::UnprocessableEntity(
            "Der Auftrag ist aufgehoben".into(),
        ));
    }
    if s.abgenommen || s.vollzug != VOLLZUG_OFFEN && s.vollzug != VOLLZUG_IN_ARBEIT {
        return Err(AppError::UnprocessableEntity(
            "Der Auftrag ist bereits erledigt".into(),
        ));
    }
    Ok(())
}

fn auftrag_name(lfd_nr: Option<i64>) -> String {
    match lfd_nr {
        Some(nr) => format!("Auftrag #{nr}"),
        None => "Auftrag".to_string(),
    }
}

/// Kappt einen Text auf `max` Zeichen (ETB-Inhalt).
fn kappe(text: String, max: usize) -> String {
    if text.chars().count() <= max {
        return text;
    }
    let mut t: String = text.chars().take(max.saturating_sub(1)).collect();
    t.push('…');
    t
}

/// Eine ETB-Meldung zum Auftrag (verknüpft wie die Vollzugsmeldung).
async fn etb_meldung_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    auftrag_id: i64,
    benutzer_id: i64,
    startwert: i64,
    inhalt: &str,
    jetzt: &str,
) -> Result<i64, AppError> {
    let etb_id = crate::etb::repo::anlegen_tx(
        &mut *conn,
        einsatz_id,
        benutzer_id,
        startwert,
        crate::etb::repo::EintragDaten {
            typ: crate::etb::TYP_MELDUNG,
            inhalt,
            von: None,
            an: None,
            meldeweg: None,
            veranlassung: None,
            ereigniszeit: Some(jetzt),
            erfasst_lokal_at: None,
            berichtigt_eintrag_id: None,
        },
    )
    .await?;
    repo::link_etb_tx(&mut *conn, etb_id, auftrag_id).await?;
    Ok(etb_id)
}

/// Prüft nach einem Ablehnen oder Erledigen, ob der Auftrag damit erledigt ist, und meldet dann
/// den Vollzug (Moduldoku). Liefert die ETB-Kennung der Vollzugsmeldung.
#[allow(clippy::too_many_arguments)]
async fn abschluss_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    einsatz_id: i64,
    auftrag_id: i64,
    benutzer_id: i64,
    startwert: i64,
    jetzt: &str,
) -> Result<Option<i64>, AppError> {
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM auftrag_empfaenger \
         WHERE auftrag_id = ? AND abgelehnt_at IS NULL AND erledigt_at IS NULL",
    )
    .bind(auftrag_id)
    .fetch_one(&mut *conn)
    .await?;
    if offen > 0 {
        return Ok(None);
    }
    let erledigte: Vec<(String, Option<String>)> = sqlx::query_as(
        "SELECT snap_anzeige, rueckmeldung FROM auftrag_empfaenger \
         WHERE auftrag_id = ? AND erledigt_at IS NOT NULL ORDER BY erledigt_at, id",
    )
    .bind(auftrag_id)
    .fetch_all(&mut *conn)
    .await?;
    let text = match erledigte.as_slice() {
        [] => return Ok(None),
        [(name, rueckmeldung)] => rueckmeldung
            .clone()
            .unwrap_or_else(|| format!("Erledigt: {name}")),
        mehrere => mehrere
            .iter()
            .map(|(name, r)| format!("{name}: {}", r.as_deref().unwrap_or("erledigt")))
            .collect::<Vec<_>>()
            .join("\n"),
    };
    let text = kappe(text, crate::etb::INHALT_MAX);
    let etb_id = repo::melde_vollzug_tx(
        &mut *conn,
        org_id,
        einsatz_id,
        auftrag_id,
        benutzer_id,
        startwert,
        &text,
        jetzt,
    )
    .await?;
    Ok(Some(etb_id))
}

async fn schreiben_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    auftrag_id: i64,
    empfaenger_id: i64,
    benutzer_id: i64,
    startwert: i64,
    schritt: &Schritt,
    jetzt: &str,
) -> Result<Wirkung, AppError> {
    let s = stand_tx(conn, einsatz_id, auftrag_id, empfaenger_id).await?;
    let mut w = Wirkung {
        auftraggeber_id: s.erstellt_von_id,
        ..Wirkung::default()
    };
    match schritt {
        Schritt::Annehmen => {
            if s.angenommen {
                return Ok(w);
            }
            fordere_offen(&s)?;
            if s.abgelehnt {
                return Err(AppError::UnprocessableEntity(
                    "Der Auftrag ist schon abgelehnt".into(),
                ));
            }
            sqlx::query(
                "UPDATE auftrag_empfaenger SET quittiert_at = COALESCE(quittiert_at, ?1), \
                 quittiert_von_id = COALESCE(quittiert_von_id, ?2), \
                 angenommen_at = ?1, angenommen_von_id = ?2 WHERE id = ?3",
            )
            .bind(jetzt)
            .bind(benutzer_id)
            .bind(empfaenger_id)
            .execute(&mut *conn)
            .await?;
            if s.vollzug == VOLLZUG_OFFEN {
                sqlx::query(
                    "UPDATE auftrag SET in_arbeit_at = COALESCE(in_arbeit_at, ?) WHERE id = ?",
                )
                .bind(jetzt)
                .bind(auftrag_id)
                .execute(&mut *conn)
                .await?;
                sqlx::query(
                    "INSERT INTO kommunikation_status \
                       (org_id, einsatz_id, objekt_typ, objekt_id, vollzug_status) \
                     VALUES (?, ?, ?, ?, ?) \
                     ON CONFLICT(objekt_typ, objekt_id) DO UPDATE SET \
                       vollzug_status = excluded.vollzug_status \
                     WHERE kommunikation_status.vollzug_status = ?",
                )
                .bind(s.org_id)
                .bind(einsatz_id)
                .bind(OBJEKT_AUFTRAG)
                .bind(auftrag_id)
                .bind(VOLLZUG_IN_ARBEIT)
                .bind(VOLLZUG_OFFEN)
                .execute(&mut *conn)
                .await?;
            }
        }
        Schritt::Ablehnen { grund } => {
            if s.abgelehnt {
                return Ok(w);
            }
            fordere_offen(&s)?;
            if s.angenommen {
                return Err(AppError::UnprocessableEntity(
                    "Der Auftrag ist schon angenommen".into(),
                ));
            }
            sqlx::query(
                "UPDATE auftrag_empfaenger SET quittiert_at = COALESCE(quittiert_at, ?1), \
                 quittiert_von_id = COALESCE(quittiert_von_id, ?2), \
                 abgelehnt_at = ?1, abgelehnt_von_id = ?2, ablehnungsgrund = ?3 WHERE id = ?4",
            )
            .bind(jetzt)
            .bind(benutzer_id)
            .bind(grund.as_deref())
            .bind(empfaenger_id)
            .execute(&mut *conn)
            .await?;
            let mut text = format!(
                "{} abgelehnt von {}",
                auftrag_name(s.lfd_nr),
                s.snap_anzeige
            );
            if let Some(g) = grund {
                text.push_str(": ");
                text.push_str(g);
            }
            w.etb_ids.push(
                etb_meldung_tx(
                    conn,
                    einsatz_id,
                    auftrag_id,
                    benutzer_id,
                    startwert,
                    &text,
                    jetzt,
                )
                .await?,
            );
            if let Some(etb_id) = abschluss_tx(
                conn,
                s.org_id,
                einsatz_id,
                auftrag_id,
                benutzer_id,
                startwert,
                jetzt,
            )
            .await?
            {
                w.etb_ids.push(etb_id);
                w.vollzogen = true;
            }
        }
        Schritt::Erledigen { rueckmeldung } => {
            if s.erledigt {
                return Ok(w);
            }
            fordere_offen(&s)?;
            if !s.angenommen {
                return Err(AppError::UnprocessableEntity(
                    "Der Auftrag ist noch nicht angenommen".into(),
                ));
            }
            sqlx::query(
                "UPDATE auftrag_empfaenger SET erledigt_at = ?1, erledigt_von_id = ?2, \
                 rueckmeldung = ?3 WHERE id = ?4",
            )
            .bind(jetzt)
            .bind(benutzer_id)
            .bind(rueckmeldung.as_deref())
            .bind(empfaenger_id)
            .execute(&mut *conn)
            .await?;
            match abschluss_tx(
                conn,
                s.org_id,
                einsatz_id,
                auftrag_id,
                benutzer_id,
                startwert,
                jetzt,
            )
            .await?
            {
                Some(etb_id) => {
                    w.etb_ids.push(etb_id);
                    w.vollzogen = true;
                }
                None => {
                    let mut text = format!(
                        "{}: Teil erledigt von {}",
                        auftrag_name(s.lfd_nr),
                        s.snap_anzeige
                    );
                    if let Some(r) = rueckmeldung {
                        text.push_str(": ");
                        text.push_str(r);
                    }
                    let text = kappe(text, crate::etb::INHALT_MAX);
                    w.etb_ids.push(
                        etb_meldung_tx(
                            conn,
                            einsatz_id,
                            auftrag_id,
                            benutzer_id,
                            startwert,
                            &text,
                            jetzt,
                        )
                        .await?,
                    );
                }
            }
        }
    }
    super::repo::record_handlung_tx(conn, auftrag_id, jetzt).await?;
    w.geaendert = true;
    w.erste_quittung = !s.quittiert && !matches!(schritt, Schritt::Erledigen { .. });
    Ok(w)
}

/// Führt `schritt` an der Zeile `empfaenger_id` für `benutzer_id` aus, mit allem danach:
/// Quittungsfolgen ([`super::quittung::nach_quittung`]), ETB live, Benachrichtigungen „abgelehnt“
/// und „erledigt“, Live `auftrag`, die Helfer-Apps des Auftrags und die Statusfolge
/// ([`status_folgt`]). Liefert, ob sich etwas geändert hat.
pub async fn ausfuehren(
    state: &AppState,
    einsatz_id: i64,
    auftrag_id: i64,
    empfaenger_id: i64,
    benutzer_id: i64,
    schritt: Schritt,
) -> Result<bool, AppError> {
    let startwert = crate::einsatz::einstellungen::etb_startwert(&state.pool, einsatz_id).await?;
    let jetzt = jetzt();
    let w = crate::write_retry!(&state.pool, |conn| {
        schreiben_tx(
            conn,
            einsatz_id,
            auftrag_id,
            empfaenger_id,
            benutzer_id,
            startwert,
            &schritt,
            &jetzt,
        )
        .await
    })?;
    if !w.geaendert {
        return Ok(false);
    }
    for etb_id in &w.etb_ids {
        state.live.publiziere(einsatz_id, *etb_id);
    }
    if w.erste_quittung {
        // Meldet Live und die Helfer-Apps mit.
        super::quittung::nach_quittung(
            state,
            einsatz_id,
            auftrag_id,
            empfaenger_id,
            benutzer_id,
            true,
        )
        .await?;
    } else {
        state
            .live
            .publiziere_einsatz(einsatz_id, LiveEvent::Auftrag);
        crate::helfer::pager::notify_changed(&state.pool, &state.live, einsatz_id, auftrag_id)
            .await;
    }
    if matches!(schritt, Schritt::Ablehnen { .. }) {
        super::benachrichtigung::abgelehnt(
            &state.pool,
            &state.live,
            einsatz_id,
            empfaenger_id,
            w.auftraggeber_id,
            benutzer_id,
        )
        .await;
    }
    if w.vollzogen {
        super::benachrichtigung::erledigt(
            &state.pool,
            &state.live,
            einsatz_id,
            auftrag_id,
            w.auftraggeber_id,
            benutzer_id,
        )
        .await;
    }
    match schritt {
        Schritt::Annehmen => {
            status_folgt::folgen(
                state,
                einsatz_id,
                empfaenger_id,
                benutzer_id,
                Richtung::Gebunden,
            )
            .await
        }
        Schritt::Erledigen { .. } => {
            status_folgt::folgen(
                state,
                einsatz_id,
                empfaenger_id,
                benutzer_id,
                Richtung::Frei,
            )
            .await
        }
        Schritt::Ablehnen { .. } => {}
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kappe_laesst_kurze_texte_und_kuerzt_lange() {
        assert_eq!(kappe("abc".into(), 3), "abc");
        assert_eq!(kappe("abcdef".into(), 4), "abc…");
    }

    #[test]
    fn auftrag_name_mit_und_ohne_nummer() {
        assert_eq!(auftrag_name(Some(12)), "Auftrag #12");
        assert_eq!(auftrag_name(None), "Auftrag");
    }
}
