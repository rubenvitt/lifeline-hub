//! Persistenz der Lage-Snapshots. `daten` liegt als JSON-String in einer `TEXT`-Spalte; die
//! Liste selektiert `daten` wegen der Größe nicht. `erzeuge` sammelt das volle Lagebild über den
//! Pool ein.

use crate::error::AppError;
use serde::Deserialize;
use serde_json::Value;
use sqlx::SqlitePool;

use super::{LageSnapshotAnzeige, LageSnapshotDokument};

/// POST-Body: manuelle Snapshot-Auslösung mit optionaler Bezeichnung/Notiz.
#[derive(Debug, Deserialize)]
pub struct NeuerLageSnapshot {
    pub bezeichnung: Option<String>,
    pub notiz: Option<String>,
}

/// PATCH-Body — nur Metadaten. `daten`/`stand_at`/`erstellt_*` sind nicht enthalten, die
/// Unveränderlichkeit ist typseitig erzwungen. Tri-State: absent = unverändert, `null` =
/// löschen, Wert = setzen.
#[derive(Debug, Deserialize)]
pub struct PatchLageSnapshot {
    #[serde(default)]
    pub bezeichnung: Option<Option<String>>,
    #[serde(default)]
    pub notiz: Option<Option<String>>,
}

const SELECT_META: &str = "\
    SELECT id, einsatz_id, bezeichnung, notiz, stand_at, schema_version, erstellt_von, erstellt_at \
    FROM lage_snapshot";

#[derive(sqlx::FromRow)]
struct MetaRow {
    id: i64,
    einsatz_id: i64,
    bezeichnung: Option<String>,
    notiz: Option<String>,
    stand_at: String,
    schema_version: i64,
    erstellt_von: i64,
    erstellt_at: String,
}

impl MetaRow {
    fn zu_anzeige(self) -> LageSnapshotAnzeige {
        LageSnapshotAnzeige {
            id: self.id,
            einsatz_id: self.einsatz_id,
            bezeichnung: self.bezeichnung,
            notiz: self.notiz,
            stand_at: self.stand_at,
            schema_version: self.schema_version,
            erstellt_von: self.erstellt_von,
            erstellt_at: self.erstellt_at,
        }
    }
}

/// Snapshots eines Einsatzes — nur Metadaten, **ohne** `daten`. Neueste zuerst.
pub async fn liste_metadaten(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<LageSnapshotAnzeige>, AppError> {
    let rows = sqlx::query_as::<_, MetaRow>(sqlx::AssertSqlSafe(format!(
        "{SELECT_META} WHERE einsatz_id = ? ORDER BY stand_at DESC, id DESC"
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(MetaRow::zu_anzeige).collect())
}

#[derive(sqlx::FromRow)]
struct DokRow {
    id: i64,
    einsatz_id: i64,
    bezeichnung: Option<String>,
    notiz: Option<String>,
    stand_at: String,
    schema_version: i64,
    erstellt_von: i64,
    erstellt_at: String,
    daten: String,
}

/// Volldokument eines Snapshots (inkl. eingefrorenem `daten`-Lagebild), einsatz-gescopt.
pub async fn lade_dokument(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
) -> Result<Option<LageSnapshotDokument>, AppError> {
    let row = sqlx::query_as::<_, DokRow>(
        "SELECT id, einsatz_id, bezeichnung, notiz, stand_at, schema_version, erstellt_von, \
                erstellt_at, daten \
         FROM lage_snapshot WHERE einsatz_id = ? AND id = ?",
    )
    .bind(einsatz_id)
    .bind(id)
    .fetch_optional(pool)
    .await?;
    let Some(row) = row else { return Ok(None) };
    let daten: Value = serde_json::from_str(&row.daten)
        .map_err(|e| AppError::Internal(format!("lage_snapshot.daten kein gültiges JSON: {e}")))?;
    Ok(Some(LageSnapshotDokument {
        id: row.id,
        einsatz_id: row.einsatz_id,
        bezeichnung: row.bezeichnung,
        notiz: row.notiz,
        stand_at: row.stand_at,
        schema_version: row.schema_version,
        erstellt_von: row.erstellt_von,
        erstellt_at: row.erstellt_at,
        daten,
    }))
}

/// Rohe INSERT-Primitive (genutzt von `erzeuge` und Tests). `daten` wird als JSON-String abgelegt.
#[allow(clippy::too_many_arguments)]
pub async fn insert_roh(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    bezeichnung: Option<&str>,
    notiz: Option<&str>,
    stand_at: &str,
    daten: &Value,
) -> Result<i64, AppError> {
    let id = sqlx::query_scalar::<_, i64>(
        "INSERT INTO lage_snapshot \
             (einsatz_id, bezeichnung, notiz, stand_at, schema_version, daten, erstellt_von) \
         VALUES (?, ?, ?, ?, 1, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(bezeichnung)
    .bind(notiz)
    .bind(stand_at)
    .bind(daten.to_string())
    .bind(benutzer_id)
    .fetch_one(conn)
    .await?;
    Ok(id)
}

/// Snapshot löschen (Dokumenten-Vernichtung). `true`, wenn eine Zeile getroffen wurde.
/// Räumt in derselben Transaktion die eingefrorenen Fremdebenen-Inhalte, auf die kein Stand mehr
/// zeigt (LLH-2130).
pub async fn loesche(pool: &SqlitePool, einsatz_id: i64, id: i64) -> Result<bool, AppError> {
    crate::write_retry!(pool, |conn| {
        let res = sqlx::query("DELETE FROM lage_snapshot WHERE einsatz_id = ? AND id = ?")
            .bind(einsatz_id)
            .bind(id)
            .execute(&mut *conn)
            .await?;
        if res.rows_affected() == 0 {
            return Ok(false);
        }
        super::fremdebene::raeumen(conn, einsatz_id).await?;
        Ok(true)
    })
}

/// Aktualisiert nur die Metadaten (Tri-State). `daten`/`stand_at`/`erstellt_*` bleiben
/// unangetastet — die Unveränderlichkeits-Garantie. Kein gesetztes Feld = No-op.
pub async fn patche_meta(
    pool: &SqlitePool,
    einsatz_id: i64,
    id: i64,
    bezeichnung: Option<Option<&str>>,
    notiz: Option<Option<&str>>,
) -> Result<(), AppError> {
    if let Some(b) = bezeichnung {
        sqlx::query("UPDATE lage_snapshot SET bezeichnung = ? WHERE einsatz_id = ? AND id = ?")
            .bind(b)
            .bind(einsatz_id)
            .bind(id)
            .execute(pool)
            .await?;
    }
    if let Some(n) = notiz {
        sqlx::query("UPDATE lage_snapshot SET notiz = ? WHERE einsatz_id = ? AND id = ?")
            .bind(n)
            .bind(einsatz_id)
            .bind(id)
            .execute(pool)
            .await?;
    }
    Ok(())
}

/// Eingefrorenes Lagebild (`schema_version = 1`). Jedes Feld ist die rohe `*Anzeige`-DTO-Liste
/// der jeweiligen Lagekarte-Quelle, damit Inspector-Felder erhalten bleiben und das Frontend im
/// Replay dieselben `buildMarker`-Ableiter nutzt.
#[derive(serde::Serialize)]
struct SnapshotDaten {
    version: u32,
    stand_at: String,
    /// Eingefrorener Org-TZ-Default (`organisation.tz_organisation`), Fallback der
    /// Marker-Ableitung; sonst änderte eine Org-Umbenennung den Stand.
    #[serde(skip_serializing_if = "Option::is_none")]
    org_default: Option<String>,
    einsatz: crate::einsatz::EinsatzAnzeige,
    ansichten: Vec<crate::karten_ansicht::KartenAnsichtAnzeige>,
    uhs: Vec<crate::uhs::UhsAnzeige>,
    schaeden: Vec<crate::schaden::SchadenAnzeige>,
    einheiten: Vec<crate::einheit::EinheitAnzeige>,
    fahrzeuge: Vec<crate::fahrzeug::EinsatzFahrzeugAnzeige>,
    fuehrungskraefte: Vec<crate::personal::FuehrungskraftKarte>,
    abschnitte: Vec<crate::einsatzabschnitt::EinsatzabschnittAnzeige>,
    zonen: Vec<crate::lage_zone::LageZoneAnzeige>,
    freie_zeichen: Vec<crate::freies_zeichen::FreiesZeichenAnzeige>,
    /// Enthält `hoechste_warnstufe` je Gebiet (die Zonen-Färbung), ebenfalls eingefroren.
    gefahrengebiete: Vec<crate::gefahr::GefahrengebietAnzeige>,
    lagemeldungen: Vec<crate::meldung::LageMeldungAnzeige>,
    /// Nur Metadaten; die BLOB-Bytes bleiben live (kein 5-MB-Grundriss je Stand). Fällt mit der
    /// Kategorie `anhaenge` (`schwaerzung_registry::JSON_TEILE`): Name nicht ändern, ohne den
    /// Schlüssel dort nachzuziehen.
    bilder: Vec<crate::karte_hintergrundbild::HintergrundbildAnzeige>,
    /// Betreuungsstellen mit Koordinate (Marker im Rückblick); am Modul Betreuung gegatet
    /// (`REDIGIERBARE_MODUL_FELDER`).
    betreuungsstellen: Vec<crate::betreuung::BetreuungsstelleAnzeige>,
    /// Evakuierungsbezirke — beschriften die Bezirksflächen in `zonen`; am Modul Evakuierung
    /// gegatet (LLH-1034).
    evakuierungsbezirke: Vec<crate::betreuung::EvakuierungsbezirkAnzeige>,
    /// Bereitstellungsräume (ohne stornierte) mit Koordinate, Status, Kennzahlen der Belegung und
    /// Einheiten im Raum, wie die Liste des Moduls ohne Gerätefilter (LLH-1107, design.md D10);
    /// am Modul Bereitstellungsräume gegatet (`REDIGIERBARE_MODUL_FELDER`). Ältere Stände tragen
    /// das Feld nicht.
    bereitstellungsraeume: Vec<crate::bereitstellungsraum::BrListenEintrag>,
    /// Offene und vermisste Tiere (ohne stornierte) mit Fundort-Koordinate, schmal ohne Halter,
    /// Kennzeichnung und Notiz (LLH-1123); am Modul Tiere gegatet (`REDIGIERBARE_MODUL_FELDER`).
    /// Ältere Stände tragen das Feld nicht.
    tiere: Vec<crate::tier::TierKarte>,
    /// Fremdebenen mit Inhalt (LLH-2130): Angaben und Hash, der Inhalt liegt in
    /// `karte_fremdebene_stand` (`super::fremdebene`). Ältere Stände tragen das Feld nicht.
    fremdebenen: Vec<super::fremdebene::FremdebeneImStand>,
}

/// Friert das volle Lagebild eines Einsatzes in EIN JSON-Dokument ein.
///
/// Sammelt über den Pool dieselben `*Anzeige`-DTOs, die auch die Lagekarte speisen — bewusst
/// ohne gemeinsame Read-Transaktion; für einen manuell ausgelösten Stand ist das winzige
/// Torn-Read-Fenster akzeptiert. Global abgeleitete Eingaben (`org_default`, Warnstufen der
/// Gebiete) werden mit eingefroren, sonst schriebe ein späterer Config-Wechsel den Stand um.
pub async fn erzeuge(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer_id: i64,
    bezeichnung: Option<&str>,
    notiz: Option<&str>,
) -> Result<LageSnapshotDokument, AppError> {
    let einsatz = crate::einsatz::repo::laden(pool, einsatz_id).await?;
    let einsatz_aktiv = einsatz.ist_aktiv();
    let org_default: Option<String> =
        sqlx::query_scalar("SELECT tz_organisation FROM organisation WHERE id = ?")
            .bind(einsatz.org_id)
            .fetch_one(pool)
            .await?;
    let stand_at: String = sqlx::query_scalar("SELECT datetime('now')")
        .fetch_one(pool)
        .await?;

    // Eine Abfrage für beide Betreuungsfelder, wie die Modulseite: nur nicht stornierte Stellen und
    // Bezirke.
    // Leitung und Kontaktweg (LLH-1044) friert der Stand nicht ein: das Lagebild braucht sie
    // nicht, und ein Name im Dokument bräuchte einen eigenen Schwärzungspfad (wie der
    // Einsatzleiter unten, LLH-1168).
    let betreuungsstellen = crate::betreuung::repo::stellen(pool, einsatz_id)
        .await?
        .into_iter()
        .map(|s| crate::betreuung::BetreuungsstelleAnzeige {
            leitung: None,
            kontaktweg: None,
            ..s
        })
        .collect();
    let evakuierungsbezirke = crate::betreuung::repo::bezirke(pool, einsatz_id).await?;

    let mut daten = SnapshotDaten {
        version: 1,
        stand_at: stand_at.clone(),
        org_default,
        // Der Snapshot hat keinen abfragenden Benutzer, dessen Rolle oder Sachgebiete gemeint
        // wären. Den Einsatzleiter friert er nicht ein (LLH-1168, design.md D2): das Lagebild
        // der Karte braucht ihn nicht, und ein eingefrorener Name bräuchte einen eigenen
        // Schwärzungspfad im JSON.
        einsatz: crate::einsatz::EinsatzAnzeige {
            einsatzleiter: None,
            // Die Führung je Einsatz ist ein Zustand der Kopplung, kein Teil des Lagebilds.
            fuehrung: None,
            // Ebenso die Sperre eines Hubs für iOS-Push (LLH-2086).
            ios_push_hub_gesperrt: Vec::new(),
            // Die Übungsuhr zeigt das externe Lagebild nicht (LLH-2715).
            exercise: None,
            // Den Namen der abschließenden Person friert der Stand ebenso wenig ein (LLH-1814).
            abgeschlossen_von_name: None,
            ..einsatz.anzeige(None, None, &crate::fuehrung::Labelkarte::standard())
        },
        ansichten: crate::karten_ansicht::repo::liste(pool, einsatz_id).await?,
        uhs: crate::uhs::repo::liste(pool, einsatz_id, None, None).await?,
        // Der Stand spiegelt das sichtbare Lagebild, ohne stornierte Schäden.
        schaeden: crate::schaden::repo::liste(
            pool,
            einsatz_id,
            &crate::schaden::repo::SchadenFilter::default(),
            None,
        )
        .await?,
        // Telefon und weitere Verbindungen (LLH-1134) friert der Stand nicht ein, wie Leitung und
        // Kontaktweg der Betreuungsstelle: die Karte braucht sie nicht, und eine Rufnummer
        // im Dokument bräuchte einen eigenen Schwärzungspfad.
        einheiten: crate::einheit::repo::liste(pool, einsatz_id)
            .await?
            .into_iter()
            .map(|mut e| {
                // Namen der Besatzung braucht keine Karte; ohne sie hängt der Stand nicht an der
                // Freigabe Personal (LLH-2694, ADR-0206). Der Einheitsführer bleibt.
                e.ohne_personennamen();
                crate::einheit::EinheitAnzeige {
                    verbindungen: Vec::new(),
                    // Wer wann geändert hat, gehört nicht ins eingefrorene Lagebild (LLH-1834).
                    vermerke: Default::default(),
                    ..e
                }
            })
            .collect(),
        // Fahrzeuge aus der einsatz-scoped Disposition, nicht aus dem org-weiten Fuhrpark.
        fahrzeuge: crate::fahrzeug::disposition_repo::liste(pool, einsatz_id, einsatz_aktiv)
            .await?,
        // Nur Führungskräfte werden Marker (EL/AL), nicht das gesamte Personal.
        fuehrungskraefte: crate::personal::disposition_repo::liste_fuehrungskraefte(
            pool, einsatz_id,
        )
        .await?,
        abschnitte: crate::einsatzabschnitt::repo::list(pool, einsatz_id)
            .await?
            .into_iter()
            .map(|a| crate::einsatzabschnitt::EinsatzabschnittAnzeige {
                verbindungen: Vec::new(),
                ..a
            })
            .collect(),
        zonen: crate::lage_zone::repo::liste(pool, einsatz_id, None).await?,
        freie_zeichen: crate::freies_zeichen::repo::liste(pool, einsatz_id, None).await?,
        gefahrengebiete: crate::gefahr::repo::gebiete_liste(pool, einsatz_id).await?,
        lagemeldungen: crate::meldung::repo::liste_lage_meldungen(pool, einsatz_id).await?,
        bilder: crate::karte_hintergrundbild::repo::liste(pool, einsatz_id, None).await?,
        betreuungsstellen,
        evakuierungsbezirke,
        bereitstellungsraeume: crate::bereitstellungsraum::repo::list_eintraege(
            pool,
            einsatz_id,
            crate::bereitstellungsraum::repo::ListenFilter::default(),
        )
        .await?,
        tiere: crate::tier::repo::karte_liste(pool, einsatz_id).await?,
        fremdebenen: Vec::new(),
    };

    // Fremdebenen kopieren und Stand anlegen in EINER Transaktion (LLH-2130): kein Stand zeigt
    // auf einen fehlenden Inhalt.
    let id = crate::write_retry!(pool, |conn| {
        daten.fremdebenen = super::fremdebene::sichern(conn, einsatz_id).await?;
        let daten_value = serde_json::to_value(&daten)
            .map_err(|e| AppError::Internal(format!("Snapshot-Serialisierung: {e}")))?;
        insert_roh(
            conn,
            einsatz_id,
            benutzer_id,
            bezeichnung,
            notiz,
            &stand_at,
            &daten_value,
        )
        .await
    })?;
    lade_dokument(pool, einsatz_id, id)
        .await?
        .ok_or_else(|| AppError::Internal("Snapshot direkt nach Anlegen nicht auffindbar".into()))
}
