//! Der Status folgt dem Auftrag (LLH-2154, Design-Doc
//! `docs/superpowers/specs/2026-11-27-fxopkzab-helfer-auftrag-ablauf-design.md`): nimmt ein Helfer
//! über die App einen Auftrag an, wird seine Kraft gebunden, meldet er ihn erledigt, ist sie wieder
//! frei. Welche Kraft, bestimmt die Art der Empfängerzeile: ein Fahrzeug selbst, eine Einheit über
//! ihre Fahrzeuge oder, ohne Fahrzeuge, über ihren Handstatus, eine Person über ihren
//! Personalstatus.
//!
//! Bewusst an genau zwei Stellen aufgerufen (Annehmen und Erledigt in `auftrag::zeile`), damit
//! sich die Kopplung zurückbauen lässt, ohne die Auftragsschritte anzufassen (Entscheidung Ruben,
//! 27.11.2026). Ein Fehler hier bricht den Auftragsschritt nicht ab: er ist schon geschrieben, der
//! Status bleibt dann, wie er war.
//!
//! Dazu „Frei“ ohne Auftrag (LLH-2156, Entwurf freigegeben 14.12.2026): [`frei_melden`] geht von
//! der Helfer-Kopplung statt von einer Empfängerzeile aus und meldet Ziel (Fahrzeug bzw. Einheit
//! wie oben) und zugeordnete Person frei, aber nur, was gerade gebunden ist: „nicht verfügbar“
//! (etwa FMS 6) und schon Freies bleiben.

use crate::app_zustand::AppState;
use crate::error::AppError;
use crate::feld_cas::ExpectedValues;
use sqlx::SqlitePool;

/// Wohin der Status geht.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Richtung {
    /// Auftrag angenommen: FMS 3 bzw. Personal „im Einsatz“.
    Gebunden,
    /// Auftrag erledigt: FMS 1 bzw. Personal „verfügbar“.
    Frei,
}

impl Richtung {
    /// Der FMS-Anker des Katalogeintrags für Fahrzeug und Einheit.
    pub const fn fms_anker(self) -> i64 {
        match self {
            Richtung::Gebunden => 3,
            Richtung::Frei => 1,
        }
    }
}

/// Der Eintrag des Fahrzeug-Statuskatalogs der Organisation mit dem FMS-Anker der Richtung, bei
/// mehreren der erste nach Sortierung; `None`, wenn die Organisation keinen hat.
pub async fn fahrzeug_status(
    pool: &SqlitePool,
    org_id: i64,
    richtung: Richtung,
) -> Result<Option<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM fahrzeug_status WHERE org_id = ? AND aktiv = 1 AND fms_anker = ? \
         ORDER BY sortier, id LIMIT 1",
    )
    .bind(org_id)
    .bind(richtung.fms_anker())
    .fetch_optional(pool)
    .await?)
}

/// Der Eintrag des Personal-Statuskatalogs für die Richtung. Der Katalog kennt keine FMS-Anker:
/// gebunden ist der Eintrag „im Einsatz“, sonst der letzte gebundene nach Sortierung; frei der
/// erste verfügbare.
pub async fn personal_status(
    pool: &SqlitePool,
    org_id: i64,
    richtung: Richtung,
) -> Result<Option<i64>, AppError> {
    let sql = match richtung {
        Richtung::Gebunden => {
            "SELECT id FROM personal_status WHERE org_id = ? AND aktiv = 1 AND kategorie = 'gebunden' \
             ORDER BY lower(trim(label)) = 'im einsatz' DESC, sortier DESC, id DESC LIMIT 1"
        }
        Richtung::Frei => {
            "SELECT id FROM personal_status WHERE org_id = ? AND aktiv = 1 \
             AND kategorie = 'verfuegbar' ORDER BY sortier, id LIMIT 1"
        }
    };
    Ok(sqlx::query_scalar(sql)
        .bind(org_id)
        .fetch_optional(pool)
        .await?)
}

/// Lässt den Status der Kraft hinter `empfaenger_id` der Richtung folgen. Fehler werden nur
/// geloggt (Moduldoku).
pub async fn folgen(
    state: &AppState,
    einsatz_id: i64,
    empfaenger_id: i64,
    benutzer_id: i64,
    richtung: Richtung,
) {
    if let Err(e) = folgen_streng(state, einsatz_id, empfaenger_id, benutzer_id, richtung).await {
        tracing::warn!(einsatz_id, empfaenger_id, fehler = %e, "Status folgt dem Auftrag nicht");
    }
}

async fn folgen_streng(
    state: &AppState,
    einsatz_id: i64,
    empfaenger_id: i64,
    benutzer_id: i64,
    richtung: Richtung,
) -> Result<(), AppError> {
    let zeile: Option<(String, Option<i64>, Option<i64>, Option<i64>, i64)> = sqlx::query_as(
        "SELECT ae.empfaenger_typ, ae.einheit_id, ae.fahrzeug_id, ae.person_id, e.org_id \
         FROM auftrag_empfaenger ae JOIN auftrag a ON a.id = ae.auftrag_id \
         JOIN einsatz e ON e.id = a.einsatz_id WHERE ae.id = ? AND a.einsatz_id = ?",
    )
    .bind(empfaenger_id)
    .bind(einsatz_id)
    .fetch_optional(&state.pool)
    .await?;
    let Some((typ, einheit_id, fahrzeug_id, person_id, org_id)) = zeile else {
        return Ok(());
    };
    match (typ.as_str(), einheit_id, fahrzeug_id, person_id) {
        ("fahrzeug", _, Some(ef_id), _) => {
            if let Some(sid) = fahrzeug_status(&state.pool, org_id, richtung).await? {
                crate::fahrzeug::status_setzen::status_setzen_intern(
                    state,
                    einsatz_id,
                    ef_id,
                    sid,
                    benutzer_id,
                )
                .await?;
            }
        }
        ("einheit", Some(eid), _, _) => {
            let Some(sid) = fahrzeug_status(&state.pool, org_id, richtung).await? else {
                return Ok(());
            };
            let fahrzeuge: Vec<i64> = sqlx::query_scalar(
                "SELECT id FROM einsatz_fahrzeug WHERE einsatz_id = ? AND einheit_id = ? \
                 AND beendet_at IS NULL ORDER BY id",
            )
            .bind(einsatz_id)
            .bind(eid)
            .fetch_all(&state.pool)
            .await?;
            if fahrzeuge.is_empty() {
                let aufgeloest: Option<bool> = sqlx::query_scalar(
                    "SELECT aufgeloest_at IS NOT NULL FROM einsatz_einheit \
                     WHERE id = ? AND einsatz_id = ?",
                )
                .bind(eid)
                .bind(einsatz_id)
                .fetch_optional(&state.pool)
                .await?;
                if aufgeloest == Some(false) {
                    crate::einheit::status_setzen::handstatus_setzen(
                        state,
                        einsatz_id,
                        eid,
                        Some(sid),
                        &ExpectedValues::new(),
                        benutzer_id,
                    )
                    .await?;
                }
            } else {
                // Jedes Fahrzeug für sich: ein Fehler an einem hält die übrigen nicht auf.
                for ef_id in fahrzeuge {
                    if let Err(e) = crate::fahrzeug::status_setzen::status_setzen_intern(
                        state,
                        einsatz_id,
                        ef_id,
                        sid,
                        benutzer_id,
                    )
                    .await
                    {
                        tracing::warn!(einsatz_id, ef_id, fehler = %e, "Fahrzeugstatus folgt nicht");
                    }
                }
            }
        }
        ("person", _, _, Some(ep_id)) => {
            if let Some(sid) = personal_status(&state.pool, org_id, richtung).await? {
                crate::personal::status_setzen::status_setzen_intern(
                    &state.pool,
                    &state.live,
                    einsatz_id,
                    ep_id,
                    sid,
                    benutzer_id,
                )
                .await?;
            }
        }
        _ => {}
    }
    Ok(())
}

/// Ob der Status `status_id` im Katalog `katalog` (`fahrzeug_status` oder `personal_status`) zur
/// Kategorie „gebunden“ gehört; ohne Status nein.
async fn ist_gebunden(
    pool: &SqlitePool,
    katalog: Katalog,
    status_id: Option<i64>,
) -> Result<bool, AppError> {
    let Some(sid) = status_id else {
        return Ok(false);
    };
    let sql = match katalog {
        Katalog::Fahrzeug => "SELECT kategorie = 'gebunden' FROM fahrzeug_status WHERE id = ?",
        Katalog::Personal => "SELECT kategorie = 'gebunden' FROM personal_status WHERE id = ?",
    };
    Ok(sqlx::query_scalar::<_, bool>(sql)
        .bind(sid)
        .fetch_optional(pool)
        .await?
        .unwrap_or(false))
}

#[derive(Clone, Copy)]
enum Katalog {
    Fahrzeug,
    Personal,
}

/// Ziel und Person einer Helfer-Kopplung mit der Organisation des Einsatzes.
#[derive(sqlx::FromRow)]
struct KopplungsKraft {
    einheit_id: Option<i64>,
    fahrzeug_id: Option<i64>,
    person_id: Option<i64>,
    org_id: i64,
}

/// „Frei“ ohne Auftrag (LLH-2156): setzt Ziel und zugeordnete Person der Helfer-Kopplung
/// `kopplung_id` auf frei, soweit ihr Status gerade gebunden ist (FMS 1 bzw. der erste Eintrag
/// „verfügbar“, wie [`Richtung::Frei`]). Ein Fehler an einer Kraft hält die übrigen nicht auf, er
/// wird nur geloggt. Liefert, wie viele Kräfte sich geändert haben.
pub async fn frei_melden(
    state: &AppState,
    einsatz_id: i64,
    kopplung_id: i64,
    benutzer_id: i64,
) -> Result<usize, AppError> {
    let Some(k) = sqlx::query_as::<_, KopplungsKraft>(
        "SELECT gk.einheit_id, gk.fahrzeug_id, gk.person_id, e.org_id FROM geraet_kopplung gk \
         JOIN einsatz e ON e.id = gk.einsatz_id WHERE gk.id = ? AND gk.einsatz_id = ?",
    )
    .bind(kopplung_id)
    .bind(einsatz_id)
    .fetch_optional(&state.pool)
    .await?
    else {
        return Ok(0);
    };
    let mut geaendert = 0;
    let zaehle = |r: Result<bool, AppError>, was: &str| match r {
        Ok(true) => 1,
        Ok(false) => 0,
        Err(e) => {
            tracing::warn!(einsatz_id, kopplung_id, was, fehler = %e, "Frei ohne Auftrag nicht gesetzt");
            0
        }
    };

    let fahrzeug_frei = fahrzeug_status(&state.pool, k.org_id, Richtung::Frei).await?;
    // Die Fahrzeuge, die das Ziel meint: das Fahrzeug selbst oder die aktiven der Einheit.
    let fahrzeuge: Vec<(i64, Option<i64>)> = match (k.einheit_id, k.fahrzeug_id) {
        (Some(eid), _) => {
            sqlx::query_as(
                "SELECT id, status_id FROM einsatz_fahrzeug WHERE einsatz_id = ? \
                 AND einheit_id = ? AND beendet_at IS NULL ORDER BY id",
            )
            .bind(einsatz_id)
            .bind(eid)
            .fetch_all(&state.pool)
            .await?
        }
        (None, Some(ef_id)) => {
            sqlx::query_as(
                "SELECT id, status_id FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ? \
                 AND beendet_at IS NULL",
            )
            .bind(ef_id)
            .bind(einsatz_id)
            .fetch_all(&state.pool)
            .await?
        }
        (None, None) => Vec::new(),
    };
    if let Some(sid) = fahrzeug_frei {
        for (ef_id, status) in &fahrzeuge {
            if ist_gebunden(&state.pool, Katalog::Fahrzeug, *status).await? {
                geaendert += zaehle(
                    crate::fahrzeug::status_setzen::status_setzen_intern(
                        state,
                        einsatz_id,
                        *ef_id,
                        sid,
                        benutzer_id,
                    )
                    .await,
                    "fahrzeug",
                );
            }
        }
        // Eine Einheit ohne Fahrzeuge führt ihren Handstatus.
        if let (Some(eid), true) = (k.einheit_id, fahrzeuge.is_empty()) {
            let hand: Option<(bool, Option<i64>)> = sqlx::query_as(
                "SELECT aufgeloest_at IS NOT NULL, status_id FROM einsatz_einheit \
                 WHERE id = ? AND einsatz_id = ?",
            )
            .bind(eid)
            .bind(einsatz_id)
            .fetch_optional(&state.pool)
            .await?;
            let hand_gebunden = match hand {
                Some((false, status)) => {
                    ist_gebunden(&state.pool, Katalog::Fahrzeug, status).await?
                }
                _ => false,
            };
            if hand_gebunden {
                geaendert += zaehle(
                    crate::einheit::status_setzen::handstatus_setzen(
                        state,
                        einsatz_id,
                        eid,
                        Some(sid),
                        &ExpectedValues::new(),
                        benutzer_id,
                    )
                    .await
                    .map(|beleg| beleg.is_some()),
                    "einheit",
                );
            }
        }
    }

    if let Some(ep_id) = k.person_id {
        let status: Option<Option<i64>> = sqlx::query_scalar(
            "SELECT status_id FROM einsatz_personal WHERE id = ? AND einsatz_id = ? \
             AND beendet_at IS NULL",
        )
        .bind(ep_id)
        .bind(einsatz_id)
        .fetch_optional(&state.pool)
        .await?;
        let gebunden = match status {
            Some(status) => ist_gebunden(&state.pool, Katalog::Personal, status).await?,
            None => false,
        };
        let frei = if gebunden {
            personal_status(&state.pool, k.org_id, Richtung::Frei).await?
        } else {
            None
        };
        if let Some(sid) = frei {
            geaendert += zaehle(
                crate::personal::status_setzen::status_setzen_intern(
                    &state.pool,
                    &state.live,
                    einsatz_id,
                    ep_id,
                    sid,
                    benutzer_id,
                )
                .await,
                "person",
            );
        }
    }
    Ok(geaendert)
}
