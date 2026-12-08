//! Text einer Benachrichtigung, beim Lesen gebildet (design.md D1: keine Textspalte).
//!
//! Je Art ein Titel (Wortlaut der Spec), je Bezug eine Detailzeile und ein Sprungpfad. Die
//! Detailzeile liest **nur Retain-Spalten** der Schwärzungs-Registry (Nummern, Enums,
//! operative Labels), nie einen Scrub-Wert (`src/AGENTS.md`, Aufbewahrung, Scrub-Werte): Guard
//! `detail_liest_nur_retain_spalten`. Spätere Teilaufgaben verfeinern hier die Texte ihrer Art.

use super::{BenachrichtigungArt, BenachrichtigungBezugTyp, Bezug};
use crate::error::AppError;
use crate::fuehrung::Fuehrungsfunktion;
use crate::kommunikation::AdressatKategorie;
use crate::nachforderung::NachforderungStatus;
use sqlx::SqlitePool;
use std::collections::HashSet;

/// Der Text, den der Toast zeigt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text {
    pub titel: String,
    pub detail: Option<String>,
    pub pfad: String,
}

/// Überschrift je Art (Spec `benachrichtigungen`, Wortlaut der Szenarien).
pub const fn titel(art: BenachrichtigungArt) -> &'static str {
    match art {
        BenachrichtigungArt::Sofortmeldung => "Sofortmeldung eingegangen",
        BenachrichtigungArt::SofortmeldungEskaliert => "Bestätigung ausstehend",
        BenachrichtigungArt::AuftragUeberfaellig => "Auftrag überfällig",
        BenachrichtigungArt::AbloesungFaellig => "Ablösung fällig",
        BenachrichtigungArt::ErinnerungFaellig => "Erinnerung fällig",
        BenachrichtigungArt::AbloesungVorwarnung => "Ablösung steht an",
        BenachrichtigungArt::AbloesungPlanung => "Keine ablösende Einheit geplant",
        // Der Titel einer einzelnen Benachrichtigung kommt aus ihrem Bezug
        // ([`abloeser_titel`]); dieser steht für die Art als Ganzes.
        BenachrichtigungArt::AbloesungAbloeser => "Ablösende Einheit",
        BenachrichtigungArt::PlanWechselFaellig => "Wechsel fällig",
        BenachrichtigungArt::AuftragErteilt => "Neuer Auftrag",
        BenachrichtigungArt::AuftragQuittiert => "Auftrag quittiert",
        BenachrichtigungArt::AuftragErledigt => "Auftrag erledigt",
        BenachrichtigungArt::AuftragAbgelehnt => "Auftrag abgelehnt",
        BenachrichtigungArt::Befehl => "Neuer Befehl",
        BenachrichtigungArt::Lagebericht => "Neuer Lagebericht",
        BenachrichtigungArt::Meldung => "Neue Meldung",
        BenachrichtigungArt::RueckmeldungUeberfaellig => "Rückmeldung überfällig",
        BenachrichtigungArt::DienstZuLang => "Dienst zu lang",
        BenachrichtigungArt::LagebesprechungVorher => "Lagebesprechung in 10 Minuten",
        BenachrichtigungArt::LagebesprechungFaellig => "Lagebesprechung jetzt fällig",
        BenachrichtigungArt::NachforderungStatus => "Status einer Nachforderung",
        BenachrichtigungArt::NachforderungUeberfaellig => "Nachforderung überfällig",
        BenachrichtigungArt::Gefahr => "Neue Gefahr",
        BenachrichtigungArt::SichtungEins => "Sichtung I",
        BenachrichtigungArt::Vermisstenmeldung => "Vermisstenmeldung",
        BenachrichtigungArt::WiederVerfuegbar => "Wieder verfügbar",
        BenachrichtigungArt::ChatErwaehnung => "Erwähnt im Chat",
        BenachrichtigungArt::SpeicherKontingent => "Viel Speicher belegt",
        BenachrichtigungArt::KopplungLaeuftAb => "Kopplung läuft ab",
        BenachrichtigungArt::EinsatzAufnahme => "Aufgenommen in einen Einsatz",
        BenachrichtigungArt::EinsatzNeu => "Neuer Einsatz",
        BenachrichtigungArt::FuehrungUngueltig => "Ungültige Übernahme der Führung",
        BenachrichtigungArt::FuehrungUebernommen => "Führung übernommen",
        BenachrichtigungArt::FuehrungAngefragt => "Führung angefragt",
        BenachrichtigungArt::Unwetter => "Unwetterwarnung",
        BenachrichtigungArt::AdapterEingriff => "Anbindung braucht Eingriff",
        BenachrichtigungArt::AdapterGestoert => "Anbindung gestört",
        BenachrichtigungArt::AdapterWiederOk => "Anbindung läuft wieder",
        BenachrichtigungArt::AufbewahrungOhneFrist => "Einsatz ohne Aufbewahrungsfrist",
        BenachrichtigungArt::EinsatzleitungNotweg => "Weitere Einsatzverwaltung im Notweg bestimmt",
    }
}

/// Woher die Detailzeile eines Bezugs kommt: Tabelle und eine Retain-Spalte. Die Zeile wird nur
/// gelesen, wenn sie zum Einsatz der Benachrichtigung gehört.
pub const fn detail_quelle(typ: BenachrichtigungBezugTyp) -> Option<(&'static str, &'static str)> {
    match typ {
        BenachrichtigungBezugTyp::Einsatz => Some(("einsatz", "bezeichnung")),
        // Der Gerätename („Tablet 1“), kein Personenbezug (Registry).
        BenachrichtigungBezugTyp::GeraetKopplung => Some(("geraet_kopplung", "bezeichnung")),
        BenachrichtigungBezugTyp::Meldung | BenachrichtigungBezugTyp::LageUebernahme => {
            Some(("meldung", "lfd_nr"))
        }
        BenachrichtigungBezugTyp::Auftrag => Some(("auftrag", "lfd_nr")),
        BenachrichtigungBezugTyp::Nachforderung => Some(("nachforderung", "status")),
        BenachrichtigungBezugTyp::Person => Some(("einsatz_person", "registrier_nr")),
        BenachrichtigungBezugTyp::Einheit => Some(("einsatz_einheit", "name")),
        // Der Funkrufname wie in der Fahrzeugliste (LLH-1290): eigener Weg über
        // [`FAHRZEUG_DETAIL_SQL`].
        BenachrichtigungBezugTyp::Fahrzeug => None,
        // Die Schicht hat keine eigene Bezeichnung: Einheit und Uhrzeit liest
        // `detail_abloesung` über [`DETAIL_ABLOESUNG_SPALTEN`].
        BenachrichtigungBezugTyp::Abloesung => None,
        // Beide Einheiten der Schicht: eigener Weg über `DETAIL_ABLOESER_SPALTEN`.
        BenachrichtigungBezugTyp::AbloeserAlarmiert
        | BenachrichtigungBezugTyp::AbloeserEingetroffen
        | BenachrichtigungBezugTyp::AbloeserBrEingetroffen
        | BenachrichtigungBezugTyp::AbloeserAbgerufen
        | BenachrichtigungBezugTyp::AbloeserEntfallen
        | BenachrichtigungBezugTyp::AbloeserAlarmierungGestrichen
        | BenachrichtigungBezugTyp::AbloeserEintreffenGestrichen
        | BenachrichtigungBezugTyp::AbloeserWiederhergestellt => None,
        // Der Zeitpunkt hat keine Zeile: eigener Weg über `DETAIL_SCHICHTPLAN_WECHSEL_SPALTEN`.
        BenachrichtigungBezugTyp::SchichtplanWechsel => None,
        // Der Dokumenttitel ist ein Scrub-Wert; die Version unterscheidet die Fortschreibungen.
        BenachrichtigungBezugTyp::Befehl => Some(("befehl", "version")),
        BenachrichtigungBezugTyp::Lagebericht => Some(("lagebericht", "version")),
        // Mehr als eine Spalte: eigener Weg über `AUFTRAG_EMPFAENGER_SPALTEN`.
        BenachrichtigungBezugTyp::AuftragEmpfaenger => None,
        // Mehr als eine Spalte: eigener Weg über `NACHFORDERUNG_SPALTEN`.
        BenachrichtigungBezugTyp::NachforderungAngefordert
        | BenachrichtigungBezugTyp::NachforderungZugesagt
        | BenachrichtigungBezugTyp::NachforderungUnterwegs
        | BenachrichtigungBezugTyp::NachforderungEingetroffen
        | BenachrichtigungBezugTyp::NachforderungAbgelehnt => None,
        // Titel und Freitexte dieser Objekte sind Scrub-Werte; ihr Titel genügt.
        BenachrichtigungBezugTyp::Erinnerung
        | BenachrichtigungBezugTyp::Lagebesprechung
        | BenachrichtigungBezugTyp::Gefahrengebiet
        | BenachrichtigungBezugTyp::ChatNachricht => None,
        // Kein Einsatzobjekt: die Detailzeile bildet `benachrichtigung::adapter` aus der
        // Adapterzeile (LLH-2026).
        BenachrichtigungBezugTyp::Adapter => None,
    }
}

/// Die Detailzeile eines Fahrzeugs: der Funkrufname nach der Regel der Fahrzeugliste
/// (`fahrzeug::funkrufname_anzeige_sql`, LLH-1290). Liest den Retain-Snapshot
/// `einsatz_fahrzeug.snap_funkrufname` und, nur im aktiven Einsatz, den Namen aus dem Stamm
/// `fahrzeug`, der nie geschwärzt wird (Guard `detail_eines_fahrzeugs_liest_nur_retain_spalten`).
pub const FAHRZEUG_DETAIL_SQL: &str = concat!(
    "SELECT ",
    crate::fahrzeug::funkrufname_anzeige_sql!("ef"),
    " FROM einsatz_fahrzeug ef WHERE ef.id = ? AND ef.einsatz_id = ?"
);

/// Die Spalten der Detailzeile einer Ablösung, „Florian 1, 1530“ (Spec `kraefte-abloesung`,
/// „Hinweis in der AlarmZentrale“): Name der Einheit und Fälligkeit der Schicht, beide Retain
/// (Guard `detail_liest_nur_retain_spalten`).
pub const DETAIL_ABLOESUNG_SPALTEN: [(&str, &str); 2] = [
    ("einsatz_einheit", "name"),
    ("einsatz_abloesung", "faellig_at"),
];

/// Detailzeile einer Ablösungsschicht: Einheit und Uhrzeit der Fälligkeit (auch bei der
/// Vorwarnung) in Zone und Zeitdarstellung des Einsatzes, sonst der Organisation
/// (`zeitdarstellung::zeitstil_laden`, LLH-1443; Rolle „Uhrzeit“: `1530` bzw. `15:30`).
async fn detail_abloesung(
    pool: &SqlitePool,
    einsatz_id: i64,
    abloesung_id: i64,
) -> Result<Option<String>, AppError> {
    let zeile = sqlx::query_as::<_, (String, String)>(
        "SELECT ee.name, a.faellig_at \
         FROM einsatz_abloesung a \
         JOIN einsatz_einheit ee ON ee.id = a.einheit_id \
         WHERE a.id = ? AND a.einsatz_id = ?",
    )
    .bind(abloesung_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?;
    let Some((einheit, faellig_at)) = zeile else {
        return Ok(None);
    };
    // Mit Zeitstellen (LLH-2434): `bilden_mit_stellen` zieht sie wieder heraus.
    let stil = crate::zeitdarstellung::zeitstil_laden(pool, einsatz_id)
        .await?
        .mit_stellen();
    Ok(Some(match crate::zeit::parse_utc(&faellig_at) {
        Some(t) => format!("{einheit}, {}", stil.uhrzeit(t)),
        None => einheit,
    }))
}

/// Die Spalten der Detailzeile eines Wechselzeitpunkts (LLH-1555 Welle 3, LLH-2277): die Blöcke
/// des Plans und der Name ihrer Einheit, alle Retain (Guard `detail_liest_nur_retain_spalten`).
pub const DETAIL_SCHICHTPLAN_WECHSEL_SPALTEN: [(&str, &str); 7] = [
    ("einsatz_planschicht", "id"),
    ("einsatz_planschicht", "posten_art"),
    ("einsatz_planschicht", "einheit_id"),
    ("einsatz_planschicht", "uhs_id"),
    ("einsatz_planschicht", "von"),
    ("einsatz_planschicht", "bis"),
    ("einsatz_einheit", "name"),
];

/// Der Zeitpunkt eines Bezugs `schichtplan_wechsel` (Minuten seit 1970, UTC).
pub fn wechsel_zeitpunkt(minute: i64) -> Option<chrono::DateTime<chrono::Utc>> {
    minute
        .checked_mul(60)
        .and_then(|s| chrono::DateTime::from_timestamp(s, 0))
}

/// Detailzeile eines Wechselzeitpunkts: „15 Wechsel um 1400“, bei einem einzigen Wechsel die
/// Einheit wie bei einer Schicht („RTW 1, 1400“). Gezählt werden beim Lesen die Einheiten, die
/// laut Plan zu diesem Zeitpunkt wechseln, beginnen oder enden, wie in der Wechsel-Leiste
/// (`wechselpunkte::eintraege_am_zeitpunkt`); Uhrzeit in Zone und Zeitdarstellung des Einsatzes.
/// Wechselt zum Zeitpunkt auch eine UHS oder beginnt bzw. endet eine Pause (LLH-2277), zählt die
/// Zeile sie mit: „RTW 1, 1 UHS, 1 Pause, 1400“.
async fn detail_schichtplan_wechsel(
    pool: &SqlitePool,
    einsatz_id: i64,
    minute: i64,
) -> Result<Option<String>, AppError> {
    use crate::abloesung::schichtplan::wechselpunkte::{self, PlanWechselEintragArt as A};
    let Some(z) = wechsel_zeitpunkt(minute) else {
        return Ok(None);
    };
    let bloecke = {
        let mut conn = pool.acquire().await?;
        crate::abloesung::schichtplan::hinweis::grenzen_laden(&mut conn, einsatz_id).await?
    };
    let eintraege = wechselpunkte::eintraege_am_zeitpunkt(&bloecke, z);
    let einheiten = wechselpunkte::einheiten_am_zeitpunkt(&bloecke, z);
    let uhs = eintraege.iter().filter(|e| e.art == A::Uhs).count();
    let pausen = eintraege
        .iter()
        .filter(|e| matches!(e.art, A::PauseBeginn | A::PauseEnde))
        .count();
    let namen: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM einsatz_einheit \
         WHERE einsatz_id = ? AND id IN (SELECT value FROM json_each(?)) ORDER BY name, id",
    )
    .bind(einsatz_id)
    .bind(serde_json::to_string(&einheiten).expect("ID-Liste serialisierbar"))
    .fetch_all(pool)
    .await?;
    let uhr = crate::zeitdarstellung::zeitstil_laden(pool, einsatz_id)
        .await?
        .mit_stellen()
        .uhrzeit(z);
    if uhs == 0 && pausen == 0 {
        return Ok(Some(match namen.as_slice() {
            [] => format!("Wechsel um {uhr}"),
            [einheit] => format!("{einheit}, {uhr}"),
            alle => format!("{} Wechsel um {uhr}", alle.len()),
        }));
    }
    let mut teile: Vec<String> = Vec::new();
    match namen.as_slice() {
        [] => {}
        [einheit] => teile.push(einheit.clone()),
        alle => teile.push(format!("{} Einheiten", alle.len())),
    }
    if uhs > 0 {
        teile.push(format!("{uhs} UHS"));
    }
    match pausen {
        0 => {}
        1 => teile.push("1 Pause".into()),
        n => teile.push(format!("{n} Pausen")),
    }
    teile.push(uhr);
    Ok(Some(teile.join(", ")))
}

/// Titel eines Hinweises zur ablösenden Einheit (LLH-1131) aus seinem Bezug; `None` für jeden
/// anderen Bezug.
pub const fn abloeser_titel(typ: BenachrichtigungBezugTyp) -> Option<&'static str> {
    match typ {
        BenachrichtigungBezugTyp::AbloeserAlarmiert => Some("Ablösende Einheit alarmiert"),
        BenachrichtigungBezugTyp::AbloeserEingetroffen => Some("Ablösende Einheit eingetroffen"),
        BenachrichtigungBezugTyp::AbloeserBrEingetroffen => {
            Some("Ablösende Einheit im Bereitstellungsraum eingetroffen")
        }
        BenachrichtigungBezugTyp::AbloeserAbgerufen => Some("Ablösende Einheit abgerufen"),
        BenachrichtigungBezugTyp::AbloeserEntfallen => {
            Some("Planung der ablösenden Einheit entfallen")
        }
        BenachrichtigungBezugTyp::AbloeserAlarmierungGestrichen => {
            Some("Alarmierung der ablösenden Einheit gestrichen")
        }
        BenachrichtigungBezugTyp::AbloeserEintreffenGestrichen => {
            Some("Eintreffen der ablösenden Einheit gestrichen")
        }
        BenachrichtigungBezugTyp::AbloeserWiederhergestellt => {
            Some("Planung der ablösenden Einheit wiederhergestellt")
        }
        _ => None,
    }
}

/// Die Spalten der Detailzeile eines Hinweises zur ablösenden Einheit, „Ablösung für
/// Rettungsstaffel: 2. Rettungsstaffel“: die Namen der abzulösenden Einheit über die Schicht und
/// der gemeinten Einheit über die festgehaltene ID (LLH-1511), ohne sie über den Spiegel der
/// Schicht; alle Retain (Guard `detail_liest_nur_retain_spalten`).
pub const DETAIL_ABLOESER_SPALTEN: [(&str, &str); 7] = [
    ("einsatz_einheit", "name"),
    ("einsatz_einheit", "einsatz_id"),
    ("einsatz_abloesung", "einheit_id"),
    ("einsatz_abloesung", "abloesende_einheit_id"),
    ("einsatz_abloesung", "einsatz_id"),
    ("benachrichtigung", "einheit_id"),
    ("benachrichtigung", "durch_einheit_id"),
];

/// Die Abfrage der Detailzeile; liest nur [`DETAIL_ABLOESER_SPALTEN`]. Parameter: `?1` die
/// festgehaltene Einheit der Benachrichtigung (`benachrichtigung.einheit_id`, `NULL` bei Zeilen
/// von vor LLH-1511), `?2` die Schicht, `?3` der Einsatz, `?4` die auslösende Untereinheit
/// (`benachrichtigung.durch_einheit_id`, LLH-1509, sonst `NULL`). Mit Einheit nennt sie deren
/// Namen, auch wenn die Schicht inzwischen eine andere oder keine plant; ist die Einheit
/// verschwunden (gelöscht), keinen. Ohne Einheit wie bisher den Spiegel der Schicht. Die
/// Untereinheit nennt sie, solange sie besteht.
pub const DETAIL_ABLOESER_SQL: &str = "SELECT e.name, \
         CASE WHEN ?1 IS NULL THEN ae.name ELSE ge.name END, de.name \
     FROM einsatz_abloesung a \
     JOIN einsatz_einheit e ON e.id = a.einheit_id \
     LEFT JOIN einsatz_einheit ae ON ae.id = a.abloesende_einheit_id \
     LEFT JOIN einsatz_einheit ge ON ge.id = ?1 AND ge.einsatz_id = a.einsatz_id \
     LEFT JOIN einsatz_einheit de ON de.id = ?4 AND de.einsatz_id = a.einsatz_id \
     WHERE a.id = ?2 AND a.einsatz_id = ?3";

/// Text eines Hinweises zur ablösenden Einheit: Titel aus dem Bezug, Detail „Ablösung für
/// Rettungsstaffel: 2. Rettungsstaffel“. Die gemeinte Einheit hält die Zeile beim Erzeugen als
/// ID fest (LLH-1511), den Namen liest das Detail beim Lesen (die Zeile trägt keinen Text). Alte
/// Zeilen ohne Einheit lesen den Spiegel der Schicht; ist die Planung dort entfallen, nennt das
/// Detail nur die abzulösende Einheit. Hat eine Untereinheit der gemeinten das Ereignis
/// ausgelöst (geplanter Verband, LLH-1509), folgt sie: „… : Verband (durch 1. Staffel)“.
async fn abloeser_text(
    pool: &SqlitePool,
    einsatz_id: i64,
    titel: &str,
    bezug: Bezug,
    einheiten: HinweisEinheiten,
) -> Result<Text, AppError> {
    let zeile: Option<(String, Option<String>, Option<String>)> =
        sqlx::query_as(DETAIL_ABLOESER_SQL)
            .bind(einheiten.einheit_id)
            .bind(bezug.id)
            .bind(einsatz_id)
            .bind(einheiten.durch_einheit_id)
            .fetch_optional(pool)
            .await?;
    let nicht_leer = |n: Option<String>| n.filter(|n| !n.trim().is_empty());
    let detail = zeile.map(|(einheit, abloesende, durch)| {
        match (nicht_leer(abloesende), nicht_leer(durch)) {
            (Some(a), Some(d)) => format!("Ablösung für {einheit}: {a} (durch {d})"),
            (Some(a), None) => format!("Ablösung für {einheit}: {a}"),
            (None, _) => format!("Ablösung für {einheit}"),
        }
    });
    Ok(Text {
        titel: titel.to_string(),
        detail,
        pfad: pfad(einsatz_id, bezug),
    })
}

/// Titel eines Hinweises, der sein Ereignis im Bezug trägt, ohne eigene Art (LLH-1062): die
/// Übernahme in die Lage ist ein Hinweis der Art `meldung`. `None` für jeden anderen Bezug.
pub const fn bezug_titel(typ: BenachrichtigungBezugTyp) -> Option<&'static str> {
    match typ {
        BenachrichtigungBezugTyp::LageUebernahme => Some("In die Lage übernommen"),
        _ => None,
    }
}

/// Formt den gelesenen Wert zur Detailzeile.
fn detail_formen(typ: BenachrichtigungBezugTyp, wert: String) -> String {
    match typ {
        BenachrichtigungBezugTyp::Meldung | BenachrichtigungBezugTyp::LageUebernahme => {
            format!("Meldung #{wert}")
        }
        BenachrichtigungBezugTyp::Auftrag => format!("Auftrag #{wert}"),
        BenachrichtigungBezugTyp::Befehl | BenachrichtigungBezugTyp::Lagebericht => {
            format!("Version {wert}")
        }
        BenachrichtigungBezugTyp::Nachforderung => format!("Status: {}", wert.replace('_', " ")),
        BenachrichtigungBezugTyp::Person => match wert.parse::<i64>() {
            Ok(nr) => format!("Person {}", crate::person::registrier_anzeige(nr)),
            Err(_) => format!("Person {wert}"),
        },
        _ => wert,
    }
}

/// Sprungziel im Frontend, gebaut wie die gleichnamigen Funktionen in
/// `frontend/src/routing/deeplinks.ts`. Es endet dort, wo die Handlung geschieht (ADR-0157,
/// Tabelle Art → Ziel in
/// `docs/superpowers/specs/2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md`); ein Ziel, das
/// von der Art abhängt oder das Modul des Bezugs verlässt, setzt `bilden_markiert`.
pub fn pfad(einsatz_id: i64, bezug: Bezug) -> String {
    let basis = format!("/einsaetze/{einsatz_id}");
    let id = bezug.id;
    match bezug.typ {
        BenachrichtigungBezugTyp::Einsatz => basis,
        BenachrichtigungBezugTyp::Meldung => format!("{basis}/meldungen?meldung={id}"),
        // Die Übernahme springt zur Zeile der Meldung in der Lage-Sicht, wo sie als neu steht
        // (LLH-1062, LLH-2429; `lagemeldungenPfad`). Die Kennung ist die der Meldung.
        BenachrichtigungBezugTyp::LageUebernahme => {
            format!("{basis}/lagemeldungen?meldung={id}")
        }
        BenachrichtigungBezugTyp::Auftrag => format!("{basis}/auftraege?auftrag={id}"),
        // Die Kennung ist die Empfänger-Zeile; den Auftrag setzt `bilden` ein, sobald es die
        // Zeile gelesen hat. Ohne Zeile bleibt die Liste.
        BenachrichtigungBezugTyp::AuftragEmpfaenger => format!("{basis}/auftraege"),
        BenachrichtigungBezugTyp::Befehl => format!("{basis}/auftraege/befehle/{id}"),
        BenachrichtigungBezugTyp::Lagebericht => format!("{basis}/lageberichte/{id}"),
        // Die Seite hebt die Erinnerung hervor (LLH-1429, `erinnerungenPfad`).
        BenachrichtigungBezugTyp::Erinnerung => format!("{basis}/erinnerungen?erinnerung={id}"),
        // Der Bezug ist immer die Schicht; die Seite springt zu ihr (LLH-1131 Teil II,
        // `abloesungPfad` in `frontend/src/routing/deeplinks.ts`).
        BenachrichtigungBezugTyp::Abloesung
        | BenachrichtigungBezugTyp::AbloeserAlarmiert
        | BenachrichtigungBezugTyp::AbloeserEingetroffen
        | BenachrichtigungBezugTyp::AbloeserBrEingetroffen
        | BenachrichtigungBezugTyp::AbloeserAbgerufen
        | BenachrichtigungBezugTyp::AbloeserEntfallen
        | BenachrichtigungBezugTyp::AbloeserAlarmierungGestrichen
        | BenachrichtigungBezugTyp::AbloeserEintreffenGestrichen
        | BenachrichtigungBezugTyp::AbloeserWiederhergestellt => {
            format!("{basis}/abloesung?schicht={id}")
        }
        // Der Schichtplan mit dem Zeitpunkt in der Wechsel-Leiste (LLH-1555 Welle 3).
        BenachrichtigungBezugTyp::SchichtplanWechsel => {
            format!("{basis}/abloesung?ansicht=plan&wechsel={id}")
        }
        BenachrichtigungBezugTyp::Lagebesprechung => format!("{basis}/lagebesprechung"),
        BenachrichtigungBezugTyp::Nachforderung
        | BenachrichtigungBezugTyp::NachforderungAngefordert
        | BenachrichtigungBezugTyp::NachforderungZugesagt
        | BenachrichtigungBezugTyp::NachforderungUnterwegs
        | BenachrichtigungBezugTyp::NachforderungEingetroffen
        | BenachrichtigungBezugTyp::NachforderungAbgelehnt => {
            // Die Seite hebt die Karte hervor und klappt ihre Spalte auf (LLH-2429,
            // `nachforderungenPfad`).
            format!("{basis}/nachforderungen?nachforderung={id}")
        }
        BenachrichtigungBezugTyp::Gefahrengebiet => {
            format!("{basis}/lagekarte?gefahrengebiet={id}")
        }
        BenachrichtigungBezugTyp::Person => format!("{basis}/personen/{id}"),
        BenachrichtigungBezugTyp::Einheit => format!("{basis}/einheiten/{id}"),
        BenachrichtigungBezugTyp::Fahrzeug => format!("{basis}/fahrzeuge?fahrzeug={id}"),
        // Die Geräteliste hebt das Gerät hervor und öffnet „Verlängern“ (LLH-2277, LLH-2429),
        // wie `einsatzEinstellungenPfad`.
        BenachrichtigungBezugTyp::GeraetKopplung => {
            format!("{basis}/einstellungen/geraete?kopplung={id}")
        }
        // Ohne gelesene Zeile der Chat; `bilden` setzt den Kanal der Nachricht ein.
        BenachrichtigungBezugTyp::ChatNachricht => format!("{basis}/chat"),
        // Eine Adapterzeile hat keinen Einsatz; ihren Pfad bildet `benachrichtigung::adapter`.
        BenachrichtigungBezugTyp::Adapter => basis,
    }
}

/// Der Anzeigename des Auslösers eines Notweg-Hinweises (LLH-2283, D6). `benutzer` ist ein
/// Stammdatum, keine einsatzbezogene Tabelle der Schwärzungs-Registry: der Name ist derselbe,
/// den das ETB als Erfasser zeigt. Der Grund steht nur im ETB, nie im Hinweis.
pub const NOTWEG_AUSLOESER_SQL: &str = "SELECT b.anzeigename FROM benachrichtigung n \
     JOIN benutzer b ON b.id = n.ausloeser_id WHERE n.id = ?";

/// Die Detailzeile eines Notweg-Hinweises `benachrichtigung_id`: wer die weitere
/// Einsatzleitung bestimmt hat; ohne bekannten Auslöser ohne Namen.
pub async fn notweg_detail(
    pool: &SqlitePool,
    benachrichtigung_id: i64,
) -> Result<String, AppError> {
    let name: Option<String> = sqlx::query_scalar(NOTWEG_AUSLOESER_SQL)
        .bind(benachrichtigung_id)
        .fetch_optional(pool)
        .await?;
    Ok(match name.filter(|n| !n.trim().is_empty()) {
        Some(n) => format!(
            "{n} hat im Notweg eine weitere Einsatzverwaltung bestimmt. Einzelheiten im Einsatztagebuch."
        ),
        None => "Im Notweg wurde eine weitere Einsatzverwaltung bestimmt. Einzelheiten im \
                 Einsatztagebuch."
            .to_string(),
    })
}

/// Was der Sprung zu einer Chat-Nachricht liest (Erwähnung, LLH-1220): nur den Kanal, kein
/// Inhalt und kein Kanalname (Scrub-Werte). Guard
/// `sprung_zur_chat_nachricht_liest_nur_retain_spalten`.
pub const CHAT_NACHRICHT_SPALTEN: &[(&str, &str)] = &[
    ("chat_nachricht", "kanal_id"),
    ("chat_nachricht", "einsatz_id"),
];

/// Die Abfrage des Sprungs; liest nur [`CHAT_NACHRICHT_SPALTEN`].
pub const CHAT_NACHRICHT_SQL: &str =
    "SELECT kanal_id FROM chat_nachricht WHERE id = ? AND einsatz_id = ?";

/// Text zu einer Chat-Nachricht: ohne Detailzeile (Inhalt und Kanalname sind Scrub-Werte), der
/// Sprung öffnet den Kanal der Nachricht (`chatPfad` in `frontend/src/routing/deeplinks.ts`).
async fn chat_nachricht_text(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    bezug: Bezug,
) -> Result<Text, AppError> {
    let kanal: Option<i64> = sqlx::query_scalar(CHAT_NACHRICHT_SQL)
        .bind(bezug.id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?;
    Ok(Text {
        titel: titel(art).to_string(),
        detail: None,
        pfad: match kanal {
            Some(k) => format!("/einsaetze/{einsatz_id}/chat?kanal={k}"),
            None => pfad(einsatz_id, bezug),
        },
    })
}

/// Was die Detailzeile einer Empfänger-Zeile liest (Quittung, LLH-1212), als `(Tabelle,
/// Spalte)`: Nummer des Auftrags und der Empfänger über Katalogcode oder den operativen Namen von
/// Einheit, Abschnitt und Fahrzeug. Nie `snap_anzeige`, `funktion_text` oder
/// `extern_bezeichnung`: die sind Scrub-Werte und tragen bei einer Person ihren Namen. Der Guard
/// `detail_liest_nur_retain_spalten` prüft jede Spalte dieser Liste; die Abfrage in
/// [`auftrag_empfaenger_text`] liest keine andere.
pub const AUFTRAG_EMPFAENGER_SPALTEN: &[(&str, &str)] = &[
    ("auftrag_empfaenger", "auftrag_id"),
    ("auftrag_empfaenger", "empfaenger_typ"),
    ("auftrag_empfaenger", "funktion"),
    ("auftrag_empfaenger", "einheit_id"),
    ("auftrag_empfaenger", "abschnitt_id"),
    ("auftrag_empfaenger", "fahrzeug_id"),
    ("auftrag", "einsatz_id"),
    ("auftrag", "lfd_nr"),
    ("einsatz_einheit", "name"),
    ("einsatzabschnitt", "name"),
    ("einsatz_fahrzeug", "snap_funkrufname"),
];

/// Die Abfrage der Detailzeile einer Empfänger-Zeile; liest nur [`AUFTRAG_EMPFAENGER_SPALTEN`],
/// beim Fahrzeug dazu im aktiven Einsatz den Namen aus dem Stamm wie [`FAHRZEUG_DETAIL_SQL`].
pub const AUFTRAG_EMPFAENGER_SQL: &str = concat!(
    "SELECT ae.auftrag_id, a.lfd_nr, ae.empfaenger_typ, ae.funktion, ee.name, ea.name, ",
    crate::fahrzeug::funkrufname_anzeige_sql!("ef"),
    " FROM auftrag_empfaenger ae JOIN auftrag a ON a.id = ae.auftrag_id \
     LEFT JOIN einsatz_einheit ee ON ee.id = ae.einheit_id \
     LEFT JOIN einsatzabschnitt ea ON ea.id = ae.abschnitt_id \
     LEFT JOIN einsatz_fahrzeug ef ON ef.id = ae.fahrzeug_id \
     WHERE ae.id = ? AND a.einsatz_id = ?"
);

type EmpfaengerZeile = (
    i64,
    Option<i64>,
    String,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

/// Text zu einer Empfänger-Zeile: „Auftrag #12 an S2“, bei einer Person ohne Namen nur
/// „Auftrag #12“. Der Sprung führt zum Auftrag.
async fn auftrag_empfaenger_text(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    bezug: Bezug,
) -> Result<Text, AppError> {
    let zeile: Option<EmpfaengerZeile> = sqlx::query_as(AUFTRAG_EMPFAENGER_SQL)
        .bind(bezug.id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?;
    let Some((auftrag_id, lfd_nr, typ, funktion, einheit, abschnitt, fahrzeug)) = zeile else {
        return Ok(Text {
            titel: titel(art).to_string(),
            detail: None,
            pfad: pfad(einsatz_id, bezug),
        });
    };
    let empfaenger = match (
        typ.as_str(),
        funktion.as_deref().and_then(Fuehrungsfunktion::parse),
    ) {
        ("funktion", Some(f)) => match f.kuerzel() {
            Some(k) => Some(k.to_string()),
            // Führungshilfspersonal und Fachberater: das wirksame Label, ohne die Bezeichnung
            // (`funktion_text` ist ein Scrub-Wert).
            None => {
                let mut conn = pool.acquire().await?;
                let karte =
                    crate::fuehrung::repo::labelkarte_fuer_einsatz(&mut conn, einsatz_id).await?;
                Some(karte.label(f).to_string())
            }
        },
        ("einheit", _) => einheit,
        ("abschnitt", _) => abschnitt,
        ("fahrzeug", _) => fahrzeug,
        _ => None,
    }
    .filter(|n| !n.trim().is_empty());
    let auftrag = match lfd_nr {
        Some(nr) => format!("Auftrag #{nr}"),
        None => "Auftrag".to_string(),
    };
    Ok(Text {
        titel: titel(art).to_string(),
        detail: Some(match empfaenger {
            Some(e) => format!("{auftrag} an {e}"),
            None => auftrag,
        }),
        pfad: pfad(
            einsatz_id,
            Bezug::neu(BenachrichtigungBezugTyp::Auftrag, auftrag_id),
        ),
    })
}

/// Der Status, den ein Nachforderungs-Bezug trägt (LLH-1216); `None` für jeden anderen Bezug.
/// Gegenstück: `nachforderung::benachrichtigung::bezug_typ`.
pub const fn nachforderung_status(typ: BenachrichtigungBezugTyp) -> Option<NachforderungStatus> {
    match typ {
        BenachrichtigungBezugTyp::NachforderungAngefordert => {
            Some(NachforderungStatus::Angefordert)
        }
        BenachrichtigungBezugTyp::NachforderungZugesagt => Some(NachforderungStatus::Zugesagt),
        BenachrichtigungBezugTyp::NachforderungUnterwegs => Some(NachforderungStatus::Unterwegs),
        BenachrichtigungBezugTyp::NachforderungEingetroffen => {
            Some(NachforderungStatus::Eingetroffen)
        }
        BenachrichtigungBezugTyp::NachforderungAbgelehnt => Some(NachforderungStatus::Abgelehnt),
        _ => None,
    }
}

/// Was die Detailzeile eines Nachforderungs-Status liest, als `(Tabelle, Spalte)`: Anzahl und
/// Adressat-Kategorie. Nie `art`, `bezeichnung`, `adressat_bezeichnung`, `begruendung` oder
/// `abgelehnt_grund`: das sind Scrub-Werte (Führungs-Freitexte). Deshalb steht „2 RTW“ aus der
/// Spec hier als „2× an Leitstelle“. Der Guard
/// `detail_der_nachforderung_liest_nur_retain_spalten` prüft jede Spalte dieser Liste; die
/// Abfrage [`NACHFORDERUNG_SQL`] liest keine andere.
pub const NACHFORDERUNG_SPALTEN: &[(&str, &str)] = &[
    ("nachforderung", "anzahl"),
    ("nachforderung", "adressat_kategorie"),
];

/// Die Abfrage der Detailzeile eines Nachforderungs-Status; liest nur [`NACHFORDERUNG_SPALTEN`].
pub const NACHFORDERUNG_SQL: &str =
    "SELECT anzahl, adressat_kategorie FROM nachforderung WHERE id = ? AND einsatz_id = ?";

/// Text zu einem Nachforderungs-Status: Titel „Nachforderung eingetroffen“ mit dem Status aus
/// dem Bezug, Detail „2× an Leitstelle“. Eine gelöschte Nachforderung lässt das Detail weg.
async fn nachforderung_text(
    pool: &SqlitePool,
    einsatz_id: i64,
    status: NachforderungStatus,
    bezug: Bezug,
) -> Result<Text, AppError> {
    let zeile: Option<(Option<i64>, String)> = sqlx::query_as(NACHFORDERUNG_SQL)
        .bind(bezug.id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?;
    let detail = zeile.map(|(anzahl, kategorie)| {
        let an = match AdressatKategorie::parse(&kategorie) {
            Some(k) => k.label().to_string(),
            None => kategorie,
        };
        match anzahl {
            Some(n) => format!("{n}× an {an}"),
            None => format!("an {an}"),
        }
    });
    Ok(Text {
        titel: format!("Nachforderung {}", status.as_str()),
        detail,
        pfad: pfad(einsatz_id, bezug),
    })
}

/// Die festgehaltenen Einheiten eines Hinweises zur ablösenden Einheit: die gemeinte
/// (`benachrichtigung.einheit_id`, LLH-1511) und die auslösende Untereinheit
/// (`benachrichtigung.durch_einheit_id`, LLH-1509). Beide fehlen bei jeder anderen Art.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct HinweisEinheiten {
    pub einheit_id: Option<i64>,
    pub durch_einheit_id: Option<i64>,
}

/// Die im Einsatz ausgeblendeten Module, einmal geladen für einen Sprung, der das Modul des
/// Bezugs verlässt (ADR-0157): ein Sprung auf eine gesperrte Seite wäre keiner. `None` ohne
/// Einsatzzeile; dann bleibt das Ziel im Modul des Bezugs ([`pfad`]).
async fn load_ausgeblendete_module(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Result<Option<HashSet<&'static str>>, AppError> {
    let org_id: Option<i64> = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?;
    let Some(org_id) = org_id else {
        return Ok(None);
    };
    let ausgeblendet =
        crate::einsatz::berechtigung::load_ausgeblendete_module(pool, einsatz_id, org_id).await?;
    Ok(Some(ausgeblendet))
}

/// Was die Stufe 0 der Sprünge zur Einheit liest (LLH-2482): ob die Einheit aufgelöst ist. Kein
/// Scrub-Wert. Guard `sprung_zur_aufgeloesten_einheit_liest_nur_retain_spalten`.
pub const EINHEIT_AUFGELOEST_SPALTEN: &[(&str, &str)] = &[
    ("einsatz_einheit", "id"),
    ("einsatz_einheit", "einsatz_id"),
    ("einsatz_einheit", "aufgeloest_at"),
];

/// Die Abfrage der Stufe 0; liest nur [`EINHEIT_AUFGELOEST_SPALTEN`]. Ohne Zeile `None`.
pub const EINHEIT_AUFGELOEST_SQL: &str =
    "SELECT aufgeloest_at IS NOT NULL FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?";

/// Stufe 0 der Sprünge, die das Modul einer Einheit verlassen (LLH-2482): eine aufgelöste Einheit
/// führen weder die Kräfteübersicht noch die Karte ihres Verbands, ihr eigenes Modul zeigt sie mit
/// Verlauf. Gemeldet wird nur an nicht aufgelösten Einheiten; die Stufe trifft Eingänge, deren
/// Einheit danach aufgelöst wurde.
async fn is_einheit_aufgeloest(
    pool: &SqlitePool,
    einsatz_id: i64,
    bezug: Bezug,
) -> Result<bool, AppError> {
    let aufgeloest: Option<bool> = sqlx::query_scalar(EINHEIT_AUFGELOEST_SQL)
        .bind(bezug.id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?;
    Ok(aufgeloest.unwrap_or(false))
}

/// Der Seitenblick der Einheit in der Kräfteübersicht (`kraefteuebersichtPfad`); ist die
/// Kräfteübersicht ausgeblendet, als letzte Stufe die Einheit selbst.
fn seitenblick_pfad(ausgeblendet: &HashSet<&'static str>, einsatz_id: i64, bezug: Bezug) -> String {
    if ausgeblendet.contains("kraefteuebersicht") {
        return pfad(einsatz_id, bezug);
    }
    format!(
        "/einsaetze/{einsatz_id}/kraefteuebersicht?einheit={}",
        bezug.id
    )
}

/// Ein Hinweis trägt seinen Ausweg (LLH-2274): „Rückmeldung überfällig“ öffnet den Seitenblick
/// der Einheit in der Kräfteübersicht, wo „Rückmeldung erfassen“ bereitsteht. Ist die
/// Kräfteübersicht im Einsatz ausgeblendet oder die Einheit aufgelöst, bleibt der Sprung zur
/// Einheit.
async fn rueckmeldung_pfad(
    pool: &SqlitePool,
    einsatz_id: i64,
    bezug: Bezug,
) -> Result<String, AppError> {
    if is_einheit_aufgeloest(pool, einsatz_id, bezug).await? {
        return Ok(pfad(einsatz_id, bezug));
    }
    let Some(ausgeblendet) = load_ausgeblendete_module(pool, einsatz_id).await? else {
        return Ok(pfad(einsatz_id, bezug));
    };
    Ok(seitenblick_pfad(&ausgeblendet, einsatz_id, bezug))
}

/// Was der Sprung von „Dienst zu lang“ liest (LLH-2429): die laufende Schicht und die Gliederung,
/// über die `abloesung::repo::load_wirksamen_traeger_tx` ihren Träger findet. Kein Scrub-Wert.
/// Guard `sprung_zur_laufenden_schicht_liest_nur_retain_spalten`.
pub const LAUFENDE_SCHICHT_SPALTEN: &[(&str, &str)] = &[
    ("einsatz_abloesung", "einsatz_id"),
    ("einsatz_abloesung", "einheit_id"),
    ("einsatz_abloesung", "status"),
    ("einsatz_einheit", "einsatz_id"),
    ("einsatz_einheit", "ueber_einheit_id"),
    ("einsatz_einheit", "name"),
    ("einsatz_einheit", "aufgeloest_at"),
];

/// Die laufende Schicht einer Einheit; höchstens eine (eindeutiger Index je Einheit).
pub const LAUFENDE_SCHICHT_SQL: &str =
    "SELECT id FROM einsatz_abloesung WHERE einsatz_id = ? AND einheit_id = ? AND status = 'laufend'";

/// Ein Hinweis trägt seinen Ausweg (LLH-2274, LLH-2429, ADR-0157): „Dienst zu lang“ springt zur
/// laufenden Schicht der Einheit oder des Verbands, der sie trägt (`abloesungPfad`); dort stehen
/// „Ablösung planen“ und „Schicht ändern“. Ohne Schicht oder bei ausgeblendeter Ablösung öffnet
/// der Sprung den Seitenblick der Einheit, als letzte Stufe die Einheit selbst. Eine aufgelöste
/// Einheit springt vor allen Stufen zu sich selbst (Stufe 0, LLH-2482).
async fn dienst_zu_lang_pfad(
    pool: &SqlitePool,
    einsatz_id: i64,
    bezug: Bezug,
) -> Result<String, AppError> {
    if is_einheit_aufgeloest(pool, einsatz_id, bezug).await? {
        return Ok(pfad(einsatz_id, bezug));
    }
    let Some(ausgeblendet) = load_ausgeblendete_module(pool, einsatz_id).await? else {
        return Ok(pfad(einsatz_id, bezug));
    };
    if !ausgeblendet.contains("abloesung") {
        let mut conn = pool.acquire().await?;
        let traeger =
            crate::abloesung::repo::load_wirksamen_traeger_tx(&mut *conn, einsatz_id, bezug.id)
                .await?;
        if let Some(traeger) = traeger {
            let schicht: Option<i64> = sqlx::query_scalar(LAUFENDE_SCHICHT_SQL)
                .bind(einsatz_id)
                .bind(traeger)
                .fetch_optional(&mut *conn)
                .await?;
            if let Some(schicht) = schicht {
                return Ok(format!(
                    "/einsaetze/{einsatz_id}/abloesung?schicht={schicht}"
                ));
            }
        }
    }
    Ok(seitenblick_pfad(&ausgeblendet, einsatz_id, bezug))
}

/// Bildet den Text einer Benachrichtigung ohne festgehaltene Einheit, siehe
/// [`bilden_mit_einheit`].
pub async fn bilden(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    bezug: Bezug,
) -> Result<Text, AppError> {
    bilden_mit_einheit(pool, einsatz_id, art, bezug, HinweisEinheiten::default()).await
}

/// Bildet den Text einer gespeicherten Benachrichtigung mit ihren festgehaltenen Einheiten
/// ([`HinweisEinheiten`]). Ein gelöschter Bezug lässt nur die Detailzeile weg.
pub async fn bilden_mit_einheit(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    bezug: Bezug,
    einheiten: HinweisEinheiten,
) -> Result<Text, AppError> {
    Ok(bilden_mit_stellen(pool, einsatz_id, art, bezug, einheiten)
        .await?
        .0)
}

/// [`bilden_mit_einheit`] mit den Zeitstellen der Detailzeile (LLH-2434): die Anzeige gibt sie
/// mit, damit die Oberfläche die Uhrzeit („RTW 1, 1400“) in der Wahl am Gerät schreibt.
pub async fn bilden_mit_stellen(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    bezug: Bezug,
    einheiten: HinweisEinheiten,
) -> Result<(Text, Vec<crate::zeitstellen::Zeitstelle>), AppError> {
    let mut t = bilden_markiert(pool, einsatz_id, art, bezug, einheiten).await?;
    t.titel = crate::zeitstellen::ohne_marken(&t.titel);
    let stellen = match t.detail.take() {
        Some(d) => {
            let (d, stellen) = crate::zeitstellen::ziehen(&d);
            t.detail = Some(d);
            stellen
        }
        None => Vec::new(),
    };
    Ok((t, stellen))
}

/// Der Text mit markierten Zeiten in der Detailzeile; nur über [`bilden_mit_stellen`].
async fn bilden_markiert(
    pool: &SqlitePool,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    bezug: Bezug,
    einheiten: HinweisEinheiten,
) -> Result<Text, AppError> {
    if bezug.typ == BenachrichtigungBezugTyp::AuftragEmpfaenger {
        return auftrag_empfaenger_text(pool, einsatz_id, art, bezug).await;
    }
    if let Some(status) = nachforderung_status(bezug.typ) {
        return nachforderung_text(pool, einsatz_id, status, bezug).await;
    }
    if bezug.typ == BenachrichtigungBezugTyp::ChatNachricht {
        return chat_nachricht_text(pool, einsatz_id, art, bezug).await;
    }
    if let Some(titel) = abloeser_titel(bezug.typ) {
        return abloeser_text(pool, einsatz_id, titel, bezug, einheiten).await;
    }
    let detail = match detail_quelle(bezug.typ) {
        None if bezug.typ == BenachrichtigungBezugTyp::Abloesung => {
            detail_abloesung(pool, einsatz_id, bezug.id).await?
        }
        None if bezug.typ == BenachrichtigungBezugTyp::SchichtplanWechsel => {
            detail_schichtplan_wechsel(pool, einsatz_id, bezug.id).await?
        }
        None if bezug.typ == BenachrichtigungBezugTyp::Fahrzeug => {
            let wert: Option<String> = sqlx::query_scalar(FAHRZEUG_DETAIL_SQL)
                .bind(bezug.id)
                .bind(einsatz_id)
                .fetch_optional(pool)
                .await?;
            wert.filter(|w| !w.trim().is_empty())
        }
        None => None,
        Some((tabelle, spalte)) => {
            // Tabelle und Spalte sind Konstanten aus `detail_quelle`, nie Eingaben.
            let sql = if tabelle == "einsatz" {
                format!("SELECT CAST({spalte} AS TEXT) FROM einsatz WHERE id = ? AND id = ?")
            } else {
                format!(
                    "SELECT CAST({spalte} AS TEXT) FROM {tabelle} WHERE id = ? AND einsatz_id = ?"
                )
            };
            let wert: Option<Option<String>> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
                .bind(bezug.id)
                .bind(einsatz_id)
                .fetch_optional(pool)
                .await?;
            wert.flatten()
                .filter(|w| !w.trim().is_empty())
                .map(|w| detail_formen(bezug.typ, w))
        }
    };
    // Die Aufnahme nennt den Einsatz im Titel („Aufgenommen in Hochwasser“, Spec „Aufnahme in
    // einen Einsatz“); die Detailzeile wiederholte ihn nur. Ohne Bezeichnung bleibt der Titel
    // der Art.
    if art == BenachrichtigungArt::EinsatzAufnahme && bezug.typ == BenachrichtigungBezugTyp::Einsatz
    {
        if let Some(name) = detail {
            return Ok(Text {
                titel: format!("Aufgenommen in {name}"),
                detail: None,
                pfad: pfad(einsatz_id, bezug),
            });
        }
    }
    // Eine Anfrage vor Ort beantwortet das Paneel „Führung“ auf den Einsatzdaten (LLH-1678); dort
    // stehen auch Verlauf und Bruchstelle einer ungültigen Übernahme (LLH-2429). Der Sprung öffnet
    // das Paneel (`einsatzdatenPfad`).
    let pfad = if matches!(
        art,
        BenachrichtigungArt::FuehrungAngefragt | BenachrichtigungArt::FuehrungUngueltig
    ) {
        format!("/einsaetze/{einsatz_id}/einsatzdaten?paneel=fuehrung")
    } else if art == BenachrichtigungArt::AufbewahrungOhneFrist {
        // Die Frist trägt der Einsatz selbst ein (LLH-2277), wie `einsatzEinstellungenPfad`.
        format!("/einsaetze/{einsatz_id}/einstellungen/aufbewahrung")
    } else if art == BenachrichtigungArt::SpeicherKontingent {
        // Die Sektion „Speicher“ zeigt die Belegung und wohin man zum Aufräumen geht (LLH-2459),
        // wie `einsatzEinstellungenPfad`.
        format!("/einsaetze/{einsatz_id}/einstellungen/speicher")
    } else if art == BenachrichtigungArt::RueckmeldungUeberfaellig
        && bezug.typ == BenachrichtigungBezugTyp::Einheit
    {
        rueckmeldung_pfad(pool, einsatz_id, bezug).await?
    } else if art == BenachrichtigungArt::DienstZuLang
        && bezug.typ == BenachrichtigungBezugTyp::Einheit
    {
        dienst_zu_lang_pfad(pool, einsatz_id, bezug).await?
    } else {
        pfad(einsatz_id, bezug)
    };
    Ok(Text {
        titel: bezug_titel(bezug.typ).unwrap_or(titel(art)).to_string(),
        detail,
        pfad,
    })
}
