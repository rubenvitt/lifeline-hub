//! Transport einer Person als Verlauf mit aktuellem Stand (LLH-1325, Change `y18v58dt-pat-kern`,
//! design.md D2/D6, Spec `personen-transport`).
//!
//! `person_transport` ist anhängend. Jede Zeile ist ein voller Stand aus Priorität, Art,
//! benötigter Fachrichtung, dem Patientenzuweisungscode (LLH-2550: Indikation, Dringlichkeit,
//! Liste) und der Zielklinik (LLH-2552), jedes Feld einzeln leer; alle leer heben den Transport
//! auf. Der Cache an `einsatz_person` folgt dem Stand mit der jüngsten Erfassungszeit, nicht der
//! Einfügung.

use crate::error::AppError;
use crate::geraet::bestaetigung::Bestaetigung;
use crate::person::pzc;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::SqliteConnection;
use sqlx::SqlitePool;
use utoipa::ToSchema;

wire_enum! {
    /// Transportpriorität (Spec `personen-transport`). String = CHECK in
    /// `migrations/0219_person_transport.sql`. Ordnet innerhalb der Sichtungskategorie, nie über
    /// ihr (design.md D10). Statuskategorie (Retain), deshalb darf sie ins ETB.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum TransportPrioritaet {
        Sofort => "sofort",
        Dringlich => "dringlich",
        Normal => "normal",
    }
}

wire_enum! {
    /// Transportart. Statuskategorie (Retain), erscheint aber nie im ETB oder Live-Kanal.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum TransportArt {
        Liegend => "liegend",
        Sitzend => "sitzend",
        MitNotarzt => "mit_notarzt",
    }
}

wire_enum! {
    /// Benötigte Fachrichtung des Zielkrankenhauses. Diagnosenah (Psychiatrie, Geburtshilfe):
    /// Scrub mit der Kategorie Behandlung (design.md D4), nie im ETB oder Live-Kanal.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum Fachrichtung {
        Unfallchirurgie => "unfallchirurgie",
        Verbrennung => "verbrennung",
        Kinder => "kinder",
        Neuro => "neuro",
        Innere => "innere",
        Geburtshilfe => "geburtshilfe",
        Psychiatrie => "psychiatrie",
        Sonstige => "sonstige",
    }
}

/// Ein Transportstand (1:1 zu `person_transport`). Alle Felder leer heißt „aufgehoben“.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct TransportAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    pub person_id: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<TransportPrioritaet>)]
    pub prioritaet: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<TransportArt>)]
    pub art: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<Fachrichtung>)]
    pub fachrichtung: Option<String>,
    /// Rückmeldeindikation des PZC (LLH-2550), drei Ziffern aus der Liste `pzc_liste`.
    /// Diagnosenah: Kategorie Behandlung, nie im ETB oder Live-Kanal.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pzc_indikation: Option<String>,
    /// Behandlungsdringlichkeit des PZC: 1 Notfall, 2 stationär, 3 ambulant. Diagnosenah wie die
    /// Indikation.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(minimum = 1)]
    pub pzc_dringlichkeit: Option<i64>,
    /// Kennung der PZC-Liste, aus der die Indikation stammt (`GET /api/pzc-lists`); nur mit
    /// Indikation.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pzc_liste: Option<String>,
    /// Die Dringlichkeit ist der unveränderte Vorschlag aus der Sichtung (SK I → 1, SK II → 2,
    /// SK III → 3); fehlt ohne Dringlichkeit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pzc_dringlichkeit_aus_sk: Option<bool>,
    /// Zuweisung der Leitstelle (LLH-2552): das Krankenhaus, das den Patienten nimmt, als Text.
    /// Noch kein Verbleib; der Verbleib „Transport“ übernimmt sie als Ziel. Nie im ETB.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zielklinik: Option<String>,
    /// Erfassungszeit; ohne Netz vorgemerkt die Zeit am Gerät, gekappt.
    pub zeitpunkt_at: String,
    /// Wann der Stand beim Server ankam.
    pub erfasst_at: String,
    pub erfasst_von: i64,
    /// Namentliche Bestätigung am Gerät (LFH-1046).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bestaetigt_name: Option<String>,
}

const SELECT_TRANSPORT: &str = "\
    SELECT id, einsatz_id, person_id, prioritaet, art, fachrichtung, pzc_indikation, \
           pzc_dringlichkeit, pzc_liste, pzc_dringlichkeit_aus_sk, zielklinik, zeitpunkt_at, \
           erfasst_at, erfasst_von, bestaetigt_name \
    FROM person_transport";

/// „Aktuell“ (Spec `personen-verlauf`, design.md D6): der Stand mit der jüngsten Erfassungszeit,
/// bei Gleichstand der später gespeicherte. Die einzige Stelle, die das für den Transport
/// festlegt; Cache, Vorgänger und Verlauf lesen dieselbe Ordnung.
macro_rules! transportfolge {
    () => {
        "ORDER BY zeitpunkt_at DESC, id DESC"
    };
}

/// Ein neuer Stand; die Katalogwerte sind geprüft, die Erfassungszeit gekappt.
#[derive(Debug)]
pub struct NeuerTransport<'a> {
    pub prioritaet: Option<TransportPrioritaet>,
    pub art: Option<TransportArt>,
    pub fachrichtung: Option<Fachrichtung>,
    /// Patientenzuweisungscode (LLH-2550), gegen die Liste geprüft ([`Pzc::pruefen`]).
    pub pzc: Pzc,
    /// Zielklinik (LLH-2552), getrimmt und höchstens [`crate::person::ZIELKLINIK_MAX`] Zeichen.
    pub zielklinik: Option<&'a str>,
    /// Erfassungszeit, bereits über `support::erfassungszeitpunkt` gekappt.
    pub zeitpunkt_at: &'a str,
    /// Idempotenzschlüssel der Offline-Queue.
    pub client_id: Option<&'a str>,
    /// Bereits über [`crate::geraet::bestaetigung::aufloesen`] geprüft.
    pub bestaetigung: Option<&'a Bestaetigung>,
}

/// Der Patientenzuweisungscode eines Stands ohne Alter (LLH-2550, Entwurf
/// `docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md`, Teil 1),
/// gegen seine Liste geprüft. Das Alter rechnet die Anzeige aus der Person.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Pzc {
    /// Nummer der Rückmeldeindikation, aus [`Self::liste`].
    pub indikation: Option<&'static str>,
    /// 1 Notfall, 2 stationär, 3 ambulant.
    pub dringlichkeit: Option<u8>,
    /// Kennung der Liste; nur mit Indikation.
    pub liste: Option<&'static str>,
    /// Die Dringlichkeit ist der Vorschlag aus der Sichtung; nur mit Dringlichkeit.
    pub dringlichkeit_aus_sk: bool,
}

impl Pzc {
    /// Prüft die Angaben eines Bodys. Fehlt `liste`, gilt die Liste des Einsatzes (`gueltige`).
    /// Unbekannte Liste, Indikation oder Dringlichkeit sind 400 (Katalogwert); eine Dringlichkeit,
    /// die die Liste für diese Indikation nicht vorsieht (Ost: 332 nur 1), ist 422.
    pub fn pruefen(
        indikation: Option<&str>,
        dringlichkeit: Option<i64>,
        liste: Option<&str>,
        dringlichkeit_aus_sk: bool,
        gueltige: &'static pzc::PzcListe,
    ) -> Result<Self, AppError> {
        let liste = match liste {
            Some(kennung) => pzc::liste(kennung)
                .ok_or_else(|| AppError::Validation("Unbekannte PZC-Liste".into()))?,
            None => gueltige,
        };
        let dringlichkeit = dringlichkeit
            .map(|d| {
                u8::try_from(d)
                    .ok()
                    .filter(|d| pzc::DRINGLICHKEITEN.contains(d))
                    .ok_or_else(|| AppError::Validation("Unbekannte Dringlichkeit".into()))
            })
            .transpose()?;
        let code = indikation
            .map(|nr| {
                liste
                    .code(nr)
                    .ok_or_else(|| AppError::Validation("Unbekannte Indikation".into()))
            })
            .transpose()?;
        if let (Some(code), Some(d)) = (code, dringlichkeit) {
            if !code.erlaubt_dringlichkeit(d) {
                return Err(AppError::UnprocessableEntity(format!(
                    "Dringlichkeit {d} ist für Indikation {} nicht vorgesehen",
                    code.nr
                )));
            }
        }
        Ok(Self {
            indikation: code.map(|c| c.nr.as_str()),
            dringlichkeit,
            liste: code.map(|_| liste.kennung.as_str()),
            dringlichkeit_aus_sk: dringlichkeit.is_some() && dringlichkeit_aus_sk,
        })
    }
}

/// Die PZC-Liste, die im Einsatz gilt: Einsatz ?? Organisation ?? Vorgabe (LLH-2549,
/// `einsatz::effektiv::effektive_pzc_liste`).
pub async fn gueltige_pzc_liste(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<&'static pzc::PzcListe, AppError> {
    let org_id: i64 = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_one(pool)
        .await?;
    let einst = crate::einsatz::einstellungen::laden_oder_default(pool, einsatz_id).await?;
    let org_einst = crate::org::einstellungen::laden_oder_default(pool, org_id).await?;
    Ok(crate::einsatz::effektiv::effektive_pzc_liste(
        &einst, &org_einst,
    ))
}

/// Ergebnis einer Erfassung.
#[derive(Debug)]
pub struct ErfassterTransport {
    pub transport: TransportAnzeige,
    /// Ob der Stand der aktuelle ist. Ein nachgereichter älterer gewinnt nicht.
    pub gewinnt: bool,
    /// Priorität des Stands, der in der Zeitfolge unmittelbar vor diesem liegt (`None` ohne
    /// Vorgänger oder ohne Priorität). Gewinnt der Stand, ist das der bisherige aktuelle.
    pub vorher: Option<TransportPrioritaet>,
    /// Priorität des aktuellen Stands nach dieser Erfassung (`None` = keine).
    pub aktuell: Option<TransportPrioritaet>,
}

impl ErfassterTransport {
    /// Die neue Priorität, wenn dieser Stand sie gegenüber seinem Vorgänger ändert; `Some(None)`
    /// heißt aufgehoben. Ein reiner Art- oder Fachrichtungswechsel ist `None`.
    pub fn prioritaetswechsel(&self) -> Option<Option<TransportPrioritaet>> {
        let neu = self
            .transport
            .prioritaet
            .as_deref()
            .and_then(TransportPrioritaet::parse);
        (neu != self.vorher).then_some(neu)
    }
}

/// Erfasst einen Stand anhängend und bestimmt den Cache neu aus dem jüngsten Stand, auf der
/// offenen Verbindung des Aufrufers (er bündelt es mit dem ETB in EINE `write_retry!`-Transaktion).
pub async fn erfassen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person_id: i64,
    neu: &NeuerTransport<'_>,
    erfasst_von: i64,
) -> Result<ErfassterTransport, AppError> {
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO person_transport (einsatz_id, person_id, prioritaet, art, fachrichtung, \
            pzc_indikation, pzc_dringlichkeit, pzc_liste, pzc_dringlichkeit_aus_sk, zielklinik, \
            zeitpunkt_at, erfasst_at, erfasst_von, bestaetigt_personal_id, bestaetigt_name, \
            client_id) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%d %H:%M:%S','now'), ?, ?, ?, \
                 ?) \
         RETURNING id",
    )
    .bind(einsatz_id)
    .bind(person_id)
    .bind(neu.prioritaet.map(|p| p.as_str()))
    .bind(neu.art.map(|a| a.as_str()))
    .bind(neu.fachrichtung.map(|f| f.as_str()))
    .bind(neu.pzc.indikation)
    .bind(neu.pzc.dringlichkeit.map(i64::from))
    .bind(neu.pzc.liste)
    .bind(neu.pzc.dringlichkeit.map(|_| neu.pzc.dringlichkeit_aus_sk))
    .bind(neu.zielklinik)
    .bind(neu.zeitpunkt_at)
    .bind(erfasst_von)
    .bind(neu.bestaetigung.map(|b| b.personal_id))
    .bind(neu.bestaetigung.map(|b| b.name.as_str()))
    .bind(neu.client_id)
    .fetch_one(&mut *conn)
    .await?;
    let transport = laden_tx(conn, einsatz_id, id).await?;

    // Vorgänger in der Zeitfolge: der jüngste Stand vor diesem (gleiche Zeit: früher gespeichert).
    let vorher: Option<Option<String>> = sqlx::query_scalar(concat!(
        "SELECT prioritaet FROM person_transport \
         WHERE einsatz_id = ?1 AND person_id = ?2 \
           AND (zeitpunkt_at < ?3 OR (zeitpunkt_at = ?3 AND id < ?4)) ",
        transportfolge!(),
        " LIMIT 1"
    ))
    .bind(einsatz_id)
    .bind(person_id)
    .bind(&transport.zeitpunkt_at)
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    let vorher = vorher
        .flatten()
        .as_deref()
        .and_then(TransportPrioritaet::parse);

    let (juengste, aktuell): (i64, Option<String>) = sqlx::query_as(concat!(
        "SELECT id, prioritaet FROM person_transport WHERE einsatz_id = ? AND person_id = ? ",
        transportfolge!(),
        " LIMIT 1"
    ))
    .bind(einsatz_id)
    .bind(person_id)
    .fetch_one(&mut *conn)
    .await?;
    sqlx::query(
        "UPDATE einsatz_person SET \
            transport_prioritaet = (SELECT prioritaet FROM person_transport WHERE id = ?1), \
            transport_art = (SELECT art FROM person_transport WHERE id = ?1), \
            transport_fachrichtung = (SELECT fachrichtung FROM person_transport WHERE id = ?1), \
            transport_pzc_indikation = (SELECT pzc_indikation FROM person_transport \
                                        WHERE id = ?1), \
            transport_pzc_dringlichkeit = (SELECT pzc_dringlichkeit FROM person_transport \
                                           WHERE id = ?1), \
            transport_pzc_liste = (SELECT pzc_liste FROM person_transport WHERE id = ?1), \
            transport_pzc_dringlichkeit_aus_sk = (SELECT pzc_dringlichkeit_aus_sk \
                                                  FROM person_transport WHERE id = ?1), \
            transport_zielklinik = (SELECT zielklinik FROM person_transport WHERE id = ?1), \
            transport_at = (SELECT CASE WHEN prioritaet IS NULL AND art IS NULL \
                                         AND fachrichtung IS NULL AND pzc_indikation IS NULL \
                                         AND pzc_dringlichkeit IS NULL AND zielklinik IS NULL \
                                    THEN NULL \
                                    ELSE zeitpunkt_at END \
                            FROM person_transport WHERE id = ?1) \
         WHERE id = ?2 AND einsatz_id = ?3",
    )
    .bind(juengste)
    .bind(person_id)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await?;
    super::repo::record_handlung_tx(conn, einsatz_id, person_id).await?;
    Ok(ErfassterTransport {
        transport,
        gewinnt: juengste == id,
        vorher,
        aktuell: aktuell.as_deref().and_then(TransportPrioritaet::parse),
    })
}

/// Der schon gespeicherte Stand zu einer `client_id` im Einsatz (Replay der Offline-Queue).
pub async fn nach_client_id(
    executor: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    client_id: &str,
) -> Result<Option<TransportAnzeige>, AppError> {
    super::load_by_client_id(executor, SELECT_TRANSPORT, einsatz_id, client_id).await
}

/// Lädt einen Stand auf einer offenen Verbindung; `NotFound`, falls nicht zum Einsatz.
pub async fn laden_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    id: i64,
) -> Result<TransportAnzeige, AppError> {
    sqlx::query_as::<_, TransportAnzeige>(sqlx::AssertSqlSafe(format!(
        "{SELECT_TRANSPORT} WHERE id = ? AND einsatz_id = ?"
    )))
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// Transport-Verlauf einer Person, der aktuelle Stand zuerst.
pub async fn liste_je_person(
    pool: &SqlitePool,
    einsatz_id: i64,
    person_id: i64,
) -> Result<Vec<TransportAnzeige>, AppError> {
    Ok(
        sqlx::query_as::<_, TransportAnzeige>(sqlx::AssertSqlSafe(format!(
            "{SELECT_TRANSPORT} WHERE einsatz_id = ? AND person_id = ? {}",
            transportfolge!()
        )))
        .bind(einsatz_id)
        .bind(person_id)
        .fetch_all(pool)
        .await?,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ost() -> &'static pzc::PzcListe {
        pzc::liste("ost-1.1").unwrap()
    }

    #[test]
    fn ohne_liste_gilt_die_des_einsatzes_und_mit_liste_die_genannte() {
        let p = Pzc::pruefen(Some("332"), Some(1), None, true, ost()).unwrap();
        assert_eq!(
            p,
            Pzc {
                indikation: Some("332"),
                dringlichkeit: Some(1),
                liste: Some("ost-1.1"),
                dringlichkeit_aus_sk: true,
            }
        );
        let p = Pzc::pruefen(Some("332"), Some(2), Some("by-2023-12"), false, ost()).unwrap();
        assert_eq!(p.liste, Some("by-2023-12"), "Bayern schränkt 332 nicht ein");
    }

    #[test]
    fn liste_und_marke_nur_mit_ihrem_wert() {
        let p = Pzc::pruefen(None, None, Some("by-2023-12"), true, ost()).unwrap();
        assert_eq!(
            p,
            Pzc::default(),
            "ohne Indikation keine Liste, ohne Dringlichkeit keine Marke"
        );
        let p = Pzc::pruefen(None, Some(3), None, true, ost()).unwrap();
        assert_eq!((p.liste, p.dringlichkeit_aus_sk), (None, true));
    }

    #[test]
    fn unbekannte_werte_sind_400_und_eine_gesperrte_dringlichkeit_422() {
        for (i, d, l) in [
            (Some("999"), None, None),
            (Some("33"), None, None),
            (None, Some(0), None),
            (None, Some(4), None),
            (None, None, Some("bund-9")),
        ] {
            assert!(
                matches!(
                    Pzc::pruefen(i, d, l, false, ost()),
                    Err(AppError::Validation(_))
                ),
                "{i:?} {d:?} {l:?}"
            );
        }
        assert!(matches!(
            Pzc::pruefen(Some("421"), Some(2), None, false, ost()),
            Err(AppError::UnprocessableEntity(_))
        ));
    }
}
