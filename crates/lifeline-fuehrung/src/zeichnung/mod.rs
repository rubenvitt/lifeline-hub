//! Zeichnungen ohne Einsatz (ADR-0181, ADR-0182): Flächen, Linien und freie taktische Zeichen,
//! die an einer Planung (LLH-2582, `planung_zone`/`planung_zeichen`) oder an einer Skizze der
//! Karte ohne Einsatz (LLH-2583, `skizze_zone`/`skizze_zeichen`) liegen.
//!
//! **Ein Kern, zwei Ablagen.** Beide Tabellenpaare haben dieselben Spalten bis auf den Besitzer
//! (`planung_id`, `skizze_id`). Typ × Geometrie, Stützpunkte, Kreis, Farbe und Grenzen prüft
//! dieser Kern einmal, mit denselben Bausteinen wie am Einsatz ([`crate::lage_zone`]). Nur reine
//! Zeichnung (Entscheidung Ruben, 12.12.2026): Gefahrengebiet und Evakuierungsbezirk gibt es nur
//! im Einsatz (422).
//!
//! Die Schreibwege hier laufen in der Transaktion des Aufrufers; ob die Ablage schreibbar ist
//! (Planung nicht übernommen, Skizze des Benutzers), prüft der Besitzer davor in derselben
//! Transaktion ([`crate::planung::repo::schreibbar_tx`], [`crate::skizze::repo::schreibbar_tx`]).
//!
//! Tabellen- und Spaltennamen kommen nur aus [`Ablage`] (compile-time-Konstanten, nie Eingabe),
//! daher ist `sqlx::AssertSqlSafe` hier injektionssicher; Werte werden gebunden.

use sqlx::SqliteConnection;

use crate::abloesung::schichtplan::uebernahme::{PaketZeichen, PaketZone};
use crate::error::AppError;
use crate::lage_zone::{self, Kreis, LageZoneTyp};

/// Höchstzahl der Flächen und Linien je Ablage (422 darüber).
pub const ZONEN_MAX: i64 = 500;
/// Höchstzahl der freien Zeichen je Ablage (422 darüber).
pub const ZEICHEN_MAX: i64 = 500;
/// Bezeichnung eines freien Zeichens; so lang wie die einer Zone.
pub const ZEICHEN_LABEL_MAX: usize = lage_zone::LABEL_MAX;

/// Wo eine Zeichnung ohne Einsatz liegt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ablage {
    /// An einer Planung (LLH-2582); die Übernahme bringt sie in den Einsatz.
    Planung(i64),
    /// An einer Skizze der Karte ohne Einsatz (LLH-2583).
    Skizze(i64),
}

impl Ablage {
    fn zonen_tabelle(self) -> &'static str {
        match self {
            Ablage::Planung(_) => "planung_zone",
            Ablage::Skizze(_) => "skizze_zone",
        }
    }

    fn zeichen_tabelle(self) -> &'static str {
        match self {
            Ablage::Planung(_) => "planung_zeichen",
            Ablage::Skizze(_) => "skizze_zeichen",
        }
    }

    fn spalte(self) -> &'static str {
        match self {
            Ablage::Planung(_) => "planung_id",
            Ablage::Skizze(_) => "skizze_id",
        }
    }

    fn id(self) -> i64 {
        match self {
            Ablage::Planung(id) | Ablage::Skizze(id) => id,
        }
    }

    /// Satzanfang für Grenzmeldungen: „Eine Planung hat höchstens …“.
    fn wer(self) -> &'static str {
        match self {
            Ablage::Planung(_) => "Eine Planung",
            Ablage::Skizze(_) => "Eine Skizze",
        }
    }
}

/// Ob es den Zonentyp ohne Einsatz gibt: nur reine Zeichnung, ohne Matrix und Bezirk.
pub fn typ_ohne_einsatz(typ: LageZoneTyp) -> bool {
    matches!(
        typ,
        LageZoneTyp::Absperrbereich
            | LageZoneTyp::Absperrgrenze
            | LageZoneTyp::Sperrgebiet
            | LageZoneTyp::FreieSkizze
    )
}

/// Prüft einen Zonentyp ohne Einsatz: unbekannt 400 (Feld), Gefahrengebiet oder
/// Evakuierungsbezirk 422 (gibt es nur im Einsatz).
pub fn pruefe_typ(typ: &str) -> Result<LageZoneTyp, AppError> {
    let t = crate::routen_support::parse_enum(
        LageZoneTyp::parse,
        typ,
        format!("Unbekannter Zonen-Typ: {typ}"),
    )?;
    if !typ_ohne_einsatz(t) {
        return Err(AppError::UnprocessableEntity(format!(
            "{} gibt es nur im Einsatz",
            lage_zone::typ_label(typ)
        )));
    }
    Ok(t)
}

// ---------------------------------------------------------------------------------------------
// Zeilen
// ---------------------------------------------------------------------------------------------

/// Eine gespeicherte Fläche oder Linie; `besitzer_id` ist die Planung bzw. die Skizze.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ZonenZeile {
    pub id: i64,
    pub besitzer_id: i64,
    #[sqlx(try_from = "String")]
    pub typ: LageZoneTyp,
    pub geometrie_typ: String,
    pub geometrie: String,
    pub label: Option<String>,
    pub farbe: Option<String>,
    pub notiz: Option<String>,
    pub kreis_mitte_lat: Option<f64>,
    pub kreis_mitte_lon: Option<f64>,
    pub kreis_radius_m: Option<f64>,
    pub erstellt_at: String,
    pub geaendert_at: String,
}

impl ZonenZeile {
    /// Kreis um einen Punkt: alle drei Angaben gesetzt, sonst keiner.
    pub fn kreis(&self) -> Option<Kreis> {
        match (
            self.kreis_mitte_lat,
            self.kreis_mitte_lon,
            self.kreis_radius_m,
        ) {
            (Some(mitte_lat), Some(mitte_lon), Some(radius_m)) => Some(Kreis {
                mitte_lat,
                mitte_lon,
                radius_m,
            }),
            _ => None,
        }
    }
}

/// Ein gespeichertes freies Zeichen; `besitzer_id` ist die Planung bzw. die Skizze.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ZeichenZeile {
    pub id: i64,
    pub besitzer_id: i64,
    pub lat: f64,
    pub lon: f64,
    pub zeichen_spec: String,
    pub label: Option<String>,
    pub erstellt_at: String,
    pub geaendert_at: String,
}

const ZONE_SPALTEN: &str = "id, typ, geometrie_typ, geometrie, label, farbe, notiz, \
    kreis_mitte_lat, kreis_mitte_lon, kreis_radius_m, erstellt_at, geaendert_at";

const ZEICHEN_SPALTEN: &str = "id, lat, lon, zeichen_spec, label, erstellt_at, geaendert_at";

/// Alle Flächen und Linien der Ablage, älteste zuerst. Den Zugriff prüft der Aufrufer.
pub async fn zonen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
) -> Result<Vec<ZonenZeile>, AppError> {
    Ok(sqlx::query_as::<_, ZonenZeile>(sqlx::AssertSqlSafe(format!(
        "SELECT {ZONE_SPALTEN}, {spalte} AS besitzer_id FROM {tabelle} \
         WHERE {spalte} = ? ORDER BY id",
        spalte = ablage.spalte(),
        tabelle = ablage.zonen_tabelle(),
    )))
    .bind(ablage.id())
    .fetch_all(&mut *conn)
    .await?)
}

/// Alle freien Zeichen der Ablage, älteste zuerst. Den Zugriff prüft der Aufrufer.
pub async fn zeichen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
) -> Result<Vec<ZeichenZeile>, AppError> {
    Ok(
        sqlx::query_as::<_, ZeichenZeile>(sqlx::AssertSqlSafe(format!(
            "SELECT {ZEICHEN_SPALTEN}, {spalte} AS besitzer_id FROM {tabelle} \
         WHERE {spalte} = ? ORDER BY id",
            spalte = ablage.spalte(),
            tabelle = ablage.zeichen_tabelle(),
        )))
        .bind(ablage.id())
        .fetch_all(&mut *conn)
        .await?,
    )
}

async fn zone_laden_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    id: i64,
) -> Result<ZonenZeile, AppError> {
    sqlx::query_as::<_, ZonenZeile>(sqlx::AssertSqlSafe(format!(
        "SELECT {ZONE_SPALTEN}, {spalte} AS besitzer_id FROM {tabelle} \
         WHERE id = ? AND {spalte} = ?",
        spalte = ablage.spalte(),
        tabelle = ablage.zonen_tabelle(),
    )))
    .bind(id)
    .bind(ablage.id())
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

async fn zeichen_laden_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    id: i64,
) -> Result<ZeichenZeile, AppError> {
    sqlx::query_as::<_, ZeichenZeile>(sqlx::AssertSqlSafe(format!(
        "SELECT {ZEICHEN_SPALTEN}, {spalte} AS besitzer_id FROM {tabelle} \
         WHERE id = ? AND {spalte} = ?",
        spalte = ablage.spalte(),
        tabelle = ablage.zeichen_tabelle(),
    )))
    .bind(id)
    .bind(ablage.id())
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

async fn anzahl_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    tabelle: &'static str,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT COUNT(*) FROM {tabelle} WHERE {spalte} = ?",
        spalte = ablage.spalte(),
    )))
    .bind(ablage.id())
    .fetch_one(&mut *conn)
    .await?)
}

/// 422, wenn `dazu` neue Zonen und Zeichen die Grenzen der Ablage überschritten.
async fn pruefe_platz_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    zonen_dazu: i64,
    zeichen_dazu: i64,
) -> Result<(), AppError> {
    if zonen_dazu > 0
        && anzahl_tx(conn, ablage, ablage.zonen_tabelle()).await? + zonen_dazu > ZONEN_MAX
    {
        return Err(AppError::UnprocessableEntity(format!(
            "{} hat höchstens {ZONEN_MAX} Flächen und Linien",
            ablage.wer()
        )));
    }
    if zeichen_dazu > 0
        && anzahl_tx(conn, ablage, ablage.zeichen_tabelle()).await? + zeichen_dazu > ZEICHEN_MAX
    {
        return Err(AppError::UnprocessableEntity(format!(
            "{} hat höchstens {ZEICHEN_MAX} freie Zeichen",
            ablage.wer()
        )));
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Flächen und Linien schreiben
// ---------------------------------------------------------------------------------------------

/// Eine neue Zone, geprüft und normalisiert von der Route (`routes::zeichnung`): Typ ohne
/// Einsatz, Geometrie (oder die Kreisnäherung des Servers), Längen, Farbe nur an der freien
/// Skizze.
#[derive(Debug, Clone)]
pub struct NeueZone {
    pub typ: LageZoneTyp,
    pub geometrie_typ: &'static str,
    pub geometrie: String,
    pub label: Option<String>,
    pub farbe: Option<String>,
    pub notiz: Option<String>,
    pub kreis: Option<Kreis>,
}

async fn zone_einfuegen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    benutzer_id: i64,
    neu: &NeueZone,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO {tabelle} ({spalte}, typ, geometrie_typ, geometrie, label, farbe, notiz, \
            kreis_mitte_lat, kreis_mitte_lon, kreis_radius_m, erstellt_von) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        spalte = ablage.spalte(),
        tabelle = ablage.zonen_tabelle(),
    )))
    .bind(ablage.id())
    .bind(neu.typ.as_str())
    .bind(neu.geometrie_typ)
    .bind(&neu.geometrie)
    .bind(&neu.label)
    .bind(&neu.farbe)
    .bind(&neu.notiz)
    .bind(neu.kreis.map(|k| k.mitte_lat))
    .bind(neu.kreis.map(|k| k.mitte_lon))
    .bind(neu.kreis.map(|k| k.radius_m))
    .bind(benutzer_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Legt eine Zone an. Voll 422.
pub async fn zone_anlegen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    benutzer_id: i64,
    neu: &NeueZone,
) -> Result<ZonenZeile, AppError> {
    pruefe_platz_tx(conn, ablage, 1, 0).await?;
    let id = zone_einfuegen_tx(conn, ablage, benutzer_id, neu).await?;
    zone_laden_tx(conn, ablage, id).await
}

/// Änderung einer Zone; jedes Feld für sich hat die Route schon geprüft (400). `None` lässt das
/// Feld stehen, `Some(None)` leert es.
#[derive(Debug, Clone, Default)]
pub struct ZonenAenderung {
    pub typ: Option<LageZoneTyp>,
    pub label: Option<Option<String>>,
    /// Normalisiert (`#rrggbb`, klein); zählt nur, wenn die Zone danach eine freie Skizze ist.
    pub farbe: Option<Option<String>>,
    pub notiz: Option<Option<String>>,
    pub kreis_radius_m: Option<f64>,
    pub kreis_mitte: Option<(f64, f64)>,
    /// Neue Geometrie derselben Klasse (punktweise Bearbeitung); nimmt die Kreisangaben.
    pub geometrie: Option<String>,
    /// Altwerte der geänderten Felder (LLH-2745, Feld-CAS): weicht einer ab, 409 `veraltet`.
    pub erwartet: lage_zone::ZonenAltwerte,
}

/// Altwerte eines Zeichens (LLH-2745): `None` = kein Vergleich, bei der Bezeichnung
/// `Some(None)` = leer erwartet.
#[derive(Debug, Clone, Default)]
pub struct ZeichenAltwerte {
    pub zeichen_spec: Option<String>,
    pub label: Option<Option<String>>,
}

/// Feld-CAS einer Zeile der Ablage IN der Schreibtransaktion (LLH-2745, wie
/// `feld_cas::check_zeile_tx`, aber an Planung oder Skizze statt am Einsatz): trägt eine erwartete
/// Spalte einen anderen Wert, 409 `veraltet`. Ohne Altwert kein Vergleich.
async fn pruefe_altwerte_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    tabelle: &'static str,
    id: i64,
    erwartet: &crate::feld_cas::ExpectedValues<'_>,
) -> Result<(), AppError> {
    if erwartet.is_empty() {
        return Ok(());
    }
    let sql = format!(
        "SELECT 1 FROM {tabelle} WHERE id = ?1 AND {spalte} = ?2{}",
        erwartet.sql_suffix(3),
        spalte = ablage.spalte(),
    );
    let q = erwartet.bind_all(
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .bind(id)
            .bind(ablage.id()),
    );
    match q.fetch_optional(&mut *conn).await? {
        Some(_) => Ok(()),
        None => Err(AppError::Veraltet),
    }
}

/// Der neue Stand einer Zone nach einer Änderung.
#[derive(Debug, Clone, PartialEq)]
struct ZonenStand {
    typ: LageZoneTyp,
    geometrie: String,
    label: Option<String>,
    farbe: Option<String>,
    notiz: Option<String>,
    kreis: Option<Kreis>,
}

/// Wendet eine Änderung auf den gespeicherten Stand an, mit den Prüfungen des Zusammenhangs (422)
/// wie an der Lagezone: Typ passt zur gespeicherten Geometrie, Kreisangaben nur an einem Kreis
/// und nie zusammen mit einer Geometrie, die Geometrie bleibt in ihrer Klasse.
fn wende_an(vorher: &ZonenZeile, a: &ZonenAenderung) -> Result<ZonenStand, AppError> {
    let kreis_wunsch = a.kreis_radius_m.is_some() || a.kreis_mitte.is_some();
    if kreis_wunsch && a.geometrie.is_some() {
        return Err(AppError::UnprocessableEntity(
            "Kreisangaben und Geometrie schließen sich aus".into(),
        ));
    }
    let typ = a.typ.unwrap_or(vorher.typ);
    if !lage_zone::geometrie_klasse_passt(typ.as_str(), &vorher.geometrie_typ) {
        return Err(AppError::UnprocessableEntity(format!(
            "Typ {} ist mit der vorhandenen Geometrie ({}) nicht zulässig",
            typ.as_str(),
            vorher.geometrie_typ
        )));
    }
    let mut kreis = vorher.kreis();
    let mut geometrie = vorher.geometrie.clone();
    if kreis_wunsch {
        let Some(k) = kreis else {
            return Err(AppError::UnprocessableEntity(
                "Die Zone ist kein Kreis; Radius und Mitte lassen sich nicht setzen".into(),
            ));
        };
        let (mitte_lat, mitte_lon) = a.kreis_mitte.unwrap_or((k.mitte_lat, k.mitte_lon));
        let neu = Kreis {
            mitte_lat,
            mitte_lon,
            radius_m: a.kreis_radius_m.unwrap_or(k.radius_m),
        };
        if neu != k {
            geometrie = lage_zone::kreis_polygon(neu.mitte_lat, neu.mitte_lon, neu.radius_m);
            kreis = Some(neu);
        }
    }
    if let Some(g) = &a.geometrie {
        let v: serde_json::Value = serde_json::from_str(g).map_err(|_| {
            AppError::UnprocessableEntity("geometrie ist kein gültiges JSON".into())
        })?;
        if v.get("type").and_then(|t| t.as_str()) != Some(vorher.geometrie_typ.as_str()) {
            return Err(AppError::UnprocessableEntity(format!(
                "geometrie.type passt nicht zur vorhandenen Geometrie ({})",
                vorher.geometrie_typ
            )));
        }
        lage_zone::pruefe_geometrie_struktur(&v, "geometrie")?;
        geometrie = g.clone();
        kreis = None;
    }
    let label = match &a.label {
        Some(l) => l.clone(),
        None => vorher.label.clone(),
    };
    let notiz = match &a.notiz {
        Some(n) => n.clone(),
        None => vorher.notiz.clone(),
    };
    // Die Farbe trägt nur eine freie Skizze; ein Wechsel weg davon leert sie.
    let farbe = if typ != LageZoneTyp::FreieSkizze {
        None
    } else {
        match &a.farbe {
            Some(f) => f.clone(),
            None => vorher.farbe.clone(),
        }
    };
    Ok(ZonenStand {
        typ,
        geometrie,
        label,
        farbe,
        notiz,
        kreis,
    })
}

/// Ändert eine Zone. Unbekannt 404, Widerspruch zum Bestand 422, überholter Altwert 409.
pub async fn zone_aendern_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    id: i64,
    aenderung: &ZonenAenderung,
) -> Result<ZonenZeile, AppError> {
    let vorher = zone_laden_tx(conn, ablage, id).await?;
    let s = wende_an(&vorher, aenderung)?;
    pruefe_altwerte_tx(
        conn,
        ablage,
        ablage.zonen_tabelle(),
        id,
        &aenderung.erwartet.werte(),
    )
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE {tabelle} SET typ = ?, geometrie = ?, label = ?, farbe = ?, notiz = ?, \
            kreis_mitte_lat = ?, kreis_mitte_lon = ?, kreis_radius_m = ?, \
            geaendert_at = datetime('now') \
         WHERE id = ? AND {spalte} = ?",
        spalte = ablage.spalte(),
        tabelle = ablage.zonen_tabelle(),
    )))
    .bind(s.typ.as_str())
    .bind(&s.geometrie)
    .bind(&s.label)
    .bind(&s.farbe)
    .bind(&s.notiz)
    .bind(s.kreis.map(|k| k.mitte_lat))
    .bind(s.kreis.map(|k| k.mitte_lon))
    .bind(s.kreis.map(|k| k.radius_m))
    .bind(id)
    .bind(ablage.id())
    .execute(&mut *conn)
    .await?;
    zone_laden_tx(conn, ablage, id).await
}

/// Löscht eine Zone. Unbekannt 404.
pub async fn zone_loeschen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    id: i64,
) -> Result<(), AppError> {
    let geloescht = sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM {tabelle} WHERE id = ? AND {spalte} = ?",
        spalte = ablage.spalte(),
        tabelle = ablage.zonen_tabelle(),
    )))
    .bind(id)
    .bind(ablage.id())
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geloescht == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Freie Zeichen schreiben
// ---------------------------------------------------------------------------------------------

/// Ein neues freies Zeichen, geprüft von der Route (Koordinate in WGS84, Beschreibung, Länge).
#[derive(Debug, Clone)]
pub struct NeuesZeichen {
    pub lat: f64,
    pub lon: f64,
    pub zeichen_spec: String,
    pub label: Option<String>,
}

async fn zeichen_einfuegen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    benutzer_id: i64,
    neu: &NeuesZeichen,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO {tabelle} ({spalte}, lat, lon, zeichen_spec, label, erstellt_von) \
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
        spalte = ablage.spalte(),
        tabelle = ablage.zeichen_tabelle(),
    )))
    .bind(ablage.id())
    .bind(neu.lat)
    .bind(neu.lon)
    .bind(&neu.zeichen_spec)
    .bind(&neu.label)
    .bind(benutzer_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Legt ein freies Zeichen an. Voll 422.
pub async fn zeichen_anlegen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    benutzer_id: i64,
    neu: &NeuesZeichen,
) -> Result<ZeichenZeile, AppError> {
    pruefe_platz_tx(conn, ablage, 0, 1).await?;
    let id = zeichen_einfuegen_tx(conn, ablage, benutzer_id, neu).await?;
    zeichen_laden_tx(conn, ablage, id).await
}

/// Ändert Beschreibung und/oder Bezeichnung eines Zeichens; der Ort bleibt (wie am Einsatz).
/// Unbekannt 404, überholter Altwert 409.
pub async fn zeichen_aendern_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    id: i64,
    zeichen_spec: Option<&str>,
    label: Option<Option<&str>>,
    erwartet: &ZeichenAltwerte,
) -> Result<ZeichenZeile, AppError> {
    let vorher = zeichen_laden_tx(conn, ablage, id).await?;
    let werte = {
        use crate::feld_cas::ExpectedValue::Text;
        let mut w = crate::feld_cas::ExpectedValues::new();
        w.push(
            "zeichen_spec",
            erwartet.zeichen_spec.as_deref().map(|z| Text(Some(z))),
        );
        w.push("label", erwartet.label.as_ref().map(|l| Text(l.as_deref())));
        w
    };
    pruefe_altwerte_tx(conn, ablage, ablage.zeichen_tabelle(), id, &werte).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE {tabelle} SET zeichen_spec = ?, label = ?, geaendert_at = datetime('now') \
         WHERE id = ? AND {spalte} = ?",
        spalte = ablage.spalte(),
        tabelle = ablage.zeichen_tabelle(),
    )))
    .bind(zeichen_spec.unwrap_or(&vorher.zeichen_spec))
    .bind(match label {
        Some(l) => l,
        None => vorher.label.as_deref(),
    })
    .bind(id)
    .bind(ablage.id())
    .execute(&mut *conn)
    .await?;
    zeichen_laden_tx(conn, ablage, id).await
}

/// Löscht ein freies Zeichen. Unbekannt 404.
pub async fn zeichen_loeschen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    id: i64,
) -> Result<(), AppError> {
    let geloescht = sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM {tabelle} WHERE id = ? AND {spalte} = ?",
        spalte = ablage.spalte(),
        tabelle = ablage.zeichen_tabelle(),
    )))
    .bind(id)
    .bind(ablage.id())
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geloescht == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Mehrere auf einmal: Anlegen mit Inhalt, Paket, Kopie
// ---------------------------------------------------------------------------------------------

/// Legt Zonen und Zeichen in einem Zug an (Skizze ablegen, LLH-2583), mit den Grenzen der
/// Ablage. Die Einträge hat die Route einzeln geprüft.
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
    benutzer_id: i64,
    zonen: &[NeueZone],
    zeichen: &[NeuesZeichen],
) -> Result<(), AppError> {
    pruefe_platz_tx(conn, ablage, zonen.len() as i64, zeichen.len() as i64).await?;
    for z in zonen {
        zone_einfuegen_tx(conn, ablage, benutzer_id, z).await?;
    }
    for z in zeichen {
        zeichen_einfuegen_tx(conn, ablage, benutzer_id, z).await?;
    }
    Ok(())
}

/// Die Zeichnungen der Ablage, wie eine Übernahme sie in einen Einsatz bringt.
pub async fn paket_tx(
    conn: &mut SqliteConnection,
    ablage: Ablage,
) -> Result<(Vec<PaketZone>, Vec<PaketZeichen>), AppError> {
    let zonen = zonen_tx(conn, ablage)
        .await?
        .into_iter()
        .map(|z| PaketZone {
            kreis: z.kreis(),
            typ: z.typ,
            geometrie_typ: z.geometrie_typ,
            geometrie: z.geometrie,
            label: z.label,
            farbe: z.farbe,
            notiz: z.notiz,
        })
        .collect();
    let zeichen = zeichen_tx(conn, ablage)
        .await?
        .into_iter()
        .map(|z| PaketZeichen {
            lat: z.lat,
            lon: z.lon,
            zeichen_spec: z.zeichen_spec,
            label: z.label,
        })
        .collect();
    Ok((zonen, zeichen))
}

/// Kopiert alle Zeichnungen von einer Ablage an eine andere (Kopie einer Planung, LLH-2299;
/// Skizze in eine Planung, LLH-2583): Orte bleiben, wer kopiert, gilt als Urheber. Mit den
/// Grenzen des Ziels (422). Liefert die Zahl der kopierten Zonen und Zeichen.
pub async fn kopieren_tx(
    conn: &mut SqliteConnection,
    von: Ablage,
    nach: Ablage,
    benutzer_id: i64,
) -> Result<(i64, i64), AppError> {
    let zonen = anzahl_tx(conn, von, von.zonen_tabelle()).await?;
    let zeichen = anzahl_tx(conn, von, von.zeichen_tabelle()).await?;
    pruefe_platz_tx(conn, nach, zonen, zeichen).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO {nach_t} ({nach_s}, typ, geometrie_typ, geometrie, label, farbe, notiz, \
            kreis_mitte_lat, kreis_mitte_lon, kreis_radius_m, erstellt_von) \
         SELECT ?, typ, geometrie_typ, geometrie, label, farbe, notiz, kreis_mitte_lat, \
            kreis_mitte_lon, kreis_radius_m, ? \
         FROM {von_t} WHERE {von_s} = ? ORDER BY id",
        nach_t = nach.zonen_tabelle(),
        nach_s = nach.spalte(),
        von_t = von.zonen_tabelle(),
        von_s = von.spalte(),
    )))
    .bind(nach.id())
    .bind(benutzer_id)
    .bind(von.id())
    .execute(&mut *conn)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO {nach_t} ({nach_s}, lat, lon, zeichen_spec, label, erstellt_von) \
         SELECT ?, lat, lon, zeichen_spec, label, ? \
         FROM {von_t} WHERE {von_s} = ? ORDER BY id",
        nach_t = nach.zeichen_tabelle(),
        nach_s = nach.spalte(),
        von_t = von.zeichen_tabelle(),
        von_s = von.spalte(),
    )))
    .bind(nach.id())
    .bind(benutzer_id)
    .bind(von.id())
    .execute(&mut *conn)
    .await?;
    Ok((zonen, zeichen))
}

#[cfg(test)]
mod tests;
