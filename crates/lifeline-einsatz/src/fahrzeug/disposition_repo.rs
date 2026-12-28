use super::{
    status_repo, EinsatzFahrzeugAnzeige, StatusKategorie, DIENSTSTATUS_AUSSER_DIENST,
    DIENSTSTATUS_IN_DIENST, KATEGORIE_GEBUNDEN,
};
use crate::entlassung::{BeendetAls, Disponiert};
use crate::error::AppError;
use crate::staerke::Staerke;
use sqlx::{SqliteConnection, SqlitePool};

/// SELECT mit aufgelöster Live-Identität (LEFT JOIN fahrzeug) und Status. Live oder Snapshot
/// wählt `zu_anzeige` mit `einsatz_aktiv`. `ist_demo` liest die Demo-Marke des Stamm-Fahrzeugs
/// live (LFH-733, design.md D2); ad-hoc (`fahrzeug_id IS NULL`) findet keine Marke.
const SELECT_AUFGELOEST: &str = "\
    SELECT ef.id, ef.einsatz_id, ef.fahrzeug_id, ef.einheit_id, ef.status_id, \
           ef.snap_funkrufname, ef.snap_kennzeichen, ef.snap_fahrzeugtyp, ef.snap_opta, \
           ef.snap_traegerorganisation, ef.bemerkung, \
           ef.lat, ef.lon, ef.position_aktualisiert_at, ef.position_quelle, \
           EXISTS(SELECT 1 FROM ortung_kopplung k WHERE k.einsatz_fahrzeug_id = ef.id) \
               AS ortung_gekoppelt, \
           ef.tz_fachaufgabe, ef.tz_organisation, \
           ef.aktueller_br_id, ef.status_seit, \
           ef.disponiert_at, ef.disponiert_von, \
           ef.beendet_at, ef.beendet_von, ef.beendet_als, \
           (ef.entlassung_vorzustand IS NOT NULL) AS hat_entlassung_vorzustand, \
           f.funkrufname AS live_funkrufname, f.kennzeichen AS live_kennzeichen, \
           f.fahrzeugtyp AS live_fahrzeugtyp, f.opta AS live_opta, \
           f.traegerorganisation AS live_traegerorganisation, f.dienststatus AS live_dienststatus, \
           f.staerke_fuehrer AS soll_fuehrer, f.staerke_unterfuehrer AS soll_unterfuehrer, \
           f.staerke_mannschaft AS soll_mannschaft, \
           s.label AS status_label, s.kategorie AS status_kategorie, s.farbe AS status_farbe, \
           EXISTS(SELECT 1 FROM demo_herkunft dh \
                  WHERE dh.tabelle = 'fahrzeug' AND dh.datensatz_id = ef.fahrzeug_id) AS ist_demo \
    FROM einsatz_fahrzeug ef \
    LEFT JOIN fahrzeug f ON f.id = ef.fahrzeug_id \
    LEFT JOIN fahrzeug_status s ON s.id = ef.status_id";

#[derive(sqlx::FromRow)]
struct Row {
    id: i64,
    einsatz_id: i64,
    fahrzeug_id: Option<i64>,
    einheit_id: Option<i64>,
    status_id: Option<i64>,
    snap_funkrufname: String,
    snap_kennzeichen: Option<String>,
    snap_fahrzeugtyp: Option<String>,
    snap_opta: Option<String>,
    snap_traegerorganisation: Option<String>,
    bemerkung: Option<String>,
    lat: Option<f64>,
    lon: Option<f64>,
    position_aktualisiert_at: Option<String>,
    position_quelle: Option<String>,
    ortung_gekoppelt: bool,
    tz_fachaufgabe: Option<String>,
    tz_organisation: Option<String>,
    aktueller_br_id: Option<i64>,
    status_seit: Option<String>,
    disponiert_at: String,
    disponiert_von: Option<i64>,
    beendet_at: Option<String>,
    beendet_von: Option<i64>,
    beendet_als: Option<String>,
    hat_entlassung_vorzustand: bool,
    live_funkrufname: Option<String>,
    live_kennzeichen: Option<String>,
    live_fahrzeugtyp: Option<String>,
    live_opta: Option<String>,
    live_traegerorganisation: Option<String>,
    live_dienststatus: Option<String>,
    soll_fuehrer: Option<i64>,
    soll_unterfuehrer: Option<i64>,
    soll_mannschaft: Option<i64>,
    status_label: Option<String>,
    status_kategorie: Option<StatusKategorie>,
    status_farbe: Option<String>,
    /// LFH-733: Demo-Marke des Stamm-Datensatzes (D2), bei Ad-hoc ohne Treffer und damit `false`.
    ist_demo: bool,
}

/// Auflösungsregel: Live-Felder nur mit Stamm-Bezug, aktivem Einsatz UND Fahrzeug in Dienst,
/// sonst Snapshot.
fn zu_anzeige(row: Row, einsatz_aktiv: bool) -> EinsatzFahrzeugAnzeige {
    let live = row.fahrzeug_id.is_some()
        && einsatz_aktiv
        && row.live_dienststatus.as_deref() == Some(DIENSTSTATUS_IN_DIENST);

    let (funkrufname, kennzeichen, fahrzeugtyp, opta, traeger) = if live {
        (
            row.live_funkrufname
                .clone()
                .unwrap_or_else(|| row.snap_funkrufname.clone()),
            row.live_kennzeichen,
            row.live_fahrzeugtyp,
            row.live_opta,
            row.live_traegerorganisation,
        )
    } else {
        (
            row.snap_funkrufname,
            row.snap_kennzeichen,
            row.snap_fahrzeugtyp,
            row.snap_opta,
            row.snap_traegerorganisation,
        )
    };

    EinsatzFahrzeugAnzeige {
        id: row.id,
        einsatz_id: row.einsatz_id,
        fahrzeug_id: row.fahrzeug_id,
        einheit_id: row.einheit_id,
        ist_adhoc: row.fahrzeug_id.is_none(),
        ausser_dienst: row.fahrzeug_id.is_some()
            && row.live_dienststatus.as_deref() == Some(DIENSTSTATUS_AUSSER_DIENST),
        funkrufname,
        kennzeichen,
        fahrzeugtyp,
        opta,
        traegerorganisation: traeger,
        status_id: row.status_id,
        status_label: row.status_label,
        status_kategorie: row.status_kategorie,
        status_farbe: row.status_farbe,
        status_seit: row.status_seit,
        bemerkung: row.bemerkung,
        lat: row.lat,
        lon: row.lon,
        position_aktualisiert_at: row.position_aktualisiert_at,
        position_quelle: row.position_quelle,
        ortung_gekoppelt: row.ortung_gekoppelt,
        tz_fachaufgabe: row.tz_fachaufgabe,
        tz_organisation: row.tz_organisation,
        aktueller_br_id: row.aktueller_br_id,
        // Soll-Besatzung aus dem Stamm-Join: nur eine vollständige Soll-Stärke ergibt `Some`;
        // Ad-hoc-Fahrzeuge liefern `None`.
        soll_besatzung: match (row.soll_fuehrer, row.soll_unterfuehrer, row.soll_mannschaft) {
            (Some(f), Some(u), Some(m)) => Some(Staerke::neu(f as u16, u as u16, m as u16)),
            _ => None,
        },
        disponiert_at: row.disponiert_at,
        disponiert_von: row.disponiert_von,
        ist_demo: row.ist_demo,
        ruecknahme_bis: crate::entlassung::ruecknahme_bis(
            row.hat_entlassung_vorzustand,
            row.beendet_at.as_deref(),
            row.beendet_als.as_deref(),
        ),
        beendet_at: row.beendet_at,
        beendet_von: row.beendet_von,
        beendet_als: row.beendet_als,
    }
}

/// Daten für ein Ad-hoc-externes Fahrzeug (kein Stamm-Bezug); bereits getrimmt.
#[derive(Debug)]
pub struct AdhocDaten<'a> {
    pub funkrufname: &'a str,
    pub fahrzeugtyp: Option<&'a str>,
    pub kennzeichen: Option<&'a str>,
    pub opta: Option<&'a str>,
    pub traegerorganisation: Option<&'a str>,
}

/// Aktive Fahrzeuge eines Einsatzes (aufgelöst), sortiert nach Dispo-Zeit. Entlassene und
/// stornierte fehlen (LLH-1079, Spec `kraefte-entlassung`).
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
    einsatz_aktiv: bool,
) -> Result<Vec<EinsatzFahrzeugAnzeige>, AppError> {
    let rows = sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_AUFGELOEST} WHERE ef.einsatz_id = ? AND ef.beendet_at IS NULL \
         ORDER BY ef.disponiert_at, ef.id"
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| zu_anzeige(r, einsatz_aktiv))
        .collect())
}

/// Entlassene Fahrzeuge eines Einsatzes (aufgelöst), zuletzt entlassene zuerst — der Nachweis
/// hinter `GET …/vehicles?entlassene=1` (LLH-1079). Stornierte erscheinen nie.
pub async fn list_entlassene(
    pool: &SqlitePool,
    einsatz_id: i64,
    einsatz_aktiv: bool,
) -> Result<Vec<EinsatzFahrzeugAnzeige>, AppError> {
    let rows = sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_AUFGELOEST} WHERE ef.einsatz_id = ? AND ef.beendet_als = 'entlassen' \
         ORDER BY ef.beendet_at DESC, ef.id DESC"
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| zu_anzeige(r, einsatz_aktiv))
        .collect())
}

/// Lädt eine Dispositionszeile (aufgelöst); `NotFound`, falls nicht zum Einsatz.
pub async fn load_anzeige(
    pool: &SqlitePool,
    einsatz_id: i64,
    ef_id: i64,
    einsatz_aktiv: bool,
) -> Result<EinsatzFahrzeugAnzeige, AppError> {
    let row = sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_AUFGELOEST} WHERE ef.id = ? AND ef.einsatz_id = ?"
    )))
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(zu_anzeige(row, einsatz_aktiv))
}

/// Wie [`load_anzeige`], auf einer offenen Verbindung (Reload in der Transaktion beim atomaren
/// Disponieren/Aktualisieren).
pub async fn load_anzeige_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ef_id: i64,
    einsatz_aktiv: bool,
) -> Result<EinsatzFahrzeugAnzeige, AppError> {
    let row = sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_AUFGELOEST} WHERE ef.id = ? AND ef.einsatz_id = ?"
    )))
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(zu_anzeige(row, einsatz_aktiv))
}

/// Eine Disposition eines Stamm-Fahrzeugs in einem aktiven Einsatz (LLH-1290): wer nach einer
/// Änderung im Stamm Bescheid bekommt. `im_raum`: das Fahrzeug oder seine Einheit steht in einem
/// Bereitstellungsraum, oder das Fahrzeug steht im Verlauf eines Raums.
#[derive(Debug, PartialEq, Eq, sqlx::FromRow)]
pub struct AktiveDisposition {
    pub einsatz_id: i64,
    pub ef_id: i64,
    pub einheit_id: Option<i64>,
    pub im_raum: bool,
}

/// Alle Dispositionen des Stamm-Fahrzeugs `fahrzeug_id` von `org_id` in aktiven Einsätzen, auch
/// entlassene: deren Name folgt in der Liste der Entlassenen ebenfalls dem Stamm
/// ([`zu_anzeige`]). Abgeschlossene Einsätze zeigen den Snapshot und bleiben außen vor.
pub async fn aktive_dispositionen(
    pool: &SqlitePool,
    org_id: i64,
    fahrzeug_id: i64,
) -> Result<Vec<AktiveDisposition>, AppError> {
    Ok(sqlx::query_as::<_, AktiveDisposition>(
        "SELECT ef.einsatz_id, ef.id AS ef_id, ef.einheit_id, \
                (ef.aktueller_br_id IS NOT NULL OR ee.aktueller_br_id IS NOT NULL \
                 OR EXISTS(SELECT 1 FROM br_belegung b \
                           WHERE b.objekt_typ = 'fahrzeug' AND b.objekt_id = ef.id)) AS im_raum \
         FROM einsatz_fahrzeug ef \
         JOIN einsatz ez ON ez.id = ef.einsatz_id \
         LEFT JOIN einsatz_einheit ee ON ee.id = ef.einheit_id \
         WHERE ef.fahrzeug_id = ? AND ez.org_id = ? AND ez.status = 'aktiv' \
         ORDER BY ef.einsatz_id, ef.id",
    )
    .bind(fahrzeug_id)
    .bind(org_id)
    .fetch_all(pool)
    .await?)
}

/// Disponiert ein Stamm-Fahrzeug auf einer offenen Verbindung: prüft Org und Dienststatus,
/// friert den Identitäts-Snapshot ein und setzt den ersten `gebunden`-Status. `NotFound` bei
/// fremdem/unbekanntem Fahrzeug, `UnprocessableEntity` bei außer Dienst, `Conflict` bei
/// Doppel-Disposition. Ein entlassenes oder storniertes Fahrzeug wird wieder aufgenommen statt
/// abgelehnt (LLH-1079, design.md D7): `UNIQUE(einsatz_id, fahrzeug_id)` lässt keine zweite
/// Zeile zu.
pub async fn disponiere_stamm_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    fahrzeug_id: i64,
    disponiert_von: i64,
) -> Result<Disponiert, AppError> {
    let bestehend: Option<(i64, Option<String>)> = sqlx::query_as(
        "SELECT id, beendet_at FROM einsatz_fahrzeug WHERE einsatz_id = ? AND fahrzeug_id = ?",
    )
    .bind(einsatz_id)
    .bind(fahrzeug_id)
    .fetch_optional(&mut *conn)
    .await?;
    match bestehend {
        Some((_, None)) => return Err(doppelt_conflict()),
        Some((id, Some(_))) => {
            reaktivieren_tx(conn, einsatz_id, org_id, id, disponiert_von).await?;
            return Ok(Disponiert {
                id,
                reaktiviert: true,
            });
        }
        None => {}
    }
    let (funkrufname, kennzeichen, fahrzeugtyp, opta, traeger) =
        stamm_snapshot_tx(conn, org_id, fahrzeug_id).await?;
    let status_id =
        status_repo::erster_der_kategorie_tx(&mut *conn, org_id, KATEGORIE_GEBUNDEN).await?;

    let ergebnis = sqlx::query_scalar::<_, i64>(
        "INSERT INTO einsatz_fahrzeug \
            (einsatz_id, fahrzeug_id, status_id, status_seit, snap_funkrufname, \
             snap_kennzeichen, snap_fahrzeugtyp, snap_opta, snap_traegerorganisation, \
             disponiert_von) \
         VALUES (?1, ?2, ?3, CASE WHEN ?3 IS NULL THEN NULL ELSE datetime('now') END, \
                 ?4, ?5, ?6, ?7, ?8, ?9) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(fahrzeug_id)
    .bind(status_id)
    .bind(&funkrufname)
    .bind(&kennzeichen)
    .bind(&fahrzeugtyp)
    .bind(&opta)
    .bind(&traeger)
    .bind(disponiert_von)
    .fetch_one(&mut *conn)
    .await;

    match ergebnis {
        Ok(id) => Ok(Disponiert {
            id,
            reaktiviert: false,
        }),
        Err(sqlx::Error::Database(db)) if db.is_unique_violation() => Err(doppelt_conflict()),
        Err(e) => Err(e.into()),
    }
}

fn doppelt_conflict() -> AppError {
    AppError::Conflict("Fahrzeug ist bereits in diesem Einsatz disponiert".into())
}

/// Identitäts-Snapshot eines Stamm-Fahrzeugs: Funkrufname, Kennzeichen, Typ, OPTA, Träger.
type Snapshot = (
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

/// Snapshot eines Stamm-Fahrzeugs der Org; `NotFound` bei fremdem/unbekanntem,
/// `UnprocessableEntity` bei außer Dienst.
async fn stamm_snapshot_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    fahrzeug_id: i64,
) -> Result<Snapshot, AppError> {
    let (funkrufname, kennzeichen, fahrzeugtyp, opta, traeger, dienststatus) = sqlx::query_as::<
        _,
        (
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
            String,
        ),
    >(
        "SELECT funkrufname, kennzeichen, fahrzeugtyp, opta, traegerorganisation, \
                    dienststatus \
             FROM fahrzeug WHERE id = ? AND org_id = ?",
    )
    .bind(fahrzeug_id)
    .bind(org_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    if dienststatus != DIENSTSTATUS_IN_DIENST {
        // Ein Zustand, also 422 wie bei der Person (`src/AGENTS.md`, Statuscode-Konvention; bis
        // LLH-1100 war es 400).
        return Err(AppError::UnprocessableEntity(
            "Fahrzeug ist außer Dienst und kann nicht disponiert werden".into(),
        ));
    }
    Ok((funkrufname, kennzeichen, fahrzeugtyp, opta, traeger))
}

/// Pool-Wrapper ohne eigene Transaktion; liefert die `ef_id`.
pub async fn disponiere_stamm(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    fahrzeug_id: i64,
    disponiert_von: i64,
) -> Result<i64, AppError> {
    let mut conn = pool.acquire().await?;
    Ok(
        disponiere_stamm_tx(&mut conn, einsatz_id, org_id, fahrzeug_id, disponiert_von)
            .await?
            .id,
    )
}

/// Disponiert ein Ad-hoc-externes Fahrzeug (`fahrzeug_id = NULL`) auf einer offenen
/// Verbindung; `snap_*` sind die eigentlichen Daten. Initialstatus ist der erste `gebunden`.
pub async fn disponiere_adhoc_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    daten: AdhocDaten<'_>,
    disponiert_von: i64,
) -> Result<i64, AppError> {
    let status_id =
        status_repo::erster_der_kategorie_tx(&mut *conn, org_id, KATEGORIE_GEBUNDEN).await?;
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO einsatz_fahrzeug \
            (einsatz_id, fahrzeug_id, status_id, status_seit, snap_funkrufname, \
             snap_kennzeichen, snap_fahrzeugtyp, snap_opta, snap_traegerorganisation, \
             disponiert_von) \
         VALUES (?1, NULL, ?2, CASE WHEN ?2 IS NULL THEN NULL ELSE datetime('now') END, \
                 ?3, ?4, ?5, ?6, ?7, ?8) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(status_id)
    .bind(daten.funkrufname)
    .bind(daten.kennzeichen)
    .bind(daten.fahrzeugtyp)
    .bind(daten.opta)
    .bind(daten.traegerorganisation)
    .bind(disponiert_von)
    .fetch_one(&mut *conn)
    .await?;
    Ok(id)
}

/// Pool-Wrapper: disponiert ein Ad-hoc-Fahrzeug in eigener Transaktion.
pub async fn disponiere_adhoc(
    pool: &SqlitePool,
    einsatz_id: i64,
    org_id: i64,
    daten: AdhocDaten<'_>,
    disponiert_von: i64,
) -> Result<i64, AppError> {
    let mut conn = pool.acquire().await?;
    disponiere_adhoc_tx(&mut conn, einsatz_id, org_id, daten, disponiert_von).await
}

/// Änderung einer Dispositionszeile (Muster `personal::DispositionPatch`, LLH-1067): jedes Feld
/// `None` = unverändert. Tri-State-Felder (`Some(None)` = NULL, `Some(Some(x))` = setzen); getrimmt
/// und begrenzt wird in der Route.
#[derive(Debug, Default, Clone, Copy)]
pub struct FahrzeugPatch<'a> {
    pub status_id: Option<i64>,
    /// Wer den Status setzt; bei einem echten Wechsel in `status_gesetzt_von` (LLH-1781, für die
    /// Rücknahme). `None` lässt die Spalte bei einem Wechsel leer.
    pub gesetzt_von: Option<i64>,
    pub bemerkung: Option<Option<&'a str>>,
    /// Ad-hoc-Angaben (LLH-1073, design.md D1): nur an einer Zeile ohne Stamm-Bezug, sonst 422.
    /// Sie schreiben die `snap_*`-Spalten, die bei einem Ad-hoc-Fahrzeug die Daten sind.
    pub funkrufname: Option<&'a str>,
    pub fahrzeugtyp: Option<Option<&'a str>>,
    pub kennzeichen: Option<Option<&'a str>>,
    pub traegerorganisation: Option<Option<&'a str>>,
    pub opta: Option<Option<&'a str>>,
}

impl FahrzeugPatch<'_> {
    /// Ändert der Patch eine Angabe, die bei einem Stamm-Fahrzeug der Stamm trägt?
    pub fn has_adhoc_angaben(&self) -> bool {
        self.funkrufname.is_some()
            || self.fahrzeugtyp.is_some()
            || self.kennzeichen.is_some()
            || self.traegerorganisation.is_some()
            || self.opta.is_some()
    }
}

/// Der 422 an einem Stamm-Fahrzeug, dessen Angaben über den Einsatz geändert werden sollen
/// (LLH-1073, design.md D1).
pub fn stamm_angaben_error() -> AppError {
    AppError::UnprocessableEntity("Angaben eines Stamm-Fahrzeugs im Stamm pflegen".into())
}

/// Aktualisiert eine Dispositionszeile nach [`FahrzeugPatch`] auf einer offenen Verbindung.
/// `status_id` per COALESCE. `status_seit` springt nur bei einem ECHTEN Wechsel, sonst läse
/// „Seit“ den letzten Klick. `NotFound`, falls die Zeile nicht zum Einsatz gehört, `Conflict` an
/// einem beendeten Fahrzeug (LLH-1079), `UnprocessableEntity` bei Ad-hoc-Angaben an einem
/// Stamm-Fahrzeug, `Veraltet` (409), wenn eine Spalte aus `erwartet` inzwischen einen anderen Wert
/// trägt (Feld-CAS, LLH-1945); jede Ablehnung schreibt nichts, auch keinen Status.
pub async fn update_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ef_id: i64,
    patch: FahrzeugPatch<'_>,
    erwartet: &crate::feld_cas::ExpectedValues<'_>,
) -> Result<(), AppError> {
    // Ein entlassenes oder storniertes Fahrzeug bekommt keinen Status mehr (409, LLH-1079).
    require_aktiv_tx(conn, einsatz_id, ef_id).await?;
    if patch.has_adhoc_angaben() {
        // „Stamm“ wird in der Transaktion am Stammbezug geprüft, nicht am Client (design.md D1).
        let fahrzeug_id: Option<i64> = sqlx::query_scalar(
            "SELECT fahrzeug_id FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?",
        )
        .bind(ef_id)
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
        if fahrzeug_id.is_some() {
            return Err(stamm_angaben_error());
        }
    }
    // Feld-CAS (LLH-1945): nach 404, 409 (beendet) und 422 (Stamm-Fahrzeug), vor dem Schreiben.
    crate::feld_cas::check_zeile_tx(conn, "einsatz_fahrzeug", einsatz_id, ef_id, erwartet).await?;
    // Ungezählte Bindungen mit Merkern statt `?1..?n`: ein neues Feld verschiebt keine Bindung
    // still (Muster LLH-1067). Die `snap_*`-Spalten schreibt das UPDATE nur ohne Stammbezug, auch
    // wenn eine Route die Prüfung oben vergäße.
    let resultat = sqlx::query(
        "UPDATE einsatz_fahrzeug \
         SET status_seit = CASE WHEN ? IS NOT NULL AND ? IS NOT status_id \
                                THEN datetime('now') ELSE status_seit END, \
             status_gesetzt_von = CASE WHEN ? IS NOT NULL AND ? IS NOT status_id \
                                       THEN ? ELSE status_gesetzt_von END, \
             status_vorher_id = CASE WHEN ? IS NOT NULL AND ? IS NOT status_id \
                                     THEN status_id ELSE status_vorher_id END, \
             status_vorher_seit = CASE WHEN ? IS NOT NULL AND ? IS NOT status_id \
                                       THEN status_seit ELSE status_vorher_seit END, \
             status_ereignis_id = CASE WHEN ? IS NOT NULL AND ? IS NOT status_id \
                                       THEN NULL ELSE status_ereignis_id END, \
             status_id = COALESCE(?, status_id), \
             bemerkung = CASE WHEN ? THEN ? ELSE bemerkung END, \
             snap_funkrufname = CASE WHEN fahrzeug_id IS NULL \
                                     THEN COALESCE(?, snap_funkrufname) \
                                     ELSE snap_funkrufname END, \
             snap_fahrzeugtyp = CASE WHEN ? AND fahrzeug_id IS NULL THEN ? \
                                     ELSE snap_fahrzeugtyp END, \
             snap_kennzeichen = CASE WHEN ? AND fahrzeug_id IS NULL THEN ? \
                                     ELSE snap_kennzeichen END, \
             snap_traegerorganisation = CASE WHEN ? AND fahrzeug_id IS NULL THEN ? \
                                             ELSE snap_traegerorganisation END, \
             snap_opta = CASE WHEN ? AND fahrzeug_id IS NULL THEN ? ELSE snap_opta END \
         WHERE id = ? AND einsatz_id = ?",
    )
    .bind(patch.status_id)
    .bind(patch.status_id)
    // status_gesetzt_von
    .bind(patch.status_id)
    .bind(patch.status_id)
    .bind(patch.gesetzt_von)
    // status_vorher_id, status_vorher_seit, status_ereignis_id
    .bind(patch.status_id)
    .bind(patch.status_id)
    .bind(patch.status_id)
    .bind(patch.status_id)
    .bind(patch.status_id)
    .bind(patch.status_id)
    // status_id
    .bind(patch.status_id)
    .bind(patch.bemerkung.is_some())
    .bind(patch.bemerkung.flatten())
    .bind(patch.funkrufname)
    .bind(patch.fahrzeugtyp.is_some())
    .bind(patch.fahrzeugtyp.flatten())
    .bind(patch.kennzeichen.is_some())
    .bind(patch.kennzeichen.flatten())
    .bind(patch.traegerorganisation.is_some())
    .bind(patch.traegerorganisation.flatten())
    .bind(patch.opta.is_some())
    .bind(patch.opta.flatten())
    .bind(ef_id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    if resultat.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Pool-Hülle um [`update_tx`] ohne eigene Transaktion.
pub async fn update(
    pool: &SqlitePool,
    einsatz_id: i64,
    ef_id: i64,
    patch: FahrzeugPatch<'_>,
) -> Result<(), AppError> {
    let mut conn = pool.acquire().await?;
    update_tx(
        &mut conn,
        einsatz_id,
        ef_id,
        patch,
        &crate::feld_cas::ExpectedValues::new(),
    )
    .await
}

/// Geo-/Symbol-Felder einer Disposition. `Some(None)` = NULL, `None` = unverändert.
#[derive(Debug, Default)]
pub struct PositionPatch<'a> {
    pub lat: Option<Option<f64>>,
    pub lon: Option<Option<f64>>,
    pub tz_fachaufgabe: Option<Option<&'a str>>,
    pub tz_organisation: Option<Option<&'a str>>,
}

/// Setzt/ändert/löscht Position und Symbol-Felder und liefert die aufgelöste Anzeige
/// (`einsatz_aktiv` steuert Live/Snapshot). `NotFound`, falls die Zeile nicht zum Einsatz
/// gehört.
pub async fn update_position(
    pool: &SqlitePool,
    einsatz_id: i64,
    ef_id: i64,
    daten: PositionPatch<'_>,
    einsatz_aktiv: bool,
    erwartet: &crate::feld_cas::ExpectedValues<'_>,
) -> Result<EinsatzFahrzeugAnzeige, AppError> {
    // Ein beendetes Fahrzeug steht auf keiner Karte mehr (409, LLH-1079).
    require_aktiv_tx(&mut *pool.acquire().await?, einsatz_id, ef_id).await?;
    // Feld-CAS (LLH-1945): je Altwert `AND <spalte> IS ?` an demselben UPDATE.
    let sql = format!(
        "UPDATE einsatz_fahrzeug SET \
            lat = CASE WHEN ?1 THEN ?2 ELSE lat END, \
            lon = CASE WHEN ?3 THEN ?4 ELSE lon END, \
            tz_fachaufgabe  = CASE WHEN ?5 THEN ?6 ELSE tz_fachaufgabe END, \
            tz_organisation = CASE WHEN ?7 THEN ?8 ELSE tz_organisation END, \
            position_quelle = CASE WHEN ?1 OR ?3 THEN 'manuell' ELSE position_quelle END, \
            position_aktualisiert_at = CASE WHEN ?1 OR ?3 THEN \
                (CASE WHEN (CASE WHEN ?1 THEN ?2 ELSE lat END) IS NULL THEN NULL ELSE ?11 END) \
                ELSE position_aktualisiert_at END \
         WHERE id = ?9 AND einsatz_id = ?10{}",
        erwartet.sql_suffix(12)
    );
    let q = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(daten.lat.is_some())
        .bind(daten.lat.flatten())
        .bind(daten.lon.is_some())
        .bind(daten.lon.flatten())
        .bind(daten.tz_fachaufgabe.is_some())
        .bind(daten.tz_fachaufgabe.flatten())
        .bind(daten.tz_organisation.is_some())
        .bind(daten.tz_organisation.flatten())
        .bind(ef_id)
        .bind(einsatz_id)
        .bind(crate::zeit::jetzt());
    let betroffen = erwartet.bind_all(q).execute(pool).await?.rows_affected();
    if betroffen == 0 {
        return Err(crate::feld_cas::ohne_treffer(
            pool,
            "einsatz_fahrzeug",
            einsatz_id,
            ef_id,
            erwartet,
        )
        .await);
    }
    let row = sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(format!(
        "{SELECT_AUFGELOEST} WHERE ef.id = ? AND ef.einsatz_id = ?"
    )))
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_one(pool)
    .await?;
    Ok(zu_anzeige(row, einsatz_aktiv))
}

// ── Lebenszustand (LLH-1079 Teil II, Spec `kraefte-entlassung`) ──────────────────────────

/// Jeder Schreibweg an einem Fahrzeug fragt zuerst hier (design.md D6): `NotFound`, wenn die
/// Zeile nicht zum Einsatz gehört, `Conflict` (Lebenszyklus, `src/AGENTS.md`), wenn es entlassen
/// oder storniert ist. Nur das erneute Disponieren schreibt an einem beendeten Fahrzeug.
pub async fn require_aktiv_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ef_id: i64,
) -> Result<(), AppError> {
    let ende: Option<Option<String>> = sqlx::query_scalar(
        "SELECT beendet_als FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    match ende.ok_or(AppError::NotFound)? {
        None => Ok(()),
        Some(als) => Err(beendet_conflict(&als)),
    }
}

/// Der 409 an einem beendeten Fahrzeug (Lebenszyklus), je Endzustand.
pub fn beendet_conflict(beendet_als: &str) -> AppError {
    AppError::Conflict(match beendet_als {
        "storniert" => "Das Fahrzeug ist storniert; erst erneut disponieren".into(),
        _ => "Das Fahrzeug ist aus dem Einsatz entlassen; erst erneut disponieren".into(),
    })
}

/// Wie [`require_aktiv_tx`] für Schreibwege anderer Module, die die Zugehörigkeit zum Einsatz
/// selbst prüfen (mit eigenem Statuscode): ein unbekanntes Fahrzeug ist hier kein Fehler, ein
/// beendetes der 409 aus [`beendet_conflict`] (design.md D6).
pub async fn require_nicht_beendet(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    ef_id: i64,
) -> Result<(), AppError> {
    let ende: Option<Option<String>> = sqlx::query_scalar(
        "SELECT beendet_als FROM einsatz_fahrzeug \
         WHERE id = ? AND einsatz_id = ? AND beendet_at IS NOT NULL",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_optional(executor)
    .await?;
    match ende.flatten() {
        None => Ok(()),
        Some(als) => Err(beendet_conflict(&als)),
    }
}

/// Fahrzeug eines Eigentransports (LLH-1332, design.md D2): Funkrufname für die Momentaufnahme
/// und die Lebenszeit der Disposition, gegen die der Verbleib-Handler die Erfassungszeit prüft.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct TransportFahrzeug {
    pub funkrufname: String,
    pub disponiert_at: String,
    pub beendet_at: Option<String>,
    pub beendet_als: Option<String>,
}

impl TransportFahrzeug {
    /// Bestand die Disposition zur Erfassungszeit? Stornierte gelten als nie disponiert; eine
    /// entlassene nur bis zu ihrer Entlassung. Beide Zeiten im kanonischen Format.
    pub fn bestand_zu(&self, zeitpunkt_at: &str) -> bool {
        if self.beendet_als.as_deref() == Some(BeendetAls::Storniert.as_str()) {
            return false;
        }
        self.disponiert_at.as_str() <= zeitpunkt_at
            && self
                .beendet_at
                .as_deref()
                .is_none_or(|ende| zeitpunkt_at < ende)
    }
}

/// Lädt eine Disposition dieses Einsatzes für einen Eigentransport; `None` bei fremder oder
/// unbekannter Kennung. Liest auch beendete Zeilen: eine vorgemerkte Übergabe kommt womöglich
/// nach der Entlassung des Fahrzeugs an.
pub async fn transport_fahrzeug(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    ef_id: i64,
) -> Result<Option<TransportFahrzeug>, AppError> {
    Ok(sqlx::query_as::<_, TransportFahrzeug>(
        "SELECT COALESCE(f.funkrufname, ef.snap_funkrufname) AS funkrufname, ef.disponiert_at, \
                ef.beendet_at, ef.beendet_als \
         FROM einsatz_fahrzeug ef LEFT JOIN fahrzeug f ON f.id = ef.fahrzeug_id \
         WHERE ef.id = ? AND ef.einsatz_id = ?",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_optional(executor)
    .await?)
}

/// Was das Entlassen eines Fahrzeugs über die Zeile hinaus berührt hat; der Aufrufer meldet es
/// nach dem Commit und nennt die Einheit im ETB-Text.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Entlassen {
    /// Einheit, der das Fahrzeug angehörte (ID für das Ereignis, Name nur für den ETB-Text,
    /// design.md D4).
    pub einheit: Option<(i64, String)>,
    /// Bereitstellungsraum, aus dem das Entlassen den Austritt geschrieben hat.
    pub br_id: Option<i64>,
    /// Besatzung, die frei geworden ist (`einsatz_personal.id`).
    pub besatzung: Vec<i64>,
    /// Trug das Fahrzeug die Führungsstelle?
    pub trug_fuehrungsstelle: bool,
    /// Beladung, die ohne Ort zurückbleibt (`einsatz_material.id`, LLH-1224 D13).
    pub material: Vec<i64>,
    /// Die Ortungs-Kopplung, die das Entlassen getrennt hat (LLH-2091); den ETB-Eintrag
    /// „Ortung getrennt“ schreibt der Aufrufer.
    pub ortung: Option<crate::ortung::kopplung::Kopplung>,
}

impl Entlassen {
    /// Der Vorzustand für die Rücknahme (LLH-1722, design.md D5); `entlassen_at` ist der
    /// Zeitpunkt, den das Entlassen geschrieben hat.
    pub fn vorzustand(&self, entlassen_at: &str) -> crate::fahrzeug::EntlassungVorzustand {
        crate::fahrzeug::EntlassungVorzustand {
            entlassen_at: entlassen_at.to_string(),
            einheit_id: self.einheit.as_ref().map(|(id, _)| *id),
            br_id: self.br_id,
            fuehrungsstelle: self.trug_fuehrungsstelle,
            besatzung: self.besatzung.clone(),
            beladung: self.material.clone(),
            ortung: self
                .ortung
                .as_ref()
                .map(|k| crate::fahrzeug::OrtungVorzustand {
                    zugang_id: k.access_id().to_string(),
                    kennung: k.kennung.clone(),
                    instanz_kopplung_id: match &k.zugang {
                        crate::ortung::kopplung::KopplungZugang::Fern {
                            instanz_kopplung_id,
                            ..
                        } => Some(*instanz_kopplung_id),
                        crate::ortung::kopplung::KopplungZugang::Lokal { .. } => None,
                    },
                    zugang_name: match &k.zugang {
                        crate::ortung::kopplung::KopplungZugang::Fern { .. } => {
                            Some(k.zugang_name.clone())
                        }
                        crate::ortung::kopplung::KopplungZugang::Lokal { .. } => None,
                    },
                }),
        }
    }
}

/// Setzt den Endzustand genau einmal; die Bedingung `beendet_at IS NULL` steht im UPDATE, so
/// trifft ein gleichzeitiger zweiter Versuch keine Zeile mehr (`Conflict`).
pub async fn set_beendet_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ef_id: i64,
    benutzer_id: i64,
    jetzt: &str,
    als: BeendetAls,
) -> Result<(), AppError> {
    // `zuletzt_entlassen_at` überdauert das erneute Disponieren (Storno-Sperre, design.md D3).
    let r = sqlx::query(
        "UPDATE einsatz_fahrzeug SET beendet_at = ?1, beendet_von = ?2, beendet_als = ?3, \
             entlassung_vorzustand = NULL, \
             zuletzt_entlassen_at = CASE WHEN ?3 = 'entlassen' THEN ?1 \
                                         ELSE zuletzt_entlassen_at END \
         WHERE id = ?4 AND einsatz_id = ?5 AND beendet_at IS NULL",
    )
    .bind(jetzt)
    .bind(benutzer_id)
    .bind(als.as_str())
    .bind(ef_id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    if r.rows_affected() == 0 {
        return Err(AppError::Conflict(
            "Das Fahrzeug ist bereits entlassen".into(),
        ));
    }
    Ok(())
}

/// Storniert eine Fehldisposition (design.md D3): die Zeile endet als `storniert` und erscheint
/// in keinem Nachweis. Nur solange das Fahrzeug aktiv ist (sonst `Conflict`), nie entlassen war,
/// seinen Status seit der Disposition behalten hat, ohne Besatzung, Einheit,
/// Bereitstellungsraum, Führungsstelle und Auftrag und höchstens
/// [`crate::entlassung::STORNO_FRIST_MINUTEN`] nach der Disposition; sonst 422 mit dem ersten
/// verletzten Grund als Satz. Ein Fahrzeug trägt keine eigene Zeitachse, es gibt nichts zu
/// streichen. Eine Ortungs-Kopplung endet mit (LLH-2091) und kommt als Ergebnis zurück; den
/// ETB-Eintrag „Ortung getrennt“ schreibt der Aufrufer.
pub async fn stornieren_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ef_id: i64,
    benutzer_id: i64,
    jetzt: &str,
) -> Result<Option<crate::ortung::kopplung::Kopplung>, AppError> {
    require_aktiv_tx(conn, einsatz_id, ef_id).await?;
    if let Some(grund) = find_storno_hindernis_tx(conn, einsatz_id, ef_id, jetzt).await? {
        return Err(AppError::UnprocessableEntity(grund));
    }
    set_beendet_tx(
        conn,
        einsatz_id,
        ef_id,
        benutzer_id,
        jetzt,
        BeendetAls::Storniert,
    )
    .await?;
    crate::ortung::kopplung::delete_kopplung_tx(conn, einsatz_id, ef_id).await
}

/// Der erste Grund, der den Storno eines Fahrzeugs verbietet (design.md D3), oder `None`.
pub async fn find_storno_hindernis_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    ef_id: i64,
    jetzt: &str,
) -> Result<Option<String>, AppError> {
    let (disponiert_at, status_id, status_seit, einheit, br, entlassen_at, org_id): (
        String,
        Option<i64>,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<String>,
        i64,
    ) = sqlx::query_as(
        "SELECT ef.disponiert_at, ef.status_id, ef.status_seit, ef.einheit_id, \
                ef.aktueller_br_id, ef.zuletzt_entlassen_at, e.org_id \
         FROM einsatz_fahrzeug ef JOIN einsatz e ON e.id = ef.einsatz_id \
         WHERE ef.id = ? AND ef.einsatz_id = ?",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    // Wer einmal entlassen war, war im Einsatz: das erneute Disponieren setzt die Frist nicht
    // zurück.
    if entlassen_at.is_some() {
        return Ok(Some(
            "Das Fahrzeug war schon einmal aus dem Einsatz entlassen; \
             das Fahrzeug lässt sich entlassen"
                .into(),
        ));
    }
    // Disponieren setzt den ersten `gebunden`-Status und `status_seit` = `disponiert_at` in
    // derselben Anweisung; jeder echte Statuswechsel danach ändert den Status oder rückt
    // `status_seit` weiter (sekundengenau, deshalb beides).
    let initial =
        status_repo::erster_der_kategorie_tx(&mut *conn, org_id, KATEGORIE_GEBUNDEN).await?;
    if status_id != initial || status_seit.is_some_and(|s| s != disponiert_at) {
        return Ok(Some(
            "Der Status des Fahrzeugs hat sich seit der Disposition geändert; \
             das Fahrzeug lässt sich entlassen"
                .into(),
        ));
    }
    let hat_besatzung: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM einsatz_personal \
                       WHERE fahrzeug_id = ?1 AND einsatz_id = ?2 AND beendet_at IS NULL)",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    let hat_beladung: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM einsatz_material \
                       WHERE einsatz_fahrzeug_id = ?1 AND einsatz_id = ?2 AND beendet_at IS NULL)",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    let bindung = if hat_besatzung {
        Some("Das Fahrzeug hat eine Besatzung")
    } else if hat_beladung {
        // LLH-1224 D13: wie die Besatzung; die Beladung löst erst das Entlassen.
        Some("Das Fahrzeug hat Material geladen")
    } else if einheit.is_some() {
        Some("Das Fahrzeug gehört einer Einheit an")
    } else if br.is_some() {
        Some("Das Fahrzeug steht in einem Bereitstellungsraum")
    } else {
        None
    };
    if let Some(b) = bindung {
        return Ok(Some(format!("{b}; erst lösen oder das Fahrzeug entlassen")));
    }
    // Spuren außerhalb der eigenen Zeile, in fester Reihenfolge.
    const SPUREN: [(&str, &str); 3] = [
        (
            "SELECT EXISTS(SELECT 1 FROM br_belegung \
                           WHERE objekt_typ = 'fahrzeug' AND objekt_id = ?1 AND einsatz_id = ?2)",
            "Das Fahrzeug war in einem Bereitstellungsraum",
        ),
        (
            "SELECT EXISTS(SELECT 1 FROM einsatz_fuehrungsstelle_fahrzeug \
                           WHERE einsatz_fahrzeug_id = ?1 AND einsatz_id = ?2)",
            "Das Fahrzeug trägt die Führungsstelle",
        ),
        (
            "SELECT EXISTS(SELECT 1 FROM auftrag_empfaenger ae JOIN auftrag a ON a.id = ae.auftrag_id \
                           WHERE ae.fahrzeug_id = ?1 AND a.einsatz_id = ?2)",
            "Das Fahrzeug ist Empfänger eines Auftrags",
        ),
    ];
    for (sql, grund) in SPUREN {
        let hat: bool = sqlx::query_scalar(sql)
            .bind(ef_id)
            .bind(einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
        if hat {
            return Ok(Some(format!("{grund}; das Fahrzeug lässt sich entlassen")));
        }
    }
    if !crate::entlassung::is_in_storno_frist(&disponiert_at, jetzt) {
        return Ok(Some(crate::entlassung::storno_frist_text()));
    }
    Ok(None)
}

/// Nimmt ein entlassenes oder storniertes Fahrzeug wieder auf (design.md D7): Endzustand weg,
/// Initialstatus und Dispositionszeit neu. Ein Stamm-Fahrzeug muss in Dienst sein, sein Snapshot
/// wird erneuert. `NotFound` bei fremder Zeile, `Conflict` bei einer aktiven.
pub async fn reaktivieren_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    org_id: i64,
    ef_id: i64,
    benutzer_id: i64,
) -> Result<(), AppError> {
    let zeile: Option<(Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT fahrzeug_id, beendet_at FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let (fahrzeug_id, beendet_at) = zeile.ok_or(AppError::NotFound)?;
    if beendet_at.is_none() {
        return Err(doppelt_conflict());
    }
    if let Some(fid) = fahrzeug_id {
        let (funkrufname, kennzeichen, fahrzeugtyp, opta, traeger) =
            stamm_snapshot_tx(conn, org_id, fid).await?;
        sqlx::query(
            "UPDATE einsatz_fahrzeug SET snap_funkrufname = ?, snap_kennzeichen = ?, \
                 snap_fahrzeugtyp = ?, snap_opta = ?, snap_traegerorganisation = ? WHERE id = ?",
        )
        .bind(&funkrufname)
        .bind(&kennzeichen)
        .bind(&fahrzeugtyp)
        .bind(&opta)
        .bind(&traeger)
        .bind(ef_id)
        .execute(&mut *conn)
        .await?;
    }
    let status_id =
        status_repo::erster_der_kategorie_tx(&mut *conn, org_id, KATEGORIE_GEBUNDEN).await?;
    // `status_seit` und `disponiert_at` in derselben Anweisung: daran erkennt der Storno einen
    // unveränderten Status (design.md D3).
    sqlx::query(
        "UPDATE einsatz_fahrzeug SET beendet_at = NULL, beendet_von = NULL, beendet_als = NULL, \
             entlassung_vorzustand = NULL, status_id = ?1, \
             status_seit = CASE WHEN ?1 IS NULL THEN NULL ELSE datetime('now') END, \
             disponiert_at = datetime('now'), disponiert_von = ?2 \
         WHERE id = ?3 AND einsatz_id = ?4",
    )
    .bind(status_id)
    .bind(benutzer_id)
    .bind(ef_id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

// ── Rücknahme der Entlassung (LLH-1722, Spec `kraefte-entlassung`) ─────────────────────────

/// Welche Module die Person beschreiben darf, in die die Rücknahme zurückbindet (D5). Ein Teil
/// ohne Recht bleibt aus und wird genannt.
#[derive(Debug, Clone, Copy)]
pub struct RuecknahmeRechte {
    pub einheiten: bool,
    pub material: bool,
    pub bereitstellungsraeume: bool,
}

/// Was die Rücknahme zurückgebunden hat (für die Live-Meldungen) und was sie ausgelassen hat.
#[derive(Debug, Clone, Default)]
pub struct Ruecknahme {
    pub einheit_id: Option<i64>,
    pub br_id: Option<i64>,
    pub fuehrungsstelle: bool,
    pub besatzung: Vec<i64>,
    pub beladung: Vec<i64>,
    /// Die wiederhergestellte Ortungs-Kopplung (LLH-2091); den ETB-Eintrag schreibt der Aufrufer.
    pub ortung: Option<crate::ortung::kopplung::Kopplung>,
    pub ausgelassen: Vec<crate::fahrzeug::RuecknahmeAusgelassen>,
}
