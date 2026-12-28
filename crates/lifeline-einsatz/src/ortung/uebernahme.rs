//! Teil von `ortung::uebernahme` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::error::AppError;
use crate::ortung::{klemme_zeitpunkt, schreibe_position, Ortungsziel, Positionsquelle};
use crate::zeit;
use sqlx::SqliteConnection;

/// Mindestabstand der Messzeiten zweier Schreibvorgänge der Ortung je Fahrzeug, in Sekunden.
pub const ORTUNG_DROSSEL_S: i64 = 15;

/// Ergebnis eines Übernahmeversuchs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Uebernahme {
    /// Die Position steht jetzt am Einsatzfahrzeug; der Aufrufer meldet es nach dem Commit live.
    Geschrieben { einsatz_id: i64, ef_id: i64 },
    /// Zu kurz nach dem letzten Schreiben; es wurde nichts geändert, ein Nachlauf ist fällig.
    Gedrosselt { ef_id: i64 },
    /// Keine Kopplung, Org-Schalter aus, kein aktives Fahrzeug im aktiven eigenen Einsatz, oder
    /// nichts Neueres.
    Nichts,
}

/// Übernimmt die Ablage der Kennung in das gekoppelte Fahrzeug. `jetzt` ist die Serverzeit
/// (`zeit::FORMAT`) für die Klemme der Messzeit; Tests geben sie vor. Gehört in eine
/// Schreibtransaktion des Aufrufers.
pub async fn apply_position_tx(
    conn: &mut SqliteConnection,
    zugang_id: &str,
    kennung: &str,
    jetzt: &str,
) -> Result<Uebernahme, AppError> {
    apply_position_gedrosselt_tx(conn, zugang_id, kennung, jetzt, true).await
}

/// Wie [`apply_position_tx`]; `drosseln = false` für den Nachlauf, der die Drossel schon
/// abgewartet hat.
pub async fn apply_position_gedrosselt_tx(
    conn: &mut SqliteConnection,
    zugang_id: &str,
    kennung: &str,
    jetzt: &str,
    drosseln: bool,
) -> Result<Uebernahme, AppError> {
    type Zeile = (i64, i64, f64, f64, String, Option<String>, Option<String>);
    let zeile: Option<Zeile> = sqlx::query_as(
        "SELECT k.einsatz_fahrzeug_id, k.einsatz_id, p.lat, p.lon, p.gemessen_at, \
                ef.position_quelle, ef.position_aktualisiert_at \
         FROM ortung_kopplung k \
         JOIN einsatz_fahrzeug ef ON ef.id = k.einsatz_fahrzeug_id AND ef.beendet_at IS NULL \
         JOIN einsatz e ON e.id = ef.einsatz_id AND e.status = 'aktiv' AND e.spiegel = 0 \
         JOIN org_einstellungen o ON o.org_id = k.org_id AND o.ortung_im_einsatz = 1 \
         JOIN position_letzte p ON p.zugang_id = k.zugang_id AND p.kennung = k.kennung \
         WHERE k.zugang_id = ? AND k.kennung = ?",
    )
    .bind(zugang_id)
    .bind(kennung)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((ef_id, einsatz_id, breite, laenge, gemessen_at, quelle, aktualisiert_at)) = zeile
    else {
        return Ok(Uebernahme::Nichts);
    };
    schreibe_gedrosselt(
        conn,
        Fix {
            ef_id,
            einsatz_id,
            breite,
            laenge,
            gemessen_at: &gemessen_at,
            quelle: quelle.as_deref(),
            aktualisiert_at: aktualisiert_at.as_deref(),
        },
        jetzt,
        drosseln,
    )
    .await
}

/// Position über den Hub (LLH-2119): wie [`apply_position_tx`], nur dass die Position aus der
/// Antwort des Hubs kommt statt aus `position_letzte` und die Kopplung an einem Zugang des Hubs
/// hängt (`fremder_zugang_id`). `org_id` ist die Org, unter deren Kennung die Position kam; nur
/// Kopplungszeilen dieser Org werden getroffen (ADR-0109, ADR-0039). Die Drossel gilt; ein
/// Nachlauf wird **nicht** vorgemerkt: der nächste Abgleich bringt die jüngste Position ohnehin
/// (Entwurf, „Übernahme am ELW“). Gehört in eine Schreibtransaktion des Aufrufers.
#[allow(clippy::too_many_arguments)]
pub async fn apply_remote_position_tx(
    conn: &mut SqliteConnection,
    instanz_kopplung_id: i64,
    org_id: i64,
    zugang_id: &str,
    kennung: &str,
    lat: f64,
    lon: f64,
    measured_at: &str,
    jetzt: &str,
) -> Result<Uebernahme, AppError> {
    let zeile: Option<(i64, i64, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT k.einsatz_fahrzeug_id, k.einsatz_id, \
                ef.position_quelle, ef.position_aktualisiert_at \
         FROM ortung_kopplung k \
         JOIN einsatz_fahrzeug ef ON ef.id = k.einsatz_fahrzeug_id AND ef.beendet_at IS NULL \
         JOIN einsatz e ON e.id = ef.einsatz_id AND e.status = 'aktiv' AND e.spiegel = 0 \
         JOIN org_einstellungen o ON o.org_id = k.org_id AND o.ortung_im_einsatz = 1 \
         WHERE k.instanz_kopplung_id = ? AND k.org_id = ? AND k.fremder_zugang_id = ? \
           AND k.kennung = ?",
    )
    .bind(instanz_kopplung_id)
    .bind(org_id)
    .bind(zugang_id)
    .bind(kennung)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((ef_id, einsatz_id, quelle, aktualisiert_at)) = zeile else {
        return Ok(Uebernahme::Nichts);
    };
    schreibe_gedrosselt(
        conn,
        Fix {
            ef_id,
            einsatz_id,
            breite: lat,
            laenge: lon,
            gemessen_at: measured_at,
            quelle: quelle.as_deref(),
            aktualisiert_at: aktualisiert_at.as_deref(),
        },
        jetzt,
        true,
    )
    .await
}

/// Gemeinsame Prüf- und Schreiblogik beider Wege (Ablage und Hub): Klemme, Vergleich mit der
/// eigenen Quelle, Drossel, dann der Positionsbaustein.
pub async fn schreibe_gedrosselt(
    conn: &mut SqliteConnection,
    fix: Fix<'_>,
    jetzt: &str,
    drosseln: bool,
) -> Result<Uebernahme, AppError> {
    let Fix {
        ef_id,
        einsatz_id,
        breite,
        laenge,
        gemessen_at,
        quelle,
        aktualisiert_at,
    } = fix;
    let zeitpunkt = klemme_zeitpunkt(gemessen_at, jetzt);

    // Nur gegen die eigene Quelle: was schon steht (oder Jüngeres), ist nichts Neues, und ein
    // Fix knapp danach wird gedrosselt. Gegen `manuell` und `helfer` entscheidet allein der
    // Baustein.
    if quelle == Some(Positionsquelle::Einwurf.as_str()) {
        let alt = aktualisiert_at.and_then(zeit::parse);
        let neu = zeit::parse(&zeitpunkt);
        if let (Some(alt), Some(neu)) = (alt, neu) {
            if neu <= alt {
                return Ok(Uebernahme::Nichts);
            }
            if drosseln && (neu - alt).num_seconds() < ORTUNG_DROSSEL_S {
                return Ok(Uebernahme::Gedrosselt { ef_id });
            }
        }
    }

    let geschrieben = schreibe_position(
        conn,
        einsatz_id,
        Ortungsziel::Fahrzeug(ef_id),
        breite,
        laenge,
        &zeitpunkt,
        Positionsquelle::Einwurf,
    )
    .await?;
    Ok(if geschrieben {
        Uebernahme::Geschrieben { einsatz_id, ef_id }
    } else {
        Uebernahme::Nichts
    })
}

/// Eine fertige Position mit dem Stand des Fahrzeugs, in das sie soll.
pub struct Fix<'a> {
    ef_id: i64,
    einsatz_id: i64,
    breite: f64,
    laenge: f64,
    gemessen_at: &'a str,
    quelle: Option<&'a str>,
    aktualisiert_at: Option<&'a str>,
}
