//! `helfer::bestaetigung` über Fach B (LLH-2700, ADR-0204): gibt das Modul aus `lifeline-fuehrung`
//! weiter (`pub use`) und ergänzt, was Module darüber braucht.

use crate::error::AppError;
use crate::geraet::repo::{self as geraet_repo, HelferZielSpalte, KopplungEreignis};
use crate::ortung::{self, Ortungsziel};
use crate::personal::disposition_repo::{self, AdhocDaten};
pub use lifeline_fuehrung::helfer::bestaetigung::*;
use sqlx::SqliteConnection;

/// Legt die Ad-hoc-Kraft der Aufnahme an (ein Schritt der Transaktion): Name aus dem Profil,
/// Funktion nach [`funktion_aus_profil`], Zeitachse des Initialstatus, dann an ihren [`Platz`]
/// (Einheit, Besatzung) in der Reihenfolge von `kraefte_disposition::disponiere_personal_tx`.
pub async fn aufnehmen_tx(
    conn: &mut SqliteConnection,
    stand: &HelferStand,
    org_id: i64,
    von: i64,
    aufnahme: Aufnahme,
    platz: Platz,
) -> Result<NeueKraft, AppError> {
    let einsatz_id = stand.einsatz_id;
    let funktion = aufnahme.funktion.or_else(|| {
        funktion_aus_profil(
            &profil_labels(stand.qualifikationen.as_deref()),
            &aufnahme.katalog,
        )
    });
    let ep_id = disposition_repo::disponieren_adhoc_tx(
        conn,
        einsatz_id,
        org_id,
        AdhocDaten {
            name: &stand.anzeigename,
            funktion: funktion.as_deref(),
            traegerorganisation: None,
            staerke_position: aufnahme.staerke_position.as_deref(),
        },
        von,
    )
    .await?;
    disposition_repo::start_zeitachse_tx(conn, einsatz_id, von, ep_id).await?;
    if let Some(eid) = platz.einheit_id {
        crate::einheit::mitglied_repo::zuordnen_personal_tx(
            conn,
            einsatz_id,
            eid,
            ep_id,
            Some(von),
        )
        .await?;
    }
    if let Some(fid) = platz.fahrzeug_id {
        crate::fahrzeug::besatzung_repo::ordne_besatzung_zu_tx(conn, einsatz_id, fid, ep_id)
            .await?;
    }
    Ok(NeueKraft {
        ep_id,
        einheit_id: platz.einheit_id,
        fahrzeug_id: platz.fahrzeug_id,
        aufgenommen: true,
    })
}

/// Disponiert einen Stammsatz wie `POST …/personnel` (eine entlassene Kraft wird wieder
/// aufgenommen; unbekannt 404, schon disponiert 409, außer Dienst 422) und setzt ihn an seinen
/// [`Platz`] (Einheit, Besatzung). Liefert die Kraft und ihren Namen.
pub async fn stammsatz_tx(
    conn: &mut SqliteConnection,
    stand: &HelferStand,
    org_id: i64,
    von: i64,
    personal_id: i64,
    platz: Platz,
) -> Result<(NeueKraft, String), AppError> {
    use crate::kraefte_disposition as kd;
    let ergebnis = kd::disponiere_personal_tx(
        conn,
        kd::Kontext {
            einsatz_id: stand.einsatz_id,
            org_id,
            benutzer_id: von,
        },
        &[kd::PersonalWahl {
            personal_id,
            staerke_position: None,
        }],
        kd::Ziel {
            einheit_id: platz.einheit_id,
            fahrzeug_id: platz.fahrzeug_id,
        },
        kd::Regeln::EINZEL,
    )
    .await
    .map_err(kd::als_einzelfehler)?;
    let kraft = ergebnis
        .kraefte
        .into_iter()
        .next()
        .ok_or_else(|| AppError::Internal("Stammsatz nicht disponiert".into()))?;
    Ok((
        NeueKraft {
            ep_id: kraft.ep_id,
            einheit_id: platz.einheit_id,
            fahrzeug_id: platz.fahrzeug_id,
            aufgenommen: false,
        },
        kraft.name,
    ))
}

/// Bestätigt eine Helfer-Kopplung oder ändert eine aktive (eine Transaktion des Aufrufers) und
/// ordnet die gewählte Kraft zu. Eine abgelehnte, beendete oder abgelaufene Kopplung → 409;
/// Ortungsgerät ohne Ziel, Person außerhalb des Einsatzes oder schon einem anderen Helfer
/// zugeordnet → 422; Ortungsgerät ohne „Mich orten lassen“ →
/// [`Bestaetigt::OrtungNichtGewuenscht`]. Die neue Kraft entsteht erst nach allen Prüfungen, die
/// ohne Schreiben antworten. `admit` an einer Kopplung mit noch aktiver Kraft behält diese (wie
/// `person_id` auf sie, siehe Moduldoku).
pub async fn bestaetigen(
    conn: &mut SqliteConnection,
    stand: &HelferStand,
    eingabe: Bestaetigung,
) -> Result<Bestaetigt, AppError> {
    if !stand.ist_unbestaetigt() && !stand.ist_aktiv() {
        return Err(AppError::Conflict(
            "Die Anmeldung ist abgelehnt oder beendet".into(),
        ));
    }
    if eingabe.ortungsgeraet && !stand.ortung_gewuenscht {
        return Ok(Bestaetigt::OrtungNichtGewuenscht);
    }
    if eingabe.ortungsgeraet && eingabe.ziel.is_none() {
        return Err(AppError::UnprocessableEntity(
            "Ein Ortungsgerät braucht eine Einheit oder ein Fahrzeug".into(),
        ));
    }
    let einsatz_id = stand.einsatz_id;
    let mut kraft_wahl = eingabe.kraft;
    match (&kraft_wahl, stand.person_id) {
        // Idempotent: eine schon aufgenommene, noch aktive Kraft bleibt; keine zweite.
        (KraftWahl::Aufnahme(_), Some(pid)) => {
            if kraft_aktiv(conn, einsatz_id, pid).await? {
                kraft_wahl = KraftWahl::Vorhanden(pid);
            }
        }
        // Die bisherige Kraft, inzwischen entlassen oder storniert (der Dialog schickt sie beim
        // Ändern wieder mit): die Zuordnung endet, statt mit 422 steckenzubleiben.
        (KraftWahl::Vorhanden(gewaehlt), Some(pid)) if *gewaehlt == pid => {
            if !kraft_aktiv(conn, einsatz_id, pid).await? {
                kraft_wahl = KraftWahl::Keine;
            }
        }
        _ => {}
    }
    let mut person_name = match kraft_wahl {
        KraftWahl::Vorhanden(pid) => {
            let name = pruefe_person(conn, einsatz_id, pid).await?;
            fordere_person_frei(conn, stand.id, pid).await?;
            Some(name)
        }
        _ => None,
    };
    let (einheit_id, fahrzeug_id) = match eingabe.ziel {
        Some(HelferZielSpalte::Einheit(id)) => (Some(id), None),
        Some(HelferZielSpalte::Fahrzeug(id)) => (None, Some(id)),
        None => (None, None),
    };
    let mut ersetzt = None;
    if eingabe.ortungsgeraet {
        // Ein abgelaufenes, nicht widerrufenes Ortungsgerät hielte den Teilindex sonst fest.
        sqlx::query(
            "UPDATE geraet_kopplung SET ortungsgeraet = 0 \
             WHERE ansicht = 'helfer' AND ortungsgeraet = 1 AND widerrufen_at IS NULL \
               AND laeuft_ab_at <= datetime('now') AND (einheit_id = ? OR fahrzeug_id = ?)",
        )
        .bind(einheit_id)
        .bind(fahrzeug_id)
        .execute(&mut *conn)
        .await?;
        let halter: Option<(i64, String)> = sqlx::query_as(
            "SELECT id, COALESCE(anzeigename, bezeichnung) FROM geraet_kopplung \
             WHERE ansicht = 'helfer' AND ortungsgeraet = 1 AND widerrufen_at IS NULL \
               AND id <> ? AND (einheit_id = ? OR fahrzeug_id = ?)",
        )
        .bind(stand.id)
        .bind(einheit_id)
        .bind(fahrzeug_id)
        .fetch_optional(&mut *conn)
        .await?;
        if let Some((halter, name)) = halter {
            if !eingabe.ersetzen {
                return Ok(Bestaetigt::Belegt { halter });
            }
            sqlx::query("UPDATE geraet_kopplung SET ortungsgeraet = 0 WHERE id = ?")
                .bind(halter)
                .execute(&mut *conn)
                .await?;
            ersetzt = Some(name);
        }
    }
    // Die neue Kraft erst jetzt: jede Antwort ohne Schreiben liegt davor.
    let platz = match kraft_wahl {
        KraftWahl::Aufnahme(_) | KraftWahl::Stammsatz(_) => {
            platz_der_kraft(conn, einsatz_id, eingabe.ziel).await?
        }
        KraftWahl::Keine | KraftWahl::Vorhanden(_) => Platz::default(),
    };
    let (person_id, kraft) = match kraft_wahl {
        KraftWahl::Keine => (None, None),
        KraftWahl::Vorhanden(pid) => (Some(pid), None),
        KraftWahl::Aufnahme(aufnahme) => {
            let k = aufnehmen_tx(conn, stand, eingabe.org_id, eingabe.von, aufnahme, platz).await?;
            (Some(k.ep_id), Some(k))
        }
        KraftWahl::Stammsatz(personal_id) => {
            let (k, name) =
                stammsatz_tx(conn, stand, eingabe.org_id, eingabe.von, personal_id, platz).await?;
            // Eine wieder aufgenommene Kraft kann noch einem anderen Helfer gehören.
            fordere_person_frei(conn, stand.id, k.ep_id).await?;
            person_name = Some(name);
            (Some(k.ep_id), Some(k))
        }
    };
    let laeuft_ab_at: String = sqlx::query_scalar(
        "UPDATE geraet_kopplung SET helfer_zustand = 'aktiv', einheit_id = ?, fahrzeug_id = ?, \
                person_id = ?, ortungsgeraet = ?, \
                bestaetigt_at = COALESCE(bestaetigt_at, datetime('now')), \
                bestaetigt_von = COALESCE(bestaetigt_von, ?), \
                laeuft_ab_at = CASE WHEN helfer_zustand = 'unbestaetigt' \
                                    THEN datetime('now', ?) ELSE laeuft_ab_at END \
         WHERE id = ? RETURNING laeuft_ab_at",
    )
    .bind(einheit_id)
    .bind(fahrzeug_id)
    .bind(person_id)
    .bind(eingabe.ortungsgeraet)
    .bind(eingabe.von)
    .bind(format!("+{BESTAETIGT_STUNDEN} hours"))
    .bind(stand.id)
    .fetch_one(&mut *conn)
    .await
    .map_err(|e| match &e {
        // Netz unter der Prüfung oben: der Teilindex `ux_helfer_ortung_*`.
        sqlx::Error::Database(db) if db.is_unique_violation() => {
            AppError::Conflict("Das Ziel hat schon ein Ortungsgerät".into())
        }
        _ => e.into(),
    })?;
    sqlx::query("UPDATE session SET expires_at = ? WHERE kopplung_id = ?")
        .bind(&laeuft_ab_at)
        .bind(stand.id)
        .execute(&mut *conn)
        .await?;
    geraet_repo::ereignis(
        &mut *conn,
        stand.id,
        KopplungEreignis::Bestaetigt,
        Some(eingabe.von),
        None,
    )
    .await?;
    let alte_person = stand.person_id.filter(|alt| Some(*alt) != person_id);
    if let Some(alt) = alte_person {
        ortung::loesche_position(conn, Ortungsziel::Person(alt)).await?;
    }
    let ziel_name = match eingabe.ziel {
        Some(z) => Some(ziel_name(conn, z).await?),
        None => None,
    };
    Ok(Bestaetigt::Ja {
        erstmals: stand.ist_unbestaetigt(),
        ziel_name,
        person_name,
        ersetzt,
        alte_person,
        kraft,
    })
}
