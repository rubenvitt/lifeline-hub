//! Das ELW verarbeitet die Meldungen, die der Hub im Abgleich zustellt (LLH-2392, ADR-0153).
//!
//! - `angemeldet` legt eine **ferne Helfer-Kopplung** an ([`geraet_repo::anlegen_ferne`]): eine
//!   Zeile in `geraet_kopplung` mit `instanz_kopplung_id` und `ferne_kennung`, ein
//!   Stellvertreter-Gerätekonto, keine Sitzung, kein Code. Nur an einem Einsatz, der hier geführt
//!   wird und `aktiv` ist; ist die Selbstanmeldung hier geschlossen, gleich `abgelehnt`.
//! - `abgemeldet` beendet sie direkt (`abmelden_kopplung_tx`, ohne ETB, solange unbestätigt).
//! - `ziel_geaendert`, `raus`, `pausiert`, `fortgesetzt` und `quittung` führt das ELW über die
//!   eigenen Routen der Helfer-App aus (`geraet::HELFER`), mit der Extension
//!   [`FerneHelferSitzung`] statt eines Cookies: dieselben Prüfungen, dasselbe ETB, dieselben
//!   Live-Ereignisse wie bei einer App am ELW.
//!
//! Quittiert wird eine Meldung, sobald ein erneuter Versuch nichts mehr ändert: verarbeitet,
//! fachlich abgelehnt (4xx), Wiederholung, unbekannte Art oder Kennung, fremder Einsatz. Offen
//! bleibt sie ohne Router, bei 5xx oder einem Fehler der Datenbank und, solange ein Verweis einer
//! Quittung hier noch nicht angekommen ist; der Hub stellt sie mit der nächsten Runde erneut zu.
//! Die Quittungen gehen mit der nächsten Runde des Abgleichs an den Hub
//! (`helfer_meldung_quittungen`), der sie dann aus seinem Ausgang löscht. Je ferner Kopplung merkt
//! sich das ELW die höchste verarbeitete Meldung (`vermittlung_meldung_bis`, Entscheidung 7).
//!
//! Logs und Fehler tragen nur Kennungen, `art`, Status und Anzahlen, nie Profil oder `daten`.

use super::abbildung::{self, Verweis};
use super::hub::AngemeldetDaten;
use super::{HelferMeldung, MeldungArt};
use crate::error::AppError;
use crate::geraet::repo::{self as geraet_repo, NeueFerneKopplung};
use crate::geraet::GeraetKontext;
use crate::helfer::anmeldung::{self, ProfilEingabe, ZielEingabe};
use crate::helfer::HelferZielArt;
use crate::instanz::repo::KopplungZeile;
use crate::routes::helfer::{EtbBeimAbmelden, KraftBeimAbmelden};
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
    /// Quittiert ohne Wirkung: Wiederholung, unbekannt, fremd oder fachlich abgelehnt.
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
            // Fachlich abgelehnt (400, 404, 409, 422): ein erneuter Versuch hilft nicht.
            Err(e) if e.status().is_client_error() => {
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
        let a = crate::routes::helfer::abmelden_kopplung_tx(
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
        crate::routes::helfer::melde_abgemeldet_live(live, a);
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
            // Ein Auftrag, den der Hub beantragt hat, ist hier vielleicht noch nicht angekommen.
            let (Some(auftrag), Some(empfaenger)) = (auftrag, empfaenger) else {
                return Ok(Err(Ergebnis::Offen));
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
    let mut anfrage = axum::http::Request::builder()
        .method(methode)
        .uri(pfad)
        .header(axum::http::header::CONTENT_TYPE, "application/json")
        .body(axum::body::Body::from(body.to_string()))
        .map_err(|e| AppError::Internal(e.to_string()))?;
    anfrage
        .extensions_mut()
        .insert(FerneHelferSitzung { kopplung_id: f.id });
    let status: StatusCode = router
        .clone()
        .oneshot(anfrage)
        .await
        .map_err(|e| AppError::Internal(format!("{e:?}")))?
        .status();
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
