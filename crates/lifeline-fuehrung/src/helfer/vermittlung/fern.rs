//! Das ELW verarbeitet die Meldungen, die der Hub im Abgleich zustellt (LLH-2392, ADR-0153).
//!
//! - `angemeldet` legt eine **ferne Helfer-Kopplung** an ([`geraet_repo::anlegen_ferne`]): eine
//!   Zeile in `geraet_kopplung` mit `instanz_kopplung_id` und `ferne_kennung`, ein
//!   Stellvertreter-Gerätekonto, keine Sitzung, kein Code. Nur an einem Einsatz, der hier geführt
//!   wird und `aktiv` ist; ist die Selbstanmeldung hier geschlossen, gleich `abgelehnt`.
//! - `abgemeldet` beendet sie direkt (`abmelden_kopplung_tx`, ohne ETB, solange unbestätigt).
//! - `ziel_geaendert`, `raus`, `pausiert`, `fortgesetzt`, `quittung` und `frei` (LLH-2156) führt
//!   das ELW über die eigenen Routen der Helfer-App aus (`geraet::HELFER`), mit der Extension
//!   [`FerneHelferSitzung`] statt eines Cookies: dieselben Prüfungen, dasselbe ETB, dieselben
//!   Live-Ereignisse wie bei einer App am ELW.
//!
//! Quittiert wird eine Meldung, sobald ein erneuter Versuch nichts mehr ändert: verarbeitet,
//! fachlich abgelehnt (4xx), Wiederholung, unbekannte Art oder Kennung, fremder Einsatz, eine
//! Quittung an eine Zeile, die das ELW inzwischen gelöscht hat. Offen bleibt sie ohne Router, bei
//! 5xx oder einem Fehler der Datenbank und, solange ein Verweis einer Quittung hier noch nicht
//! angekommen ist; der Hub stellt sie mit der nächsten Runde erneut zu.
//! Die Quittungen gehen mit der nächsten Runde des Abgleichs an den Hub
//! (`helfer_meldung_quittungen`), der sie dann aus seinem Ausgang löscht. Je ferner Kopplung merkt
//! sich das ELW die höchste verarbeitete Meldung (`vermittlung_meldung_bis`, Entscheidung 7).
//!
//! Entscheide gehen den umgekehrten Weg (Entscheidung 3): Bestätigen, Ablehnen, Ziel,
//! Ortungsgerät, Entfernen und Verlängern laufen am ELW lokal wie bei jeder Helfer-Kopplung.
//! [`sammle_entscheide`] schickt je ferner Kopplung ihren Stand, solange er vom zuletzt
//! quittierten abweicht; [`merke_quittiert`] merkt ihn, sobald der Hub ihn quittiert. Weder
//! Warteschlange noch Auslöser in den Routen.
//!
//! Positionen (Spec „Positionen“): [`positionen_gewuenscht`] nennt dem Hub die fernen
//! Kopplungen, deren letzte Position das ELW braucht; [`schreibe_positionen`] führt jede gelieferte
//! über die Positionsroute der Helfer-App aus, wie eine Sendung einer App am ELW.
//!
//! Logs und Fehler tragen nur Kennungen, `art`, Status und Anzahlen, nie Profil, `daten` oder
//! Koordinaten.

use super::abbildung::{self, Verweis};
use super::hub::AngemeldetDaten;
use super::{
    EntscheidStand, HelferEntscheid, HelferMeldung, HelferPosition, MeldungArt,
    HELFER_ANFRAGE_BYTES_MAX, HELFER_ENTSCHEIDE_MAX, HELFER_POSITIONEN_MAX, HELFER_QUITTUNGEN_MAX,
    KENNUNG_BYTES_MAX,
};
use crate::error::AppError;
use crate::geraet::repo::{self as geraet_repo, NeueFerneKopplung};
use crate::geraet::GeraetKontext;
use crate::helfer::abmeldung::{EtbBeimAbmelden, KraftBeimAbmelden};
use crate::helfer::anmeldung::{self, HelferEndeGrund, ProfilEingabe, ZielEingabe};
use crate::helfer::{HelferStatus, HelferZielArt};
use crate::instanz::repo::KopplungZeile;
use axum::http::{Method, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{SqliteConnection, SqlitePool};
use std::collections::{HashMap, HashSet};
use tower::ServiceExt;

/// Die ferne Helfer-Kopplung, für die das ELW eine Route der Helfer-App ausführt. Nur dieses
/// Modul legt sie als Extension an eine Anfrage im Prozess (wie `spiegel::antrag::AntragAkteur`);
/// von außen lässt sie sich nicht setzen. `routes::helfer::HelferSitzung` nimmt sie vor dem
/// Cookie und lädt die Kopplung über [`load_kontext`].
#[derive(Debug, Clone)]
pub struct FerneHelferSitzung {
    pub kopplung_id: i64,
}

/// Kontext der fernen Kopplung `kopplung_id`, wenn sie gilt (wie
/// `geraet::repo::kontext_wenn_gueltig`) und fern ist. `None` heißt 401.
pub async fn load_kontext(
    pool: &SqlitePool,
    kopplung_id: i64,
) -> Result<Option<GeraetKontext>, AppError> {
    let fern: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM geraet_kopplung \
         WHERE id = ? AND ansicht = 'helfer' AND instanz_kopplung_id IS NOT NULL)",
    )
    .bind(kopplung_id)
    .fetch_one(pool)
    .await?;
    if !fern {
        return Ok(None);
    }
    geraet_repo::kontext_wenn_gueltig(pool, kopplung_id).await
}

/// Was aus einer Meldung wird.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Ergebnis {
    /// Verarbeitet; `vermittlung_meldung_bis` ist gesetzt.
    Verarbeitet,
    /// Quittiert ohne Wirkung: Wiederholung, unbekannt, fremd, gelöscht oder fachlich abgelehnt.
    Verworfen,
    /// Keine Quittung; der Hub stellt sie erneut zu.
    Offen,
}

/// Eine ferne Kopplung zu `(instanz_kopplung_id, ferne_kennung)`.
#[derive(Debug, sqlx::FromRow)]
struct FerneZeile {
    id: i64,
    einsatz_id: i64,
    benutzer_id: i64,
    vermittlung_meldung_bis: i64,
}

/// Verarbeitet die Meldungen einer Antwort des Hubs und liefert die Kennungen der Meldungen, die
/// das ELW quittiert. Außerhalb der Schreibtransaktion des Abgleichs; `router` führt die Schritte
/// über die eigenen Routen aus, wie `spiegel::antrag::ausfuehren`. Bleibt eine Meldung offen,
/// wartet jede spätere derselben Kopplung in diesem Paket mit, damit die Reihenfolge hält.
/// Ausnahme `raus` und `abgemeldet`: sie warten nie. Sind sie erledigt, ist die Kopplung beendet,
/// frühere Schritte bekämen 401 und die Reihenfolge zählt nicht mehr; die davor offenen oder
/// zurückgestellten Meldungen derselben Kopplung werden dann quittiert und verworfen. Das
/// Wasserzeichen `vermittlung_meldung_bis` steht danach auf der Id der Beendigung. Das ist
/// sicher: Der Hub liefert nach Id aufsteigend, alles Verworfene hat eine kleinere Id und wäre
/// ohnehin als Wiederholung verworfen worden, alles Spätere hat eine größere und läuft normal;
/// die Beendigung selbst läuft nie zweimal, weil ihre Id dann `<= bis` ist.
pub async fn verarbeite_meldungen(
    pool: &SqlitePool,
    router: Option<&axum::Router>,
    kopplung: &KopplungZeile,
    meldungen: &[HelferMeldung],
) -> Result<Vec<i64>, AppError> {
    let mut quittungen = Vec::with_capacity(meldungen.len());
    let mut wartend: HashSet<&str> = HashSet::new();
    // Ids der offenen oder zurückgestellten Meldungen je Kennung, für das Beenden unten.
    let mut zurueck: HashMap<&str, Vec<i64>> = HashMap::new();
    let (mut verarbeitet, mut verworfen) = (0usize, 0usize);
    for m in meldungen {
        let beendet = matches!(m.art(), Some(MeldungArt::Raus | MeldungArt::Abgemeldet));
        if !beendet && wartend.contains(m.kennung.as_str()) {
            zurueck.entry(m.kennung.as_str()).or_default().push(m.id);
            continue;
        }
        let ergebnis = match verarbeite(pool, router, kopplung, m).await {
            Ok(e) => e,
            // Fachlich abgelehnt (400, 404, 409, 422): ein erneuter Versuch hilft nicht. Ein
            // Constraint oder der Spiegelschutz ist technisch und bleibt offen (LLH-2409).
            Err(e) if super::is_fachlich_abgelehnt(&e) => {
                tracing::info!(
                    meldung = m.id,
                    art = art_text(m),
                    status = e.status().as_u16(),
                    "Vermittlung: Meldung abgewiesen"
                );
                Ergebnis::Verworfen
            }
            Err(e) => {
                tracing::warn!(
                    meldung = m.id,
                    art = art_text(m),
                    status = e.status().as_u16(),
                    "Vermittlung: Meldung vorerst nicht verarbeitet"
                );
                Ergebnis::Offen
            }
        };
        match ergebnis {
            Ergebnis::Verarbeitet => {
                verarbeitet += 1;
                quittungen.push(m.id);
            }
            Ergebnis::Verworfen => {
                verworfen += 1;
                quittungen.push(m.id);
            }
            Ergebnis::Offen => {
                wartend.insert(m.kennung.as_str());
                zurueck.entry(m.kennung.as_str()).or_default().push(m.id);
            }
        }
        if beendet && ergebnis != Ergebnis::Offen {
            // Kopplung beendet: was davor offen war, wird quittiert und verworfen.
            wartend.remove(m.kennung.as_str());
            if let Some(ids) = zurueck.remove(m.kennung.as_str()) {
                verworfen += ids.len();
                quittungen.extend(ids);
            }
        }
    }
    tracing::debug!(
        verarbeitet,
        verworfen,
        offen = meldungen.len() - quittungen.len(),
        "Vermittlung: Meldungen des Hubs"
    );
    Ok(quittungen)
}

/// `art` für das Log: nur ein bekannter Wire-Wert, nie der Text des Hubs.
fn art_text(m: &HelferMeldung) -> &'static str {
    m.art().map_or("unbekannt", |a| a.as_str())
}

async fn verarbeite(
    pool: &SqlitePool,
    router: Option<&axum::Router>,
    kopplung: &KopplungZeile,
    m: &HelferMeldung,
) -> Result<Ergebnis, AppError> {
    // Eine unbekannte Art (neuerer Hub) wird quittiert und verworfen, sonst stellte der Hub sie
    // 24 h lang jede Runde neu zu.
    let Some(art) = m.art() else {
        return Ok(Ergebnis::Verworfen);
    };
    if !super::is_kennung_gueltig(&m.kennung) {
        return Ok(Ergebnis::Verworfen);
    }
    let ferne: Option<FerneZeile> = sqlx::query_as(
        "SELECT id, einsatz_id, benutzer_id, vermittlung_meldung_bis FROM geraet_kopplung \
         WHERE instanz_kopplung_id = ? AND ferne_kennung = ?",
    )
    .bind(kopplung.id)
    .bind(&m.kennung)
    .fetch_optional(pool)
    .await?;
    match (art, ferne) {
        // Wiederholung einer schon verarbeiteten Meldung.
        (_, Some(f)) if m.id <= f.vermittlung_meldung_bis => Ok(Ergebnis::Verworfen),
        // Schon angelegt (Entscheidung 7).
        (MeldungArt::Angemeldet, Some(_)) => Ok(Ergebnis::Verworfen),
        (MeldungArt::Angemeldet, None) => anmelden(pool, kopplung, m).await,
        // Unbekannte Kennung: quittieren und verwerfen.
        (_, None) => Ok(Ergebnis::Verworfen),
        (MeldungArt::Abgemeldet, Some(f)) => abmelden(pool, &f, m.id).await,
        (art, Some(f)) => match router {
            Some(router) => ueber_route(pool, router, &f, art, m).await,
            None => Ok(Ergebnis::Offen),
        },
    }
}

/// Merkt die verarbeitete Meldung an der fernen Kopplung (ein Schritt der Transaktion).
async fn merke_meldung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    meldung_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE geraet_kopplung \
         SET vermittlung_meldung_bis = MAX(vermittlung_meldung_bis, ?) WHERE id = ?",
    )
    .bind(meldung_id)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Ablauf der fernen Kopplung aus `laeuft_ab_at` des Hubs: höchstens die Dauer einer
/// unbestätigten Kopplung ab jetzt. `None` für einen unlesbaren oder vergangenen Wert.
fn ablauf(laeuft_ab_at: &str, jetzt: chrono::DateTime<chrono::Utc>) -> Option<String> {
    let ende = crate::zeit::parse_utc(laeuft_ab_at)?;
    if ende <= jetzt {
        return None;
    }
    let hoechstens = jetzt + chrono::Duration::minutes(geraet_repo::HELFER_UNBESTAETIGT_MINUTEN);
    Some(crate::zeit::formatiere_utc(ende.min(hoechstens)))
}

/// Das eigene Ziel zu einem Verweis des Hubs auf eine Einheit oder ein Fahrzeug, ungeprüft gegen
/// Auflösung und Ende. `None` für eine andere Tabelle oder eine Zeile, die es hier nicht gibt.
async fn ziel_innen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    v: &Verweis,
) -> Result<Option<ZielEingabe>, AppError> {
    let kind = match v.tabelle.as_str() {
        "einheit" => HelferZielArt::Einheit,
        "fahrzeug" => HelferZielArt::Fahrzeug,
        _ => return Ok(None),
    };
    Ok(abbildung::nach_innen(conn, einsatz_id, v)
        .await?
        .map(|id| ZielEingabe { kind, id }))
}

/// `angemeldet`: legt die ferne Kopplung an (Entscheidungen 1 und 10).
async fn anmelden(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
    m: &HelferMeldung,
) -> Result<Ergebnis, AppError> {
    let Ok(d) = serde_json::from_value::<AngemeldetDaten>(m.daten.clone()) else {
        return Ok(Ergebnis::Verworfen);
    };
    // Nur ein Einsatz, den diese Instanz führt und dessen Org der Kopplung zugeordnet ist, wie
    // bei den Anträgen (`spiegel::antrag`).
    let einsatz: Option<(i64, bool, bool)> = sqlx::query_as(
        "SELECT e.id, e.status = 'aktiv' AND e.geloescht_at IS NULL, \
                e.helfer_selbstanmeldung <> 0 \
         FROM einsatz e JOIN instanz_kopplung_org o ON o.org_id = e.org_id \
         WHERE e.kennung = ? AND e.spiegel = 0 AND o.kopplung_id = ? \
           AND o.widerrufen_at IS NULL",
    )
    .bind(&m.einsatz)
    .bind(kopplung.id)
    .fetch_optional(pool)
    .await?;
    let Some((einsatz_id, true, offen)) = einsatz else {
        return Ok(Ergebnis::Verworfen);
    };
    let Some(laeuft_ab_at) = ablauf(&d.laeuft_ab_at, chrono::Utc::now()) else {
        return Ok(Ergebnis::Verworfen);
    };
    // Dieselbe Prüfung wie bei einer Anmeldung hier; ein ungültiges Profil ist 400 (verworfen).
    let profil = anmeldung::check_profil(ProfilEingabe {
        name: d.name,
        qualifications: d.qualifikationen,
        phone: d.telefon,
    })?;
    let ziel_verweis = d.ziel;
    let kopplung_id = crate::write_retry!(pool, |conn| {
        let ziel = match &ziel_verweis {
            Some(v) => match ziel_innen(conn, einsatz_id, v).await? {
                // Ein aufgelöstes oder fremdes Ziel fällt weg; die Leitung teilt dann zu.
                Some(z) => match anmeldung::check_ziel(conn, einsatz_id, Some(z)).await {
                    Ok(spalte) => Some(spalte),
                    Err(e) if e.status().is_client_error() => None,
                    Err(e) => return Err(e),
                },
                None => None,
            },
            None => None,
        };
        let id = geraet_repo::anlegen_ferne(
            conn,
            NeueFerneKopplung {
                einsatz_id,
                instanz_kopplung_id: kopplung.id,
                ferne_kennung: &m.kennung,
                anzeigename: &profil.name,
                qualifikationen: profil.qualifikationen.as_deref(),
                telefon: profil.telefon.as_deref(),
                ziel,
                ortung_gewuenscht: d.ortung_gewuenscht,
                person_gewuenscht: d.person_gewuenscht,
                laeuft_ab_at: &laeuft_ab_at,
                abgelehnt: !offen,
            },
        )
        .await?;
        merke_meldung(conn, id, m.id).await?;
        Ok(id)
    })?;
    tracing::info!(
        kopplung_id,
        meldung = m.id,
        abgelehnt = !offen,
        "Vermittlung: ferne Helfer-Kopplung angelegt"
    );
    if let Some(live) = crate::instanz::stammdaten::live() {
        live.publiziere_helfer(einsatz_id, kopplung_id);
    }
    Ok(Ergebnis::Verarbeitet)
}

/// `abgemeldet`: beendet die ferne Kopplung wie ein Abmelden in der App, ohne ETB, solange sie
/// unbestätigt ist. Eine schon beendete bleibt, wie sie ist.
async fn abmelden(
    pool: &SqlitePool,
    f: &FerneZeile,
    meldung_id: i64,
) -> Result<Ergebnis, AppError> {
    let abgemeldet = crate::write_retry!(pool, |conn| {
        let a = crate::helfer::abmeldung::abmelden_kopplung_tx(
            conn,
            f.einsatz_id,
            f.id,
            f.benutzer_id,
            EtbBeimAbmelden::AusserUnbestaetigt,
            KraftBeimAbmelden::Bleibt,
        )
        .await?;
        merke_meldung(conn, f.id, meldung_id).await?;
        Ok(a)
    })?;
    if let (Some(a), Some(live)) = (&abgemeldet, crate::instanz::stammdaten::live()) {
        crate::helfer::abmeldung::melde_abgemeldet_live(live, a);
    }
    Ok(Ergebnis::Verarbeitet)
}

/// `daten` der Meldung `ziel_geaendert`.
#[derive(Debug, Deserialize)]
struct ZielDaten {
    ziel: Verweis,
}

/// `daten` der Meldung `quittung`: ein Schritt an einer Empfängerzeile eines Auftrags.
#[derive(Debug, Deserialize)]
struct QuittungDaten {
    auftrag: Verweis,
    empfaenger: Verweis,
    /// Einer der Schritte aus [`SCHRITTE`].
    schritt: String,
    /// Grund beim Ablehnen.
    #[serde(default)]
    grund: Option<String>,
    /// Rückmeldung bei „Erledigt“.
    #[serde(default)]
    rueckmeldung: Option<String>,
}

/// Schritt einer Quittung und das Ende der Route der Helfer-App dazu.
const SCHRITTE: &[(&str, &str)] = &[
    ("quittieren", "acknowledge"),
    ("annehmen", "accept"),
    ("ablehnen", "decline"),
    ("erledigen", "complete"),
];

/// Der Schritt einer Quittung zum Ende `ende` der Route der Helfer-App. Der Hub reiht ihn so als
/// Meldung ein (`routes::helfer`), damit beide Seiten dieselben Namen aus [`SCHRITTE`] lesen.
pub fn quittung_schritt(ende: &str) -> Option<&'static str> {
    SCHRITTE.iter().find(|(_, e)| *e == ende).map(|(s, _)| *s)
}

/// Was aus einer Quittung wird, deren Verweise nicht alle übersetzbar sind (`(Verweis, Zeile)`).
/// Ein Verweis mit `gegen` nennt eine Zeile, die vom ELW stammt und hier schon bestand
/// ([`abbildung`]); fehlt sie jetzt im Einsatz, hat das ELW sie gelöscht (Berichtigung ohne diesen
/// Empfänger, gelöschter Auftrag). Sie kommt nicht wieder, also verworfen: sonst wartete jede
/// spätere Meldung der Kennung bis zum Ablauf im Ausgang des Hubs. Nur ein Verweis ohne `gegen`
/// kann noch ankommen (Review Focus 4): offen.
fn quittung_ohne_zeile(verweise: &[(&Verweis, Option<i64>)]) -> Ergebnis {
    let gestrichen = verweise
        .iter()
        .any(|(v, zeile)| zeile.is_none() && v.gegen.is_some());
    if gestrichen {
        Ergebnis::Verworfen
    } else {
        Ergebnis::Offen
    }
}

/// Die Anfrage an die Route der Helfer-App zu einer Meldung: Methode, Pfad, Body. `Err` trägt
/// das Ergebnis, wenn es keine Anfrage gibt.
async fn anfrage_fuer(
    pool: &SqlitePool,
    f: &FerneZeile,
    art: MeldungArt,
    m: &HelferMeldung,
) -> Result<Result<(Method, String, Value), Ergebnis>, AppError> {
    Ok(Ok(match art {
        MeldungArt::ZielGeaendert => {
            let Ok(d) = serde_json::from_value::<ZielDaten>(m.daten.clone()) else {
                return Ok(Err(Ergebnis::Verworfen));
            };
            let mut conn = pool.acquire().await?;
            // Ziele stammen vom ELW; fehlt eines hier, gibt es es nicht mehr.
            let Some(z) = ziel_innen(&mut conn, f.einsatz_id, &d.ziel).await? else {
                return Ok(Err(Ergebnis::Verworfen));
            };
            (
                Method::PUT,
                "/api/devices/me".to_owned(),
                json!({ "target": { "kind": z.kind.as_str(), "id": z.id } }),
            )
        }
        MeldungArt::Raus => (Method::POST, "/api/devices/me/leave".to_owned(), json!({})),
        MeldungArt::Frei => (
            Method::POST,
            "/api/devices/me/available".to_owned(),
            json!({}),
        ),
        MeldungArt::Pausiert | MeldungArt::Fortgesetzt => (
            Method::PUT,
            "/api/devices/me/position".to_owned(),
            json!({ "paused": art == MeldungArt::Pausiert }),
        ),
        MeldungArt::Quittung => {
            let Ok(d) = serde_json::from_value::<QuittungDaten>(m.daten.clone()) else {
                return Ok(Err(Ergebnis::Verworfen));
            };
            let Some((_, ende)) = SCHRITTE.iter().find(|(s, _)| *s == d.schritt) else {
                return Ok(Err(Ergebnis::Verworfen));
            };
            if d.auftrag.tabelle != "auftrag" || d.empfaenger.tabelle != "auftrag_empfaenger" {
                return Ok(Err(Ergebnis::Verworfen));
            }
            let mut conn = pool.acquire().await?;
            let auftrag = abbildung::nach_innen(&mut conn, f.einsatz_id, &d.auftrag).await?;
            let empfaenger = abbildung::nach_innen(&mut conn, f.einsatz_id, &d.empfaenger).await?;
            let (Some(auftrag), Some(empfaenger)) = (auftrag, empfaenger) else {
                return Ok(Err(quittung_ohne_zeile(&[
                    (&d.auftrag, auftrag),
                    (&d.empfaenger, empfaenger),
                ])));
            };
            let body = match *ende {
                "decline" => json!({ "reason": d.grund }),
                "complete" => json!({ "report": d.rueckmeldung }),
                _ => json!({}),
            };
            (
                Method::POST,
                format!("/api/devices/me/tasks/{auftrag}/recipients/{empfaenger}/{ende}"),
                body,
            )
        }
        MeldungArt::Angemeldet | MeldungArt::Abgemeldet => return Ok(Err(Ergebnis::Verworfen)),
    }))
}

/// Ruft eine Route der Helfer-App im eigenen Router auf, als die ferne Kopplung `kopplung_id`
/// ([`FerneHelferSitzung`] statt eines Cookies). Liefert den Status.
async fn rufe_route(
    router: &axum::Router,
    kopplung_id: i64,
    methode: Method,
    pfad: &str,
    body: &Value,
) -> Result<StatusCode, AppError> {
    let mut anfrage = axum::http::Request::builder()
        .method(methode)
        .uri(pfad)
        .header(axum::http::header::CONTENT_TYPE, "application/json")
        .body(axum::body::Body::from(body.to_string()))
        .map_err(|e| AppError::Internal(e.to_string()))?;
    anfrage
        .extensions_mut()
        .insert(FerneHelferSitzung { kopplung_id });
    Ok(router
        .clone()
        .oneshot(anfrage)
        .await
        .map_err(|e| AppError::Internal(format!("{e:?}")))?
        .status())
}

/// Führt die Meldung über die Route der Helfer-App aus, als die ferne Kopplung. 2xx und 4xx
/// quittieren (ein 4xx ist fachlich abgelehnt), 5xx nicht.
async fn ueber_route(
    pool: &SqlitePool,
    router: &axum::Router,
    f: &FerneZeile,
    art: MeldungArt,
    m: &HelferMeldung,
) -> Result<Ergebnis, AppError> {
    let (methode, pfad, body) = match anfrage_fuer(pool, f, art, m).await? {
        Ok(a) => a,
        Err(ergebnis) => return Ok(ergebnis),
    };
    let status = rufe_route(router, f.id, methode, &pfad, &body).await?;
    if status.is_server_error() {
        tracing::warn!(
            status = status.as_u16(),
            art = art.as_str(),
            "Vermittlung: Schritt der fernen Kopplung vorübergehend gescheitert"
        );
        return Ok(Ergebnis::Offen);
    }
    if !status.is_success() {
        tracing::info!(
            status = status.as_u16(),
            art = art.as_str(),
            "Vermittlung: Schritt der fernen Kopplung abgelehnt"
        );
    }
    crate::write_retry!(pool, |conn| { merke_meldung(conn, f.id, m.id).await })?;
    Ok(Ergebnis::Verarbeitet)
}

// ── Positionen vom Hub ───────────────────────────────────────────────────────────────────────

/// Die Kennungen der fernen Kopplungen der Instanzkopplung `kopplung`, deren letzte Position das
/// ELW beim Hub anfragt (`helfer_positionen_gewuenscht`): `aktiv`, offen, nicht pausiert, mit
/// „Mich orten lassen“, und Ortungsgerät oder zugeordnete Person mit „Mich als Person orten“.
/// Höchstens [`HELFER_POSITIONEN_MAX`], nach der ID. Ob die Organisation die Ortung erlaubt,
/// prüft die Route beim Schreiben.
pub async fn positionen_gewuenscht(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
) -> Result<Vec<String>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT ferne_kennung FROM geraet_kopplung \
         WHERE instanz_kopplung_id = ? AND ansicht = 'helfer' AND ferne_kennung IS NOT NULL \
           AND helfer_zustand = 'aktiv' AND widerrufen_at IS NULL \
           AND laeuft_ab_at > datetime('now') AND pausiert_at IS NULL \
           AND ortung_gewuenscht <> 0 \
           AND (ortungsgeraet <> 0 OR (person_id IS NOT NULL AND person_gewuenscht <> 0)) \
         ORDER BY id LIMIT ?",
    )
    .bind(kopplung.id)
    .bind(i64::try_from(HELFER_POSITIONEN_MAX).unwrap_or(i64::MAX))
    .fetch_all(pool)
    .await?)
}

/// Schreibt die Positionen, die der Hub geliefert hat, über die Positionsroute der Helfer-App
/// (`PUT /api/devices/me/position`) als die jeweilige ferne Kopplung dieser Instanzkopplung:
/// Ortung der Organisation, Rolle, Pause, Ende, Vorrang des jüngeren Zeitpunkts und die Drossel
/// der Live-Meldung gelten wie bei einer App am ELW. Ohne Router geschieht nichts. Eine
/// abgewiesene Position fällt; gezählt wird sie in einer Sammelzeile ohne Kennung und
/// Koordinaten, die nächste kommt mit dem nächsten Abgleich.
pub async fn schreibe_positionen(
    pool: &SqlitePool,
    router: Option<&axum::Router>,
    kopplung: &KopplungZeile,
    positionen: &[HelferPosition],
) -> Result<(), AppError> {
    let Some(router) = router else {
        return Ok(());
    };
    let positionen = &positionen[..positionen.len().min(HELFER_POSITIONEN_MAX)];
    if positionen.is_empty() {
        return Ok(());
    }
    let kennungen: Vec<&str> = positionen.iter().map(|p| p.kennung.as_str()).collect();
    let liste = serde_json::to_string(&kennungen).map_err(|e| AppError::Internal(e.to_string()))?;
    let ferne: HashMap<String, i64> = sqlx::query_as::<_, (String, i64)>(
        "SELECT ferne_kennung, id FROM geraet_kopplung \
         WHERE instanz_kopplung_id = ? AND ansicht = 'helfer' \
           AND ferne_kennung IN (SELECT value FROM json_each(?))",
    )
    .bind(kopplung.id)
    .bind(&liste)
    .fetch_all(pool)
    .await?
    .into_iter()
    .collect();
    let mut fehler = 0u64;
    for p in positionen {
        let (Some(&id), Some(zeitpunkt)) =
            (ferne.get(&p.kennung), crate::zeit::parse_utc(&p.zeitpunkt))
        else {
            fehler += 1;
            continue;
        };
        let body = json!({
            "lat": p.lat,
            "lon": p.lon,
            "accuracy_m": p.genauigkeit,
            "recorded_at": zeitpunkt.to_rfc3339(),
        });
        match rufe_route(router, id, Method::PUT, "/api/devices/me/position", &body).await {
            Ok(status) if status.is_success() => {}
            _ => fehler += 1,
        }
    }
    if fehler > 0 {
        // Je Instanzkopplung gezählt; weder Kennung noch Koordinaten stehen im Log.
        static FEHLER: crate::log_drossel::SammelzeileJe = crate::log_drossel::SammelzeileJe::neu();
        let mut faellig = None;
        for _ in 0..fehler {
            faellig = FEHLER.zaehlen(&kopplung.id.to_string()).or(faellig);
        }
        if let Some(f) = faellig {
            tracing::warn!(
                kopplung_id = kopplung.id,
                anzahl = f.anzahl,
                seit_s = f.seit_s,
                "Vermittlung: Positionen des Hubs nicht geschrieben, Sammelzeile"
            );
        }
    }
    Ok(())
}

// ── Entscheide an den Hub (Entscheidung 3) ───────────────────────────────────────────────────

/// Platz der Entscheide in einer Anfrage: [`HELFER_ANFRAGE_BYTES_MAX`] abzüglich dessen, was die
/// übrigen Helferfelder der Anfrage höchstens belegen (Meldungs-Quittungen als `i64` mit Komma,
/// gewünschte Positionen als Kennung mit Anführungszeichen und Komma, Feldnamen und Klammern).
pub const ENTSCHEIDE_BYTES_MAX: usize = HELFER_ANFRAGE_BYTES_MAX
    - HELFER_QUITTUNGEN_MAX * 21
    - HELFER_POSITIONEN_MAX * (KENNUNG_BYTES_MAX + 3)
    - 256;

/// Eine ferne Kopplung mit allem, woraus ihr [`EntscheidStand`] entsteht.
#[derive(Debug, sqlx::FromRow)]
struct StandZeile {
    einsatz_id: i64,
    ferne_kennung: String,
    helfer_zustand: Option<String>,
    beendet: bool,
    ende_grund: Option<String>,
    einheit_id: Option<i64>,
    fahrzeug_id: Option<i64>,
    person_id: Option<i64>,
    ortungsgeraet: bool,
    laeuft_ab_at: String,
    vermittlung_quittiert: Option<String>,
    letztes_ereignis: Option<String>,
}

/// Der Stand einer fernen Kopplung für den Hub. Eine beendete trägt nur Zustand und Grund.
async fn stand_von(
    conn: &mut SqliteConnection,
    z: &StandZeile,
) -> Result<EntscheidStand, AppError> {
    let zustand = match z.helfer_zustand.as_deref().and_then(HelferStatus::parse) {
        Some(HelferStatus::Abgelehnt) => HelferStatus::Abgelehnt,
        _ if z.beendet => HelferStatus::Beendet,
        Some(HelferStatus::Aktiv) => HelferStatus::Aktiv,
        _ => HelferStatus::Unbestaetigt,
    };
    let grund = match zustand {
        HelferStatus::Abgelehnt => Some(HelferEndeGrund::Abgelehnt),
        HelferStatus::Beendet => Some(
            z.ende_grund
                .as_deref()
                .and_then(HelferEndeGrund::parse)
                .unwrap_or(
                    if z.letztes_ereignis.as_deref()
                        == Some(geraet_repo::KopplungEreignis::Abgemeldet.as_str())
                    {
                        HelferEndeGrund::Abgemeldet
                    } else {
                        HelferEndeGrund::Widerrufen
                    },
                ),
        ),
        HelferStatus::Unbestaetigt | HelferStatus::Aktiv => None,
    };
    if grund.is_some() {
        return Ok(EntscheidStand {
            zustand: zustand.as_str().to_owned(),
            grund: grund.map(|g| g.as_str().to_owned()),
            ziel: None,
            person: false,
            person_verweis: None,
            ortungsgeraet: false,
            laeuft_ab_at: None,
        });
    }
    let ziel = match (z.einheit_id, z.fahrzeug_id) {
        (Some(id), _) => Some(abbildung::nach_aussen(conn, z.einsatz_id, "einheit", id).await?),
        (None, Some(id)) => Some(abbildung::nach_aussen(conn, z.einsatz_id, "fahrzeug", id).await?),
        (None, None) => None,
    };
    let person_verweis = match z.person_id {
        Some(id) => Some(abbildung::nach_aussen(conn, z.einsatz_id, "person", id).await?),
        None => None,
    };
    Ok(EntscheidStand {
        zustand: zustand.as_str().to_owned(),
        grund: None,
        ziel,
        person: z.person_id.is_some(),
        person_verweis,
        ortungsgeraet: z.ortungsgeraet,
        laeuft_ab_at: Some(z.laeuft_ab_at.clone()),
    })
}

/// Die Entscheide für den Hub der Instanzkopplung `kopplung`: je ferne Kopplung, auch beendete,
/// ihr Stand, wenn er vom zuletzt quittierten (`vermittlung_quittiert`) abweicht. Höchstens
/// [`HELFER_ENTSCHEIDE_MAX`] im Platz [`ENTSCHEIDE_BYTES_MAX`], nach der ID; die übrigen kommen
/// mit einer späteren Runde.
///
/// - Ein unbestätigter Stand geht nie hinaus (LLH-2409, Punkt 6): Vor der Bestätigung ändert hier
///   nur das Gerät selbst das Ziel (Meldung `ziel_geaendert`, der Hub kennt es schon); die Leitung
///   setzt ein anderes Ziel erst mit dem Bestätigen, und das geht als `aktiv`. Ein gesendeter
///   unbestätigter Stand brächte nichts Neues und überschriebe am Hub im Rennen eine Zieländerung,
///   die das Gerät gerade gemeldet hat.
/// - Die Abfrage liest nicht (LLH-2409, Punkt 5): eine beendete, deren Ende quittiert ist; eine
///   offene, die abgelaufen ist (am Hub läuft sie mit demselben Ablauf ab); jede an einem
///   Einsatz, der nicht mehr `aktiv` oder gelöscht ist (der Hub beendet seine vermittelten
///   Kopplungen dort mit der Übernahme, `geraet::repo::widerrufe_am_spiegel`).
pub async fn sammle_entscheide(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
) -> Result<Vec<HelferEntscheid>, AppError> {
    let mut conn = pool.acquire().await?;
    let zeilen: Vec<StandZeile> = sqlx::query_as(
        "SELECT gk.einsatz_id, gk.ferne_kennung, gk.helfer_zustand, \
                gk.widerrufen_at IS NOT NULL AS beendet, gk.ende_grund, gk.einheit_id, \
                gk.fahrzeug_id, gk.person_id, \
                gk.ortungsgeraet <> 0 AS ortungsgeraet, gk.laeuft_ab_at, \
                gk.vermittlung_quittiert, \
                (SELECT ereignis FROM geraet_kopplung_ereignis \
                 WHERE kopplung_id = gk.id ORDER BY id DESC LIMIT 1) AS letztes_ereignis \
         FROM geraet_kopplung gk JOIN einsatz e ON e.id = gk.einsatz_id \
         WHERE gk.instanz_kopplung_id = ? AND gk.ansicht = 'helfer' \
           AND gk.ferne_kennung IS NOT NULL \
           AND e.status = 'aktiv' AND e.geloescht_at IS NULL \
           AND (gk.widerrufen_at IS NOT NULL OR gk.laeuft_ab_at > datetime('now')) \
           AND COALESCE( \
                 CASE WHEN gk.widerrufen_at IS NOT NULL \
                           AND json_valid(gk.vermittlung_quittiert) = 1 \
                      THEN json_extract(gk.vermittlung_quittiert, '$.zustand') END \
                 IN ('abgelehnt', 'beendet'), 0) = 0 \
         ORDER BY gk.id",
    )
    .bind(kopplung.id)
    .fetch_all(&mut *conn)
    .await?;
    let mut rest = ENTSCHEIDE_BYTES_MAX;
    let mut entscheide = Vec::new();
    for z in zeilen {
        if entscheide.len() >= HELFER_ENTSCHEIDE_MAX {
            break;
        }
        let stand = stand_von(&mut conn, &z).await?;
        let vorher: Option<EntscheidStand> = z
            .vermittlung_quittiert
            .as_deref()
            .and_then(|q| serde_json::from_str(q).ok());
        if vorher.as_ref() == Some(&stand) || stand.zustand == HelferStatus::Unbestaetigt.as_str() {
            continue;
        }
        let e = HelferEntscheid {
            kennung: z.ferne_kennung,
            art: stand.art_nach(vorher.as_ref()).as_str().to_owned(),
            daten: serde_json::to_value(&stand).map_err(|e| AppError::Internal(e.to_string()))?,
        };
        if !crate::ortung::fern::passt(&mut rest, &e) {
            break;
        }
        entscheide.push(e);
    }
    Ok(entscheide)
}

/// Merkt den Stand der Entscheide, die der Hub quittiert hat, an ihren fernen Kopplungen
/// (`vermittlung_quittiert`). Gespeichert wird der gesendete Stand, nicht der aktuelle: Hat die
/// Leitung inzwischen wieder etwas geändert, weicht der Stand ab und geht mit der nächsten Runde.
/// Nur Kopplungen dieser Instanzkopplung.
pub async fn merke_quittiert(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
    gesendet: &[HelferEntscheid],
    quittungen: &[String],
) -> Result<(), AppError> {
    let quittiert: HashSet<&str> = quittungen.iter().map(String::as_str).collect();
    let treffer: Vec<&HelferEntscheid> = gesendet
        .iter()
        .filter(|e| quittiert.contains(e.kennung.as_str()))
        .collect();
    if treffer.is_empty() {
        return Ok(());
    }
    crate::write_retry!(pool, |conn| {
        for e in &treffer {
            sqlx::query(
                "UPDATE geraet_kopplung SET vermittlung_quittiert = ? \
                 WHERE instanz_kopplung_id = ? AND ferne_kennung = ?",
            )
            .bind(e.daten.to_string())
            .bind(kopplung.id)
            .bind(&e.kennung)
            .execute(&mut *conn)
            .await?;
        }
        Ok(())
    })?;
    tracing::debug!(
        kopplung_id = kopplung.id,
        quittiert = treffer.len(),
        offen = gesendet.len() - treffer.len(),
        "Vermittlung: Entscheide quittiert"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn ablauf_folgt_dem_hub_hoechstens_zwei_stunden() {
        let jetzt = chrono::Utc.with_ymd_and_hms(2026, 12, 3, 10, 0, 0).unwrap();
        assert_eq!(
            ablauf("2026-12-03 11:30:00", jetzt).as_deref(),
            Some("2026-12-03 11:30:00")
        );
        assert_eq!(
            ablauf("2026-12-05 10:00:00", jetzt).as_deref(),
            Some("2026-12-03 12:00:00"),
            "gekappt auf die Dauer einer unbestätigten Kopplung"
        );
        assert_eq!(ablauf("2026-12-03 10:00:00", jetzt), None, "abgelaufen");
        assert_eq!(ablauf("morgen", jetzt), None);
    }
}
