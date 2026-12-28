//! `einsatz::fuehrungsstelle` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus
//! `lifeline-einsatz` weiter (`pub use`) und ergänzt, was Module darüber braucht.

use crate::error::AppError;
use crate::sprechgruppe::{Sprechgruppe, SprechgruppeAnzeige};
pub use lifeline_einsatz::einsatz::fuehrungsstelle::*;
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

/// Die Führungsstelle, wie der Client sie liest. Leere Angaben fehlen im JSON; die Art steht
/// immer.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct FuehrungsstelleAnzeige {
    /// Ohne gespeicherte Zeile die Vorgabe `mobil`. Zählt nicht dafür, ob die Führungsstelle
    /// erfasst ist (Spec `einsatz-fuehrungsstelle`).
    pub art: FuehrungsstellenArt,
    /// Name der Stelle, z. B. „ELW 2 Musterstadt“ oder „TEL Rathaus“.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bezeichnung: Option<String>,
    /// Adresse des Standorts. Wird geschwärzt (kann eine Privatadresse sein).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub standort_adresse: Option<String>,
    /// Koordinate des Standorts, nur als Paar gesetzt. Wird mit der Adresse geschwärzt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub standort_lat: Option<f64>,
    /// Länge zur Breite `standort_lat`, nur als Paar gesetzt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub standort_lon: Option<f64>,
    /// Funkrufname der Führungsstelle, z. B. „Florian Musterstadt 10/1“.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rufname: Option<String>,
    /// Zugeordnete Sprechgruppen (Katalog oder einsatzlokal), sortiert wie an Abschnitt und
    /// Einheit.
    pub sprechgruppen: Vec<SprechgruppeAnzeige>,
    /// Telefon und weitere Verbindungen außerhalb des Funks (LLH-1134), in Eingabefolge.
    /// Personenbezogen: wird geschwärzt und steht nie im Lagebericht.
    pub verbindungen: Vec<crate::fernmeldewesen::kommunikation::KommunikationsVerbindung>,
    /// Dispositionszeilen (`einsatz_fahrzeug.id`), die die Führungsstelle tragen, aufsteigend.
    /// Nur IDs: die Führungsstelle liest jeder mit dem Einsatz, Fahrzeugdaten nur das Modul
    /// Fahrzeuge (LFH-1106; Spec `einsatz-fuehrungsstelle`, „Fahrzeuge der Führungsstelle“).
    pub fahrzeug_ids: Vec<i64>,
    /// Der Einsatzleiter nach FwDV 100 (LFH-1199); fehlt, solange keiner erfasst ist. Den Namen
    /// liefert der Server jedem, der den Einsatz lesen darf: er ist eingefroren, kein Abruf des
    /// Personals.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einsatzleiter: Option<EinsatzleiterAnzeige>,
    /// Wer welche Angabe zuletzt geändert hat, je Wire-Feldname (LLH-1834, Spec
    /// `aenderungsvermerk`). Nur Lesen und PATCH-Antwort füllen es, nicht an Gerätesitzungen.
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    #[schema(required = false, value_type = HashMap<String, super::feld_vermerk::FeldVermerk>)]
    pub vermerke: super::feld_vermerk::Vermerke,
}

/// Lädt die Führungsstelle; ohne Zeile alle Angaben leer.
pub async fn load(pool: &SqlitePool, einsatz_id: i64) -> Result<FuehrungsstelleAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    load_tx(&mut conn, einsatz_id).await
}

pub async fn load_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<FuehrungsstelleAnzeige, AppError> {
    let zeile = sqlx::query_as::<_, Zeile>(
        "SELECT fs.art, fs.bezeichnung, fs.standort_adresse, fs.standort_lat, fs.standort_lon, \
                fs.rufname, \
                fs.einsatzleiter_art, fs.einsatzleiter_personal_id, fs.einsatzleiter_name, \
                fs.einsatzleiter_seit, ep.id IS NOT NULL AS einsatzleiter_noch_disponiert \
         FROM einsatz_fuehrungsstelle fs \
         LEFT JOIN einsatz_personal ep ON ep.id = fs.einsatzleiter_personal_id \
         WHERE fs.einsatz_id = ?",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let sprechgruppen = sqlx::query_as::<_, Sprechgruppe>(
        "SELECT sg.id, sg.org_id, sg.einsatz_id, sg.bezeichnung, sg.betriebsart, \
                sg.hinweis, sg.netz, sg.sicherheit, sg.aktiv, sg.sortier, sg.angelegt_at \
         FROM sprechgruppe sg \
         JOIN einsatz_fuehrungsstelle_sprechgruppe fs ON fs.sprechgruppe_id = sg.id \
         WHERE fs.einsatz_id = ? \
         ORDER BY sg.betriebsart, sg.sortier, sg.bezeichnung",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let fahrzeug_ids = sqlx::query_scalar::<_, i64>(
        "SELECT einsatz_fahrzeug_id FROM einsatz_fuehrungsstelle_fahrzeug \
         WHERE einsatz_id = ? ORDER BY einsatz_fahrzeug_id",
    )
    .bind(einsatz_id)
    .fetch_all(&mut *conn)
    .await?;
    let verbindungen = super::verbindungen::lade_fuehrungsstelle(&mut *conn, einsatz_id).await?;
    let Some(z) = zeile else {
        return Ok(FuehrungsstelleAnzeige {
            art: FuehrungsstellenArt::Mobil,
            bezeichnung: None,
            standort_adresse: None,
            standort_lat: None,
            standort_lon: None,
            rufname: None,
            sprechgruppen: sprechgruppen.iter().map(Sprechgruppe::anzeige).collect(),
            verbindungen,
            fahrzeug_ids,
            einsatzleiter: None,
            vermerke: Default::default(),
        });
    };
    let fs_art = FuehrungsstellenArt::parse(&z.art).ok_or_else(|| {
        AppError::Internal(format!("Unbekannte Art der Führungsstelle: {}", z.art))
    })?;
    Ok(FuehrungsstelleAnzeige {
        art: fs_art,
        bezeichnung: z.bezeichnung,
        standort_adresse: z.standort_adresse,
        standort_lat: z.standort_lat,
        standort_lon: z.standort_lon,
        rufname: z.rufname,
        sprechgruppen: sprechgruppen.iter().map(Sprechgruppe::anzeige).collect(),
        verbindungen,
        fahrzeug_ids,
        einsatzleiter: z.einsatzleiter.anzeige(),
        vermerke: Default::default(),
    })
}

/// Schreibt die Teiländerung und liefert den neuen Stand — alles in der offenen Transaktion des
/// Aufrufers (`write_retry!`), damit ein Fehler nichts teilweise speichert.
///
/// Liefert dazu die id eines Übergabe-Eintrags im ETB; den Live-Kurzruf macht der Aufrufer nach
/// dem Commit.
pub async fn patch_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    schreiber: Schreiber,
    patch: &FuehrungsstellePatch<'_>,
) -> Result<(FuehrungsstelleAnzeige, Option<i64>), AppError> {
    sqlx::query("INSERT OR IGNORE INTO einsatz_fuehrungsstelle (einsatz_id) VALUES (?)")
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?;
    // Feld-CAS (LLH-1831, design.md D2): Vorher-Stand in derselben Schreibtransaktion lesen und
    // gegen die Altwerte prüfen; weicht einer ab, schreibt nichts, auch kein Übergabe-Eintrag.
    let bezug = super::verbindungen::Bezug::Fuehrungsstelle;
    let vorher = load_tx(conn, einsatz_id).await?;
    let verbindungen_vorher = super::verbindungen::liste_tx(conn, einsatz_id, bezug).await?;
    if !patch.erwartung.stimmt(&vorher, &verbindungen_vorher) {
        return Err(AppError::Veraltet);
    }
    // Je Feld ein UPDATE: feste Statements statt eines zusammengesetzten SQL-Texts.
    if let Some(art) = patch.art {
        sqlx::query("UPDATE einsatz_fuehrungsstelle SET art = ? WHERE einsatz_id = ?")
            .bind(art.as_str())
            .bind(einsatz_id)
            .execute(&mut *conn)
            .await?;
    }
    for (spalte, wert) in [
        ("standort_lat", patch.standort_lat),
        ("standort_lon", patch.standort_lon),
    ] {
        let Some(wert) = wert else { continue };
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE einsatz_fuehrungsstelle SET {spalte} = ? WHERE einsatz_id = ?"
        )))
        .bind(wert)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?;
    }
    for (spalte, wert) in [
        ("bezeichnung", patch.bezeichnung),
        ("standort_adresse", patch.standort_adresse),
        ("rufname", patch.rufname),
    ] {
        let Some(wert) = wert else { continue };
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE einsatz_fuehrungsstelle SET {spalte} = ? WHERE einsatz_id = ?"
        )))
        .bind(wert)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?;
    }
    if let Some(liste) = patch.verbindungen {
        super::verbindungen::ersetzen_tx(
            conn,
            einsatz_id,
            super::verbindungen::Bezug::Fuehrungsstelle,
            liste,
        )
        .await?;
    }
    if let Some(ids) = patch.sprechgruppe_ids {
        crate::sprechgruppe::repo::ersetzen_tx(
            conn,
            einsatz_id,
            crate::sprechgruppe::repo::Zuordnungsziel::Fuehrungsstelle(einsatz_id),
            ids,
        )
        .await?;
    }
    if let Some(ids) = patch.fahrzeug_ids {
        // Zwei Anweisungen, unabhängig von der Länge der Liste (Muster
        // `sprechgruppe::repo::ersetzen_tx`).
        let ids = crate::kraefte_disposition::ids_json(ids);
        sqlx::query(
            "DELETE FROM einsatz_fuehrungsstelle_fahrzeug WHERE einsatz_id = ? \
               AND einsatz_fahrzeug_id NOT IN (SELECT value FROM json_each(?))",
        )
        .bind(einsatz_id)
        .bind(&ids)
        .execute(&mut *conn)
        .await?;
        sqlx::query(
            "INSERT OR IGNORE INTO einsatz_fuehrungsstelle_fahrzeug \
               (einsatz_id, einsatz_fahrzeug_id) SELECT ?, value FROM json_each(?)",
        )
        .bind(einsatz_id)
        .bind(&ids)
        .execute(&mut *conn)
        .await?;
    }
    let etb_id = match patch.einsatzleiter {
        Some(eingabe) => save_einsatzleiter_tx(conn, einsatz_id, schreiber, eingabe).await?,
        None => None,
    };
    let nachher = load_tx(conn, einsatz_id).await?;
    // Änderungsvermerk je Angabe (LLH-1834, design.md D3); Sprechgruppen gehen eigene Wege.
    let verbindungen_nachher = super::verbindungen::liste_tx(conn, einsatz_id, bezug).await?;
    let mut felder = Vec::new();
    let mut wenn = |anders: bool, feld: &'static str| {
        if anders {
            felder.push(feld);
        }
    };
    wenn(vorher.art != nachher.art, "art");
    wenn(vorher.bezeichnung != nachher.bezeichnung, "bezeichnung");
    wenn(
        vorher.standort_adresse != nachher.standort_adresse,
        "standort_adresse",
    );
    wenn(
        (vorher.standort_lat, vorher.standort_lon) != (nachher.standort_lat, nachher.standort_lon),
        "standort_koordinate",
    );
    wenn(vorher.rufname != nachher.rufname, "rufname");
    wenn(verbindungen_vorher != verbindungen_nachher, "verbindungen");
    wenn(vorher.fahrzeug_ids != nachher.fahrzeug_ids, "fahrzeug_ids");
    wenn(
        vorher.einsatzleiter != nachher.einsatzleiter,
        "einsatzleiter",
    );
    super::feld_vermerk::setze_tx(
        conn,
        einsatz_id,
        super::feld_vermerk::Objekt::Fuehrungsstelle,
        &felder,
        schreiber.benutzer_id,
    )
    .await?;
    Ok((nachher, etb_id))
}

/// Der fachliche Stand des Einsatzleiters: Art, Person, Name. `seit` gehört nicht dazu — eine
/// geänderte Zeit allein ist keine Übergabe (Spec, „Übergabe der Einsatzleitung im ETB“).
pub type Stand = Option<(EinsatzleiterArt, Option<i64>, Option<String>)>;

pub async fn einsatzleiter_stand(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Stand, AppError> {
    let row: Option<(Option<String>, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT einsatzleiter_art, einsatzleiter_personal_id, einsatzleiter_name \
         FROM einsatz_fuehrungsstelle WHERE einsatz_id = ?",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(row
        .and_then(|(art, pid, name)| Some((EinsatzleiterArt::parse(art.as_deref()?)?, pid, name))))
}

/// Der Name, wie ihn Anzeige und ETB-Text führen: extern mit Zusatz „(extern)“.
pub fn stand_name(stand: &(EinsatzleiterArt, Option<i64>, Option<String>)) -> String {
    let name = stand.2.as_deref().unwrap_or("unbekannt");
    match stand.0 {
        EinsatzleiterArt::Personal => name.to_string(),
        EinsatzleiterArt::Extern => format!("{name} (extern)"),
    }
}

/// Der Wortlaut des Übergabe-Eintrags; `None`, wenn sich fachlich nichts geändert hat.
pub fn uebergabe_text(vorher: &Stand, nachher: &Stand) -> Option<String> {
    let gleich = match (vorher, nachher) {
        // Eine Person ist dieselbe, wenn die Dispositionszeile gleich ist (der Name ist ihr
        // Abbild); eine entlassene Person (`None`) ist nie dieselbe wie eine neu gewählte.
        (Some((EinsatzleiterArt::Personal, a, _)), Some((EinsatzleiterArt::Personal, b, _))) => {
            a.is_some() && a == b
        }
        (a, b) => a == b,
    };
    if gleich {
        return None;
    }
    Some(match (vorher, nachher) {
        (None, Some(n)) => format!("Einsatzleitung übernommen: {}", stand_name(n)),
        (Some(v), Some(n)) => format!(
            "Übergabe der Einsatzleitung von {} an {}",
            stand_name(v),
            stand_name(n)
        ),
        (Some(v), None) => format!(
            "Einsatzleitung nicht mehr erfasst (vorher: {})",
            stand_name(v)
        ),
        (None, None) => return None,
    })
}

/// Prüft, dass `personal_id` eine Disposition **dieses** Einsatzes ist (sonst 422), und liefert
/// ihren `snap_name` zum Einfrieren.
pub async fn load_snap_name(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    personal_id: i64,
) -> Result<String, AppError> {
    let name: Option<String> = sqlx::query_scalar(
        "SELECT snap_name FROM einsatz_personal WHERE id = ? AND einsatz_id = ?",
    )
    .bind(personal_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    let name = name.ok_or_else(|| {
        AppError::UnprocessableEntity(format!(
            "Person {personal_id} ist in diesem Einsatz nicht disponiert"
        ))
    })?;
    // Eine entlassene oder stornierte Kraft leitet nicht (409, LLH-1079).
    crate::personal::disposition_repo::require_nicht_beendet(&mut *conn, einsatz_id, personal_id)
        .await?;
    Ok(name)
}

/// Schreibt den Einsatzleiter und, bei einem fachlichen Wechsel, den Übergabe-Eintrag ins ETB —
/// in der offenen Transaktion des Aufrufers. Liefert die id des Eintrags.
pub async fn save_einsatzleiter_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    schreiber: Schreiber,
    eingabe: Option<EinsatzleiterEingabe<'_>>,
) -> Result<Option<i64>, AppError> {
    // Ein abgeschlossener Einsatz bekommt keinen Eintrag mehr: der Extractor prüft vor der
    // Transaktion, ein konkurrierender Abschluss kann dazwischenliegen (D3).
    crate::einsatz::repo::fordere_aktiv_in_tx(conn, einsatz_id).await?;
    let vorher = einsatzleiter_stand(conn, einsatz_id).await?;
    let (nachher, seit): (Stand, Option<&str>) = match eingabe {
        None => (None, None),
        Some(EinsatzleiterEingabe::Personal { personal_id, seit }) => {
            let name = load_snap_name(conn, einsatz_id, personal_id).await?;
            (
                Some((EinsatzleiterArt::Personal, Some(personal_id), Some(name))),
                Some(seit),
            )
        }
        Some(EinsatzleiterEingabe::Extern { name, seit }) => (
            Some((EinsatzleiterArt::Extern, None, Some(name.to_string()))),
            Some(seit),
        ),
    };
    let (art, pid, name) = match &nachher {
        Some((art, pid, name)) => (Some(art.as_str()), *pid, name.as_deref()),
        None => (None, None, None),
    };
    sqlx::query(
        "UPDATE einsatz_fuehrungsstelle SET einsatzleiter_art = ?, \
            einsatzleiter_personal_id = ?, einsatzleiter_name = ?, einsatzleiter_seit = ? \
         WHERE einsatz_id = ?",
    )
    .bind(art)
    .bind(pid)
    .bind(name)
    .bind(seit)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;

    let Some(inhalt) = uebergabe_text(&vorher, &nachher) else {
        return Ok(None);
    };
    let daten = crate::etb::repo::EintragDaten {
        typ: crate::etb::TYP_SYSTEM,
        inhalt: &inhalt,
        von: None,
        an: None,
        meldeweg: None,
        veranlassung: None,
        // Die Übergabe gilt ab „seit“; beim Leeren gilt die Zeit des Speicherns.
        ereigniszeit: seit,
        erfasst_lokal_at: None,
        berichtigt_eintrag_id: None,
    };
    crate::etb::repo::anlegen_tx(
        conn,
        einsatz_id,
        schreiber.benutzer_id,
        schreiber.etb_startwert,
        daten,
    )
    .await
    .map(Some)
}

/// Teiländerung: `None` = unverändert, `Some(None)` = leeren. Werte sind bereits getrimmt und
/// geprüft (Route).
#[derive(Debug, Default)]
pub struct FuehrungsstellePatch<'a> {
    /// Nie leer: die Route lehnt `null` ab.
    pub art: Option<FuehrungsstellenArt>,
    pub bezeichnung: Option<Option<&'a str>>,
    pub standort_adresse: Option<Option<&'a str>>,
    /// Die Route prüft das Paar am Stand nach der Änderung.
    pub standort_lat: Option<Option<f64>>,
    pub standort_lon: Option<Option<f64>>,
    pub rufname: Option<Option<&'a str>>,
    /// Ersetzt die Verbindungen vollständig (LLH-1134); geprüft von
    /// `verbindungen::pruefe_liste`.
    pub verbindungen: Option<&'a [super::verbindungen::Verbindung]>,
    /// Ersetzt die Zuordnung vollständig. Die IDs prüft der Aufrufer vorher
    /// (`sprechgruppe::repo::pruefe_zuordenbar`).
    pub sprechgruppe_ids: Option<&'a [i64]>,
    /// Ersetzt die Fahrzeuge vollständig. Die IDs prüft der Aufrufer vorher
    /// ([`pruefe_fahrzeuge`]).
    pub fahrzeug_ids: Option<&'a [i64]>,
    /// Setzt (`Some(Some)`) oder leert (`Some(None)`) den Einsatzleiter; schreibt bei einem
    /// fachlichen Wechsel den Übergabe-Eintrag ins ETB (D3).
    pub einsatzleiter: Option<Option<EinsatzleiterEingabe<'a>>>,
    /// Feld-CAS (LLH-1831, Spec `einsatz-fuehrungsstelle`, „Angabe der Führungsstelle mit
    /// Altwert speichern“): die Werte beim Öffnen; leer = kein Vergleich.
    pub erwartung: FuehrungsstelleErwartung<'a>,
}

/// Altwerte der Führungsstelle, bereits wie der Patch aufbereitet (getrimmt, geprüft). `None` =
/// kein Vergleich, `Some(None)` = leer erwartet. Die Koordinate nur als Paar, Listen als Ganzes
/// (Fahrzeuge als Menge), den Einsatzleiter ohne „seit“ (design.md D2).
#[derive(Debug, Default)]
pub struct FuehrungsstelleErwartung<'a> {
    pub art: Option<FuehrungsstellenArt>,
    pub bezeichnung: Option<Option<&'a str>>,
    pub standort_adresse: Option<Option<&'a str>>,
    pub standort: Option<(Option<f64>, Option<f64>)>,
    pub rufname: Option<Option<&'a str>>,
    pub verbindungen: Option<&'a [super::verbindungen::Verbindung]>,
    pub fahrzeug_ids: Option<&'a [i64]>,
    pub einsatzleiter: Option<Option<EinsatzleiterKern<'a>>>,
}

/// Wer Einsatzleiter ist, ohne „seit“: der Vergleichswert des Feld-CAS.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EinsatzleiterKern<'a> {
    /// Ohne Kennung, wenn die Person inzwischen entlassen ist (`ON DELETE SET NULL`).
    Personal(Option<i64>),
    Extern(&'a str),
}

impl FuehrungsstelleErwartung<'_> {
    /// `true`, wenn jeder genannte Altwert dem gespeicherten Stand entspricht.
    fn stimmt(
        &self,
        vorher: &FuehrungsstelleAnzeige,
        verbindungen: &[super::verbindungen::Verbindung],
    ) -> bool {
        let leiter = vorher.einsatzleiter.as_ref().map(|e| match e.art {
            EinsatzleiterArt::Personal => EinsatzleiterKern::Personal(e.personal_id),
            EinsatzleiterArt::Extern => EinsatzleiterKern::Extern(e.name.as_deref().unwrap_or("")),
        });
        let mut fahrzeuge = vorher.fahrzeug_ids.clone();
        fahrzeuge.sort_unstable();
        self.art.is_none_or(|a| a == vorher.art)
            && self
                .bezeichnung
                .is_none_or(|b| b == vorher.bezeichnung.as_deref())
            && self
                .standort_adresse
                .is_none_or(|a| a == vorher.standort_adresse.as_deref())
            && self
                .standort
                .is_none_or(|p| p == (vorher.standort_lat, vorher.standort_lon))
            && self.rufname.is_none_or(|r| r == vorher.rufname.as_deref())
            && self.verbindungen.is_none_or(|v| v == verbindungen)
            && self.fahrzeug_ids.is_none_or(|ids| {
                let mut ids = ids.to_vec();
                ids.sort_unstable();
                ids.dedup();
                ids == fahrzeuge
            })
            && self.einsatzleiter.is_none_or(|e| e == leiter)
    }
}

/// Ein neuer Einsatzleiter; Name getrimmt und geprüft, `seit` normalisiert (Route).
#[derive(Debug, Clone, Copy)]
pub enum EinsatzleiterEingabe<'a> {
    Personal { personal_id: i64, seit: &'a str },
    Extern { name: &'a str, seit: &'a str },
}

/// Wer den Patch schreibt, für den Übergabe-Eintrag im ETB.
#[derive(Debug, Clone, Copy)]
pub struct Schreiber {
    pub benutzer_id: i64,
    /// `etb_startwert` des Einsatzes, vor der Transaktion geladen (LFH-133).
    pub etb_startwert: i64,
}

#[derive(sqlx::FromRow)]
pub struct Zeile {
    art: String,
    bezeichnung: Option<String>,
    standort_adresse: Option<String>,
    standort_lat: Option<f64>,
    standort_lon: Option<f64>,
    rufname: Option<String>,
    #[sqlx(flatten)]
    einsatzleiter: EinsatzleiterSpalten,
}
