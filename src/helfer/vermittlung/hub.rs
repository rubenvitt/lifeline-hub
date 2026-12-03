//! Die Seite des Hubs (LLH-2392, ADR-0153): Ein Helfergerät meldet sich an seiner Heimat für
//! einen Spiegel an, und die Heimat vermittelt die Kopplung an das ELW, das den Einsatz führt.
//!
//! - [`is_vermittelbar`]: ob ein Spiegel über eine Standardkopplung läuft, deren ELW die
//!   Fähigkeit `helfer_vermittlung` nennt. Sonst bleibt `join` 409 `relay_unsupported`.
//! - Die vermittelte Kopplung lebt am Hub wie eine lokale (Gerätekonto, Sitzung, Push); Ziel-IDs
//!   sind die des Spiegels. Jede Handlung des Geräts geht zusätzlich als Meldung in den Ausgang
//!   ([`super::ausgang`]), Verweise über [`super::abbildung`].
//! - [`wende_entscheide_an`]: Was die Leitung am ELW entscheidet (bestätigen, ablehnen, Ziel,
//!   Ortungsgerät, verlängern, beenden), kommt als Stand im Abgleich und landet an der
//!   vermittelten Kopplung; die App sieht es wie bisher über `GET /api/devices/me`.
//! - [`beende_vermittelte_tx`]: Wechselt die Führung (der Hub führt selbst oder ein anderes
//!   Gegenüber), enden die vermittelten Kopplungen des Einsatzes mit `lead_changed`.
//! - [`beende_verwaiste`]: Der Takt (`geraet::ablauf`) beendet, was keine Instanzkopplung mehr
//!   trägt, an beiden Seiten.

use super::abbildung::{self, Verweis};
use super::{EntscheidArt, EntscheidStand, HelferEntscheid};
use crate::error::AppError;
use crate::geraet::repo::{self as geraet_repo, HelferZielSpalte, KopplungEreignis};
use crate::helfer::anmeldung::{qualifikationen_liste, HelferEndeGrund, Profil};
use crate::helfer::HelferStatus;
use crate::instanz::repo::KopplungZeile;
use serde::{Deserialize, Serialize};
use sqlx::{SqliteConnection, SqlitePool};

/// Kennung einer Instanzkopplung (`instanz_kopplung.id`).
pub type InstanzKopplungId = i64;

/// Bedingung in SQL über die Instanzkopplung `ik`: Sie trägt die Vermittlung. Eine aktive
/// Standardkopplung, in der diese Instanz die erreichte Seite ist und das ELW beim letzten Melden
/// die Fähigkeit genannt hat. Eine Direktkopplung vermittelt nie.
pub const KOPPLUNG_VERMITTELT_SQL: &str = "(ik.art = 'standard' AND ik.richtung = 'wird_gemeldet' \
     AND ik.zustand = 'aktiv' AND ik.gegenueber_helfer_vermittlung = 1)";

/// Bedingung in SQL: Der Einsatz `einsatz` (Spalte oder Wert) ist ein laufender Spiegel der
/// Instanzkopplung `kopplung`, über eine unwiderrufene Org-Zuordnung einer aktiven Kopplung. Nur
/// solange trägt das ELW dieser Kopplung den Einsatz; der Hub stellt ihm sonst weder Meldungen
/// noch Positionen zu, und der Takt beendet die vermittelten Kopplungen ([`beende_verwaiste`]).
/// Ein Widerruf löscht die Kopplung nicht, er setzt `widerrufen_at`, `beendet_at` und `zustand`.
pub fn spiegel_traegt_sql(einsatz: &str, kopplung: &str) -> String {
    format!(
        "EXISTS (SELECT 1 FROM einsatz_spiegel es \
         JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         JOIN instanz_kopplung ik ON ik.id = iko.kopplung_id \
         WHERE es.einsatz_id = {einsatz} AND iko.kopplung_id = {kopplung} \
           AND es.beendet_at IS NULL AND iko.widerrufen_at IS NULL AND ik.zustand = 'aktiv')"
    )
}

/// Die Instanzkopplung, über die der Einsatz vermittelt wird, wenn er ein laufender Spiegel ist,
/// dessen Org-Zuordnung zu einer Standardkopplung mit Richtung `WirdGemeldet` gehört, deren ELW
/// die Fähigkeit `helfer_vermittlung` nennt. `None` für einen lokalen Einsatz, einen
/// eingefrorenen Spiegel, eine Direktkopplung, ein ELW ohne die Fähigkeit und, solange diese
/// Instanz die Vermittlung selbst nicht kennt ([`super::is_aktiv`]).
pub async fn is_vermittelbar(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<InstanzKopplungId>, AppError> {
    if !super::is_aktiv() {
        return Ok(None);
    }
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT ik.id FROM einsatz e \
         JOIN einsatz_spiegel es ON es.einsatz_id = e.id \
         JOIN instanz_kopplung_org iko ON iko.id = es.kopplung_org_id \
         JOIN instanz_kopplung ik ON ik.id = iko.kopplung_id \
         WHERE e.id = ? AND e.spiegel <> 0 AND es.beendet_at IS NULL \
           AND iko.widerrufen_at IS NULL AND {KOPPLUNG_VERMITTELT_SQL}"
    )))
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Die Instanzkopplung, an die die Helfer-Kopplung vermittelt ist (`vermittelt_an`); `None` für
/// eine lokale. 404 für eine unbekannte Kopplung.
pub async fn load_vermittelt_an(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Option<InstanzKopplungId>, AppError> {
    let zeile: Option<Option<i64>> =
        sqlx::query_scalar("SELECT vermittelt_an FROM geraet_kopplung WHERE id = ?")
            .bind(kopplung_id)
            .fetch_optional(&mut *conn)
            .await?;
    zeile.ok_or(AppError::NotFound)
}

/// Der Verweis auf ein Ziel des Spiegels für das ELW.
pub async fn ziel_verweis(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ziel: HelferZielSpalte,
) -> Result<Verweis, AppError> {
    let (tabelle, id) = match ziel {
        HelferZielSpalte::Einheit(id) => ("einheit", id),
        HelferZielSpalte::Fahrzeug(id) => ("fahrzeug", id),
    };
    abbildung::nach_aussen(conn, einsatz_id, tabelle, id).await
}

/// `daten` der Meldung `angemeldet`: Profil, Wunschziel und Ortungswunsch, wie das ELW die ferne
/// Kopplung anlegt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AngemeldetDaten {
    pub name: String,
    #[serde(default)]
    pub qualifikationen: Vec<String>,
    #[serde(default)]
    pub telefon: Option<String>,
    #[serde(default)]
    pub ziel: Option<Verweis>,
    #[serde(default)]
    pub ortung_gewuenscht: bool,
    #[serde(default)]
    pub person_gewuenscht: bool,
    /// Ablauf der Kopplung am Hub (`zeit::FORMAT`, UTC).
    pub laeuft_ab_at: String,
}

/// `daten` der Meldung `angemeldet` als JSON ([`AngemeldetDaten`]).
pub fn angemeldet_daten(
    profil: &Profil,
    ziel: Option<Verweis>,
    ortung_gewuenscht: bool,
    person_gewuenscht: bool,
    laeuft_ab_at: &str,
) -> serde_json::Value {
    serde_json::json!(AngemeldetDaten {
        name: profil.name.clone(),
        qualifikationen: qualifikationen_liste(profil.qualifikationen.as_deref()),
        telefon: profil.telefon.clone(),
        ziel,
        ortung_gewuenscht,
        person_gewuenscht,
        laeuft_ab_at: laeuft_ab_at.to_owned(),
    })
}

/// Was ein Entscheid am Hub bewirkt hat.
#[derive(Debug, Default)]
struct Wirkung {
    /// Kopplungen, deren Stand sich geändert hat (die App liest ihn neu).
    geaendert: Vec<i64>,
    /// Die Kopplung ist mit diesem Entscheid beendet worden (ihre Live-Ströme enden).
    beendet: Option<i64>,
}

/// Wie ein Entscheid ausgeht.
#[derive(Debug)]
enum Ausgang {
    /// Angewendet oder ohne Wirkung verworfen; der Hub quittiert.
    Quittiert { einsatz_id: i64, wirkung: Wirkung },
    /// Ziel oder Person ist hier noch nicht gespiegelt: keine Quittung, nichts geändert.
    Offen,
}

impl Ausgang {
    fn ohne_wirkung() -> Self {
        Ausgang::Quittiert {
            einsatz_id: 0,
            wirkung: Wirkung::default(),
        }
    }
}

/// Die vermittelte Kopplung zu einer Kennung, wie ein Entscheid sie braucht.
#[derive(Debug, sqlx::FromRow)]
struct VermittelteZeile {
    id: i64,
    einsatz_id: i64,
    helfer_zustand: Option<String>,
    beendet: bool,
    einheit_id: Option<i64>,
    fahrzeug_id: Option<i64>,
    laeuft_ab_at: String,
}

/// `art` für das Log: nur ein bekannter Wire-Wert, nie der Text des ELW.
fn art_text(e: &HelferEntscheid) -> &'static str {
    EntscheidArt::parse(&e.art).map_or("unbekannt", |a| a.as_str())
}

/// Wendet die Entscheide des ELW auf die vermittelten Kopplungen an (Entscheidung 3) und liefert
/// die Kennungen, die der Hub quittiert. In `handle_abgleich` **nach** dem Übernehmen der
/// Spiegeldaten, damit ein Ziel aus demselben Paket schon übersetzbar ist.
///
/// - Jeder Entscheid läuft in einer eigenen Schreibtransaktion auf `conn` (der Aufrufer hält
///   keine); die App erfährt eine Änderung nach deren Commit (Live-Meldung der Kopplung).
/// - Erst alle Entscheide ohne Ortungsgerät, dann die mit: wechselt das Ortungsgerät eines Ziels
///   in einem Paket, ist der alte Halter frei, bevor der neue es wird (`ux_helfer_ortung_*`).
/// - Quittiert wird, was ein erneuter Versuch nicht ändert: angewendet, schon so, unbekannte
///   Kennung, unlesbarer Stand, fachlich abgelehnt (4xx). Offen bleibt ein Entscheid, dessen Ziel
///   oder Person hier noch nicht gespiegelt ist (nie ein falsches), und einer, an dem die Datenbank
///   scheitert; das ELW schickt ihn mit der nächsten Runde erneut.
/// - Geschrieben wird nur `geraet_kopplung` (nicht gespiegelt) und der Ausgang, nie der Spiegel:
///   kein ETB, keine Kraft, keine Person. `person_id` verweist nur auf die Spiegelzeile, damit
///   Aufträge an die Person die App erreichen (`helfer::auftraege::EIGENE_ZEILE`).
pub async fn wende_entscheide_an(
    conn: &mut SqliteConnection,
    kopplung: &KopplungZeile,
    entscheide: &[HelferEntscheid],
) -> Result<Vec<String>, AppError> {
    let mut reihe: Vec<(&HelferEntscheid, Option<EntscheidStand>)> = entscheide
        .iter()
        .map(|e| (e, serde_json::from_value(e.daten.clone()).ok()))
        .collect();
    // Stabil: innerhalb beider Gruppen bleibt die Reihenfolge des ELW.
    reihe.sort_by_key(|(_, s)| s.as_ref().is_some_and(|s| s.ortungsgeraet));
    let mut quittungen = Vec::with_capacity(reihe.len());
    let (mut offen, mut fehler) = (0usize, 0usize);
    for (e, stand) in reihe {
        match wende_einen_an(conn, kopplung.id, &e.kennung, stand.as_ref()).await {
            Ok(Ausgang::Quittiert {
                einsatz_id,
                wirkung,
            }) => {
                quittungen.push(e.kennung.clone());
                melde_live(einsatz_id, &wirkung);
            }
            Ok(Ausgang::Offen) => offen += 1,
            // Fachlich abgelehnt: ein erneuter Versuch hilft nicht.
            Err(err) if err.status().is_client_error() => {
                tracing::info!(
                    kopplung_id = kopplung.id,
                    art = art_text(e),
                    status = err.status().as_u16(),
                    "Vermittlung: Entscheid abgewiesen"
                );
                quittungen.push(e.kennung.clone());
            }
            Err(err) => {
                fehler += 1;
                tracing::warn!(
                    kopplung_id = kopplung.id,
                    art = art_text(e),
                    status = err.status().as_u16(),
                    "Vermittlung: Entscheid vorerst nicht angewendet"
                );
            }
        }
    }
    tracing::debug!(
        kopplung_id = kopplung.id,
        quittiert = quittungen.len(),
        offen,
        fehler,
        "Vermittlung: Entscheide des ELW"
    );
    Ok(quittungen)
}

/// Live nach dem Commit: Die Übersicht der Leitung und die App der Kopplung laden neu; eine
/// beendete Kopplung beendet ihre Live-Ströme.
fn melde_live(einsatz_id: i64, wirkung: &Wirkung) {
    let Some(live) = crate::instanz::stammdaten::live() else {
        return;
    };
    if let Some(id) = wirkung.beendet {
        live.melde_kopplung_ende(id);
    }
    for id in &wirkung.geaendert {
        live.publiziere_helfer(einsatz_id, *id);
    }
}

/// Ein Entscheid in einer eigenen Schreibtransaktion (`BEGIN IMMEDIATE`, Wiederholung bei
/// `SQLITE_BUSY` wie `write_retry!`).
async fn wende_einen_an(
    conn: &mut SqliteConnection,
    kopplung_id: InstanzKopplungId,
    kennung: &str,
    stand: Option<&EntscheidStand>,
) -> Result<Ausgang, AppError> {
    use crate::tx::{backoff, ist_busy, MAX_VERSUCHE};
    use sqlx::Connection;
    let mut versuch = 0u32;
    loop {
        versuch += 1;
        let mut tx = match conn.begin_with("BEGIN IMMEDIATE").await {
            Ok(tx) => tx,
            Err(e) if ist_busy(&e) && versuch < MAX_VERSUCHE => {
                backoff(versuch).await;
                continue;
            }
            Err(e) => return Err(e.into()),
        };
        // Ein Fehler rollt zurück (`tx` fällt aus dem Scope).
        let ausgang = schreibe_entscheid(&mut tx, kopplung_id, kennung, stand).await?;
        match tx.commit().await {
            Ok(()) => return Ok(ausgang),
            Err(e) if ist_busy(&e) && versuch < MAX_VERSUCHE => backoff(versuch).await,
            Err(e) => return Err(e.into()),
        }
    }
}

/// Das eigene Ziel zu einem Verweis des ELW. `Ok(None)`: noch nicht gespiegelt. 400 für einen
/// Verweis, der weder Einheit noch Fahrzeug nennt.
async fn ziel_innen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    v: &Verweis,
) -> Result<Option<HelferZielSpalte>, AppError> {
    let spalte: fn(i64) -> HelferZielSpalte = match v.tabelle.as_str() {
        "einheit" => HelferZielSpalte::Einheit,
        "fahrzeug" => HelferZielSpalte::Fahrzeug,
        _ => {
            return Err(AppError::Validation(
                "Ziel eines Entscheids ist weder Einheit noch Fahrzeug".into(),
            ))
        }
    };
    Ok(abbildung::nach_innen(conn, einsatz_id, v)
        .await?
        .map(spalte))
}

/// Ein Ablauf des ELW, wenn er ein gültiger Zeitpunkt ist, gekappt auf
/// [`HOECHSTENS_STUNDEN`](crate::geraet::HOECHSTENS_STUNDEN) ab jetzt.
fn ablauf(laeuft_ab_at: &str) -> Option<String> {
    let ende = crate::zeit::parse_utc(laeuft_ab_at)?;
    let hoechstens =
        chrono::Utc::now() + chrono::Duration::hours(crate::geraet::HOECHSTENS_STUNDEN);
    Some(crate::zeit::formatiere_utc(ende.min(hoechstens)))
}

/// Ein Schritt der Transaktion: der Stand eines Entscheids an der vermittelten Kopplung.
async fn schreibe_entscheid(
    conn: &mut SqliteConnection,
    kopplung_id: InstanzKopplungId,
    kennung: &str,
    stand: Option<&EntscheidStand>,
) -> Result<Ausgang, AppError> {
    // Unlesbarer Stand oder unbekannter Zustand (neueres ELW): quittieren und verwerfen.
    let Some((s, zustand)) = stand.and_then(|s| HelferStatus::parse(&s.zustand).map(|z| (s, z)))
    else {
        return Ok(Ausgang::ohne_wirkung());
    };
    let zeile: Option<VermittelteZeile> = sqlx::query_as(
        "SELECT id, einsatz_id, helfer_zustand, widerrufen_at IS NOT NULL AS beendet, \
                einheit_id, fahrzeug_id, laeuft_ab_at \
         FROM geraet_kopplung \
         WHERE vermittelt_an = ? AND ferne_kennung = ? AND ansicht = 'helfer'",
    )
    .bind(kopplung_id)
    .bind(kennung)
    .fetch_optional(&mut *conn)
    .await?;
    // Unbekannte Kennung (hier schon abgeräumt, fremd): quittieren.
    let Some(z) = zeile else {
        return Ok(Ausgang::ohne_wirkung());
    };
    let mut wirkung = Wirkung::default();
    match zustand {
        HelferStatus::Abgelehnt | HelferStatus::Beendet => {
            let grund = s.grund.as_deref().and_then(HelferEndeGrund::parse);
            let art = match (zustand, grund) {
                (HelferStatus::Abgelehnt, _) => KopplungEreignis::Abgelehnt,
                (_, Some(HelferEndeGrund::Abgemeldet)) => KopplungEreignis::Abgemeldet,
                _ => KopplungEreignis::Widerrufen,
            };
            let beendet = (zustand == HelferStatus::Abgelehnt
                && geraet_repo::helfer_ablehnen_durch(conn, z.id, None).await?)
                || geraet_repo::beenden(conn, z.id, None, art).await?;
            if beendet {
                if grund == Some(HelferEndeGrund::LeadChanged) {
                    geraet_repo::set_ende_grund(conn, z.id, HelferEndeGrund::LeadChanged).await?;
                }
                wirkung.beendet = Some(z.id);
                wirkung.geaendert.push(z.id);
            }
            // Was noch im Ausgang liegt, trifft am ELW eine beendete Kopplung.
            super::ausgang::delete_fuer_kopplung(conn, z.id).await?;
        }
        // Hier schon beendet (etwa „Ich bin raus“ unterwegs): das ELW erfährt es über die Meldung.
        // Steht keine mehr im Ausgang (am ELW abgewiesen, mit der Kopplung abgeräumt), hielte das
        // ELW die Kraft bis zu ihrem Ablauf; dann geht `abgemeldet` neu hinaus, auch über der
        // Grenze des Ausgangs. Nie `raus`: ob die Kraft gehen wollte, weiß der Hub nicht mehr.
        HelferStatus::Unbestaetigt | HelferStatus::Aktiv if z.beendet => {
            let offen: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM helfer_vermittlung_ausgang WHERE kopplung_id = ?)",
            )
            .bind(z.id)
            .fetch_one(&mut *conn)
            .await?;
            if !offen {
                super::ausgang::einreihen(
                    conn,
                    z.id,
                    super::MeldungArt::Abgemeldet,
                    serde_json::json!({}),
                )
                .await?;
                tracing::info!(
                    kopplung_id = z.id,
                    "Vermittlung: Abmeldung einer beendeten Kopplung neu eingereiht"
                );
            }
        }
        HelferStatus::Unbestaetigt | HelferStatus::Aktiv => {
            let ziel = match &s.ziel {
                Some(v) => match ziel_innen(conn, z.einsatz_id, v).await? {
                    Some(ziel) => Some(ziel),
                    None => return Ok(Ausgang::Offen),
                },
                None => None,
            };
            // Die Person wie das Ziel: noch nicht gespiegelt heißt offen, nie eine falsche. Ein
            // älteres ELW nennt sie nicht; dann bleibt die Kopplung ohne Person.
            let person = match &s.person_verweis {
                Some(v) if v.tabelle != "person" => {
                    return Err(AppError::Validation(
                        "Person eines Entscheids ist keine Person".into(),
                    ))
                }
                Some(v) => match abbildung::nach_innen(conn, z.einsatz_id, v).await? {
                    Some(id) => Some(id),
                    None => return Ok(Ausgang::Offen),
                },
                None => None,
            };
            if zustand == HelferStatus::Aktiv {
                // Erst das Ende: an einer abgelaufenen Kopplung scheitert es mit 409, dann bleibt
                // alles, wie es ist.
                if let Some(ab) = s.laeuft_ab_at.as_deref().and_then(ablauf) {
                    if ab != z.laeuft_ab_at {
                        geraet_repo::verlaengern_durch(conn, z.id, &ab, None).await?;
                        wirkung.geaendert.push(z.id);
                    }
                }
                for id in geraet_repo::helfer_vermittelt_bestaetigen(
                    conn,
                    z.id,
                    ziel,
                    person,
                    s.ortungsgeraet,
                )
                .await?
                {
                    if !wirkung.geaendert.contains(&id) {
                        wirkung.geaendert.push(id);
                    }
                }
            } else if let Some(ziel) = ziel {
                // Vor der Bestätigung trägt der Stand nur das Ziel; danach setzt es nur noch ein
                // Entscheid `aktiv`.
                let bisher = match (z.einheit_id, z.fahrzeug_id) {
                    (Some(id), _) => Some(HelferZielSpalte::Einheit(id)),
                    (None, Some(id)) => Some(HelferZielSpalte::Fahrzeug(id)),
                    (None, None) => None,
                };
                if z.helfer_zustand.as_deref() == Some(HelferStatus::Unbestaetigt.as_str())
                    && bisher != Some(ziel)
                {
                    geraet_repo::helfer_ziel_setzen(conn, z.id, ziel).await?;
                    wirkung.geaendert.push(z.id);
                }
            }
        }
    }
    Ok(Ausgang::Quittiert {
        einsatz_id: z.einsatz_id,
        wirkung,
    })
}

/// Beendet beim Führungswechsel jede offene vermittelte Kopplung des Einsatzes mit dem Grund
/// `lead_changed` und löscht die Meldungen aller vermittelten Kopplungen des Einsatzes aus dem
/// Ausgang: Das bisherige ELW führt nicht mehr und hat seine fernen Kopplungen schon selbst
/// beendet (`helfer::ende::beende_alle_im_einsatz`). Aufrufer ist
/// `instanz::spiegel::fuehrung::richte_aus`, in dessen Transaktion; die App erfährt das Ende mit
/// ihrer nächsten Anfrage (401). Liefert die Zahl der beendeten Kopplungen.
pub async fn beende_vermittelte_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<u64, AppError> {
    let kopplungen: Vec<(i64, bool)> = sqlx::query_as(
        "SELECT id, widerrufen_at IS NULL FROM geraet_kopplung \
         WHERE einsatz_id = ? AND ansicht = 'helfer' AND vermittelt_an IS NOT NULL ORDER BY id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut beendet = 0;
    for (id, offen) in kopplungen {
        if offen && geraet_repo::beenden(conn, id, None, KopplungEreignis::Widerrufen).await? {
            geraet_repo::set_ende_grund(conn, id, HelferEndeGrund::LeadChanged).await?;
            beendet += 1;
        }
        super::ausgang::delete_fuer_kopplung(conn, id).await?;
    }
    Ok(beendet)
}

/// Offene Helfer-Kopplungen ohne Gegenstelle (Alias `gk`). Beide Arten tragen `ferne_kennung`,
/// eine lokale nie.
///
/// - Am Hub eine vermittelte, deren Instanzkopplung gelöscht ist (`vermittelt_an` NULL) oder deren
///   Einsatz kein laufender Spiegel dieser Instanzkopplung mehr ist ([`spiegel_traegt_sql`]:
///   Org-Zuordnung widerrufen, Spiegel beendet, Kopplung nicht mehr aktiv).
/// - Am ELW eine ferne, deren Instanzkopplung gelöscht ist (`instanz_kopplung_id` NULL), nicht
///   mehr aktiv ist oder an der die Org des Einsatzes keine unwiderrufene Zuordnung mehr hat.
fn verwaiste_sql() -> String {
    format!(
        "SELECT gk.id, gk.einsatz_id FROM geraet_kopplung gk \
         WHERE gk.ansicht = 'helfer' AND gk.ferne_kennung IS NOT NULL \
           AND gk.widerrufen_at IS NULL AND gk.laeuft_ab_at > datetime('now') \
           AND ((gk.vermittelt_an IS NULL AND gk.instanz_kopplung_id IS NULL) \
                OR (gk.vermittelt_an IS NOT NULL AND NOT {hub}) \
                OR (gk.instanz_kopplung_id IS NOT NULL AND NOT EXISTS ( \
                      SELECT 1 FROM instanz_kopplung ik \
                      JOIN instanz_kopplung_org o ON o.kopplung_id = ik.id \
                      JOIN einsatz e ON e.org_id = o.org_id \
                      WHERE ik.id = gk.instanz_kopplung_id AND e.id = gk.einsatz_id \
                        AND ik.zustand = 'aktiv' AND o.widerrufen_at IS NULL))) \
         ORDER BY gk.id",
        hub = spiegel_traegt_sql("gk.einsatz_id", "gk.vermittelt_an")
    )
}

/// Beendet verwaiste vermittelte und ferne Kopplungen ([`verwaiste_sql`]) ohne handelnde Person
/// und löscht ihre Meldungen aus dem Ausgang; Live-Meldung nach dem Commit. Aufrufer ist der
/// Takt in `geraet::ablauf`. Liefert die Zahl der beendeten Kopplungen.
pub async fn beende_verwaiste(pool: &SqlitePool) -> Result<u64, AppError> {
    let sql = verwaiste_sql();
    let beendet: Vec<(i64, i64)> = crate::write_retry!(pool, |conn| {
        let zeilen: Vec<(i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(sql.as_str()))
            .fetch_all(&mut *conn)
            .await?;
        let mut beendet = Vec::new();
        for (id, einsatz_id) in zeilen {
            if geraet_repo::beenden(conn, id, None, KopplungEreignis::Widerrufen).await? {
                beendet.push((id, einsatz_id));
            }
            super::ausgang::delete_fuer_kopplung(conn, id).await?;
        }
        Ok(beendet)
    })?;
    for (id, einsatz_id) in &beendet {
        melde_live(
            *einsatz_id,
            &Wirkung {
                geaendert: vec![*id],
                beendet: Some(*id),
            },
        );
    }
    Ok(beendet.len() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn angemeldet_daten_tragen_profil_und_ziel() {
        let profil = Profil {
            name: "Max M.".into(),
            qualifikationen: Some("Sanitäter,Gruppenführer".into()),
            telefon: None,
        };
        let ziel = Verweis {
            tabelle: "einheit".into(),
            schluessel: "3".into(),
            gegen: Some("9".into()),
        };
        let daten = angemeldet_daten(
            &profil,
            Some(ziel.clone()),
            true,
            false,
            "2026-12-03 10:00:00",
        );
        assert_eq!(daten["name"], "Max M.");
        assert_eq!(
            daten["qualifikationen"],
            serde_json::json!(["Sanitäter", "Gruppenführer"])
        );
        assert!(daten["telefon"].is_null());
        assert_eq!(daten["ortung_gewuenscht"], true);
        assert_eq!(daten["person_gewuenscht"], false);
        let zurueck: AngemeldetDaten = serde_json::from_value(daten).unwrap();
        assert_eq!(zurueck.ziel, Some(ziel));
        assert_eq!(zurueck.laeuft_ab_at, "2026-12-03 10:00:00");
    }
}
