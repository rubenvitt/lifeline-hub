//! Einsatzvorschläge speichern, fortschreiben, entscheiden und löschen (Design-Doc D1, D3–D9,
//! D13). Schreibende Funktionen laufen in der Transaktion des Aufrufers (`_tx`), damit Ablage
//! der Meldung, Vorschlag und Einsatz zusammen gelingen oder zusammen scheitern.
//!
//! **Abgelaufen** ist kein gespeicherter Zustand: ein offener Vorschlag, dessen letzte Meldung
//! älter als [`ABLAUF_STUNDEN`] Stunden ist, bei einer Veranstaltung (Design-Doc D15) einer, deren
//! Ende vorbei ist. Alle Lesewege teilen [`abgelaufen_sql`]; `?1` ist dort immer `jetzt`. Ein
//! Nachtrag macht ihn wieder frisch.

// Teil in Fach A (LLH-2699, ADR-0204).
pub use lifeline_einsatz::alarmuebernahme::repo::*;

use serde::Serialize;
use sqlx::{Row, SqliteConnection, SqlitePool};
use utoipa::ToSchema;

use super::{
    Alarm, AlarmArt, Deutung, Einsatzmittel, Einsatzort, Profil, Zusatz, ABLAUF_STUNDEN,
    AUFBEWAHRUNG_TAGE,
};
use crate::benachrichtigung::repo::Zeile as BenachrichtigungZeile;
use crate::error::AppError;
use crate::veranstaltung_extern::vertrag::VeranstaltungsArt;

/// So viele offene Vorschläge liefert die Liste einer Org höchstens.
pub const LISTE_MAX: i64 = 200;

crate::wire_enum::wire_enum! {
    /// Woher ein Vorschlag stammt.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    #[schema(as = EinsatzvorschlagQuelleArt)]
    pub enum QuelleArt {
        /// Einwurf-Zugang (Schlüssel in der URL).
        Einwurf => "einwurf",
        /// Signierter Maschinenzugang (`POST /api/v1/alarms`).
        Maschine => "maschine",
        /// Probealarm aus „Anbindungen“.
        Probe => "probe",
        /// Zugesagte Veranstaltung eines Adapters `veranstaltungen_abruf` (Design-Doc D15).
        Veranstaltung => "veranstaltung",
        /// Alarm, den ein Adapter abgerufen hat (Divera, Postfach); `access_id` ist der Adapter,
        /// `profile` der Code seiner Art.
        Adapter => "adapter",
    }
}

crate::wire_enum::wire_enum! {
    /// Zustand eines Vorschlags, wie die Lesewege ihn melden (`abgelaufen` abgeleitet).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    #[schema(as = EinsatzvorschlagZustand)]
    pub enum VorschlagZustand {
        Offen => "offen",
        Abgelaufen => "abgelaufen",
        Angenommen => "angenommen",
        Verknuepft => "verknuepft",
        Verworfen => "verworfen",
        /// Von der Quelle beendet (`abbruch`, `abschluss`).
        Beendet => "beendet",
    }
}

/// Der Zugang, der eine Meldung geliefert hat.
#[derive(Debug, Clone)]
pub struct Quelle<'a> {
    pub art: QuelleArt,
    pub org_id: i64,
    pub zugang_id: &'a str,
    pub name: &'a str,
    pub profil: Profil,
}

/// Die abgelegte Meldung, zu der eine Deutung gehört.
#[derive(Debug, Clone, Copy)]
pub struct Meldungsbezug {
    /// `alarmmeldung.id`.
    pub id: i64,
    /// Gleicher Inhalt desselben Zugangs kam früher schon (Einwurf ohne Kennung).
    pub frueher_id: Option<i64>,
}

/// Was aus einer Meldung wurde.
#[derive(Debug, Clone, PartialEq)]
pub struct Uebernahme {
    pub deutung: Deutung,
    pub vorschlag_id: Option<i64>,
    /// Ein neuer Vorschlag (201 an der signierten Route, Hinweis an die Anlegeberechtigten).
    pub neu: bool,
    pub is_test: bool,
    /// Hinweise, die mit dem Ende durch die Quelle quittiert wurden (nach dem Commit zustellen).
    pub quittiert: Vec<BenachrichtigungZeile>,
}

impl Uebernahme {
    pub fn nur(deutung: Deutung, vorschlag_id: Option<i64>) -> Self {
        Uebernahme {
            deutung,
            vorschlag_id,
            neu: false,
            is_test: false,
            quittiert: Vec::new(),
        }
    }

    /// Ändert sich die Liste der offenen Vorschläge (Live-Ereignis)?
    pub fn aendert_liste(&self) -> bool {
        self.vorschlag_id.is_some()
            && matches!(
                self.deutung,
                Deutung::Vorschlag | Deutung::Beendet | Deutung::Frueher
            )
    }
}

/// Ein Einsatzvorschlag, wie die Oberfläche ihn liest. Die Felder der Meldung heißen wie in der
/// Normalform; Rohdaten stehen nie darin.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct Einsatzvorschlag {
    pub id: i64,
    pub state: VorschlagZustand,
    /// `abbruch` oder `abschluss`, wenn die Quelle ihn beendet hat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_by: Option<AlarmArt>,
    pub is_test: bool,
    pub source: EinsatzvorschlagQuelle,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub external_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einsatznummer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stichwort: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldung: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldebild: Option<String>,
    pub ort: Einsatzort,
    /// Der Ort als eine Zeile für das Feld „Einsatzort“.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ort_zeile: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lat: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lon: Option<f64>,
    /// Alarmzeit laut Absender (UTC).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alarmiert_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldender_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meldender_telefon: Option<String>,
    pub einsatzmittel: Vec<Einsatzmittel>,
    pub zusatz: Vec<Zusatz>,
    /// Eine Meldung entsprach einer früheren und wurde nicht übernommen.
    pub hint_earlier: bool,
    /// „Möglicherweise derselbe Alarm“: ein anderer offener Vorschlag.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub similar_id: Option<i64>,
    pub message_count: i64,
    /// Der angelegte oder verknüpfte Einsatz.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub incident_id: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decided_by: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decided_at: Option<String>,
    pub last_message_at: String,
    pub created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub closed_at: Option<String>,
    /// Nur bei `source.kind` `veranstaltung`: die Veranstaltung, aus der er stammt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub veranstaltung: Option<VorschlagVeranstaltung>,
    /// Die Rückmeldungen am Alarm als Zahl (Divera mit eingeschalteter Zählung, LLH-2739).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rueckmeldungen: Option<super::divera::zaehlung::Rueckmeldungen>,
}

/// Woher ein Vorschlag kam. `access_id` ist bei einer Veranstaltung der Adapter.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct EinsatzvorschlagQuelle {
    pub kind: QuelleArt,
    pub access_id: String,
    pub name: String,
    /// Profil des Absenders; eine Veranstaltung hat keins.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<Profil>,
}

/// Die Veranstaltung hinter einem Vorschlag (Design-Doc D15). Ort und Bemerkung stehen in `ort`
/// und `meldung`.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[schema(as = EinsatzvorschlagVeranstaltung)]
pub struct VorschlagVeranstaltung {
    pub name: String,
    pub art: VeranstaltungsArt,
    /// Eine Stelle, kein Mensch.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub veranstalter: Option<String>,
    /// UTC, `zeit::FORMAT`.
    pub beginn_at: String,
    pub ende_at: String,
}

/// Eine Meldung im Verlauf eines Vorschlags, ohne Inhalt.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[schema(as = EinsatzvorschlagVerlaufEintrag)]
pub struct VerlaufEintrag {
    pub received_at: String,
    /// So oft kam dieselbe Meldung erneut.
    pub repeated: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deutung: Option<Deutung>,
}

const SPALTEN: &str = "v.id, v.org_id, v.quelle_art, v.zugang_id, v.quelle_name, v.profil, \
    v.external_id, v.zustand, v.beendet_durch, v.is_test, v.einsatznummer, v.stichwort, \
    v.meldung, v.meldebild, v.ort_text, v.ort_strasse, v.ort_hausnummer, v.ort_plz, \
    v.ort_gemeinde, v.lat, v.lon, v.alarmiert_at, v.meldender_name, v.meldender_telefon, \
    v.einsatzmittel, v.zusatz, v.hinweis_frueher, v.aehnlich_id, v.meldungen_anzahl, \
    v.einsatz_id, (SELECT b.anzeigename FROM benutzer b WHERE b.id = v.entschieden_von) \
    AS entschieden_von_name, v.entschieden_at, v.letzte_meldung_at, v.angelegt_at, \
    v.geschlossen_at, v.bezeichnung, v.veranstaltung_art, v.veranstalter, v.beginn_geplant_at, \
    v.ende_geplant_at, v.rueckmeldungen";

/// Der gemeldete Zustand: `abgelaufen` aus dem Prädikat.
macro_rules! zustand_sql {
    () => {
        concat!(
            "CASE WHEN ",
            abgelaufen_sql!(),
            " THEN 'abgelaufen' ELSE v.zustand END AS zustand_anzeige"
        )
    };
}

fn intern(text: impl Into<String>) -> AppError {
    AppError::Internal(text.into())
}

fn aus_zeile(r: &sqlx::sqlite::SqliteRow) -> Result<Einsatzvorschlag, AppError> {
    let zustand: String = r.try_get("zustand_anzeige")?;
    let quelle_art: String = r.try_get("quelle_art")?;
    let profil: Option<String> = r.try_get("profil")?;
    let profile = profil
        .map(|p| Profil::parse(&p).ok_or_else(|| intern(format!("Einsatzvorschlag: Profil {p}"))))
        .transpose()?;
    let veranstaltung = match r.try_get::<Option<String>, _>("veranstaltung_art")? {
        Some(art) => Some(VorschlagVeranstaltung {
            name: r
                .try_get::<Option<String>, _>("bezeichnung")?
                .unwrap_or_default(),
            art: VeranstaltungsArt::parse(&art)
                .ok_or_else(|| intern(format!("Einsatzvorschlag: Art {art}")))?,
            veranstalter: r.try_get("veranstalter")?,
            beginn_at: r
                .try_get::<Option<String>, _>("beginn_geplant_at")?
                .unwrap_or_default(),
            ende_at: r
                .try_get::<Option<String>, _>("ende_geplant_at")?
                .unwrap_or_default(),
        }),
        None => None,
    };
    let ort = Einsatzort {
        text: r.try_get("ort_text")?,
        strasse: r.try_get("ort_strasse")?,
        hausnummer: r.try_get("ort_hausnummer")?,
        plz: r.try_get("ort_plz")?,
        gemeinde: r.try_get("ort_gemeinde")?,
    };
    let liste = |spalte: &str| -> Result<String, AppError> { Ok(r.try_get(spalte)?) };
    Ok(Einsatzvorschlag {
        id: r.try_get("id")?,
        state: VorschlagZustand::parse(&zustand)
            .ok_or_else(|| intern(format!("Einsatzvorschlag: Zustand {zustand}")))?,
        ended_by: r
            .try_get::<Option<String>, _>("beendet_durch")?
            .and_then(|a| AlarmArt::parse(&a)),
        is_test: r.try_get::<i64, _>("is_test")? != 0,
        source: EinsatzvorschlagQuelle {
            kind: QuelleArt::parse(&quelle_art)
                .ok_or_else(|| intern(format!("Einsatzvorschlag: Quelle {quelle_art}")))?,
            access_id: r.try_get("zugang_id")?,
            name: r.try_get("quelle_name")?,
            profile,
        },
        external_id: r.try_get("external_id")?,
        einsatznummer: r.try_get("einsatznummer")?,
        stichwort: r.try_get("stichwort")?,
        meldung: r.try_get("meldung")?,
        meldebild: r.try_get("meldebild")?,
        ort_zeile: ort.zeile(),
        ort,
        lat: r.try_get("lat")?,
        lon: r.try_get("lon")?,
        alarmiert_at: r.try_get("alarmiert_at")?,
        meldender_name: r.try_get("meldender_name")?,
        meldender_telefon: r.try_get("meldender_telefon")?,
        einsatzmittel: serde_json::from_str(&liste("einsatzmittel")?).unwrap_or_default(),
        zusatz: serde_json::from_str(&liste("zusatz")?).unwrap_or_default(),
        hint_earlier: r.try_get::<i64, _>("hinweis_frueher")? != 0,
        similar_id: r.try_get("aehnlich_id")?,
        message_count: r.try_get("meldungen_anzahl")?,
        incident_id: r.try_get("einsatz_id")?,
        decided_by: r.try_get("entschieden_von_name")?,
        decided_at: r.try_get("entschieden_at")?,
        last_message_at: r.try_get("letzte_meldung_at")?,
        created_at: r.try_get("angelegt_at")?,
        closed_at: r.try_get("geschlossen_at")?,
        veranstaltung,
        rueckmeldungen: r
            .try_get::<Option<String>, _>("rueckmeldungen")?
            .and_then(|j| serde_json::from_str(&j).ok()),
    })
}

fn json_liste<T: Serialize>(liste: &Option<Vec<T>>) -> Option<String> {
    liste
        .as_ref()
        .map(|l| serde_json::to_string(l).unwrap_or_else(|_| "[]".into()))
}

/// Ordnet eine abgelegte Meldung ihrem Vorschlag zu und hält ihre Deutung fest.
pub async fn meldung_deuten_tx(
    conn: &mut SqliteConnection,
    meldung_id: i64,
    deutung: Deutung,
    vorschlag_id: Option<i64>,
) -> Result<(), AppError> {
    sqlx::query("UPDATE alarmmeldung SET deutung = ?, vorschlag_id = ? WHERE id = ?")
        .bind(deutung.as_str())
        .bind(vorschlag_id)
        .bind(meldung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Übernimmt eine gedeutete Meldung (Design-Doc D3, D4): legt einen Vorschlag an, schreibt ihn
/// fort oder beendet ihn, und hält die Deutung an der Meldung fest. Läuft in der Transaktion,
/// in der die Meldung abgelegt wurde.
pub async fn uebernehmen_tx(
    conn: &mut SqliteConnection,
    quelle: &Quelle<'_>,
    alarm: &Alarm,
    meldung: Option<Meldungsbezug>,
    jetzt: &str,
) -> Result<Uebernahme, AppError> {
    let ergebnis = uebernehmen_ohne_zuordnung(conn, quelle, alarm, meldung, jetzt).await?;
    if let Some(m) = meldung {
        meldung_deuten_tx(conn, m.id, ergebnis.deutung, ergebnis.vorschlag_id).await?;
    }
    Ok(ergebnis)
}

async fn uebernehmen_ohne_zuordnung(
    conn: &mut SqliteConnection,
    quelle: &Quelle<'_>,
    alarm: &Alarm,
    meldung: Option<Meldungsbezug>,
    jetzt: &str,
) -> Result<Uebernahme, AppError> {
    if !alarm.is_deutbar() {
        return Ok(Uebernahme::nur(Deutung::Ungedeutet, None));
    }
    let bestehend: Option<(i64, String, Option<i64>, i64)> = match &alarm.external_id {
        Some(external_id) => {
            sqlx::query_as(
                "SELECT id, zustand, letzte_sequence, is_test FROM einsatzvorschlag \
                 WHERE zugang_id = ? AND external_id = ?",
            )
            .bind(quelle.zugang_id)
            .bind(external_id)
            .fetch_optional(&mut *conn)
            .await?
        }
        None => None,
    };

    let Some((id, zustand, letzte_sequence, is_test)) = bestehend else {
        if alarm.art.is_ende() {
            return Ok(Uebernahme::nur(Deutung::OhneVorschlag, None));
        }
        let id = anlegen_tx(
            conn,
            quelle,
            alarm,
            meldung.and_then(|m| m.frueher_id),
            jetzt,
        )
        .await?;
        return Ok(Uebernahme {
            deutung: Deutung::Vorschlag,
            vorschlag_id: Some(id),
            neu: true,
            is_test: alarm.is_test,
            quittiert: Vec::new(),
        });
    };

    if zustand != "offen" {
        return Ok(Uebernahme::nur(Deutung::NachEntscheidung, Some(id)));
    }
    if let (Some(neu), Some(alt)) = (alarm.sequence, letzte_sequence) {
        if neu < alt {
            return Ok(Uebernahme::nur(Deutung::Veraltet, Some(id)));
        }
    }
    if alarm.art.is_ende() {
        sqlx::query(
            "UPDATE einsatzvorschlag SET zustand = 'beendet', beendet_durch = ?, \
             geschlossen_at = ?, letzte_meldung_at = ?, meldungen_anzahl = meldungen_anzahl + 1 \
             WHERE id = ?",
        )
        .bind(alarm.art.as_str())
        .bind(jetzt)
        .bind(jetzt)
        .bind(id)
        .execute(&mut *conn)
        .await?;
        let quittiert =
            crate::benachrichtigung::repo::quittieren_fuer_einsatzvorschlag_in(&mut *conn, id)
                .await?;
        return Ok(Uebernahme {
            deutung: Deutung::Beendet,
            vorschlag_id: Some(id),
            neu: false,
            is_test: is_test != 0,
            quittiert,
        });
    }

    nachtragen_tx(conn, id, alarm, jetzt).await?;
    Ok(Uebernahme {
        deutung: Deutung::Vorschlag,
        vorschlag_id: Some(id),
        neu: false,
        is_test: is_test != 0 || alarm.is_test,
        quittiert: Vec::new(),
    })
}

/// Ein offener Vorschlag derselben Org, der möglicherweise denselben Alarm meint: gleiche
/// Einsatznummer, oder die frühere Meldung gleichen Inhalts gehört zu ihm.
async fn aehnlicher(
    conn: &mut SqliteConnection,
    org_id: i64,
    einsatznummer: Option<&str>,
    frueher_id: Option<i64>,
    jetzt: &str,
) -> Result<Option<i64>, AppError> {
    if einsatznummer.is_none() && frueher_id.is_none() {
        return Ok(None);
    }
    let sql = concat!(
        "SELECT v.id FROM einsatzvorschlag v WHERE v.org_id = ?2 AND v.zustand = 'offen' \
         AND NOT ",
        abgelaufen_sql!(),
        " AND ((?3 IS NOT NULL AND v.einsatznummer = ?3) \
               OR v.id = (SELECT a.vorschlag_id FROM alarmmeldung a WHERE a.id = ?4)) \
         ORDER BY v.id DESC LIMIT 1"
    );
    Ok(sqlx::query_scalar(sql)
        .bind(jetzt)
        .bind(org_id)
        .bind(einsatznummer)
        .bind(frueher_id)
        .fetch_optional(&mut *conn)
        .await?)
}

async fn anlegen_tx(
    conn: &mut SqliteConnection,
    quelle: &Quelle<'_>,
    alarm: &Alarm,
    frueher_id: Option<i64>,
    jetzt: &str,
) -> Result<i64, AppError> {
    let aehnlich = aehnlicher(
        conn,
        quelle.org_id,
        alarm.einsatznummer.as_deref(),
        frueher_id,
        jetzt,
    )
    .await?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatzvorschlag (org_id, quelle_art, zugang_id, quelle_name, profil, \
         external_id, is_test, einsatznummer, stichwort, meldung, meldebild, ort_text, \
         ort_strasse, ort_hausnummer, ort_plz, ort_gemeinde, lat, lon, alarmiert_at, \
         meldender_name, meldender_telefon, einsatzmittel, zusatz, aehnlich_id, \
         letzte_sequence, letzte_meldung_at, angelegt_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \
                 COALESCE(?, '[]'), COALESCE(?, '[]'), ?, ?, ?, ?) RETURNING id",
    )
    .bind(quelle.org_id)
    .bind(quelle.art.as_str())
    .bind(quelle.zugang_id)
    .bind(quelle.name)
    .bind(quelle.profil.as_str())
    .bind(&alarm.external_id)
    .bind(alarm.is_test)
    .bind(&alarm.einsatznummer)
    .bind(&alarm.stichwort)
    .bind(&alarm.meldung)
    .bind(&alarm.meldebild)
    .bind(&alarm.ort.text)
    .bind(&alarm.ort.strasse)
    .bind(&alarm.ort.hausnummer)
    .bind(&alarm.ort.plz)
    .bind(&alarm.ort.gemeinde)
    .bind(alarm.koordinate.map(|k| k.lat))
    .bind(alarm.koordinate.map(|k| k.lon))
    .bind(&alarm.alarmiert_at)
    .bind(&alarm.meldender_name)
    .bind(&alarm.meldender_telefon)
    .bind(json_liste(&alarm.einsatzmittel))
    .bind(json_liste(&alarm.zusatz))
    .bind(aehnlich)
    .bind(alarm.sequence)
    .bind(jetzt)
    .bind(jetzt)
    .fetch_one(&mut *conn)
    .await?;
    Ok(id)
}

/// Ein Nachtrag überschreibt nur, was er mitbringt; der Ort gilt als Ganzes, die Koordinate als
/// Paar, Listen ganz (Design-Doc D4).
async fn nachtragen_tx(
    conn: &mut SqliteConnection,
    id: i64,
    alarm: &Alarm,
    jetzt: &str,
) -> Result<(), AppError> {
    let ort = (!alarm.ort.is_leer()).then_some(&alarm.ort);
    sqlx::query(
        "UPDATE einsatzvorschlag SET \
            einsatznummer = COALESCE(?1, einsatznummer), \
            stichwort = COALESCE(?2, stichwort), \
            meldung = COALESCE(?3, meldung), \
            meldebild = COALESCE(?4, meldebild), \
            ort_text = CASE WHEN ?5 THEN ?6 ELSE ort_text END, \
            ort_strasse = CASE WHEN ?5 THEN ?7 ELSE ort_strasse END, \
            ort_hausnummer = CASE WHEN ?5 THEN ?8 ELSE ort_hausnummer END, \
            ort_plz = CASE WHEN ?5 THEN ?9 ELSE ort_plz END, \
            ort_gemeinde = CASE WHEN ?5 THEN ?10 ELSE ort_gemeinde END, \
            lat = CASE WHEN ?11 IS NULL THEN lat ELSE ?11 END, \
            lon = CASE WHEN ?11 IS NULL THEN lon ELSE ?12 END, \
            alarmiert_at = COALESCE(?13, alarmiert_at), \
            meldender_name = COALESCE(?14, meldender_name), \
            meldender_telefon = COALESCE(?15, meldender_telefon), \
            einsatzmittel = COALESCE(?16, einsatzmittel), \
            zusatz = COALESCE(?17, zusatz), \
            is_test = MAX(is_test, ?18), \
            letzte_sequence = COALESCE(?19, letzte_sequence), \
            meldungen_anzahl = meldungen_anzahl + 1, \
            letzte_meldung_at = ?20 \
         WHERE id = ?21",
    )
    .bind(&alarm.einsatznummer)
    .bind(&alarm.stichwort)
    .bind(&alarm.meldung)
    .bind(&alarm.meldebild)
    .bind(ort.is_some())
    .bind(ort.and_then(|o| o.text.clone()))
    .bind(ort.and_then(|o| o.strasse.clone()))
    .bind(ort.and_then(|o| o.hausnummer.clone()))
    .bind(ort.and_then(|o| o.plz.clone()))
    .bind(ort.and_then(|o| o.gemeinde.clone()))
    .bind(alarm.koordinate.map(|k| k.lat))
    .bind(alarm.koordinate.map(|k| k.lon))
    .bind(&alarm.alarmiert_at)
    .bind(&alarm.meldender_name)
    .bind(&alarm.meldender_telefon)
    .bind(json_liste(&alarm.einsatzmittel))
    .bind(json_liste(&alarm.zusatz))
    .bind(alarm.is_test)
    .bind(alarm.sequence)
    .bind(jetzt)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Eine Wiederholung nach Inhalt (gleiche `external_id`, kein `message_id`) einer Meldung, auf die
/// schon eine andere übernommen wurde: Der Server kann einen späten Retry nicht von einer
/// bewussten Rückkehr unterscheiden und zeigt am Vorschlag den Hinweis „Meldung entspricht einer
/// früheren“ (Konzept „Öffentliche API“, „Idempotenz und Reihenfolge“). Liefert den Vorschlag,
/// wenn der Hinweis neu gesetzt wurde.
pub async fn wiederholung_tx(
    conn: &mut SqliteConnection,
    meldung_id: i64,
    jetzt: &str,
) -> Result<Option<i64>, AppError> {
    let vorschlag: Option<i64> = sqlx::query_scalar(
        "SELECT a.vorschlag_id FROM alarmmeldung a \
         JOIN einsatzvorschlag v ON v.id = a.vorschlag_id \
         WHERE a.id = ?1 AND a.message_id IS NULL AND a.external_id IS NOT NULL \
           AND v.zustand = 'offen' AND v.hinweis_frueher = 0 \
           AND EXISTS (SELECT 1 FROM alarmmeldung b WHERE b.vorschlag_id = a.vorschlag_id \
                       AND b.id > a.id AND b.deutung = 'vorschlag')",
    )
    .bind(meldung_id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(id) = vorschlag {
        sqlx::query(
            "UPDATE einsatzvorschlag SET hinweis_frueher = 1, letzte_meldung_at = ? WHERE id = ?",
        )
        .bind(jetzt)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    }
    Ok(vorschlag)
}

/// Die offenen, nicht abgelaufenen Vorschläge einer Org: Alarme mit der jüngsten Meldung zuerst,
/// danach Veranstaltungen nach ihrem Beginn.
pub async fn offene(
    pool: &SqlitePool,
    org_id: i64,
    jetzt: &str,
) -> Result<Vec<Einsatzvorschlag>, AppError> {
    let sql = format!(
        "SELECT {SPALTEN}, {zustand} FROM einsatzvorschlag v \
         WHERE v.org_id = ?2 AND v.zustand = 'offen' AND NOT {abgelaufen} \
         ORDER BY v.quelle_art = 'veranstaltung', v.beginn_geplant_at, \
                  v.letzte_meldung_at DESC, v.id DESC LIMIT ?3",
        zustand = zustand_sql!(),
        abgelaufen = abgelaufen_sql!(),
    );
    let zeilen = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(org_id)
        .bind(LISTE_MAX)
        .fetch_all(pool)
        .await?;
    zeilen.iter().map(aus_zeile).collect()
}

/// Ein Vorschlag der Org, gleich in welchem Zustand; fremd oder unbekannt: `None`.
pub async fn laden(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    jetzt: &str,
) -> Result<Option<Einsatzvorschlag>, AppError> {
    let sql = format!(
        "SELECT {SPALTEN}, {zustand} FROM einsatzvorschlag v WHERE v.id = ?2 AND v.org_id = ?3",
        zustand = zustand_sql!(),
    );
    let zeile = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(jetzt)
        .bind(id)
        .bind(org_id)
        .fetch_optional(&mut *conn)
        .await?;
    zeile.as_ref().map(aus_zeile).transpose()
}

/// Die Meldungen eines Vorschlags, älteste zuerst, ohne Inhalt.
pub async fn verlauf(pool: &SqlitePool, id: i64) -> Result<Vec<VerlaufEintrag>, AppError> {
    let zeilen: Vec<(String, i64, Option<String>)> = sqlx::query_as(
        "SELECT empfangen_at, erneut_empfangen_anzahl, deutung FROM alarmmeldung \
         WHERE vorschlag_id = ? ORDER BY id",
    )
    .bind(id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .map(|(received_at, repeated, deutung)| VerlaufEintrag {
            received_at,
            repeated,
            deutung: deutung.as_deref().and_then(Deutung::parse),
        })
        .collect())
}

/// Lädt einen Vorschlag, über den ein Mensch entscheiden will: aus seiner Org (sonst 404),
/// offen und nicht abgelaufen (sonst 409).
pub async fn offen_laden_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    id: i64,
    jetzt: &str,
) -> Result<Einsatzvorschlag, AppError> {
    let v = laden(conn, org_id, id, jetzt)
        .await?
        .ok_or(AppError::NotFound)?;
    if v.state != VorschlagZustand::Offen {
        return Err(AppError::Conflict(
            "Der Einsatzvorschlag ist nicht mehr offen.".into(),
        ));
    }
    Ok(v)
}

/// Schließt einen offenen Vorschlag durch einen Menschen, leert die Rohdaten seiner Meldungen
/// (Design-Doc D7, „Rohdaten bei Annahme und Verknüpfung sofort gelöscht“; beim Verwerfen fallen
/// sie mit der Frist) und quittiert seine Hinweise für alle.
async fn schliessen_tx(
    conn: &mut SqliteConnection,
    id: i64,
    zustand: VorschlagZustand,
    einsatz_id: Option<i64>,
    von: i64,
    jetzt: &str,
) -> Result<Vec<BenachrichtigungZeile>, AppError> {
    let geaendert = sqlx::query(
        "UPDATE einsatzvorschlag SET zustand = ?, einsatz_id = ?, entschieden_von = ?, \
         entschieden_at = ?, geschlossen_at = ? WHERE id = ? AND zustand = 'offen'",
    )
    .bind(zustand.as_str())
    .bind(einsatz_id)
    .bind(von)
    .bind(jetzt)
    .bind(jetzt)
    .bind(id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geaendert != 1 {
        return Err(AppError::Conflict(
            "Der Einsatzvorschlag ist nicht mehr offen.".into(),
        ));
    }
    if einsatz_id.is_some() {
        sqlx::query("UPDATE alarmmeldung SET rohdaten = '{}' WHERE vorschlag_id = ?")
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(crate::benachrichtigung::repo::quittieren_fuer_einsatzvorschlag_in(&mut *conn, id).await?)
}

/// Ergebnis von Annahme und Verknüpfung: die quittierten Hinweise und der ETB-Eintrag am Einsatz
/// (`None` am Spiegel: dort ging er als Antrag an den Führer, LLH-1679).
#[derive(Debug)]
pub struct Entschieden {
    pub quittiert: Vec<BenachrichtigungZeile>,
    pub etb_id: Option<i64>,
}

/// Der Text des ETB-Eintrags zur Herkunft: Quelle und Einsatznummer, nie der Text der Meldung.
fn herkunft_text(v: &Einsatzvorschlag, angelegt: bool) -> String {
    let aus_veranstaltung = v.veranstaltung.is_some();
    let was = match (angelegt, aus_veranstaltung) {
        (true, false) => "Einsatz aus Alarmmeldung angelegt",
        (false, false) => "Alarmmeldung mit dem Einsatz verknüpft",
        (true, true) => "Einsatz aus Veranstaltung angelegt",
        (false, true) => "Veranstaltung mit dem Einsatz verknüpft",
    };
    let mut angaben = vec![format!("Quelle: {}", v.source.name)];
    if let Some(nr) = &v.einsatznummer {
        angaben.push(format!("Einsatznummer {nr}"));
    }
    if v.is_test {
        angaben.push("Probe".into());
    }
    format!("{was} ({}).", angaben.join(", "))
}

/// Ein ETB-Eintrag am Einsatz, der die Herkunft nennt ([`herkunft_text`]); gibt seine ID zurück,
/// die der Aufrufer nach dem Commit verteilt (`routes::etb_verteilen`).
async fn etb_herkunft_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    v: &Einsatzvorschlag,
    angelegt: bool,
    von: i64,
) -> Result<i64, AppError> {
    let inhalt = herkunft_text(v, angelegt);
    let startwert = crate::einsatz::einstellungen::etb_startwert(&mut *conn, einsatz_id).await?;
    crate::etb::repo::anlegen_tx(
        conn,
        einsatz_id,
        von,
        startwert,
        crate::etb::repo::EintragDaten {
            typ: crate::etb::TYP_SYSTEM,
            inhalt: &inhalt,
            von: None,
            an: None,
            meldeweg: None,
            veranlassung: None,
            ereigniszeit: None,
            erfasst_lokal_at: None,
            berichtigt_eintrag_id: None,
        },
    )
    .await
}

/// Nimmt einen Vorschlag mit dem gerade angelegten Einsatz an (Design-Doc D7): Leitstellennummer,
/// meldende Stelle (bei einer Veranstaltung ihr Veranstalter, sonst die Quelle) und Sachverhalt
/// aus dem Vorschlag, ETB-Eintrag zur Herkunft, Vorschlag geschlossen. Der Aufrufer hat `v` mit
/// [`offen_laden_tx`] in derselben Transaktion geladen.
pub async fn annehmen_tx(
    conn: &mut SqliteConnection,
    v: &Einsatzvorschlag,
    einsatz_id: i64,
    von: i64,
    jetzt: &str,
) -> Result<Entschieden, AppError> {
    let kuerze = |t: &str, max: usize| t.chars().take(max).collect::<String>();
    let stelle = v
        .veranstaltung
        .as_ref()
        .and_then(|e| e.veranstalter.as_deref())
        .unwrap_or(&v.source.name);
    let meldende_stelle = kuerze(stelle, crate::einsatz::MELDENDE_STELLE_MAX);
    let sachverhalt = [v.meldung.as_deref(), v.meldebild.as_deref()]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join("\n\n");
    sqlx::query(
        "UPDATE einsatz SET leitstellen_nr = COALESCE(?, leitstellen_nr), \
         meldende_stelle = ?, sachverhalt = COALESCE(NULLIF(?, ''), sachverhalt) WHERE id = ?",
    )
    .bind(&v.einsatznummer)
    .bind(meldende_stelle)
    .bind(sachverhalt)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    let etb_id = Some(etb_herkunft_tx(conn, einsatz_id, v, true, von).await?);
    let quittiert = schliessen_tx(
        conn,
        v.id,
        VorschlagZustand::Angenommen,
        Some(einsatz_id),
        von,
        jetzt,
    )
    .await?;
    Ok(Entschieden { quittiert, etb_id })
}

/// Verknüpft einen offenen Vorschlag mit einem laufenden Einsatz derselben Org (Design-Doc D8):
/// ETB-Eintrag dort, Leitstellennummer nur, wenn sie leer ist. Ein fremder oder unbekannter
/// Einsatz: 404.
///
/// Führt eine gekoppelte Instanz den Einsatz (hier ein Spiegel, LLH-1679, ADR-0202), geht der
/// ETB-Eintrag als Antrag an den Führer: beim Führer ein Eintrag des Kontos, „von“ wer verknüpft,
/// „an“ die Quelle. Die Einsatzdaten bleiben beim Führer, die Einsatznummer steht im Eintrag.
/// Ein Spiegel ohne laufenden Abgleich: 409.
pub async fn verknuepfen_tx(
    conn: &mut SqliteConnection,
    v: &Einsatzvorschlag,
    org_id: i64,
    einsatz_id: i64,
    von: i64,
    jetzt: &str,
) -> Result<Entschieden, AppError> {
    let einsatz: Option<(String, i64)> = sqlx::query_as(
        "SELECT e.status, EXISTS (SELECT 1 FROM einsatz_spiegel s WHERE s.einsatz_id = e.id) \
         FROM einsatz e WHERE e.id = ? AND e.org_id = ?",
    )
    .bind(einsatz_id)
    .bind(org_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((status, spiegel)) = einsatz else {
        return Err(AppError::NotFound);
    };
    if status != "aktiv" {
        return Err(AppError::Conflict(
            "Verknüpfen geht nur mit einem laufenden Einsatz.".into(),
        ));
    }
    let etb_id = if spiegel != 0 {
        if !crate::instanz::spiegel::antrag::abgleich_laeuft_tx(&mut *conn, einsatz_id).await? {
            return Err(AppError::Conflict(
                "Der Abgleich dieses Spiegels ist beendet; Verknüpfen geht nicht mehr.".into(),
            ));
        }
        let name: String = sqlx::query_scalar("SELECT anzeigename FROM benutzer WHERE id = ?")
            .bind(von)
            .fetch_one(&mut *conn)
            .await?;
        let an = v
            .source
            .name
            .chars()
            .take(crate::etb::PARTEI_MAX)
            .collect::<String>();
        crate::instanz::spiegel::antrag::etb_beantragen_tx(
            conn,
            einsatz_id,
            von,
            crate::etb::EtbTyp::Meldung,
            &herkunft_text(v, false),
            &name,
            &an,
        )
        .await?;
        None
    } else {
        sqlx::query(
            "UPDATE einsatz SET leitstellen_nr = ? WHERE id = ? AND leitstellen_nr IS NULL \
             AND ? IS NOT NULL",
        )
        .bind(&v.einsatznummer)
        .bind(einsatz_id)
        .bind(&v.einsatznummer)
        .execute(&mut *conn)
        .await?;
        Some(etb_herkunft_tx(conn, einsatz_id, v, false, von).await?)
    };
    let quittiert = schliessen_tx(
        conn,
        v.id,
        VorschlagZustand::Verknuepft,
        Some(einsatz_id),
        von,
        jetzt,
    )
    .await?;
    Ok(Entschieden { quittiert, etb_id })
}

/// Verwirft einen offenen Vorschlag; die Rohdaten fallen mit ihrer Frist.
pub async fn verwerfen_tx(
    conn: &mut SqliteConnection,
    v: &Einsatzvorschlag,
    von: i64,
    jetzt: &str,
) -> Result<Vec<BenachrichtigungZeile>, AppError> {
    schliessen_tx(conn, v.id, VorschlagZustand::Verworfen, None, von, jetzt).await
}

/// Legt einen Probealarm an (Design-Doc D9): ein Vorschlag mit `is_test`, ohne Rohdaten.
pub async fn probealarm_tx(
    conn: &mut SqliteConnection,
    quelle: &Quelle<'_>,
    jetzt: &str,
) -> Result<i64, AppError> {
    let alarm = Alarm {
        is_test: true,
        stichwort: Some("Probealarm".into()),
        meldung: Some("ÜBUNG – Probealarm".into()),
        ort: Einsatzort {
            text: Some("Musterstadt".into()),
            ..Einsatzort::default()
        },
        alarmiert_at: Some(jetzt.to_string()),
        ..Alarm::default()
    };
    let quelle = Quelle {
        art: QuelleArt::Probe,
        ..quelle.clone()
    };
    anlegen_tx(conn, &quelle, &alarm, None, jetzt).await
}

/// Die Deutung der letzten Meldung je Einwurf-Zugang der Org, mit ihrem Empfang („Anbindungen“
/// zeigt sie, Design-Doc D3).
pub async fn letzte_deutungen(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<std::collections::HashMap<String, (Option<Deutung>, String)>, AppError> {
    let zeilen: Vec<(String, Option<String>, String)> = sqlx::query_as(
        "SELECT a.zugang_id, a.deutung, COALESCE(a.erneut_empfangen_at, a.empfangen_at) \
         FROM alarmmeldung a WHERE a.id IN \
           (SELECT MAX(b.id) FROM alarmmeldung b WHERE b.org_id = ? GROUP BY b.zugang_id)",
    )
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen
        .into_iter()
        .map(|(zugang, deutung, at)| (zugang, (deutung.as_deref().and_then(Deutung::parse), at)))
        .collect())
}

/// Löschlauf (Design-Doc D13, D15): geschlossene Vorschläge [`AUFBEWAHRUNG_TAGE`] Tage nach dem
/// Schließen, offene ebenso lange nach der letzten Meldung. Einer aus einer Veranstaltung bleibt
/// mindestens bis so lange nach ihrem Ende, solange die Quelle sie noch liefert: sonst legte der
/// nächste Abgleich einen verworfenen neu an. Ihre Hinweise fallen mit (CASCADE), ihre Meldungen
/// verlieren nur den Bezug (die haben ihre eigene Frist).
pub async fn purge(pool: &SqlitePool, jetzt: &str) -> Result<u64, sqlx::Error> {
    let frist = format!("-{AUFBEWAHRUNG_TAGE} days");
    Ok(sqlx::query(
        "DELETE FROM einsatzvorschlag WHERE CASE WHEN ende_geplant_at IS NULL \
           THEN COALESCE(geschlossen_at, letzte_meldung_at) \
           ELSE MAX(COALESCE(geschlossen_at, ende_geplant_at), ende_geplant_at) END \
         < datetime(?, ?)",
    )
    .bind(jetzt)
    .bind(frist)
    .execute(pool)
    .await?
    .rows_affected())
}

/// Was eine geänderte Zählung der Rückmeldungen betrifft: der Vorschlag und, falls angenommen oder
/// verknüpft, sein Einsatz.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RueckmeldungenGeaendert {
    pub vorschlag_id: i64,
    pub einsatz_id: Option<i64>,
}

/// Schreibt die Zählung der Rückmeldungen an den Vorschlag eines Adapter-Alarms (LLH-2739), in der
/// Transaktion des Laufs. Nur wenn sich die Zahlen geändert haben; dann gilt `jetzt` als Zeitpunkt
/// der Änderung. `None`, wenn es keinen Vorschlag gibt oder nichts sich geändert hat.
pub async fn rueckmeldungen_setzen_tx(
    conn: &mut SqliteConnection,
    zugang_id: &str,
    external_id: &str,
    zaehlung: &super::divera::zaehlung::Rueckmeldungen,
    jetzt: &str,
) -> Result<Option<RueckmeldungenGeaendert>, AppError> {
    let zeile: Option<(i64, Option<i64>, Option<String>)> = sqlx::query_as(
        "SELECT id, einsatz_id, rueckmeldungen FROM einsatzvorschlag \
         WHERE zugang_id = ? AND external_id = ?",
    )
    .bind(zugang_id)
    .bind(external_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((id, einsatz_id, bisher)) = zeile else {
        return Ok(None);
    };
    let bisher: Option<super::divera::zaehlung::Rueckmeldungen> =
        bisher.and_then(|j| serde_json::from_str(&j).ok());
    if bisher.is_some_and(|b| b.gleiche_zahlen(zaehlung)) {
        return Ok(None);
    }
    let mut neu = zaehlung.clone();
    neu.geaendert_at = jetzt.to_string();
    sqlx::query("UPDATE einsatzvorschlag SET rueckmeldungen = ? WHERE id = ?")
        .bind(serde_json::to_string(&neu).map_err(|e| intern(e.to_string()))?)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    Ok(Some(RueckmeldungenGeaendert {
        vorschlag_id: id,
        einsatz_id,
    }))
}

/// Die Rückmeldungen der Alarme eines Einsatzes (LLH-2739): Vorschläge mit Zählung, die in ihn
/// übernommen oder mit ihm verknüpft sind, jüngste Alarmzeit zuerst.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
#[schema(as = EinsatzAlarmRueckmeldungen)]
pub struct AlarmRueckmeldungen {
    pub vorschlag_id: i64,
    /// Name der Anbindung, etwa „Divera 24/7“.
    pub quelle_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stichwort: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alarmiert_at: Option<String>,
    pub rueckmeldungen: super::divera::zaehlung::Rueckmeldungen,
}

pub async fn rueckmeldungen_im_einsatz(
    pool: &SqlitePool,
    org_id: i64,
    einsatz_id: i64,
) -> Result<Vec<AlarmRueckmeldungen>, AppError> {
    let zeilen: Vec<(i64, String, Option<String>, Option<String>, String)> = sqlx::query_as(
        "SELECT id, quelle_name, stichwort, alarmiert_at, rueckmeldungen FROM einsatzvorschlag \
         WHERE org_id = ? AND einsatz_id = ? AND rueckmeldungen IS NOT NULL \
         ORDER BY COALESCE(alarmiert_at, angelegt_at) DESC, id DESC",
    )
    .bind(org_id)
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .filter_map(
            |(vorschlag_id, quelle_name, stichwort, alarmiert_at, json)| {
                Some(AlarmRueckmeldungen {
                    vorschlag_id,
                    quelle_name,
                    stichwort,
                    alarmiert_at,
                    rueckmeldungen: serde_json::from_str(&json).ok()?,
                })
            },
        )
        .collect())
}

// `abgelaufen_sql!` nennt die Stunden als Literal.
const _: () = assert!(ABLAUF_STUNDEN == 12, "abgelaufen_sql! nennt 12 Stunden");

#[cfg(test)]
mod tests;
