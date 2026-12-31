//! Was eine ausgelöste Erinnerung benachrichtigt (LLH-1209, Change
//! `kcjecn9e-benachrichtigungskonzept`, tasks.md 3.1–3.4, Spec `benachrichtigungen`). Der
//! Scheduler ruft [`melden`] nach dem Schreiben seines Merkers; es gibt keinen Auslöser, die
//! Empfänger löst allein `benachrichtigung::melden` auf (`src/AGENTS.md`, Benachrichtigungen).
//!
//! Je Anlass genau EINE Art, nie dieselbe Sache doppelt:
//!
//! - Frist einer Sofortmeldung (Auto-Frist): `sofortmeldung_eskaliert` an alle mit dem Modul
//!   Meldungen, auch den Erfasser, wenn dieser Tick sie eskaliert hat; sonst nichts.
//! - Quittierfrist eines Auftrags (Auto-Frist): `auftrag_ueberfaellig` an den Auftraggeber und an
//!   die Funktionen und Personen, die noch nicht quittiert haben; nur, solange er überfällig ist.
//! - Erledigungsfrist eines Auftrags (Auto-Frist, Bezug `auftrag_erledigung`, LLH-2743):
//!   dieselbe Art an den Auftraggeber und an alle Empfänger, die weder abgelehnt noch erledigt
//!   haben; nur, solange er weder vollzogen noch abgenommen ist.
//! - Fristen einer Ablösungsschicht: `abloesung_vorwarnung` bzw. `abloesung_faellig` an alle mit
//!   dem Modul Ablösung. Keine zweite Benachrichtigung als Erinnerung. Ist die Schicht laut Plan
//!   fällig (LLH-1555 Welle 3), meldet sich ihr Zeitpunkt (`schichtplan_wechsel`) statt ihrer,
//!   einmal für alle Schichten, die zu ihm wechseln, und nur mit der Vorwarnung: Die Fälligkeit
//!   schweigt, wenn die Vorwarnung der Schicht schon ausgelöst hat. Der Planungshinweis
//!   (LLH-1131) meldet `abloesung_planung` ebenso, aber nur, solange die Schicht läuft und keine
//!   ablösende Einheit geplant ist.
//! - Jede andere Erinnerung, auch eine von Hand mit Bezug auf Meldung oder Auftrag:
//!   `erinnerung_faellig` an ihre Empfängerfunktion, ohne eine solche an den Ersteller. Eskaliert
//!   ihr Tick eine Sofortmeldung (der Scheduler prüft die Frist bei jedem Meldungsbezug), kommt
//!   die Eskalation dazu: zwei Anlässe, zwei Empfängerkreise; die Auto-Frist der Meldung findet
//!   sie danach schon eskaliert und schweigt.

use super::repo::FaelligeErinnerung;
use crate::benachrichtigung::{
    self, Adressat, Anlass, BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug,
};
use crate::error::AppError;
use crate::fuehrung::Fuehrungsfunktion;
use crate::kommunikation::{
    OBJEKT_ABLOESUNG, OBJEKT_ABLOESUNG_PLANUNG, OBJEKT_ABLOESUNG_VORWARNUNG, OBJEKT_AUFTRAG,
    OBJEKT_AUFTRAG_ERLEDIGUNG, OBJEKT_MELDUNG,
};
use crate::live::LiveHub;
use sqlx::SqlitePool;

/// Meldet die Benachrichtigungen einer ausgelösten Erinnerung. `eskaliert`: die Sofortmeldung,
/// die dieser Tick über den Bezug der Erinnerung gerade eskaliert hat. Fehler werden geloggt, nie
/// weitergereicht: der Merker ist schon geschrieben, ein Wiederholen gäbe es ohnehin nicht.
pub async fn melden(
    pool: &SqlitePool,
    live: &LiveHub,
    f: &FaelligeErinnerung,
    eskaliert: Option<i64>,
) {
    let neu = |art, typ, id| Anlass::neu(f.einsatz_id, art, Bezug::neu(typ, id));
    if let Some(id) = eskaliert {
        let eskalation = neu(
            BenachrichtigungArt::SofortmeldungEskaliert,
            BenachrichtigungBezugTyp::Meldung,
            id,
        )
        .an(Adressat::ModulLeser("meldungen"));
        benachrichtigung::melden(pool, live, eskalation).await;
    }
    match anlass(pool, f).await {
        Ok(Some(a)) => {
            benachrichtigung::melden(pool, live, a).await;
        }
        Ok(None) => {}
        Err(e) => {
            tracing::warn!(erinnerung_id = f.id, fehler = %e, "Benachrichtigung nicht gebildet");
        }
    }
}

/// Der Anlass der Erinnerung selbst, ohne die Eskalation (siehe [`melden`]).
pub async fn anlass(pool: &SqlitePool, f: &FaelligeErinnerung) -> Result<Option<Anlass>, AppError> {
    let neu = |art, typ, id| Anlass::neu(f.einsatz_id, art, Bezug::neu(typ, id));
    let auto_frist = f.quelle == super::QUELLE_AUTO_FRIST;
    let bezug = f.bezug_typ.as_deref().zip(f.bezug_id);
    Ok(match bezug {
        // Die Bestätigungsfrist meldet sich nur als Eskalation.
        Some((OBJEKT_MELDUNG, _)) if auto_frist => None,
        Some((OBJEKT_AUFTRAG, id)) if auto_frist => {
            auftrag_ueberfaellig(pool, f.einsatz_id, id).await?
        }
        Some((OBJEKT_AUFTRAG_ERLEDIGUNG, id)) if auto_frist => {
            auftrag_unerledigt(pool, f.einsatz_id, id).await?
        }
        Some((OBJEKT_ABLOESUNG_PLANUNG, id)) => {
            planung_offen(pool, f.einsatz_id, id).await?.then(|| {
                neu(
                    BenachrichtigungArt::AbloesungPlanung,
                    BenachrichtigungBezugTyp::Abloesung,
                    id,
                )
                .an(Adressat::ModulLeser("abloesung"))
            })
        }
        Some((typ @ (OBJEKT_ABLOESUNG | OBJEKT_ABLOESUNG_VORWARNUNG), id)) => {
            let art = if typ == OBJEKT_ABLOESUNG {
                BenachrichtigungArt::AbloesungFaellig
            } else {
                BenachrichtigungArt::AbloesungVorwarnung
            };
            match crate::abloesung::repo::load_wechselminute(pool, id).await? {
                // Laut Plan kein zweiter Hinweis zum Zeitpunkt selbst (LLH-1555, Ruben 12.11.):
                // Wer die Vorwarnung bekam, sieht die Fälligkeit in der Leiste. Nur eine Schicht,
                // deren Vorwarnung nie ausgelöst hat (zu spät hinzugekommen), meldet ihn.
                Some(_) if typ == OBJEKT_ABLOESUNG && vorwarnung_ausgeloest(pool, id).await? => {
                    None
                }
                // Laut Plan: einmal je Zeitpunkt (LLH-1555 Welle 3, EEMUA 191). Die erste Frist
                // des Zeitpunkts meldet, jede weitere findet ihn offen gemeldet und schweigt: der
                // Text zählt sie beim Lesen mit. Ist der Hinweis schon quittiert, meldet eine
                // später hinzugekommene Schicht ihn neu, statt ohne Hinweis fällig zu werden.
                Some(minute) => {
                    let offen = benachrichtigung::repo::offen_zum_bezug(
                        pool,
                        f.einsatz_id,
                        art,
                        BenachrichtigungBezugTyp::SchichtplanWechsel,
                        minute,
                    )
                    .await?;
                    (!offen).then(|| {
                        neu(art, BenachrichtigungBezugTyp::SchichtplanWechsel, minute)
                            .an(Adressat::ModulLeser("abloesung"))
                    })
                }
                None => Some(
                    neu(art, BenachrichtigungBezugTyp::Abloesung, id)
                        .an(Adressat::ModulLeser("abloesung")),
                ),
            }
        }
        _ => {
            let an = match f
                .empfaenger_funktion_code
                .as_deref()
                .and_then(Fuehrungsfunktion::parse)
            {
                Some(funktion) => funktion_oder_ersatz(pool, f, funktion).await?,
                None => Adressat::Nutzer(f.erstellt_von_id),
            };
            Some(
                neu(
                    BenachrichtigungArt::ErinnerungFaellig,
                    BenachrichtigungBezugTyp::Erinnerung,
                    f.id,
                )
                .an(an),
            )
        }
    })
}

/// Wen eine fällige Erinnerung an `funktion` erreicht (LLH-2277, Spec „Fällige Erinnerung
/// erreicht ihre Empfänger“): die Funktion; ist sie unbesetzt, ihren Ersteller; darf der im
/// Einsatz nicht (mehr) handeln, die Einsatzleitung (Funktion EL). Ist auch die unbesetzt, bleibt
/// es still, die Erinnerung steht weiter unter „Fällig“.
pub async fn funktion_oder_ersatz(
    pool: &SqlitePool,
    f: &FaelligeErinnerung,
    funktion: Fuehrungsfunktion,
) -> Result<Adressat, AppError> {
    let (besetzt, ersteller_handelt) = benachrichtigung::aufloesung::funktion_besetzt_und_handelt(
        pool,
        f.einsatz_id,
        funktion,
        f.erstellt_von_id,
    )
    .await?;
    Ok(match (besetzt, ersteller_handelt) {
        (true, _) => Adressat::Funktion(funktion),
        (false, true) => Adressat::Nutzer(f.erstellt_von_id),
        (false, false) => Adressat::Funktion(Fuehrungsfunktion::El),
    })
}

/// Ob die offene Vorwarn-Frist einer Schicht schon ausgelöst hat. Eine verschobene Schicht stellt
/// die Frist neu (`zuletzt_ausgeloest_at` leer) oder schließt sie, wenn die Vorwarnzeit schon
/// vorbei ist: beides zählt als nicht gewarnt.
pub async fn vorwarnung_ausgeloest(pool: &SqlitePool, id: i64) -> Result<bool, AppError> {
    let r: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM erinnerung \
         WHERE quelle = 'auto_frist' AND status = 'offen' AND bezug_typ = ? AND bezug_id = ? \
           AND zuletzt_ausgeloest_at IS NOT NULL",
    )
    .bind(OBJEKT_ABLOESUNG_VORWARNUNG)
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(r.is_some())
}

/// Ob der Planungshinweis einer Schicht noch gilt (LLH-1131): sie läuft, und weder die
/// Einzelplanung noch die Ablöser-Liste nennt eine ablösende Einheit, kein Besatzungswechsel
/// ist geplant (LLH-1319), und laut Plan hat sie keinen besetzten Folgeblock und ihr Posten endet
/// nicht (LLH-1555). Das Planen schließt die Frist schon; das hier ist das Netz gegen einen Tick
/// im selben Augenblick.
pub async fn planung_offen(pool: &SqlitePool, einsatz_id: i64, id: i64) -> Result<bool, AppError> {
    let r: Option<i64> = sqlx::query_scalar(concat!(
        "SELECT 1 FROM einsatz_abloesung a \
         WHERE a.id = ? AND a.einsatz_id = ? AND a.status = 'laufend' \
           AND a.abloesende_einheit_id IS NULL \
           AND NOT EXISTS (SELECT 1 FROM einsatz_abloesung_abloeser l WHERE l.abloesung_id = a.id) \
           AND NOT EXISTS (SELECT 1 FROM einsatz_abloesung_besatzung_plan p \
                           WHERE p.abloesung_id = a.id) \
           AND NOT ",
        crate::abloesung::schichtplan::kopplung::plan_braucht_keine_planung_sql!()
    ))
    .bind(id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?;
    Ok(r.is_some())
}

/// Der Anlass eines überfälligen Auftrags: Auftraggeber und jeder Empfänger, dessen Zeile noch
/// nicht quittiert ist (Einheit, Abschnitt und Fahrzeug über ihre Führung, LLH-2277) (Spec „Überfälliger Auftrag alarmiert Auftraggeber und
/// Empfänger“). `None`, wenn er nicht (mehr) überfällig ist: aufgehoben, fremd, gelöscht oder
/// von allen quittiert — dieselbe Regel wie `ist_ueberfaellig_sql!` ohne die Frist, die der
/// Scheduler schon geprüft hat.
pub async fn auftrag_ueberfaellig(
    pool: &SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
) -> Result<Option<Anlass>, AppError> {
    let auftraggeber: Option<i64> = sqlx::query_scalar(
        "SELECT erstellt_von_id FROM auftrag \
         WHERE id = ? AND einsatz_id = ? AND aufgehoben_at IS NULL",
    )
    .bind(auftrag_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?;
    let Some(auftraggeber) = auftraggeber else {
        return Ok(None);
    };
    anlass_an_zeilen(
        pool,
        einsatz_id,
        auftrag_id,
        auftraggeber,
        "quittiert_at IS NULL",
    )
    .await
}

/// Der Anlass einer abgelaufenen Erledigungsfrist (LLH-2743): Auftraggeber und jeder Empfänger,
/// dessen Zeile weder abgelehnt noch erledigt ist, nach derselben Regel wie
/// [`auftrag_ueberfaellig`]. `None`, wenn der Auftrag aufgehoben, fremd, gelöscht, vollzogen oder
/// abgenommen ist, wie `erledigungsfrist_ueberschritten_sql!` ohne die Frist.
pub async fn auftrag_unerledigt(
    pool: &SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
) -> Result<Option<Anlass>, AppError> {
    let auftraggeber: Option<i64> = sqlx::query_scalar(
        "SELECT a.erstellt_von_id FROM auftrag a \
         LEFT JOIN kommunikation_status ks ON ks.objekt_typ = 'auftrag' AND ks.objekt_id = a.id \
         WHERE a.id = ? AND a.einsatz_id = ? AND a.aufgehoben_at IS NULL \
           AND a.abgenommen_at IS NULL \
           AND COALESCE(ks.vollzug_status, 'offen') IN ('offen', 'in_arbeit')",
    )
    .bind(auftrag_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?;
    let Some(auftraggeber) = auftraggeber else {
        return Ok(None);
    };
    anlass_an_zeilen(
        pool,
        einsatz_id,
        auftrag_id,
        auftraggeber,
        "abgelehnt_at IS NULL AND erledigt_at IS NULL",
    )
    .await
    .map(|a| a.or_else(|| Some(auftrag_alarm(einsatz_id, auftrag_id, auftraggeber))))
}

/// „Auftrag überfällig“ an den Auftraggeber, ohne Empfänger.
fn auftrag_alarm(einsatz_id: i64, auftrag_id: i64, auftraggeber: i64) -> Anlass {
    Anlass::neu(
        einsatz_id,
        BenachrichtigungArt::AuftragUeberfaellig,
        Bezug::neu(BenachrichtigungBezugTyp::Auftrag, auftrag_id),
    )
    .an(Adressat::Nutzer(auftraggeber))
}

/// „Auftrag überfällig“ an den Auftraggeber und die Empfänger der Zeilen, die `zeilen` erfüllen
/// (fester SQL-Ausdruck über `auftrag_empfaenger`, nie Eingabe). `None` ohne solche Zeile.
async fn anlass_an_zeilen(
    pool: &SqlitePool,
    einsatz_id: i64,
    auftrag_id: i64,
    auftraggeber: i64,
    zeilen: &'static str,
) -> Result<Option<Anlass>, AppError> {
    #[allow(clippy::type_complexity)]
    let offen = sqlx::query_as::<
        _,
        (
            String,
            Option<String>,
            Option<i64>,
            Option<i64>,
            Option<i64>,
            Option<i64>,
        ),
    >(sqlx::AssertSqlSafe(format!(
        "SELECT empfaenger_typ, funktion, person_id, einheit_id, abschnitt_id, fahrzeug_id \
         FROM auftrag_empfaenger WHERE auftrag_id = ? AND {zeilen} ORDER BY id"
    )))
    .bind(auftrag_id)
    .fetch_all(pool)
    .await?;
    if offen.is_empty() {
        return Ok(None);
    }
    let mut anlass = auftrag_alarm(einsatz_id, auftrag_id, auftraggeber);
    for (typ, funktion, person_id, einheit_id, abschnitt_id, fahrzeug_id) in offen {
        // Dieselbe Regel wie „Neuer Auftrag“ (LLH-2277): Einheit, Abschnitt und Fahrzeug über
        // ihre Führung; extern und eine Funktion ohne Katalogcode (Freitext, wird nicht erraten,
        // `frontend/src/fuehrung/AGENTS.md`) bleiben ohne Adressaten.
        let ziel = crate::auftrag::benachrichtigung::Ziel {
            typ: typ.as_str(),
            funktion: funktion.as_deref().and_then(Fuehrungsfunktion::parse),
            person_id,
            einheit_id,
            abschnitt_id,
            fahrzeug_id,
        };
        if let Some(a) =
            crate::auftrag::benachrichtigung::adressat_der_zeile(pool, einsatz_id, ziel).await?
        {
            anlass = anlass.an(a);
        }
    }
    Ok(Some(anlass))
}
