//! Einlagen der Übung in der Regie (LLH-2717, Trainingsmodus 3/11). Jede Einlage der Abschrift ist
//! offen, eingespielt oder übersprungen. „Fällig“ ist kein Zustand, sondern offen und
//! `zeit_ms` ≤ Übungszeit jetzt; so stimmt es nach jedem Sprung und Neustart von selbst.
//!
//! Eingespielt wird auf einem von zwei Wegen ([`EinlageAusgabe`]): **digital** legt in derselben
//! Transaktion eine eingegangene Meldung an (Erfasser ist das Konto der Regie,
//! [`super::spieler::konto`]), **Sprechzettel** hält nur den Zeitpunkt fest; die Regie liest über
//! echten Funk vor, die Übenden erfassen selbst. Jeder Wechsel ist ein
//! `UPDATE … WHERE zustand = ?`: Wer zweiter ist (zweites Gerät, Takt und Knopf zugleich), ändert
//! nichts. Schreiben nur mit [`Uebungseinsatz`] (ADR-0205).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

use super::drehbuch::format::{EinlageAbsender, Einlageweg, Reaktion};
use super::{format_ms, parse_ms, uebungszeit_ms, UebungZustand, Uebungseinsatz};
use crate::error::AppError;
use crate::wire_enum::wire_enum;

wire_enum! {
    /// Was mit einer Einlage geschah (LLH-2717). Übersprungen lässt sich zurücknehmen,
    /// eingespielt nicht.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum EinlageZustand {
        Offen => "offen",
        Eingespielt => "eingespielt",
        Uebersprungen => "uebersprungen",
    }
    try_from = |s| format!("Ungültiger EinlageZustand: {s}");
}

wire_enum! {
    /// Ausgabeweg einer Einlage (LLH-2717): die App legt eine Meldung an, oder die Regie liest
    /// vor.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    pub enum EinlageAusgabe {
        Digital => "digital",
        Sprechzettel => "sprechzettel",
    }
}

/// Der Ausgabeweg, der gilt: im Selbstlauf immer digital, sonst der gewählte, ohne Wahl digital
/// nur beim Weg „digital“ und sonst der Sprechzettel.
pub fn wirksame_ausgabe(
    selbstlauf: bool,
    weg: Einlageweg,
    gewaehlt: Option<EinlageAusgabe>,
) -> EinlageAusgabe {
    if selbstlauf {
        return EinlageAusgabe::Digital;
    }
    gewaehlt.unwrap_or(match weg {
        Einlageweg::Digital => EinlageAusgabe::Digital,
        _ => EinlageAusgabe::Sprechzettel,
    })
}

/// Eine Einlage der offenen Übung, wie die Regie sie sieht: Wortlaut, Regie-Notiz und erwartete
/// Reaktion stehen nur hier, nie bei den Übenden.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct UebungEinlage {
    pub nr: i64,
    /// Übungszeit der Einlage in Millisekunden ab Start.
    pub at_ms: i64,
    pub channel: Einlageweg,
    pub from: EinlageAbsender,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    pub text: String,
    pub expect: Vec<Reaktion>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expect_note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub state: EinlageZustand,
    /// Der Ausgabeweg, der gilt ([`wirksame_ausgabe`]).
    pub output: EinlageAusgabe,
    /// Der von der Regie gewählte Ausgabeweg; fehlt er, gilt die Vorgabe.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_choice: Option<EinlageAusgabe>,
    /// Serverzeitpunkt (UTC, RFC 3339) des Einspielens oder Überspringens.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done_at: Option<String>,
    /// Übungszeit in diesem Moment.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done_exercise_time_ms: Option<i64>,
    /// Die digital angelegte Meldung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report_id: Option<i64>,
    /// Ihre laufende Nummer.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report_no: Option<i64>,
}

/// Einlagen und Selbstlauf der offenen Übung (`GET …/exercise/injects`).
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct UebungEinlagen {
    /// Ohne Übungsleitung: alle Einlagen gehen digital zur Zeit ein.
    pub self_run: bool,
    /// Nach Übungszeit, bei gleicher Zeit nach Nummer.
    pub injects: Vec<UebungEinlage>,
}

#[derive(sqlx::FromRow)]
struct EinlageZeile {
    id: i64,
    nr: i64,
    zeit_ms: i64,
    weg: String,
    absender_rolle: Option<String>,
    absender_name: Option<String>,
    empfaenger: Option<String>,
    wortlaut: String,
    erwartet: String,
    erwartet_notiz: Option<String>,
    notiz: Option<String>,
    zustand: String,
    ausgabe: Option<String>,
    erledigt_at: Option<String>,
    erledigt_uebungszeit_ms: Option<i64>,
    meldung_id: Option<i64>,
    meldung_nr: Option<i64>,
}

/// SELECT einer [`EinlageZeile`]; ein Makro, damit die Abfragen Literale bleiben (`concat!`).
macro_rules! einlage_select {
    () => {
        "SELECT e.id, e.nr, e.zeit_ms, e.weg, e.absender_rolle, e.absender_name, \
                e.empfaenger, e.wortlaut, e.erwartet, e.erwartet_notiz, e.notiz, e.zustand, \
                e.ausgabe, e.erledigt_at, e.erledigt_uebungszeit_ms, e.meldung_id, \
                m.lfd_nr AS meldung_nr \
         FROM uebung_einlage e LEFT JOIN meldung m ON m.id = e.meldung_id "
    };
}

fn intern(m: String) -> AppError {
    AppError::Internal(m)
}

impl EinlageZeile {
    fn weg(&self) -> Result<Einlageweg, AppError> {
        Einlageweg::parse(&self.weg).ok_or_else(|| intern(format!("Ungültiger Weg {}", self.weg)))
    }

    fn zustand(&self) -> Result<EinlageZustand, AppError> {
        EinlageZustand::parse(&self.zustand)
            .ok_or_else(|| intern(format!("Ungültiger Einlagezustand {}", self.zustand)))
    }

    fn gewaehlt(&self) -> Result<Option<EinlageAusgabe>, AppError> {
        self.ausgabe
            .as_deref()
            .map(|a| {
                EinlageAusgabe::parse(a).ok_or_else(|| intern(format!("Ungültige Ausgabe {a}")))
            })
            .transpose()
    }

    fn anzeige(&self, selbstlauf: bool) -> Result<UebungEinlage, AppError> {
        let weg = self.weg()?;
        let gewaehlt = self.gewaehlt()?;
        let erwartet: Vec<String> = serde_json::from_str(&self.erwartet).unwrap_or_default();
        Ok(UebungEinlage {
            nr: self.nr,
            at_ms: self.zeit_ms,
            channel: weg,
            from: EinlageAbsender {
                role: self.absender_rolle.clone(),
                name: self.absender_name.clone(),
            },
            to: self.empfaenger.clone(),
            text: self.wortlaut.clone(),
            expect: erwartet.iter().filter_map(|r| Reaktion::parse(r)).collect(),
            expect_note: self.erwartet_notiz.clone(),
            note: self.notiz.clone(),
            state: self.zustand()?,
            output: wirksame_ausgabe(selbstlauf, weg, gewaehlt),
            output_choice: gewaehlt,
            done_at: self
                .erledigt_at
                .as_deref()
                .and_then(parse_ms)
                .map(|t| t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)),
            done_exercise_time_ms: self.erledigt_uebungszeit_ms,
            report_id: self.meldung_id,
            report_no: self.meldung_id.and(self.meldung_nr),
        })
    }
}

/// Die offene Übung, wie die Regie sie braucht.
#[derive(sqlx::FromRow)]
struct UebungZeile {
    id: i64,
    zustand: String,
    uebungszeit_ms: i64,
    laeuft_seit: Option<String>,
    selbstlauf: bool,
}

impl UebungZeile {
    fn zustand(&self) -> Result<UebungZustand, AppError> {
        UebungZustand::parse(&self.zustand)
            .ok_or_else(|| intern(format!("Ungültiger Übungszustand {}", self.zustand)))
    }

    fn uhr(&self, jetzt: DateTime<Utc>) -> i64 {
        uebungszeit_ms(
            self.uebungszeit_ms,
            self.laeuft_seit.as_deref().and_then(parse_ms),
            jetzt,
        )
    }
}

async fn offene_uebung(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<UebungZeile>, AppError> {
    Ok(sqlx::query_as::<_, UebungZeile>(
        "SELECT id, zustand, uebungszeit_ms, laeuft_seit, selbstlauf = 1 AS selbstlauf \
         FROM uebung WHERE einsatz_id = ? AND zustand <> 'beendet'",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?)
}

async fn offene_uebung_pflicht(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<UebungZeile, AppError> {
    offene_uebung(conn, einsatz_id)
        .await?
        .ok_or_else(|| AppError::UnprocessableEntity("Keine offene Übung".into()))
}

async fn einlagen(
    conn: &mut SqliteConnection,
    uebung_id: i64,
) -> Result<Vec<EinlageZeile>, AppError> {
    Ok(sqlx::query_as::<_, EinlageZeile>(concat!(
        einlage_select!(),
        "WHERE e.uebung_id = ? ORDER BY e.zeit_ms, e.nr"
    ))
    .bind(uebung_id)
    .fetch_all(&mut *conn)
    .await?)
}

async fn einlage(
    conn: &mut SqliteConnection,
    uebung_id: i64,
    nr: i64,
) -> Result<EinlageZeile, AppError> {
    sqlx::query_as::<_, EinlageZeile>(concat!(
        einlage_select!(),
        "WHERE e.uebung_id = ? AND e.nr = ?"
    ))
    .bind(uebung_id)
    .bind(nr)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Einlagen und Selbstlauf der offenen Übung; `None` ohne offene Übung.
pub async fn laden(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<UebungEinlagen>, AppError> {
    let Some(uebung) = offene_uebung(conn, einsatz_id).await? else {
        return Ok(None);
    };
    let injects = einlagen(conn, uebung.id)
        .await?
        .iter()
        .map(|z| z.anzeige(uebung.selbstlauf))
        .collect::<Result<_, _>>()?;
    Ok(Some(UebungEinlagen {
        self_run: uebung.selbstlauf,
        injects,
    }))
}

fn schon(zustand: EinlageZustand) -> AppError {
    AppError::UnprocessableEntity(match zustand {
        EinlageZustand::Eingespielt => "Die Einlage ist schon eingespielt".into(),
        EinlageZustand::Uebersprungen => "Die Einlage ist übersprungen".into(),
        EinlageZustand::Offen => "Die Einlage ist noch offen".into(),
    })
}

/// Die laufende oder angehaltene Übung; vorher und nachher wird nichts eingespielt (422).
fn im_lauf(uebung: &UebungZeile, was: &str) -> Result<(), AppError> {
    match uebung.zustand()? {
        UebungZustand::Laeuft | UebungZustand::Pausiert => Ok(()),
        UebungZustand::Vorbereitet => Err(AppError::UnprocessableEntity(format!(
            "Die Übung ist noch nicht gestartet; {was} geht nicht"
        ))),
        UebungZustand::Beendet => Err(AppError::UnprocessableEntity(format!(
            "Die Übung ist beendet; {was} geht nicht"
        ))),
    }
}

/// Ergebnis des Einspielens: die digital angelegte Meldung, beim Sprechzettel keine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Eingespielt {
    pub nr: i64,
    pub meldung_id: Option<i64>,
}

/// Setzt eine offene Einlage auf `nach`, nur wenn sie noch offen ist; sonst 422.
async fn erledigen(
    conn: &mut SqliteConnection,
    zeile: &EinlageZeile,
    nach: EinlageZustand,
    von: Option<i64>,
    jetzt: DateTime<Utc>,
    uhr_ms: i64,
) -> Result<(), AppError> {
    let geaendert = sqlx::query(
        "UPDATE uebung_einlage SET zustand = ?, erledigt_at = ?, erledigt_uebungszeit_ms = ?, \
                erledigt_von = ? \
         WHERE id = ? AND zustand = 'offen'",
    )
    .bind(nach.as_str())
    .bind(format_ms(jetzt))
    .bind(uhr_ms)
    .bind(von)
    .bind(zeile.id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert == 0 {
        return Err(schon(EinlageZustand::Eingespielt));
    }
    Ok(())
}

/// Absender der Meldung: die Stelle, der die Rolle zugeordnet ist, sonst die Rolle, sonst der
/// freie Name; dazu die Einheit als strukturierter Absender.
async fn absender(
    conn: &mut SqliteConnection,
    uebung_id: i64,
    zeile: &EinlageZeile,
) -> Result<(String, Option<i64>), AppError> {
    let Some(rolle) = zeile.absender_rolle.as_deref() else {
        return Ok((zeile.absender_name.clone().unwrap_or_default(), None));
    };
    let stelle: Option<(Option<String>, Option<i64>)> = sqlx::query_as(
        "SELECT COALESCE(h.bezeichnung, ee.name), r.einheit_id FROM uebung_rolle r \
         LEFT JOIN uhs h ON h.id = r.uhs_id \
         LEFT JOIN einsatz_einheit ee ON ee.id = r.einheit_id \
         WHERE r.uebung_id = ? AND r.rolle = ?",
    )
    .bind(uebung_id)
    .bind(rolle)
    .fetch_optional(&mut *conn)
    .await?;
    let (name, einheit) = stelle.unwrap_or((None, None));
    Ok((name.unwrap_or_else(|| rolle.to_string()), einheit))
}

/// Meldeweg der Meldung aus dem Weg der Einlage.
fn meldeweg(weg: Einlageweg) -> crate::meldung::MeldeWeg {
    use crate::meldung::MeldeWeg;
    match weg {
        Einlageweg::Funk => MeldeWeg::Funk,
        Einlageweg::Telefon => MeldeWeg::Telefon,
        Einlageweg::Melder => MeldeWeg::Persoenlich,
        Einlageweg::Fax | Einlageweg::Digital => MeldeWeg::Sonstige,
    }
}

/// Empfänger der Meldung, wenn die Einlage keinen nennt.
pub const EMPFAENGER_VORGABE: &str = "Einsatzleitung";

/// Legt die Meldung einer digital eingespielten Einlage an: eingegangene Lagemeldung, Status
/// neu, ohne Bearbeiter, Erfasser das Konto der Regie.
async fn meldung_anlegen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    uebung_id: i64,
    zeile: &EinlageZeile,
    jetzt: DateTime<Utc>,
) -> Result<i64, AppError> {
    let erfasser = super::spieler::konto::regie_konto(conn, uebungseinsatz, uebung_id).await?;
    let (absender, einheit_id) = absender(conn, uebung_id, zeile).await?;
    let zeit = crate::zeit::formatiere_utc(jetzt);
    // Eine Stelle des Einsatzes meldet intern, ein freier Absender (Polizei, Bürger) von außen.
    let richtung = if zeile.absender_rolle.is_some() {
        crate::meldung::RICHTUNG_INTERN
    } else {
        crate::meldung::RICHTUNG_EXTERN
    };
    let daten = crate::meldung::repo::MeldungDaten {
        absender: &absender,
        empfaenger: Some(zeile.empfaenger.as_deref().unwrap_or(EMPFAENGER_VORGABE)),
        empfaenger_funktion: None,
        meldeweg: meldeweg(zeile.weg()?).as_str(),
        inhalt: &zeile.wortlaut,
        meldungsart: crate::meldung::ART_LAGEMELDUNG,
        prioritaet: crate::meldung::PRIO_NORMAL,
        richtung,
        ereigniszeit: &zeit,
        eingang_at: &zeit,
        bestaetigung_pflicht: false,
        bestaetigung_frist_at: None,
        einheit_id,
        abschnitt_id: None,
        geo: None,
        lage_ort: None,
    };
    crate::meldung::repo::anlegen_tx(conn, uebungseinsatz.einsatz_id(), erfasser, &daten).await
}

/// Spielt eine offene Einlage auf ihrem Ausgabeweg ein: digital mit Meldung, als Sprechzettel nur
/// der Zeitpunkt („Vorgelesen“). Nur in einer gestarteten Übung; schon erledigt 422.
async fn spiele_ein(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    uebung: &UebungZeile,
    zeile: &EinlageZeile,
    von: Option<i64>,
    jetzt: DateTime<Utc>,
) -> Result<Eingespielt, AppError> {
    let zustand = zeile.zustand()?;
    if zustand != EinlageZustand::Offen {
        return Err(schon(zustand));
    }
    // Erst beanspruchen, dann anlegen: wer zweiter ist, legt keine Meldung an.
    erledigen(
        conn,
        zeile,
        EinlageZustand::Eingespielt,
        von,
        jetzt,
        uebung.uhr(jetzt),
    )
    .await?;
    let ausgabe = wirksame_ausgabe(uebung.selbstlauf, zeile.weg()?, zeile.gewaehlt()?);
    let meldung_id = match ausgabe {
        EinlageAusgabe::Digital => {
            let id = meldung_anlegen(conn, uebungseinsatz, uebung.id, zeile, jetzt).await?;
            sqlx::query("UPDATE uebung_einlage SET meldung_id = ? WHERE id = ?")
                .bind(id)
                .bind(zeile.id)
                .execute(&mut *conn)
                .await?;
            Some(id)
        }
        EinlageAusgabe::Sprechzettel => None,
    };
    Ok(Eingespielt {
        nr: zeile.nr,
        meldung_id,
    })
}

/// „Jetzt einspielen“ bzw. „Vorgelesen“ (`POST …/injects/{nr}/play`).
pub async fn einspielen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    nr: i64,
    von: Option<i64>,
    jetzt: DateTime<Utc>,
) -> Result<Eingespielt, AppError> {
    let uebung = offene_uebung_pflicht(conn, uebungseinsatz.einsatz_id()).await?;
    im_lauf(&uebung, "Einspielen")?;
    let zeile = einlage(conn, uebung.id, nr).await?;
    spiele_ein(conn, uebungseinsatz, &uebung, &zeile, von, jetzt).await
}

/// „Überspringen“: die Einlage geht nicht ein. Geht schon vor dem Start.
pub async fn ueberspringen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    nr: i64,
    von: Option<i64>,
    jetzt: DateTime<Utc>,
) -> Result<(), AppError> {
    let uebung = offene_uebung_pflicht(conn, uebungseinsatz.einsatz_id()).await?;
    let zeile = einlage(conn, uebung.id, nr).await?;
    let zustand = zeile.zustand()?;
    if zustand != EinlageZustand::Offen {
        return Err(schon(zustand));
    }
    erledigen(
        conn,
        &zeile,
        EinlageZustand::Uebersprungen,
        von,
        jetzt,
        uebung.uhr(jetzt),
    )
    .await
}

/// „Wieder aufnehmen“: eine übersprungene Einlage wird wieder offen. Eingespielte bleiben (422).
pub async fn wieder_aufnehmen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    nr: i64,
) -> Result<(), AppError> {
    let uebung = offene_uebung_pflicht(conn, uebungseinsatz.einsatz_id()).await?;
    let zeile = einlage(conn, uebung.id, nr).await?;
    match zeile.zustand()? {
        EinlageZustand::Uebersprungen => {}
        EinlageZustand::Eingespielt => {
            return Err(AppError::UnprocessableEntity(
                "Eine eingespielte Einlage lässt sich nicht zurücknehmen".into(),
            ))
        }
        EinlageZustand::Offen => return Err(schon(EinlageZustand::Offen)),
    }
    let geaendert = sqlx::query(
        "UPDATE uebung_einlage SET zustand = 'offen', erledigt_at = NULL, \
                erledigt_uebungszeit_ms = NULL, erledigt_von = NULL \
         WHERE id = ? AND zustand = 'uebersprungen'",
    )
    .bind(zeile.id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert == 0 {
        return Err(AppError::UnprocessableEntity(
            "Die Einlage hat sich inzwischen geändert".into(),
        ));
    }
    Ok(())
}

/// Ausgabeweg einer offenen Einlage wählen; `None` stellt die Vorgabe wieder her.
pub async fn ausgabe_setzen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    nr: i64,
    ausgabe: Option<EinlageAusgabe>,
) -> Result<(), AppError> {
    let uebung = offene_uebung_pflicht(conn, uebungseinsatz.einsatz_id()).await?;
    let zeile = einlage(conn, uebung.id, nr).await?;
    let zustand = zeile.zustand()?;
    if zustand != EinlageZustand::Offen {
        return Err(schon(zustand));
    }
    let geaendert =
        sqlx::query("UPDATE uebung_einlage SET ausgabe = ? WHERE id = ? AND zustand = 'offen'")
            .bind(ausgabe.map(|a| a.as_str()))
            .bind(zeile.id)
            .execute(&mut *conn)
            .await?
            .rows_affected();
    if geaendert == 0 {
        return Err(schon(EinlageZustand::Eingespielt));
    }
    Ok(())
}

/// Selbstlauf ein- oder ausschalten; jederzeit, solange die Übung offen ist.
pub async fn selbstlauf_setzen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    an: bool,
) -> Result<(), AppError> {
    let uebung = offene_uebung_pflicht(conn, uebungseinsatz.einsatz_id()).await?;
    sqlx::query("UPDATE uebung SET selbstlauf = ?, geaendert_at = datetime('now') WHERE id = ?")
        .bind(an)
        .bind(uebung.id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Übungszeit der nächsten offenen Einlage nach der Übungszeit jetzt (für „Zur nächsten
/// Einlage“); `None`, wenn keine mehr kommt.
pub async fn naechste_einlage_ms(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    jetzt: DateTime<Utc>,
) -> Result<Option<i64>, AppError> {
    let uebung = offene_uebung_pflicht(conn, uebungseinsatz.einsatz_id()).await?;
    Ok(sqlx::query_scalar(
        "SELECT MIN(zeit_ms) FROM uebung_einlage WHERE uebung_id = ? AND zustand = 'offen' \
         AND zeit_ms > ?",
    )
    .bind(uebung.id)
    .bind(uebung.uhr(jetzt))
    .fetch_one(&mut *conn)
    .await?)
}

/// Für den Takt: spielt in einer laufenden Übung alle fälligen offenen Einlagen ein, deren
/// Ausgabeweg digital ist, in Reihenfolge der Übungszeit. Fällige Sprechzettel warten auf die
/// Regie. Eine angehaltene oder vorbereitete Übung spielt nichts.
pub async fn faellige_einspielen(
    conn: &mut SqliteConnection,
    uebungseinsatz: &Uebungseinsatz,
    jetzt: DateTime<Utc>,
) -> Result<Vec<Eingespielt>, AppError> {
    let Some(uebung) = offene_uebung(conn, uebungseinsatz.einsatz_id()).await? else {
        return Ok(Vec::new());
    };
    if uebung.zustand()? != UebungZustand::Laeuft {
        return Ok(Vec::new());
    }
    let uhr = uebung.uhr(jetzt);
    let mut eingespielt = Vec::new();
    for zeile in einlagen(conn, uebung.id).await? {
        if zeile.zeit_ms > uhr || zeile.zustand()? != EinlageZustand::Offen {
            continue;
        }
        if wirksame_ausgabe(uebung.selbstlauf, zeile.weg()?, zeile.gewaehlt()?)
            != EinlageAusgabe::Digital
        {
            continue;
        }
        eingespielt.push(spiele_ein(conn, uebungseinsatz, &uebung, &zeile, None, jetzt).await?);
    }
    Ok(eingespielt)
}

/// Die laufenden Übungen der hier geführten aktiven Einsätze: (Übung, Einsatz). Der Takt prüft
/// jede in ihrer eigenen Transaktion noch einmal am Prüfpunkt.
pub async fn laufende(conn: &mut SqliteConnection) -> Result<Vec<(i64, i64)>, AppError> {
    Ok(sqlx::query_as(
        "SELECT u.id, u.einsatz_id FROM uebung u JOIN einsatz e ON e.id = u.einsatz_id \
         WHERE u.zustand = 'laeuft' AND e.status = 'aktiv' AND e.spiegel = 0 \
           AND NOT EXISTS (SELECT 1 FROM einsatz_spiegel s WHERE s.einsatz_id = e.id) \
         ORDER BY u.id",
    )
    .fetch_all(&mut *conn)
    .await?)
}
