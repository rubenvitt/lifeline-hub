//! Sichtungen der Helfer-App an einen Einsatz, den ein ELW führt (Zunder LLH-2450, ADR-0184).
//!
//! Der Hub kann das ELW nicht rufen; das ELW ruft ihn im Takt des Spiegel-Abgleichs. Deshalb:
//!
//! 1. **Hub, Route der App** ([`vermittle_tx`]): Die Sendung ist geprüft und auf die Uhr des Hubs
//!    umgerechnet (E10). Der Hub teilt sie in Stücke von höchstens [`HELFER_DATEN_BYTES_MAX`]
//!    ([`stuecke`]) und legt sie unter einem Fingerabdruck der Sendung in
//!    `helfer_sichtung_ausgang`. Antwort an die App: 202 `{status: "relayed"}`. Sendet die App
//!    dieselben Patienten erneut, findet der Hub die Stücke über den Fingerabdruck wieder: Haben
//!    alle eine Antwort des ELW, ist es 200 mit der Quittung wie bei einer direkten Sendung, eine
//!    Ablehnung kommt als dieselbe Antwort wie heute, sonst wieder 202.
//! 2. **Hub, Abgleich** ([`list_offene`]): Die offenen Stücke gehen als `helfer_sichtungen` in der
//!    Antwort an das ELW, nur an ein ELW mit der Fähigkeit `helfer_sichtung` und solange die
//!    Instanzkopplung den Spiegel trägt.
//! 3. **ELW** ([`verarbeite`]): legt die Personen über `helfer::sichtung::uebernehmen_tx` an, als
//!    das Stellvertreter-Konto der fernen Kopplung oder, ohne Kopplung, als das Konto der Helfer-
//!    geräte dieses Hubs ([`konto_tx`]); die Antwort steht in derselben Transaktion in
//!    `helfer_sichtung_fern`. Ein Stück, das schon eine Antwort hat, läuft nie zweimal.
//! 4. **ELW, nächste Runde** ([`offene_ergebnisse`]): die Antworten als
//!    `helfer_sichtung_ergebnisse`. Der Hub übernimmt sie ([`uebernimm_ergebnisse`]) und
//!    quittiert sie mit `helfer_sichtung_quittungen`; das ELW löscht sie dann
//!    ([`delete_quittiert`]).
//!
//! Beide Seiten räumen nach [`super::AUSGANG_ALTER_MAX`] auf ([`delete_veraltet`]). Logs tragen nur
//! Ids, Status und Anzahlen, nie Nummer, Notiz, Name oder Koordinate (ADR-0184).

use super::{
    is_daten_klein, is_kennung_gueltig, ART_BYTES_MAX, AUSGANG_ALTER_MAX, AUSGANG_JE_EINSATZ_MAX,
    GRUND_AUSGANG_VOLL, HELFER_DATEN_BYTES_MAX, ZEITPUNKT_BYTES_MAX,
};
use crate::error::AppError;
use crate::helfer::sichtung::{
    self as kern, NichtZustellbar, PatientEingabe, Sendung, SendungAntwort, SendungBody,
    SichtungEingabe,
};
use crate::instanz::repo::KopplungZeile;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{SqliteConnection, SqlitePool};
use std::sync::atomic::{AtomicBool, Ordering};

/// Höchstzahl Stücke je Antwort des Hubs.
pub const SICHTUNGEN_MAX: usize = 20;
/// Höchstens so viele Bytes Stücke je Antwort des Hubs.
pub const SICHTUNGEN_BYTES_MAX: usize = 64 * 1024;
/// Höchstzahl Antworten je Anfrage des ELW.
pub const ERGEBNISSE_MAX: usize = 50;
/// Höchstens so viele Bytes Antworten je Anfrage des ELW.
pub const ERGEBNISSE_BYTES_MAX: usize = 64 * 1024;
/// Höchstzahl Quittungen der Antworten je Antwort des Hubs.
pub const QUITTUNGEN_MAX: usize = 200;

/// `status` der Antwort an die App, solange das ELW noch nicht geantwortet hat (202).
pub const STATUS_VERMITTELT: &str = "relayed";

/// `reason` einer Ablehnung am ELW, wenn die ferne Kopplung dort nicht mehr gilt (401).
pub const GRUND_KOPPLUNG_BEENDET: &str = "coupling_ended";

/// `reason` einer anderen Ablehnung des ELW.
pub const GRUND_ABGELEHNT: &str = "rejected";

static AKTIV: AtomicBool = AtomicBool::new(true);

/// Ob diese Instanz die Fähigkeit `helfer_sichtung` nennt und Stücke verarbeitet: wie die
/// Vermittlung ([`super::is_aktiv`]), außer ein Test stellt eine ältere Version nach
/// ([`helfer_sichtung_fuer_tests`]).
pub fn is_aktiv() -> bool {
    super::is_aktiv() && AKTIV.load(Ordering::Relaxed)
}

/// Test-Hook: lässt diese Instanz wie eine Version vor LLH-2450 auftreten (`false`). Prozessweit,
/// nur in einem Test-Binary mit nacheinander laufenden Tests aufrufen.
#[doc(hidden)]
pub fn helfer_sichtung_fuer_tests(an: bool) {
    AKTIV.store(an, Ordering::Relaxed);
}

// ---------- Paket ----------

/// Ein Stück einer Sendung, das der Hub an das ELW reicht (`helfer_sichtungen`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelferSichtung {
    /// Kennung des Stücks im Ausgang des Hubs; das ELW ordnet seine Antwort damit zu.
    pub id: i64,
    /// `einsatz.kennung` des Einsatzes.
    pub einsatz: String,
    /// `ferne_kennung` der vermittelten Helfer-Kopplung; fehlt, wenn ein Helfergerät ohne
    /// Kopplung sendet.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kennung: Option<String>,
    /// Das Stück als [`SendungBody`]; Zeiten schon auf der Uhr des Hubs.
    pub daten: serde_json::Value,
    /// Wann der Hub das Stück eingereiht hat (`zeit::FORMAT`, UTC).
    pub seit: String,
}

impl HelferSichtung {
    /// Ob das Stück die Prüfung des Pakets beim ELW besteht.
    pub fn is_gueltig(&self) -> bool {
        self.kennung.as_deref().is_none_or(is_kennung_gueltig)
            && crate::instanz::spiegel::paket::is_kennung_nennbar(&self.einsatz)
            && self.seit.len() <= ZEITPUNKT_BYTES_MAX
            && is_daten_klein(&self.daten)
    }
}

/// Die Antwort des ELW auf ein Stück (`helfer_sichtung_ergebnisse`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelferSichtungErgebnis {
    /// [`HelferSichtung::id`].
    pub id: i64,
    /// HTTP-Status, den eine direkte Sendung am ELW bekommen hätte: 200 oder eine Ablehnung.
    pub status: u16,
    /// `reason` einer Ablehnung (`relayed_incident`, `persons_module_hidden`, …).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grund: Option<String>,
    /// Bei 200 die [`SendungAntwort`] des ELW.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub daten: Option<serde_json::Value>,
}

impl HelferSichtungErgebnis {
    /// Ob die Antwort die Prüfung des Pakets beim Hub besteht.
    pub fn is_gueltig(&self) -> bool {
        (100..600).contains(&self.status)
            && self.grund.as_ref().is_none_or(|g| {
                g.len() <= ART_BYTES_MAX && crate::instanz::spiegel::paket::is_kennung_nennbar(g)
            })
            && self.daten.as_ref().is_none_or(is_daten_klein)
    }
}

// ---------- Hub: Route der App ----------

/// Wer sendet: ein Helfergerät über seinen Schlüssel oder eine vermittelte Helfer-Kopplung.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Absender {
    Geraet(i64),
    Kopplung {
        kopplung_id: i64,
        ferne_kennung: String,
    },
}

/// Wie eine vermittelte Sendung steht.
#[derive(Debug, Clone, PartialEq)]
pub enum Stand {
    /// Eingereiht oder beim ELW; die App fragt mit ihrer nächsten Wiederholung nach (202).
    Wartet,
    /// Das ELW hat alle Stücke übernommen.
    Beantwortet(SendungAntwort),
    /// Das ELW hat abgelehnt: Status und Grund wie bei einer direkten Sendung.
    Abgelehnt { status: u16, grund: Option<String> },
}

/// Die Instanzkopplung, über die eine Sichtung an den Einsatz geht: ein laufender Spiegel, den
/// ein ELW mit den Fähigkeiten `helfer_vermittlung` und `helfer_sichtung` führt
/// ([`super::hub::is_vermittelbar`]). `None` sonst; dann bleibt es bei 409 `relayed_incident`.
pub async fn vermittelbar_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<i64>, AppError> {
    if !is_aktiv() {
        return Ok(None);
    }
    let Some(ik) = super::hub::is_vermittelbar(conn, einsatz_id).await? else {
        return Ok(None);
    };
    let kann: bool = sqlx::query_scalar(
        "SELECT gegenueber_helfer_sichtung <> 0 FROM instanz_kopplung WHERE id = ?",
    )
    .bind(ik)
    .fetch_one(&mut *conn)
    .await?;
    Ok(kann.then_some(ik))
}

/// Fingerabdruck einer Sendung: Absender, Einsatz und Inhalt ohne Zeiten (die verschiebt die
/// Uhr des Handys bei jeder Wiederholung um den Versatz). Eine Sichtung ändert sich am Handy nie,
/// eine neue hat eine neue `client_id`.
pub fn fingerabdruck(absender: &Absender, einsatz_id: i64, sendung: &Sendung) -> String {
    let mut h = Sha256::new();
    let mut feld = |s: &str| {
        h.update((s.len() as u64).to_le_bytes());
        h.update(s.as_bytes());
    };
    match absender {
        Absender::Geraet(id) => feld(&format!("geraet:{id}")),
        Absender::Kopplung { kopplung_id, .. } => feld(&format!("kopplung:{kopplung_id}")),
    }
    feld(&einsatz_id.to_string());
    feld(sendung.name.as_deref().unwrap_or(""));
    for p in &sendung.patienten {
        feld(&p.client_id);
        feld(&p.nummer);
        feld(match p.art {
            kern::NummerArt::Pat => "pat",
            kern::NummerArt::Provisional => "provisional",
        });
        feld(p.notiz.as_deref().unwrap_or(""));
        feld(
            &p.lat_lon
                .map(|(a, b)| format!("{a},{b}"))
                .unwrap_or_default(),
        );
        for s in &p.sichtungen {
            feld(&s.client_id);
            feld(s.kategorie.map_or("", |k| k.as_str()));
        }
    }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// Die Stücke einer Sendung als [`SendungBody`] mit den umgerechneten Zeiten, je höchstens
/// [`HELFER_DATEN_BYTES_MAX`]; die Patienten in ihrer Reihenfolge. 400, wenn ein einzelner
/// Patient schon zu groß ist (nichts eingereiht).
pub fn stuecke(
    sendung: &Sendung,
    jetzt: DateTime<Utc>,
) -> Result<Vec<serde_json::Value>, AppError> {
    let sent_at = crate::zeit::formatiere_utc(jetzt);
    let leer = SendungBody {
        sent_at,
        triaged_by: sendung.name.clone(),
        patients: Vec::new(),
    };
    let huelle = serde_json::to_vec(&leer)
        .map_err(|e| AppError::Internal(e.to_string()))?
        .len();
    let mut stuecke = Vec::new();
    let mut aktuell = leer.clone();
    let mut groesse = huelle;
    for p in &sendung.patienten {
        let eingabe = PatientEingabe {
            client_id: p.client_id.clone(),
            number: p.nummer.clone(),
            number_kind: p.art,
            note: p.notiz.clone(),
            lat: p.lat_lon.map(|(lat, _)| lat),
            lon: p.lat_lon.map(|(_, lon)| lon),
            triages: p
                .sichtungen
                .iter()
                .map(|s| SichtungEingabe {
                    client_id: s.client_id.clone(),
                    category: s.kategorie.map(|k| k.as_str().to_owned()),
                    at: s.zeitpunkt.clone(),
                    method: s.vorsichtung.as_ref().map(|v| v.verfahren.clone()),
                    reason: s.vorsichtung.as_ref().map(|v| v.grund.clone()),
                    bleeding_controlled: s.vorsichtung.as_ref().map(|v| v.blutung_gestoppt),
                })
                .collect(),
        };
        let kosten = serde_json::to_vec(&eingabe)
            .map_err(|e| AppError::Internal(e.to_string()))?
            .len()
            + 1;
        if huelle + kosten > HELFER_DATEN_BYTES_MAX {
            return Err(AppError::Validation(format!(
                "Patient {}: zu groß für die Weitergabe an die führende Stelle",
                p.client_id
            )));
        }
        if groesse + kosten > HELFER_DATEN_BYTES_MAX {
            stuecke.push(std::mem::replace(&mut aktuell, leer.clone()));
            groesse = huelle;
        }
        aktuell.patients.push(eingabe);
        groesse += kosten;
    }
    if !aktuell.patients.is_empty() {
        stuecke.push(aktuell);
    }
    stuecke
        .into_iter()
        .map(|s| serde_json::to_value(s).map_err(|e| AppError::Internal(e.to_string())))
        .collect()
}

#[derive(sqlx::FromRow)]
struct StueckZeile {
    instanz_kopplung_id: i64,
    teile: i64,
    status: Option<i64>,
    grund: Option<String>,
    ergebnis: Option<String>,
}

/// Reiht eine geprüfte Sendung an den Einsatz `einsatz_id` über die Instanzkopplung `ik` ein
/// oder liest den Stand einer schon eingereihten (gleicher Fingerabdruck). In der
/// Schreibtransaktion des Aufrufers, nach [`vermittelbar_tx`]. 503 [`GRUND_AUSGANG_VOLL`], wenn
/// am Einsatz schon [`AUSGANG_JE_EINSATZ_MAX`] Stücke offen sind.
pub async fn vermittle_tx(
    conn: &mut SqliteConnection,
    ik: i64,
    einsatz_id: i64,
    absender: &Absender,
    sendung: &Sendung,
    jetzt: DateTime<Utc>,
) -> Result<Stand, AppError> {
    let fp = fingerabdruck(absender, einsatz_id, sendung);
    let zeilen: Vec<StueckZeile> = sqlx::query_as(
        "SELECT instanz_kopplung_id, teile, status, grund, ergebnis \
         FROM helfer_sichtung_ausgang WHERE fingerabdruck = ? ORDER BY teil",
    )
    .bind(&fp)
    .fetch_all(&mut *conn)
    .await?;
    let vollstaendig = zeilen.first().is_some_and(|z| {
        usize::try_from(z.teile).is_ok_and(|t| t == zeilen.len())
            && zeilen.iter().all(|z| z.instanz_kopplung_id == ik)
    });
    if vollstaendig {
        if let Some(z) = zeilen
            .iter()
            .find(|z| z.status.is_some_and(|s| !(200..300).contains(&s)))
        {
            return Ok(Stand::Abgelehnt {
                status: u16::try_from(z.status.unwrap_or(500)).unwrap_or(500),
                grund: z.grund.clone(),
            });
        }
        if zeilen.iter().all(|z| z.status.is_some()) {
            let mut patients = Vec::new();
            for z in &zeilen {
                let Some(antwort) = z
                    .ergebnis
                    .as_deref()
                    .and_then(|e| serde_json::from_str::<SendungAntwort>(e).ok())
                else {
                    return Err(AppError::Internal(
                        "Vermittelte Sichtung: unlesbare Antwort des ELW".into(),
                    ));
                };
                patients.extend(antwort.patients);
            }
            return Ok(Stand::Beantwortet(SendungAntwort { patients }));
        }
        return Ok(Stand::Wartet);
    }
    // Neu oder unvollständig (ein Teil verfallen, andere Instanzkopplung): ganz neu einreihen.
    sqlx::query("DELETE FROM helfer_sichtung_ausgang WHERE fingerabdruck = ?")
        .bind(&fp)
        .execute(&mut *conn)
        .await?;
    let stuecke = stuecke(sendung, jetzt)?;
    if stuecke.is_empty() {
        // Nichts zu übergeben: wie der direkte Weg sofort quittiert, sonst bliebe die App bei
        // „beim ELW“ stehen.
        return Ok(Stand::Beantwortet(SendungAntwort {
            patients: Vec::new(),
        }));
    }
    let offen: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM helfer_sichtung_ausgang WHERE einsatz_id = ? AND status IS NULL",
    )
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    if usize::try_from(offen).unwrap_or(usize::MAX) + stuecke.len() > AUSGANG_JE_EINSATZ_MAX {
        return Err(AppError::ServiceUnavailableGrund {
            meldung: "Die führende Stelle hat noch nicht alle Sichtungen abgeholt. Bitte später \
                      erneut versuchen."
                .into(),
            grund: GRUND_AUSGANG_VOLL,
        });
    }
    let (geraet, kopplung, kennung) = match absender {
        Absender::Geraet(id) => (Some(*id), None, None),
        Absender::Kopplung {
            kopplung_id,
            ferne_kennung,
        } => (None, Some(*kopplung_id), Some(ferne_kennung.as_str())),
    };
    let teile = i64::try_from(stuecke.len()).unwrap_or(i64::MAX);
    for (i, daten) in stuecke.iter().enumerate() {
        sqlx::query(
            "INSERT INTO helfer_sichtung_ausgang \
             (instanz_kopplung_id, einsatz_id, helfer_geraet_id, kopplung_id, ferne_kennung, \
              fingerabdruck, teil, teile, daten) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(ik)
        .bind(einsatz_id)
        .bind(geraet)
        .bind(kopplung)
        .bind(kennung)
        .bind(&fp)
        .bind(i64::try_from(i + 1).unwrap_or(i64::MAX))
        .bind(teile)
        .bind(daten.to_string())
        .execute(&mut *conn)
        .await?;
    }
    tracing::info!(
        einsatz_id,
        teile,
        patienten = sendung.patienten.len(),
        "Vermittlung: Sichtungen für die führende Stelle eingereiht"
    );
    Ok(Stand::Wartet)
}

/// Die Antwort an die App zu einem [`Stand`]: 202 `{status: "relayed"}`, 200 mit der Quittung
/// oder die Ablehnung wie bei einer direkten Sendung (404, 409 mit `reason`, sonst Status mit
/// `reason`, falls vorhanden).
pub fn antwort(stand: Stand) -> axum::response::Response {
    use axum::http::StatusCode;
    use axum::response::IntoResponse;
    match stand {
        Stand::Wartet => (
            StatusCode::ACCEPTED,
            axum::Json(serde_json::json!({ "status": STATUS_VERMITTELT })),
        )
            .into_response(),
        Stand::Beantwortet(a) => axum::Json(a).into_response(),
        Stand::Abgelehnt { status, grund } => {
            let status = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
            match (status, grund.as_deref()) {
                (StatusCode::NOT_FOUND, _) => AppError::from(NichtZustellbar::Unbekannt),
                (_, Some(kern::GRUND_PERSONEN_AUS)) => NichtZustellbar::PersonenAus.into(),
                (_, Some(kern::GRUND_GESPIEGELT)) => NichtZustellbar::Gespiegelt.into(),
                (status, grund) => crate::helfer::abweisung::abgewiesen(
                    status,
                    "Die führende Stelle hat die Sichtungen nicht angenommen.",
                    if grund == Some(GRUND_KOPPLUNG_BEENDET) {
                        GRUND_KOPPLUNG_BEENDET
                    } else {
                        GRUND_ABGELEHNT
                    },
                ),
            }
            .into_response()
        }
    }
}

// ---------- Hub: Abgleich ----------

#[derive(sqlx::FromRow)]
struct OffeneZeile {
    id: i64,
    einsatz: String,
    ferne_kennung: Option<String>,
    daten: String,
    erstellt_at: String,
}

/// Die offenen Stücke an eine Instanzkopplung, aufsteigend nach `id`: höchstens
/// [`SICHTUNGEN_MAX`] und so viele, wie in `min(rest, SICHTUNGEN_BYTES_MAX)` Bytes passen. Nur,
/// solange die Instanzkopplung den Spiegel trägt; ein Stück, das das ELW ablehnen müsste, bleibt
/// aus und verfällt.
pub async fn list_offene(
    pool: &SqlitePool,
    instanz_kopplung_id: i64,
    rest: usize,
) -> Result<Vec<HelferSichtung>, AppError> {
    let zeilen: Vec<OffeneZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT a.id, e.kennung AS einsatz, a.ferne_kennung, a.daten, a.erstellt_at \
         FROM helfer_sichtung_ausgang a JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE a.instanz_kopplung_id = ? AND a.status IS NULL AND a.daten IS NOT NULL \
           AND e.kennung IS NOT NULL AND {} \
         ORDER BY a.id LIMIT ?",
        super::hub::spiegel_traegt_sql("a.einsatz_id", "a.instanz_kopplung_id")
    )))
    .bind(instanz_kopplung_id)
    .bind(i64::try_from(SICHTUNGEN_MAX).unwrap_or(i64::MAX))
    .fetch_all(pool)
    .await?;
    let mut rest = rest.min(SICHTUNGEN_BYTES_MAX);
    let mut liste = Vec::new();
    for z in zeilen {
        let Ok(daten) = serde_json::from_str(&z.daten) else {
            tracing::warn!(
                id = z.id,
                "Vermittlung: unlesbares Sichtungsstück übersprungen"
            );
            continue;
        };
        let s = HelferSichtung {
            id: z.id,
            einsatz: z.einsatz,
            kennung: z.ferne_kennung,
            daten,
            seit: z.erstellt_at,
        };
        if !s.is_gueltig() {
            tracing::warn!(
                id = s.id,
                "Vermittlung: ungültiges Sichtungsstück übersprungen"
            );
            continue;
        }
        if !crate::ortung::fern::passt(&mut rest, &s) {
            break;
        }
        liste.push(s);
    }
    Ok(liste)
}

/// Übernimmt die Antworten des ELW an die Stücke dieser Instanzkopplung und liefert die Ids, die
/// der Hub quittiert: alle gültigen, auch die eines schon beantworteten oder verfallenen Stücks,
/// sonst schickte das ELW sie bis zum Ablauf jede Runde neu. `daten` des Stücks fällt mit der
/// Antwort weg (E10). Ein Fehler der Datenbank quittiert nichts.
pub async fn uebernimm_ergebnisse(
    pool: &SqlitePool,
    instanz_kopplung_id: i64,
    ergebnisse: &[HelferSichtungErgebnis],
) -> Result<Vec<i64>, AppError> {
    if ergebnisse.is_empty() {
        return Ok(Vec::new());
    }
    crate::write_retry!(pool, |conn| {
        let mut quittungen = Vec::with_capacity(ergebnisse.len());
        for e in ergebnisse {
            if !e.is_gueltig() {
                continue;
            }
            let ok = (200..300).contains(&e.status);
            let ergebnis = match (&e.daten, ok) {
                (Some(d), true) if serde_json::from_value::<SendungAntwort>(d.clone()).is_ok() => {
                    Some(d.to_string())
                }
                (_, true) => {
                    tracing::warn!(id = e.id, "Vermittlung: Antwort des ELW ohne Quittung");
                    quittungen.push(e.id);
                    continue;
                }
                (_, false) => None,
            };
            sqlx::query(
                "UPDATE helfer_sichtung_ausgang \
                 SET status = ?, grund = ?, ergebnis = ?, daten = NULL, \
                     beantwortet_at = datetime('now') \
                 WHERE id = ? AND instanz_kopplung_id = ? AND status IS NULL",
            )
            .bind(i64::from(e.status))
            .bind(e.grund.as_deref().filter(|_| !ok))
            .bind(ergebnis)
            .bind(e.id)
            .bind(instanz_kopplung_id)
            .execute(&mut *conn)
            .await?;
            quittungen.push(e.id);
        }
        Ok(quittungen)
    })
}

/// Hub: löscht offene Stücke älter als [`AUSGANG_ALTER_MAX`], Antworten, die seit
/// [`AUSGANG_ALTER_MAX`] niemand abgeholt hat, und alles einer nicht mehr aktiven
/// Instanzkopplung. ELW: Antworten, die der Hub seit [`AUSGANG_ALTER_MAX`] nicht quittiert hat.
/// Liefert die Zahl der gelöschten Zeilen.
pub async fn delete_veraltet(pool: &SqlitePool) -> Result<u64, AppError> {
    let alter = chrono::Duration::from_std(AUSGANG_ALTER_MAX)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let grenze = crate::zeit::formatiere_utc(Utc::now() - alter);
    crate::write_retry!(pool, |conn| {
        let hub = sqlx::query(
            "DELETE FROM helfer_sichtung_ausgang \
             WHERE erstellt_at < ? OR beantwortet_at < ? \
                OR NOT EXISTS (SELECT 1 FROM instanz_kopplung ik \
                               WHERE ik.id = instanz_kopplung_id AND ik.zustand = 'aktiv')",
        )
        .bind(&grenze)
        .bind(&grenze)
        .execute(&mut *conn)
        .await?
        .rows_affected();
        let elw = sqlx::query("DELETE FROM helfer_sichtung_fern WHERE erstellt_at < ?")
            .bind(&grenze)
            .execute(&mut *conn)
            .await?
            .rows_affected();
        Ok(hub + elw)
    })
}

// ---------- ELW ----------

/// Anzeigename des Stellvertreter-Kontos am ELW für die Helfergeräte eines Hubs.
pub fn konto_anzeigename(hub: &str) -> String {
    format!("Helfergeräte über {hub}")
}

/// ELW: das Stellvertreter-Konto der Helfergeräte des Hubs `kopplung` in der Org `org_id`, ohne
/// Rolle und ohne Anmeldung; fehlt es, legt es eines an (E6). In der Transaktion des Aufrufers.
pub async fn konto_tx(
    conn: &mut SqliteConnection,
    kopplung: &KopplungZeile,
    org_id: i64,
) -> Result<i64, AppError> {
    let konto: Option<i64> = sqlx::query_scalar(
        "SELECT benutzer_id FROM helfer_sichtung_konto \
         WHERE instanz_kopplung_id = ? AND org_id = ?",
    )
    .bind(kopplung.id)
    .bind(org_id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(konto) = konto {
        return Ok(konto);
    }
    let konto = crate::geraet::repo::geraetekonto_anlegen(
        &mut *conn,
        org_id,
        &konto_anzeigename(&kopplung.gegenueber_name),
    )
    .await?;
    sqlx::query(
        "INSERT INTO helfer_sichtung_konto (instanz_kopplung_id, org_id, benutzer_id) \
         VALUES (?, ?, ?)",
    )
    .bind(kopplung.id)
    .bind(org_id)
    .bind(konto)
    .execute(&mut *conn)
    .await?;
    Ok(konto)
}

/// Wer am ELW als Erfasser steht.
enum Erfasser {
    /// Die ferne Kopplung: Konto und Anzeigename.
    Kopplung(i64, Option<String>),
    /// Das Konto der Helfergeräte des Hubs; Name aus dem Stück.
    Geraete,
}

/// Eine Antwort, die das ELW speichert.
struct Antwort {
    status: u16,
    grund: Option<&'static str>,
    ergebnis: Option<String>,
    einsatz_id: Option<i64>,
}

impl Antwort {
    fn abgelehnt(status: u16, grund: Option<&'static str>) -> Self {
        Self {
            status,
            grund,
            ergebnis: None,
            einsatz_id: None,
        }
    }
    fn nicht(n: NichtZustellbar) -> Self {
        match n {
            NichtZustellbar::Unbekannt => Self::abgelehnt(404, None),
            NichtZustellbar::Gespiegelt => Self::abgelehnt(409, Some(kern::GRUND_GESPIEGELT)),
            NichtZustellbar::PersonenAus => Self::abgelehnt(409, Some(kern::GRUND_PERSONEN_AUS)),
        }
    }
}

async fn speichere_tx(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    meldung_id: i64,
    a: &Antwort,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO helfer_sichtung_fern \
         (instanz_kopplung_id, meldung_id, einsatz_id, status, grund, ergebnis) \
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    )
    .bind(kopplung_id)
    .bind(meldung_id)
    .bind(a.einsatz_id)
    .bind(i64::from(a.status))
    .bind(a.grund)
    .bind(&a.ergebnis)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// ELW: verarbeitet die Stücke einer Antwort des Hubs und liefert, wie viele eine neue Antwort
/// bekamen (dann trägt die nächste Runde sie zum Hub). Außerhalb der Schreibtransaktion des
/// Abgleichs. Ein Stück mit Antwort läuft nicht noch einmal; ein technischer Fehler lässt es ohne
/// Antwort, der Hub stellt es erneut zu.
pub async fn verarbeite(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
    stuecke: &[HelferSichtung],
) -> Result<usize, AppError> {
    let mut neu = 0;
    for s in stuecke {
        let schon: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM helfer_sichtung_fern \
             WHERE instanz_kopplung_id = ? AND meldung_id = ?)",
        )
        .bind(kopplung.id)
        .bind(s.id)
        .fetch_one(pool)
        .await?;
        if schon {
            continue;
        }
        match verarbeite_eins(pool, kopplung, s).await {
            Ok(status) => {
                neu += 1;
                tracing::info!(
                    id = s.id,
                    status,
                    "Vermittlung: Sichtungsstück des Hubs verarbeitet"
                );
            }
            Err(e) => tracing::warn!(
                id = s.id,
                status = e.status().as_u16(),
                "Vermittlung: Sichtungsstück vorerst nicht verarbeitet"
            ),
        }
    }
    Ok(neu)
}

async fn verarbeite_eins(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
    s: &HelferSichtung,
) -> Result<u16, AppError> {
    let jetzt = Utc::now();
    // Nur ein Einsatz, den diese Instanz führt und dessen Org der Kopplung zugeordnet ist, wie
    // bei der Anmeldung (`fern::anmelden`).
    let einsatz: Option<(i64, i64)> = sqlx::query_as(
        "SELECT e.id, e.org_id FROM einsatz e \
         JOIN instanz_kopplung_org o ON o.org_id = e.org_id \
         WHERE e.kennung = ? AND e.spiegel = 0 AND o.kopplung_id = ? \
           AND o.widerrufen_at IS NULL",
    )
    .bind(&s.einsatz)
    .bind(kopplung.id)
    .fetch_optional(pool)
    .await?;
    let sendung = serde_json::from_value::<SendungBody>(s.daten.clone())
        .map_err(|_| AppError::Validation("Sichtungsstück unlesbar".into()))
        .and_then(|b| kern::pruefe_vermittelt(b, jetzt));
    let erfasser = match &s.kennung {
        None => Some(Erfasser::Geraete),
        Some(kennung) => {
            let ferne: Option<(i64, i64, Option<String>)> = sqlx::query_as(
                "SELECT id, benutzer_id, NULLIF(TRIM(anzeigename), '') FROM geraet_kopplung \
                 WHERE instanz_kopplung_id = ? AND ferne_kennung = ?",
            )
            .bind(kopplung.id)
            .bind(kennung)
            .fetch_optional(pool)
            .await?;
            match ferne {
                Some((id, konto, name))
                    if crate::geraet::repo::kontext_wenn_gueltig(pool, id)
                        .await?
                        .is_some()
                        && crate::helfer::auftraege::is_confirmed(pool, id).await? =>
                {
                    Some(Erfasser::Kopplung(konto, name))
                }
                _ => None,
            }
        }
    };
    let ergebnis = match crate::write_retry!(pool, |conn| {
        let a = match (&einsatz, &sendung, &erfasser) {
            (None, _, _) => Antwort::nicht(NichtZustellbar::Unbekannt),
            (_, Err(e), _) if super::is_fachlich_abgelehnt(e) => {
                Antwort::abgelehnt(e.status().as_u16(), None)
            }
            (_, Err(e), _) => return Err(AppError::Internal(e.to_string())),
            (_, _, None) => Antwort::abgelehnt(401, Some(GRUND_KOPPLUNG_BEENDET)),
            (Some((einsatz_id, org_id)), Ok(sendung), Some(erfasser)) => {
                match kern::pruefe_ziel_tx(conn, *org_id, *einsatz_id).await? {
                    Err(nicht) => Antwort::nicht(nicht),
                    Ok(beginn) => {
                        let (akteur, name) = match erfasser {
                            Erfasser::Kopplung(konto, name) => (*konto, name.clone()),
                            Erfasser::Geraete => (
                                konto_tx(conn, kopplung, *org_id).await?,
                                sendung.name.clone(),
                            ),
                        };
                        let u = kern::uebernehmen_tx(
                            conn,
                            *einsatz_id,
                            &beginn,
                            akteur,
                            name.as_deref(),
                            sendung,
                            jetzt,
                        )
                        .await?;
                        let a = Antwort {
                            status: 200,
                            grund: None,
                            ergebnis: Some(
                                serde_json::to_string(&u.antwort)
                                    .map_err(|e| AppError::Internal(e.to_string()))?,
                            ),
                            einsatz_id: Some(*einsatz_id),
                        };
                        speichere_tx(conn, kopplung.id, s.id, &a).await?;
                        return Ok((a.status, Some((*einsatz_id, akteur, u))));
                    }
                }
            }
        };
        speichere_tx(conn, kopplung.id, s.id, &a).await?;
        Ok((a.status, None))
    }) {
        // Eine fachliche Ablehnung aus Zielprüfung oder Übernahme (4xx, die Transaktion ist
        // zurückgerollt) wird zur Antwort; sonst schickte der Hub das Stück bis zum Verfall
        // jede Runde neu. Datenbank- und Serverfehler bleiben offen und kommen wieder.
        Err(e) if super::is_fachlich_abgelehnt(&e) => {
            let a = Antwort::abgelehnt(e.status().as_u16(), None);
            crate::write_retry!(pool, |conn| {
                speichere_tx(conn, kopplung.id, s.id, &a).await?;
                Ok(())
            })?;
            (a.status, None)
        }
        r => r?,
    };
    let (status, uebernahme) = ergebnis;
    if let (Some((einsatz_id, akteur, u)), Some(live)) =
        (uebernahme, crate::instanz::stammdaten::live())
    {
        kern::melden_mit(pool, live, einsatz_id, akteur, &u).await;
    }
    Ok(status)
}

#[derive(sqlx::FromRow)]
struct FernZeile {
    meldung_id: i64,
    status: i64,
    grund: Option<String>,
    ergebnis: Option<String>,
}

/// ELW: die Antworten, die der Hub noch nicht quittiert hat, aufsteigend: höchstens
/// [`ERGEBNISSE_MAX`] und [`ERGEBNISSE_BYTES_MAX`] Bytes.
pub async fn offene_ergebnisse(
    pool: &SqlitePool,
    instanz_kopplung_id: i64,
) -> Result<Vec<HelferSichtungErgebnis>, AppError> {
    let zeilen: Vec<FernZeile> = sqlx::query_as(
        "SELECT meldung_id, status, grund, ergebnis FROM helfer_sichtung_fern \
         WHERE instanz_kopplung_id = ? ORDER BY meldung_id LIMIT ?",
    )
    .bind(instanz_kopplung_id)
    .bind(i64::try_from(ERGEBNISSE_MAX).unwrap_or(i64::MAX))
    .fetch_all(pool)
    .await?;
    let mut rest = ERGEBNISSE_BYTES_MAX;
    let mut liste = Vec::new();
    for z in zeilen {
        let e = HelferSichtungErgebnis {
            id: z.meldung_id,
            status: u16::try_from(z.status).unwrap_or(500),
            grund: z.grund,
            daten: z.ergebnis.and_then(|t| serde_json::from_str(&t).ok()),
        };
        if !e.is_gueltig() {
            continue;
        }
        if !crate::ortung::fern::passt(&mut rest, &e) {
            break;
        }
        liste.push(e);
    }
    Ok(liste)
}

/// ELW: löscht die Antworten, die der Hub quittiert hat, nur dieser Instanzkopplung.
pub async fn delete_quittiert(
    pool: &SqlitePool,
    instanz_kopplung_id: i64,
    ids: &[i64],
) -> Result<u64, AppError> {
    if ids.is_empty() {
        return Ok(0);
    }
    let ids = serde_json::to_string(ids).map_err(|e| AppError::Internal(e.to_string()))?;
    crate::write_retry!(pool, |conn| {
        Ok(sqlx::query(
            "DELETE FROM helfer_sichtung_fern \
             WHERE instanz_kopplung_id = ? AND meldung_id IN (SELECT value FROM json_each(?))",
        )
        .bind(instanz_kopplung_id)
        .bind(&ids)
        .execute(&mut *conn)
        .await?
        .rows_affected())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;
    use serde_json::json;

    fn jetzt() -> DateTime<Utc> {
        Utc::now()
    }

    fn body(patienten: usize, notiz: &str, versatz_min: i64) -> SendungBody {
        let t = (jetzt() - chrono::Duration::minutes(5 + versatz_min))
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        let gesendet = (jetzt() - chrono::Duration::minutes(versatz_min))
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        serde_json::from_value(json!({
            "sent_at": gesendet,
            "triaged_by": "J. Muster",
            "patients": (0..patienten).map(|i| json!({
                "client_id": format!("p{i}"),
                "number": format!("{}", i + 1),
                "number_kind": "pat",
                "note": notiz,
                "triages": [{"client_id": format!("s{i}"), "category": "sk1", "at": t}],
            })).collect::<Vec<_>>(),
        }))
        .unwrap()
    }

    fn sendung(patienten: usize, notiz: &str, versatz_min: i64) -> Sendung {
        kern::pruefe(body(patienten, notiz, versatz_min), jetzt()).unwrap()
    }

    /// E10: Der Fingerabdruck hängt nicht an den Zeiten, die die Uhr des Handys bei jeder
    /// Wiederholung anders umrechnet; Absender, Einsatz und Inhalt ändern ihn.
    #[test]
    fn fingerabdruck_ohne_zeiten() {
        let a = Absender::Geraet(1);
        let fp = fingerabdruck(&a, 7, &sendung(2, "x", 0));
        assert_eq!(
            fp,
            fingerabdruck(&a, 7, &sendung(2, "x", 3)),
            "andere Uhr, gleich"
        );
        assert_ne!(
            fp,
            fingerabdruck(&a, 8, &sendung(2, "x", 0)),
            "anderer Einsatz"
        );
        assert_ne!(
            fp,
            fingerabdruck(&Absender::Geraet(2), 7, &sendung(2, "x", 0))
        );
        assert_ne!(
            fp,
            fingerabdruck(&a, 7, &sendung(2, "y", 0)),
            "andere Notiz"
        );
        assert_ne!(
            fp,
            fingerabdruck(&a, 7, &sendung(3, "x", 0)),
            "ein Patient mehr"
        );
        let k = Absender::Kopplung {
            kopplung_id: 1,
            ferne_kennung: "00000000-0000-4000-8000-000000000001".into(),
        };
        assert_ne!(
            fp,
            fingerabdruck(&k, 7, &sendung(2, "x", 0)),
            "Gerät ≠ Kopplung"
        );
        assert_eq!(fp.len(), 64);
    }

    /// Eine kleine Sendung ist ein Stück; eine große wird in Stücke von höchstens 16 KiB geteilt,
    /// jedes ein gültiger `SendungBody`, alle Patienten in ihrer Reihenfolge.
    #[test]
    fn stuecke_teilen_nach_groesse() {
        let klein = stuecke(&sendung(3, "kurz", 0), jetzt()).unwrap();
        assert_eq!(klein.len(), 1);
        let gross = sendung(120, &"n".repeat(kern::NOTIZ_MAX), 0);
        let teile = stuecke(&gross, jetzt()).unwrap();
        assert!(teile.len() > 1, "{} Stücke", teile.len());
        let mut ids = Vec::new();
        for t in &teile {
            assert!(
                serde_json::to_vec(t).unwrap().len() <= HELFER_DATEN_BYTES_MAX,
                "Stück zu groß"
            );
            assert!(is_daten_klein(t));
            let b: SendungBody = serde_json::from_value(t.clone()).unwrap();
            assert_eq!(b.triaged_by.as_deref(), Some("J. Muster"));
            let geprueft = kern::pruefe_vermittelt(b, jetzt()).expect("Stück besteht die Prüfung");
            ids.extend(geprueft.patienten.into_iter().map(|p| p.client_id));
        }
        let erwartet: Vec<String> = (0..120).map(|i| format!("p{i}")).collect();
        assert_eq!(ids, erwartet);
    }

    /// Die Zeiten im Stück sind die auf die Uhr des Hubs umgerechneten (E10): Das ELW prüft ohne
    /// zweiten Versatz und bekommt dieselben Zeitpunkte.
    #[test]
    fn stueck_traegt_die_umgerechneten_zeiten() {
        let s = sendung(1, "", 30);
        let erwartet = s.patienten[0].sichtungen[0].zeitpunkt.clone();
        let teil = stuecke(&s, jetzt()).unwrap().remove(0);
        let b: SendungBody = serde_json::from_value(teil).unwrap();
        let am_elw = kern::pruefe_vermittelt(b, jetzt()).unwrap();
        assert_eq!(am_elw.patienten[0].sichtungen[0].zeitpunkt, erwartet);
    }

    async fn status_und_body(r: axum::response::Response) -> (StatusCode, serde_json::Value) {
        let s = r.status();
        let b = axum::body::to_bytes(r.into_body(), usize::MAX)
            .await
            .unwrap();
        (
            s,
            serde_json::from_slice(&b).unwrap_or(serde_json::Value::Null),
        )
    }

    /// Die Antworten an die App: 202 `relayed`, 200 mit Quittung, Ablehnungen wie bei einer
    /// direkten Sendung.
    #[tokio::test]
    async fn antwort_an_die_app() {
        let (s, v) = status_und_body(antwort(Stand::Wartet)).await;
        assert_eq!(
            (s, v["status"].as_str()),
            (StatusCode::ACCEPTED, Some("relayed"))
        );
        let (s, v) = status_und_body(antwort(Stand::Beantwortet(SendungAntwort {
            patients: Vec::new(),
        })))
        .await;
        assert_eq!(s, StatusCode::OK);
        assert_eq!(v["patients"], json!([]));
        let (s, _) = status_und_body(antwort(Stand::Abgelehnt {
            status: 404,
            grund: None,
        }))
        .await;
        assert_eq!(s, StatusCode::NOT_FOUND);
        for grund in [kern::GRUND_PERSONEN_AUS, kern::GRUND_GESPIEGELT] {
            let (s, v) = status_und_body(antwort(Stand::Abgelehnt {
                status: 409,
                grund: Some(grund.into()),
            }))
            .await;
            assert_eq!(
                (s, v["reason"].as_str()),
                (StatusCode::CONFLICT, Some(grund))
            );
        }
        let (s, v) = status_und_body(antwort(Stand::Abgelehnt {
            status: 401,
            grund: Some(GRUND_KOPPLUNG_BEENDET.into()),
        }))
        .await;
        assert_eq!(
            (s, v["reason"].as_str()),
            (StatusCode::UNAUTHORIZED, Some(GRUND_KOPPLUNG_BEENDET))
        );
        let (s, v) = status_und_body(antwort(Stand::Abgelehnt {
            status: 400,
            grund: Some("irgendwas".into()),
        }))
        .await;
        assert_eq!(
            (s, v["reason"].as_str()),
            (StatusCode::BAD_REQUEST, Some(GRUND_ABGELEHNT))
        );
    }

    /// Stück und Antwort haben Grenzen wie die übrigen Helferfelder.
    #[test]
    fn stueck_und_antwort_haben_grenzen() {
        let stueck = HelferSichtung {
            id: 1,
            einsatz: "e-1".into(),
            kennung: None,
            daten: json!({}),
            seit: crate::zeit::jetzt(),
        };
        assert!(stueck.is_gueltig());
        let mut s = stueck.clone();
        s.kennung = Some("k".repeat(super::super::KENNUNG_BYTES_MAX + 1));
        assert!(!s.is_gueltig(), "Kennung zu lang");
        let mut s = stueck.clone();
        s.daten = json!({ "x": "d".repeat(HELFER_DATEN_BYTES_MAX) });
        assert!(!s.is_gueltig(), "Daten zu groß");
        let mut s = stueck;
        s.seit = "s".repeat(ZEITPUNKT_BYTES_MAX + 1);
        assert!(!s.is_gueltig());

        let e = HelferSichtungErgebnis {
            id: 1,
            status: 200,
            grund: None,
            daten: Some(json!({"patients": []})),
        };
        assert!(e.is_gueltig());
        assert!(!HelferSichtungErgebnis {
            status: 99,
            ..e.clone()
        }
        .is_gueltig());
        assert!(!HelferSichtungErgebnis {
            grund: Some("g".repeat(ART_BYTES_MAX + 1)),
            ..e.clone()
        }
        .is_gueltig());
        assert!(!HelferSichtungErgebnis {
            daten: Some(json!({ "x": "d".repeat(HELFER_DATEN_BYTES_MAX) })),
            ..e
        }
        .is_gueltig());
    }

    /// Org, Einsatz mit Kennung als Spiegel der Instanzkopplung 1 und ein Helfergerät.
    async fn grundlage() -> (SqlitePool, i64, i64) {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung, kennung) VALUES (1, 'E', 'elw/1-ab') \
             RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, zustand) \
             VALUES (1, 'elw1', 's', 'ELW', 'wird_gemeldet', 'aktiv')",
        )
        .execute(&pool)
        .await
        .unwrap();
        crate::instanz::spiegel::kontingent::testhilfe::als_spiegel(&pool, einsatz, 1).await;
        let geraet: i64 = sqlx::query_scalar(
            "INSERT INTO helfer_geraet (org_id, schluessel_hash, name_bei_antrag, geraetename, \
               geteilt, zustand, beantragt_at) \
             VALUES (1, 'k', 'Kim', '', 0, 'freigeschaltet', 'jetzt') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        (pool, einsatz, geraet)
    }

    async fn vermittle(pool: &SqlitePool, einsatz: i64, absender: &Absender, s: &Sendung) -> Stand {
        let mut conn = pool.acquire().await.unwrap();
        vermittle_tx(&mut conn, 1, einsatz, absender, s, jetzt())
            .await
            .unwrap()
    }

    /// Hub: eingereiht → zugestellt → beantwortet; die Wiederholung bekommt die Quittung, ohne
    /// neu einzureihen. Die Antwort nimmt die Patientendaten aus dem Ausgang (E10).
    #[tokio::test]
    async fn wiederholung_bekommt_die_antwort_des_elw() {
        let (pool, einsatz, geraet) = grundlage().await;
        let a = Absender::Geraet(geraet);
        let s = sendung(2, "x", 0);
        assert_eq!(vermittle(&pool, einsatz, &a, &s).await, Stand::Wartet);
        assert_eq!(
            vermittle(&pool, einsatz, &a, &s).await,
            Stand::Wartet,
            "noch offen"
        );
        let offen = list_offene(&pool, 1, usize::MAX).await.unwrap();
        assert_eq!(offen.len(), 1, "nicht doppelt eingereiht");
        assert_eq!(offen[0].einsatz, "elw/1-ab");
        assert_eq!(offen[0].kennung, None);
        let quittung = json!({"patients": [
            {"client_id": "p0", "person_id": 11, "registration_number": "R-001", "result": "new"},
            {"client_id": "p1", "person_id": 12, "registration_number": "R-002", "result": "new"},
        ]});
        let q = uebernimm_ergebnisse(
            &pool,
            1,
            &[HelferSichtungErgebnis {
                id: offen[0].id,
                status: 200,
                grund: None,
                daten: Some(quittung.clone()),
            }],
        )
        .await
        .unwrap();
        assert_eq!(q, [offen[0].id]);
        let daten: Option<String> = sqlx::query_scalar("SELECT daten FROM helfer_sichtung_ausgang")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(daten, None, "die Patientendaten fallen mit der Antwort weg");
        assert!(list_offene(&pool, 1, usize::MAX).await.unwrap().is_empty());
        let Stand::Beantwortet(antwort) = vermittle(&pool, einsatz, &a, &s).await else {
            panic!("beantwortet erwartet");
        };
        assert_eq!(serde_json::to_value(antwort).unwrap(), quittung);
        // Eine zweite Antwort auf dasselbe Stück ändert nichts, wird aber quittiert.
        let q = uebernimm_ergebnisse(
            &pool,
            1,
            &[HelferSichtungErgebnis {
                id: offen[0].id,
                status: 404,
                grund: None,
                daten: None,
            }],
        )
        .await
        .unwrap();
        assert_eq!(q, [offen[0].id]);
        assert!(matches!(
            vermittle(&pool, einsatz, &a, &s).await,
            Stand::Beantwortet(_)
        ));
    }

    /// Eine Ablehnung eines Stücks gilt für die ganze Sendung.
    #[tokio::test]
    async fn ablehnung_eines_stuecks_gilt_fuer_die_sendung() {
        let (pool, einsatz, geraet) = grundlage().await;
        let a = Absender::Geraet(geraet);
        let s = sendung(120, &"n".repeat(kern::NOTIZ_MAX), 0);
        assert_eq!(vermittle(&pool, einsatz, &a, &s).await, Stand::Wartet);
        let offen = list_offene(&pool, 1, usize::MAX).await.unwrap();
        assert!(offen.len() > 1);
        uebernimm_ergebnisse(
            &pool,
            1,
            &[HelferSichtungErgebnis {
                id: offen[1].id,
                status: 409,
                grund: Some(kern::GRUND_PERSONEN_AUS.into()),
                daten: None,
            }],
        )
        .await
        .unwrap();
        assert_eq!(
            vermittle(&pool, einsatz, &a, &s).await,
            Stand::Abgelehnt {
                status: 409,
                grund: Some(kern::GRUND_PERSONEN_AUS.into())
            }
        );
    }

    /// Eine Sendung ohne Patienten ist wie auf dem direkten Weg sofort beantwortet.
    #[tokio::test]
    async fn leere_sendung_ist_sofort_beantwortet() {
        let (pool, einsatz, geraet) = grundlage().await;
        let stand = vermittle(
            &pool,
            einsatz,
            &Absender::Geraet(geraet),
            &sendung(0, "", 0),
        )
        .await;
        assert_eq!(
            stand,
            Stand::Beantwortet(SendungAntwort {
                patients: Vec::new()
            })
        );
        assert!(list_offene(&pool, 1, usize::MAX).await.unwrap().is_empty());
    }

    /// Ein verfallenes Stück (Frist) reiht die Wiederholung neu ein; zu viele offene Stücke am
    /// Einsatz sind 503 `relay_backlog`.
    #[tokio::test]
    async fn neu_einreihen_und_stau() {
        let (pool, einsatz, geraet) = grundlage().await;
        let a = Absender::Geraet(geraet);
        let s = sendung(1, "", 0);
        vermittle(&pool, einsatz, &a, &s).await;
        sqlx::query(
            "UPDATE helfer_sichtung_ausgang SET erstellt_at = datetime('now', '-25 hours')",
        )
        .execute(&pool)
        .await
        .unwrap();
        assert_eq!(delete_veraltet(&pool).await.unwrap(), 1);
        assert_eq!(vermittle(&pool, einsatz, &a, &s).await, Stand::Wartet);
        assert_eq!(list_offene(&pool, 1, usize::MAX).await.unwrap().len(), 1);

        for i in 0..AUSGANG_JE_EINSATZ_MAX - 1 {
            sqlx::query(
                "INSERT INTO helfer_sichtung_ausgang (instanz_kopplung_id, einsatz_id, \
                 helfer_geraet_id, fingerabdruck, teil, teile, daten) VALUES (1, ?, ?, ?, 1, 1, '{}')",
            )
            .bind(einsatz)
            .bind(geraet)
            .bind(format!("f{i}"))
            .execute(&pool)
            .await
            .unwrap();
        }
        let mut conn = pool.acquire().await.unwrap();
        let fehler = vermittle_tx(&mut conn, 1, einsatz, &a, &sendung(2, "", 0), jetzt())
            .await
            .expect_err("Stau");
        assert_eq!(fehler.status(), StatusCode::SERVICE_UNAVAILABLE);
    }
}
