//! Einheiten im Einsatz: bilden, zuordnen, Status und Stärke; Auflösen nach Spec
//! `openspec/specs/kraefte-entlassung`. Bilden aus einer Einheiten-Vorlage samt Untereinheiten,
//! Fahrzeugen und Stammbesetzung in einem Schritt: [`aus_vorlage`] (LLH-1049, Spec
//! `openspec/specs/kraefte-disposition`, „Einheit aus Vorlage bilden“, und
//! `openspec/specs/einheit-vorlagen`, „Vorschau im Einsatz“).

// Teil in Fach A (LLH-2699) und Fach B (LLH-2700, ADR-0204).
pub use lifeline_fuehrung::einheit::*;

/// Kennzeichen „nicht übernommen“ (LLH-1075, design.md D3) als SQL über `einsatz_einheit` mit
/// Alias `e`: der Beginn der offenen Übernahme, nur solange sie offen ist (nicht übernommen, nicht
/// aufgelöst). Eine Quelle für `EinheitAnzeige` und `BrEinheitKurz`.
// Über die Crate-Grenze (LLH-2698): `#[macro_export]` legt das Makro an die Wurzel, der `pub use`
// gibt es unter dem alten Pfad weiter.
#[doc(hidden)]
#[macro_export]
macro_rules! __nicht_uebernommen_seit_sql {
    () => {
        "CASE WHEN e.uebernahme_offen_seit IS NOT NULL AND e.uebernommen_at IS NULL \
              AND e.aufgeloest_at IS NULL THEN e.uebernahme_offen_seit END"
    };
}
pub use crate::__nicht_uebernommen_seit_sql as nicht_uebernommen_seit_sql;

/// Herkunft „unangemeldet“ (D3): dauerhaft, auch nach der Übernahme. Alias `e` wie oben.
// Über die Crate-Grenze (LLH-2698): `#[macro_export]` legt das Makro an die Wurzel, der `pub use`
// gibt es unter dem alten Pfad weiter.
#[doc(hidden)]
#[macro_export]
macro_rules! __unangemeldet_sql {
    () => {
        "(e.uebernahme_offen_seit IS NOT NULL)"
    };
}
pub use crate::__unangemeldet_sql as unangemeldet_sql;

pub mod aus_nachforderung;
pub mod aus_vorlage;
pub mod entlassung;
pub mod handstatus;
pub mod mitglied_repo;
pub mod repo;
pub mod status_setzen;
pub mod typ_repo;

use crate::katalog::StatusKategorie;
use crate::sprechgruppe::SprechgruppeAnzeige;
use crate::staerke::Staerke;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

/// Höchstlänge der Bemerkung einer Einheit nach dem Trimmen (LLH-1075 design.md D2, wie
/// `einheit_vorlage::BEMERKUNG_MAX`). Gilt beim Erfassen einer unangemeldeten Kraft am
/// Bereitstellungsraum und in `POST/PATCH …/units` (LLH-1242). Spiegel:
/// `EINHEIT_BEMERKUNG_MAX` in `frontend/src/api/eingabegrenzen.ts`.
pub const BEMERKUNG_MAX: usize = 2_000;

/// Höchstlänge des Funkrufnamens einer Einheit nach dem Trimmen, in `POST/PATCH …/units`
/// (LLH-1242 design.md D1). So weit wie `fahrzeug::ADHOC_TEXT_MAX`, denn das Erfassen am
/// Bereitstellungsraum übernimmt den Funkrufnamen des ersten Fahrzeugs; die Vorlage
/// (`einheit_vorlage::FUNKRUFNAME_MAX`) liegt darunter. Spiegel: `EINHEIT_FUNKRUFNAME_MAX`.
pub const FUNKRUFNAME_MAX: usize = 200;

/// Einheitstyp-Katalog-Eintrag (org-weit), inkl. aufgelöster optionaler Soll-Stärke.
/// `aktiv` wird nicht serialisiert (Listen-Endpunkt liefert ohnehin nur aktive).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitTyp {
    pub id: i64,
    pub label: String,
    /// Standard-Soll-Stärke; `None`, wenn der Typ keine Soll-Stärke definiert.
    pub soll: Option<Staerke>,
    /// Qualifikationssoll des Typs (LLH-1553); `None` = kein Soll.
    #[schema(value_type = Option<Vec<crate::personal::quali_soll::QualiSollEintrag>>)]
    pub quali_soll: Option<crate::personal::quali_soll::QualiSoll>,
    pub sortier: i64,
}

/// Personal-Mitglied einer Einheit (leichtgewichtig für die Einheiten-Anzeige).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitMitgliedPerson {
    /// `einsatz_personal.id` der Dispozeile.
    pub ep_id: i64,
    /// Name der Person; fehlt ohne Lesefreigabe Personal (LLH-2694, ADR-0206). Der Eintrag
    /// bleibt, damit Anzahl, Funktion und Position stimmen.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Qualifikation (Snapshot), wie `EinsatzPersonalAnzeige::funktion`.
    pub funktion: Option<String>,
    /// Einsatzfunktion (LLH-1067); angezeigt vor der Qualifikation.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einsatzfunktion: Option<String>,
    #[schema(value_type = Option<crate::staerke::StaerkePosition>)]
    pub staerke_position: Option<String>,
    /// `true`, wenn diese Person als Führer der Einheit eingetragen ist.
    pub ist_fuehrer: bool,
}

/// Fahrzeug-Mitglied einer Einheit (leichtgewichtig).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitMitgliedFahrzeug {
    /// `einsatz_fahrzeug.id` der Dispozeile.
    pub ef_id: i64,
    pub funkrufname: String,
    pub fahrzeugtyp: Option<String>,
    /// Aktueller FMS-Status des Fahrzeugs (LFH-609); `None` = ohne Status.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<StatusWert>,
    /// Zeitpunkt des letzten Statuswechsels (UTC); `None` = unbekannt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_seit: Option<String>,
}

/// Ein aufgelöster Eintrag des FMS-Statuskatalogs (`fahrzeug_status`), wie ihn Fahrzeug
/// und Einheit tragen (LFH-609).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct StatusWert {
    pub status_id: i64,
    pub label: String,
    pub kategorie: StatusKategorie,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub farbe: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fms_anker: Option<i64>,
    /// Katalog-Sortierung — ordnet die Verteilung einer gemischten Einheit.
    pub sortier: i64,
}

wire_enum! {
    /// Woher der Status einer Einheit kommt (LFH-609). Wire == `as_str()`.
    ///
    /// Mit Fahrzeugen ist der Status ABGELEITET: tragen alle denselben, gilt er
    /// (`Fahrzeuge`), sonst ist die Einheit `Gemischt`. Ohne Fahrzeug gilt der von Hand
    /// gesetzte Status (`Hand`) als Rückfall. `Ohne` heißt: es gibt keinen — weder Hand
    /// noch einen Fahrzeugstatus.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum EinheitStatusQuelle {
        Fahrzeuge => "fahrzeuge",
        Gemischt => "gemischt",
        Hand => "hand",
        Ohne => "ohne",
    }
}

/// Anteil eines Status an einer gemischten Einheit; `status: None` = Fahrzeuge ohne Status.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct StatusAnteil {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<StatusWert>,
    pub anzahl: u32,
}

/// Status einer Einheit mit „Seit“ (LFH-609). Die Regel steht an
/// [`repo::leite_status_ab`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitStatus {
    pub quelle: EinheitStatusQuelle,
    /// Der eine Status — gesetzt bei `Fahrzeuge` und `Hand`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<StatusWert>,
    /// Die gemeinsame Kategorie — auch bei `Gemischt`, wenn alle Fahrzeuge einen Status
    /// derselben Kategorie tragen (S3 + S4 sind beide „gebunden“).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kategorie: Option<StatusKategorie>,
    /// Seit wann (UTC). `Fahrzeuge`: der jüngste Wechsel, also seit wann ALLE Fahrzeuge in
    /// diesem Status stehen — `None`, sobald ein Fahrzeug keinen Zeitpunkt kennt. `Hand`:
    /// der Zeitpunkt des Setzens. Bei `Gemischt`/`Ohne` immer `None`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seit: Option<String>,
    /// Nur bei `Gemischt`: Fahrzeuge je Status, in Katalogreihenfolge, „ohne“ zuletzt.
    pub verteilung: Vec<StatusAnteil>,
}

/// Material-Mitglied einer Einheit (leichtgewichtig).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinheitMitgliedMaterial {
    /// `einsatz_material.id` der Dispozeile.
    pub em_id: i64,
    pub bezeichnung: String,
    pub menge: i64,
    /// Festes Status-Enum als String (z. B. "einsatzbereit").
    pub status: crate::material::MaterialStatus,
    /// Gerät oder Verbrauchsgut (LLH-1224): mit `ausgegeben` erkennen Einheit-Ansicht und
    /// Kräftebaum ohne Materialrecht ein aufgebrauchtes Verbrauchsgut.
    pub art: crate::material::MaterialArt,
    pub ausgegeben: i64,
}

/// Antwort von `PUT …/units/{eid}/status`: die Einheit wie bisher, dazu der Beleg für
/// „Rückgängig“, wenn der Handstatus gewechselt hat (LLH-1986).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EinheitStatusAntwort {
    #[serde(flatten)]
    pub einheit: EinheitAnzeige,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_ruecknahme: Option<crate::status_ruecknahme::HandStatusRuecknahmeBeleg>,
}

/// System-ETB der Rücknahme eines Handstatus (LLH-1986): `alt` ist der wiederhergestellte, `neu`
/// der zurückgenommene Status.
pub fn etb_text_statuswechsel_zurueckgenommen(
    name: &str,
    alt: Option<&str>,
    neu: Option<&str>,
) -> String {
    format!(
        "Einheit «{}»: Statuswechsel «{}» → «{}» zurückgenommen",
        name,
        alt.unwrap_or("—"),
        neu.unwrap_or("—")
    )
}

/// Aufgelöste Einheiten-Anzeige inkl. Typ/Abschnitt-Labels, Führer-Identität,
/// Mitgliedern und berechneter Stärke. `soll` ist optional (Override → Typ-Default →
/// `None`); `ist`/`ist_kumuliert` sind immer gesetzt.
#[derive(Debug, Clone, PartialEq, Serialize, ToSchema)]
pub struct EinheitAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    pub abschnitt_id: Option<i64>,
    pub abschnitt_name: Option<String>,
    pub ueber_einheit_id: Option<i64>,
    pub typ_id: Option<i64>,
    pub typ_label: Option<String>,
    pub name: String,
    pub fuehrer_id: Option<i64>,
    pub fuehrer_name: Option<String>,
    pub bemerkung: Option<String>,
    /// Eigener Funkrufname der Einheit (LFH-614), fixierte menschenlesbare Kennung im
    /// Meldebild. `None` = nicht gepflegt; das Frontend leitet dann höchstens aus genau
    /// einem Fahrzeugmitglied ab.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub funkrufname: Option<String>,
    pub sortier: i64,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// Zeitpunkt der letzten Position (UTC, kanonisch, Helfer-App); fehlt ohne Position und beim
    /// Bestand vor der Quelle.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub position_aktualisiert_at: Option<String>,
    /// Quelle der Position (`crate::ortung::Positionsquelle`); fehlt, wenn nie eine gesetzt war.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<crate::ortung::Positionsquelle>)]
    pub position_quelle: Option<String>,
    pub tz_fachaufgabe: Option<String>,
    pub tz_organisation: Option<String>,
    /// BR‑1: aktuell bereitgestellter Bereitstellungsraum (NULL = in keinem BR).
    pub aktueller_br_id: Option<i64>,
    pub soll: Option<crate::staerke::Staerke>,
    /// Wirksames Qualifikationssoll (LLH-1553, design.md D4): das eigene, sonst das des Typs;
    /// `None` = keins. Kein Urteil: „unterbesetzt“ urteilt weiter nur nach F/UF/M.
    #[schema(value_type = Option<Vec<crate::personal::quali_soll::QualiSollEintrag>>)]
    pub quali_soll: Option<crate::personal::quali_soll::QualiSoll>,
    /// Ob [`Self::quali_soll`] der eigene Wert der Einheit ist (sonst der des Typs).
    pub quali_soll_eigen: bool,
    pub ist: crate::staerke::Staerke,
    pub ist_kumuliert: crate::staerke::Staerke,
    pub personal_mitglieder: Vec<EinheitMitgliedPerson>,
    pub fahrzeug_mitglieder: Vec<EinheitMitgliedFahrzeug>,
    pub material_mitglieder: Vec<EinheitMitgliedMaterial>,
    pub sprechgruppen: Vec<SprechgruppeAnzeige>,
    /// Telefon und weitere Verbindungen außerhalb des Funks (LLH-1134), in Eingabefolge.
    /// Personenbezogen: geschwärzt, nie im Lagebericht.
    pub verbindungen: Vec<crate::fernmeldewesen::kommunikation::KommunikationsVerbindung>,
    /// Status der Einheit mit „Seit“ (LFH-609) — abgeleitet oder Handstatus.
    pub status: EinheitStatus,
    /// Marke „gespielt“ (LLH-2720): die Rolle der gespielten Stelle, die den Handstatus gesetzt
    /// hat. Fehlt bei einem abgeleiteten Status und wenn ein Mensch ihn gesetzt hat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_played_by: Option<String>,
    /// Auflösung (LLH-1079, Spec `kraefte-entlassung`); fehlt bei aktiven Einheiten. Nur
    /// `GET …/units?aufgeloeste=1` liefert aufgelöste.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aufgeloest_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aufgeloest_von: Option<i64>,
    /// Kennzeichen „nicht übernommen“ (LLH-1075, D3): seit der Erfassung als unangemeldete Kraft,
    /// nur solange die Übernahme offen ist (UTC ohne Zone).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nicht_uebernommen_seit: Option<String>,
    /// Herkunft: unangemeldet am Bereitstellungsraum erfasst, dauerhaft (D3).
    pub unangemeldet: bool,
    /// Herkunft: aus dieser Nachforderung übernommen (LLH-1383, design.md D7). Nur die Kennung:
    /// den Kurznamen liest die Oberfläche aus dem Modul Nachforderungen. Fehlt ohne Herkunft.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nachforderung_id: Option<i64>,
    /// Der Storno der Übernahme bucht die Einheit aus einem Bereitstellungsraum aus (LLH-2525,
    /// wie `aus_nachforderung::storno_bucht_aus_raum`): die Übernahme hat sie in einen Raum
    /// gebucht, oder sie stammt aus dem Eintreffen am Raum. Dann braucht der Storno das
    /// Schreibrecht der Bereitstellungsräume; die Oberfläche bietet ihn ohne dieses nicht an.
    /// Fehlt, wenn nicht.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[schema(required = false)]
    pub storno_bucht_aus_raum: bool,
    /// Wer und was beim Auflösen dazugehörte (LLH-1266, Change
    /// `oq1yp0k5-aufgeloeste-einheit-lesend`, design.md D2). Nur `GET …/units?aufgeloeste=1`
    /// füllt es; es fehlt an aktiven Einheiten und an solchen, die aufgelöst wurden, bevor das
    /// System die Besetzung festhielt. Stärke und Mitgliederlisten zählen es nie mit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letzte_besetzung: Option<LetzteBesetzung>,
    /// Wer welche Angabe zuletzt geändert hat, je Wire-Feldname (LLH-1834, Spec
    /// `aenderungsvermerk`); fehlt, solange seit dem Anlegen keine Angabe geändert wurde.
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    #[schema(required = false, value_type = HashMap<String, crate::einsatz::feld_vermerk::FeldVermerk>)]
    pub vermerke: crate::einsatz::feld_vermerk::Vermerke,
}

impl EinheitAnzeige {
    /// Nimmt die Namen der Personen heraus (LLH-2694, ADR-0206): an der Besatzung und an der
    /// letzten Besetzung. Die Einträge bleiben, damit Anzahl, Funktion und Position stimmen.
    /// Der Einheitsführer (`fuehrer_name`) bleibt: er ist eine Führungsangabe wie die
    /// Abschnittsleitung.
    pub fn ohne_personennamen(&mut self) {
        for p in &mut self.personal_mitglieder {
            p.name = None;
        }
        if let Some(b) = &mut self.letzte_besetzung {
            for p in &mut b.personal {
                p.name = None;
            }
        }
    }
}

/// Die beim Auflösen festgehaltene Besetzung einer Einheit (LLH-1266, design.md D1/D2). Namen
/// kommen beim Lesen aus den Dispositionszeilen; eine später stornierte Kraft fehlt.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, ToSchema)]
pub struct LetzteBesetzung {
    pub personal: Vec<LetztePerson>,
    pub fahrzeuge: Vec<LetztesFahrzeug>,
    pub material: Vec<LetztesMaterial>,
}

/// Eine Person der letzten Besetzung.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct LetztePerson {
    /// `einsatz_personal.id` der Dispozeile.
    pub ep_id: i64,
    /// Name der Person; fehlt ohne Lesefreigabe Personal wie
    /// [`EinheitMitgliedPerson::name`] (LLH-2694).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Qualifikation (Snapshot), wie [`EinheitMitgliedPerson::funktion`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub funktion: Option<String>,
    /// Einsatzfunktion (LLH-1067).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einsatzfunktion: Option<String>,
    /// Sie führte die Einheit.
    pub ist_fuehrer: bool,
    /// `einsatz_fahrzeug.id` des Fahrzeugs, auf dem sie saß; fehlt ohne Fahrzeug.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auf_fahrzeug_id: Option<i64>,
}

/// Ein Fahrzeug der letzten Besetzung.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct LetztesFahrzeug {
    /// `einsatz_fahrzeug.id` der Dispozeile.
    pub ef_id: i64,
    pub funkrufname: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fahrzeugtyp: Option<String>,
}

/// Ein Materialposten der letzten Besetzung, mit seiner Menge beim Auflösen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct LetztesMaterial {
    /// `einsatz_material.id` der Dispozeile.
    pub em_id: i64,
    pub bezeichnung: String,
    pub menge: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startliste_konsistent() {
        assert_eq!(EINHEIT_TYP_STARTLISTE.len(), 5);
        // Jeder Eintrag hat alle drei Soll-Werte gesetzt ODER alle drei leer.
        for (_, f, u, m, _) in EINHEIT_TYP_STARTLISTE {
            let alle = f.is_some() && u.is_some() && m.is_some();
            let keiner = f.is_none() && u.is_none() && m.is_none();
            assert!(alle || keiner, "Soll muss vollständig oder leer sein");
        }
    }
}

// ── System-ETB-Wortlaute (LFH-690) ──────────────────────────────────────────────────
// Reine Textbausteine: Handler und Demo-Import rufen dieselbe Funktion, damit ein
// importierter Einsatz dieselben ETB-Texte trägt wie ein echter.

/// System-ETB, wenn ein disponiertes Fahrzeug einer Einheit zugeordnet wird.
pub fn etb_text_fahrzeug_zugeordnet(einheit: &str, funkrufname: &str) -> String {
    format!(
        "Einheit «{}»: Fahrzeug «{}» zugeordnet",
        einheit, funkrufname
    )
}

/// System-ETB, wenn ein Fahrzeug von einer Einheit in eine andere wechselt (LLH-1073, design.md
/// D2): nennt die vorige Einheit. Das erste Zuordnen schreibt [`etb_text_fahrzeug_zugeordnet`].
pub fn etb_text_fahrzeug_umgehaengt(einheit: &str, funkrufname: &str, vorher: &str) -> String {
    format!(
        "{}, vorher «{vorher}»",
        etb_text_fahrzeug_zugeordnet(einheit, funkrufname)
    )
}

/// Hängt an den ETB-Text des Zuordnens oder Umhängens eines Fahrzeugs die Besatzung, die
/// mitgekommen ist (LLH-1238): „…, vorher «Zug 1»; Besatzung kommt mit: A, B“. Ohne Besatzung
/// bleibt der Text, wie er ist.
pub fn etb_text_mit_besatzung(text: String, besatzung: &[String]) -> String {
    if besatzung.is_empty() {
        text
    } else {
        format!("{text}; Besatzung kommt mit: {}", besatzung.join(", "))
    }
}

/// System-ETB, wenn eine disponierte Kraft einer Einheit zugeordnet wird. `person` ist der
/// Snapshot-Name der Disposition (`name` aus `mitglied_repo::zuordnen_personal_tx`).
pub fn etb_text_personal_zugeordnet(einheit: &str, person: &str) -> String {
    format!("Einheit «{}»: «{}» zugeordnet", einheit, person)
}

/// System-ETB, wenn eine Person einer Einheit zugeordnet wird oder in sie wechselt (LLH-1262,
/// Gegenstück zu [`etb_text_fahrzeug_umgehaengt`]): das erste Zuordnen schreibt
/// [`etb_text_personal_zugeordnet`], ein Wechsel „Person «Anna»: Einheit «Zug 1» → «Zug 2»“, und
/// jede Einheit, deren Führung die Person dabei abgibt, steht dahinter („…, Einheitsführer von
/// «Zug 1» endet“).
pub fn etb_text_personal_eingeteilt(
    einheit: &str,
    person: &str,
    vorher: Option<&str>,
    fuehrung_endet: &[&str],
) -> String {
    let mut text = match vorher {
        Some(vorher) => format!("Person «{person}»: Einheit «{vorher}» → «{einheit}»"),
        None => etb_text_personal_zugeordnet(einheit, person),
    };
    for f in fuehrung_endet {
        text.push_str(&format!(", Einheitsführer von «{f}» endet"));
    }
    text
}

/// System-ETB beim Platzieren einer Person in einem Schritt (LLH-2541, Umgliedern auf der
/// Kräfte-Tafel): „«Anna» → «Zug 2»“, mit Fahrzeug „«Anna» → «Zug 2» (83-2)“ (Funkrufname wie in
/// der Fahrzeugliste); verlässt sie dabei ein Fahrzeug ohne neues, „«Anna» → «Zug 2», von 83-1
/// gelöst“. Ohne Ziel-Einheit „«Anna» aus «Zug 1» gelöst“ bzw. „«Anna» aus «Zug 1» und von 83-1
/// gelöst“. Jede Einheit, deren Führung dabei endet, steht dahinter wie bei
/// [`etb_text_personal_eingeteilt`].
pub fn etb_text_personal_platziert(
    person: &str,
    einheit: Option<&str>,
    fahrzeug: Option<&str>,
    vorher_einheit: Option<&str>,
    fahrzeug_verlassen: Option<&str>,
    fuehrung_endet: &[&str],
) -> String {
    let mut text = match (einheit, vorher_einheit, fahrzeug_verlassen) {
        (Some(e), _, _) => match (fahrzeug, fahrzeug_verlassen) {
            (Some(f), _) => format!("«{person}» → «{e}» ({f})"),
            (None, Some(f)) => format!("«{person}» → «{e}», von {f} gelöst"),
            (None, None) => format!("«{person}» → «{e}»"),
        },
        (None, Some(alt), Some(f)) => format!("«{person}» aus «{alt}» und von {f} gelöst"),
        (None, Some(alt), None) => format!("«{person}» aus «{alt}» gelöst"),
        (None, None, Some(f)) => format!("«{person}» von {f} gelöst"),
        (None, None, None) => format!("«{person}» gelöst"),
    };
    for f in fuehrung_endet {
        text.push_str(&format!(", Einheitsführer von «{f}» endet"));
    }
    text
}

/// Der eine System-ETB für mehrere Kräfte, die einer Einheit auf einmal zugeordnet werden
/// (LLH-1073 D9, Wortlaut nach LLH-1100 D1): „Einheit «X»: 3 Kräfte zugeordnet: A, B, C“, bei
/// einer Kraft der Einzelwortlaut [`etb_text_personal_zugeordnet`].
pub fn etb_text_kraefte_zugeordnet(einheit: &str, personen: &[String]) -> String {
    match personen {
        [p] => etb_text_personal_zugeordnet(einheit, p),
        alle => format!(
            "Einheit «{einheit}»: {} Kräfte zugeordnet: {}",
            alle.len(),
            alle.join(", ")
        ),
    }
}

/// System-ETB beim Auflösen einer Einheit (LLH-1079).
pub fn etb_text_aufgeloest(name: &str) -> String {
    format!("Einheit «{}» aufgelöst", name)
}

/// Aufzählung mit „und“ vor dem letzten Glied: „A“, „A und B“, „A, B und C“.
fn aufzaehlung(teile: &[String]) -> String {
    match teile {
        [] => String::new(),
        [eins] => eins.clone(),
        [vorne @ .., letztes] => format!("{} und {letztes}", vorne.join(", ")),
    }
}

/// Der eine System-ETB beim Entlassen einer ganzen Einheit (LLH-2541, Wahl E1): „Einheit
/// «Betreuungsgruppe» entlassen: 3 Personen, 19-1, 2 Materialposten, mit «Trupp 2».“ Personen und
/// Material als Zahl (Namen stehen in den Kräften, nicht im Wortlaut), Fahrzeuge mit Funkrufnamen,
/// die Untereinheiten mit Namen. Leere Teile entfallen; ohne jede Kraft „Einheit «X» entlassen.“
pub fn etb_text_entlassen(
    name: &str,
    personen: usize,
    fahrzeuge: &[String],
    materialposten: usize,
    untereinheiten: &[String],
) -> String {
    let mut kraefte = Vec::new();
    match personen {
        0 => {}
        1 => kraefte.push("1 Person".to_string()),
        n => kraefte.push(format!("{n} Personen")),
    }
    kraefte.extend(fahrzeuge.iter().cloned());
    match materialposten {
        0 => {}
        n => kraefte.push(format!("{n} Materialposten")),
    }
    let mut text = format!("Einheit «{name}» entlassen");
    if !kraefte.is_empty() {
        text.push_str(&format!(": {}", kraefte.join(", ")));
    }
    if !untereinheiten.is_empty() {
        let namen: Vec<String> = untereinheiten.iter().map(|u| format!("«{u}»")).collect();
        text.push_str(&format!(", mit {}", aufzaehlung(&namen)));
    }
    text.push('.');
    text
}

/// System-ETB der Rücknahme des Entlassens einer ganzen Einheit (LLH-2541): „Entlassung der
/// Einheit «X» zurückgenommen.“, mit Auslassungen „…, ohne Bert (inzwischen wieder im Einsatz).“
pub fn etb_text_entlassung_zurueckgenommen(
    name: &str,
    ausgelassen: &[crate::entlassung::RuecknahmeAusgelassen],
) -> String {
    format!(
        "Entlassung der Einheit «{name}» zurückgenommen{}.",
        crate::entlassung::ohne_text(ausgelassen)
    )
}

/// System-ETB beim Stornieren einer fehlerhaft angelegten Einheit (LLH-1079, design.md D3).
pub fn etb_text_storniert(name: &str) -> String {
    format!("Einheit «{}» storniert (Fehlanlage)", name)
}

/// Der eine System-ETB beim Bilden aus einer Vorlage (LLH-1049, design.md D11): „Einheit «1. Zug»
/// aus Vorlage «Sanitätszug Musterstadt» gebildet; Untereinheiten: «Rettungsstaffel»;
/// 3 Fahrzeuge: ELW 1, RTW 1, RTW 2; 2 Kräfte: Name A, Name B; Material: 50× Wolldecke;
/// umgehängt: RTW 2 aus «2. Zug»“. Leere Teile entfallen. Systemtext: keine Grenze am Eingang
/// (`src/AGENTS.md`, „Eingabegrenzen“). Das Material (LLH-1261) bekommt, was bis
/// `etb::INHALT_MAX` übrig bleibt; der Rest erscheint als Zahl (design.md D6).
pub fn etb_text_aus_vorlage(
    einheit: &str,
    vorlage: &str,
    untereinheiten: &[String],
    fahrzeuge: &[String],
    kraefte: &[String],
    material: &[String],
    umgehaengt: &[String],
) -> String {
    let mut teile = vec![format!(
        "Einheit «{einheit}» aus Vorlage «{vorlage}» gebildet"
    )];
    if !untereinheiten.is_empty() {
        let wort = if untereinheiten.len() == 1 {
            "Untereinheit"
        } else {
            "Untereinheiten"
        };
        let namen: Vec<String> = untereinheiten.iter().map(|n| format!("«{n}»")).collect();
        teile.push(format!("{wort}: {}", namen.join(", ")));
    }
    if !fahrzeuge.is_empty() {
        let wort = if fahrzeuge.len() == 1 {
            "Fahrzeug"
        } else {
            "Fahrzeuge"
        };
        teile.push(format!(
            "{} {wort}: {}",
            fahrzeuge.len(),
            fahrzeuge.join(", ")
        ));
    }
    if !kraefte.is_empty() {
        let wort = if kraefte.len() == 1 {
            "Kraft"
        } else {
            "Kräfte"
        };
        teile.push(format!("{} {wort}: {}", kraefte.len(), kraefte.join(", ")));
    }
    let umgehaengt =
        (!umgehaengt.is_empty()).then(|| format!("umgehängt: {}", umgehaengt.join(", ")));
    if !material.is_empty() {
        let fest: usize = teile
            .iter()
            .chain(umgehaengt.iter())
            .map(|t| t.chars().count() + 2)
            .sum();
        teile.push(material_teil(
            material,
            crate::etb::INHALT_MAX.saturating_sub(fest + 2),
        ));
    }
    teile.extend(umgehaengt);
    teile.join("; ")
}

/// „Material: 50× Wolldecke, 1× Rucksack“, höchstens `budget` Zeichen; passt nicht alles, endet
/// die Liste mit „ und N weitere“ (Platz dafür ist reserviert), passt keine, steht nur die Zahl.
fn material_teil(material: &[String], budget: usize) -> String {
    let ganz = format!("Material: {}", material.join(", "));
    if ganz.chars().count() <= budget {
        return ganz;
    }
    let schluss = |rest: usize| format!(" und {rest} weitere");
    let reserve = schluss(material.len()).chars().count();
    let mut text = String::from("Material: ");
    let mut laenge = text.chars().count();
    for (i, m) in material.iter().enumerate() {
        let trenner = if i == 0 { 0 } else { 2 };
        let noetig = laenge + trenner + m.chars().count();
        if noetig + reserve > budget {
            let rest = material.len() - i;
            if i == 0 {
                text.push_str(&format!("{rest} Positionen"));
            } else {
                text.push_str(&schluss(rest));
            }
            return text;
        }
        if i > 0 {
            text.push_str(", ");
        }
        text.push_str(m);
        laenge = noetig;
    }
    text
}

/// System-ETB beim Übernehmen einer unangemeldeten Einheit (LLH-1075, design.md D10): nennt die
/// gewählte Unterstellung; der Eintrag „Abschnitt zugeordnet“ des PATCH entsteht nicht zusätzlich.
pub fn etb_text_uebernommen(name: &str, abschnitt: Option<&str>, ueber: Option<&str>) -> String {
    let mut text = format!("Einheit «{name}» übernommen");
    if let Some(a) = abschnitt {
        text.push_str(&format!(", Abschnitt {a}"));
    }
    if let Some(u) = ueber {
        text.push_str(&format!(", unterstellt «{u}»"));
    }
    text
}

/// System-ETB beim Abweisen einer unangemeldeten Einheit (LLH-1075, design.md D11): verlässt den
/// Raum, aufgelöst, Fahrzeuge entlassen; Beladung ohne Ort als Zahl der Posten (Spec
/// `kraefte-entlassung`). Leere Teile entfallen.
pub fn etb_text_abgewiesen(
    name: &str,
    br: Option<&str>,
    fahrzeuge: &[String],
    beladung: usize,
) -> String {
    let mut teile = Vec::new();
    if let Some(b) = br {
        teile.push(format!("verlässt BR {b}"));
    }
    teile.push("aufgelöst".to_string());
    if !fahrzeuge.is_empty() {
        teile.push(format!("Fahrzeuge entlassen: {}", fahrzeuge.join(", ")));
    }
    let mut text = format!("Einheit «{name}» abgewiesen: {}", teile.join(", "));
    if beladung > 0 {
        text.push_str(&format!("; Beladung ohne Ort: {beladung} Posten"));
    }
    text
}

#[cfg(test)]
mod etb_text_tests {
    use super::*;

    #[test]
    fn entlassen_zaehlt_kraefte_und_nennt_untereinheiten() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            etb_text_entlassen("Betreuungsgruppe", 3, &s(&["19-1"]), 2, &[]),
            "Einheit «Betreuungsgruppe» entlassen: 3 Personen, 19-1, 2 Materialposten."
        );
        assert_eq!(
            etb_text_entlassen("Betreuungsgruppe", 3, &s(&["19-1"]), 2, &s(&["Trupp 2"])),
            "Einheit «Betreuungsgruppe» entlassen: 3 Personen, 19-1, 2 Materialposten, \
             mit «Trupp 2»."
        );
        assert_eq!(
            etb_text_entlassen("Zug", 1, &s(&["19-1", "19-2"]), 1, &s(&["A", "B", "C"])),
            "Einheit «Zug» entlassen: 1 Person, 19-1, 19-2, 1 Materialposten, \
             mit «A», «B» und «C»."
        );
        assert_eq!(
            etb_text_entlassen("Leer", 0, &[], 0, &[]),
            "Einheit «Leer» entlassen."
        );
        assert_eq!(
            etb_text_entlassen("Leer", 0, &[], 0, &s(&["Trupp"])),
            "Einheit «Leer» entlassen, mit «Trupp»."
        );
    }

    #[test]
    fn entlassung_zurueckgenommen_nennt_auslassungen() {
        use crate::entlassung::RuecknahmeAusgelassen;
        assert_eq!(
            etb_text_entlassung_zurueckgenommen("Zug", &[]),
            "Entlassung der Einheit «Zug» zurückgenommen."
        );
        assert_eq!(
            etb_text_entlassung_zurueckgenommen(
                "Zug",
                &[
                    RuecknahmeAusgelassen::new("Bert", "inzwischen wieder im Einsatz"),
                    RuecknahmeAusgelassen::new("Bereitstellungsraum", "bleibt verlassen"),
                ]
            ),
            "Entlassung der Einheit «Zug» zurückgenommen, ohne Bert (inzwischen wieder im \
             Einsatz), Bereitstellungsraum (bleibt verlassen)."
        );
    }

    #[test]
    fn uebernommen_und_abgewiesen() {
        assert_eq!(
            etb_text_uebernommen("FL-MUS 1-44-1", None, None),
            "Einheit «FL-MUS 1-44-1» übernommen"
        );
        assert_eq!(
            etb_text_uebernommen("FL-MUS 1-44-1", Some("Nord"), None),
            "Einheit «FL-MUS 1-44-1» übernommen, Abschnitt Nord"
        );
        assert_eq!(
            etb_text_uebernommen("FL-MUS 1-44-1", Some("Nord"), Some("1. Zug")),
            "Einheit «FL-MUS 1-44-1» übernommen, Abschnitt Nord, unterstellt «1. Zug»"
        );
        assert_eq!(
            etb_text_abgewiesen(
                "FL-MUS 1-44-1",
                Some("Sportplatz"),
                &["FL-MUS 1-44-1".into()],
                0
            ),
            "Einheit «FL-MUS 1-44-1» abgewiesen: verlässt BR Sportplatz, aufgelöst, \
             Fahrzeuge entlassen: FL-MUS 1-44-1"
        );
        assert_eq!(
            etb_text_abgewiesen("X", None, &[], 3),
            "Einheit «X» abgewiesen: aufgelöst; Beladung ohne Ort: 3 Posten"
        );
    }

    #[test]
    fn gebildet_und_fahrzeug_zugeordnet() {
        assert_eq!(etb_text_gebildet("1. Zug"), "Einheit «1. Zug» gebildet");
        assert_eq!(
            etb_text_fahrzeug_zugeordnet("1. Zug", "Florian 1/46-1"),
            "Einheit «1. Zug»: Fahrzeug «Florian 1/46-1» zugeordnet"
        );
    }

    #[test]
    fn personal_zugeordnet() {
        assert_eq!(
            etb_text_personal_zugeordnet("1. Zug", "Erika Muster"),
            "Einheit «1. Zug»: «Erika Muster» zugeordnet"
        );
    }

    #[test]
    fn personal_eingeteilt_nennt_vorige_einheit_und_endende_fuehrung() {
        assert_eq!(
            etb_text_personal_eingeteilt("Zug 2", "Anna", None, &[]),
            "Einheit «Zug 2»: «Anna» zugeordnet"
        );
        assert_eq!(
            etb_text_personal_eingeteilt("Zug 2", "Anna", Some("Zug 1"), &[]),
            "Person «Anna»: Einheit «Zug 1» → «Zug 2»"
        );
        assert_eq!(
            etb_text_personal_eingeteilt("Zug 2", "Anna", Some("Zug 1"), &["Zug 1"]),
            "Person «Anna»: Einheit «Zug 1» → «Zug 2», Einheitsführer von «Zug 1» endet"
        );
    }

    #[test]
    fn personal_platziert_nennt_einheit_fahrzeug_und_endende_fuehrung() {
        let t = etb_text_personal_platziert;
        assert_eq!(
            t("Anna", Some("Zug 2"), None, None, None, &[]),
            "«Anna» → «Zug 2»"
        );
        assert_eq!(
            t(
                "Anna",
                Some("Zug 2"),
                Some("83-2"),
                Some("Zug 1"),
                None,
                &[]
            ),
            "«Anna» → «Zug 2» (83-2)"
        );
        assert_eq!(
            t(
                "Anna",
                Some("Zug 2"),
                None,
                Some("Zug 1"),
                Some("83-1"),
                &["Zug 1"]
            ),
            "«Anna» → «Zug 2», von 83-1 gelöst, Einheitsführer von «Zug 1» endet"
        );
        assert_eq!(
            t("Anna", None, None, Some("Zug 1"), None, &[]),
            "«Anna» aus «Zug 1» gelöst"
        );
        assert_eq!(
            t("Anna", None, None, Some("Zug 1"), Some("83-1"), &[]),
            "«Anna» aus «Zug 1» und von 83-1 gelöst"
        );
        assert_eq!(
            t("Anna", None, None, None, Some("83-1"), &[]),
            "«Anna» von 83-1 gelöst"
        );
    }

    #[test]
    fn aus_vorlage_nennt_alle_teile_und_laesst_leere_weg() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(
            etb_text_aus_vorlage(
                "1. Zug",
                "Sanitätszug Musterstadt",
                &s(&["Rettungsstaffel", "Trupp"]),
                &s(&["ELW 1", "RTW 1", "RTW 2"]),
                &s(&["Name A", "Name B"]),
                &s(&["50× Wolldecke", "1× Sanitätsrucksack"]),
                &s(&["RTW 2 aus «2. Zug»", "Name B von «83-4»"]),
            ),
            "Einheit «1. Zug» aus Vorlage «Sanitätszug Musterstadt» gebildet; Untereinheiten: \
             «Rettungsstaffel», «Trupp»; 3 Fahrzeuge: ELW 1, RTW 1, RTW 2; 2 Kräfte: Name A, \
             Name B; Material: 50× Wolldecke, 1× Sanitätsrucksack; umgehängt: RTW 2 aus «2. Zug», \
             Name B von «83-4»"
        );
        assert_eq!(
            etb_text_aus_vorlage("Staffel", "Staffel", &[], &[], &[], &[], &[]),
            "Einheit «Staffel» aus Vorlage «Staffel» gebildet"
        );
        assert_eq!(
            etb_text_aus_vorlage("A", "V", &[], &s(&["ELW"]), &s(&["Anna"]), &[], &[]),
            "Einheit «A» aus Vorlage «V» gebildet; 1 Fahrzeug: ELW; 1 Kraft: Anna"
        );
    }

    /// Höchstfall (design.md D11): 20 Einheiten mit Namen à `NAME_MAX`, 50 Fahrzeuge
    /// (Funkrufname à 40), 50 Personen (Name à 80), zehn davon aus Einheiten mit Namen à
    /// `NAME_MAX` umgehängt, dazu 50 Material-Positionen mit Bezeichnung à `STAMM_TEXT_MAX`
    /// (LLH-1261) — der Systemtext bleibt unter `etb::INHALT_MAX`, das Material endet als Zahl.
    #[test]
    fn aus_vorlage_hoechstfall_bleibt_unter_der_etb_grenze() {
        let lang = |c: char, n: usize| std::iter::repeat_n(c, n).collect::<String>();
        let einheit = lang('E', NAME_MAX);
        let unter: Vec<String> = (0..19).map(|_| lang('U', NAME_MAX)).collect();
        let fahrzeuge: Vec<String> = (0..50).map(|_| lang('F', 40)).collect();
        let kraefte: Vec<String> = (0..50).map(|_| lang('P', 80)).collect();
        let umgehaengt: Vec<String> = (0..10)
            .map(|_| format!("{} aus «{}»", lang('P', 80), lang('A', NAME_MAX)))
            .collect();
        let material: Vec<String> = (0..50)
            .map(|_| format!("10× {}", lang('M', crate::material::STAMM_TEXT_MAX)))
            .collect();
        let text = etb_text_aus_vorlage(
            &einheit,
            &lang('V', crate::einheit_vorlage::NAME_MAX),
            &unter,
            &fahrzeuge,
            &kraefte,
            &material,
            &umgehaengt,
        );
        let zeichen = text.chars().count();
        assert!(zeichen > 19_000, "{zeichen}");
        assert!(zeichen <= crate::etb::INHALT_MAX, "{zeichen}");
        assert!(text.contains(" weitere; umgehängt: "), "Rest als Zahl");
        assert!(text.ends_with(&format!("aus «{}»", lang('A', NAME_MAX))));
    }

    #[test]
    fn material_teil_endet_als_zahl_wenn_das_budget_nicht_reicht() {
        let m = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        let liste = m(&["50× Wolldecke", "1× Rucksack", "2× Trage"]);
        assert_eq!(
            material_teil(&liste, 1_000),
            "Material: 50× Wolldecke, 1× Rucksack, 2× Trage"
        );
        // „Material: 50× Wolldecke“ (23) + Reserve „ und 3 weitere“ (14) passt in 40, der Rucksack
        // nicht mehr.
        assert_eq!(
            material_teil(&liste, 40),
            "Material: 50× Wolldecke und 2 weitere"
        );
        assert_eq!(material_teil(&liste, 5), "Material: 3 Positionen");
        let genau = "Material: 50× Wolldecke, 1× Rucksack, 2× Trage"
            .chars()
            .count();
        assert_eq!(
            material_teil(&liste, genau),
            "Material: 50× Wolldecke, 1× Rucksack, 2× Trage",
            "passt alles genau, braucht es keine Reserve"
        );
    }

    #[test]
    fn aufgeloest_und_storniert() {
        assert_eq!(etb_text_aufgeloest("1. Zug"), "Einheit «1. Zug» aufgelöst");
        assert_eq!(
            etb_text_storniert("1. Zug"),
            "Einheit «1. Zug» storniert (Fehlanlage)"
        );
    }

    #[test]
    fn fahrzeug_umgehaengt_nennt_die_vorherige_einheit() {
        assert_eq!(
            etb_text_fahrzeug_umgehaengt("Zug 2", "83-1", "Zug 1"),
            "Einheit «Zug 2»: Fahrzeug «83-1» zugeordnet, vorher «Zug 1»"
        );
    }
}
