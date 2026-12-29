//! Sichtungen aus der Helfer-App (Zunder LLH-2444, ADR-0156, ADR-0184, Entwurf LLH-2443).
//!
//! Ersteintreffende sichten auf dem eigenen Handy, auch ohne Hub und ohne Einsatz. Später sendet
//! die App die gesammelten Patienten und Sichtungen an einen Einsatz ihrer Organisation. Dieses
//! Modul prüft eine Sendung ([`pruefe`]), bereitet PAT-Nummern auf ([`normalisiere_pat_nummer`]),
//! rechnet die Uhr des Handys um ([`korrigiere`]) und bildet den einen ETB-Eintrag je Sendung
//! ([`etb_text`]).
//!
//! Regeln: Eine vorläufige Nummer (ohne Tasche) wird nie über die Nummer mit einer anderen Person
//! zusammengelegt, nur über die eigene `client_id`. „Betroffen, nicht gesichtet“ (`category:
//! null`) gibt es nur als erste Sichtung eines Patienten (E17). Kein Log mit Nummer, Notiz, Name
//! oder Koordinate.

use crate::error::AppError;
use crate::person::{registrier_anzeige, Sichtungskategorie, PAT_NUMMER_MAX};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use std::collections::HashSet;
use utoipa::ToSchema;

/// Höchstens so viele Patienten je Sendung.
pub const PATIENTEN_MAX: usize = 500;

/// Höchstens so viele Sichtungen je Patient.
pub const SICHTUNGEN_MAX: usize = 50;

/// Längste Notiz in Zeichen.
pub const NOTIZ_MAX: usize = 200;

/// Body einer Sendung (`POST …/triage`). Serialisierbar, weil der Hub eine Sendung an einen
/// Einsatz, den ein ELW führt, in dieser Form weiterreicht (LLH-2450, ADR-0184).
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SendungBody {
    /// Uhrzeit des Handys beim Senden; daraus der Versatz zur Uhr des Servers (E10).
    pub sent_at: String,
    /// Name „gesichtet von“ aus dem Profil; am geteilten Gerät leer. Über die Helfer-Kopplung
    /// gilt der Anzeigename der Kopplung.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub triaged_by: Option<String>,
    pub patients: Vec<PatientEingabe>,
}

/// Ein Patient der Sendung.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct PatientEingabe {
    pub client_id: String,
    /// PAT-Nummer der Tasche oder vorläufige Nummer des Handys.
    pub number: String,
    pub number_kind: NummerArt,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lat: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lon: Option<f64>,
    pub triages: Vec<SichtungEingabe>,
}

/// Eine Sichtung eines Patienten.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SichtungEingabe {
    pub client_id: String,
    /// `sk1` … `sk4`, `tot`, `unverletzt`; `null` = betroffen, nicht gesichtet (nur zuerst).
    #[serde(default)]
    pub category: Option<String>,
    /// Uhrzeit des Handys (ISO-8601).
    pub at: String,
    /// Geführte Vorsichtung (LLH-2449): Kennung des Verfahrens in seiner Fassung, z. B.
    /// `prior-2018` (`crates/lifeline-einsatz/src/helfer/vorsichtung.json`). Nur, wenn die Kategorie der Vorschlag war.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub method: Option<String>,
    /// Schritt, an dem die Checkliste endete, oder `sonst`; nur mit `method`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// Eine kritische Blutung wurde während der Vorsichtung gestoppt; nur mit `method`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bleeding_controlled: Option<bool>,
}

/// Art der Nummer: aus der Patiententasche oder vorläufig vom Handy vergeben.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum NummerArt {
    Pat,
    Provisional,
}

/// Eine geprüfte Sendung: Nummern aufbereitet, Zeiten umgerechnet, Sichtungen nach Zeit.
#[derive(Debug)]
pub struct Sendung {
    pub name: Option<String>,
    pub patienten: Vec<Patient>,
}

#[derive(Debug)]
pub struct Patient {
    pub client_id: String,
    pub nummer: String,
    pub art: NummerArt,
    pub notiz: Option<String>,
    pub lat_lon: Option<(f64, f64)>,
    /// Aufsteigend nach Zeitpunkt, mindestens eine.
    pub sichtungen: Vec<Sichtung>,
}

#[derive(Debug)]
pub struct Sichtung {
    pub client_id: String,
    pub kategorie: Option<Sichtungskategorie>,
    /// Umgerechnet auf die Uhr des Servers, Drahtform UTC.
    pub zeitpunkt: String,
    /// Geführte Vorsichtung (LLH-2449), geprüft gegen `vorsichtung.json`.
    pub vorsichtung: Option<crate::helfer::vorsichtung::Vorsichtung>,
}

/// Bereitet eine PAT-Nummer auf (Antwort Ruben 04.12.: „Vorschlag nehmen“), gleich in App und
/// Hub: aus einer Adresse nur der letzte Pfadteil ohne Abfrage und Anker, dann ohne Leerzeichen
/// und Bindestriche, in Großbuchstaben. Fälle: `src-tauri/faelle/helfer-sichtung.json`.
pub fn normalisiere_pat_nummer(roh: &str) -> String {
    let roh = roh.trim();
    let teil = if roh.contains("://") {
        let ohne = roh.split(['?', '#']).next().unwrap_or("");
        ohne.rsplit('/').find(|s| !s.is_empty()).unwrap_or("")
    } else {
        roh
    };
    teil.chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .flat_map(char::to_uppercase)
        .collect()
}

/// SQL-Ausdruck, der eine gespeicherte `pat_nummer` wie [`normalisiere_pat_nummer`] ohne den
/// Adressteil aufbereitet (am Hub steht nie eine Adresse).
pub const PAT_NUMMER_SQL: &str = "UPPER(REPLACE(REPLACE(REPLACE(REPLACE(TRIM(pat_nummer), \
     ' ', ''), '-', ''), char(9), ''), char(10), ''))";

fn zeit_utc(roh: &str, was: &str) -> Result<DateTime<Utc>, AppError> {
    let normal = crate::etb::normalisiere_zeit(roh.trim())
        .map_err(|_| AppError::Validation(format!("Ungültiger Zeitpunkt in {was}")))?;
    crate::zeit::parse(&normal)
        .map(|t| t.and_utc())
        .ok_or_else(|| AppError::Validation(format!("Ungültiger Zeitpunkt in {was}")))
}

/// Rechnet einen Zeitpunkt des Handys auf die Uhr des Servers um (E10): Versatz = `jetzt` −
/// `sent_at`, auf den Zeitpunkt addiert, danach höchstens `jetzt`. Keine Untergrenze: eine
/// Sichtung vor dem Einsatzbeginn behält ihre echte Zeit.
pub fn korrigiere(
    zeitpunkt: &str,
    sent_at: &str,
    jetzt: DateTime<Utc>,
) -> Result<String, AppError> {
    let gesendet = zeit_utc(sent_at, "sent_at")?;
    let t = zeit_utc(zeitpunkt, "at")?;
    let korrigiert = t + (jetzt - gesendet);
    Ok(crate::zeit::formatiere_utc(korrigiert.min(jetzt)))
}

fn abgewiesen(patient: &str, grund: &str) -> AppError {
    AppError::Validation(format!("Patient {patient}: {grund}"))
}

fn client_id(roh: &str) -> Result<String, AppError> {
    crate::routen_support::parse_client_id(Some(roh))?
        .ok_or_else(|| AppError::Validation("client_id fehlt".into()))
}

/// Prüft eine Sendung als Ganzes: ein ungültiger Patient weist alles ab (400), der Text nennt
/// seine `client_id`.
pub fn pruefe(body: SendungBody, jetzt: DateTime<Utc>) -> Result<Sendung, AppError> {
    pruefe_mit(body, jetzt, true)
}

/// Prüft ein Stück, das der Hub weiterreicht (LLH-2450, ADR-0184), wie [`pruefe`], aber ohne
/// Versatz: Der Hub hat die Zeiten beim Empfang schon auf seine Uhr umgerechnet (E10). Später als
/// `jetzt` wird keine.
pub fn pruefe_vermittelt(body: SendungBody, jetzt: DateTime<Utc>) -> Result<Sendung, AppError> {
    pruefe_mit(body, jetzt, false)
}

fn pruefe_mit(body: SendungBody, jetzt: DateTime<Utc>, versatz: bool) -> Result<Sendung, AppError> {
    if body.patients.len() > PATIENTEN_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {PATIENTEN_MAX} Patienten je Sendung"
        )));
    }
    let name = match body.triaged_by.as_deref().map(str::trim) {
        Some(n) if !n.is_empty() => {
            if n.chars().count() > crate::helfer::anmeldung::ANZEIGENAME_MAX {
                return Err(AppError::Validation("triaged_by zu lang".into()));
            }
            Some(n.to_string())
        }
        _ => None,
    };
    zeit_utc(&body.sent_at, "sent_at")?;
    let mut patienten_ids = HashSet::new();
    let mut sichtungs_ids = HashSet::new();
    let mut patienten = Vec::with_capacity(body.patients.len());
    for p in body.patients {
        let pid = client_id(&p.client_id)?;
        if !patienten_ids.insert(pid.clone()) {
            return Err(abgewiesen(&pid, "client_id doppelt"));
        }
        let nummer = match p.number_kind {
            NummerArt::Pat => normalisiere_pat_nummer(&p.number),
            NummerArt::Provisional => p.number.trim().to_string(),
        };
        if nummer.is_empty() {
            return Err(abgewiesen(&pid, "Nummer fehlt"));
        }
        if nummer.chars().count() > PAT_NUMMER_MAX {
            return Err(abgewiesen(
                &pid,
                &format!("Nummer länger als {PAT_NUMMER_MAX} Zeichen"),
            ));
        }
        let notiz = p
            .note
            .as_deref()
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_string);
        if notiz
            .as_ref()
            .is_some_and(|n| n.chars().count() > NOTIZ_MAX)
        {
            return Err(abgewiesen(
                &pid,
                &format!("Notiz länger als {NOTIZ_MAX} Zeichen"),
            ));
        }
        let lat_lon = match (p.lat, p.lon) {
            (None, None) => None,
            (Some(lat), Some(lon))
                if (-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon) =>
            {
                Some((lat, lon))
            }
            _ => return Err(abgewiesen(&pid, "Fundort ungültig")),
        };
        if p.triages.is_empty() {
            return Err(abgewiesen(&pid, "keine Sichtung"));
        }
        if p.triages.len() > SICHTUNGEN_MAX {
            return Err(abgewiesen(
                &pid,
                &format!("höchstens {SICHTUNGEN_MAX} Sichtungen"),
            ));
        }
        let mut sichtungen = Vec::with_capacity(p.triages.len());
        for s in p.triages {
            let sid = client_id(&s.client_id)?;
            if !sichtungs_ids.insert(sid.clone()) {
                return Err(abgewiesen(&pid, "client_id einer Sichtung doppelt"));
            }
            let kategorie = match s.category.as_deref() {
                None => None,
                Some(k) => Some(
                    Sichtungskategorie::parse(k)
                        .ok_or_else(|| abgewiesen(&pid, "unbekannte Sichtungskategorie"))?,
                ),
            };
            let vorsichtung = crate::helfer::vorsichtung::pruefe(
                s.method.as_deref(),
                s.reason.as_deref(),
                s.bleeding_controlled,
                s.category.as_deref(),
            )
            .map_err(|grund| abgewiesen(&pid, grund))?;
            sichtungen.push(Sichtung {
                client_id: sid,
                kategorie,
                vorsichtung,
                zeitpunkt: if versatz {
                    korrigiere(&s.at, &body.sent_at, jetzt)
                } else {
                    zeit_utc(&s.at, "at").map(|t| crate::zeit::formatiere_utc(t.min(jetzt)))
                }
                .map_err(|_| abgewiesen(&pid, "Zeitpunkt ungültig"))?,
            });
        }
        sichtungen.sort_by(|a, b| a.zeitpunkt.cmp(&b.zeitpunkt));
        if sichtungen.iter().skip(1).any(|s| s.kategorie.is_none()) {
            return Err(abgewiesen(&pid, "„nicht gesichtet“ nur als erste Sichtung"));
        }
        patienten.push(Patient {
            client_id: pid,
            nummer,
            art: p.number_kind,
            notiz,
            lat_lon,
            sichtungen,
        });
    }
    Ok(Sendung { name, patienten })
}

/// Zahlen einer Sendung für den ETB-Eintrag (E12).
#[derive(Debug, Default)]
pub struct Bilanz {
    /// Neu gespeicherte Sichtungen.
    pub sichtungen: usize,
    /// Registriernummern der neu angelegten Personen.
    pub neu: Vec<i64>,
    /// Bestehende Personen, an die eine Sichtung kam.
    pub ergaenzt: usize,
    /// PAT-Nummern mit mehreren Treffern und die Registriernummern aller Personen damit.
    pub mehrfach: Vec<(String, Vec<i64>)>,
    /// Personen, die mit dieser Sendung neu in SK I sind.
    pub sk1: usize,
    /// Registriernummern bekannter, nicht mehr anwesender Personen mit neuen Sichtungen.
    pub nicht_anwesend: Vec<i64>,
}

fn nummern(nrs: &[i64]) -> String {
    nrs.iter()
        .map(|n| registrier_anzeige(*n))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Der eine ETB-Eintrag je Sendung (E12): „Helfer-App (J. Muster): 8 Sichtungen übernommen,
/// 6 neu (R-012 bis R-017), 2 ergänzt; PAT 12345678 mehrfach: R-012, R-019“.
pub fn etb_text(name: Option<&str>, b: &Bilanz) -> String {
    let mut text = match name {
        Some(n) => format!("Helfer-App ({n}): "),
        None => "Helfer-App: ".to_string(),
    };
    text.push_str(&format!(
        "{} {} übernommen, {} neu",
        b.sichtungen,
        if b.sichtungen == 1 {
            "Sichtung"
        } else {
            "Sichtungen"
        },
        b.neu.len()
    ));
    if !b.neu.is_empty() {
        let mut neu = b.neu.clone();
        neu.sort_unstable();
        let zusammenhaengend = neu.windows(2).all(|w| w[1] == w[0] + 1);
        let liste = if neu.len() >= 2 && zusammenhaengend {
            format!(
                "{} bis {}",
                registrier_anzeige(neu[0]),
                registrier_anzeige(neu[neu.len() - 1])
            )
        } else {
            nummern(&neu)
        };
        text.push_str(&format!(" ({liste})"));
    }
    if b.ergaenzt > 0 {
        text.push_str(&format!(", {} ergänzt", b.ergaenzt));
    }
    match b.sk1 {
        0 => {}
        1 => text.push_str("; 1 Person neu in SK I"),
        n => text.push_str(&format!("; {n} Personen neu in SK I")),
    }
    if !b.nicht_anwesend.is_empty() {
        let mut nrs = b.nicht_anwesend.clone();
        nrs.sort_unstable();
        text.push_str(&format!(
            "; nicht anwesend, Sichtung nicht übernommen: {}",
            nummern(&nrs)
        ));
    }
    for (pat, nrs) in &b.mehrfach {
        let mut nrs = nrs.clone();
        nrs.sort_unstable();
        text.push_str(&format!("; PAT {pat} mehrfach: {}", nummern(&nrs)));
    }
    text
}

/// Ergebnis je Patient in der Antwort.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Ergebnis {
    /// Neu angelegt.
    New,
    /// Einer bestehenden Person zugeordnet (eigene `client_id` oder genau eine PAT-Nummer).
    Matched,
    /// Neu angelegt, obwohl mehrere Personen die PAT-Nummer tragen; der ETB-Eintrag nennt sie.
    Ambiguous,
    /// Die Person ist im Hub storniert; gilt als quittiert (E13), nichts geschrieben.
    Cancelled,
    /// Die Person ist im Hub nicht mehr anwesend (abgemeldet, vermisst); nichts übernommen,
    /// der ETB-Eintrag nennt sie.
    NotPresent,
}

/// Quittung je Patient. An einem Einsatz, den ein ELW führt (LLH-2450), sind `person_id` und
/// `registration_number` die des ELW.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct PatientQuittung {
    pub client_id: String,
    pub person_id: i64,
    /// Registriernummer im Hub („R-012“).
    pub registration_number: String,
    pub result: Ergebnis,
}

/// Antwort einer Sendung (200).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct SendungAntwort {
    pub patients: Vec<PatientQuittung>,
}

/// Ergebnis der Transaktion: Antwort und was nach dem Commit zu melden ist.
#[derive(Debug)]
pub struct Uebernahme {
    pub antwort: SendungAntwort,
    pub etb_id: Option<i64>,
    /// Berührte Personen (für die Live-Meldung).
    pub personen: Vec<i64>,
    /// Erste Person, die mit dieser Sendung neu in SK I kam (ein Hinweis je Sendung, E12).
    pub sk1: Option<i64>,
}

/// Warum eine Sendung den Einsatz nicht erreicht.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NichtZustellbar {
    /// Einsatz unbekannt, beendet, gelöscht oder einer anderen Organisation (404).
    Unbekannt,
    /// Den Einsatz führt eine andere Stelle (Spiegel, vermittelte Kopplung): 409 `relayed_incident`.
    Gespiegelt,
    /// Modul „Personen“ im Einsatz ausgeblendet: 409 `persons_module_hidden`.
    PersonenAus,
}

/// Wert von `reason` im 409 an einem Einsatz, den eine andere Stelle führt (E8).
pub const GRUND_GESPIEGELT: &str = "relayed_incident";

/// Wert von `reason` im 409, wenn das Modul „Personen“ im Einsatz ausgeblendet ist.
pub const GRUND_PERSONEN_AUS: &str = "persons_module_hidden";

/// Die Antwort an die App: 404 ohne Grund, sonst 409 mit `reason` (LLH-2589: als [`AppError`],
/// damit sie durch `?` und aus der Transaktion geht).
impl From<NichtZustellbar> for AppError {
    fn from(nicht: NichtZustellbar) -> Self {
        match nicht {
            NichtZustellbar::Unbekannt => AppError::NotFound,
            NichtZustellbar::Gespiegelt => crate::helfer::abweisung::abgewiesen(
                axum::http::StatusCode::CONFLICT,
                "Diesen Einsatz führt eine andere Stelle.",
                GRUND_GESPIEGELT,
            ),
            NichtZustellbar::PersonenAus => crate::helfer::abweisung::abgewiesen(
                axum::http::StatusCode::CONFLICT,
                "Der Einsatz führt keine Personen.",
                GRUND_PERSONEN_AUS,
            ),
        }
    }
}

/// Prüft das Ziel einer Sendung auf der offenen Verbindung: Einsatz der Organisation, aktiv,
/// nicht gelöscht, nicht gespiegelt, Modul „Personen“ an. Liefert den Einsatzbeginn.
pub async fn pruefe_ziel_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    einsatz_id: i64,
) -> Result<Result<String, NichtZustellbar>, AppError> {
    let zeile: Option<(i64, String, Option<String>, bool, String)> = sqlx::query_as(
        "SELECT org_id, status, geloescht_at, spiegel <> 0, begonnen_at FROM einsatz WHERE id = ?",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((org, status, geloescht, spiegel, beginn)) = zeile else {
        return Ok(Err(NichtZustellbar::Unbekannt));
    };
    if org != org_id || status != "aktiv" || geloescht.is_some_and(|g| !g.is_empty()) {
        return Ok(Err(NichtZustellbar::Unbekannt));
    }
    if spiegel {
        return Ok(Err(NichtZustellbar::Gespiegelt));
    }
    if crate::einsatz::berechtigung::is_modul_ausgeblendet_tx(
        &mut *conn,
        einsatz_id,
        org_id,
        <crate::einsatz::modul::Personen as crate::einsatz::modul::ModulMarker>::KEY
            .expect("Personen ist ein Modul"),
    )
    .await?
    {
        return Ok(Err(NichtZustellbar::PersonenAus));
    }
    Ok(Ok(beginn))
}

/// Status, an denen eine Sichtung gilt (anwesend); nur diese sind Treffer über die PAT-Nummer.
pub(crate) const ANWESEND: [&str; 3] = ["erfasst", "betroffen", "verstorben"];

#[derive(sqlx::FromRow)]
struct PersonZeile {
    id: i64,
    registrier_nr: i64,
    status: String,
    storniert: bool,
}

/// Die Person, die der Einsatz für diesen Patienten schon kennt: über die Patienten-`client_id`
/// (beim Anlegen gespeichert) oder über eine schon gespeicherte Sichtung des Patienten (so bleibt
/// auch ein über die PAT-Nummer zugeordneter Patient bei einer Wiederholung derselbe, selbst wenn
/// die Person inzwischen storniert oder abgemeldet ist). Dieselbe Zuordnung nimmt das Abholen
/// des Stands (`sichtung_stand`, LLH-2451).
pub(crate) async fn bekannte_person_id(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    patient: &str,
    sichtungen: &[&str],
) -> Result<Option<i64>, AppError> {
    let ueber_patient: Option<i64> =
        sqlx::query_scalar("SELECT id FROM einsatz_person WHERE einsatz_id = ? AND client_id = ?")
            .bind(einsatz_id)
            .bind(patient)
            .fetch_optional(&mut *conn)
            .await?;
    if ueber_patient.is_some() {
        return Ok(ueber_patient);
    }
    for s in sichtungen.iter().copied() {
        let person: Option<i64> = sqlx::query_scalar(
            "SELECT person_id FROM person_sichtung WHERE einsatz_id = ? AND client_id = ?",
        )
        .bind(einsatz_id)
        .bind(s)
        .fetch_optional(&mut *conn)
        .await?;
        if person.is_some() {
            return Ok(person);
        }
    }
    Ok(None)
}

async fn bekannte_person(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    select: &str,
    p: &Patient,
) -> Result<Option<PersonZeile>, AppError> {
    let sichtungen: Vec<&str> = p.sichtungen.iter().map(|s| s.client_id.as_str()).collect();
    let Some(id) = bekannte_person_id(conn, einsatz_id, &p.client_id, &sichtungen).await? else {
        return Ok(None);
    };
    Ok(
        sqlx::query_as(sqlx::AssertSqlSafe(format!("{select} AND id = ?")))
            .bind(einsatz_id)
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?,
    )
}

/// Wie viele Sichtungen mit Kategorie dieses Patienten der Einsatz noch nicht hat.
async fn ungespeicherte_sichtungen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    p: &Patient,
) -> Result<usize, AppError> {
    let mut neue = 0;
    for s in p.sichtungen.iter().filter(|s| s.kategorie.is_some()) {
        if crate::person::sichtung_repo::nach_client_id(&mut *conn, einsatz_id, &s.client_id)
            .await?
            .is_none()
        {
            neue += 1;
        }
    }
    Ok(neue)
}

/// Übernimmt eine geprüfte Sendung in den Einsatz (eine Transaktion des Aufrufers, nach
/// [`pruefe_ziel_tx`]). Abgleich je Patient: eigene `client_id` → diese Person (storniert:
/// quittiert, nichts geschrieben); sonst bei einer PAT-Nummer genau ein anwesender,
/// nicht stornierter Treffer → ergänzen, mehrere → neu und mehrdeutig, keiner → neu; eine
/// vorläufige Nummer immer neu. Neue Personen sind `betroffen`, erfasst zur ersten Sichtung,
/// frühestens zum Einsatzbeginn (E10). Je Sendung höchstens ein ETB-Eintrag (E12).
pub async fn uebernehmen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einsatzbeginn: &str,
    akteur: i64,
    herkunft_name: Option<&str>,
    sendung: &Sendung,
    jetzt: DateTime<Utc>,
) -> Result<Uebernahme, AppError> {
    use crate::person::{repo, sichtung_repo};
    let select = "SELECT id, registrier_nr, status, storniert_at IS NOT NULL AS storniert \
                  FROM einsatz_person WHERE einsatz_id = ?";
    let mut bilanz = Bilanz::default();
    let mut quittungen = Vec::with_capacity(sendung.patienten.len());
    let mut personen = Vec::new();
    let mut sk1 = None;
    for p in &sendung.patienten {
        let bekannt = bekannte_person(conn, einsatz_id, select, p).await?;
        let (person, ergebnis) = match bekannt {
            Some(z) if z.storniert || !ANWESEND.contains(&z.status.as_str()) => {
                // Storniert gilt als quittiert (E13). Nicht mehr anwesend (abgemeldet,
                // vermisst): nichts übernehmen, aber im ETB nennen.
                let ergebnis = if z.storniert {
                    Ergebnis::Cancelled
                } else {
                    let neue = ungespeicherte_sichtungen(conn, einsatz_id, p).await?;
                    if neue > 0 {
                        bilanz.nicht_anwesend.push(z.registrier_nr);
                    }
                    Ergebnis::NotPresent
                };
                quittungen.push(PatientQuittung {
                    client_id: p.client_id.clone(),
                    person_id: z.id,
                    registration_number: registrier_anzeige(z.registrier_nr),
                    result: ergebnis,
                });
                continue;
            }
            Some(z) => (z, Ergebnis::Matched),
            None => {
                let treffer: Vec<PersonZeile> = if p.art == NummerArt::Pat {
                    sqlx::query_as(sqlx::AssertSqlSafe(format!(
                        "{select} AND storniert_at IS NULL AND status IN ('{}', '{}', '{}') \
                         AND {PAT_NUMMER_SQL} = ? ORDER BY registrier_nr",
                        ANWESEND[0], ANWESEND[1], ANWESEND[2]
                    )))
                    .bind(einsatz_id)
                    .bind(&p.nummer)
                    .fetch_all(&mut *conn)
                    .await?
                } else {
                    Vec::new()
                };
                if treffer.len() == 1 {
                    let z = treffer.into_iter().next().expect("ein Treffer");
                    (z, Ergebnis::Matched)
                } else {
                    let erste = &p.sichtungen[0].zeitpunkt;
                    let erfasst_at = crate::routen_support::erfassungszeitpunkt(
                        Some(erste),
                        jetzt,
                        einsatzbeginn,
                    )?;
                    let (id, reg, _) = repo::anlegen_tx_mit_optionen(
                        conn,
                        einsatz_id,
                        akteur,
                        crate::person::PersonStatus::Betroffen.as_str(),
                        Some(&p.client_id),
                        Some(&erfasst_at),
                        repo::NeueDaten {
                            notiz: p.notiz.as_deref(),
                            antreff_lat: p.lat_lon.map(|(lat, _)| lat),
                            antreff_lon: p.lat_lon.map(|(_, lon)| lon),
                            ..repo::NeueDaten::default()
                        },
                    )
                    .await?;
                    sqlx::query("UPDATE einsatz_person SET pat_nummer = ? WHERE id = ?")
                        .bind(&p.nummer)
                        .bind(id)
                        .execute(&mut *conn)
                        .await?;
                    bilanz.neu.push(reg);
                    let ergebnis = if treffer.is_empty() {
                        Ergebnis::New
                    } else {
                        let mut nrs: Vec<i64> = treffer.iter().map(|t| t.registrier_nr).collect();
                        nrs.push(reg);
                        bilanz.mehrfach.push((p.nummer.clone(), nrs));
                        Ergebnis::Ambiguous
                    };
                    let z = PersonZeile {
                        id,
                        registrier_nr: reg,
                        status: crate::person::PersonStatus::Betroffen.as_str().to_string(),
                        storniert: false,
                    };
                    (z, ergebnis)
                }
            }
        };
        let neu = matches!(ergebnis, Ergebnis::New | Ergebnis::Ambiguous);
        let mut geaendert = false;
        if !neu {
            // Notiz und Fundort nur, wo die Person noch keine hat.
            if let Some(n) = p.notiz.as_deref() {
                geaendert |= sqlx::query(
                    "UPDATE einsatz_person SET notiz = ?, geaendert_von = ?, \
                        geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now') \
                     WHERE id = ? AND (notiz IS NULL OR TRIM(notiz) = '')",
                )
                .bind(n)
                .bind(akteur)
                .bind(person.id)
                .execute(&mut *conn)
                .await?
                .rows_affected()
                    > 0;
            }
            if let Some((lat, lon)) = p.lat_lon {
                geaendert |= sqlx::query(
                    "UPDATE einsatz_person SET antreff_lat = ?, antreff_lon = ?, geaendert_von = ?, \
                        geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now') \
                     WHERE id = ? AND antreff_lat IS NULL AND antreff_lon IS NULL",
                )
                .bind(lat)
                .bind(lon)
                .bind(akteur)
                .bind(person.id)
                .execute(&mut *conn)
                .await?
                .rows_affected()
                    > 0;
            }
            if geaendert {
                repo::record_handlung_tx(conn, einsatz_id, person.id).await?;
            }
        }
        // Ein PAT-Treffer ist immer anwesend; eine bekannte, nicht mehr anwesende Person ist
        // oben schon als `not_present` quittiert.
        {
            let mut status = person.status.clone();
            // Kategorie vor der ersten neuen Sichtung dieser Sendung.
            let mut vor_der_sendung: Option<Option<Sichtungskategorie>> = None;
            for s in &p.sichtungen {
                let Some(kategorie) = s.kategorie else {
                    continue;
                };
                if sichtung_repo::nach_client_id(&mut *conn, einsatz_id, &s.client_id)
                    .await?
                    .is_some()
                {
                    continue;
                }
                let vorher =
                    sichtung_repo::aktuelle_kategorie_tx(conn, einsatz_id, person.id).await?;
                sichtung_repo::erfassen_tx(
                    conn,
                    einsatz_id,
                    person.id,
                    &sichtung_repo::NeueSichtung {
                        kategorie: kategorie.as_str(),
                        gesichtet_at: Some(&s.zeitpunkt),
                        client_id: Some(&s.client_id),
                        herkunft: Some(sichtung_repo::HerkunftSichtung {
                            name: herkunft_name,
                        }),
                        vorsichtung: s.vorsichtung.as_ref(),
                        ..sichtung_repo::NeueSichtung::default()
                    },
                    akteur,
                    status == crate::person::PersonStatus::Erfasst.as_str(),
                )
                .await?;
                status = crate::person::PersonStatus::Betroffen.as_str().to_string();
                bilanz.sichtungen += 1;
                geaendert = true;
                vor_der_sendung.get_or_insert(vorher);
            }
            // Neu in SK I ist, wer nach der Sendung SK I ist und es vorher nicht war (E12).
            if let Some(vorher) = vor_der_sendung {
                let danach =
                    sichtung_repo::aktuelle_kategorie_tx(conn, einsatz_id, person.id).await?;
                if danach == Some(Sichtungskategorie::Sk1)
                    && crate::person::pruefung::wird_sk1(vorher, Sichtungskategorie::Sk1)
                {
                    bilanz.sk1 += 1;
                    sk1.get_or_insert(person.id);
                }
            }
        }
        if !neu && geaendert {
            bilanz.ergaenzt += 1;
        }
        if neu || geaendert {
            personen.push(person.id);
        }
        quittungen.push(PatientQuittung {
            client_id: p.client_id.clone(),
            person_id: person.id,
            registration_number: registrier_anzeige(person.registrier_nr),
            result: ergebnis,
        });
    }
    let etb_id = if bilanz.sichtungen > 0
        || !bilanz.neu.is_empty()
        || bilanz.ergaenzt > 0
        || !bilanz.nicht_anwesend.is_empty()
    {
        let startwert =
            crate::einsatz::einstellungen::etb_startwert(&mut *conn, einsatz_id).await?;
        Some(
            crate::etb::system_audit_tx(
                conn,
                einsatz_id,
                akteur,
                startwert,
                &etb_text(herkunft_name, &bilanz),
            )
            .await?,
        )
    } else {
        None
    };
    Ok(Uebernahme {
        antwort: SendungAntwort {
            patients: quittungen,
        },
        etb_id,
        personen,
        sk1,
    })
}

/// Meldet eine Übernahme nach dem Commit: ETB-Eintrag und berührte Personen live, höchstens
/// ein SK-I-Hinweis je Sendung (E12). Kein Log mit Personendaten.
pub async fn melden(
    pool: &sqlx::SqlitePool,
    live: &crate::live::LiveHub,
    einsatz_id: i64,
    akteur: i64,
    u: &Uebernahme,
) {
    melden_mit(pool, live, einsatz_id, akteur, u).await;
}

/// [`melden`] ohne `AppState`, für das ELW, das ein vermitteltes Stück im Abgleich übernimmt
/// (LLH-2450).
pub async fn melden_mit(
    pool: &sqlx::SqlitePool,
    live: &crate::live::LiveHub,
    einsatz_id: i64,
    akteur: i64,
    u: &Uebernahme,
) {
    use crate::benachrichtigung::{
        Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
    };
    if let Some(etb_id) = u.etb_id {
        live.publiziere(einsatz_id, etb_id);
    }
    for person_id in &u.personen {
        live.publiziere_objekt(
            einsatz_id,
            crate::live::LiveEvent::Person,
            "person_id",
            *person_id,
        );
    }
    if let Some(person_id) = u.sk1 {
        crate::benachrichtigung::melden(
            pool,
            live,
            Anlass::neu(
                einsatz_id,
                BenachrichtigungArt::SichtungEins,
                Bezug::neu(BenachrichtigungBezugTyp::Person, person_id),
            )
            .von(akteur)
            .an(Adressat::ModulLeser("personen")),
        )
        .await;
    }
    tracing::info!(
        einsatz_id,
        patienten = u.antwort.patients.len(),
        personen = u.personen.len(),
        "Sichtungen aus der Helfer-App übernommen"
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;
    use serde_json::json;

    fn t(s: &str) -> DateTime<Utc> {
        crate::zeit::parse(s).unwrap().and_utc()
    }

    fn faelle() -> serde_json::Value {
        let pfad = concat!(
            concat!(env!("CARGO_MANIFEST_DIR"), "/../.."),
            "/src-tauri/faelle/helfer-sichtung.json"
        );
        serde_json::from_str(&std::fs::read_to_string(pfad).unwrap()).unwrap()
    }

    #[test]
    fn pat_nummer_faelle_aus_der_gemeinsamen_datei() {
        let faelle = faelle();
        let liste = faelle["pat_nummer"].as_array().unwrap();
        assert!(liste.len() >= 5);
        for f in liste {
            let eingabe = f["eingabe"].as_str().unwrap();
            assert_eq!(
                normalisiere_pat_nummer(eingabe),
                f["ergebnis"].as_str().unwrap(),
                "{eingabe}"
            );
        }
    }

    /// Den Body, den die Apps aus der Sichtungslage bauen (LLH-2447, Abschnitt `sendung`), nimmt
    /// der Hub an.
    #[test]
    fn sendung_faelle_der_apps_besteht_die_pruefung() {
        let faelle = faelle();
        let liste = faelle["sendung"].as_array().unwrap();
        let mut geprueft = 0;
        for f in liste {
            if f["body"].is_null() {
                continue;
            }
            let body: SendungBody = serde_json::from_value(f["body"].clone())
                .unwrap_or_else(|e| panic!("{}: {e}", f["beschreibung"]));
            let anzahl = body.patients.len();
            let sendung = pruefe(body, t("2026-12-04 10:00:05"))
                .unwrap_or_else(|e| panic!("{}: {e:?}", f["beschreibung"]));
            assert_eq!(sendung.patienten.len(), anzahl);
            geprueft += 1;
        }
        assert!(geprueft >= 5, "zu wenige Bodys: {geprueft}");
    }

    #[test]
    fn korrigiere_rechnet_den_versatz() {
        let jetzt = t("2026-12-04 10:00:00");
        assert_eq!(
            korrigiere("2026-12-04T09:45:00Z", "2026-12-04T09:50:00Z", jetzt).unwrap(),
            "2026-12-04 09:55:00"
        );
        // Nach der Korrektur in der Zukunft: jetzt.
        assert_eq!(
            korrigiere("2026-12-04T10:30:00Z", "2026-12-04T10:00:00Z", jetzt).unwrap(),
            "2026-12-04 10:00:00"
        );
        assert_eq!(
            korrigiere("gestern", "2026-12-04T10:00:00Z", jetzt)
                .unwrap_err()
                .status(),
            StatusCode::BAD_REQUEST
        );
    }

    fn sichtung(cid: &str, kat: Option<&str>, at: &str) -> serde_json::Value {
        json!({"client_id": cid, "category": kat, "at": at})
    }

    fn patient(cid: &str, nummer: &str, triages: Vec<serde_json::Value>) -> serde_json::Value {
        json!({"client_id": cid, "number": nummer, "number_kind": "pat", "triages": triages})
    }

    fn body(patienten: Vec<serde_json::Value>) -> SendungBody {
        serde_json::from_value(json!({
            "sent_at": "2026-12-04T10:00:00Z",
            "triaged_by": "J. Muster",
            "patients": patienten,
        }))
        .unwrap()
    }

    fn eins(cid: &str) -> serde_json::Value {
        patient(
            cid,
            "123",
            vec![sichtung(
                &format!("{cid}-s"),
                Some("sk1"),
                "2026-12-04T09:00:00Z",
            )],
        )
    }

    fn fehler(b: SendungBody) -> String {
        let e = pruefe(b, t("2026-12-04 10:00:00")).unwrap_err();
        assert_eq!(e.status(), StatusCode::BAD_REQUEST);
        e.to_string()
    }

    #[test]
    fn pruefe_weist_ab() {
        let viele: Vec<_> = (0..=PATIENTEN_MAX)
            .map(|i| eins(&format!("p{i}")))
            .collect();
        fehler(body(viele));
        let lang: Vec<_> = (0..=SICHTUNGEN_MAX)
            .map(|i| sichtung(&format!("s{i}"), Some("sk2"), "2026-12-04T09:00:00Z"))
            .collect();
        assert!(fehler(body(vec![patient("p1", "1", lang)])).contains("p1"));
        let mut leer = eins("p1");
        leer["number"] = json!(" - ");
        assert!(fehler(body(vec![leer])).contains("p1"));
        let mut zu_lang = eins("p1");
        zu_lang["number"] = json!("1".repeat(PAT_NUMMER_MAX + 1));
        assert!(fehler(body(vec![eins("p0"), zu_lang])).contains("p1"));
        let mut notiz = eins("p1");
        notiz["note"] = json!("x".repeat(NOTIZ_MAX + 1));
        assert!(fehler(body(vec![notiz])).contains("p1"));
        fehler(body(vec![eins("p1"), eins("p1")]));
        let mut gleiche_sichtung = eins("p2");
        gleiche_sichtung["triages"][0]["client_id"] = json!("p1-s");
        fehler(body(vec![eins("p1"), gleiche_sichtung]));
        assert!(fehler(body(vec![patient("p1", "1", vec![])])).contains("p1"));
        let zweite_null = patient(
            "p1",
            "1",
            vec![
                sichtung("a", Some("sk2"), "2026-12-04T09:00:00Z"),
                sichtung("b", None, "2026-12-04T09:10:00Z"),
            ],
        );
        assert!(fehler(body(vec![zweite_null])).contains("p1"));
        let mut kategorie = eins("p1");
        kategorie["triages"][0]["category"] = json!("sk5");
        assert!(fehler(body(vec![kategorie])).contains("p1"));
        let mut nur_lat = eins("p1");
        nur_lat["lat"] = json!(52.1);
        assert!(fehler(body(vec![nur_lat])).contains("p1"));
    }

    #[test]
    fn pruefe_sortiert_sichtungen_nach_zeit_und_bereitet_auf() {
        let p = patient(
            "p1",
            "1234 5678",
            vec![
                sichtung("b", Some("sk2"), "2026-12-04T09:10:00Z"),
                sichtung("a", None, "2026-12-04T09:00:00Z"),
            ],
        );
        let s = pruefe(body(vec![p]), t("2026-12-04 10:00:00")).unwrap();
        assert_eq!(s.name.as_deref(), Some("J. Muster"));
        let p = &s.patienten[0];
        assert_eq!(p.nummer, "12345678");
        let ids: Vec<_> = p.sichtungen.iter().map(|s| s.client_id.as_str()).collect();
        assert_eq!(ids, ["a", "b"]);
        assert_eq!(p.sichtungen[0].kategorie, None);
        // Vorläufige Nummern werden nur getrimmt.
        let mut v = eins("p2");
        v["number_kind"] = json!("provisional");
        v["number"] = json!(" s7-001 ");
        let s = pruefe(body(vec![v]), t("2026-12-04 10:00:00")).unwrap();
        assert_eq!(s.patienten[0].nummer, "s7-001");
    }

    #[test]
    fn etb_text_wie_im_entwurf() {
        let b = Bilanz {
            sichtungen: 8,
            neu: (12..=17).collect(),
            ergaenzt: 2,
            mehrfach: vec![],
            ..Bilanz::default()
        };
        assert_eq!(
            etb_text(Some("J. Muster"), &b),
            "Helfer-App (J. Muster): 8 Sichtungen übernommen, 6 neu (R-012 bis R-017), 2 ergänzt"
        );
        let b = Bilanz {
            sichtungen: 2,
            neu: vec![14, 12],
            ..Bilanz::default()
        };
        assert_eq!(
            etb_text(None, &b),
            "Helfer-App: 2 Sichtungen übernommen, 2 neu (R-012, R-014)"
        );
        let b = Bilanz {
            sichtungen: 1,
            neu: vec![],
            ergaenzt: 1,
            mehrfach: vec![],
            ..Bilanz::default()
        };
        assert_eq!(
            etb_text(None, &b),
            "Helfer-App: 1 Sichtung übernommen, 0 neu, 1 ergänzt"
        );
        let b = Bilanz {
            sichtungen: 1,
            neu: vec![12],
            ergaenzt: 0,
            mehrfach: vec![("12345678".into(), vec![19, 12])],
            ..Bilanz::default()
        };
        assert_eq!(
            etb_text(Some("J. Muster"), &b),
            "Helfer-App (J. Muster): 1 Sichtung übernommen, 1 neu (R-012); \
             PAT 12345678 mehrfach: R-012, R-019"
        );
    }

    #[test]
    fn etb_text_nennt_sk1_und_nicht_anwesende() {
        let b = Bilanz {
            sichtungen: 3,
            neu: vec![1, 2],
            sk1: 1,
            ..Bilanz::default()
        };
        assert_eq!(
            etb_text(None, &b),
            "Helfer-App: 3 Sichtungen übernommen, 2 neu (R-001 bis R-002); 1 Person neu in SK I"
        );
        let b = Bilanz {
            sichtungen: 2,
            neu: vec![4, 5],
            sk1: 2,
            nicht_anwesend: vec![9, 3],
            ..Bilanz::default()
        };
        assert_eq!(
            etb_text(None, &b),
            "Helfer-App: 2 Sichtungen übernommen, 2 neu (R-004 bis R-005); 2 Personen neu in SK I; \
             nicht anwesend, Sichtung nicht übernommen: R-003, R-009"
        );
    }
}
