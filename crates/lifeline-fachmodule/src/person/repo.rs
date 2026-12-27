use super::PersonAnzeige;
use crate::error::AppError;
use crate::feld_cas::{ExpectedValue, ExpectedValues};
use sqlx::{SqliteConnection, SqlitePool};

const SELECT_ALLE: &str = "\
    SELECT id, einsatz_id, registrier_nr, status, name, vorname, geschlecht, \
           geburtsdatum, alter_geschaetzt, herkunft_adresse, antreff_ort, \
           melder_kontakt, notiz, erfasst_at, erfasst_von, geaendert_at, \
           geaendert_von, storniert_at, storniert_von, \
           (SELECT b.anzeigename FROM benutzer b WHERE b.id = einsatz_person.storniert_von) \
             AS storniert_von_name, \
           aktuelle_sichtung, aktuelle_sichtung_at, aktueller_verbleib, \
           aktuelle_uhs_id, aktueller_platz_id, \
           zustand, antreff_lat, antreff_lon, vermisst_seit, \
           aktuelle_verbleib_art, aktuelles_verbleib_ziel, aktueller_verbleib_status, \
           aktuelle_verbleib_betreuungsstelle_id, pat_nummer, kontamination, \
           transport_prioritaet, transport_art, transport_fachrichtung, \
           transport_pzc_indikation, transport_pzc_dringlichkeit, transport_pzc_liste, \
           transport_pzc_dringlichkeit_aus_sk, transport_zielklinik, transport_at, \
           aktueller_transport_durch, aktuelles_einsatz_fahrzeug_id, anlass, anlass_at, \
           versorgende_einheit_id, meldung_id, rtw_angefordert, \
           (SELECT e.name FROM einsatz_einheit e \
             WHERE e.id = einsatz_person.versorgende_einheit_id) AS versorgende_einheit_name, \
           (SELECT e.abschnitt_id FROM einsatz_einheit e \
             WHERE e.id = einsatz_person.versorgende_einheit_id) \
             AS versorgende_einheit_abschnitt_id, \
           (SELECT a.name FROM einsatz_einheit e JOIN einsatzabschnitt a ON a.id = e.abschnitt_id \
             WHERE e.id = einsatz_person.versorgende_einheit_id) \
             AS versorgende_einheit_abschnitt_name, \
           (SELECT m.lfd_nr FROM meldung m WHERE m.id = einsatz_person.meldung_id) \
             AS meldung_lfd_nr, \
           (SELECT json_object('nachforderung_id', n.id, 'art', n.art, 'status', n.status, \
                   'rufnamen', json(COALESCE(n.zusage_rufnamen, '[]')), \
                   'eintreffen_erwartet_at', n.eintreffen_erwartet_at, \
                   'leitstelle_einsatznummer', n.leitstelle_einsatznummer) \
              FROM nachforderung n \
             WHERE n.person_id = einsatz_person.id AND n.status <> 'zurueckgezogen' \
             ORDER BY n.id DESC LIMIT 1) AS rettungsmittel, \
           haushalt_id, \
           (SELECT h.nummer FROM haushalt h WHERE h.id = einsatz_person.haushalt_id) \
             AS haushalt_nummer, \
           EXISTS (SELECT 1 FROM haushalt h WHERE h.id = einsatz_person.haushalt_id \
                     AND h.bezugsperson_id = einsatz_person.id) AS haushalt_bezugsperson, \
           kostform, unvertraeglichkeiten \
    FROM einsatz_person";

/// Eingabedaten beim Anlegen. Strings bereits getrimmt (Handler-Aufgabe);
/// leere Werte sollten als `None` ankommen. Status ist immer `erfasst`.
///
/// LFH-613: `zustand`, die Koordinate und `vermisst_seit` gehen im selben INSERT mit — sie
/// sind damit Teil der Replay-idempotenten Anlage (ein `client_id`-Replay schreibt nichts
/// neu). Paarregel, Wertebereich und `vermisst_seit`-Regeln prüft der Handler; `vermisst_seit`
/// kommt dort bereits aufgelöst an (Angabe oder Serverzeit, nur bei Status `vermisst`).
#[derive(Debug, Default)]
pub struct NeueDaten<'a> {
    pub name: Option<&'a str>,
    pub vorname: Option<&'a str>,
    pub geschlecht: Option<&'a str>,
    pub geburtsdatum: Option<&'a str>,
    pub alter_geschaetzt: Option<i64>,
    pub herkunft_adresse: Option<&'a str>,
    pub antreff_ort: Option<&'a str>,
    pub melder_kontakt: Option<&'a str>,
    pub notiz: Option<&'a str>,
    pub zustand: Option<&'a str>,
    pub antreff_lat: Option<f64>,
    pub antreff_lon: Option<f64>,
    pub vermisst_seit: Option<&'a str>,
    /// LLH-1567 (design.md D1): versorgende Einheit und Herkunftsmeldung. Zugehörigkeit zum
    /// Einsatz und „nicht aufgelöst“ prüft der Handler (422).
    pub versorgende_einheit_id: Option<i64>,
    pub meldung_id: Option<i64>,
}

/// Patch-Daten mit Tri-State-Semantik (LFH-266/F12):
/// `None` = Feld nicht im Patch → unverändert · `Some(None)` = auf NULL setzen ·
/// `Some(Some(w))` = auf `w` setzen.
///
/// Alle neun Spalten sind laut `migrations/0020_einsatz_person.sql` NULLABLE, das Leeren ist
/// also fachlich vorgesehen. Vorher galt COALESCE-Semantik, unter der ein einmal gesetztes
/// Feld über die API nie wieder leerbar war — für die PII-Felder einer erfassten Person
/// (Melder-Kontakt, Herkunftsadresse, Notiz) ein DSGVO-Berichtigungsproblem: der Server
/// bestätigte 200 und behielt still den Altwert.
#[derive(Debug, Default)]
pub struct PatchDaten<'a> {
    pub name: Option<Option<&'a str>>,
    pub vorname: Option<Option<&'a str>>,
    pub geschlecht: Option<Option<&'a str>>,
    pub geburtsdatum: Option<Option<&'a str>>,
    pub alter_geschaetzt: Option<Option<i64>>,
    pub herkunft_adresse: Option<Option<&'a str>>,
    pub antreff_ort: Option<Option<&'a str>>,
    pub melder_kontakt: Option<Option<&'a str>>,
    pub notiz: Option<Option<&'a str>>,
    // LFH-613. Paarregel lat/lon (gegen den Effektivzustand) und die vermisst_seit-Regeln
    // (nur bei Status `vermisst`, nie leeren) prüft der Handler — hier ist jedes Feld ein
    // gewöhnliches Tri-State-Paar.
    pub zustand: Option<Option<&'a str>>,
    pub antreff_lat: Option<Option<f64>>,
    pub antreff_lon: Option<Option<f64>>,
    pub vermisst_seit: Option<Option<&'a str>>,
    // LLH-1326 (design.md D3): PAT-Nummer (Grenze prüft der Handler) und Kontamination, je
    // einzeln dreiwertig; `Some(None)` heißt „keine Angabe“, nicht „nein“.
    pub pat_nummer: Option<Option<&'a str>>,
    pub kontamination: Option<Option<bool>>,
    // LLH-1567 (design.md D4): versorgende Einheit, dreiwertig; Zugehörigkeit prüft der Handler.
    pub versorgende_einheit_id: Option<Option<i64>>,
    // LLH-1612 (design.md D4): Kostform (Wire-Wert, vom Handler geprüft) und Unverträglichkeiten
    // (Grenze prüft der Handler), je dreiwertig.
    pub kostform: Option<Option<&'a str>>,
    pub unvertraeglichkeiten: Option<Option<&'a str>>,
}

/// Die genannten Altwerte des Feld-CAS in fester Spaltenfolge (Baustein [`crate::feld_cas`]).
fn altwerte<'a>(erwartet: &PatchDaten<'a>) -> ExpectedValues<'a> {
    use ExpectedValue::{Bool, Integer, Real, Text};
    let mut w = ExpectedValues::new();
    w.push("name", erwartet.name.map(Text));
    w.push("vorname", erwartet.vorname.map(Text));
    w.push("geschlecht", erwartet.geschlecht.map(Text));
    w.push("geburtsdatum", erwartet.geburtsdatum.map(Text));
    w.push("alter_geschaetzt", erwartet.alter_geschaetzt.map(Integer));
    w.push("herkunft_adresse", erwartet.herkunft_adresse.map(Text));
    w.push("antreff_ort", erwartet.antreff_ort.map(Text));
    w.push("melder_kontakt", erwartet.melder_kontakt.map(Text));
    w.push("notiz", erwartet.notiz.map(Text));
    w.push("zustand", erwartet.zustand.map(Text));
    w.push("antreff_lat", erwartet.antreff_lat.map(Real));
    w.push("antreff_lon", erwartet.antreff_lon.map(Real));
    w.push("vermisst_seit", erwartet.vermisst_seit.map(Text));
    w.push("pat_nummer", erwartet.pat_nummer.map(Text));
    w.push("kontamination", erwartet.kontamination.map(Bool));
    w.push(
        "versorgende_einheit_id",
        erwartet.versorgende_einheit_id.map(Integer),
    );
    w.push("kostform", erwartet.kostform.map(Text));
    w.push(
        "unvertraeglichkeiten",
        erwartet.unvertraeglichkeiten.map(Text),
    );
    w
}

/// Personen eines Einsatzes (ohne stornierte), optional nach Status gefiltert.
/// Sortierung: registrier_nr aufsteigend.
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
    status: Option<&str>,
) -> Result<Vec<PersonAnzeige>, AppError> {
    liste_gefiltert(pool, einsatz_id, status, None).await
}

/// Wie [`liste`], zusätzlich auf die Betroffenen einer Betreuungsstelle eingegrenzt (LLH-1044):
/// jüngster Verbleib `notunterkunft` an dieser, nicht stornierten Stelle — dieselbe Menge, die
/// [`namentlich_je_stelle`] zählt. Eine unbekannte oder fremde Stelle ergibt eine leere Liste.
pub async fn liste_gefiltert(
    pool: &SqlitePool,
    einsatz_id: i64,
    status: Option<&str>,
    betreuungsstelle_id: Option<i64>,
) -> Result<Vec<PersonAnzeige>, AppError> {
    let sql = format!(
        "{SELECT_ALLE} WHERE einsatz_id = ?1 AND storniert_at IS NULL \
         AND (?2 IS NULL OR status = ?2) \
         AND (?3 IS NULL OR (aktuelle_verbleib_art = 'notunterkunft' \
              AND aktuelle_verbleib_betreuungsstelle_id = ?3 \
              AND EXISTS (SELECT 1 FROM betreuungsstelle s WHERE s.id = ?3 \
                          AND s.einsatz_id = ?1 AND s.storniert_at IS NULL))) \
         ORDER BY registrier_nr"
    );
    Ok(
        sqlx::query_as::<_, PersonAnzeige>(sqlx::AssertSqlSafe(&*sql))
            .bind(einsatz_id)
            .bind(status)
            .bind(betreuungsstelle_id)
            .fetch_all(pool)
            .await?
            .into_iter()
            .map(PersonAnzeige::mit_versorgung)
            .collect(),
    )
}

/// Nicht stornierte Personen, die eine der Einheiten `einheit_ids` versorgt (LLH-1682): ihre Zeile
/// trägt Name und Abschnitt der Einheit per Join.
pub async fn versorgte_von(
    pool: &SqlitePool,
    einsatz_id: i64,
    einheit_ids: &[i64],
) -> Result<Vec<i64>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM einsatz_person WHERE einsatz_id = ? \
         AND versorgende_einheit_id IN (SELECT value FROM json_each(?)) \
         AND storniert_at IS NULL ORDER BY id",
    )
    .bind(einsatz_id)
    .bind(crate::kraefte_disposition::ids_json(einheit_ids))
    .fetch_all(pool)
    .await?)
}

/// Personenauswahl eines Einsatzes (LFH-940): nicht storniert, nach Registriernummer.
pub async fn auswahl(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<super::PersonAuswahl>, AppError> {
    Ok(sqlx::query_as::<_, super::PersonAuswahl>(
        "SELECT id, registrier_nr, status, name, vorname, pat_nummer FROM einsatz_person \
         WHERE einsatz_id = ? AND storniert_at IS NULL ORDER BY registrier_nr",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

/// Lädt eine Person (auch stornierte) eines Einsatzes; `NotFound`, falls sie
/// nicht zu diesem Einsatz gehört.
pub async fn laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    person_id: i64,
) -> Result<PersonAnzeige, AppError> {
    sqlx::query_as::<_, PersonAnzeige>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE id = ? AND einsatz_id = ?"
    )))
    .bind(person_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?
    .map(PersonAnzeige::mit_versorgung)
    .ok_or(AppError::NotFound)
}

/// Wie [`laden`], aber auf einer offenen Connection/Transaktion (für den In-Tx-Reload
/// beim atomaren Anlegen — liefert die frische Anzeige samt geparster Felder für ETB-Text
/// und Response in EINER Tx). Mustergleich zu `tier::repo::laden_tx`.
pub async fn laden_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person_id: i64,
) -> Result<PersonAnzeige, AppError> {
    sqlx::query_as::<_, PersonAnzeige>(sqlx::AssertSqlSafe(format!(
        "{SELECT_ALLE} WHERE id = ? AND einsatz_id = ?"
    )))
    .bind(person_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .map(PersonAnzeige::mit_versorgung)
    .ok_or(AppError::NotFound)
}

/// Legt eine Person an (Status `erfasst`) INNERHALB einer offenen Transaktion (F06/LFH-244,
/// Tier-A: atomar mit dem System-ETB-Eintrag). Vergibt `registrier_nr` atomar als
/// `COALESCE(MAX(registrier_nr),0)+1` je Einsatz — zählt stornierte mit, damit keine Nummern
/// recycelt werden. `UNIQUE(einsatz_id, registrier_nr)` sichert ab. Liefert
/// `(id, registrier_nr)` — die `registrier_nr` wird für die ETB-Spur gebraucht und ist erst
/// nach dem INSERT bekannt. Mustergleich zu `tier::repo::anlegen_tx`.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    daten: NeueDaten<'_>,
) -> Result<(i64, i64), AppError> {
    let (id, registrier_nr, _) =
        anlegen_tx_mit_optionen(conn, einsatz_id, erfasser_id, "erfasst", None, None, daten)
            .await?;
    Ok((id, registrier_nr))
}

/// Variante für die direkte/offlinefähige Erfassung (LFH-334/B6). `status` ist
/// bereits im Handler validiert. `client_id` bleibt nullable; ist sie gesetzt,
/// sichert der partielle Unique-Index `(einsatz_id, client_id)` exactly-once bei
/// einem später wiederholten Request. Die Race-Auflösung geschieht im Handler,
/// weil dort die gesamte atomare Transaktion einschließlich System-ETB liegt.
///
/// `erfasst_at` ist die Erfassungszeit einer ohne Netz vorgemerkten Aufnahme (LLH-1330), bereits
/// im Handler gekappt; `None` = jetzt.
pub async fn anlegen_tx_mit_optionen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    status: &str,
    client_id: Option<&str>,
    erfasst_at: Option<&str>,
    daten: NeueDaten<'_>,
) -> Result<(i64, i64, bool), AppError> {
    // Unter dem BEGIN-IMMEDIATE-Kontrakt des Aufrufers kann zwischen diesem
    // Replay-Read und dem Insert kein anderer Writer dazwischenlaufen.
    if let Some(cid) = client_id {
        if let Some((id, registrier_nr)) = sqlx::query_as(
            "SELECT id, registrier_nr FROM einsatz_person \
             WHERE einsatz_id = ? AND client_id = ?",
        )
        .bind(einsatz_id)
        .bind(cid)
        .fetch_optional(&mut *conn)
        .await?
        {
            return Ok((id, registrier_nr, false));
        }
    }
    let row: (i64, i64) = sqlx::query_as(
        "INSERT INTO einsatz_person \
            (einsatz_id, registrier_nr, status, name, vorname, geschlecht, \
             geburtsdatum, alter_geschaetzt, herkunft_adresse, antreff_ort, \
             melder_kontakt, notiz, erfasst_von, geaendert_von, client_id, \
             zustand, antreff_lat, antreff_lon, vermisst_seit, erfasst_at, \
             versorgende_einheit_id, meldung_id) \
         SELECT ?1, COALESCE(MAX(registrier_nr), 0) + 1, ?2, ?3, ?4, ?5, \
                ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13, \
                ?14, ?15, ?16, ?17, COALESCE(?18, strftime('%Y-%m-%d %H:%M:%S','now')), \
                ?19, ?20 \
         FROM einsatz_person WHERE einsatz_id = ?1 \
         RETURNING id, registrier_nr",
    )
    .bind(einsatz_id)
    .bind(status)
    .bind(daten.name)
    .bind(daten.vorname)
    .bind(daten.geschlecht)
    .bind(daten.geburtsdatum)
    .bind(daten.alter_geschaetzt)
    .bind(daten.herkunft_adresse)
    .bind(daten.antreff_ort)
    .bind(daten.melder_kontakt)
    .bind(daten.notiz)
    .bind(erfasser_id)
    .bind(client_id)
    .bind(daten.zustand)
    .bind(daten.antreff_lat)
    .bind(daten.antreff_lon)
    .bind(daten.vermisst_seit)
    .bind(erfasst_at)
    .bind(daten.versorgende_einheit_id)
    .bind(daten.meldung_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok((row.0, row.1, true))
}

/// Liefert die bestehende Person zu einem Offline-Idempotenzschlüssel. Wird vor
/// dem Insert (schneller Replay) und nach einer UNIQUE-Race verwendet.
pub async fn laden_nach_client_id(
    pool: &SqlitePool,
    einsatz_id: i64,
    client_id: &str,
) -> Result<Option<PersonAnzeige>, AppError> {
    Ok(
        sqlx::query_as::<_, PersonAnzeige>(sqlx::AssertSqlSafe(format!(
            "{SELECT_ALLE} WHERE einsatz_id = ? AND client_id = ?"
        )))
        .bind(einsatz_id)
        .bind(client_id)
        .fetch_optional(pool)
        .await?
        .map(PersonAnzeige::mit_versorgung),
    )
}

/// Aktive Einheiten eines Einsatzes zur Wahl der versorgenden Einheit (LLH-1567, design.md D4),
/// in der Folge der Einheitenliste (`sortier`, dann Name).
pub async fn versorgende_einheiten(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<super::VersorgendeEinheitAuswahl>, AppError> {
    Ok(sqlx::query_as::<_, super::VersorgendeEinheitAuswahl>(
        "SELECT e.id, e.name, e.abschnitt_id, a.name AS abschnitt_name \
         FROM einsatz_einheit e LEFT JOIN einsatzabschnitt a ON a.id = e.abschnitt_id \
         WHERE e.einsatz_id = ? AND e.aufgeloest_at IS NULL \
         ORDER BY e.sortier, e.name COLLATE NOCASE, e.id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

/// Aktive UHS des Einsatzes als Ziel „Zur UHS“ am Einheitengerät (LLH-1580, Entwurf K3).
pub async fn uhs_ziele(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<super::UhsZielAuswahl>, AppError> {
    Ok(sqlx::query_as::<_, super::UhsZielAuswahl>(
        "SELECT id, bezeichnung FROM uhs \
         WHERE einsatz_id = ? AND status = 'aktiv' AND storniert_at IS NULL \
         ORDER BY bezeichnung COLLATE NOCASE, id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

/// Name der Einheit im Einsatz, für ETB und Absender des Einheitengeräts (LLH-1580).
pub async fn einheit_name(
    pool: &SqlitePool,
    einsatz_id: i64,
    einheit_id: i64,
) -> Result<Option<String>, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT name FROM einsatz_einheit WHERE id = ? AND einsatz_id = ? AND aufgeloest_at IS NULL",
    )
    .bind(einheit_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?)
}

/// Verknüpft eine frisch angelegte Person mit der Meldung, die ihre Anlage im selben Schritt
/// erzeugt hat (RTW-Anforderung am Einheitengerät, LLH-1580 K1), und merkt sie als
/// RTW-Anforderung: eine Herkunftsmeldung (LLH-1567) ist keine. Nur innerhalb der Anlage.
pub async fn setze_rtw_meldung_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person_id: i64,
    meldung_id: i64,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE einsatz_person SET meldung_id = ?, rtw_angefordert = 1 \
         WHERE id = ? AND einsatz_id = ? AND meldung_id IS NULL",
    )
    .bind(meldung_id)
    .bind(person_id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Prüft die versorgende Einheit einer Person (LLH-1567, design.md D4): sie gehört zum Einsatz
/// und ist nicht aufgelöst, sonst 422 (der Zusammenhang, `src/AGENTS.md`).
pub async fn pruefe_versorgende_einheit(
    pool: &SqlitePool,
    einsatz_id: i64,
    einheit_id: i64,
) -> Result<(), AppError> {
    let aufgeloest: Option<Option<String>> = sqlx::query_scalar(
        "SELECT aufgeloest_at FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(einheit_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?;
    match aufgeloest {
        None => Err(AppError::UnprocessableEntity(
            "Die Einheit gehört nicht zu diesem Einsatz".into(),
        )),
        Some(Some(_)) => Err(AppError::UnprocessableEntity(
            "Die Einheit ist aufgelöst".into(),
        )),
        Some(None) => Ok(()),
    }
}

/// Prüft die Herkunftsmeldung einer Person (LLH-1567, design.md D5): sie gehört zum Einsatz,
/// sonst 422.
///
/// `nur_von`: ein gekoppeltes Gerät liest nur die eigenen Meldungen (LFH-892) und darf daher
/// auch nur an diese verknüpfen; eine fremde Meldung antwortet wie eine unbekannte, damit ihre
/// Existenz nicht durchsickert.
pub async fn pruefe_meldung(
    pool: &SqlitePool,
    einsatz_id: i64,
    meldung_id: i64,
    nur_von: Option<i64>,
) -> Result<(), AppError> {
    let erfasser: Option<i64> =
        sqlx::query_scalar("SELECT erfasst_von_id FROM meldung WHERE id = ? AND einsatz_id = ?")
            .bind(meldung_id)
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?;
    match erfasser {
        Some(von) if nur_von.is_none_or(|eigen| eigen == von) => Ok(()),
        _ => Err(AppError::UnprocessableEntity(
            "Die Meldung gehört nicht zu diesem Einsatz".into(),
        )),
    }
}

/// Pool-Wrapper: legt an (eigene Tx) und lädt die Anzeige. Delegiert an [`anlegen_tx`].
pub async fn anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    erfasser_id: i64,
    daten: NeueDaten<'_>,
) -> Result<PersonAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    let (id, _) = anlegen_tx(&mut conn, einsatz_id, erfasser_id, daten).await?;
    drop(conn);
    laden(pool, einsatz_id, id).await
}

/// Aktualisiert Identitäts-/Kontextfelder (Tri-State, siehe [`PatchDaten`]).
/// Setzt `geaendert_at`/`geaendert_von`. `NotFound`, falls nicht zum Einsatz.
///
/// Optimistisches Lock (LFH-241/F10): trägt der Aufrufer `erwartet_geaendert_at` (den beim
/// Laden gelesenen Stand), schreibt das UPDATE nur, solange `geaendert_at` unverändert ist —
/// sonst `Conflict` (409) statt eines stillen Last-write-wins-Overwrites. `None` = bewusstes
/// Overwrite (Escape-Hatch des Konfliktdialogs). Bei 0 betroffenen Zeilen wird 404 (Zeile fehlt)
/// von 409 (Zeile existiert, Stand veraltet) unterschieden.
///
/// Feld-CAS (LLH-1103, design.md D1 der Change `f8218h1i-personendaten-feldweise`): `erwartet`
/// trägt je Spalte den Wert beim Öffnen, dreiwertig wie [`PatchDaten`] (`None` = kein Vergleich,
/// `Some(None)` = leer erwartet). Je genannter Spalte hängt das UPDATE `AND <spalte> IS ?` an;
/// `IS` vergleicht auch NULL, ein leerer Text-Altwert trifft dazu eine leere oder nur aus
/// Leerraum bestehende Zeichenkette. Sichtung, Status, PAT oder ein anderes Feld ändern so zwar
/// `geaendert_at`, aber keinen Konflikt. Paarregel der Koordinate und „nur mit Änderung
/// desselben Felds“ prüft der Handler.
pub async fn aktualisiere(
    pool: &SqlitePool,
    einsatz_id: i64,
    person_id: i64,
    geaendert_von: i64,
    erwartet_geaendert_at: Option<&str>,
    erwartet: &PatchDaten<'_>,
    daten: PatchDaten<'_>,
) -> Result<PersonAnzeige, AppError> {
    // Flag/Wert-Paare statt COALESCE (LFH-266/F12): erst so lässt sich eine Spalte über die
    // API wieder auf NULL setzen. Muster und nummerierte Parameter wie in `uhs/repo.rs` und
    // `schaden/repo.rs` — das SQL bleibt statisch, dynamisch ist nur das CAS-Suffix
    // (sqlx 0.9 nimmt für `query` ohnehin nur `&'static str`, format!-SQL bräche den Build).
    //
    // Die Nummerierung ist hier kein Stil, sondern Absicherung: bei fünfzehn aufeinanderfolgenden
    // Flag/Wert-Paaren würde eine um eine Position verschobene Bind-Kette gleichtypige
    // Nachbarspalten (name↔vorname, melder_kontakt↔notiz, antreff_lat↔antreff_lon,
    // vermisst_seit↔pat_nummer) STILL vertauschen — ohne Compile-
    // und ohne Laufzeitfehler. Abgesichert von `aktualisiere_setzt_jede_spalte_an_ihren_platz`.
    let mut sql = String::from(
        "UPDATE einsatz_person SET \
            name = CASE WHEN ?1 IS NULL THEN name ELSE ?2 END, \
            vorname = CASE WHEN ?3 IS NULL THEN vorname ELSE ?4 END, \
            geschlecht = CASE WHEN ?5 IS NULL THEN geschlecht ELSE ?6 END, \
            geburtsdatum = CASE WHEN ?7 IS NULL THEN geburtsdatum ELSE ?8 END, \
            alter_geschaetzt = CASE WHEN ?9 IS NULL THEN alter_geschaetzt ELSE ?10 END, \
            herkunft_adresse = CASE WHEN ?11 IS NULL THEN herkunft_adresse ELSE ?12 END, \
            antreff_ort = CASE WHEN ?13 IS NULL THEN antreff_ort ELSE ?14 END, \
            melder_kontakt = CASE WHEN ?15 IS NULL THEN melder_kontakt ELSE ?16 END, \
            notiz = CASE WHEN ?17 IS NULL THEN notiz ELSE ?18 END, \
            zustand = CASE WHEN ?19 IS NULL THEN zustand ELSE ?20 END, \
            antreff_lat = CASE WHEN ?21 IS NULL THEN antreff_lat ELSE ?22 END, \
            antreff_lon = CASE WHEN ?23 IS NULL THEN antreff_lon ELSE ?24 END, \
            vermisst_seit = CASE WHEN ?25 IS NULL THEN vermisst_seit ELSE ?26 END, \
            pat_nummer = CASE WHEN ?27 IS NULL THEN pat_nummer ELSE ?28 END, \
            kontamination = CASE WHEN ?29 IS NULL THEN kontamination ELSE ?30 END, \
            versorgende_einheit_id = \
                CASE WHEN ?31 IS NULL THEN versorgende_einheit_id ELSE ?32 END, \
            kostform = CASE WHEN ?33 IS NULL THEN kostform ELSE ?34 END, \
            unvertraeglichkeiten = CASE WHEN ?35 IS NULL THEN unvertraeglichkeiten ELSE ?36 END, \
            geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now'), \
            geaendert_von = ?37 \
         WHERE id = ?38 AND einsatz_id = ?39",
    );
    let mut nummer = 40;
    if erwartet_geaendert_at.is_some() {
        sql.push_str(" AND geaendert_at = ?40");
        nummer += 1;
    }
    // Spaltennamen nur aus der festen Liste in `altwerte`, nie aus der Anfrage (`feld_cas`).
    let altwerte = altwerte(erwartet);
    sql.push_str(&altwerte.sql_suffix(nummer));
    crate::write_retry!(pool, |conn| {
        let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.as_str()))
            .bind(daten.name.map(|_| 1_i64))
            .bind(daten.name.and_then(|v| v))
            .bind(daten.vorname.map(|_| 1_i64))
            .bind(daten.vorname.and_then(|v| v))
            .bind(daten.geschlecht.map(|_| 1_i64))
            .bind(daten.geschlecht.and_then(|v| v))
            .bind(daten.geburtsdatum.map(|_| 1_i64))
            .bind(daten.geburtsdatum.and_then(|v| v))
            .bind(daten.alter_geschaetzt.map(|_| 1_i64))
            .bind(daten.alter_geschaetzt.and_then(|v| v))
            .bind(daten.herkunft_adresse.map(|_| 1_i64))
            .bind(daten.herkunft_adresse.and_then(|v| v))
            .bind(daten.antreff_ort.map(|_| 1_i64))
            .bind(daten.antreff_ort.and_then(|v| v))
            .bind(daten.melder_kontakt.map(|_| 1_i64))
            .bind(daten.melder_kontakt.and_then(|v| v))
            .bind(daten.notiz.map(|_| 1_i64))
            .bind(daten.notiz.and_then(|v| v))
            .bind(daten.zustand.map(|_| 1_i64))
            .bind(daten.zustand.and_then(|v| v))
            .bind(daten.antreff_lat.map(|_| 1_i64))
            .bind(daten.antreff_lat.and_then(|v| v))
            .bind(daten.antreff_lon.map(|_| 1_i64))
            .bind(daten.antreff_lon.and_then(|v| v))
            .bind(daten.vermisst_seit.map(|_| 1_i64))
            .bind(daten.vermisst_seit.and_then(|v| v))
            .bind(daten.pat_nummer.map(|_| 1_i64))
            .bind(daten.pat_nummer.and_then(|v| v))
            .bind(daten.kontamination.map(|_| 1_i64))
            .bind(daten.kontamination.and_then(|v| v))
            .bind(daten.versorgende_einheit_id.map(|_| 1_i64))
            .bind(daten.versorgende_einheit_id.and_then(|v| v))
            .bind(daten.kostform.map(|_| 1_i64))
            .bind(daten.kostform.and_then(|v| v))
            .bind(daten.unvertraeglichkeiten.map(|_| 1_i64))
            .bind(daten.unvertraeglichkeiten.and_then(|v| v))
            .bind(geaendert_von)
            .bind(person_id)
            .bind(einsatz_id);
        if let Some(stand) = erwartet_geaendert_at {
            q = q.bind(stand);
        }
        q = altwerte.bind_all(q);
        let betroffen = q.execute(&mut *conn).await?.rows_affected();
        if betroffen == 0 {
            // Mit Guard: existiert die Zeile → veralteter Stand (409), sonst fehlt sie (404).
            if erwartet_geaendert_at.is_some() || !altwerte.is_empty() {
                let existiert: Option<i64> = sqlx::query_scalar(
                    "SELECT 1 FROM einsatz_person WHERE id = ? AND einsatz_id = ?",
                )
                .bind(person_id)
                .bind(einsatz_id)
                .fetch_optional(&mut *conn)
                .await?;
                if existiert.is_some() {
                    let meldung = if erwartet_geaendert_at.is_some() {
                        "Der Datensatz wurde zwischenzeitlich geändert. Bitte neu laden."
                    } else {
                        crate::feld_cas::KONFLIKT_MELDUNG
                    };
                    return Err(AppError::Conflict(meldung.into()));
                }
            }
            return Err(AppError::NotFound);
        }
        record_handlung_tx(conn, einsatz_id, person_id).await?;
        Ok(())
    })?;
    laden(pool, einsatz_id, person_id).await
}

/// Setzt den Status (Übergangsvalidierung ist Handler-Aufgabe via
/// `darf_uebergehen`). Setzt `geaendert_at`/`geaendert_von`. `NotFound`, falls
/// nicht zum Einsatz.
///
/// LFH-613 (design.md D4): der Wechsel NACH `vermisst` setzt `vermisst_seit` auf den Zeitpunkt
/// des Wechsels — im selben UPDATE, damit es keinen Zustand „vermisst ohne seit" gibt. Beim
/// Verlassen bleibt der Wert dokumentarisch stehen.
pub async fn setze_status(
    pool: &SqlitePool,
    einsatz_id: i64,
    person_id: i64,
    neuer_status: &str,
    geaendert_von: i64,
) -> Result<(), AppError> {
    let betroffen = crate::write_retry!(pool, |conn| {
        update_status(
            conn,
            einsatz_id,
            person_id,
            None,
            neuer_status,
            geaendert_von,
        )
        .await
    })?;
    if betroffen == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Wie [`setze_status`], aber nur aus dem gelesenen Status `vorher` (CAS, LLH-1425): hat ein
/// paralleler Wechsel ihn inzwischen geändert, ist das 409 und es wird nichts geschrieben. So
/// meldet derselbe Wechsel, etwa auf vermisst, nie zweimal.
pub async fn wechsle_status(
    pool: &SqlitePool,
    einsatz_id: i64,
    person_id: i64,
    vorher: &str,
    neuer_status: &str,
    geaendert_von: i64,
) -> Result<(), AppError> {
    let betroffen = crate::write_retry!(pool, |conn| {
        update_status(
            conn,
            einsatz_id,
            person_id,
            Some(vorher),
            neuer_status,
            geaendert_von,
        )
        .await
    })?;
    if betroffen == 0 {
        // Gibt es die Person, hat sich nur ihr Status inzwischen geändert.
        laden(pool, einsatz_id, person_id).await?;
        return Err(AppError::Conflict(
            "Der Status der Person wurde zwischenzeitlich geändert".into(),
        ));
    }
    Ok(())
}

/// [`wechsle_status`] in einer laufenden Transaktion (LLH-2386): der Wechsel und seine Folgen an
/// einer Betreuungsstelle fallen zusammen oder gar nicht.
pub async fn wechsle_status_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person_id: i64,
    vorher: &str,
    neuer_status: &str,
    geaendert_von: i64,
) -> Result<(), AppError> {
    let betroffen = update_status(
        &mut *conn,
        einsatz_id,
        person_id,
        Some(vorher),
        neuer_status,
        geaendert_von,
    )
    .await?;
    if betroffen == 0 {
        laden_tx(conn, einsatz_id, person_id).await?;
        return Err(AppError::Conflict(
            "Der Status der Person wurde zwischenzeitlich geändert".into(),
        ));
    }
    Ok(())
}

async fn update_status(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person_id: i64,
    vorher: Option<&str>,
    neuer_status: &str,
    geaendert_von: i64,
) -> Result<u64, AppError> {
    let betroffen = sqlx::query(
        "UPDATE einsatz_person SET status = ?1, \
            vermisst_seit = CASE WHEN ?1 = 'vermisst' \
                THEN strftime('%Y-%m-%d %H:%M:%S','now') ELSE vermisst_seit END, \
            geaendert_at = strftime('%Y-%m-%d %H:%M:%S','now'), geaendert_von = ?2 \
         WHERE id = ?3 AND einsatz_id = ?4 AND (?5 IS NULL OR status = ?5)",
    )
    .bind(neuer_status)
    .bind(geaendert_von)
    .bind(person_id)
    .bind(einsatz_id)
    .bind(vorher)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if betroffen > 0 {
        record_handlung_tx(conn, einsatz_id, person_id).await?;
    }
    Ok(betroffen)
}

/// Hält eine Handlung an der Person fest ([`crate::uebernahme::record_handlung_tx`]). Jeder
/// Schreibweg ruft es, der sie oder ihren Verlauf ändert (Sichtung, Verbleib, Notiz, Anhang …);
/// eine erneute Übertragung (`client_id`) nicht. An einer stornierten Person verlängert nichts mehr:
/// ihr Austritt aus der UHS folgt dem Storno ([`crate::uhs::auto_austritt`]), und der beendet die
/// Sache.
pub(crate) async fn record_handlung_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person_id: i64,
) -> Result<(), AppError> {
    let storniert: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM einsatz_person WHERE id = ? AND storniert_at IS NOT NULL)",
    )
    .bind(person_id)
    .fetch_one(&mut *conn)
    .await?;
    if storniert {
        // Den Alarm hat schon der Storno erledigt ([`storniere_tx`]).
        return Ok(());
    }
    crate::uebernahme::record_handlung_tx(
        conn,
        einsatz_id,
        crate::uebernahme::UebernahmeBezugTyp::Person,
        person_id,
        &crate::zeit::jetzt(),
    )
    .await
}

/// Ob die Person noch einen Alarm begründet ([`crate::benachrichtigung::alarm`]): sie ist
/// vermisst und nicht storniert.
pub(crate) async fn has_alarm_ursache_tx(
    conn: &mut SqliteConnection,
    person_id: i64,
) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM einsatz_person \
                        WHERE id = ? AND status = 'vermisst' AND storniert_at IS NULL)",
    )
    .bind(person_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Soft-Delete (Fehleingabe): setzt `storniert_at`. Bleibt referenzierbar (Audit).
/// Fremd → `NotFound`, schon storniert → `Conflict`.
pub async fn storniere(
    pool: &SqlitePool,
    einsatz_id: i64,
    person_id: i64,
    geaendert_von: i64,
) -> Result<(), AppError> {
    storniere_tx(
        &mut *pool.acquire().await?,
        einsatz_id,
        person_id,
        geaendert_von,
    )
    .await
}

/// Storno-Stand einer Person (LLH-1832): fremder Einsatz oder unbekannt → `NotFound`.
pub async fn stand(
    pool: &SqlitePool,
    einsatz_id: i64,
    person_id: i64,
) -> Result<crate::storno::StornoStand, AppError> {
    sqlx::query_as::<_, crate::storno::StornoStand>(
        "SELECT p.storniert_at, b.anzeigename AS storniert_von_name \
         FROM einsatz_person p LEFT JOIN benutzer b ON b.id = p.storniert_von \
         WHERE p.id = ? AND p.einsatz_id = ?",
    )
    .bind(person_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)
}

/// [`storniere`] in einer laufenden Transaktion (LLH-1612: samt Nachführen der Belegung).
pub async fn storniere_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person_id: i64,
    geaendert_von: i64,
) -> Result<(), AppError> {
    crate::storno::storniere(
        &mut *conn,
        "einsatz_person",
        "einsatz_id",
        einsatz_id,
        person_id,
        crate::storno::Vermerk::GeaendertUndStorniert(geaendert_von),
        Some("Person ist bereits storniert"),
    )
    .await?;
    crate::benachrichtigung::alarm::reconcile_tx(
        conn,
        einsatz_id,
        crate::uebernahme::UebernahmeBezugTyp::Person,
        person_id,
        &crate::zeit::jetzt(),
    )
    .await
}

/// „davon namentlich“ je Betreuungsstelle (LFH-674, design.md D4): Zahl der nicht
/// stornierten Personen, deren JÜNGSTER Verbleib `notunterkunft` mit Verweis auf die Stelle
/// ist, als `(stelle_id, anzahl)` nur für nicht stornierte Stellen mit mindestens einer Person.
///
/// Liest den Verbleib-Cache an der Person, in dem „jüngster Verbleib“ schon aufgelöst ist.
/// Steht bewusst NICHT in `betreuung::repo::uebersicht`: deren zweiter Konsument ist der
/// gesicherte Lagestand, und eine Personenzahl darf dort weder landen noch in eine Summe
/// eingehen. Ob der Lesende die Zahl sehen darf, entscheidet die Route.
pub async fn namentlich_je_stelle(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Vec<(i64, i64)>, AppError> {
    // Der Join hält die Zusage „je nicht stornierter Stelle“ serverseitig, statt sie der
    // Oberfläche zu überlassen (die stornierte Stellen nur mangels Zeile nicht zeigt).
    Ok(sqlx::query_as(
        "SELECT p.aktuelle_verbleib_betreuungsstelle_id, COUNT(*) FROM einsatz_person p \
         JOIN betreuungsstelle s ON s.id = p.aktuelle_verbleib_betreuungsstelle_id \
              AND s.einsatz_id = p.einsatz_id AND s.storniert_at IS NULL \
         WHERE p.einsatz_id = ? AND p.storniert_at IS NULL \
           AND p.aktuelle_verbleib_art = 'notunterkunft' \
         GROUP BY p.aktuelle_verbleib_betreuungsstelle_id \
         ORDER BY p.aktuelle_verbleib_betreuungsstelle_id",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_pool;
    use crate::person::PersonStatus;
    use sqlx::SqlitePool;

    /// Minimal-Setup: eine Org, ein Benutzer, ein aktiver Einsatz. Liefert (benutzer_id, einsatz_id).
    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Test-Orga')")
            .execute(pool)
            .await
            .unwrap();
        let benutzer_id: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, aktiv) \
             VALUES (1, 'A', 'a', 'h', 'keiner', 'keine', 1) RETURNING id")
            .fetch_one(pool).await.unwrap();
        let einsatz_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung, status, begonnen_at) \
             VALUES (1, 'Lage', 'aktiv', '2026-05-27') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        (benutzer_id, einsatz_id)
    }

    fn leere_daten<'a>() -> NeueDaten<'a> {
        NeueDaten {
            name: None,
            vorname: None,
            geschlecht: None,
            geburtsdatum: None,
            alter_geschaetzt: None,
            herkunft_adresse: None,
            antreff_ort: None,
            melder_kontakt: None,
            notiz: None,
            zustand: None,
            antreff_lat: None,
            antreff_lon: None,
            vermisst_seit: None,
            versorgende_einheit_id: None,
            meldung_id: None,
        }
    }

    /// Zwei gleichzeitige Stornos derselben Person: genau einer setzt `storniert_at`, der
    /// andere bekommt 409 — die Bedingung sitzt im UPDATE, nicht in einer Vorabprüfung.
    #[tokio::test]
    async fn gleichzeitiger_doppel_storno_gewinnt_genau_einmal() {
        let (_dir, pool) = crate::db::test_pool_datei().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();

        let (erst, zweit) =
            tokio::join!(storniere(&pool, e, p.id, b), storniere(&pool, e, p.id, b));
        let ergebnisse = [erst, zweit];
        assert_eq!(ergebnisse.iter().filter(|r| r.is_ok()).count(), 1);
        assert!(ergebnisse.iter().any(|r| matches!(
            r,
            Err(AppError::Conflict(m)) if m == "Person ist bereits storniert"
        )));

        let err = storniere(&pool, e + 1, p.id, b).await.unwrap_err();
        assert!(
            matches!(err, AppError::NotFound),
            "fremder Einsatz: {err:?}"
        );
    }

    #[tokio::test]
    async fn registrier_nr_ist_fortlaufend_und_zaehlt_stornierte_mit() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p1 = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        assert_eq!(p1.registrier_nr, 1);
        assert_eq!(p1.status, PersonStatus::Erfasst);
        storniere(&pool, e, p1.id, b).await.unwrap();
        let p2 = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        assert_eq!(p2.registrier_nr, 2, "Soft-Delete recycelt keine Nummern");
    }

    #[tokio::test]
    async fn client_id_replay_bleibt_eine_person_mit_initialstatus() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let mut tx = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
        let (id1, reg1, neu1) = anlegen_tx_mit_optionen(
            &mut tx,
            e,
            b,
            "vermisst",
            Some("offline-person-1"),
            None,
            leere_daten(),
        )
        .await
        .unwrap();
        tx.commit().await.unwrap();

        let mut tx = pool.begin_with("BEGIN IMMEDIATE").await.unwrap();
        let (id2, reg2, neu2) = anlegen_tx_mit_optionen(
            &mut tx,
            e,
            b,
            "vermisst",
            Some("offline-person-1"),
            None,
            leere_daten(),
        )
        .await
        .unwrap();
        tx.commit().await.unwrap();

        assert!(neu1);
        assert!(!neu2);
        assert_eq!((id2, reg2), (id1, reg1));
        let person = laden(&pool, e, id1).await.unwrap();
        assert_eq!(person.status, PersonStatus::Vermisst);
        assert_eq!(liste(&pool, e, None).await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn storno_haelt_fest_wer_storniert_hat() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        assert_eq!(
            laden(&pool, e, p.id).await.unwrap().storniert_von_name,
            None
        );
        storniere(&pool, e, p.id, b).await.unwrap();
        let detail = laden(&pool, e, p.id).await.unwrap();
        assert_eq!(detail.storniert_von, Some(b));
        assert_eq!(detail.storniert_von_name.as_deref(), Some("A"));
    }

    #[tokio::test]
    async fn liste_blendet_stornierte_aus_detail_zeigt_sie() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p1 = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        storniere(&pool, e, p1.id, b).await.unwrap();
        let liste = liste(&pool, e, None).await.unwrap();
        assert!(liste.is_empty(), "stornierte Person nicht in der Liste");
        let detail = laden(&pool, e, p1.id).await.unwrap();
        assert!(
            detail.storniert_at.is_some(),
            "Detail liefert stornierte Person mit Zeitstempel"
        );
    }

    #[tokio::test]
    async fn liste_filtert_nach_status() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p1 = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        setze_status(&pool, e, p1.id, "vermisst", b).await.unwrap();
        let _p2 = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        let vermisste = liste(&pool, e, Some("vermisst")).await.unwrap();
        assert_eq!(vermisste.len(), 1);
        assert_eq!(vermisste[0].status, PersonStatus::Vermisst);
        let erfasste = liste(&pool, e, Some("erfasst")).await.unwrap();
        assert_eq!(erfasste.len(), 1);
    }

    /// LLH-1425: der Wechsel gelingt nur aus dem gelesenen Status. Zwei gleichzeitige Wechsel
    /// auf vermisst lesen beide `erfasst`; der zweite trifft keine Zeile mehr und ist 409, also
    /// meldet nur einer. Unbekannte Person bleibt 404.
    #[tokio::test]
    async fn wechsle_status_nur_aus_dem_gelesenen_status() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        wechsle_status(&pool, e, p.id, "erfasst", "vermisst", b)
            .await
            .unwrap();
        let err = wechsle_status(&pool, e, p.id, "erfasst", "vermisst", b)
            .await
            .expect_err("Status inzwischen geändert");
        assert!(matches!(err, AppError::Conflict(_)), "{err:?}");
        assert_eq!(
            laden(&pool, e, p.id).await.unwrap().status,
            PersonStatus::Vermisst
        );
        let err = wechsle_status(&pool, e, p.id + 99, "erfasst", "vermisst", b)
            .await
            .expect_err("unbekannt");
        assert!(matches!(err, AppError::NotFound), "{err:?}");
    }

    #[tokio::test]
    async fn anlegen_und_aktualisieren_setzt_felder() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(
            &pool,
            e,
            b,
            NeueDaten {
                name: Some("Mustermann"),
                vorname: Some("Max"),
                geschlecht: Some("maennlich"),
                antreff_ort: Some("Brücke"),
                ..leere_daten()
            },
        )
        .await
        .unwrap();
        assert_eq!(p.name.as_deref(), Some("Mustermann"));
        let aktualisiert = aktualisiere(
            &pool,
            e,
            p.id,
            b,
            None,
            &PatchDaten::default(),
            PatchDaten {
                notiz: Some(Some("blutet")),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(aktualisiert.notiz.as_deref(), Some("blutet"));
        assert_eq!(
            aktualisiert.name.as_deref(),
            Some("Mustermann"),
            "ungesetzte Felder bleiben"
        );
    }

    /// Je Spalte ein eigener Wert: lat ≠ lon, Texte mit dem Spaltennamen, damit ein Tausch
    /// gleichtypiger Nachbarn auffällt.
    fn jede_spalte_distinkt() -> PatchDaten<'static> {
        PatchDaten {
            name: Some(Some("W-name")),
            vorname: Some(Some("W-vorname")),
            geschlecht: Some(Some("weiblich")),
            geburtsdatum: Some(Some("1990-01-01")),
            alter_geschaetzt: Some(Some(42)),
            herkunft_adresse: Some(Some("W-herkunft")),
            antreff_ort: Some(Some("W-antreff")),
            melder_kontakt: Some(Some("W-melder")),
            notiz: Some(Some("W-notiz")),
            zustand: Some(Some("W-zustand")),
            antreff_lat: Some(Some(52.25)),
            antreff_lon: Some(Some(9.125)),
            vermisst_seit: Some(Some("2026-09-22 06:00:00")),
            pat_nummer: Some(Some("W-pat")),
            kostform: Some(Some("vegan")),
            unvertraeglichkeiten: Some(Some("W-unvertraeglichkeiten")),
            kontamination: Some(Some(true)),
            // Ein Verweis braucht eine Einheit im Einsatz; Feld-CAS mit dem Nachbarn `kontamination` in
            // `tests/person_einheit_meldung.rs` (LLH-1567).
            versorgende_einheit_id: None,
        }
    }

    /// Feld-CAS (LLH-1103, design.md D1): jede erwartete Spalte wird mit IHREM Wert verglichen.
    /// Erst alle fünfzehn Altwerte zusammen mit dem Zeilen-CAS (`geaendert_at` als `?34`, die
    /// Altwerte dahinter): das schreibt nur, wenn jede Bedingung ihren eigenen Bind bekommt.
    /// Dann je Spalte allein der Wert des Nachbarn: das muss 409 sein, sonst fehlt die Bedingung
    /// dieser Spalte oder sie liest einen fremden Bind. Mutationsprobe: im Suffix zwei
    /// Spaltennamen tauschen (etwa `melder_kontakt`/`notiz`) → der erste Schritt wird 409 und rot;
    /// eine Spalte aus dem Suffix streichen → ihr Fall im zweiten Schritt schreibt und wird rot.
    #[tokio::test]
    async fn aktualisiere_vergleicht_jede_erwartete_spalte_an_ihrem_platz() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        let p = aktualisiere(
            &pool,
            e,
            p.id,
            b,
            None,
            &PatchDaten::default(),
            jede_spalte_distinkt(),
        )
        .await
        .unwrap();

        aktualisiere(
            &pool,
            e,
            p.id,
            b,
            Some(&p.geaendert_at),
            &jede_spalte_distinkt(),
            PatchDaten {
                notiz: Some(Some("W-notiz")),
                ..PatchDaten::default()
            },
        )
        .await
        .expect("alle Altwerte stimmen");

        let falsch: [(&str, PatchDaten<'static>); 15] = [
            (
                "name",
                PatchDaten {
                    name: Some(Some("W-vorname")),
                    ..Default::default()
                },
            ),
            (
                "vorname",
                PatchDaten {
                    vorname: Some(Some("W-name")),
                    ..Default::default()
                },
            ),
            (
                "geschlecht",
                PatchDaten {
                    geschlecht: Some(Some("maennlich")),
                    ..Default::default()
                },
            ),
            (
                "geburtsdatum",
                PatchDaten {
                    geburtsdatum: Some(Some("weiblich")),
                    ..Default::default()
                },
            ),
            (
                "alter_geschaetzt",
                PatchDaten {
                    alter_geschaetzt: Some(Some(43)),
                    ..Default::default()
                },
            ),
            (
                "herkunft_adresse",
                PatchDaten {
                    herkunft_adresse: Some(Some("W-antreff")),
                    ..Default::default()
                },
            ),
            (
                "antreff_ort",
                PatchDaten {
                    antreff_ort: Some(Some("W-herkunft")),
                    ..Default::default()
                },
            ),
            (
                "melder_kontakt",
                PatchDaten {
                    melder_kontakt: Some(Some("W-notiz")),
                    ..Default::default()
                },
            ),
            (
                "notiz",
                PatchDaten {
                    notiz: Some(Some("W-melder")),
                    ..Default::default()
                },
            ),
            (
                "zustand",
                PatchDaten {
                    zustand: Some(Some("W-notiz")),
                    ..Default::default()
                },
            ),
            (
                "antreff_lat",
                PatchDaten {
                    antreff_lat: Some(Some(9.125)),
                    ..Default::default()
                },
            ),
            (
                "antreff_lon",
                PatchDaten {
                    antreff_lon: Some(Some(52.25)),
                    ..Default::default()
                },
            ),
            (
                "vermisst_seit",
                PatchDaten {
                    vermisst_seit: Some(Some("W-pat")),
                    ..Default::default()
                },
            ),
            (
                "pat_nummer",
                PatchDaten {
                    pat_nummer: Some(Some("2026-09-22 06:00:00")),
                    ..Default::default()
                },
            ),
            (
                "kontamination",
                PatchDaten {
                    kontamination: Some(Some(false)),
                    ..Default::default()
                },
            ),
        ];
        for (spalte, erwartet) in &falsch {
            let err = aktualisiere(
                &pool,
                e,
                p.id,
                b,
                None,
                erwartet,
                PatchDaten {
                    notiz: Some(Some("X")),
                    ..PatchDaten::default()
                },
            )
            .await
            .unwrap_err();
            assert!(
                matches!(err, AppError::Conflict(_)),
                "{spalte}: falscher Altwert muss 409 sein, war: {err:?}"
            );
        }
        assert_eq!(
            laden(&pool, e, p.id).await.unwrap().notiz.as_deref(),
            Some("W-notiz"),
            "kein Konflikt hat geschrieben"
        );

        // Leer erwartet trifft nur NULL (`IS`, nicht `=`).
        let err = aktualisiere(
            &pool,
            e,
            p.id,
            b,
            None,
            &PatchDaten {
                name: Some(None),
                ..PatchDaten::default()
            },
            PatchDaten::default(),
        )
        .await
        .unwrap_err();
        assert!(matches!(err, AppError::Conflict(_)), "{err:?}");
        let q = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        aktualisiere(
            &pool,
            e,
            q.id,
            b,
            None,
            &PatchDaten {
                name: Some(None),
                ..PatchDaten::default()
            },
            PatchDaten {
                name: Some(Some("Neu")),
                ..PatchDaten::default()
            },
        )
        .await
        .expect("leer erwartet, leer vorgefunden");

        // Unbekannte Person mit Feld-CAS bleibt 404.
        let err = aktualisiere(
            &pool,
            e,
            999_999,
            b,
            None,
            &PatchDaten {
                name: Some(None),
                ..PatchDaten::default()
            },
            PatchDaten::default(),
        )
        .await
        .unwrap_err();
        assert!(matches!(err, AppError::NotFound), "{err:?}");
    }

    /// Jede Spalte landet an ihrem Platz — der einzige Schutz gegen ein STILLES Vertauschen
    /// gleichtypiger Nachbarspalten (name↔vorname, melder_kontakt↔notiz) durch eine falsche
    /// Bind-Reihenfolge. Alle dreizehn Felder bekommen distinkte Werte (lat ≠ lon, damit ein
    /// Tausch der beiden REAL-Nachbarn auffällt), danach wird jede Spalte einzeln geprüft.
    ///
    /// Bewusst VOR dem Tri-State-Umbau (LFH-266/F12) geschrieben und gegen das damalige
    /// COALESCE-UPDATE grün gelaufen: nur so belegt er, dass die Zuordnung schon vorher
    /// stimmte und der Umbau sie nicht verschoben hat. Ein Test, der nur ein Feld setzt,
    /// fängt diese Fehlerklasse nie — sie erzeugt weder Compile- noch Laufzeitfehler.
    #[tokio::test]
    async fn aktualisiere_setzt_jede_spalte_an_ihren_platz() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();

        let a = aktualisiere(
            &pool,
            e,
            p.id,
            b,
            None,
            &PatchDaten::default(),
            jede_spalte_distinkt(),
        )
        .await
        .unwrap();

        assert_eq!(a.name.as_deref(), Some("W-name"));
        assert_eq!(a.vorname.as_deref(), Some("W-vorname"));
        assert_eq!(a.geschlecht, Some(crate::person::Geschlecht::Weiblich));
        assert_eq!(a.geburtsdatum.as_deref(), Some("1990-01-01"));
        assert_eq!(a.alter_geschaetzt, Some(42));
        assert_eq!(a.herkunft_adresse.as_deref(), Some("W-herkunft"));
        assert_eq!(a.antreff_ort.as_deref(), Some("W-antreff"));
        assert_eq!(a.melder_kontakt.as_deref(), Some("W-melder"));
        assert_eq!(a.notiz.as_deref(), Some("W-notiz"));
        assert_eq!(a.zustand.as_deref(), Some("W-zustand"));
        assert_eq!(a.antreff_lat, Some(52.25));
        assert_eq!(a.antreff_lon, Some(9.125));
        assert_eq!(a.vermisst_seit.as_deref(), Some("2026-09-22 06:00:00"));
        assert_eq!(a.pat_nummer.as_deref(), Some("W-pat"));
        assert_eq!(a.kontamination, Some(true));
        assert_eq!(a.kostform, Some(crate::person::Kostform::Vegan));
        assert_eq!(
            a.unvertraeglichkeiten.as_deref(),
            Some("W-unvertraeglichkeiten")
        );
    }

    /// LFH-266/F12: `Some(None)` leert eine Spalte, `None` lässt sie unverändert.
    ///
    /// Vor dem Umbau war das nicht einmal ausdrückbar (`PatchDaten` trug `Option<&str>`) —
    /// genau das war der Defekt: die PII-Felder einer erfassten Person ließen sich nach einer
    /// Falscheingabe über die API nie wieder leeren, der Server bestätigte 200 und behielt
    /// still den Altwert (DSGVO-Berichtigung, Art. 16).
    #[tokio::test]
    async fn aktualisiere_leert_felder_bei_some_none() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(
            &pool,
            e,
            b,
            NeueDaten {
                name: Some("Mustermann"),
                melder_kontakt: Some("0170-1234"),
                notiz: Some("Notiz"),
                ..leere_daten()
            },
        )
        .await
        .unwrap();

        // Explizites Leeren.
        let a = aktualisiere(
            &pool,
            e,
            p.id,
            b,
            None,
            &PatchDaten::default(),
            PatchDaten {
                melder_kontakt: Some(None),
                notiz: Some(None),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(a.melder_kontakt, None, "Some(None) leert das Feld");
        assert_eq!(a.notiz, None, "Some(None) leert das Feld");
        assert_eq!(
            a.name.as_deref(),
            Some("Mustermann"),
            "nicht genanntes Feld bleibt unverändert"
        );

        // Gegenprobe: ein leerer Patch darf NICHTS leeren.
        let b2 = aktualisiere(
            &pool,
            e,
            p.id,
            b,
            None,
            &PatchDaten::default(),
            PatchDaten::default(),
        )
        .await
        .unwrap();
        assert_eq!(
            b2.name.as_deref(),
            Some("Mustermann"),
            "leerer Patch lässt alle Felder stehen"
        );
    }

    /// Der CHECK auf `geschlecht` in migrations/0020 hat kein `IS NULL OR` — trotzdem ist ein
    /// Reset auf NULL erlaubt, weil SQLite einen CHECK mit NULL-Ergebnis als erfüllt wertet
    /// (`NULL IN (…)` ist NULL, nicht false). Der Test hält das fest, damit niemand später
    /// eine überflüssige Migration zum „Reparieren" des CHECKs baut.
    #[tokio::test]
    async fn geschlecht_laesst_sich_auf_null_zuruecksetzen() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(
            &pool,
            e,
            b,
            NeueDaten {
                geschlecht: Some("divers"),
                ..leere_daten()
            },
        )
        .await
        .unwrap();

        let a = aktualisiere(
            &pool,
            e,
            p.id,
            b,
            None,
            &PatchDaten::default(),
            PatchDaten {
                geschlecht: Some(None),
                ..PatchDaten::default()
            },
        )
        .await
        .expect("NULL verletzt den CHECK nicht");
        assert_eq!(a.geschlecht, None);
    }

    /// LFH-241/F10: optimistisches Lock über `geaendert_at`. Deterministische Zeitstempel
    /// (nicht `now`) vermeiden das 1s-Aliasing im Test.
    #[tokio::test]
    async fn aktualisiere_optimistisches_lock_ueber_geaendert_at() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        // Bekannten, klar von „jetzt" verschiedenen Stand setzen.
        sqlx::query("UPDATE einsatz_person SET geaendert_at = '2000-01-01 00:00:00' WHERE id = ?")
            .bind(p.id)
            .execute(&pool)
            .await
            .unwrap();
        let stand = "2000-01-01 00:00:00";

        // Korrekter Stand → Erfolg (und bumpt geaendert_at auf „jetzt").
        aktualisiere(
            &pool,
            e,
            p.id,
            b,
            Some(stand),
            &PatchDaten::default(),
            PatchDaten {
                notiz: Some(Some("A")),
                ..PatchDaten::default()
            },
        )
        .await
        .expect("korrekter Stand muss durchgehen");

        // Derselbe (jetzt veraltete) Stand → Conflict, kein Overwrite.
        let err = aktualisiere(
            &pool,
            e,
            p.id,
            b,
            Some(stand),
            &PatchDaten::default(),
            PatchDaten {
                notiz: Some(Some("B")),
                ..PatchDaten::default()
            },
        )
        .await
        .unwrap_err();
        assert!(
            matches!(err, AppError::Conflict(_)),
            "veralteter Stand muss 409 (Conflict) sein, war: {err:?}"
        );
        let jetzt = laden(&pool, e, p.id).await.unwrap();
        assert_eq!(
            jetzt.notiz.as_deref(),
            Some("A"),
            "Konflikt darf den Overwrite nicht durchlassen"
        );

        // Ohne Stand (None) = bewusstes Overwrite (Escape-Hatch) → Erfolg.
        aktualisiere(
            &pool,
            e,
            p.id,
            b,
            None,
            &PatchDaten::default(),
            PatchDaten {
                notiz: Some(Some("C")),
                ..PatchDaten::default()
            },
        )
        .await
        .expect("None-Stand = Overwrite muss durchgehen");

        // Falsche id trotz Stand → NotFound (nicht Conflict).
        let err = aktualisiere(
            &pool,
            e,
            999_999,
            b,
            Some(stand),
            &PatchDaten::default(),
            PatchDaten::default(),
        )
        .await
        .unwrap_err();
        assert!(
            matches!(err, AppError::NotFound),
            "unbekannte id muss 404 bleiben, war: {err:?}"
        );
    }

    #[tokio::test]
    async fn laden_fremder_einsatz_ist_notfound() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        let err = laden(&pool, 999, p.id).await.unwrap_err();
        assert!(matches!(err, crate::error::AppError::NotFound));
    }

    #[tokio::test]
    async fn neue_person_hat_leeren_med_cache() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        let detail = laden(&pool, e, p.id).await.unwrap();
        assert!(detail.aktuelle_sichtung.is_none(), "ungesichtet = NULL");
        assert!(detail.aktuelle_sichtung_at.is_none());
        assert!(
            detail.aktueller_verbleib.is_none(),
            "kein Verbleib = vor Ort"
        );
    }

    /// LFH-674, Spec-Szenario „Zählung an der Stelle“: drei mit Stelle 7, einer davon
    /// storniert, ein vierter zuletzt entlassen → 2. Eine Stelle ohne Person fehlt.
    #[tokio::test]
    async fn namentlich_je_stelle_zaehlt_juengsten_verbleib_ohne_stornierte() {
        use crate::person::verbleib_repo::{erfassen, VerbleibDaten};
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let stelle = |bez: &'static str| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, i64>(
                    "INSERT INTO betreuungsstelle (einsatz_id, bezeichnung, art, angelegt_von_id) \
                     VALUES (?, ?, 'notunterkunft', ?) RETURNING id",
                )
                .bind(e)
                .bind(bez)
                .bind(b)
                .fetch_one(&pool)
                .await
                .unwrap()
            }
        };
        let nord = stelle("Nord").await;
        let _leer = stelle("Leer").await;
        let nu = |id| VerbleibDaten {
            art: "notunterkunft",
            betreuungsstelle_id: Some(id),
            ..VerbleibDaten::default()
        };
        let mut personen = Vec::new();
        for _ in 0..4 {
            let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();
            erfassen(&pool, e, p.id, nu(nord), b).await.unwrap();
            personen.push(p.id);
        }
        storniere(&pool, e, personen[2], b).await.unwrap();
        erfassen(
            &pool,
            e,
            personen[3],
            VerbleibDaten {
                art: "entlassung",
                betreuungsstelle_id: None,
                bestaetigung: None,
                ..nu(nord)
            },
            b,
        )
        .await
        .unwrap();

        assert_eq!(
            namentlich_je_stelle(&pool, e).await.unwrap(),
            vec![(nord, 2)],
            "stornierte und weiterverbrachte Personen zählen nicht; leere Stelle fehlt"
        );
        // Eine stornierte Stelle fällt ganz heraus, obwohl der Verweis stehen bleibt.
        sqlx::query(
            "UPDATE betreuungsstelle SET storniert_at = '2026-09-24 12:00:00' WHERE id = ?",
        )
        .bind(nord)
        .execute(&pool)
        .await
        .unwrap();
        assert!(namentlich_je_stelle(&pool, e).await.unwrap().is_empty());
        assert!(namentlich_je_stelle(&pool, 999).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn verweis_im_cache_fehlt_ohne_wert_in_der_anzeige() {
        let pool = test_pool().await;
        let (b, e) = setup(&pool).await;
        let p = anlegen(&pool, e, b, leere_daten()).await.unwrap();
        let json = serde_json::to_value(laden(&pool, e, p.id).await.unwrap()).unwrap();
        assert!(!json
            .as_object()
            .unwrap()
            .contains_key("aktuelle_verbleib_betreuungsstelle_id"));
    }
}
