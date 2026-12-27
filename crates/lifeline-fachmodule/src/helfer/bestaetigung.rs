//! Bestätigen und Ändern einer Helfer-Kopplung durch die Leitung (Spec
//! `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, „Ablauf“, Schritt 4, und
//! „Ein Ortungsgerät je Ziel“).
//!
//! - Bestätigen setzt `aktiv`, `bestaetigt_*` und das Ende auf 72 h ab jetzt; dieselbe Route
//!   ändert an einem schon aktiven Helfer Ziel, Person und Ortungsrolle, ohne das Ende zu
//!   verschieben.
//! - Höchstens ein Ortungsgerät je Einheit und je Fahrzeug: die Teilindizes
//!   `ux_helfer_ortung_*` (Migration 0377) sichern es; [`bestaetigen`] prüft vorher und nennt den
//!   bisherigen Halter. Mit `ersetzen` verliert er die Rolle in derselben Transaktion.
//! - Die Kraft ordnet nur die Leitung zu: eine vorhandene (`person_id`), ein disponierter
//!   Stammsatz (`personal_id`) oder eine Ad-hoc-Kraft aus dem Profil (`admit`, LLH-2391), in
//!   derselben Transaktion. Zuordnen ist kein Orten: ob die Position an die Person geht, regeln
//!   „Mich als Person orten“ und „Auch Personen orten“ der Organisation (`position.rs`).
//! - Eine neue Kraft kommt an ihren [`Platz`]: an die Einheit des Ziels bzw. als Besatzung auf
//!   das Fahrzeug des Ziels und an dessen Einheit, wie `kraefte_disposition` mit Fahrzeug.
//! - `admit` ist idempotent: trägt die Kopplung schon eine aktive Kraft (wiederholtes erstes
//!   Bestätigen, Ändern mit vorgewählter Aufnahme), bleibt sie, ohne zweite Kraft und ohne
//!   zweiten Aufnahme-Eintrag. Sie wird dabei nicht umgesetzt, auch wenn das Ziel eine andere
//!   Einheit ist; das bleibt Sache der Personalverwaltung. Eine entlassene oder stornierte Kraft
//!   ersetzt die Aufnahme durch eine neue.
//! - Ist die bisherige Kraft inzwischen entlassen oder storniert und kommt sie als `person_id`
//!   wieder (Dialog „Ändern“), endet die Zuordnung, statt mit 422 abzulehnen; eine andere
//!   entlassene Kraft bleibt 422.
//! - Ortungsgerät wird nur, wer „Mich orten lassen“ gewählt hat (422 `tracking_not_requested`),
//!   und nur mit Ziel.

use super::HelferStatus;
use crate::error::AppError;
use crate::geraet::repo::{self as geraet_repo, HelferZielSpalte, KopplungEreignis};
use crate::ortung::{self, Ortungsziel};
use crate::personal::disposition_repo::{self, AdhocDaten};
use sqlx::SqliteConnection;

/// Technische Höchstdauer einer bestätigten Helfer-Kopplung ab der Bestätigung (Spec „Dauer“).
pub const BESTAETIGT_STUNDEN: i64 = 72;

/// Stand einer Helfer-Kopplung für die Schreibwege der Leitung.
#[derive(sqlx::FromRow)]
pub struct HelferStand {
    pub id: i64,
    pub einsatz_id: i64,
    pub anzeigename: String,
    pub helfer_zustand: String,
    /// Nicht widerrufen und nicht abgelaufen.
    pub offen: bool,
    pub einheit_id: Option<i64>,
    pub fahrzeug_id: Option<i64>,
    pub person_id: Option<i64>,
    /// Die Kraft hat „Mich orten lassen“ gewählt; nur dann wird sie Ortungsgerät.
    pub ortung_gewuenscht: bool,
    /// Qualifikationen des Profils, kommagetrennt (Vorgabe der Funktion bei der Aufnahme).
    pub qualifikationen: Option<String>,
}

impl HelferStand {
    pub fn ziel(&self) -> Option<HelferZielSpalte> {
        match (self.einheit_id, self.fahrzeug_id) {
            (Some(id), _) => Some(HelferZielSpalte::Einheit(id)),
            (None, Some(id)) => Some(HelferZielSpalte::Fahrzeug(id)),
            (None, None) => None,
        }
    }

    pub fn ist_unbestaetigt(&self) -> bool {
        self.offen && self.helfer_zustand == HelferStatus::Unbestaetigt.as_str()
    }

    /// Im Zustand `unbestaetigt`, gleich ob die Kopplung noch offen ist: kein Mensch hat sie
    /// bestätigt (LLH-2193).
    pub fn has_unbestaetigt_zustand(&self) -> bool {
        self.helfer_zustand == HelferStatus::Unbestaetigt.as_str()
    }

    pub fn ist_aktiv(&self) -> bool {
        self.offen && self.helfer_zustand == HelferStatus::Aktiv.as_str()
    }
}

/// Lädt eine Helfer-Kopplung des Einsatzes; eine fremde oder eine andere Ansicht ist 404.
pub async fn stand(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    kopplung_id: i64,
) -> Result<HelferStand, AppError> {
    sqlx::query_as(
        "SELECT id, einsatz_id, COALESCE(anzeigename, bezeichnung) AS anzeigename, helfer_zustand, \
                (widerrufen_at IS NULL AND laeuft_ab_at > datetime('now')) AS offen, \
                einheit_id, fahrzeug_id, person_id, ortung_gewuenscht <> 0 AS ortung_gewuenscht, \
                qualifikationen \
         FROM geraet_kopplung WHERE id = ? AND einsatz_id = ? AND ansicht = 'helfer'",
    )
    .bind(kopplung_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Name des Ziels für das ETB: Name der Einheit bzw. Funkrufname des Fahrzeugs.
pub async fn ziel_name(
    conn: &mut SqliteConnection,
    ziel: HelferZielSpalte,
) -> Result<String, AppError> {
    let name: Option<String> = match ziel {
        HelferZielSpalte::Einheit(id) => {
            sqlx::query_scalar("SELECT name FROM einsatz_einheit WHERE id = ?")
                .bind(id)
                .fetch_optional(&mut *conn)
                .await?
        }
        HelferZielSpalte::Fahrzeug(id) => {
            sqlx::query_scalar(concat!(
                "SELECT ",
                crate::fahrzeug::funkrufname_anzeige_sql!("ef"),
                " FROM einsatz_fahrzeug ef WHERE ef.id = ?"
            ))
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?
        }
    };
    Ok(name.unwrap_or_default())
}

/// Wo eine neue Kraft der Bestätigung hinkommt: an die Einheit des Ziels, bzw. als Besatzung
/// auf das Fahrzeug des Ziels und an die Einheit dieses Fahrzeugs (wie
/// `kraefte_disposition::Ziel` mit Fahrzeug und dessen Einheit). Ohne Ziel nirgends hin.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Platz {
    pub einheit_id: Option<i64>,
    pub fahrzeug_id: Option<i64>,
}

impl Platz {
    /// Ob dieser Platz ein Zielmodul braucht, das `geprueft` nicht gebraucht hat (Einheiten bzw.
    /// Fahrzeuge): dann hat sich das Ziel seit der Prüfung der Modulfreigabe geändert.
    pub fn braucht_mehr_als(&self, geprueft: &Platz) -> bool {
        (self.einheit_id.is_some() && geprueft.einheit_id.is_none())
            || (self.fahrzeug_id.is_some() && geprueft.fahrzeug_id.is_none())
    }
}

/// Der [`Platz`] einer neuen Kraft für `ziel`. Ein fremdes Fahrzeug hat keinen (die Prüfung des
/// Ziels meldet es).
pub async fn platz_der_kraft(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: Option<HelferZielSpalte>,
) -> Result<Platz, AppError> {
    Ok(match ziel {
        None => Platz::default(),
        Some(HelferZielSpalte::Einheit(id)) => Platz {
            einheit_id: Some(id),
            fahrzeug_id: None,
        },
        Some(HelferZielSpalte::Fahrzeug(id)) => {
            let einheit: Option<Option<i64>> = sqlx::query_scalar(
                "SELECT einheit_id FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?",
            )
            .bind(id)
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?;
            Platz {
                einheit_id: einheit.flatten(),
                fahrzeug_id: Some(id),
            }
        }
    })
}

/// Ob die Kraft `ep_id` des Einsatzes noch aktiv ist (nicht entlassen, nicht storniert, nicht
/// gelöscht).
async fn kraft_aktiv(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ep_id: i64,
) -> Result<bool, AppError> {
    match disposition_repo::lebenszustand_tx(conn, einsatz_id, ep_id).await {
        Ok(ende) => Ok(ende.is_none()),
        Err(AppError::NotFound) => Ok(false),
        Err(e) => Err(e),
    }
}

/// Prüft die Person: eine nicht entlassene Kraft dieses Einsatzes (sonst 422). Liefert ihren
/// Namen.
async fn pruefe_person(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person_id: i64,
) -> Result<String, AppError> {
    let name: Option<String> = sqlx::query_scalar(
        "SELECT COALESCE(p.name, ep.snap_name, '') FROM einsatz_personal ep \
         LEFT JOIN personal p ON p.id = ep.personal_id \
         WHERE ep.id = ? AND ep.einsatz_id = ? AND ep.beendet_als IS NULL",
    )
    .bind(person_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    name.ok_or_else(|| {
        AppError::UnprocessableEntity("Die Person gehört nicht zu diesem Einsatz".into())
    })
}

/// Eine Person ortet höchstens eine offene Helfer-Kopplung (422): zwei Handys ließen ihre
/// Position springen, und das Ende des einen löschte, was das andere schreibt.
async fn fordere_person_frei(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    person_id: i64,
) -> Result<(), AppError> {
    let belegt: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM geraet_kopplung WHERE ansicht = 'helfer' AND person_id = ? \
           AND id <> ? AND widerrufen_at IS NULL AND laeuft_ab_at > datetime('now'))",
    )
    .bind(person_id)
    .bind(kopplung_id)
    .fetch_one(&mut *conn)
    .await?;
    if belegt {
        return Err(AppError::UnprocessableEntity(
            "Diese Person ist schon einem anderen Helfer zugeordnet".into(),
        ));
    }
    Ok(())
}

/// Die Kraft, die die Bestätigung dem Helfer zuordnet (höchstens eine Angabe des Bodys).
#[derive(Debug, Clone)]
pub enum KraftWahl {
    /// Keine: eine bisherige Zuordnung endet.
    Keine,
    /// Eine nicht entlassene Kraft des Einsatzes (`einsatz_personal.id`).
    Vorhanden(i64),
    /// Eine Ad-hoc-Kraft aus dem Profil anlegen („Als Kraft aufnehmen“).
    Aufnahme(Aufnahme),
    /// Einen Stammsatz der Organisation (`personal.id`) disponieren.
    Stammsatz(i64),
}

/// Angaben der Aufnahme als Ad-hoc-Kraft, schon geprüft.
#[derive(Debug, Clone)]
pub struct Aufnahme {
    /// Wire-Wert einer [`crate::staerke::StaerkePosition`].
    pub staerke_position: Option<String>,
    /// Die mitgeschickte Funktion; fehlt sie, gilt [`funktion_aus_profil`].
    pub funktion: Option<String>,
    /// Aktive Qualifikationen der Organisation in Katalogreihenfolge (`sortier`, `id`); nur
    /// gebraucht, wenn `funktion` fehlt.
    pub katalog: Vec<String>,
}

/// Vorgabe der Funktion einer aufgenommenen Kraft (LLH-2391): die erste Qualifikation des
/// Profils in Katalogreihenfolge (Groß- und Kleinschreibung egal, Schreibweise des Katalogs),
/// sonst die erste des Profils; `None` ohne Qualifikation.
pub fn funktion_aus_profil(profil: &[&str], katalog: &[String]) -> Option<String> {
    let klein: Vec<String> = profil.iter().map(|q| q.trim().to_lowercase()).collect();
    katalog
        .iter()
        .find(|k| klein.contains(&k.trim().to_lowercase()))
        .cloned()
        .or_else(|| profil.first().map(|q| q.trim().to_string()))
}

/// Die Qualifikationen eines gespeicherten Profils (kommagetrennt, Label ohne Komma).
fn profil_labels(qualifikationen: Option<&str>) -> Vec<&str> {
    qualifikationen
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .collect()
}

/// Eingabe von [`bestaetigen`], das Ziel schon gegen den Einsatz geprüft.
pub struct Bestaetigung {
    /// `None`: der Helfer hat kein Ziel (Selbstanmeldung ohne Ziel) und die Leitung gibt keins.
    pub ziel: Option<HelferZielSpalte>,
    pub kraft: KraftWahl,
    /// Organisation des Einsatzes (Status und Stammsatz einer neuen Kraft).
    pub org_id: i64,
    pub ortungsgeraet: bool,
    /// Das bisherige Ortungsgerät des Ziels verliert die Rolle.
    pub ersetzen: bool,
    pub von: i64,
}

/// Eine Kraft, die die Bestätigung angelegt oder disponiert hat.
pub struct NeueKraft {
    pub ep_id: i64,
    /// Die Einheit, der sie zugeordnet wurde ([`Platz`]).
    pub einheit_id: Option<i64>,
    /// Das Fahrzeug, auf dem sie Besatzung wurde ([`Platz`]).
    pub fahrzeug_id: Option<i64>,
    /// Ad-hoc aus dem Profil aufgenommen (sonst ein disponierter Stammsatz).
    pub aufgenommen: bool,
}

/// Ergebnis von [`bestaetigen`].
pub enum Bestaetigt {
    /// Geschrieben. `ziel_name`: fehlt ohne Ziel; `person_name`: Name einer vorhandenen oder
    /// disponierten Kraft; `ersetzt`: Anzeigename des bisherigen Ortungsgeräts; `alte_person`:
    /// die Person, deren Position gelöscht wurde, weil sie nicht mehr zugeordnet ist; `kraft`:
    /// die neue Kraft.
    Ja {
        erstmals: bool,
        ziel_name: Option<String>,
        person_name: Option<String>,
        ersetzt: Option<String>,
        alte_person: Option<i64>,
        kraft: Option<NeueKraft>,
    },
    /// Das Ziel hat schon ein Ortungsgerät; nichts geschrieben.
    Belegt { halter: i64 },
    /// Ortungsgerät, aber die Kraft hat „Mich orten lassen“ nicht gewählt (422
    /// `tracking_not_requested`): die App sendet dann nicht. Nichts geschrieben.
    OrtungNichtGewuenscht,
}

/// Legt die Ad-hoc-Kraft der Aufnahme an (ein Schritt der Transaktion): Name aus dem Profil,
/// Funktion nach [`funktion_aus_profil`], Zeitachse des Initialstatus, dann an ihren [`Platz`]
/// (Einheit, Besatzung) in der Reihenfolge von `kraefte_disposition::disponiere_personal_tx`.
async fn aufnehmen_tx(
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
async fn stammsatz_tx(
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

/// Satz zum Ortungsgerät am Ende eines ETB-Texts (leer ohne Ortungsrolle).
pub(super) fn ortungsgeraet_satz(
    ziel_name: Option<&str>,
    ortungsgeraet: bool,
    ersetzt: Option<&str>,
) -> String {
    match (ortungsgeraet, ziel_name, ersetzt) {
        (true, Some(ziel), Some(alt)) => format!(" Ortungsgerät für {ziel}, ersetzt „{alt}“."),
        (true, Some(ziel), None) => format!(" Ortungsgerät für {ziel}."),
        _ => String::new(),
    }
}

/// ETB-Text einer Bestätigung oder Änderung (ohne Aufnahme als Kraft). Ohne Ziel fehlt „für …“.
pub fn etb_text(
    anzeigename: &str,
    leitung: &str,
    erstmals: bool,
    ziel_name: Option<&str>,
    person_name: Option<&str>,
    ortungsgeraet: bool,
    ersetzt: Option<&str>,
) -> String {
    let wofuer = match (ziel_name, person_name) {
        (Some(z), Some(p)) => format!(" für {z} (Person {p})"),
        (Some(z), None) => format!(" für {z}"),
        (None, Some(p)) => format!(" (Person {p})"),
        (None, None) => String::new(),
    };
    let was = if erstmals { "bestätigt" } else { "geändert" };
    let mut text = format!("Helfer „{anzeigename}“{wofuer} {was} von {leitung}.");
    text.push_str(&ortungsgeraet_satz(ziel_name, ortungsgeraet, ersetzt));
    text
}

/// ETB-Text einer Bestätigung mit Aufnahme als Kraft (LLH-2391, Spec „Helfer <Name> bestätigt,
/// als Kraft aufgenommen (<Einheit>)“): wie [`etb_text`] mit der Leitung, an einem schon aktiven
/// Helfer „geändert“, dazu das Ziel in Klammern; ohne Ziel fehlt die Klammer. Kein Telefon und
/// keine Qualifikationen.
pub fn etb_text_aufnahme(
    anzeigename: &str,
    leitung: &str,
    erstmals: bool,
    ziel_name: Option<&str>,
    ortungsgeraet: bool,
    ersetzt: Option<&str>,
) -> String {
    let was = if erstmals { "bestätigt" } else { "geändert" };
    let wo = ziel_name.map(|z| format!(" ({z})")).unwrap_or_default();
    let mut text =
        format!("Helfer „{anzeigename}“ {was} von {leitung}, als Kraft aufgenommen{wo}.");
    text.push_str(&ortungsgeraet_satz(ziel_name, ortungsgeraet, ersetzt));
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn etb_text_nennt_ziel_person_und_ersatz() {
        assert_eq!(
            etb_text(
                "Max M.",
                "Leitung",
                true,
                Some("San-Trupp 2"),
                None,
                false,
                None
            ),
            "Helfer „Max M.“ für San-Trupp 2 bestätigt von Leitung."
        );
        assert_eq!(
            etb_text("B", "L", false, Some("RTW 1"), Some("Erika"), true, Some("A")),
            "Helfer „B“ für RTW 1 (Person Erika) geändert von L. Ortungsgerät für RTW 1, ersetzt „A“."
        );
        assert_eq!(
            etb_text("Max M.", "L", true, None, None, false, None),
            "Helfer „Max M.“ bestätigt von L."
        );
    }

    #[test]
    fn etb_text_aufnahme_wie_vorgegeben() {
        assert_eq!(
            etb_text_aufnahme("Max M.", "Leitung", true, Some("San-Trupp 2"), false, None),
            "Helfer „Max M.“ bestätigt von Leitung, als Kraft aufgenommen (San-Trupp 2)."
        );
        assert_eq!(
            etb_text_aufnahme("Max M.", "L", false, Some("RTW 1"), true, None),
            "Helfer „Max M.“ geändert von L, als Kraft aufgenommen (RTW 1). Ortungsgerät für RTW 1."
        );
        assert_eq!(
            etb_text_aufnahme("Max M.", "L", true, None, false, None),
            "Helfer „Max M.“ bestätigt von L, als Kraft aufgenommen."
        );
    }

    #[test]
    fn funktion_aus_profil_folgt_dem_katalog() {
        let katalog: Vec<String> = ["Sanitäter", "Truppführer", "Gruppenführer"]
            .map(String::from)
            .to_vec();
        assert_eq!(
            funktion_aus_profil(&["Gruppenführer", "sanitäter"], &katalog).as_deref(),
            Some("Sanitäter"),
            "erste in Katalogreihenfolge, Schreibweise des Katalogs"
        );
        assert_eq!(
            funktion_aus_profil(&["Kochen", "Truppführer"], &katalog).as_deref(),
            Some("Truppführer")
        );
        assert_eq!(
            funktion_aus_profil(&["Kochen", "Fahren"], &katalog).as_deref(),
            Some("Kochen"),
            "ohne Treffer die erste des Profils"
        );
        assert_eq!(funktion_aus_profil(&[], &katalog), None);
        assert_eq!(
            profil_labels(Some("Sanitäter, Kochen,,")),
            vec!["Sanitäter", "Kochen"]
        );
        assert!(profil_labels(None).is_empty());
    }
}
