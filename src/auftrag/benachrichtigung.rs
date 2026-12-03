//! Benachrichtigungen der Aufträge (LLH-1212, Change `kcjecn9e-benachrichtigungskonzept`, Spec
//! `benachrichtigungen`, „Auftrag erteilt“ und „Auftrag quittiert oder erledigt“).
//!
//! Die Schreibwege rufen diese Funktionen nach dem Commit und nur beim Übergang: Erteilen meldet
//! die Empfänger des neuen Auftrags, eine Berichtigung nur die hinzugekommenen, die erste Quittung
//! einer Empfänger-Zeile und der Vollzug melden dem Auftraggeber. Wer etwas bekommt, entscheidet
//! [`crate::benachrichtigung::melden`] (`src/AGENTS.md`, Benachrichtigungen); hier steht nur, wer
//! als Adressat gemeint ist.

use super::repo::EmpfaengerEingabe;
use super::{EMPF_ABSCHNITT, EMPF_EINHEIT, EMPF_FAHRZEUG, EMPF_FUNKTION, EMPF_PERSON};
use crate::benachrichtigung::{
    melden, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::error::AppError;
use crate::fuehrung::Fuehrungsfunktion;
use crate::live::LiveHub;
use sqlx::SqlitePool;

/// Der Adressat einer Empfänger-Zeile, der sich ohne Abfrage ergibt: eine Katalogfunktion oder
/// eine Einsatzkraft. Extern und eine Funktion als Freitext haben keinen Nutzer; Einheit,
/// Abschnitt und Fahrzeug löst [`adressat_der_zeile`] über ihre Führung auf.
fn adressat(
    typ: &str,
    funktion: Option<Fuehrungsfunktion>,
    person_id: Option<i64>,
) -> Option<Adressat> {
    match (typ, funktion, person_id) {
        (EMPF_FUNKTION, Some(f), _) => Some(Adressat::Funktion(f)),
        (EMPF_PERSON, _, Some(ep)) => Some(Adressat::Person(ep)),
        _ => None,
    }
}

/// Eine Empfänger-Zeile, so weit die Auflösung sie braucht.
#[derive(Debug, Clone, Copy)]
pub struct Ziel<'a> {
    pub typ: &'a str,
    pub funktion: Option<Fuehrungsfunktion>,
    pub person_id: Option<i64>,
    pub einheit_id: Option<i64>,
    pub abschnitt_id: Option<i64>,
    pub fahrzeug_id: Option<i64>,
}

/// Die Abfrage, die zu einer Einheit, einem Abschnitt oder einem Fahrzeug die verantwortliche
/// Einsatzkraft liest (LLH-2277): Einheit → Einheitsführer, Abschnitt → Abschnittsleiter,
/// Fahrzeug → Führer der Einheit, der es zugeordnet ist. Alles im eigenen Einsatz.
fn fuehrung_sql(typ: &str) -> Option<&'static str> {
    match typ {
        EMPF_EINHEIT => {
            Some("SELECT fuehrer_id FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?")
        }
        EMPF_ABSCHNITT => {
            Some("SELECT leiter_id FROM einsatzabschnitt WHERE id = ? AND einsatz_id = ?")
        }
        EMPF_FAHRZEUG => Some(
            "SELECT e.fuehrer_id FROM einsatz_fahrzeug f \
             JOIN einsatz_einheit e ON e.id = f.einheit_id AND e.einsatz_id = f.einsatz_id \
             WHERE f.id = ? AND f.einsatz_id = ?",
        ),
        _ => None,
    }
}

/// Der Adressat einer Empfänger-Zeile (LLH-2277, Spec „Auftrag erteilt“): Funktion und Person
/// direkt, Einheit, Abschnitt und Fahrzeug über ihre Führung als [`Adressat::Person`] — erreicht
/// wird sie nur, wenn ihr Personal mit einem Konto verknüpft ist, das entscheidet
/// [`crate::benachrichtigung::melden`]. Extern und eine Funktion als Freitext bleiben ohne
/// Adressaten. Dieselbe Regel für „Neuer Auftrag“ und „Auftrag überfällig“.
pub async fn adressat_der_zeile(
    pool: &SqlitePool,
    einsatz_id: i64,
    ziel: Ziel<'_>,
) -> Result<Option<Adressat>, AppError> {
    if let Some(a) = adressat(ziel.typ, ziel.funktion, ziel.person_id) {
        return Ok(Some(a));
    }
    let id = match ziel.typ {
        EMPF_EINHEIT => ziel.einheit_id,
        EMPF_ABSCHNITT => ziel.abschnitt_id,
        EMPF_FAHRZEUG => ziel.fahrzeug_id,
        _ => None,
    };
    let (Some(sql), Some(id)) = (fuehrung_sql(ziel.typ), id) else {
        return Ok(None);
    };
    let fuehrung: Option<Option<i64>> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?;
    Ok(fuehrung.flatten().map(Adressat::Person))
}

/// Die Adressaten mehrerer Zeilen; eine Zeile, deren Führung nicht lesbar ist, wird geloggt und
/// übergangen (wie jeder Fehler beim Melden).
async fn adressaten_der_zeilen(
    pool: &SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
    ziele: &[Ziel<'_>],
) -> Vec<Adressat> {
    let mut adressaten = Vec::new();
    for &ziel in ziele {
        match adressat_der_zeile(pool, einsatz_id, ziel).await {
            Ok(Some(a)) => adressaten.push(a),
            Ok(None) => {}
            Err(e) => {
                tracing::warn!(auftrag_id, fehler = %e, "Führung des Empfängers nicht lesbar");
            }
        }
    }
    adressaten
}

/// Meldet `auftrag_erteilt` an die genannten Adressaten; ohne Adressaten nichts.
async fn erteilt_an(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    ausloeser_id: i64,
    adressaten: impl IntoIterator<Item = Adressat>,
) {
    let anlass = adressaten.into_iter().fold(
        Anlass::neu(
            einsatz_id,
            BenachrichtigungArt::AuftragErteilt,
            Bezug::neu(BenachrichtigungBezugTyp::Auftrag, auftrag_id),
        )
        .von(ausloeser_id),
        Anlass::an,
    );
    if !anlass.adressaten.is_empty() {
        melden(pool, live, anlass).await;
    }
}

/// Ein Auftrag wurde erteilt (direkt, aus ETB, Meldung oder Chat): seine Empfänger bekommen
/// „Neuer Auftrag“ ([`adressat_der_zeile`]), der Erteilende nicht. Liest die Empfänger nach dem
/// Commit; ein Lesefehler wird wie jeder Fehler beim Melden nur geloggt.
pub async fn erteilt(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    ausloeser_id: i64,
) {
    let empfaenger = match super::repo::empfaenger_von(pool, auftrag_id).await {
        Ok(e) => e,
        Err(e) => {
            tracing::warn!(auftrag_id, fehler = %e, "Empfänger für die Benachrichtigung nicht lesbar");
            return;
        }
    };
    let ziele: Vec<Ziel<'_>> = empfaenger
        .iter()
        .map(|e| Ziel {
            typ: e.empfaenger_typ.as_str(),
            funktion: e.funktion.as_deref().and_then(Fuehrungsfunktion::parse),
            person_id: e.person_id,
            einheit_id: e.einheit_id,
            abschnitt_id: e.abschnitt_id,
            fahrzeug_id: e.fahrzeug_id,
        })
        .collect();
    let adressaten = adressaten_der_zeilen(pool, einsatz_id, auftrag_id, &ziele).await;
    erteilt_an(pool, live, einsatz_id, auftrag_id, ausloeser_id, adressaten).await;
}

/// Eine Berichtigung hat Empfänger hinzugefügt (LLH-1098): nur sie bekommen „Neuer Auftrag“;
/// bleibende Empfänger kennen den Auftrag schon.
pub async fn empfaenger_hinzugekommen(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    ausloeser_id: i64,
    hinzu: &[EmpfaengerEingabe],
) {
    let ziele: Vec<Ziel<'_>> = hinzu
        .iter()
        .map(|e| Ziel {
            typ: e.empfaenger_typ.as_str(),
            funktion: e.funktion,
            person_id: e.person_id,
            einheit_id: e.einheit_id,
            abschnitt_id: e.abschnitt_id,
            fahrzeug_id: e.fahrzeug_id,
        })
        .collect();
    let adressaten = adressaten_der_zeilen(pool, einsatz_id, auftrag_id, &ziele).await;
    erteilt_an(pool, live, einsatz_id, auftrag_id, ausloeser_id, adressaten).await;
}

/// Eine Empfänger-Zeile wurde zum ersten Mal quittiert: der Auftraggeber bekommt „Auftrag
/// quittiert“. Bezug ist die Zeile, damit die Detailzeile den Empfänger nennen kann.
pub async fn quittiert(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    empfaenger_zeile_id: i64,
    auftraggeber_id: i64,
    ausloeser_id: i64,
) {
    melden(
        pool,
        live,
        Anlass::neu(
            einsatz_id,
            BenachrichtigungArt::AuftragQuittiert,
            Bezug::neu(
                BenachrichtigungBezugTyp::AuftragEmpfaenger,
                empfaenger_zeile_id,
            ),
        )
        .von(ausloeser_id)
        .an(Adressat::Nutzer(auftraggeber_id)),
    )
    .await;
}

/// Eine Empfänger-Zeile hat den Auftrag abgelehnt (Helfer-App, LLH-2154): der Auftraggeber
/// bekommt „Auftrag abgelehnt“. Bezug ist die Zeile wie bei der Quittung.
pub async fn abgelehnt(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    empfaenger_zeile_id: i64,
    auftraggeber_id: i64,
    ausloeser_id: i64,
) {
    melden(
        pool,
        live,
        Anlass::neu(
            einsatz_id,
            BenachrichtigungArt::AuftragAbgelehnt,
            Bezug::neu(
                BenachrichtigungBezugTyp::AuftragEmpfaenger,
                empfaenger_zeile_id,
            ),
        )
        .von(ausloeser_id)
        .an(Adressat::Nutzer(auftraggeber_id)),
    )
    .await;
}

/// Ein Empfänger hat den Auftrag erledigt gemeldet (Vollzug): der Auftraggeber bekommt „Auftrag
/// erledigt“.
pub async fn erledigt(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    auftrag_id: i64,
    auftraggeber_id: i64,
    ausloeser_id: i64,
) {
    melden(
        pool,
        live,
        Anlass::neu(
            einsatz_id,
            BenachrichtigungArt::AuftragErledigt,
            Bezug::neu(BenachrichtigungBezugTyp::Auftrag, auftrag_id),
        )
        .von(ausloeser_id)
        .an(Adressat::Nutzer(auftraggeber_id)),
    )
    .await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auftrag::EmpfaengerTyp;

    #[test]
    fn ohne_abfrage_nur_katalogfunktion_und_person() {
        assert_eq!(
            adressat(EMPF_FUNKTION, Some(Fuehrungsfunktion::S2), None),
            Some(Adressat::Funktion(Fuehrungsfunktion::S2))
        );
        assert_eq!(
            adressat(EMPF_PERSON, None, Some(7)),
            Some(Adressat::Person(7))
        );
        assert_eq!(adressat(EMPF_FUNKTION, None, None), None, "Freitext");
        // Einheit, Abschnitt und Fahrzeug brauchen die Abfrage ihrer Führung (`fuehrung_sql`).
        for typ in [
            EmpfaengerTyp::Abschnitt,
            EmpfaengerTyp::Einheit,
            EmpfaengerTyp::Fahrzeug,
            EmpfaengerTyp::Extern,
        ] {
            assert_eq!(
                adressat(typ.as_str(), Some(Fuehrungsfunktion::S2), Some(7)),
                None,
                "{}",
                typ.as_str()
            );
        }
    }

    #[test]
    fn einheit_abschnitt_fahrzeug_lesen_ihre_fuehrung() {
        for typ in [EMPF_EINHEIT, EMPF_ABSCHNITT, EMPF_FAHRZEUG] {
            assert!(fuehrung_sql(typ).is_some(), "{typ}");
        }
        for typ in [EMPF_FUNKTION, EMPF_PERSON, EmpfaengerTyp::Extern.as_str()] {
            assert!(fuehrung_sql(typ).is_none(), "{typ}");
        }
    }
}
