//! Stand der eigenen Patienten für die Sichtung am Handy (Zunder LLH-2451, Entwurf LLH-2451,
//! Variante B „abholen“).
//!
//! Nach dem Senden ändert der Hub die Personen weiter: Nachsichtung an der Patientenablage,
//! Storno einer Doppelerfassung, Abtransport. Das Handy holt dafür den Stand seiner eigenen
//! Patienten ab (`POST …/triage/state`). Gefunden wird eine Person nur über die Kennungen, die das
//! Handy selbst erzeugt hat (Patienten- oder Sichtungs-`client_id`, wie beim Senden,
//! [`super::sichtung::bekannte_person_id`]); unbekannte Kennungen fallen still heraus. Keine Suche
//! über PAT-Nummern.
//!
//! Die Antwort trägt nur Registriernummer, aktuelle Kategorie mit Zeit, Storno und Verbleib, keine
//! Namen, Transportziele, Notizen oder Fundorte. Gelesen wird nur: kein ETB-Eintrag, kein
//! Live-Ereignis, kein Log mit Personendaten.

use crate::error::AppError;
use crate::person::{registrier_anzeige, Sichtungskategorie};
use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use std::collections::HashSet;
use utoipa::ToSchema;

use super::sichtung::{bekannte_person_id, ANWESEND, PATIENTEN_MAX, SICHTUNGEN_MAX};

/// Body des Abholens (`POST …/triage/state`).
#[derive(Debug, Deserialize, ToSchema)]
pub struct StandBody {
    pub patients: Vec<StandEingabe>,
}

/// Ein Patient des Handys: seine `client_id` und die seiner schon quittierten Sichtungen.
#[derive(Debug, Deserialize, ToSchema)]
pub struct StandEingabe {
    pub client_id: String,
    #[serde(default)]
    pub triage_ids: Vec<String>,
}

/// Ein geprüfter Patient des Abholens.
#[derive(Debug)]
pub struct StandAnfrage {
    pub client_id: String,
    pub sichtungen: Vec<String>,
}

/// Wo die Person aus Sicht des Hubs ist.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Aufenthalt {
    /// Vor Ort (auch mit angemeldetem, noch nicht abgefahrenem Transport).
    Present,
    /// Abtransportiert oder übergeben (Transport oder Verbleib des Leichnams).
    Transported,
    /// Abgemeldet, entlassen oder in einer Notunterkunft.
    Discharged,
    /// Vermisst.
    Missing,
}

/// Stand einer Person für den Patienten des Handys.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct PatientStand {
    pub client_id: String,
    /// Registriernummer im Hub („R-012“).
    pub registration_number: String,
    /// Aktuelle Kategorie im Hub (jüngste Sichtung); `null` = betroffen, nicht gesichtet.
    pub category: Option<Sichtungskategorie>,
    /// Zeitpunkt der aktuellen Sichtung auf der Uhr des Servers (RFC 3339, UTC).
    pub triaged_at: Option<String>,
    /// Die aktuelle Sichtung ist eine des Handys (eine der genannten `triage_ids`).
    pub own: bool,
    /// Im Hub storniert.
    pub cancelled: bool,
    pub whereabouts: Aufenthalt,
    /// Der Hub nimmt eine weitere Sichtung an (nicht storniert, Status anwesend); sonst
    /// quittiert er sie als `cancelled` bzw. `not_present`.
    pub accepts_triage: bool,
}

/// Antwort des Abholens (200).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct StandAntwort {
    /// Uhr des Servers; das Handy rechnet `triaged_at` damit auf seine Uhr um.
    pub server_time: String,
    pub patients: Vec<PatientStand>,
}

/// Eine Kennung des Handys: nur eine UUID (beide Apps erzeugen sie zufällig), damit sich keine
/// Person über eine erratene kurze Kennung lesen lässt.
fn uuid_kennung(roh: &str) -> Result<String, AppError> {
    let s = roh.trim();
    uuid::Uuid::try_parse(s)
        .map(|_| s.to_string())
        .map_err(|_| AppError::Validation("client_id ist keine UUID".into()))
}

/// Prüft den Body: höchstens [`PATIENTEN_MAX`] Patienten mit je höchstens [`SICHTUNGEN_MAX`]
/// Sichtungen, alle Kennungen UUIDs, keine Patientenkennung doppelt (400).
pub fn pruefe(body: StandBody) -> Result<Vec<StandAnfrage>, AppError> {
    if body.patients.len() > PATIENTEN_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {PATIENTEN_MAX} Patienten je Abfrage"
        )));
    }
    let mut gesehen = HashSet::new();
    let mut anfragen = Vec::with_capacity(body.patients.len());
    for p in body.patients {
        let pid = uuid_kennung(&p.client_id)?;
        if !gesehen.insert(pid.clone()) {
            return Err(AppError::Validation(format!(
                "Patient {pid}: client_id doppelt"
            )));
        }
        if p.triage_ids.len() > SICHTUNGEN_MAX {
            return Err(AppError::Validation(format!(
                "Patient {pid}: höchstens {SICHTUNGEN_MAX} Sichtungen"
            )));
        }
        let sichtungen = p
            .triage_ids
            .iter()
            .map(|s| uuid_kennung(s))
            .collect::<Result<Vec<_>, _>>()?;
        anfragen.push(StandAnfrage {
            client_id: pid,
            sichtungen,
        });
    }
    Ok(anfragen)
}

/// Bildet den Aufenthalt aus Status und aktuellem Verbleib (Art, Status) der Person.
pub fn aufenthalt(
    status: &str,
    verbleib_art: Option<&str>,
    verbleib_status: Option<&str>,
) -> Aufenthalt {
    match status {
        "vermisst" => return Aufenthalt::Missing,
        "abgemeldet" => return Aufenthalt::Discharged,
        _ => {}
    }
    match (verbleib_art, verbleib_status) {
        (Some("transport" | "verstorben"), Some("abtransportiert" | "uebergeben")) => {
            Aufenthalt::Transported
        }
        (Some("entlassung" | "notunterkunft"), _) => Aufenthalt::Discharged,
        _ => Aufenthalt::Present,
    }
}

#[derive(sqlx::FromRow)]
struct PersonStandZeile {
    registrier_nr: i64,
    status: String,
    storniert: bool,
    verbleib_art: Option<String>,
    verbleib_status: Option<String>,
}

#[derive(sqlx::FromRow)]
struct SichtungZeile {
    kategorie: Sichtungskategorie,
    gesichtet_at: String,
    client_id: Option<String>,
}

fn rfc3339(gespeichert: &str) -> Option<String> {
    crate::zeit::parse(gespeichert).map(|t| t.and_utc().to_rfc3339_opts(SecondsFormat::Secs, true))
}

/// Liest den Stand der genannten Patienten im Einsatz (nach
/// [`super::sichtung::pruefe_ziel_tx`] auf derselben Verbindung). Reihenfolge wie die Anfrage;
/// was der Einsatz nicht kennt, fehlt.
pub async fn lesen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    anfragen: &[StandAnfrage],
    jetzt: DateTime<Utc>,
) -> Result<StandAntwort, AppError> {
    let mut patienten = Vec::with_capacity(anfragen.len());
    for a in anfragen {
        let sichtungen: Vec<&str> = a.sichtungen.iter().map(String::as_str).collect();
        let Some(person_id) =
            bekannte_person_id(conn, einsatz_id, &a.client_id, &sichtungen).await?
        else {
            continue;
        };
        let Some(p): Option<PersonStandZeile> = sqlx::query_as(
            "SELECT registrier_nr, status, storniert_at IS NOT NULL AS storniert, \
                    aktuelle_verbleib_art AS verbleib_art, \
                    aktueller_verbleib_status AS verbleib_status \
             FROM einsatz_person WHERE einsatz_id = ? AND id = ?",
        )
        .bind(einsatz_id)
        .bind(person_id)
        .fetch_optional(&mut *conn)
        .await?
        else {
            continue;
        };
        let aktuell: Option<SichtungZeile> = sqlx::query_as(
            "SELECT kategorie, gesichtet_at, client_id FROM person_sichtung \
             WHERE einsatz_id = ? AND person_id = ? ORDER BY gesichtet_at DESC, id DESC LIMIT 1",
        )
        .bind(einsatz_id)
        .bind(person_id)
        .fetch_optional(&mut *conn)
        .await?;
        let own = aktuell
            .as_ref()
            .and_then(|s| s.client_id.as_deref())
            .is_some_and(|cid| a.sichtungen.iter().any(|s| s == cid));
        patienten.push(PatientStand {
            client_id: a.client_id.clone(),
            registration_number: registrier_anzeige(p.registrier_nr),
            category: aktuell.as_ref().map(|s| s.kategorie),
            triaged_at: aktuell.as_ref().and_then(|s| rfc3339(&s.gesichtet_at)),
            own,
            cancelled: p.storniert,
            whereabouts: aufenthalt(
                &p.status,
                p.verbleib_art.as_deref(),
                p.verbleib_status.as_deref(),
            ),
            accepts_triage: !p.storniert && ANWESEND.contains(&p.status.as_str()),
        });
    }
    Ok(StandAntwort {
        server_time: jetzt.to_rfc3339_opts(SecondsFormat::Secs, true),
        patients: patienten,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn body(v: serde_json::Value) -> StandBody {
        serde_json::from_value(v).unwrap()
    }

    const P: &str = "11111111-1111-4111-8111-111111111111";
    const S: &str = "22222222-2222-4222-8222-222222222222";

    /// Den Body, den die Apps aus der Sichtungslage bauen (Abschnitt `stand` der gemeinsamen
    /// Fälle), nimmt der Hub an.
    #[test]
    fn stand_faelle_der_apps_bestehen_die_pruefung() {
        let pfad = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/src-tauri/faelle/helfer-sichtung.json"
        );
        let faelle: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(pfad).unwrap()).unwrap();
        let mut geprueft = 0;
        for f in faelle["stand"].as_array().unwrap() {
            if f["body"].is_null() {
                continue;
            }
            let b: StandBody = serde_json::from_value(f["body"].clone())
                .unwrap_or_else(|e| panic!("{}: {e}", f["beschreibung"]));
            let anzahl = b.patients.len();
            let anfragen = pruefe(b).unwrap_or_else(|e| panic!("{}: {e:?}", f["beschreibung"]));
            assert_eq!(anfragen.len(), anzahl);
            geprueft += 1;
        }
        assert!(geprueft >= 3, "zu wenige Bodys: {geprueft}");
    }

    #[test]
    fn pruefe_nimmt_uuids_und_weist_doppelte_ab() {
        let a = pruefe(body(
            json!({"patients": [{"client_id": P, "triage_ids": [S]}]}),
        ))
        .unwrap();
        assert_eq!(a.len(), 1);
        assert_eq!(a[0].sichtungen, vec![S.to_string()]);
        assert!(pruefe(body(json!({"patients": [
            {"client_id": P}, {"client_id": P}
        ]})))
        .is_err());
        assert!(pruefe(body(json!({"patients": [{"client_id": "x"}]}))).is_err());
        assert!(pruefe(body(
            json!({"patients": [{"client_id": P, "triage_ids": ["y"]}]})
        ))
        .is_err());
    }

    #[test]
    fn pruefe_begrenzt_die_menge() {
        let viele: Vec<_> = (0..=PATIENTEN_MAX)
            .map(|i| json!({"client_id": format!("00000000-0000-4000-8000-{i:012}")}))
            .collect();
        assert!(pruefe(body(json!({ "patients": viele }))).is_err());
        let ids: Vec<_> = (0..=SICHTUNGEN_MAX)
            .map(|i| format!("00000000-0000-4000-8000-{i:012}"))
            .collect();
        assert!(pruefe(body(
            json!({"patients": [{"client_id": P, "triage_ids": ids}]})
        ))
        .is_err());
    }

    #[test]
    fn aufenthalt_aus_status_und_verbleib() {
        use Aufenthalt::*;
        assert_eq!(aufenthalt("betroffen", None, None), Present);
        assert_eq!(aufenthalt("vermisst", None, None), Missing);
        assert_eq!(
            aufenthalt("abgemeldet", Some("transport"), Some("abtransportiert")),
            Discharged
        );
        assert_eq!(
            aufenthalt("betroffen", Some("transport"), Some("angemeldet")),
            Present
        );
        assert_eq!(
            aufenthalt("betroffen", Some("transport"), Some("abtransportiert")),
            Transported
        );
        assert_eq!(
            aufenthalt("betroffen", Some("transport"), Some("uebergeben")),
            Transported
        );
        assert_eq!(
            aufenthalt("verstorben", Some("verstorben"), Some("abtransportiert")),
            Transported
        );
        assert_eq!(
            aufenthalt("betroffen", Some("entlassung"), None),
            Discharged
        );
        assert_eq!(
            aufenthalt("betroffen", Some("notunterkunft"), None),
            Discharged
        );
        assert_eq!(aufenthalt("betroffen", Some("vor_ort"), None), Present);
    }

    #[test]
    fn zeit_als_rfc3339() {
        assert_eq!(
            rfc3339("2026-12-17 14:02:00").as_deref(),
            Some("2026-12-17T14:02:00Z")
        );
    }
}
