use super::{EinheitMitgliedFahrzeug, EinheitMitgliedMaterial, EinheitMitgliedPerson};
use crate::error::AppError;
use crate::material::{MaterialArt, MaterialStatus};
use crate::staerke::{Staerke, StaerkePosition};
use sqlx::{SqliteConnection, SqlitePool};
use std::collections::HashMap;

/// Prüft (auf offener Connection/Tx), ob eine Einheit zum Einsatz gehört. `NotFound` sonst.
async fn pruefe_einheit_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
) -> Result<(), AppError> {
    let t: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?")
            .bind(einheit_id)
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?;
    t.map(|_| ()).ok_or(AppError::NotFound)
}

/// Ergebnis von [`zuordnen_personal_tx`] (LLH-1262, Gegenstück zu [`FahrzeugZuordnung`]): der
/// Snapshot-Name für den ETB-Text, die Einheit, der die Person vorher angehörte (ID für das
/// Ereignis, Name für den Text), die Einheiten, deren Führung sie dabei abgibt, und ob sich die
/// Zuordnung geändert hat.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PersonalZuordnung {
    pub name: String,
    pub vorher: Option<(i64, String)>,
    pub fuehrung_endet: Vec<(i64, String)>,
    pub is_changed: bool,
}

/// Ordnet eine Personal-Dispozeile einer Einheit zu (exklusiv), auf offener Connection/Tx
/// (F06/LFH-244 Tier-A: atomar mit dem System-ETB-Eintrag). Eine bereits andernorts
/// zugeordnete Kraft wechselt; war sie dort Führer, endet diese Führung, und das Ergebnis nennt
/// sie. Dieselbe Einheit noch einmal schreibt nichts, auch die Führung bleibt (LLH-1262, wie
/// LLH-1073 D2 am Fahrzeug). `NotFound`, falls Dispozeile oder Einheit nicht zum Einsatz gehören.
/// Mit `von` trägt jede Einheit, deren Führung endet, den Änderungsvermerk am Führer (LLH-1834).
pub async fn zuordnen_personal_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ep_id: i64,
    von: Option<i64>,
) -> Result<PersonalZuordnung, AppError> {
    pruefe_einheit_tx(conn, einsatz_id, einheit_id).await?;
    let zeile: Option<(String, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT p.snap_name, p.einheit_id, e.name FROM einsatz_personal p \
         LEFT JOIN einsatz_einheit e ON e.id = p.einheit_id \
         WHERE p.id = ? AND p.einsatz_id = ?",
    )
    .bind(ep_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let (name, vorher_id, vorher_name) = zeile.ok_or(AppError::NotFound)?;
    // Eine entlassene oder stornierte Kraft wird keinem Verband mehr zugeordnet (409, LLH-1079).
    crate::personal::disposition_repo::require_nicht_beendet(&mut *conn, einsatz_id, ep_id).await?;
    let vorher = vorher_id.zip(vorher_name);
    if vorher_id == Some(einheit_id) {
        return Ok(PersonalZuordnung {
            name,
            vorher,
            fuehrung_endet: Vec::new(),
            is_changed: false,
        });
    }

    let fuehrung_endet = beende_fuehrung_tx(conn, einsatz_id, ep_id, von).await?;
    sqlx::query("UPDATE einsatz_personal SET einheit_id = ? WHERE id = ? AND einsatz_id = ?")
        .bind(einheit_id)
        .bind(ep_id)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?;
    Ok(PersonalZuordnung {
        name,
        vorher,
        fuehrung_endet,
        is_changed: true,
    })
}

/// Führer-Verweis bereinigen, wenn eine Person ihre Einheit wechselt oder verlässt (sie war evtl.
/// anderswo Führer): jede Einheit, die sie führt, verliert ihn. Mit `von` trägt jede den
/// Änderungsvermerk am Führer (LLH-1834). Liefert `(id, Name)` nach ID geordnet für den ETB-Text.
async fn beende_fuehrung_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ep_id: i64,
    von: Option<i64>,
) -> Result<Vec<(i64, String)>, AppError> {
    let mut fuehrung_endet: Vec<(i64, String)> = sqlx::query_as(
        "UPDATE einsatz_einheit SET fuehrer_id = NULL WHERE fuehrer_id = ? AND einsatz_id = ? \
         RETURNING id, name",
    )
    .bind(ep_id)
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    fuehrung_endet.sort_by_key(|(id, _)| *id);
    if let Some(von) = von {
        for (eid, _) in &fuehrung_endet {
            crate::einsatz::feld_vermerk::setze_tx(
                conn,
                einsatz_id,
                crate::einsatz::feld_vermerk::Objekt::Einheit(*eid),
                &["fuehrer_id"],
                von,
            )
            .await?;
        }
    }
    Ok(fuehrung_endet)
}
/// Pool-Wrapper (eigene Tx, hält die beiden UPDATEs atomar), ohne Änderungsvermerk.
pub async fn zuordnen_personal(
    pool: &SqlitePool,
    einsatz_id: i64,
    einheit_id: i64,
    ep_id: i64,
) -> Result<PersonalZuordnung, AppError> {
    let mut tx = pool.begin().await?;
    let zuordnung = zuordnen_personal_tx(&mut tx, einsatz_id, einheit_id, ep_id, None).await?;
    tx.commit().await?;
    Ok(zuordnung)
}

/// Wo eine Person steht: Einheit und Fahrzeug (LLH-2541, `PUT …/personnel/{ep_id}/placement`).
/// `None` = ohne.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Platzierung {
    pub einheit_id: Option<i64>,
    pub fahrzeug_id: Option<i64>,
}

/// Ergebnis von [`platziere_personal_tx`]: der Stand vorher und nachher, die Namen für den
/// ETB-Text (Snapshot-Name der Person, Einheiten, Funkrufnamen wie in der Fahrzeugliste) und die
/// Einheiten, deren Führung die Person dabei abgibt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlatzierungErgebnis {
    pub name: String,
    pub vorher: Platzierung,
    pub nachher: Platzierung,
    /// Name der Ziel-Einheit.
    pub einheit: Option<String>,
    /// Name der vorigen Einheit, wenn die Person sie verlässt.
    pub vorher_einheit: Option<String>,
    /// Funkrufname des Fahrzeugs, auf dem die Person danach sitzt.
    pub fahrzeug: Option<String>,
    /// Funkrufname des Fahrzeugs, das sie verlässt, ohne auf ein neues zu wechseln.
    pub fahrzeug_verlassen: Option<String>,
    pub fuehrung_endet: Vec<(i64, String)>,
}

impl PlatzierungErgebnis {
    pub fn is_changed(&self) -> bool {
        self.vorher != self.nachher
    }

    /// Ändert sich die Besatzung eines Fahrzeugs (Schreibrecht Fahrzeuge, LLH-2541)?
    pub fn fahrzeug_geaendert(&self) -> bool {
        self.vorher.fahrzeug_id != self.nachher.fahrzeug_id
    }

    /// Der eine System-ETB des Schritts ([`super::etb_text_personal_platziert`]).
    pub fn etb_text(&self) -> String {
        let fuehrung: Vec<&str> = self
            .fuehrung_endet
            .iter()
            .map(|(_, n)| n.as_str())
            .collect();
        // Bleibt die Einheit und steigt die Person nur ab, nennt der Text nur das Fahrzeug.
        let nur_abgestiegen =
            self.vorher.einheit_id == self.nachher.einheit_id && self.nachher.fahrzeug_id.is_none();
        super::etb_text_personal_platziert(
            &self.name,
            self.einheit.as_deref().filter(|_| !nur_abgestiegen),
            self.fahrzeug.as_deref(),
            self.vorher_einheit.as_deref(),
            self.fahrzeug_verlassen.as_deref(),
            &fuehrung,
        )
    }
}

/// Setzt Einheit und Fahrzeug einer Person in einem Schritt, auf offener Connection/Tx (LLH-2541,
/// Umgliedern auf der Kräfte-Tafel; der Aufrufer schreibt den ETB in derselben Tx).
///
/// - `erwartet` ist der Stand beim Öffnen; weicht Einheit oder Fahrzeug ab, `Veraltet` (409),
///   nichts geschrieben (`src/AGENTS.md`, Statuscode-Konvention).
/// - Ein Fahrzeug muss der Ziel-Einheit gehören (422 mit Grund), ein Fahrzeug ohne Einheit ist
///   422; ein beendetes Fahrzeug 409, ein unbekanntes 404.
/// - Ohne Fahrzeug und mit `fahrzeug_behalten` bleibt die Person auf ihrem bisherigen, wenn es
///   der Ziel-Einheit gehört, sonst steigt sie ab; ohne `fahrzeug_behalten` steigt sie immer ab.
///   Ohne Einheit verliert sie auch das Fahrzeug.
/// - Wechselt die Einheit, endet jede Führung der Person wie bei [`zuordnen_personal_tx`].
/// - Gleicher Stand schreibt nichts (`is_changed` = false).
///
/// `NotFound` für eine unbekannte Person oder Einheit, `Conflict` für eine entlassene oder
/// stornierte Person und eine aufgelöste Einheit (LLH-1079).
pub async fn platziere_personal_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ep_id: i64,
    ziel: Platzierung,
    fahrzeug_behalten: bool,
    erwartet: Option<Platzierung>,
    von: Option<i64>,
) -> Result<PlatzierungErgebnis, AppError> {
    if ziel.einheit_id.is_none() && ziel.fahrzeug_id.is_some() {
        return Err(AppError::UnprocessableEntity(
            "Ein Fahrzeug nur zusammen mit seiner Einheit".into(),
        ));
    }
    let zeile: Option<(String, Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT snap_name, einheit_id, fahrzeug_id FROM einsatz_personal \
         WHERE id = ? AND einsatz_id = ?",
    )
    .bind(ep_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let (name, einheit_id, fahrzeug_id) = zeile.ok_or(AppError::NotFound)?;
    crate::personal::disposition_repo::require_nicht_beendet(&mut *conn, einsatz_id, ep_id).await?;
    let vorher = Platzierung {
        einheit_id,
        fahrzeug_id,
    };
    if erwartet.is_some_and(|e| e != vorher) {
        return Err(AppError::Veraltet);
    }

    let einheit = match ziel.einheit_id {
        Some(eid) => {
            super::repo::require_aktiv_tx(conn, einsatz_id, eid).await?;
            Some(einheit_name_tx(conn, eid).await?)
        }
        None => None,
    };
    let (fahrzeug_neu, fahrzeug) = match (ziel.einheit_id, ziel.fahrzeug_id) {
        (Some(eid), Some(ef)) => {
            let anzeige =
                crate::fahrzeug::disposition_repo::load_anzeige_tx(conn, einsatz_id, ef, true)
                    .await?;
            if anzeige.einheit_id != Some(eid) {
                return Err(AppError::UnprocessableEntity(format!(
                    "Das Fahrzeug «{}» gehört nicht zur Einheit «{}»",
                    anzeige.funkrufname,
                    einheit.as_deref().unwrap_or_default()
                )));
            }
            crate::fahrzeug::disposition_repo::require_aktiv_tx(conn, einsatz_id, ef).await?;
            (Some(ef), Some(anzeige.funkrufname))
        }
        (Some(_), None) if !fahrzeug_behalten => (None, None),
        (Some(eid), None) => match vorher.fahrzeug_id {
            Some(alt) => {
                let anzeige =
                    crate::fahrzeug::disposition_repo::load_anzeige_tx(conn, einsatz_id, alt, true)
                        .await?;
                if anzeige.einheit_id == Some(eid) {
                    (Some(alt), Some(anzeige.funkrufname))
                } else {
                    (None, None)
                }
            }
            None => (None, None),
        },
        (None, _) => (None, None),
    };
    let nachher = Platzierung {
        einheit_id: ziel.einheit_id,
        fahrzeug_id: fahrzeug_neu,
    };
    let mut ergebnis = PlatzierungErgebnis {
        name,
        vorher,
        nachher,
        einheit,
        vorher_einheit: None,
        fahrzeug,
        fahrzeug_verlassen: None,
        fuehrung_endet: Vec::new(),
    };
    if !ergebnis.is_changed() {
        return Ok(ergebnis);
    }

    if vorher.einheit_id != nachher.einheit_id {
        ergebnis.fuehrung_endet = beende_fuehrung_tx(conn, einsatz_id, ep_id, von).await?;
        if let Some(alt) = vorher.einheit_id {
            ergebnis.vorher_einheit = Some(einheit_name_tx(conn, alt).await?);
        }
    }
    if let (Some(alt), None) = (vorher.fahrzeug_id, nachher.fahrzeug_id) {
        let anzeige =
            crate::fahrzeug::disposition_repo::load_anzeige_tx(conn, einsatz_id, alt, true).await?;
        ergebnis.fahrzeug_verlassen = Some(anzeige.funkrufname);
    }
    sqlx::query(
        "UPDATE einsatz_personal SET einheit_id = ?, fahrzeug_id = ? \
         WHERE id = ? AND einsatz_id = ?",
    )
    .bind(nachher.einheit_id)
    .bind(nachher.fahrzeug_id)
    .bind(ep_id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(ergebnis)
}

/// Name einer Einheit für den ETB-Text.
async fn einheit_name_tx(conn: &mut SqliteConnection, eid: i64) -> Result<String, AppError> {
    Ok(
        sqlx::query_scalar("SELECT name FROM einsatz_einheit WHERE id = ?")
            .bind(eid)
            .fetch_one(&mut *conn)
            .await?,
    )
}

/// Gibt eine Personal-Dispozeile aus ihrer Einheit frei (`einheit_id = NULL`), auf offener
/// Connection/Tx. War sie Führer dieser Einheit, wird `fuehrer_id` geleert. `NotFound`, falls
/// nicht zu dieser Einheit gehörend. Liefert den Namen. Endet dabei die Führung, trägt die
/// Einheit mit `von` den Änderungsvermerk am Führer (LLH-1834).
pub async fn freigeben_personal_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ep_id: i64,
    von: Option<i64>,
) -> Result<String, AppError> {
    let name: Option<String> = sqlx::query_scalar(
        "SELECT snap_name FROM einsatz_personal WHERE id = ? AND einsatz_id = ? AND einheit_id = ?",
    )
    .bind(ep_id)
    .bind(einsatz_id)
    .bind(einheit_id)
    .fetch_optional(&mut *conn)
    .await?;
    let name = name.ok_or(AppError::NotFound)?;

    let fuehrung_endet =
        sqlx::query("UPDATE einsatz_einheit SET fuehrer_id = NULL WHERE id = ? AND fuehrer_id = ?")
            .bind(einheit_id)
            .bind(ep_id)
            .execute(&mut *conn)
            .await?
            .rows_affected()
            > 0;
    if let (true, Some(von)) = (fuehrung_endet, von) {
        crate::einsatz::feld_vermerk::setze_tx(
            conn,
            einsatz_id,
            crate::einsatz::feld_vermerk::Objekt::Einheit(einheit_id),
            &["fuehrer_id"],
            von,
        )
        .await?;
    }
    sqlx::query("UPDATE einsatz_personal SET einheit_id = NULL WHERE id = ?")
        .bind(ep_id)
        .execute(&mut *conn)
        .await?;
    Ok(name)
}

/// Die Einheiten, deren Anzeige eine Dispositionszeile trägt: als Mitglied oder als Führer. Wer
/// die Zeile löscht, fragt vorher; das Ereignis `einheit` muss der Aufrufer melden, `personal`
/// erreicht Einheiten-Leser ohne Personalrecht nicht (LLH-1178).
pub async fn load_betroffene_einheiten_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ep_id: i64,
) -> Result<Vec<i64>, AppError> {
    let ids = sqlx::query_scalar(
        "SELECT id FROM einsatz_einheit WHERE einsatz_id = ? AND aufgeloest_at IS NULL \
         AND (fuehrer_id = ? OR id = (SELECT einheit_id FROM einsatz_personal WHERE id = ?)) \
         ORDER BY id",
    )
    .bind(einsatz_id)
    .bind(ep_id)
    .bind(ep_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(ids)
}

/// Ergebnis von [`zuordnen_fahrzeug_tx`]: der aufgelöste Funkrufname für den ETB-Text, die
/// Einheit, der das Fahrzeug vorher angehörte (ID für das Ereignis, Name für den Text), ob sich
/// die Zuordnung geändert hat (LLH-1073, design.md D2), und die Besatzung, die mitgekommen ist
/// (`(ep_id, Name)` nach Disposition geordnet, LLH-1238), und der Bereitstellungsraum, aus dem
/// das Fahrzeug dabei ausgetreten ist (LLH-1288).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FahrzeugZuordnung {
    pub funkrufname: String,
    pub vorher: Option<(i64, String)>,
    pub is_changed: bool,
    pub besatzung: Vec<(i64, String)>,
    pub br_verlassen: Option<i64>,
}

/// Ordnet ein Fahrzeug einer Einheit zu (exklusiv), auf offener Connection/Tx. Ein Fahrzeug, das
/// schon einer anderen Einheit angehört, wechselt; dieselbe Einheit noch einmal schreibt nichts.
/// Die Besatzung kommt mit (LLH-1238, wie LLH-1073 D10 beim Bilden): wer aktiv auf dem Fahrzeug
/// sitzt und keiner oder der bisherigen Einheit angehört, wechselt mit; der Führer der bisherigen
/// Einheit bleibt dort, ebenso wer einer dritten Einheit angehört.
/// Steht das Fahrzeug in einem Bereitstellungsraum, tritt es aus (Notiz „Einheit zugeordnet“,
/// LLH-1288); ein abgerufenes → `Conflict`.
/// Der Funkrufname ist der aufgelöste (bei einem Stamm-Fahrzeug im aktiven Einsatz der des
/// Stamms), nicht der vom Disponieren. `NotFound`, falls Fahrzeug oder Einheit nicht zum Einsatz
/// gehören, `Conflict` bei aufgelöster Einheit oder beendetem Fahrzeug.
pub async fn zuordnen_fahrzeug_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ef_id: i64,
    benutzer_id: i64,
) -> Result<FahrzeugZuordnung, AppError> {
    // In der Transaktion: auch eine gerade aufgelöste Einheit nimmt kein Fahrzeug mehr (409).
    super::repo::require_aktiv_tx(conn, einsatz_id, einheit_id).await?;
    let anzeige =
        crate::fahrzeug::disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
    // Ein entlassenes oder storniertes Fahrzeug tritt keiner Einheit bei (409, LLH-1079).
    crate::fahrzeug::disposition_repo::require_nicht_beendet(&mut *conn, einsatz_id, ef_id).await?;
    let vorher = match anzeige.einheit_id {
        Some(id) => {
            let name: String = sqlx::query_scalar("SELECT name FROM einsatz_einheit WHERE id = ?")
                .bind(id)
                .fetch_one(&mut *conn)
                .await?;
            Some((id, name))
        }
        None => None,
    };
    let is_changed = anzeige.einheit_id != Some(einheit_id);
    let mut besatzung = Vec::new();
    let mut br_verlassen = None;
    if is_changed {
        br_verlassen =
            crate::bereitstellungsraum::belegung_repo::austritt_fahrzeuge_bei_zuordnung_tx(
                &mut *conn,
                einsatz_id,
                &[ef_id],
                benutzer_id,
            )
            .await?
            .pop();
        sqlx::query("UPDATE einsatz_fahrzeug SET einheit_id = ? WHERE id = ? AND einsatz_id = ?")
            .bind(einheit_id)
            .bind(ef_id)
            .bind(einsatz_id)
            .execute(&mut *conn)
            .await?;
        besatzung =
            mitnehmen_besatzung_eines_tx(conn, einsatz_id, einheit_id, ef_id, anzeige.einheit_id)
                .await?;
    }
    Ok(FahrzeugZuordnung {
        funkrufname: anzeige.funkrufname,
        vorher,
        is_changed,
        besatzung,
        br_verlassen,
    })
}

/// Die Besatzung eines umgehängten Fahrzeugs wechselt mit (LLH-1238), in **einer** Anweisung:
/// aktive Personen auf `ef_id` ohne Einheit oder in `vorher`, außer dem Führer von `vorher`
/// (die bisherige Einheit verliert ihn nicht still). Wer einer dritten Einheit angehört, bleibt
/// dort (wie [`mitnehmen_besatzung_tx`]). Liefert `(ep_id, Name)` nach Disposition geordnet.
async fn mitnehmen_besatzung_eines_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ef_id: i64,
    vorher: Option<i64>,
) -> Result<Vec<(i64, String)>, AppError> {
    let mut personen: Vec<(i64, String)> = sqlx::query_as(
        "UPDATE einsatz_personal SET einheit_id = ?1 \
         WHERE einsatz_id = ?2 AND beendet_at IS NULL AND fahrzeug_id = ?3 \
           AND (einheit_id IS NULL OR einheit_id = ?4) \
           AND id IS NOT (SELECT fuehrer_id FROM einsatz_einheit WHERE id = ?4) \
         RETURNING id, snap_name",
    )
    .bind(einheit_id)
    .bind(einsatz_id)
    .bind(ef_id)
    .bind(vorher)
    .fetch_all(&mut *conn)
    .await?;
    personen.sort_by_key(|(id, _)| *id);
    Ok(personen)
}

/// Pool-Wrapper.
pub async fn zuordnen_fahrzeug(
    pool: &SqlitePool,
    einsatz_id: i64,
    einheit_id: i64,
    ef_id: i64,
    benutzer_id: i64,
) -> Result<FahrzeugZuordnung, AppError> {
    let mut conn = pool.acquire().await?;
    zuordnen_fahrzeug_tx(&mut conn, einsatz_id, einheit_id, ef_id, benutzer_id).await
}

/// Gibt ein Fahrzeug aus seiner Einheit frei, auf offener Connection/Tx. `NotFound`, falls
/// nicht zu dieser Einheit. Liefert den aufgelösten Funkrufnamen für den ETB-Text, wie
/// [`zuordnen_fahrzeug_tx`] (LLH-1264).
pub async fn freigeben_fahrzeug_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ef_id: i64,
) -> Result<String, AppError> {
    let anzeige =
        crate::fahrzeug::disposition_repo::load_anzeige_tx(conn, einsatz_id, ef_id, true).await?;
    if anzeige.einheit_id != Some(einheit_id) {
        return Err(AppError::NotFound);
    }
    let name = anzeige.funkrufname;
    sqlx::query("UPDATE einsatz_fahrzeug SET einheit_id = NULL WHERE id = ?")
        .bind(ef_id)
        .execute(&mut *conn)
        .await?;
    Ok(name)
}

/// Vorbedingung des Rückgängig nach „Aus Einheit lösen“ (LLH-1722, Spec `einheit-ansicht`,
/// „Lösen in der Einheit zurücknehmen“): steht das Fahrzeug inzwischen in einer anderen Einheit,
/// `Conflict` mit ihrem Namen, statt es ihr still zu nehmen. Ohne Einheit oder schon in dieser
/// Einheit ist es frei. Ein unbekanntes Fahrzeug meldet [`zuordnen_fahrzeug_tx`].
pub async fn require_fahrzeug_frei_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ef_id: i64,
) -> Result<(), AppError> {
    let anderswo: Option<(String, String)> = sqlx::query_as(
        "SELECT COALESCE(f.funkrufname, ef.snap_funkrufname), e.name \
         FROM einsatz_fahrzeug ef \
         JOIN einsatz_einheit e ON e.id = ef.einheit_id \
         LEFT JOIN fahrzeug f ON f.id = ef.fahrzeug_id \
         WHERE ef.id = ? AND ef.einsatz_id = ? AND ef.einheit_id <> ?",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .bind(einheit_id)
    .fetch_optional(&mut *conn)
    .await?;
    match anderswo {
        Some((name, einheit)) => Err(AppError::Conflict(format!(
            "{name} steht inzwischen in Einheit «{einheit}»"
        ))),
        None => Ok(()),
    }
}

/// Vorbedingung des Zuordnens mit gesehener Einheit: Steht das Fahrzeug nicht mehr in
/// `einheit_id` (`None` = in keiner), `Veraltet`. Ein unbekanntes Fahrzeug → `NotFound`.
pub async fn require_fahrzeug_in_einheit_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: Option<i64>,
    ef_id: i64,
) -> Result<(), AppError> {
    let jetzt: Option<i64> = sqlx::query_scalar(
        "SELECT einheit_id FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    if jetzt == einheit_id {
        Ok(())
    } else {
        Err(AppError::Veraltet)
    }
}

/// Vorbedingung mit gesehenem Platz: Steht eine der Personen inzwischen in einer anderen Einheit
/// oder auf einem anderen Fahrzeug als `platz`, `Veraltet`. `ep_ids` ist entdoppelt.
pub async fn require_platz_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ep_ids: &[i64],
    platz: Platzierung,
) -> Result<(), AppError> {
    let dort: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM einsatz_personal \
         WHERE id IN (SELECT value FROM json_each(?)) AND einsatz_id = ? \
         AND einheit_id IS ? AND fahrzeug_id IS ?",
    )
    .bind(crate::kraefte_disposition::ids_json(ep_ids))
    .bind(einsatz_id)
    .bind(platz.einheit_id)
    .bind(platz.fahrzeug_id)
    .fetch_one(&mut *conn)
    .await?;
    if dort == ep_ids.len() as i64 {
        Ok(())
    } else {
        Err(AppError::Veraltet)
    }
}

/// Wie [`require_fahrzeug_frei_tx`] für eine Person (LLH-1722).
pub async fn require_personal_frei_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ep_id: i64,
) -> Result<(), AppError> {
    let anderswo: Option<(String, String)> = sqlx::query_as(
        "SELECT p.snap_name, e.name FROM einsatz_personal p \
         JOIN einsatz_einheit e ON e.id = p.einheit_id \
         WHERE p.id = ? AND p.einsatz_id = ? AND p.einheit_id <> ?",
    )
    .bind(ep_id)
    .bind(einsatz_id)
    .bind(einheit_id)
    .fetch_optional(&mut *conn)
    .await?;
    match anderswo {
        Some((name, einheit)) => Err(AppError::Conflict(format!(
            "{name} steht inzwischen in Einheit «{einheit}»"
        ))),
        None => Ok(()),
    }
}

/// Setzt die Person nach dem Rückgängig wieder als Führer ein (LLH-1722), nur wenn die Einheit
/// keinen hat; sonst `Conflict` (der Aufrufer bricht die Transaktion ab, nichts bleibt
/// geschrieben). Ist sie es schon, schreibt es nichts. `true`, wenn es die Führung gesetzt hat.
pub async fn set_fuehrer_wenn_frei_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ep_id: i64,
) -> Result<bool, AppError> {
    let (name, fuehrer): (String, Option<i64>) = sqlx::query_as(
        "SELECT name, fuehrer_id FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(einheit_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    match fuehrer {
        Some(id) if id == ep_id => Ok(false),
        Some(_) => Err(AppError::Conflict(format!(
            "{name} hat inzwischen einen anderen Einheitsführer"
        ))),
        None => {
            sqlx::query(
                "UPDATE einsatz_einheit SET fuehrer_id = ? WHERE id = ? AND einsatz_id = ?",
            )
            .bind(ep_id)
            .bind(einheit_id)
            .bind(einsatz_id)
            .execute(&mut *conn)
            .await?;
            Ok(true)
        }
    }
}

/// Meldung des 422, wenn beim Bilden einer Einheit nicht jedes Fahrzeug frei ist (LLH-1073 D9).
pub const MELDUNG_FAHRZEUGE_NICHT_FREI: &str = "Nicht alle Fahrzeuge lassen sich zuordnen";

/// Ein freies Fahrzeug der Menge beim Bilden einer Einheit: `ef_id` und der aufgelöste
/// Funkrufname für den ETB-Text (bei einem Stamm-Fahrzeug der des Stamms, wie
/// [`zuordnen_fahrzeug_tx`]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FreiesFahrzeug {
    pub ef_id: i64,
    pub funkrufname: String,
}

/// Grund, warum ein Fahrzeug nicht in die neue Einheit kann: unbekannt im Einsatz, beendet
/// (`entlassen`/`storniert`) oder schon in einer Einheit („gehört zu «Zug 2»“). `None` = frei.
fn grund_fahrzeug(
    gefunden: bool,
    beendet_als: Option<&str>,
    einheit: Option<&str>,
) -> Option<String> {
    if !gefunden {
        return Some(crate::kraefte_disposition::GRUND_UNBEKANNT.into());
    }
    if let Some(als) = beendet_als {
        return Some(als.into());
    }
    einheit.map(|e| format!("gehört zu «{e}»"))
}

/// Vorprüfung der Fahrzeuge beim Bilden einer Einheit (LLH-1073, design.md D9) in **einer**
/// Abfrage über `json_each`, unabhängig von der Listenlänge. Ein schon zugeordnetes Fahrzeug ist
/// ein Grund, kein Umhängen: ein veralteter Dialog nähme sonst einer anderen Einheit still ihr
/// Fahrzeug. Lehnt mit [`AppError::Zeilen`] (422, `art = fahrzeug`, `einsatz_fahrzeug.id`) ab,
/// sonst die Fahrzeuge in der Reihenfolge der Eingabe. `ef_ids` ist entdoppelt.
pub async fn check_fahrzeug_menge_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ef_ids: &[i64],
) -> Result<Vec<FreiesFahrzeug>, AppError> {
    let zeilen: Vec<(
        i64,
        Option<i64>,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT j.value, ef.id, coalesce(f.funkrufname, ef.snap_funkrufname), \
                    ef.beendet_als, e.name \
             FROM json_each(?1) j \
             LEFT JOIN einsatz_fahrzeug ef ON ef.id = j.value AND ef.einsatz_id = ?2 \
             LEFT JOIN fahrzeug f ON f.id = ef.fahrzeug_id \
             LEFT JOIN einsatz_einheit e ON e.id = ef.einheit_id \
             ORDER BY j.key",
    )
    .bind(crate::kraefte_disposition::ids_json(ef_ids))
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut frei = Vec::with_capacity(zeilen.len());
    let mut abgelehnt = Vec::new();
    for (id, ef, funkrufname, beendet_als, einheit) in zeilen {
        match grund_fahrzeug(ef.is_some(), beendet_als.as_deref(), einheit.as_deref()) {
            Some(grund) => abgelehnt.push(crate::error::ZeilenGrund {
                art: crate::error::ZeilenArt::Fahrzeug,
                id,
                grund,
            }),
            None => frei.push(FreiesFahrzeug {
                ef_id: id,
                funkrufname: funkrufname.unwrap_or_default(),
            }),
        }
    }
    if abgelehnt.is_empty() {
        Ok(frei)
    } else {
        Err(AppError::Zeilen {
            meldung: MELDUNG_FAHRZEUGE_NICHT_FREI.into(),
            zeilen: abgelehnt,
        })
    }
}

/// Ordnet die (vorgeprüften) Fahrzeuge einer Einheit zu, in **einer** Anweisung (LLH-1073 D9).
/// Wer davon in einem Bereitstellungsraum steht, tritt vorher aus (Notiz „Einheit zugeordnet“,
/// LLH-1288; ein abgerufenes → `Conflict`). Liefert die verlassenen Räume, je Raum einmal.
pub async fn zuordnen_fahrzeug_menge_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ef_ids: &[i64],
    benutzer_id: i64,
) -> Result<Vec<i64>, AppError> {
    let raeume = crate::bereitstellungsraum::belegung_repo::austritt_fahrzeuge_bei_zuordnung_tx(
        &mut *conn,
        einsatz_id,
        ef_ids,
        benutzer_id,
    )
    .await?;
    sqlx::query(
        "UPDATE einsatz_fahrzeug SET einheit_id = ?1 \
         WHERE einsatz_id = ?2 AND beendet_at IS NULL \
           AND id IN (SELECT value FROM json_each(?3))",
    )
    .bind(einheit_id)
    .bind(einsatz_id)
    .bind(crate::kraefte_disposition::ids_json(ef_ids))
    .execute(&mut *conn)
    .await?;
    Ok(raeume)
}

/// Die Besatzung kommt mit (LLH-1073, design.md D10): aktive Personen auf einem der Fahrzeuge,
/// die noch keiner Einheit angehören, bekommen die Einheit, in **einer** Anweisung. Wer einer
/// anderen Einheit angehört, bleibt dort. Liefert `(ep_id, Name)` nach Disposition geordnet.
pub async fn mitnehmen_besatzung_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    ef_ids: &[i64],
) -> Result<Vec<(i64, String)>, AppError> {
    let mut personen: Vec<(i64, String)> = sqlx::query_as(
        "UPDATE einsatz_personal SET einheit_id = ?1 \
         WHERE einsatz_id = ?2 AND beendet_at IS NULL AND einheit_id IS NULL \
           AND fahrzeug_id IN (SELECT value FROM json_each(?3)) \
         RETURNING id, snap_name",
    )
    .bind(einheit_id)
    .bind(einsatz_id)
    .bind(crate::kraefte_disposition::ids_json(ef_ids))
    .fetch_all(&mut *conn)
    .await?;
    personen.sort_by_key(|(id, _)| *id);
    Ok(personen)
}

#[derive(sqlx::FromRow)]
struct MaterialRow {
    em_id: i64,
    bezeichnung: String,
    menge: i64,
    #[sqlx(try_from = "String")]
    status: MaterialStatus,
    #[sqlx(try_from = "String")]
    art: MaterialArt,
    ausgegeben: i64,
}

/// Material am Ort Einheit (Snapshot-Bezeichnung, Menge, Status, Art und Ausgabe; LLH-1224). Den
/// Ort setzt nur `material::ort::set_ort_tx`.
pub async fn material_mitglieder(
    pool: &SqlitePool,
    einheit_id: i64,
) -> Result<Vec<EinheitMitgliedMaterial>, AppError> {
    let rows = sqlx::query_as::<_, MaterialRow>(
        "SELECT id AS em_id, snap_bezeichnung AS bezeichnung, menge, status, art, ausgegeben \
         FROM einsatz_material WHERE einheit_id = ? AND beendet_at IS NULL ORDER BY id",
    )
    .bind(einheit_id)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| EinheitMitgliedMaterial {
            em_id: r.em_id,
            bezeichnung: r.bezeichnung,
            menge: r.menge,
            status: r.status,
            art: r.art,
            ausgegeben: r.ausgegeben,
        })
        .collect())
}

#[derive(sqlx::FromRow)]
struct MaterialZeileMitEinheit {
    einheit_id: i64,
    em_id: i64,
    bezeichnung: String,
    menge: i64,
    #[sqlx(try_from = "String")]
    status: MaterialStatus,
    #[sqlx(try_from = "String")]
    art: MaterialArt,
    ausgegeben: i64,
}

/// Material-Mitglieder ALLER Einheiten eines Einsatzes in EINER Abfrage (kein N+1,
/// LFH-225/F23), gruppiert je `einheit_id`. Einheiten ohne Material fehlen in der Map.
/// Sortierung und Feldauswahl sind identisch zu `material_mitglieder` — das globale
/// `ORDER BY id` erhält die Reihenfolge innerhalb jeder Gruppe.
pub async fn material_mitglieder_map(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, Vec<EinheitMitgliedMaterial>>, AppError> {
    let zeilen = sqlx::query_as::<_, MaterialZeileMitEinheit>(
        "SELECT einheit_id, id AS em_id, snap_bezeichnung AS bezeichnung, menge, status, art, \
                ausgegeben \
         FROM einsatz_material \
         WHERE einheit_id IN (SELECT id FROM einsatz_einheit \
                              WHERE einsatz_id = ? AND aufgeloest_at IS NULL) \
           AND beendet_at IS NULL \
         ORDER BY id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut map: HashMap<i64, Vec<EinheitMitgliedMaterial>> = HashMap::new();
    for z in zeilen {
        map.entry(z.einheit_id)
            .or_default()
            .push(EinheitMitgliedMaterial {
                em_id: z.em_id,
                bezeichnung: z.bezeichnung,
                menge: z.menge,
                status: z.status,
                art: z.art,
                ausgegeben: z.ausgegeben,
            });
    }
    Ok(map)
}

#[derive(sqlx::FromRow)]
struct PersonRow {
    ep_id: i64,
    name: String,
    funktion: Option<String>,
    einsatzfunktion: Option<String>,
    staerke_position: Option<String>,
    ist_fuehrer: i64,
}

/// Personal-Mitglieder einer Einheit; Position aufgelöst (Dispo-Override vor Stamm-Default),
/// `ist_fuehrer` markiert die als `fuehrer_id` eingetragene Person.
pub async fn personal_mitglieder(
    pool: &SqlitePool,
    einheit_id: i64,
) -> Result<Vec<EinheitMitgliedPerson>, AppError> {
    let rows = sqlx::query_as::<_, PersonRow>(
        "SELECT ep.id AS ep_id, ep.snap_name AS name, ep.snap_funktion AS funktion, \
                ep.einsatzfunktion, \
                COALESCE(ep.staerke_position, p.staerke_position) AS staerke_position, \
                COALESCE(ep.id = e.fuehrer_id, 0) AS ist_fuehrer \
         FROM einsatz_personal ep \
         JOIN einsatz_einheit e ON e.id = ep.einheit_id \
         LEFT JOIN personal p ON p.id = ep.personal_id \
         WHERE ep.einheit_id = ? ORDER BY ep.id",
    )
    .bind(einheit_id)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| EinheitMitgliedPerson {
            ep_id: r.ep_id,
            name: r.name,
            funktion: r.funktion,
            einsatzfunktion: r.einsatzfunktion,
            staerke_position: r.staerke_position,
            ist_fuehrer: r.ist_fuehrer != 0,
        })
        .collect())
}

#[derive(sqlx::FromRow)]
struct PersonZeileMitEinheit {
    einheit_id: i64,
    ep_id: i64,
    name: String,
    funktion: Option<String>,
    einsatzfunktion: Option<String>,
    staerke_position: Option<String>,
    ist_fuehrer: i64,
}

/// Personal-Mitglieder ALLER Einheiten eines Einsatzes in EINER Abfrage (kein N+1,
/// LFH-225/F23), gruppiert je `einheit_id`. Auflösung von Position und `ist_fuehrer`
/// wie in `personal_mitglieder`; der Einsatz-Filter sitzt bewusst auf der bereits
/// vorhandenen Verknüpfung zur Einheit (`e.einsatz_id`), nicht auf `ep.einsatz_id` —
/// die Einzelabfrage filtert ebenfalls allein über die Einheit.
pub async fn personal_mitglieder_map(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, Vec<EinheitMitgliedPerson>>, AppError> {
    let zeilen = sqlx::query_as::<_, PersonZeileMitEinheit>(
        "SELECT ep.einheit_id AS einheit_id, ep.id AS ep_id, ep.snap_name AS name, \
                ep.snap_funktion AS funktion, ep.einsatzfunktion, \
                COALESCE(ep.staerke_position, p.staerke_position) AS staerke_position, \
                COALESCE(ep.id = e.fuehrer_id, 0) AS ist_fuehrer \
         FROM einsatz_personal ep \
         JOIN einsatz_einheit e ON e.id = ep.einheit_id \
         LEFT JOIN personal p ON p.id = ep.personal_id \
         WHERE e.einsatz_id = ? ORDER BY ep.id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut map: HashMap<i64, Vec<EinheitMitgliedPerson>> = HashMap::new();
    for z in zeilen {
        map.entry(z.einheit_id)
            .or_default()
            .push(EinheitMitgliedPerson {
                ep_id: z.ep_id,
                name: z.name,
                funktion: z.funktion,
                einsatzfunktion: z.einsatzfunktion,
                staerke_position: z.staerke_position,
                ist_fuehrer: z.ist_fuehrer != 0,
            });
    }
    Ok(map)
}

/// Spalten eines Fahrzeug-Mitglieds samt aufgelöstem FMS-Status (LFH-609). EINE Quelle
/// für die Einzel- und die Sammelabfrage, damit beide dasselbe Mitglied liefern.
/// Funkrufname und Typ folgen der Regel von `disposition_repo::zu_anzeige` (LLH-1264): Stamm
/// live nur im aktiven Einsatz bei Fahrzeug in Dienst, sonst der Snapshot vom Disponieren.
const FAHRZEUG_MITGLIED_SPALTEN: &str = "\
    ef.einheit_id, ef.id AS ef_id, \
    CASE WHEN fz.id IS NOT NULL AND ez.status = 'aktiv' AND fz.dienststatus = 'in_dienst' \
         THEN fz.funkrufname ELSE ef.snap_funkrufname END AS funkrufname, \
    CASE WHEN fz.id IS NOT NULL AND ez.status = 'aktiv' AND fz.dienststatus = 'in_dienst' \
         THEN fz.fahrzeugtyp ELSE ef.snap_fahrzeugtyp END AS fahrzeugtyp, \
    ef.status_seit, \
    s.id AS status_id, s.label AS status_label, s.kategorie AS status_kategorie, \
    s.farbe AS status_farbe, s.fms_anker AS status_fms_anker, s.sortier AS status_sortier \
    FROM einsatz_fahrzeug ef JOIN einsatz ez ON ez.id = ef.einsatz_id \
    LEFT JOIN fahrzeug fz ON fz.id = ef.fahrzeug_id \
    LEFT JOIN fahrzeug_status s ON s.id = ef.status_id";

#[derive(sqlx::FromRow)]
struct FahrzeugZeileMitEinheit {
    einheit_id: i64,
    ef_id: i64,
    funkrufname: String,
    fahrzeugtyp: Option<String>,
    status_seit: Option<String>,
    status_id: Option<i64>,
    status_label: Option<String>,
    status_kategorie: Option<crate::katalog::StatusKategorie>,
    status_farbe: Option<String>,
    status_fms_anker: Option<i64>,
    status_sortier: Option<i64>,
}

impl FahrzeugZeileMitEinheit {
    fn zu_mitglied(self) -> EinheitMitgliedFahrzeug {
        let status = match (self.status_id, self.status_label, self.status_kategorie) {
            (Some(status_id), Some(label), Some(kategorie)) => Some(super::StatusWert {
                status_id,
                label,
                kategorie,
                farbe: self.status_farbe,
                fms_anker: self.status_fms_anker,
                sortier: self.status_sortier.unwrap_or(0),
            }),
            _ => None,
        };
        EinheitMitgliedFahrzeug {
            ef_id: self.ef_id,
            funkrufname: self.funkrufname,
            fahrzeugtyp: self.fahrzeugtyp,
            status,
            status_seit: self.status_seit,
        }
    }
}

/// Fahrzeug-Mitglieder einer Einheit (Snapshot-Funkrufname/-typ, aufgelöster Status).
pub async fn fahrzeug_mitglieder(
    pool: &SqlitePool,
    einheit_id: i64,
) -> Result<Vec<EinheitMitgliedFahrzeug>, AppError> {
    let rows = sqlx::query_as::<_, FahrzeugZeileMitEinheit>(sqlx::AssertSqlSafe(format!(
        "SELECT {FAHRZEUG_MITGLIED_SPALTEN} WHERE ef.einheit_id = ? AND ef.beendet_at IS NULL \
         ORDER BY ef.id"
    )))
    .bind(einheit_id)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(FahrzeugZeileMitEinheit::zu_mitglied)
        .collect())
}

/// Fahrzeug-Mitglieder ALLER Einheiten eines Einsatzes in EINER Abfrage (kein N+1,
/// LFH-225/F23), gruppiert je `einheit_id`. Sortierung wie in `fahrzeug_mitglieder`.
pub async fn fahrzeug_mitglieder_map(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, Vec<EinheitMitgliedFahrzeug>>, AppError> {
    let zeilen = sqlx::query_as::<_, FahrzeugZeileMitEinheit>(sqlx::AssertSqlSafe(format!(
        "SELECT {FAHRZEUG_MITGLIED_SPALTEN} \
         WHERE ef.einheit_id IN (SELECT id FROM einsatz_einheit \
                                 WHERE einsatz_id = ? AND aufgeloest_at IS NULL) \
           AND ef.beendet_at IS NULL \
         ORDER BY ef.id"
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut map: HashMap<i64, Vec<EinheitMitgliedFahrzeug>> = HashMap::new();
    for z in zeilen {
        map.entry(z.einheit_id).or_default().push(z.zu_mitglied());
    }
    Ok(map)
}

/// Eigene Ist-Stärke einer Einheit: Aggregation der aufgelösten Personal-Positionen der
/// Mitglieder. Fahrzeuge zählen nicht in F/UF/M; eine Person ohne Position zählt als Mannschaft
/// (`Staerke::from_positions`, LLH-1234).
pub async fn ist_staerke(pool: &SqlitePool, einheit_id: i64) -> Result<Staerke, AppError> {
    let positionen: Vec<Option<String>> = sqlx::query_scalar(
        "SELECT COALESCE(ep.staerke_position, p.staerke_position) \
         FROM einsatz_personal ep LEFT JOIN personal p ON p.id = ep.personal_id \
         WHERE ep.einheit_id = ? AND ep.beendet_at IS NULL",
    )
    .bind(einheit_id)
    .fetch_all(pool)
    .await?;
    let iter = positionen
        .into_iter()
        .map(|s| s.as_deref().and_then(StaerkePosition::parse));
    Ok(Staerke::from_positions(iter))
}

/// Eigene Ist-Stärke ALLER Einheiten eines Einsatzes in EINER Abfrage (kein N+1,
/// LFH-225/F23), gruppiert je `einheit_id`. Gleiche Auflösung/Filterung wie
/// `ist_staerke`; Einheiten ohne aktives Personal fehlen in der Map — der Aufrufer
/// setzt dafür `0/0/0`.
pub async fn ist_staerke_map(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<HashMap<i64, Staerke>, AppError> {
    let zeilen: Vec<(i64, Option<String>)> = sqlx::query_as(
        "SELECT ep.einheit_id, COALESCE(ep.staerke_position, p.staerke_position) \
         FROM einsatz_personal ep LEFT JOIN personal p ON p.id = ep.personal_id \
         WHERE ep.beendet_at IS NULL \
           AND ep.einheit_id IN (SELECT id FROM einsatz_einheit \
                                 WHERE einsatz_id = ? AND aufgeloest_at IS NULL)",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut positionen: HashMap<i64, Vec<Option<StaerkePosition>>> = HashMap::new();
    for (einheit_id, position) in zeilen {
        positionen
            .entry(einheit_id)
            .or_default()
            .push(position.as_deref().and_then(StaerkePosition::parse));
    }
    Ok(positionen
        .into_iter()
        .map(|(einheit_id, ps)| (einheit_id, Staerke::from_positions(ps.into_iter())))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Org(1) + Einsatz + zwei Einheiten; liefert (einsatz, einheit_a, einheit_b).
    async fn setup(pool: &SqlitePool) -> (i64, i64, i64) {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        let einsatz: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let a: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'A') RETURNING id",
        )
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap();
        let b: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'B') RETURNING id",
        )
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap();
        (einsatz, a, b)
    }

    /// Disponiert eine Ad-hoc-Person mit Position; liefert ep_id.
    async fn person(pool: &SqlitePool, einsatz: i64, name: &str, position: Option<&str>) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO einsatz_personal (einsatz_id, snap_name, staerke_position) VALUES (?, ?, ?) RETURNING id",
        ).bind(einsatz).bind(name).bind(position).fetch_one(pool).await.unwrap()
    }

    async fn einheit_von(pool: &SqlitePool, ep: i64) -> Option<i64> {
        sqlx::query_scalar("SELECT einheit_id FROM einsatz_personal WHERE id = ?")
            .bind(ep)
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn zuordnen_wechseln_freigeben() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, b) = setup(&pool).await;
        let ep = person(&pool, einsatz, "Anna", Some("mannschaft")).await;

        assert_eq!(
            zuordnen_personal(&pool, einsatz, a, ep).await.unwrap().name,
            "Anna"
        );
        assert_eq!(einheit_von(&pool, ep).await, Some(a));

        // Wechsel zu B: A verliert sie.
        zuordnen_personal(&pool, einsatz, b, ep).await.unwrap();
        assert_eq!(einheit_von(&pool, ep).await, Some(b));

        // Freigeben.
        assert_eq!(
            freigeben_personal_tx(&mut *pool.acquire().await.unwrap(), einsatz, b, ep, None)
                .await
                .unwrap(),
            "Anna"
        );
        assert_eq!(einheit_von(&pool, ep).await, None);
    }

    #[tokio::test]
    async fn freigeben_falscher_einheit_ist_notfound() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, b) = setup(&pool).await;
        let ep = person(&pool, einsatz, "Anna", None).await;
        zuordnen_personal(&pool, einsatz, a, ep).await.unwrap();
        // Freigeben aus B (gehört aber zu A) → NotFound.
        assert!(matches!(
            freigeben_personal_tx(&mut *pool.acquire().await.unwrap(), einsatz, b, ep, None)
                .await
                .unwrap_err(),
            AppError::NotFound
        ));
    }

    #[tokio::test]
    async fn freigeben_des_fuehrers_leert_fuehrer_id() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, _b) = setup(&pool).await;
        let ep = person(&pool, einsatz, "Chef", Some("fuehrer")).await;
        zuordnen_personal(&pool, einsatz, a, ep).await.unwrap();
        sqlx::query("UPDATE einsatz_einheit SET fuehrer_id = ? WHERE id = ?")
            .bind(ep)
            .bind(a)
            .execute(&pool)
            .await
            .unwrap();

        freigeben_personal_tx(&mut *pool.acquire().await.unwrap(), einsatz, a, ep, None)
            .await
            .unwrap();
        let fuehrer: Option<i64> =
            sqlx::query_scalar("SELECT fuehrer_id FROM einsatz_einheit WHERE id = ?")
                .bind(a)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(
            fuehrer, None,
            "Freigeben des Führer-Mitglieds muss fuehrer_id leeren"
        );
    }

    #[tokio::test]
    async fn zuordnen_bereinigt_stale_fuehrer_in_alter_einheit() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, b) = setup(&pool).await;
        let ep = person(&pool, einsatz, "Chef", Some("fuehrer")).await;
        zuordnen_personal(&pool, einsatz, a, ep).await.unwrap();
        sqlx::query("UPDATE einsatz_einheit SET fuehrer_id = ? WHERE id = ?")
            .bind(ep)
            .bind(a)
            .execute(&pool)
            .await
            .unwrap();

        // Wechsel nach B → A darf keinen dangling Führer behalten.
        zuordnen_personal(&pool, einsatz, b, ep).await.unwrap();
        let fuehrer_a: Option<i64> =
            sqlx::query_scalar("SELECT fuehrer_id FROM einsatz_einheit WHERE id = ?")
                .bind(a)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(fuehrer_a, None);
    }

    #[tokio::test]
    async fn fremde_dispozeile_ist_notfound() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, _b) = setup(&pool).await;
        let fremd: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Fremd') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let fremder_ep = person(&pool, fremd, "Fremd", None).await;
        assert!(matches!(
            zuordnen_personal(&pool, einsatz, a, fremder_ep)
                .await
                .unwrap_err(),
            AppError::NotFound
        ));
    }

    #[tokio::test]
    async fn ist_staerke_aggregiert_positionen_fahrzeuge_zaehlen_nicht() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, _b) = setup(&pool).await;
        for (name, pos) in [
            ("F", "fuehrer"),
            ("UF", "unterfuehrer"),
            ("M1", "mannschaft"),
            ("M2", "mannschaft"),
        ] {
            let ep = person(&pool, einsatz, name, Some(pos)).await;
            zuordnen_personal(&pool, einsatz, a, ep).await.unwrap();
        }
        // Person ohne Position zählt als Mannschaft (LLH-1234).
        let ohne = person(&pool, einsatz, "Ohne", None).await;
        zuordnen_personal(&pool, einsatz, a, ohne).await.unwrap();
        // Ein Fahrzeug zuordnen — darf die Stärke nicht beeinflussen.
        let ef: i64 = sqlx::query_scalar("INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname) VALUES (?, 'Florian 1') RETURNING id")
            .bind(einsatz).fetch_one(&pool).await.unwrap();
        zuordnen_fahrzeug(&pool, einsatz, a, ef, 1).await.unwrap();

        assert_eq!(ist_staerke(&pool, a).await.unwrap(), Staerke::neu(1, 1, 3));
    }

    #[tokio::test]
    async fn personal_mitglieder_markiert_fuehrer() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, _b) = setup(&pool).await;
        let chef = person(&pool, einsatz, "Chef", Some("fuehrer")).await;
        let mann = person(&pool, einsatz, "Mann", Some("mannschaft")).await;
        zuordnen_personal(&pool, einsatz, a, chef).await.unwrap();
        zuordnen_personal(&pool, einsatz, a, mann).await.unwrap();
        sqlx::query("UPDATE einsatz_einheit SET fuehrer_id = ? WHERE id = ?")
            .bind(chef)
            .bind(a)
            .execute(&pool)
            .await
            .unwrap();

        let mitglieder = personal_mitglieder(&pool, a).await.unwrap();
        assert_eq!(mitglieder.len(), 2);
        assert!(
            mitglieder
                .iter()
                .find(|m| m.ep_id == chef)
                .unwrap()
                .ist_fuehrer
        );
        assert!(
            !mitglieder
                .iter()
                .find(|m| m.ep_id == mann)
                .unwrap()
                .ist_fuehrer
        );
    }

    #[tokio::test]
    async fn fahrzeug_zuordnen_und_freigeben() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, b) = setup(&pool).await;
        let ef: i64 = sqlx::query_scalar("INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname) VALUES (?, 'Florian 1') RETURNING id")
            .bind(einsatz).fetch_one(&pool).await.unwrap();
        assert_eq!(
            zuordnen_fahrzeug(&pool, einsatz, a, ef, 1).await.unwrap(),
            FahrzeugZuordnung {
                funkrufname: "Florian 1".into(),
                vorher: None,
                is_changed: true,
                besatzung: Vec::new(),
                br_verlassen: None,
            }
        );
        assert_eq!(fahrzeug_mitglieder(&pool, a).await.unwrap().len(), 1);
        // Exklusiv: erneutes Zuordnen zu B wechselt und nennt A (LLH-1073, design.md D2).
        let z = zuordnen_fahrzeug(&pool, einsatz, b, ef, 1).await.unwrap();
        assert_eq!(z.vorher, Some((a, "A".to_string())));
        assert!(z.is_changed);
        assert!(fahrzeug_mitglieder(&pool, a).await.unwrap().is_empty());
        // Dieselbe Einheit noch einmal: nichts geändert.
        let z = zuordnen_fahrzeug(&pool, einsatz, b, ef, 1).await.unwrap();
        assert_eq!(z.vorher, Some((b, "B".to_string())));
        assert!(!z.is_changed);
        // Zurück zu A für das Freigeben unten.
        zuordnen_fahrzeug(&pool, einsatz, a, ef, 1).await.unwrap();
        assert_eq!(
            freigeben_fahrzeug_tx(&mut *pool.acquire().await.unwrap(), einsatz, a, ef)
                .await
                .unwrap(),
            "Florian 1"
        );
        assert!(fahrzeug_mitglieder(&pool, a).await.unwrap().is_empty());
        // Eine aufgelöste Zieleinheit ist 409, in der Transaktion geprüft (nicht nur „gehört zum
        // Einsatz“ wie `pruefe_einheit_tx`); das Fahrzeug bleibt ohne Einheit.
        sqlx::query(
            "UPDATE einsatz_einheit SET aufgeloest_at = '2026-10-14 10:00:00' WHERE id = ?",
        )
        .bind(b)
        .execute(&pool)
        .await
        .unwrap();
        assert!(matches!(
            zuordnen_fahrzeug_tx(&mut *pool.acquire().await.unwrap(), einsatz, b, ef, 1)
                .await
                .unwrap_err(),
            AppError::Conflict(_)
        ));
        let einheit: Option<i64> =
            sqlx::query_scalar("SELECT einheit_id FROM einsatz_fahrzeug WHERE id = ?")
                .bind(ef)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(einheit, None);
    }

    /// LLH-1264: Wird der Stamm nach dem Disponieren umbenannt, zeigen Mitgliederliste,
    /// Sammelabfrage, Zuordnung und Freigabe den aktuellen Namen und Typ (Regel von
    /// `disposition_repo::zu_anzeige`); außer Dienst oder im abgeschlossenen Einsatz gilt der
    /// Snapshot. Ein Ad-hoc-Fahrzeug zeigt seinen im Einsatz geänderten Namen.
    #[tokio::test]
    async fn mitglieder_und_zuordnung_zeigen_den_aktuellen_funkrufnamen() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, b) = setup(&pool).await;
        let fz: i64 = sqlx::query_scalar(
            "INSERT INTO fahrzeug (org_id, funkrufname, fahrzeugtyp) \
             VALUES (1, 'Florian 1', 'LF 20') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let ef: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_fahrzeug (einsatz_id, fahrzeug_id, snap_funkrufname, \
                                           snap_fahrzeugtyp) \
             VALUES (?, ?, 'Florian 1', 'LF 20') RETURNING id",
        )
        .bind(einsatz)
        .bind(fz)
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query("UPDATE fahrzeug SET funkrufname = 'Florian 1 NEU', fahrzeugtyp = 'HLF 20' WHERE id = ?")
            .bind(fz)
            .execute(&pool)
            .await
            .unwrap();

        let z = zuordnen_fahrzeug(&pool, einsatz, a, ef, 1).await.unwrap();
        assert_eq!(z.funkrufname, "Florian 1 NEU");
        let namen = |ms: Vec<EinheitMitgliedFahrzeug>| {
            ms.into_iter()
                .map(|m| (m.funkrufname, m.fahrzeugtyp))
                .collect::<Vec<_>>()
        };
        let neu = vec![("Florian 1 NEU".to_string(), Some("HLF 20".to_string()))];
        assert_eq!(namen(fahrzeug_mitglieder(&pool, a).await.unwrap()), neu);
        let mut map = fahrzeug_mitglieder_map(&pool, einsatz).await.unwrap();
        assert_eq!(namen(map.remove(&a).unwrap()), neu);

        // Stamm außer Dienst → Snapshot, wie in der Fahrzeugliste.
        sqlx::query("UPDATE fahrzeug SET dienststatus = 'ausser_dienst' WHERE id = ?")
            .bind(fz)
            .execute(&pool)
            .await
            .unwrap();
        let alt = vec![("Florian 1".to_string(), Some("LF 20".to_string()))];
        assert_eq!(namen(fahrzeug_mitglieder(&pool, a).await.unwrap()), alt);
        sqlx::query("UPDATE fahrzeug SET dienststatus = 'in_dienst' WHERE id = ?")
            .bind(fz)
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(
            freigeben_fahrzeug_tx(&mut *pool.acquire().await.unwrap(), einsatz, a, ef)
                .await
                .unwrap(),
            "Florian 1 NEU"
        );

        // Ad-hoc: der im Einsatz geänderte Name (Snapshot-Spalte) erscheint sofort.
        let adhoc: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname, einheit_id) \
             VALUES (?, 'Extern 1', ?) RETURNING id",
        )
        .bind(einsatz)
        .bind(b)
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query("UPDATE einsatz_fahrzeug SET snap_funkrufname = 'Extern 1 NEU' WHERE id = ?")
            .bind(adhoc)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(
            fahrzeug_mitglieder(&pool, b).await.unwrap()[0].funkrufname,
            "Extern 1 NEU"
        );

        // Abgeschlossener Einsatz → Snapshot.
        zuordnen_fahrzeug(&pool, einsatz, a, ef, 1).await.unwrap();
        sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
            .bind(einsatz)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(namen(fahrzeug_mitglieder(&pool, a).await.unwrap()), alt);
    }

    /// LLH-1238: Umhängen nimmt die Besatzung aus der alten oder ohne Einheit mit; der Führer der
    /// alten Einheit, eine Kraft einer dritten Einheit und eine entlassene Kraft bleiben, wo sie
    /// sind. Dieselbe Einheit noch einmal nimmt niemanden mit.
    #[tokio::test]
    async fn umhaengen_nimmt_die_besatzung_mit() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, b) = setup(&pool).await;
        let dritte: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'C') RETURNING id",
        )
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
        let ef: i64 = sqlx::query_scalar("INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname) VALUES (?, 'Florian 1') RETURNING id")
            .bind(einsatz).fetch_one(&pool).await.unwrap();
        zuordnen_fahrzeug(&pool, einsatz, a, ef, 1).await.unwrap();
        let anna = person(&pool, einsatz, "Anna", Some("mannschaft")).await;
        let chef = person(&pool, einsatz, "Chef", Some("fuehrer")).await;
        let carl = person(&pool, einsatz, "Carl", Some("mannschaft")).await;
        let dora = person(&pool, einsatz, "Dora", Some("mannschaft")).await;
        let emil = person(&pool, einsatz, "Emil", Some("mannschaft")).await;
        let weg = person(&pool, einsatz, "Weg", Some("mannschaft")).await;
        for ep in [anna, chef, weg] {
            zuordnen_personal(&pool, einsatz, a, ep).await.unwrap();
        }
        zuordnen_personal(&pool, einsatz, dritte, carl)
            .await
            .unwrap();
        sqlx::query("UPDATE einsatz_einheit SET fuehrer_id = ? WHERE id = ?")
            .bind(chef)
            .bind(a)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("UPDATE einsatz_personal SET fahrzeug_id = ? WHERE id IN (?, ?, ?, ?, ?)")
            .bind(ef)
            .bind(anna)
            .bind(chef)
            .bind(carl)
            .bind(emil)
            .bind(weg)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "UPDATE einsatz_personal SET beendet_at = '2026-10-15 10:00:00', \
             beendet_als = 'entlassen' WHERE id = ?",
        )
        .bind(weg)
        .execute(&pool)
        .await
        .unwrap();

        let z = zuordnen_fahrzeug(&pool, einsatz, b, ef, 1).await.unwrap();
        assert_eq!(
            z.besatzung,
            [(anna, "Anna".to_string()), (emil, "Emil".to_string())]
        );
        assert_eq!(einheit_von(&pool, anna).await, Some(b));
        assert_eq!(einheit_von(&pool, emil).await, Some(b));
        assert_eq!(einheit_von(&pool, chef).await, Some(a), "Führer bleibt");
        assert_eq!(einheit_von(&pool, carl).await, Some(dritte));
        assert_eq!(
            einheit_von(&pool, dora).await,
            None,
            "nicht auf dem Fahrzeug"
        );
        assert_eq!(einheit_von(&pool, weg).await, Some(a), "entlassen");

        let z = zuordnen_fahrzeug(&pool, einsatz, b, ef, 1).await.unwrap();
        assert!(!z.is_changed);
        assert!(z.besatzung.is_empty());
    }

    /// LFH-225/F23: Die Sammelabfragen müssen je Einheit exakt das liefern, was die
    /// Einzelabfragen liefern — Inhalt UND Reihenfolge. Dieser Test koppelt beide
    /// Fassungen, damit ihre `ORDER BY`/Feldauswahl nicht auseinanderlaufen kann.
    #[tokio::test]
    async fn sammelabfragen_sind_deckungsgleich_mit_den_einzelabfragen() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, b) = setup(&pool).await;
        // Eine dritte Einheit bleibt bewusst leer.
        let leer: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_einheit (einsatz_id, name) VALUES (?, 'Leer') RETURNING id",
        )
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();

        // Personal auf beide Einheiten, Zuordnung bewusst nicht id-aufsteigend.
        let mut personen = Vec::new();
        for (name, pos) in [
            ("Chef", Some("fuehrer")),
            ("UF", Some("unterfuehrer")),
            ("M1", Some("mannschaft")),
            ("M2", Some("mannschaft")),
            ("Ohne", None),
        ] {
            personen.push(person(&pool, einsatz, name, pos).await);
        }
        for (idx, einheit) in [(4, a), (1, a), (3, b), (0, b), (2, a)] {
            zuordnen_personal(&pool, einsatz, einheit, personen[idx])
                .await
                .unwrap();
        }
        // Chef als Führer von b markieren (prüft die ist_fuehrer-Auflösung im Batch).
        sqlx::query("UPDATE einsatz_einheit SET fuehrer_id = ? WHERE id = ?")
            .bind(personen[0])
            .bind(b)
            .execute(&pool)
            .await
            .unwrap();

        // Fahrzeuge und Material, ebenfalls verdreht zugeordnet.
        let mut fahrzeuge = Vec::new();
        for name in ["Florian 1", "Florian 2", "Florian 3"] {
            let ef: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz_fahrzeug (einsatz_id, snap_funkrufname) VALUES (?, ?) RETURNING id",
            ).bind(einsatz).bind(name).fetch_one(&pool).await.unwrap();
            fahrzeuge.push(ef);
        }
        for (idx, einheit) in [(2, a), (0, a), (1, b)] {
            zuordnen_fahrzeug(&pool, einsatz, einheit, fahrzeuge[idx], 1)
                .await
                .unwrap();
        }
        let mut materialien = Vec::new();
        for bez in ["Wolldecke", "Absperrband", "Trage"] {
            let em: i64 = sqlx::query_scalar(
                "INSERT INTO einsatz_material (einsatz_id, snap_bezeichnung, menge, art) VALUES (?, ?, 7, 'verbrauchsgut') RETURNING id",
            ).bind(einsatz).bind(bez).fetch_one(&pool).await.unwrap();
            materialien.push(em);
        }
        for (idx, einheit) in [(1, a), (2, b), (0, a)] {
            an_einheit(&pool, einsatz, einheit, materialien[idx]).await;
        }

        let personal_map = personal_mitglieder_map(&pool, einsatz).await.unwrap();
        let fahrzeug_map = fahrzeug_mitglieder_map(&pool, einsatz).await.unwrap();
        let material_map = material_mitglieder_map(&pool, einsatz).await.unwrap();
        let staerke_map = ist_staerke_map(&pool, einsatz).await.unwrap();

        for einheit in [a, b, leer] {
            assert_eq!(
                personal_map.get(&einheit).cloned().unwrap_or_default(),
                personal_mitglieder(&pool, einheit).await.unwrap(),
                "Personal-Sammelabfrage weicht bei Einheit {einheit} ab"
            );
            assert_eq!(
                fahrzeug_map.get(&einheit).cloned().unwrap_or_default(),
                fahrzeug_mitglieder(&pool, einheit).await.unwrap(),
                "Fahrzeug-Sammelabfrage weicht bei Einheit {einheit} ab"
            );
            assert_eq!(
                material_map.get(&einheit).cloned().unwrap_or_default(),
                material_mitglieder(&pool, einheit).await.unwrap(),
                "Material-Sammelabfrage weicht bei Einheit {einheit} ab"
            );
            assert_eq!(
                staerke_map
                    .get(&einheit)
                    .copied()
                    .unwrap_or(Staerke::neu(0, 0, 0)),
                ist_staerke(&pool, einheit).await.unwrap(),
                "Stärke-Sammelabfrage weicht bei Einheit {einheit} ab"
            );
        }
        // Der Vergleich oben muss etwas zu vergleichen haben.
        assert_eq!(personal_map[&a].len(), 3);
        assert_eq!(personal_map[&b].len(), 2);
        assert!(!personal_map.contains_key(&leer));
        // „Ohne“ zählt als Mannschaft (LLH-1234).
        assert_eq!(staerke_map[&a], Staerke::neu(0, 1, 2));
    }

    async fn an_einheit(pool: &SqlitePool, einsatz: i64, einheit: i64, em: i64) {
        crate::material::ort::set_ort_tx(
            &mut pool.acquire().await.unwrap(),
            einsatz,
            em,
            Some(crate::material::ort::MaterialOrt::Einheit(einheit)),
        )
        .await
        .unwrap();
    }

    /// Material einer Einheit ist, was am Ort Einheit liegt (LLH-1224): ein Wechsel an eine andere
    /// Einheit oder eine UHS nimmt es heraus; Art und Ausgabe kommen mit.
    #[tokio::test]
    async fn material_mitglieder_folgen_dem_einen_ort() {
        let pool = crate::db::test_pool().await;
        let (einsatz, a, b) = setup(&pool).await;
        let em: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz_material (einsatz_id, snap_bezeichnung, menge, art, ausgegeben) \
             VALUES (?, 'Wolldecke', 50, 'verbrauchsgut', 20) RETURNING id",
        )
        .bind(einsatz)
        .fetch_one(&pool)
        .await
        .unwrap();
        an_einheit(&pool, einsatz, a, em).await;
        assert_eq!(
            material_mitglieder(&pool, a).await.unwrap(),
            [EinheitMitgliedMaterial {
                em_id: em,
                bezeichnung: "Wolldecke".into(),
                menge: 50,
                status: MaterialStatus::Einsatzbereit,
                art: MaterialArt::Verbrauchsgut,
                ausgegeben: 20,
            }]
        );
        an_einheit(&pool, einsatz, b, em).await;
        assert!(material_mitglieder(&pool, a).await.unwrap().is_empty());
        assert_eq!(material_mitglieder(&pool, b).await.unwrap().len(), 1);
        crate::material::ort::set_ort_tx(&mut pool.acquire().await.unwrap(), einsatz, em, None)
            .await
            .unwrap();
        assert!(material_mitglieder(&pool, b).await.unwrap().is_empty());
    }
}
