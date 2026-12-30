/// SQL-Ausdruck des angezeigten Funkrufnamens einer Fahrzeug-Disposition, nach der Regel von
/// `disposition_repo::zu_anzeige` (LLH-1290): der Name aus dem Stamm, solange der Einsatz aktiv
/// und das Stamm-Fahrzeug in Dienst ist, sonst der Snapshot vom Disponieren (auch ad hoc). Das
/// Argument ist der Alias von `einsatz_fahrzeug` in der umgebenden Abfrage; der Ausdruck bringt
/// seine Joins als Unterabfrage selbst mit. `COALESCE` ist exakt, weil `fahrzeug.funkrufname`
/// `NOT NULL` ist. Wer neu einen Funkrufnamen liest, nimmt diesen Ausdruck, nie
/// `snap_funkrufname` allein.
// Über die Crate-Grenze (LLH-2698): `#[macro_export]` legt das Makro an die Wurzel, der `pub use`
// gibt es unter dem alten Pfad weiter.
#[doc(hidden)]
#[macro_export]
macro_rules! __funkrufname_anzeige_sql {
    ($ef:literal) => {
        concat!(
            "COALESCE((SELECT fz_anz.funkrufname FROM fahrzeug fz_anz \
               JOIN einsatz ez_anz ON ez_anz.id = ",
            $ef,
            ".einsatz_id WHERE fz_anz.id = ",
            $ef,
            ".fahrzeug_id AND ez_anz.status = 'aktiv' AND fz_anz.dienststatus = 'in_dienst'), ",
            $ef,
            ".snap_funkrufname)"
        )
    };
}
pub use crate::__funkrufname_anzeige_sql as funkrufname_anzeige_sql;

pub mod besatzung_repo;
pub mod disposition_repo;
pub mod repo;
pub mod status_repo;

use crate::staerke::Staerke;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

// Geteilte Konstanten und Validierung liegen in `crate::katalog` und werden hier re-exportiert.
pub use crate::katalog::{
    ist_gueltige_kategorie, StatusKategorie, DIENSTSTATUS_AUSSER_DIENST, DIENSTSTATUS_IN_DIENST,
    KATEGORIE_GEBUNDEN, KATEGORIE_NICHT_VERFUEGBAR, KATEGORIE_VERFUEGBAR,
};

/// Höchstlänge der Ad-hoc-Texte eines Fahrzeugs (Funkrufname, Typ, Kennzeichen, Träger, OPTA)
/// beim Disponieren und Ändern, nach dem Trimmen (`src/AGENTS.md`, „Eingabegrenzen“, LLH-1073
/// design.md D8). Unter `etb::PARTEI_MAX`, damit der Funkrufname unverändert ins ETB passt.
/// Spiegel: `FAHRZEUG_ADHOC_TEXT_MAX` in `frontend/src/api/eingabegrenzen.ts`.
pub const ADHOC_TEXT_MAX: usize = 200;

/// Höchstlänge der Bemerkung einer Fahrzeug-Disposition (LLH-1073 design.md D8, wie
/// `personal::BEMERKUNG_MAX`). Spiegel: `FAHRZEUG_BEMERKUNG_MAX`.
pub const BEMERKUNG_MAX: usize = 2_000;

/// Default-Status-Katalog je neuer Organisation (label, kategorie, fms_anker, sortier), den
/// `bootstrap_admin` anlegt. **Muss dem Katalog gleichen, den der Bestand nach allen Migrationen
/// trägt:** dem Seed in `migrations/0008_fahrzeug_status.sql` samt späteren Umbenennungen
/// (`0423_fahrzeug_status_null_ausgeschrieben.sql`, LLH-2436). Wer hier ein Wort ändert, zieht den
/// Bestand mit einer neuen Migration nach; Wächter
/// `db::tests::migration_schreibt_fms_status_null_aus_und_laesst_umbenannte_stehen`.
pub const STATUS_STARTLISTE: [(&str, &str, i64, i64); 10] = [
    ("1 – Frei auf Funk", KATEGORIE_VERFUEGBAR, 1, 10),
    ("2 – Frei auf Wache", KATEGORIE_VERFUEGBAR, 2, 20),
    ("3 – Auf Anfahrt", KATEGORIE_GEBUNDEN, 3, 30),
    ("4 – Am Einsatzort", KATEGORIE_GEBUNDEN, 4, 40),
    ("5 – Sprechwunsch", KATEGORIE_GEBUNDEN, 5, 50),
    ("6 – Nicht einsatzbereit", KATEGORIE_NICHT_VERFUEGBAR, 6, 60),
    ("7 – Gebunden (Transport)", KATEGORIE_GEBUNDEN, 7, 70),
    ("8 – Bedingt einsatzbereit", KATEGORIE_GEBUNDEN, 8, 80),
    ("9 – Fremdanmeldung", KATEGORIE_GEBUNDEN, 9, 90),
    ("0 – Priorisierter Sprechwunsch", KATEGORIE_GEBUNDEN, 0, 100),
];

/// Interner Fahrzeug-Datensatz (alle Spalten von `fahrzeug`).
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Fahrzeug {
    pub id: i64,
    pub org_id: i64,
    pub funkrufname: String,
    pub fahrzeugtyp: Option<String>,
    pub traegerorganisation: Option<String>,
    pub kennzeichen: Option<String>,
    pub opta: Option<String>,
    pub standort: Option<String>,
    pub fms_issi: Option<String>,
    pub sondersignal: bool,
    pub tragenkapazitaet: Option<i64>,
    pub staerke_fuehrer: Option<i64>,
    pub staerke_unterfuehrer: Option<i64>,
    pub staerke_mannschaft: Option<i64>,
    pub bemerkung: Option<String>,
    pub dienststatus: String,
    pub angelegt_at: String,
    /// Demo-Herkunft (LFH-733): wahr, solange `demo_herkunft` die Zeile markiert. Live gelesen
    /// über `SPALTEN`, kein gespeichertes Flag.
    pub ist_demo: bool,
}

impl Fahrzeug {
    /// Soll-Stärke als optionaler `Staerke` (alle drei gesetzt → Some, sonst None).
    pub fn staerke(&self) -> Option<Staerke> {
        match (
            self.staerke_fuehrer,
            self.staerke_unterfuehrer,
            self.staerke_mannschaft,
        ) {
            (Some(f), Some(u), Some(m)) => Some(Staerke::neu(f as u16, u as u16, m as u16)),
            _ => None,
        }
    }

    /// Serialisierbare Anzeige (mit aufgelöster Stärke).
    pub fn anzeige(&self) -> FahrzeugAnzeige {
        FahrzeugAnzeige {
            id: self.id,
            funkrufname: self.funkrufname.clone(),
            fahrzeugtyp: self.fahrzeugtyp.clone(),
            traegerorganisation: self.traegerorganisation.clone(),
            kennzeichen: self.kennzeichen.clone(),
            opta: self.opta.clone(),
            standort: self.standort.clone(),
            fms_issi: self.fms_issi.clone(),
            sondersignal: self.sondersignal,
            tragenkapazitaet: self.tragenkapazitaet,
            staerke: self.staerke(),
            bemerkung: self.bemerkung.clone(),
            dienststatus: self.dienststatus.clone(),
            angelegt_at: self.angelegt_at.clone(),
            ist_demo: self.ist_demo,
        }
    }
}

/// Öffentliche Fahrzeug-Darstellung (ohne `org_id`).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct FahrzeugAnzeige {
    pub id: i64,
    pub funkrufname: String,
    pub fahrzeugtyp: Option<String>,
    pub traegerorganisation: Option<String>,
    pub kennzeichen: Option<String>,
    pub opta: Option<String>,
    pub standort: Option<String>,
    pub fms_issi: Option<String>,
    pub sondersignal: bool,
    pub tragenkapazitaet: Option<i64>,
    pub staerke: Option<Staerke>,
    pub bemerkung: Option<String>,
    #[schema(value_type = crate::katalog::Dienststatus)]
    pub dienststatus: String,
    pub angelegt_at: String,
    /// Trägt die Zeile eine Demo-Marke (LFH-733, Spec `demo-daten`)? Live aus `demo_herkunft`.
    pub ist_demo: bool,
}

/// Abgeleitete AutoComplete-Vorschläge für die Stamm-Felder (DISTINCT, org-weit).
/// Speist die Comboboxen im Fahrzeug-Formular mit bereits verwendeten Werten.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct FahrzeugVorschlaege {
    pub fahrzeugtyp: Vec<String>,
    pub traegerorganisation: Vec<String>,
    pub standort: Vec<String>,
}

/// Status-Katalog-Eintrag (org-weit). `aktiv` wird nicht serialisiert
/// (Listen-Endpunkt liefert ohnehin nur aktive).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct FahrzeugStatus {
    pub id: i64,
    pub label: String,
    pub kategorie: StatusKategorie,
    pub farbe: Option<String>,
    pub fms_anker: Option<i64>,
    pub sortier: i64,
    /// LFH-552: Zeitachsen-Marke — ein Wechsel auf diesen Status schreibt das Ereignis.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<crate::zeitachse::ZeitachseMarke>)]
    pub zeitachse_marke: Option<String>,
}

/// Aufgelöste Dispositions-Anzeige: Identität nach der Auflösungsregel
/// (Live aus dem Stamm bei aktivem Einsatz + Fahrzeug in Dienst, sonst Snapshot)
/// plus aufgelöster Status.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EinsatzFahrzeugAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    /// `None` = Ad-hoc-externes Fahrzeug (kein Stamm-Bezug).
    pub fahrzeug_id: Option<i64>,
    /// Zugeordnete Einheit (K&M‑3); `None` = freie, nicht zugeordnete Kraft.
    pub einheit_id: Option<i64>,
    pub ist_adhoc: bool,
    /// Steht das Stamm-Fahrzeug außer Dienst? Live aus dem Stamm, damit die Oberfläche den Status
    /// sperren kann, ohne den Bestand zu lesen (dafür fehlt vielen das Recht); Ad-hoc nie.
    pub ausser_dienst: bool,
    pub funkrufname: String,
    pub kennzeichen: Option<String>,
    pub fahrzeugtyp: Option<String>,
    pub opta: Option<String>,
    pub traegerorganisation: Option<String>,
    pub status_id: Option<i64>,
    pub status_label: Option<String>,
    pub status_kategorie: Option<StatusKategorie>,
    pub status_farbe: Option<String>,
    /// Zeitpunkt des letzten Statuswechsels (UTC, LFH-609). `None` bei Dispositionen aus
    /// der Zeit vor dem Feld — ihr Wechselzeitpunkt ist unbekannt und wird nicht erfunden.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_seit: Option<String>,
    pub bemerkung: Option<String>,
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
    /// Hängt das Fahrzeug an einer Ortungs-Kennung des Einwurfs? Nur der Wahrheitswert; Kennung
    /// und Zugang verlassen den Server hier nicht (LLH-2091).
    pub ortung_gekoppelt: bool,
    pub tz_fachaufgabe: Option<String>,
    pub tz_organisation: Option<String>,
    /// BR‑1: aktuell bereitgestellter Bereitstellungsraum (NULL = in keinem BR).
    pub aktueller_br_id: Option<i64>,
    /// Soll-Besatzung (taktische Soll-Stärke) aus dem Stamm-Fahrzeug (LFH-9); `None` für
    /// Ad-hoc-Fahrzeuge oder unvollständig gepflegte Soll-Stärke. Das Ist berechnet das
    /// Frontend aus den Besatzungs-Positionen (orthogonal, keine Backend-Aggregation).
    pub soll_besatzung: Option<Staerke>,
    pub disponiert_at: String,
    pub disponiert_von: Option<i64>,
    /// Trägt der Stamm-Datensatz eine Demo-Marke (LFH-733, Spec `demo-daten`)? Live aus
    /// `demo_herkunft`, unabhängig von der Live-oder-Snapshot-Regel; Ad-hoc ist nie Demo.
    pub ist_demo: bool,
    /// Ende der Disposition (LLH-1079, Spec `kraefte-entlassung`); fehlt bei aktiven Fahrzeugen.
    /// Nur `GET …/vehicles?entlassene=1` liefert beendete Zeilen, und zwar nur entlassene.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub beendet_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub beendet_von: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<crate::entlassung::BeendetAls>)]
    pub beendet_als: Option<String>,
    /// Bis wann die Person, die entlassen hat, das Entlassen noch zurücknehmen kann (LLH-2325,
    /// Spec `kraefte-entlassung`): nur an einer entlassenen Zeile, deren Vorzustand der Server
    /// hält, und unabhängig davon, wer fragt. Ob „ich“ entlassen habe, liest die Oberfläche aus
    /// `beendet_von`. Fehlt sonst.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ruecknahme_bis: Option<String>,
}

/// Was ein Fahrzeug vor dem Entlassen trug (LLH-1722, Spec `kraefte-entlassung`, „Entlassung
/// eines Fahrzeugs zurücknehmen“; `openspec/changes/archive/2026-11-16-tfq6f4kb-loesende-aktionen/design.md` D5).
/// Kommt in der Antwort von `…/stand-down` und geht als Body an `…/stand-down/undo`
/// zurück. Status und „Status seit“ fehlen bewusst: das Entlassen lässt sie an der Zeile stehen.
/// Die Storno-Sperre fehlt ebenso: sie bleibt nach der Rücknahme stehen, statt einen Wert vom
/// Client zu übernehmen.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct EntlassungVorzustand {
    /// Zeitpunkt dieses Entlassens; Kennung, an der die Rücknahme es wiedererkennt.
    pub entlassen_at: String,
    #[serde(default)]
    pub einheit_id: Option<i64>,
    #[serde(default)]
    pub br_id: Option<i64>,
    /// Trug das Fahrzeug die Führungsstelle?
    #[serde(default)]
    pub fuehrungsstelle: bool,
    /// Besatzung (`einsatz_personal.id`).
    #[serde(default)]
    pub besatzung: Vec<i64>,
    /// Beladung (`einsatz_material.id`).
    #[serde(default)]
    pub beladung: Vec<i64>,
    /// Die Ortungs-Kopplung, die das Entlassen getrennt hat (LLH-2091). Die Rücknahme stellt sie
    /// nur her, wenn Zugang und Kennung noch frei und gültig sind; der Server prüft alles neu.
    #[serde(default)]
    pub ortung: Option<OrtungVorzustand>,
}

/// Die Kopplung eines Fahrzeugs an eine Ortungs-Kennung vor dem Entlassen (LLH-2091).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct OrtungVorzustand {
    /// Der lokale Einwurf-Zugang, mit `instanz_kopplung_id` der Zugang der gekoppelten Instanz.
    pub zugang_id: String,
    pub kennung: String,
    /// Gesetzt: die Kopplung hing an einer Kennung des Hubs (LLH-2119) oder eines direkt
    /// gekoppelten ELW (LLH-2144).
    #[serde(default)]
    pub instanz_kopplung_id: Option<i64>,
    /// Name des Fern-Zugangs für das ETB.
    #[serde(default)]
    pub zugang_name: Option<String>,
}

/// Höchstzahl je Liste im Vorzustand einer Rücknahme (`src/AGENTS.md`, „Eingabegrenzen“): mehr
/// Besatzung oder Beladung trägt kein Fahrzeug.
pub const RUECKNAHME_LISTE_MAX: usize = 200;

/// Antwort von `POST …/vehicles/{ef_id}/stand-down` (LLH-1722).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EntlassungAntwort {
    pub fahrzeug: EinsatzFahrzeugAnzeige,
    pub vorzustand: EntlassungVorzustand,
}

pub use crate::entlassung::RuecknahmeAusgelassen;

/// Antwort von `POST …/vehicles/{ef_id}/stand-down/undo` (LLH-1722).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EntlassungRuecknahmeAntwort {
    pub fahrzeug: EinsatzFahrzeugAnzeige,
    pub ausgelassen: Vec<RuecknahmeAusgelassen>,
}

/// System-ETB der Rücknahme (LLH-1722): nennt, was nicht zurückkam.
pub fn etb_text_entlassung_zurueckgenommen(
    funkrufname: &str,
    ausgelassen: &[RuecknahmeAusgelassen],
) -> String {
    format!(
        "Fahrzeug «{funkrufname}»: Entlassung zurückgenommen{}",
        crate::entlassung::ohne_text(ausgelassen)
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn etb_der_ruecknahme_nennt_was_fehlt() {
        assert_eq!(
            etb_text_entlassung_zurueckgenommen("83-1", &[]),
            "Fahrzeug «83-1»: Entlassung zurückgenommen"
        );
        assert_eq!(
            etb_text_entlassung_zurueckgenommen(
                "83-1",
                &[RuecknahmeAusgelassen {
                    bezeichnung: "Anna Müller".into(),
                    grund: "sitzt inzwischen auf einem anderen Fahrzeug".into(),
                }]
            ),
            "Fahrzeug «83-1»: Entlassung zurückgenommen, ohne Anna Müller \
             (sitzt inzwischen auf einem anderen Fahrzeug)"
        );
    }

    fn fahrzeug() -> Fahrzeug {
        Fahrzeug {
            id: 1,
            org_id: 1,
            funkrufname: "Florian 1".into(),
            fahrzeugtyp: Some("LF 20".into()),
            traegerorganisation: None,
            kennzeichen: None,
            opta: None,
            standort: None,
            fms_issi: None,
            sondersignal: true,
            tragenkapazitaet: None,
            staerke_fuehrer: Some(0),
            staerke_unterfuehrer: Some(1),
            staerke_mannschaft: Some(8),
            bemerkung: None,
            dienststatus: DIENSTSTATUS_IN_DIENST.into(),
            angelegt_at: "2026-05-26 10:00:00".into(),
            ist_demo: false,
        }
    }

    #[test]
    fn staerke_aufgeloest_wenn_vollstaendig() {
        let f = fahrzeug();
        let s = f.staerke().unwrap();
        assert_eq!(s.anzeige(), "0/1/8//9");
        assert_eq!(f.anzeige().staerke, Some(s));
    }

    #[test]
    fn staerke_none_wenn_unvollstaendig() {
        let mut f = fahrzeug();
        f.staerke_unterfuehrer = None;
        assert_eq!(f.staerke(), None);
        assert_eq!(f.anzeige().staerke, None);
    }

    #[test]
    fn kategorie_validierung() {
        assert!(ist_gueltige_kategorie("gebunden"));
        assert!(!ist_gueltige_kategorie("irgendwas"));
    }

    #[test]
    fn startliste_deckt_alle_kategorien_ab() {
        assert_eq!(STATUS_STARTLISTE.len(), 10);
        assert!(STATUS_STARTLISTE
            .iter()
            .all(|(_, k, _, _)| ist_gueltige_kategorie(k)));
    }
}

// ── System-ETB-Wortlaute ──────────────────────────────────────────────────────────
// Reine Textbausteine: Handler und Demo-Import rufen dieselbe Funktion, damit ein importierter
// Einsatz dieselben ETB-Texte trägt wie ein echter.

/// System-ETB beim Disponieren eines Fahrzeugs (Stamm oder Ad-hoc).
pub fn etb_text_disponiert(funkrufname: &str) -> String {
    format!("Fahrzeug «{}» disponiert", funkrufname)
}

/// System-ETB beim Koppeln eines Fahrzeugs an eine Ortungs-Kennung (LLH-2091).
pub fn etb_text_gekoppelt(funkrufname: &str, zugang_name: &str, kennung: &str) -> String {
    format!("Ortung gekoppelt: {funkrufname} ({zugang_name} / {kennung})")
}

/// System-ETB beim Trennen der Ortung (von Hand oder automatisch, LLH-2091).
pub fn etb_text_getrennt(funkrufname: &str) -> String {
    format!("Ortung getrennt: {funkrufname}")
}

/// System-ETB, wenn Personen einem Fahrzeug als Besatzung zugeordnet werden (LFH-9; Sammelweg
/// LLH-1073 D12, Wortlaut nach LLH-1100 D1): eine Person „Fahrzeug «X»: «A» als Besatzung
/// zugeordnet“, mehrere „Fahrzeug «X»: 3 Kräfte als Besatzung zugeordnet: A, B, C“.
pub fn etb_text_besatzung_zugeordnet(funkrufname: &str, personen: &[String]) -> String {
    match personen {
        [p] => format!("Fahrzeug «{funkrufname}»: «{p}» als Besatzung zugeordnet"),
        alle => format!(
            "Fahrzeug «{funkrufname}»: {} Kräfte als Besatzung zugeordnet: {}",
            alle.len(),
            alle.join(", ")
        ),
    }
}

/// System-ETB beim Statuswechsel (FMS) eines disponierten Fahrzeugs. Ein fehlendes
/// Status-Label steht als «—».
pub fn etb_text_status_wechsel(funkrufname: &str, alt: Option<&str>, neu: Option<&str>) -> String {
    format!(
        "Fahrzeug «{}»: Status «{}» → «{}»",
        funkrufname,
        alt.unwrap_or("—"),
        neu.unwrap_or("—")
    )
}

/// Beleg eines Statuswechsels für „Rückgängig“ (LLH-1781, Spec `fahrzeugstatus-quittung`,
/// Change `eon26eat-status-und-bedienung`, design.md D8). Kommt in der Antwort des Status-PATCH,
/// wenn der Status sich geändert hat, und geht als Body an `…/status/undo` zurück. Er
/// trägt nur Prüfwerte: Was wiederhergestellt wird, liest der Server aus der eigenen Zeile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct StatusRuecknahmeBeleg {
    /// Status vor dem Wechsel, nur für die Quittung („S2 → S3“); die Rücknahme nimmt den Wert,
    /// den der Server beim Wechsel festgehalten hat.
    #[serde(default)]
    pub vorher_status_id: Option<i64>,
    /// Der gesetzte Status; die Rücknahme gelingt nur, solange er noch steht.
    pub status_id: i64,
    /// „Status seit“ des Wechsels; Kennung, an der die Rücknahme ihn wiedererkennt.
    pub status_seit: String,
}

/// Antwort des Status-PATCH (`PATCH …/vehicles/{ef_id}`): das Fahrzeug wie bisher, dazu der
/// Beleg für die Rücknahme, wenn der Status gewechselt hat (LLH-1781).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct FahrzeugPatchAntwort {
    #[serde(flatten)]
    pub fahrzeug: EinsatzFahrzeugAnzeige,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_ruecknahme: Option<StatusRuecknahmeBeleg>,
}

/// System-ETB der Rücknahme eines Statuswechsels (LLH-1781).
pub fn etb_text_statuswechsel_zurueckgenommen(
    funkrufname: &str,
    alt: Option<&str>,
    neu: Option<&str>,
) -> String {
    format!(
        "Fahrzeug «{}»: Statuswechsel «{}» → «{}» zurückgenommen",
        funkrufname,
        alt.unwrap_or("—"),
        neu.unwrap_or("—")
    )
}

/// System-ETB, wenn mehrere Fahrzeuge einer Einheit in einem Schritt denselben Status bekommen
/// (LLH-2693): ein Eintrag statt einem je Fahrzeug, mit jedem Funkrufnamen und seinem Status
/// davor, damit die Suche jedes Fahrzeug findet.
pub fn etb_text_status_sammel(
    einheit: &str,
    neu: Option<&str>,
    fahrzeuge: &[(&str, Option<&str>)],
) -> String {
    let liste = fahrzeuge
        .iter()
        .map(|(name, alt)| format!("«{name}» (vorher «{}»)", alt.unwrap_or("—")))
        .collect::<Vec<_>>()
        .join(", ");
    format!(
        "Einheit «{einheit}»: Status «{}» für {liste}",
        neu.unwrap_or("—")
    )
}

/// System-ETB der Sammel-Rücknahme (LLH-2693): je Fahrzeug der zurückgenommene Wechsel.
pub fn etb_text_status_sammel_zurueckgenommen(
    einheit: &str,
    fahrzeuge: &[(&str, Option<&str>, Option<&str>)],
) -> String {
    let liste = fahrzeuge
        .iter()
        .map(|(name, alt, neu)| {
            format!(
                "«{name}» («{}» → «{}»)",
                alt.unwrap_or("—"),
                neu.unwrap_or("—")
            )
        })
        .collect::<Vec<_>>()
        .join(", ");
    format!("Einheit «{einheit}»: Statuswechsel zurückgenommen für {liste}")
}

/// System-ETB beim erneuten Disponieren eines entlassenen oder stornierten Fahrzeugs (LLH-1079,
/// design.md D7).
pub fn etb_text_erneut_disponiert(funkrufname: &str) -> String {
    format!("Fahrzeug «{funkrufname}» erneut disponiert")
}

/// System-ETB beim Entlassen (LLH-1079, design.md D4): der Name der Einheit steht nur hier, die
/// Zeile behält keinen eingefrorenen Einheitsbezug. Hatte das Fahrzeug Material geladen, nennt
/// der Eintrag die Zahl der Posten, die ohne Ort zurückbleiben (LLH-1224, design.md D13); einen
/// eigenen Eintrag je Posten gibt es nicht.
pub fn etb_text_entlassen(funkrufname: &str, einheit: Option<&str>, beladung: usize) -> String {
    let text = match einheit {
        Some(e) => format!("Fahrzeug «{funkrufname}» (Einheit «{e}») aus dem Einsatz entlassen"),
        None => format!("Fahrzeug «{funkrufname}» aus dem Einsatz entlassen"),
    };
    if beladung == 0 {
        text
    } else {
        format!("{text}; Beladung ohne Ort: {beladung} Posten")
    }
}

/// System-ETB beim Stornieren einer Fehldisposition (LLH-1079, design.md D3).
pub fn etb_text_storniert(funkrufname: &str) -> String {
    format!("Fahrzeug «{funkrufname}» storniert (Fehldisposition)")
}

/// System-ETB beim Ändern der Angaben eines Ad-hoc-Fahrzeugs (LLH-1073, design.md D1): EIN
/// Eintrag, der jede geänderte Angabe mit altem und neuem Wert nennt (`(Angabe, alt, neu)`, leer
/// als „—“). Vorn steht der bisherige Funkrufname, damit die Volltextsuche den alten Namen
/// findet. Ändert sich nichts, gibt es keinen Text.
pub fn etb_text_angaben_geaendert(
    funkrufname_vorher: &str,
    angaben: &[(&str, Option<&str>, Option<&str>)],
) -> Option<String> {
    let teile: Vec<String> = angaben
        .iter()
        .filter(|(_, alt, neu)| alt != neu)
        .map(|(angabe, alt, neu)| {
            format!(
                "{angabe} «{}» → «{}»",
                alt.unwrap_or("—"),
                neu.unwrap_or("—")
            )
        })
        .collect();
    (!teile.is_empty()).then(|| format!("Fahrzeug «{funkrufname_vorher}»: {}", teile.join(", ")))
}

/// [`etb_text_angaben_geaendert`] für Vor- und Nachzustand einer Disposition: Funkrufname, Typ,
/// Kennzeichen, Träger, OPTA in dieser Folge.
pub fn etb_text_angaben(
    vorher: &EinsatzFahrzeugAnzeige,
    nachher: &EinsatzFahrzeugAnzeige,
) -> Option<String> {
    etb_text_angaben_geaendert(
        &vorher.funkrufname,
        &[
            (
                "Funkrufname",
                Some(&vorher.funkrufname),
                Some(&nachher.funkrufname),
            ),
            (
                "Typ",
                vorher.fahrzeugtyp.as_deref(),
                nachher.fahrzeugtyp.as_deref(),
            ),
            (
                "Kennzeichen",
                vorher.kennzeichen.as_deref(),
                nachher.kennzeichen.as_deref(),
            ),
            (
                "Träger",
                vorher.traegerorganisation.as_deref(),
                nachher.traegerorganisation.as_deref(),
            ),
            ("OPTA", vorher.opta.as_deref(), nachher.opta.as_deref()),
        ],
    )
}

#[cfg(test)]
mod etb_text_tests {
    use super::*;

    #[test]
    fn angaben_geaendert_nennt_jede_angabe_mit_alt_und_neu() {
        assert_eq!(
            etb_text_angaben_geaendert(
                "Florian Nachbarstdt 44/1",
                &[
                    (
                        "Funkrufname",
                        Some("Florian Nachbarstdt 44/1"),
                        Some("Florian Nachbarstadt 44/1")
                    ),
                    ("Typ", None, Some("HLF 20")),
                    ("Kennzeichen", Some("NB 1"), Some("NB 1")),
                    ("Träger", Some("THW"), None),
                ],
            )
            .as_deref(),
            Some(
                "Fahrzeug «Florian Nachbarstdt 44/1»: Funkrufname «Florian Nachbarstdt 44/1» → \
                 «Florian Nachbarstadt 44/1», Typ «—» → «HLF 20», Träger «THW» → «—»"
            )
        );
        assert_eq!(
            etb_text_angaben_geaendert(
                "F",
                &[("Typ", Some("LF"), Some("LF")), ("OPTA", None, None)]
            ),
            None
        );
    }

    #[test]
    fn entlassen_storniert_erneut() {
        assert_eq!(
            etb_text_entlassen("Florian 1", Some("1. Zug"), 0),
            "Fahrzeug «Florian 1» (Einheit «1. Zug») aus dem Einsatz entlassen"
        );
        assert_eq!(
            etb_text_entlassen("Florian 1", None, 0),
            "Fahrzeug «Florian 1» aus dem Einsatz entlassen"
        );
        assert_eq!(
            etb_text_entlassen("Florian 1", None, 1),
            "Fahrzeug «Florian 1» aus dem Einsatz entlassen; Beladung ohne Ort: 1 Posten"
        );
        assert_eq!(
            etb_text_entlassen("Florian 1", Some("1. Zug"), 3),
            "Fahrzeug «Florian 1» (Einheit «1. Zug») aus dem Einsatz entlassen; \
             Beladung ohne Ort: 3 Posten"
        );
        assert_eq!(
            etb_text_storniert("Florian 1"),
            "Fahrzeug «Florian 1» storniert (Fehldisposition)"
        );
        assert_eq!(
            etb_text_erneut_disponiert("Florian 1"),
            "Fahrzeug «Florian 1» erneut disponiert"
        );
    }

    #[test]
    fn disponiert_und_status_wechsel() {
        assert_eq!(
            etb_text_disponiert("Florian 1/46-1"),
            "Fahrzeug «Florian 1/46-1» disponiert"
        );
        assert_eq!(
            etb_text_status_wechsel(
                "Florian 1/46-1",
                Some("2 – frei auf Wache"),
                Some("3 – Einsatz übernommen")
            ),
            "Fahrzeug «Florian 1/46-1»: Status «2 – frei auf Wache» → «3 – Einsatz übernommen»"
        );
        assert_eq!(
            etb_text_status_wechsel("Florian 1/46-1", None, Some("4")),
            "Fahrzeug «Florian 1/46-1»: Status «—» → «4»"
        );
        assert_eq!(
            etb_text_status_wechsel("F", Some("4"), None),
            "Fahrzeug «F»: Status «4» → «—»"
        );
    }

    #[test]
    fn status_sammel_nennt_jedes_fahrzeug() {
        assert_eq!(
            etb_text_status_sammel(
                "Sanitätszug",
                Some("3"),
                &[("RTW 1", Some("2")), ("KTW 2", None)]
            ),
            "Einheit «Sanitätszug»: Status «3» für «RTW 1» (vorher «2»), «KTW 2» (vorher «—»)"
        );
        assert_eq!(
            etb_text_status_sammel_zurueckgenommen(
                "Sanitätszug",
                &[("RTW 1", Some("3"), Some("2")), ("KTW 2", Some("3"), None)]
            ),
            "Einheit «Sanitätszug»: Statuswechsel zurückgenommen für «RTW 1» («3» → «2»), \
             «KTW 2» («3» → «—»)"
        );
    }
}
