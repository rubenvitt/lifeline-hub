//! Das Szenario „ÜBUNG – Starkregen Musterstadt“ als reine Daten (LFH-690), dazu die Bausteine,
//! aus denen jedes Demo-Szenario besteht ([`Szenario`], LLH-1576). Das zweite Szenario liegt in
//! [`super::szenario_stadtfest`].
//!
//! Diese Datei ist die **einzige Quelle** für Zahlen und Inhalte der Starkregen-Lage; der Bericht
//! leitet sich daraus ab. Logik enthält sie nur für den Katalogbedarf.
//!
//! Jeder Eintrag trägt einen stabilen **Schlüssel** (`&'static str`), über den das Drehbuch die
//! Stammdaten referenziert und [`super::stammdaten::StammdatenErgebnis`] die IDs liefert.
//!
//! Alle Namen sind erkennbar fiktiv und an „Musterstadt“ gebunden: keine reale
//! Trägerorganisation, keine echte Funkrufnamen-Vorsilbe, keine Kennzeichen, keine
//! Telefonnummern. Über die festen fachlichen Kennungen (`DEMO-P-001` …, „Musterstadt …“)
//! gleicht der Import mit vorhandenen Stammdaten ab.

use super::DemoLage;
use crate::betreuung::{BetreuungsstelleArt, Erhebung};
use crate::einsatzabschnitt::AbschnittLagezustand;
use crate::error::AppError;
use crate::gefahr::Warnstufe;
use crate::katalog::StatusKategorie;
use crate::material::MaterialStatus;
use crate::person::anlass_repo::PersonAnlass;
use crate::person::{
    EntlassenAn, GegenRat, Sichtungskategorie, TransportDurch, Unterschrift, VerbleibArt,
    VerbleibStatus,
};
use crate::staerke::StaerkePosition;
use crate::uhs::{PlatzTyp, UhsTyp};

/// Stamm-Fahrzeug des Szenarios. Kennung für den Abgleich ist der Funkrufname.
#[derive(Debug, Clone, Copy)]
pub struct FahrzeugVorlage {
    pub schluessel: &'static str,
    pub funkrufname: &'static str,
    /// Freitext wie im Stamm (Combobox, kein Katalog; `migrations/0007_fahrzeug.sql`).
    pub fahrzeugtyp: &'static str,
    pub sondersignal: bool,
    pub tragenkapazitaet: Option<i64>,
    /// Sollbesatzung (Führer, Unterführer, Mannschaft).
    pub staerke: Option<(u16, u16, u16)>,
}

/// Stamm-Personal des Szenarios. Kennung für den Abgleich ist die Personalnummer, nie der Name.
#[derive(Debug, Clone, Copy)]
pub struct PersonalVorlage {
    pub schluessel: &'static str,
    pub name: &'static str,
    pub personalnummer: &'static str,
    /// Wert aus dem CHECK von `personal.staerke_position`.
    pub staerke_position: &'static str,
    /// Labels aus dem Qualifikations-Katalog der Organisation.
    pub qualifikationen: &'static [&'static str],
}

/// Stamm-Material des Szenarios. Kennung für den Abgleich ist die Bestandsnummer.
#[derive(Debug, Clone, Copy)]
pub struct MaterialVorlage {
    pub schluessel: &'static str,
    pub bezeichnung: &'static str,
    /// Freitext wie im Stamm (Combobox, kein Katalog; `migrations/0018_material.sql`).
    pub kategorie: &'static str,
    pub bestandsnummer: &'static str,
    /// Gerät oder Verbrauchsgut (LLH-1224, design.md D19); die Demo-Materialien sind Geräte.
    pub art: crate::material::MaterialArt,
}

/// Standort aller Demo-Fahrzeuge und -Materialien.
pub const STANDORT: &str = "Wache Musterstadt-Mitte";

/// Bemerkung an jeder angelegten Stammdatenzeile, damit sie auch außerhalb der Verwaltung als
/// Demo erkennbar ist.
pub const BEMERKUNG: &str = "Demo-Daten (Übung Starkregen Musterstadt)";

pub const FAHRZEUGE: [FahrzeugVorlage; 8] = [
    FahrzeugVorlage {
        schluessel: "elw",
        funkrufname: "Musterstadt 11-1",
        fahrzeugtyp: "ELW 1",
        sondersignal: true,
        tragenkapazitaet: None,
        staerke: Some((0, 1, 2)),
    },
    FahrzeugVorlage {
        schluessel: "rtw1",
        funkrufname: "Musterstadt 83-1",
        fahrzeugtyp: "RTW",
        sondersignal: true,
        tragenkapazitaet: Some(1),
        staerke: Some((0, 0, 2)),
    },
    FahrzeugVorlage {
        schluessel: "rtw2",
        funkrufname: "Musterstadt 83-2",
        fahrzeugtyp: "RTW",
        sondersignal: true,
        tragenkapazitaet: Some(1),
        staerke: Some((0, 0, 2)),
    },
    FahrzeugVorlage {
        schluessel: "ktw1",
        funkrufname: "Musterstadt 85-1",
        fahrzeugtyp: "KTW",
        sondersignal: false,
        tragenkapazitaet: Some(1),
        staerke: Some((0, 0, 2)),
    },
    FahrzeugVorlage {
        schluessel: "ktw2",
        funkrufname: "Musterstadt 85-2",
        fahrzeugtyp: "KTW",
        sondersignal: false,
        tragenkapazitaet: Some(1),
        staerke: Some((0, 0, 2)),
    },
    FahrzeugVorlage {
        schluessel: "gwsan",
        funkrufname: "Musterstadt 64-1",
        fahrzeugtyp: "GW-San",
        sondersignal: true,
        tragenkapazitaet: Some(4),
        staerke: Some((0, 1, 5)),
    },
    FahrzeugVorlage {
        schluessel: "mtw",
        funkrufname: "Musterstadt 19-1",
        fahrzeugtyp: "MTW",
        sondersignal: false,
        tragenkapazitaet: None,
        staerke: Some((0, 1, 7)),
    },
    FahrzeugVorlage {
        schluessel: "lkw",
        funkrufname: "Musterstadt 93-1",
        fahrzeugtyp: "LKW Logistik",
        sondersignal: false,
        tragenkapazitaet: None,
        staerke: Some((0, 0, 2)),
    },
];

pub const PERSONAL: [PersonalVorlage; 19] = [
    PersonalVorlage {
        schluessel: "zugfuehrer",
        name: "Max Mustermann",
        personalnummer: "DEMO-P-001",
        staerke_position: "fuehrer",
        qualifikationen: &["Zugführer", "Sprechfunker"],
    },
    PersonalVorlage {
        schluessel: "gruppenfuehrer_san",
        name: "Lena Beispiel",
        personalnummer: "DEMO-P-002",
        staerke_position: "unterfuehrer",
        qualifikationen: &["Gruppenführer", "Notfallsanitäter"],
    },
    PersonalVorlage {
        schluessel: "gruppenfuehrer_bt",
        name: "Jonas Beispiel",
        personalnummer: "DEMO-P-003",
        staerke_position: "unterfuehrer",
        qualifikationen: &["Gruppenführer", "Rettungssanitäter"],
    },
    PersonalVorlage {
        schluessel: "notarzt",
        name: "Anna Probe",
        personalnummer: "DEMO-P-004",
        staerke_position: "mannschaft",
        qualifikationen: &["Notarzt"],
    },
    PersonalVorlage {
        schluessel: "notsan1",
        name: "Paul Probe",
        personalnummer: "DEMO-P-005",
        staerke_position: "mannschaft",
        qualifikationen: &["Notfallsanitäter"],
    },
    PersonalVorlage {
        schluessel: "rettsan1",
        name: "Sophie Vorlage",
        personalnummer: "DEMO-P-006",
        staerke_position: "mannschaft",
        qualifikationen: &["Rettungssanitäter", "Maschinist"],
    },
    PersonalVorlage {
        schluessel: "rettsan2",
        name: "Felix Vorlage",
        personalnummer: "DEMO-P-007",
        staerke_position: "mannschaft",
        qualifikationen: &["Rettungssanitäter"],
    },
    PersonalVorlage {
        schluessel: "truppfuehrer",
        name: "Marie Exempel",
        personalnummer: "DEMO-P-008",
        staerke_position: "unterfuehrer",
        qualifikationen: &["Truppführer", "Sanitäter"],
    },
    PersonalVorlage {
        schluessel: "san1",
        name: "Clara Muster",
        personalnummer: "DEMO-P-009",
        staerke_position: "mannschaft",
        qualifikationen: &["Sanitäter"],
    },
    PersonalVorlage {
        schluessel: "san2",
        name: "Leon Muster",
        personalnummer: "DEMO-P-010",
        staerke_position: "mannschaft",
        qualifikationen: &["Sanitäter", "Maschinist"],
    },
    PersonalVorlage {
        schluessel: "san3",
        name: "Tim Exempel",
        personalnummer: "DEMO-P-011",
        staerke_position: "mannschaft",
        qualifikationen: &["Sanitäter"],
    },
    PersonalVorlage {
        schluessel: "funker",
        name: "Nora Platzhalter",
        personalnummer: "DEMO-P-012",
        staerke_position: "mannschaft",
        qualifikationen: &["Sprechfunker"],
    },
    // Rettungshundegruppe (LLH-2533, Konzept LLH-2300 A): ein Team ist ein Hundeführer mit der
    // Qualifikation seiner Sparte; der Hund zählt nicht in die Stärke.
    PersonalVorlage {
        schluessel: "rh_gf",
        name: "Ida Muster",
        personalnummer: "DEMO-P-013",
        staerke_position: "unterfuehrer",
        qualifikationen: &["Gruppenführer", "Rettungshundeführer Fläche"],
    },
    PersonalVorlage {
        schluessel: "rh_hf1",
        name: "Ben Beispiel",
        personalnummer: "DEMO-P-014",
        staerke_position: "mannschaft",
        qualifikationen: &["Rettungshundeführer Fläche"],
    },
    PersonalVorlage {
        schluessel: "rh_helfer1",
        name: "Jana Probe",
        personalnummer: "DEMO-P-015",
        staerke_position: "mannschaft",
        qualifikationen: &["Sprechfunker"],
    },
    PersonalVorlage {
        schluessel: "rh_hf2",
        name: "Lea Vorlage",
        personalnummer: "DEMO-P-016",
        staerke_position: "mannschaft",
        qualifikationen: &["Rettungshundeführer Fläche", "Sanitäter"],
    },
    PersonalVorlage {
        schluessel: "rh_helfer2",
        name: "Finn Exempel",
        personalnummer: "DEMO-P-017",
        staerke_position: "mannschaft",
        qualifikationen: &["Sprechfunker"],
    },
    PersonalVorlage {
        schluessel: "rh_hf3",
        name: "Tom Platzhalter",
        personalnummer: "DEMO-P-018",
        staerke_position: "mannschaft",
        qualifikationen: &["Rettungshundeführer Mantrailing"],
    },
    PersonalVorlage {
        schluessel: "rh_helfer3",
        name: "Eva Muster",
        personalnummer: "DEMO-P-019",
        staerke_position: "mannschaft",
        qualifikationen: &["Sanitäter"],
    },
];

pub const MATERIAL: [MaterialVorlage; 4] = [
    MaterialVorlage {
        schluessel: "stromerzeuger",
        bezeichnung: "Stromerzeuger 8 kVA",
        kategorie: "Technik",
        bestandsnummer: "DEMO-M-001",
        art: crate::material::MaterialArt::Geraet,
    },
    MaterialVorlage {
        schluessel: "beleuchtung",
        bezeichnung: "Beleuchtungssatz",
        kategorie: "Technik",
        bestandsnummer: "DEMO-M-002",
        art: crate::material::MaterialArt::Geraet,
    },
    MaterialVorlage {
        schluessel: "feldbetten",
        bezeichnung: "Feldbettensatz (20 Stück)",
        kategorie: "Betreuung",
        bestandsnummer: "DEMO-M-003",
        art: crate::material::MaterialArt::Geraet,
    },
    MaterialVorlage {
        schluessel: "sanrucksack",
        bezeichnung: "Sanitätsrucksack",
        kategorie: "Sanität",
        bestandsnummer: "DEMO-M-004",
        art: crate::material::MaterialArt::Geraet,
    },
];

/// Eine Person der Stammbesetzung einer Demo-Vorlage: Schlüssel aus [`PERSONAL`], optional ein
/// Fahrzeug-Schlüssel derselben Vorlage und eine Position.
#[derive(Debug, Clone, Copy)]
pub struct VorlagePerson {
    pub personal: &'static str,
    pub fahrzeug: Option<&'static str>,
    pub position: Option<StaerkePosition>,
}

/// Stehende Einheit des Szenarios im Katalog der Einheiten-Vorlagen (LLH-1042). Kennung für den
/// Abgleich ist der Name unter den aktiven Vorlagen. `ueber` ist der Schlüssel einer früher in
/// der Liste stehenden Vorlage; `typ` ein Label aus dem Einheitstyp-Katalog.
#[derive(Debug, Clone, Copy)]
pub struct EinheitVorlageStamm {
    pub schluessel: &'static str,
    pub name: &'static str,
    pub typ: &'static str,
    pub ueber: Option<&'static str>,
    pub tz_fachaufgabe: Option<&'static str>,
    pub tz_organisation: Option<&'static str>,
    /// Schlüssel aus [`FAHRZEUGE`], in Anzeigereihenfolge.
    pub fahrzeuge: &'static [&'static str],
    pub personal: &'static [VorlagePerson],
    /// Qualifikationssoll als (Label, Anzahl) (LLH-1553); leer = keins.
    pub quali_soll: &'static [(&'static str, i64)],
    pub sortier: i64,
}

const fn vp(
    personal: &'static str,
    fahrzeug: Option<&'static str>,
    position: Option<StaerkePosition>,
) -> VorlagePerson {
    VorlagePerson {
        personal,
        fahrzeug,
        position,
    }
}

/// Schichtmodell des Szenarios (LLH-1122): zwölf Stunden mit Wechsel um 06:00 und 18:00 und
/// 4 h Mindestdauer, wie bei Hochwasserlagen üblich. Kennung ist die Bezeichnung.
pub const SCHICHTMODELL_BEZEICHNUNG: &str = "12-h-Schicht Hochwasser";

/// Die Werte des Szenario-Modells; ein Fehler hier ist ein Tippfehler im Drehbuch (`Internal`).
pub fn schichtmodell() -> Result<crate::schichtmodell::Werte, AppError> {
    let zeit = |s: &str| {
        crate::uhrzeit::Uhrzeit::parse("wechselzeiten", s)
            .map_err(|_| AppError::Internal(format!("Demo-Szenario: Uhrzeit {s:?}")))
    };
    Ok(crate::schichtmodell::Werte {
        bezeichnung: SCHICHTMODELL_BEZEICHNUNG.into(),
        regel: crate::schichtmodell::Regel::Wechselzeiten {
            zeiten: vec![zeit("06:00")?, zeit("18:00")?],
            mindestdauer_minuten: 240,
        },
        vorwarnung_minuten: crate::schichtmodell::VORWARNUNG_VORGABE_MINUTEN,
        planungsvorlauf_minuten: crate::schichtmodell::PLANUNGSVORLAUF_VORGABE_MINUTEN,
    })
}

/// Der Sanitätszug mit seiner Rettungsstaffel, so wie das Drehbuch sie im Einsatz bildet
/// (Spec `demo-daten`, „Demo-Vorlage mit Untereinheit“). Eltern stehen vor ihren Kindern.
pub const EINHEITEN_VORLAGEN: [EinheitVorlageStamm; 6] = [
    EinheitVorlageStamm {
        schluessel: "san_zug",
        name: "Sanitätszug Musterstadt",
        typ: "Zug",
        ueber: None,
        tz_fachaufgabe: Some("rettungswesen"),
        tz_organisation: Some("hilfsorganisation"),
        fahrzeuge: &["elw"],
        personal: &[
            vp("zugfuehrer", Some("elw"), Some(StaerkePosition::Fuehrer)),
            vp("funker", Some("elw"), None),
        ],
        quali_soll: &[],
        sortier: 10,
    },
    EinheitVorlageStamm {
        schluessel: "rettungsstaffel",
        name: "Rettungsstaffel",
        typ: "Staffel",
        ueber: Some("san_zug"),
        tz_fachaufgabe: Some("rettungswesen"),
        tz_organisation: Some("hilfsorganisation"),
        fahrzeuge: &["rtw1", "rtw2"],
        personal: &[
            vp("notarzt", Some("rtw1"), None),
            vp("notsan1", Some("rtw1"), None),
            vp("rettsan1", Some("rtw2"), None),
            vp("rettsan2", Some("rtw2"), None),
        ],
        quali_soll: &[("Notfallsanitäter", 1), ("Rettungssanitäter", 2)],
        sortier: 20,
    },
    // LLH-2533: Rettungshundegruppe mit drei Trupps. Typ „Trupp“ (nicht „Rettungshundetrupp“),
    // damit das Zeichen die Größe trägt (`groesseAusLabel`); die Sparte steht im Namen.
    EinheitVorlageStamm {
        schluessel: "rh_gruppe",
        name: "Rettungshundegruppe",
        typ: "Gruppe",
        ueber: None,
        tz_fachaufgabe: Some("rettungshunde"),
        tz_organisation: Some("hilfsorganisation"),
        fahrzeuge: &[],
        personal: &[vp("rh_gf", None, Some(StaerkePosition::Unterfuehrer))],
        quali_soll: &[("Gruppenführer", 1)],
        sortier: 30,
    },
    EinheitVorlageStamm {
        schluessel: "rh_flaeche1",
        name: "RH-Trupp Fläche 1",
        typ: "Trupp",
        ueber: Some("rh_gruppe"),
        tz_fachaufgabe: Some("rettungshunde"),
        tz_organisation: Some("hilfsorganisation"),
        fahrzeuge: &[],
        personal: &[vp("rh_hf1", None, None), vp("rh_helfer1", None, None)],
        quali_soll: &[("Rettungshundeführer Fläche", 1)],
        sortier: 31,
    },
    EinheitVorlageStamm {
        schluessel: "rh_flaeche2",
        name: "RH-Trupp Fläche 2",
        typ: "Trupp",
        ueber: Some("rh_gruppe"),
        tz_fachaufgabe: Some("rettungshunde"),
        tz_organisation: Some("hilfsorganisation"),
        fahrzeuge: &[],
        personal: &[vp("rh_hf2", None, None), vp("rh_helfer2", None, None)],
        quali_soll: &[("Rettungshundeführer Fläche", 1)],
        sortier: 32,
    },
    EinheitVorlageStamm {
        schluessel: "rh_mantrailing",
        name: "RH-Trupp Mantrailing",
        typ: "Trupp",
        ueber: Some("rh_gruppe"),
        tz_fachaufgabe: Some("rettungshunde"),
        tz_organisation: Some("hilfsorganisation"),
        fahrzeuge: &[],
        personal: &[vp("rh_hf3", None, None), vp("rh_helfer3", None, None)],
        quali_soll: &[("Rettungshundeführer Mantrailing", 1)],
        sortier: 33,
    },
];

/// Qualifikationen, die die Starkregen-Lage mitbringt (LLH-2533, ADR-0174): die Sparten der
/// Rettungshundeführer, verkettet auf „Rettungshundeführer“. Der Eintrag, den eine Sparte
/// einschließt, steht vor ihr.
pub const QUALIFIKATIONEN: [QualifikationVorlage; 5] = [
    QualifikationVorlage {
        label: "Rettungshundeführer",
        schliesst_ein: None,
    },
    QualifikationVorlage {
        label: "Rettungshundeführer Fläche",
        schliesst_ein: Some("Rettungshundeführer"),
    },
    QualifikationVorlage {
        label: "Rettungshundeführer Trümmer",
        schliesst_ein: Some("Rettungshundeführer"),
    },
    QualifikationVorlage {
        label: "Rettungshundeführer Mantrailing",
        schliesst_ein: Some("Rettungshundeführer"),
    },
    QualifikationVorlage {
        label: "Rettungshundeführer Wasser",
        schliesst_ein: Some("Rettungshundeführer"),
    },
];

/// Status ohne FMS-Anker, die die Starkregen-Lage für Einheiten ohne Fahrzeug mitbringt
/// (LLH-2533, Konzept LLH-2300 Z1): Such- und Ruhephasen eines Rettungshundetrupps, jeweils mit
/// „seit“. Keine eigene Grenze.
pub const EINHEITENSTATUS: [EinheitenstatusVorlage; 2] = [
    EinheitenstatusVorlage {
        label: STATUS_SUCHE,
        kategorie: StatusKategorie::Gebunden,
    },
    EinheitenstatusVorlage {
        label: STATUS_PAUSE,
        kategorie: StatusKategorie::NichtVerfuegbar,
    },
];

/// Einheitenstatus „Suche“ (LLH-2533).
pub const STATUS_SUCHE: &str = "Suche";
/// Einheitenstatus „Pause“ (LLH-2533).
pub const STATUS_PAUSE: &str = "Pause";

/// Qualifikation, die eine Lage mitbringt, wenn sie der Organisation fehlt (LLH-2533, ADR-0174).
/// Kennung ist das Label; `schliesst_ein` ist das Label einer Qualifikation, die die Lage ebenfalls
/// mitbringt oder die die Organisation hat.
#[derive(Debug, Clone, Copy)]
pub struct QualifikationVorlage {
    pub label: &'static str,
    pub schliesst_ein: Option<&'static str>,
}

/// Eigener Zeichenbegriff der Organisation, den eine Lage mitbringt, wenn ihr das Kürzel fehlt
/// (LLH-2579). Kennung ist das Kürzel (ohne Groß/klein, wie der eindeutige Index).
#[derive(Debug, Clone, Copy)]
pub struct ZeichenBegriffVorlage {
    pub kuerzel: &'static str,
    pub name: &'static str,
    pub suchwoerter: &'static [&'static str],
    /// Kanonische Serialisierung des Zeichens (`serializeAnySpec`), wie ein freies Zeichen sie
    /// speichert.
    pub zeichen_spec: &'static str,
}

/// Der Gerätewagen Sanität, den beide Übungslagen als eigenen Begriff mitbringen (LLH-2579): das
/// Zeichen des Rettungswagens, das Kürzel kennt der feste Katalog nicht.
pub const ZEICHEN_BEGRIFFE: [ZeichenBegriffVorlage; 1] = [ZeichenBegriffVorlage {
    kuerzel: "GW-San",
    name: "Gerätewagen Sanität",
    suchwoerter: &["Sanitätsdienst", "Gerätewagen"],
    zeichen_spec: r#"{"v":1,"spec":{"bodyMarks":["medical-service"],"bodyVariant":"plain-wheel-pair","kind":"vehicle-land","organization":"hilfsorganisation"}}"#,
}];

/// Status einer Einheit ohne Fahrzeug (Fahrzeugstatus-Katalog, ohne FMS-Anker), den eine Lage
/// mitbringt, wenn er der Organisation fehlt (LLH-2533, ADR-0174). Kennung ist das Label.
#[derive(Debug, Clone, Copy)]
pub struct EinheitenstatusVorlage {
    pub label: &'static str,
    pub kategorie: StatusKategorie,
}

/// Ein Katalogeintrag, den das Szenario braucht. Aufgelöst wird er über
/// [`super::katalog::aufloesen_tx`], nur gegen aktive Einträge der eigenen Organisation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Katalogeintrag {
    /// Qualifikation über ihr Label.
    Qualifikation(&'static str),
    /// Einheitstyp über sein Label.
    Einheitstyp(&'static str),
    /// Fahrzeugstatus über den FMS-Anker (0–9), der stabil ist, anders als das Label.
    FahrzeugstatusFms(i64),
    /// Erster aktiver Fahrzeugstatus der Kategorie.
    FahrzeugstatusKategorie(StatusKategorie),
    /// Fahrzeugstatus über sein Label: ein Status ohne FMS-Anker, etwa „Suche“ (LLH-2533).
    FahrzeugstatusLabel(&'static str),
    /// Personalstatus über sein Label.
    Personalstatus(&'static str),
    /// Erster aktiver Personalstatus der Kategorie.
    PersonalstatusKategorie(StatusKategorie),
}

/// Schichtmodell eines Szenarios (LLH-1122): Kennung ist die Bezeichnung, die Werte liefert
/// eine Funktion (die Uhrzeiten werden geparst).
#[derive(Debug, Clone, Copy)]
pub struct SchichtmodellVorlage {
    pub bezeichnung: &'static str,
    pub werte: fn() -> Result<crate::schichtmodell::Werte, AppError>,
}

/// Einsatzort eines Szenarios, `punkt` als `(Länge, Breite)` wie alle Szenario-Punkte.
#[derive(Debug, Clone, Copy)]
pub struct EinsatzortVorlage {
    pub adresse: &'static str,
    pub punkt: Punkt,
}

/// Ein Demo-Szenario als Wert (LLH-1576, design.md D3): alles, was Import, Stammdaten-Anlage und
/// Katalogbedarf über eine Lage wissen müssen.
#[derive(Debug, Clone, Copy)]
pub struct Szenario {
    pub lage: DemoLage,
    /// Bezeichnung des Demo-Einsatzes; beginnt nach der Spec mit „ÜBUNG – “.
    pub einsatz_bezeichnung: &'static str,
    /// Stichwort als Freitext; der Import legt keinen Katalogvorschlag an.
    pub einsatz_stichwort: &'static str,
    /// Einsatzbeginn in Minuten vor dem Importzeitpunkt; kein Drehbuch-Schritt liegt davor.
    pub beginn_vor_min: i64,
    /// Standort aller angelegten Fahrzeuge und Materialien.
    pub standort: &'static str,
    /// Bemerkung an jeder angelegten Stammdatenzeile.
    pub bemerkung: &'static str,
    pub fahrzeuge: &'static [FahrzeugVorlage],
    pub personal: &'static [PersonalVorlage],
    pub material: &'static [MaterialVorlage],
    pub einheiten_vorlagen: &'static [EinheitVorlageStamm],
    /// Qualifikationen, die die Lage mitbringt, falls sie der Organisation fehlen (LLH-2533,
    /// ADR-0174); leer = keine.
    pub qualifikationen: &'static [QualifikationVorlage],
    /// Einheitenstatus ohne FMS-Anker, die die Lage mitbringt (LLH-2533, ADR-0174); leer = keine.
    pub einheitenstatus: &'static [EinheitenstatusVorlage],
    /// Eigene Zeichenbegriffe, die die Lage mitbringt (LLH-2579); leer = keine.
    pub zeichen_begriffe: &'static [ZeichenBegriffVorlage],
    /// Beispiel-Drehbuch für den Trainingsmodus (LLH-2716) als Datei im Format
    /// `lifeline-hub/drehbuch`; der Import liest es über denselben Prüfweg wie jede Datei.
    /// Nicht zu verwechseln mit [`Szenario::drehbuch`], dem Ablauf des Demo-Einsatzes.
    pub uebung_drehbuch: Option<&'static str>,
    /// `None`: die Lage bringt kein Schichtmodell mit, und der Demo-Einsatz bekommt keins.
    pub schichtmodell: Option<SchichtmodellVorlage>,
    /// Demo-Planung ohne Einsatz (LLH-1585); `None`: die Lage bringt keine mit.
    pub planung: Option<&'static super::planung::PlanungVorlage>,
    /// Einsatzort (LLH-2316): „Wetter & Pegel“ zeigt das Wetter dort; `None` = ohne Ort.
    pub einsatzort: Option<EinsatzortVorlage>,
    /// Gewählte Lagebild-Reihen (LLH-2316), vom Import-Admin direkt nach der Anlage gewählt wie
    /// über „Lagekennzahlen wählen“; leer = keine Wahl. Kein ETB (die Wahl schreibt keins).
    pub lagekennzahlen: &'static [crate::einsatz::lagekennzahl::Lagekennzahl],
    /// Schichtplan des Demo-Einsatzes (LLH-2316); leer = ohne Plan. Entsteht nach dem Drehbuch,
    /// weil er dessen Einheiten einteilt; Zeiten relativ zum Import ([`EinsatzplanBlockVorlage`]).
    pub einsatzplan: &'static [EinsatzplanBlockVorlage],
    pub drehbuch: &'static [Schritt],
}

/// Ein Block im Schichtplan des Demo-Einsatzes (LLH-2316): an der Einheit (Szenario-Schlüssel)
/// mit Stamm-Personal (Szenario-Schlüssel). `von_min`/`bis_min` zählen ab dem Anker, dem
/// Importzeitpunkt auf die Viertelstunde abgerundet (Raster des Plans), damit jeder Block im
/// Raster liegt, gleich wann importiert wird.
#[derive(Debug, Clone, Copy)]
pub struct EinsatzplanBlockVorlage {
    pub einheit: &'static str,
    pub von_min: i64,
    pub bis_min: i64,
    pub personal: &'static [&'static str],
}

impl Szenario {
    /// Katalogbedarf des Drehbuchs: Einheitstypen der Einheiten, die FMS-Anker der
    /// Statuswechsel und die `gebunden`-Kategorien der Dispositionen. Doppelte Einträge entfallen.
    pub fn katalog_bedarf_einsatz(&self) -> Vec<Katalogeintrag> {
        let mut bedarf = Vec::new();
        for schritt in self.drehbuch {
            let eintrag = match schritt.vorgang {
                Vorgang::Einheit(v) => {
                    // Das Qualifikationssoll steht vor dem Typ, damit `bedarf` geordnet bleibt.
                    for (label, _) in v.quali_soll {
                        let q = Katalogeintrag::Qualifikation(label);
                        if !bedarf.contains(&q) {
                            bedarf.push(q);
                        }
                    }
                    Some(Katalogeintrag::Einheitstyp(v.typ))
                }
                Vorgang::HandstatusLabel { status, .. } => {
                    Some(Katalogeintrag::FahrzeugstatusLabel(status))
                }
                Vorgang::FahrzeugDisponieren { .. } => Some(
                    Katalogeintrag::FahrzeugstatusKategorie(StatusKategorie::Gebunden),
                ),
                Vorgang::FmsStatus { fms, .. } | Vorgang::Handstatus { fms, .. } => {
                    Some(Katalogeintrag::FahrzeugstatusFms(fms))
                }
                Vorgang::PersonalDisponieren { .. } => Some(
                    Katalogeintrag::PersonalstatusKategorie(StatusKategorie::Gebunden),
                ),
                // Die übrigen Vorgänge brauchen keinen Katalogeintrag: Gefahrentyp, Schutzobjekt,
                // Warnstufe, UHS- und Platztyp, Sichtung, Anlass, Verbleib, Meldungs-,
                // Betreuungs-, Nachforderungs-, Verpflegungs-, Tier- und Schadenswerte sind feste
                // Enums im Code, keine Organisationskataloge.
                Vorgang::Abschnitt(_)
                | Vorgang::FahrzeugZuEinheit { .. }
                | Vorgang::PersonalZuEinheit { .. }
                | Vorgang::Besatzung { .. }
                | Vorgang::MaterialDisponieren { .. }
                | Vorgang::MaterialStatus { .. }
                | Vorgang::PersonalAnUhs { .. }
                | Vorgang::Einsatzleiter { .. }
                | Vorgang::Gefahrengebiet(_)
                | Vorgang::Uhs(_)
                | Vorgang::Bereitstellungsraum(_)
                | Vorgang::Person(_)
                | Vorgang::Verbleib(_)
                | Vorgang::Bezirk(_)
                | Vorgang::Stand { .. }
                | Vorgang::Stelle(_)
                | Vorgang::StelleInBetrieb { .. }
                | Vorgang::Belegung { .. }
                | Vorgang::Meldung(_)
                | Vorgang::Auftrag(_)
                | Vorgang::AuftragVollzug { .. }
                | Vorgang::Befehl(_)
                | Vorgang::Lagebericht(_)
                | Vorgang::Erinnerung(_)
                | Vorgang::ErinnerungErledigt { .. }
                | Vorgang::LagebesprechungTermin { .. }
                | Vorgang::Etb { .. }
                | Vorgang::Nachforderung(_)
                | Vorgang::NachforderungZusage { .. }
                | Vorgang::NachforderungStufe { .. }
                | Vorgang::Verpflegungsstelle(_)
                | Vorgang::Zeitfenster(_)
                | Vorgang::Ausgabe { .. }
                | Vorgang::Tier(_)
                | Vorgang::Schaden(_)
                | Vorgang::SchadenUebergabe { .. }
                | Vorgang::Schicht { .. }
                | Vorgang::SchichtAbloeser { .. }
                | Vorgang::SchichtVollzug { .. } => None,
            };
            if let Some(eintrag) = eintrag {
                if !bedarf.contains(&eintrag) {
                    bedarf.push(eintrag);
                }
            }
        }
        bedarf
    }

    /// Katalogbedarf der Stammdaten-Anlage: die Qualifikationen des Personals und des
    /// Qualifikationssolls der Vorlagen, dazu die Einheitstypen der Vorlagen.
    pub fn katalog_bedarf_stammdaten(&self) -> Vec<Katalogeintrag> {
        let mut bedarf = Vec::new();
        let qualifikationen = self
            .personal
            .iter()
            .flat_map(|p| p.qualifikationen.iter())
            .chain(
                self.einheiten_vorlagen
                    .iter()
                    .flat_map(|v| v.quali_soll.iter().map(|(label, _)| label)),
            )
            .copied()
            .chain(self.planung.iter().flat_map(|p| p.qualifikationen()))
            .map(Katalogeintrag::Qualifikation);
        let typen = self
            .einheiten_vorlagen
            .iter()
            .map(|v| Katalogeintrag::Einheitstyp(v.typ));
        for eintrag in qualifikationen.chain(typen) {
            if !bedarf.contains(&eintrag) {
                bedarf.push(eintrag);
            }
        }
        bedarf
    }

    /// Ob die Lage den Eintrag selbst mitbringt (LLH-2533, ADR-0174): eine ihrer
    /// [`Szenario::qualifikationen`] oder einer ihrer [`Szenario::einheitenstatus`]. Solche
    /// Einträge legt der Import an, wenn sie fehlen, statt mit 422 abzubrechen.
    pub fn bringt_mit(&self, eintrag: Katalogeintrag) -> bool {
        match eintrag {
            Katalogeintrag::Qualifikation(label) => {
                self.qualifikationen.iter().any(|q| q.label == label)
            }
            Katalogeintrag::FahrzeugstatusLabel(label) => {
                self.einheitenstatus.iter().any(|s| s.label == label)
            }
            _ => false,
        }
    }

    /// Katalogbedarf ohne die Einträge, die die Lage mitbringt: was die Organisation haben muss.
    pub fn katalog_bedarf_der_org(&self) -> Vec<Katalogeintrag> {
        self.katalog_bedarf()
            .into_iter()
            .filter(|e| !self.bringt_mit(*e))
            .collect()
    }

    /// Gesamter Katalogbedarf des Szenarios: Stammdaten, dann Einsatz.
    pub fn katalog_bedarf(&self) -> Vec<Katalogeintrag> {
        let mut bedarf = self.katalog_bedarf_stammdaten();
        for eintrag in self.katalog_bedarf_einsatz() {
            if !bedarf.contains(&eintrag) {
                bedarf.push(eintrag);
            }
        }
        bedarf
    }
}

// ---------------------------------------------------------------------------------------------
// Der Einsatz: Kopfdaten und Drehbuch
// ---------------------------------------------------------------------------------------------

/// Bezeichnung des Demo-Einsatzes; beginnt nach der Spec mit „ÜBUNG – “.
pub const EINSATZ_BEZEICHNUNG: &str = "ÜBUNG – Starkregen Musterstadt";

/// Stichwort des Demo-Einsatzes als Freitext: die Startliste (`STICHWORT_STARTLISTE`) kennt kein
/// Unwetter-Stichwort, und `einsatz.stichwort` ist Freitext. Einen Katalogvorschlag legt der
/// Import nicht an — die Zeile wäre org-weit, ohne Demo-Marke, und überlebte das Entfernen.
pub const EINSATZ_STICHWORT: &str = "Unwetter – Starkregen";

/// Einsatzbeginn in Minuten vor dem Importzeitpunkt (T−5 h); kein Drehbuch-Schritt liegt davor.
pub const BEGINN_VOR_MIN: i64 = 300;

/// Einsatzabschnitt des Drehbuchs. `ueber` ist der Schlüssel eines früher angelegten
/// Abschnitts (Unterabschnitt).
#[derive(Debug, Clone, Copy)]
pub struct AbschnittVorlage {
    pub schluessel: &'static str,
    pub name: &'static str,
    pub kurzbezeichnung: &'static str,
    pub ueber: Option<&'static str>,
    pub lagezustand: Option<AbschnittLagezustand>,
    pub abschnittsauftrag: &'static str,
    pub sortier: i64,
    /// Funkrufname der Abschnittsleitung (LLH-1134).
    pub rufname: &'static str,
    /// Mobilnummer der Abschnittsleitung als Verbindung (LLH-1134), frei erfunden.
    pub mobil: Option<&'static str>,
}

/// Einheit des Drehbuchs. `typ` ist das Label aus dem Einheitstyp-Katalog, `abschnitt` der
/// Schlüssel eines früher angelegten Abschnitts, `ueber` der Schlüssel einer früher gebildeten
/// Einheit (Untereinheit, LLH-1230).
#[derive(Debug, Clone, Copy)]
pub struct EinheitSchritt {
    pub schluessel: &'static str,
    pub name: &'static str,
    pub typ: &'static str,
    pub abschnitt: &'static str,
    pub ueber: Option<&'static str>,
    pub sortier: i64,
    /// Fachaufgabe im taktischen Zeichen (`FACHAUFGABE_OPTIONS`); `None` = keine (LLH-2533).
    pub tz_fachaufgabe: Option<&'static str>,
    /// Eigenes Qualifikationssoll als (Label, Anzahl); leer = das des Typs (LLH-2533).
    pub quali_soll: &'static [(&'static str, i64)],
}

/// Typ eines fachlichen ETB-Eintrags — nur die Typen, die ein Mensch frei erfasst. Meldung und
/// Anordnung entstehen in ihren Modulen, System aus den Vorgängen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EtbArt {
    Lage,
    Entscheidung,
}

impl EtbArt {
    /// Wire-Wert in `etb_eintrag.typ`.
    pub fn typ(&self) -> &'static str {
        match self {
            EtbArt::Lage => crate::etb::TYP_LAGE,
            EtbArt::Entscheidung => crate::etb::TYP_ENTSCHEIDUNG,
        }
    }
}

/// Punkt in WGS84 als `(Länge, Breite)` wie in GeoJSON. Die Koordinaten liegen in der Mitte
/// Deutschlands; „Musterstadt“ samt Unterstadt, Kirchberg und Mühlbachweg ist erfunden, ein
/// Bezug zum realen Gelände nicht beabsichtigt.
pub type Punkt = (f64, f64);

/// Gefahrengebiet der Lagekarte: eine Lage-Zone vom Typ `gefahrengebiet` (Polygon) samt einer
/// Bewertung. Die Geometrie prüft der Import mit `lage_zone::validiere_neu` wie der Handler.
#[derive(Debug, Clone, Copy)]
pub struct GefahrengebietVorlage {
    pub label: &'static str,
    /// Außenring ohne Schlusspunkt; der Import schließt ihn.
    pub ring: &'static [Punkt],
    /// Wire-Wert aus `gefahr::Gefahrentyp`.
    pub gefahrentyp: &'static str,
    /// Wire-Wert aus `gefahr::Schutzobjekt`; die Kombination besteht
    /// `gefahr::kombination_gueltig`.
    pub schutzobjekt: &'static str,
    pub warnstufe: Warnstufe,
    pub beschreibung: &'static str,
}

/// Platz einer UHS mit Position im Grundriss.
#[derive(Debug, Clone, Copy)]
pub struct PlatzVorlage {
    pub typ: PlatzTyp,
    pub bezeichnung: &'static str,
    pub pos: (f64, f64),
}

/// UHS: angelegt, mit Plätzen versehen und in Betrieb genommen (Status `aktiv`).
#[derive(Debug, Clone, Copy)]
pub struct UhsVorlage {
    pub schluessel: &'static str,
    pub bezeichnung: &'static str,
    pub typ: UhsTyp,
    pub abschnitt: &'static str,
    pub standort: &'static str,
    pub plaetze: &'static [PlatzVorlage],
}

/// Bereitstellungsraum: angelegt und in Betrieb genommen (Status `aktiv`).
#[derive(Debug, Clone, Copy)]
pub struct BrVorlage {
    pub bezeichnung: &'static str,
    pub abschnitt: &'static str,
    pub standort: &'static str,
}

/// Betroffene Person, angelegt wie über `POST …/persons`: Status `erfasst`, optional mit
/// Erst-Sichtung (hebt auf `betroffen`) und UHS-Eintritt (Inbox).
#[derive(Debug, Clone, Copy)]
pub struct PersonVorlage {
    pub vorname: &'static str,
    pub name: &'static str,
    /// Wire-Wert aus `person::Geschlecht`.
    pub geschlecht: &'static str,
    pub alter_geschaetzt: i64,
    pub antreff_ort: &'static str,
    pub antreff: Option<Punkt>,
    pub zustand: Option<&'static str>,
    pub sichtung: Option<Sichtungskategorie>,
    /// Schlüssel einer früher angelegten UHS.
    pub uhs: Option<&'static str>,
    /// Schlüssel, unter dem ein späterer [`Vorgang::Verbleib`] die Person findet (LLH-1576).
    pub schluessel: Option<&'static str>,
    /// Anlass der Hilfeleistung (LLH-1566), bei der Anlage erfasst.
    pub anlass: Option<PersonAnlass>,
    /// Schlüssel der versorgenden Einheit (LLH-1567), früher gebildet.
    pub einheit: Option<&'static str>,
    /// Platz im Grundriss der UHS ([`PlatzVorlage::bezeichnung`]); nur mit `uhs`.
    pub platz: Option<&'static str>,
}

/// Verbleib einer früher erfassten Person wie über `POST …/persons/{pid}/whereabouts`
/// (LLH-1576): Erfassungszeit = Schrittzeit, Auto-Austritt aus der UHS wie in der Route. Die
/// Paarung von Art, Fahrer-Angabe und Angaben aus LLH-1568 prüft der Import mit den Regeln der
/// Route.
#[derive(Debug, Clone, Copy)]
pub struct VerbleibVorlage {
    /// Schlüssel der Person ([`PersonVorlage::schluessel`]).
    pub person: &'static str,
    pub art: VerbleibArt,
    pub status: Option<VerbleibStatus>,
    /// Wer fährt, nur beim Transport.
    pub durch: Option<TransportDurch>,
    /// Fahrzeug-Schlüssel beim Eigentransport (disponiert).
    pub fahrzeug: Option<&'static str>,
    /// Freitext beim fremden Transport, etwa „RTW Leitstelle“.
    pub transportmittel: Option<&'static str>,
    pub ziel: Option<&'static str>,
    pub einsatznummer: Option<&'static str>,
    pub entlassen_an: Option<EntlassenAn>,
    pub gegen_rat: Option<GegenRat>,
    pub unterschrift: Option<Unterschrift>,
}

/// Evakuierungsbezirk; das Anlegen ist die Anordnung samt Plangröße (Räumung `angeordnet`).
#[derive(Debug, Clone, Copy)]
pub struct BezirkVorlage {
    pub schluessel: &'static str,
    pub bezeichnung: &'static str,
    pub abschnitt: &'static str,
    pub plan_personen: i64,
    pub plan_erhebung: Erhebung,
    pub sammelstelle: &'static str,
}

/// Betreuungsstelle, angelegt im Status `vorbereitet`.
#[derive(Debug, Clone, Copy)]
pub struct StelleVorlage {
    pub schluessel: &'static str,
    pub bezeichnung: &'static str,
    pub art: BetreuungsstelleArt,
    pub abschnitt: &'static str,
    pub kapazitaet: i64,
    pub standort: &'static str,
}

/// Meldung wie über `POST …/reports`; `ereigniszeit` und `eingang_at` sind die Schrittzeit.
/// Eine Sofortmeldung trägt wie im Handler Bestätigungspflicht und Frist und muss `bestaetigt`
/// sein (Alarmbudget).
#[derive(Debug, Clone, Copy)]
pub struct MeldungVorlage {
    pub absender: &'static str,
    pub empfaenger: Option<&'static str>,
    /// Wire-Wert aus `etb::MeldeWeg`.
    pub meldeweg: &'static str,
    pub inhalt: &'static str,
    pub meldungsart: &'static str,
    pub prioritaet: &'static str,
    pub richtung: &'static str,
    /// Schlüssel einer früher gebildeten Einheit: strukturierter Absender, macht die Meldung zur
    /// Rückmeldung dieser Einheit.
    pub einheit: Option<&'static str>,
    /// Im selben Schritt bestätigt (Quittung zur Schrittzeit).
    pub bestaetigt: bool,
}

/// Auftrag an eine Einheit, erteilt zur Schrittzeit, **ohne** Frist: eine künftige Frist
/// widerspräche der Spec, eine abgelaufene wäre ein Alarm.
#[derive(Debug, Clone, Copy)]
pub struct AuftragVorlage {
    pub schluessel: &'static str,
    pub text: &'static str,
    /// Schlüssel einer früher gebildeten Einheit.
    pub einheit: &'static str,
    pub ort: Option<&'static str>,
}

/// Befehl oder Lagebericht: Entwurf aus der Vorlage, befüllt und freigegeben. `zeitstand` ist
/// die Schrittzeit; die Freigabe schreibt ihren ETB-Eintrag mit `ereigniszeit = zeitstand`.
#[derive(Debug, Clone, Copy)]
pub struct DokumentVorlage {
    pub vorlage: &'static str,
    pub titel: &'static str,
    /// `(Abschnitts-Schlüssel, Text)`; jeder Schlüssel steht in der Vorlage.
    pub abschnitte: &'static [(&'static str, &'static str)],
}

/// Manuelle Erinnerung. `faellig_vor_min` wie `Schritt::vor_min`, negativ = in der Zukunft.
#[derive(Debug, Clone, Copy)]
pub struct ErinnerungVorlage {
    pub schluessel: &'static str,
    pub titel: &'static str,
    pub beschreibung: &'static str,
    pub faellig_vor_min: i64,
}

/// Nachforderung, angelegt wie über `POST …/resource-requests` (LLH-2316). Weitere Stufen über
/// [`Vorgang::NachforderungZusage`] und [`Vorgang::NachforderungStufe`].
#[derive(Debug, Clone, Copy)]
pub struct NachforderungVorlage {
    pub schluessel: &'static str,
    pub art: &'static str,
    pub anzahl: Option<i64>,
    /// Wire-Wert aus `nachforderung::AdressatKategorie`.
    pub adressat_kategorie: &'static str,
    pub adressat_bezeichnung: Option<&'static str>,
    pub begruendung: Option<&'static str>,
    /// Wire-Wert aus `nachforderung::Prioritaet`.
    pub prioritaet: &'static str,
}

/// Verpflegungsstelle, angelegt und in Betrieb genommen (Status `aktiv`, LLH-2316).
#[derive(Debug, Clone, Copy)]
pub struct VerpflegungsstelleVorlage {
    pub schluessel: &'static str,
    pub bezeichnung: &'static str,
    pub standort: &'static str,
    pub punkt: Punkt,
    pub abschnitt: &'static str,
}

/// Verpflegungs-Zeitfenster an Stellen (LLH-2316). Beginn und Ende in Minuten vor dem Import,
/// negativ = danach.
#[derive(Debug, Clone, Copy)]
pub struct ZeitfensterVorlage {
    pub schluessel: &'static str,
    pub bezeichnung: &'static str,
    pub von_vor_min: i64,
    pub bis_vor_min: i64,
    pub bedarf_kraefte: i64,
    pub bedarf_betreute: i64,
    pub stellen: &'static [&'static str],
}

/// Tier, erfasst wie über `POST …/animals` (LLH-2316).
#[derive(Debug, Clone, Copy)]
pub struct TierVorlage {
    /// Wire-Wert aus `tier::TierStatus`: `aktiv` (aufgenommen) oder `vermisst`.
    pub status: &'static str,
    /// Wire-Wert aus `tier::Spezies`.
    pub spezies: &'static str,
    pub rufname: &'static str,
    pub beschreibung: &'static str,
    /// Schlüssel einer Person des Drehbuchs als Halter.
    pub halter: Option<&'static str>,
    pub halter_kontakt: Option<&'static str>,
    pub antreff_ort: &'static str,
}

/// Schaden, angelegt wie über `POST …/damages` (LLH-2316).
#[derive(Debug, Clone, Copy)]
pub struct SchadenVorlage {
    pub schluessel: &'static str,
    /// Wire-Wert aus `schaden::SchadenTyp`.
    pub typ: &'static str,
    /// Wire-Wert aus `schaden::Ausmass`.
    pub ausmass: &'static str,
    /// Wire-Wert aus `gefahr::Gefahrentyp`.
    pub gefahrenart: Option<&'static str>,
    pub ort: &'static str,
    pub punkt: Option<Punkt>,
    pub beschreibung: &'static str,
}

/// Ein Vorgang des Drehbuchs. Jede Variante entspricht einer Handlung, die im Betrieb ein
/// Handler ausführt; der Import schreibt dieselben Zeilen und denselben System-ETB-Eintrag.
/// Schlüssel verweisen auf Stammdaten ([`FAHRZEUGE`], [`PERSONAL`]) oder auf Objekte eines
/// früheren Schritts.
///
/// **Ergänzen:** Variante hier anlegen, in [`Szenario::katalog_bedarf_einsatz`] ihren Katalogbedarf
/// entscheiden (der `match` ist erschöpfend), in `import.rs` einen Zweig schreiben und die
/// Schritte in [`DREHBUCH`] einsortieren.
#[derive(Debug, Clone, Copy)]
pub enum Vorgang {
    /// Einsatzabschnitt anlegen. ETB: „Abschnitt «…» angelegt (Lage: …)“.
    Abschnitt(AbschnittVorlage),
    /// Einheit bilden. ETB: „Einheit «…» gebildet“.
    Einheit(EinheitSchritt),
    /// Stamm-Fahrzeug disponieren; Anfangsstatus ist der erste `gebunden`-Status der Org.
    /// ETB: „Fahrzeug «…» disponiert“.
    FahrzeugDisponieren { fahrzeug: &'static str },
    /// Disponiertes Fahrzeug einer Einheit zuordnen. ETB: „Einheit «…»: Fahrzeug «…» zugeordnet“.
    FahrzeugZuEinheit {
        fahrzeug: &'static str,
        einheit: &'static str,
    },
    /// FMS-Status eines disponierten Fahrzeugs setzen, über den `fms_anker` (0–9). ETB nur bei
    /// einem echten Wechsel: „Fahrzeug «…»: Status «…» → «…»“.
    FmsStatus { fahrzeug: &'static str, fms: i64 },
    /// Stamm-Personal disponieren (Stärkeposition aus dem Stamm). ETB: „Person «…» disponiert“.
    PersonalDisponieren { personal: &'static str },
    /// Disponierte Kraft einer Einheit zuordnen (Ist-Stärke). ETB: „Einheit «…»: «…» zugeordnet“.
    PersonalZuEinheit {
        personal: &'static str,
        einheit: &'static str,
    },
    /// Disponierte Kräfte als Besatzung eines disponierten Fahrzeugs zuordnen, in einem Schritt wie
    /// „Personal der Einheit übernehmen“ (LLH-1073 D12, LLH-1230). ETB: „Fahrzeug «…»: «…» als
    /// Besatzung zugeordnet“ bzw. „… n Kräfte als Besatzung zugeordnet: …“.
    Besatzung {
        fahrzeug: &'static str,
        personal: &'static [&'static str],
    },
    /// Stamm-Material (Menge 1) disponieren und einer gebildeten Einheit zuordnen (LLH-1230).
    /// ETB: „Material «…» (×1) disponiert, Ort Einheit «…»“.
    MaterialDisponieren {
        material: &'static str,
        einheit: &'static str,
    },
    /// Status eines disponierten Postens setzen. ETB nur bei einem echten Wechsel:
    /// „Material «…»: Status «…» → «…»“.
    MaterialStatus {
        material: &'static str,
        status: MaterialStatus,
    },
    /// Disponierte Kraft als Einsatzleiter der Führungsstelle setzen (LFH-1199), „seit“ =
    /// Schrittzeit. ETB: „Einsatzleitung übernommen: …“.
    Einsatzleiter { personal: &'static str },
    /// Disponierte Kraft an einer UHS einsetzen (Stärke der UHS, LFH-1045). ETB: „«…» an UHS
    /// «…» eingesetzt“.
    PersonalAnUhs {
        personal: &'static str,
        uhs: &'static str,
    },
    /// Gefahrengebiet auf der Lagekarte einrichten und bewerten. ETB: „Gefahrengebiet «…»
    /// eingerichtet“, dazu die Warnstufe der Bewertung.
    Gefahrengebiet(GefahrengebietVorlage),
    /// UHS anlegen, Plätze anlegen, in Betrieb nehmen. ETB: „… in Betrieb genommen“.
    Uhs(UhsVorlage),
    /// Bereitstellungsraum anlegen und in Betrieb nehmen. ETB: „Bereitstellungsraum … in
    /// Betrieb genommen“.
    Bereitstellungsraum(BrVorlage),
    /// Betroffene Person erfassen. ETB: „Person R-… erfasst“, Sichtung, UHS-Aufnahme.
    Person(PersonVorlage),
    /// Verbleib einer früher erfassten Person. ETB: „Person R-…: …“, dazu der UHS-Austritt.
    Verbleib(VerbleibVorlage),
    /// Evakuierungsbezirk anlegen. ETB (Entscheidung): „Evakuierung Bezirk … angeordnet …“.
    Bezirk(BezirkVorlage),
    /// Standmeldung „evakuiert“ eines Bezirks zur Schrittzeit. ETB (Meldung).
    Stand {
        bezirk: &'static str,
        evakuiert: i64,
        erhebung: Erhebung,
    },
    /// Betreuungsstelle anlegen. ETB: „Betreuungsstelle … angelegt …“.
    Stelle(StelleVorlage),
    /// Betreuungsstelle in Betrieb setzen und verorten. ETB: Statuswechsel.
    StelleInBetrieb {
        stelle: &'static str,
        /// Verortung auf der Lagekarte, `(Länge, Breite)`; schreibt kein ETB.
        lage: Option<Punkt>,
    },
    /// Belegungsmeldung einer Betreuungsstelle zur Schrittzeit. ETB (Meldung).
    Belegung { stelle: &'static str, belegt: i64 },
    /// Meldung. ETB (Meldung) aus dem Repo, bei aktivem Auto-ETB.
    Meldung(MeldungVorlage),
    /// Auftrag erteilen. ETB (Anordnung) aus dem Repo, bei aktivem Auto-ETB.
    Auftrag(AuftragVorlage),
    /// Vollzug eines früher erteilten Auftrags melden. ETB (Meldung) mit dem Rückmeldetext.
    AuftragVollzug {
        auftrag: &'static str,
        meldung: &'static str,
    },
    /// Befehl anlegen, befüllen und freigeben. ETB (Anordnung): der gerenderte Snapshot.
    Befehl(DokumentVorlage),
    /// Lagebericht anlegen, befüllen und freigeben. ETB (Lage): der gerenderte Snapshot.
    Lagebericht(DokumentVorlage),
    /// Manuelle Erinnerung anlegen (Status `offen`). Kein ETB.
    Erinnerung(ErinnerungVorlage),
    /// Früher angelegte Erinnerung erledigen (Status und Vollzug wie im Handler). Kein ETB.
    ErinnerungErledigt { erinnerung: &'static str },
    /// Termin der nächsten Lagebesprechung setzen, wie `PUT …/briefing/schedule` (LLH-1752):
    /// `termin_vor_min` Minuten vor dem Import, negativ = in der Zukunft. Kein ETB.
    LagebesprechungTermin { termin_vor_min: i64 },
    /// Fachlicher ETB-Eintrag, `ereigniszeit` = Schrittzeit. Ein Vermerk der Einsatzleitung:
    /// `rufname` steht in Von UND An (LFH-894), damit er nicht wie ein Systemeintrag aussieht.
    Etb {
        art: EtbArt,
        inhalt: &'static str,
        rufname: &'static str,
    },
    /// Nachforderung anlegen (Status `angefordert`). ETB wie die Route.
    Nachforderung(NachforderungVorlage),
    /// Zusage mit erwartetem Eintreffen in `eintreffen_in_min` Minuten nach dem Import.
    NachforderungZusage {
        nachforderung: &'static str,
        rufnamen: &'static [&'static str],
        eintreffen_in_min: i64,
    },
    /// Nächste Stufe (`unterwegs`, `eingetroffen`), Stempel = Schrittzeit.
    NachforderungStufe {
        nachforderung: &'static str,
        von: &'static str,
        nach: &'static str,
    },
    /// Verpflegungsstelle anlegen und in Betrieb nehmen.
    Verpflegungsstelle(VerpflegungsstelleVorlage),
    /// Verpflegungs-Zeitfenster anlegen.
    Zeitfenster(ZeitfensterVorlage),
    /// Ausgabe an einem Zeitfenster, Zeitpunkt = Schrittzeit.
    Ausgabe {
        zeitfenster: &'static str,
        stelle: &'static str,
        menge: i64,
    },
    /// Tier erfassen. ETB: „Tier T-001 (Katze) erfasst“.
    Tier(TierVorlage),
    /// Schaden anlegen. ETB: „Schaden S-001 angelegt: …“.
    Schaden(SchadenVorlage),
    /// Schaden übergeben (Freitext-Empfänger). ETB: „Schaden S-002 übergeben“.
    SchadenUebergabe {
        schaden: &'static str,
        an: &'static str,
    },
    /// Status von Hand an einer Einheit ohne Fahrzeug (Katalog: FMS-Status der Org). ETB wie die
    /// Route: „Einheit «…»: Status «…» → «…»“.
    Handstatus { einheit: &'static str, fms: i64 },
    /// Wie [`Vorgang::Handstatus`], der Status über sein Label: ein Status ohne FMS-Anker, den die
    /// Lage mitbringt, etwa „Suche“ (LLH-2533, Konzept LLH-2300 Z1).
    HandstatusLabel {
        einheit: &'static str,
        status: &'static str,
    },
    /// Ablösungsschicht beginnen, Beginn = Schrittzeit, mit eigenem Rhythmus: die Fälligkeit
    /// liegt damit fest relativ zum Import (ADR-0164), nicht an den Wechselzeiten.
    Schicht {
        einheit: &'static str,
        rhythmus_min: i64,
    },
    /// Ablöser der laufenden Schicht einplanen.
    SchichtAbloeser {
        einheit: &'static str,
        abloeser: &'static [&'static str],
    },
    /// Laufende Schicht vollziehen (ganze Einheit, Abschnitt an die Ablöser); die Folgeschicht
    /// bekommt den Rhythmus `folge_rhythmus_min`.
    SchichtVollzug {
        einheit: &'static str,
        abloeser: &'static str,
        folge_rhythmus_min: i64,
    },
}

/// Ein Schritt des Drehbuchs: Zeitpunkt in Minuten vor dem Import und Vorgang.
#[derive(Debug, Clone, Copy)]
pub struct Schritt {
    pub vor_min: i64,
    pub vorgang: Vorgang,
}

pub(super) const fn s(vor_min: i64, vorgang: Vorgang) -> Schritt {
    Schritt { vor_min, vorgang }
}

pub(super) const fn dispo_fahrzeug(vor_min: i64, fahrzeug: &'static str) -> Schritt {
    s(vor_min, Vorgang::FahrzeugDisponieren { fahrzeug })
}

pub(super) const fn zu_einheit(
    vor_min: i64,
    fahrzeug: &'static str,
    einheit: &'static str,
) -> Schritt {
    s(vor_min, Vorgang::FahrzeugZuEinheit { fahrzeug, einheit })
}

pub(super) const fn fms(vor_min: i64, fahrzeug: &'static str, fms: i64) -> Schritt {
    s(vor_min, Vorgang::FmsStatus { fahrzeug, fms })
}

pub(super) const fn dispo_personal(vor_min: i64, personal: &'static str) -> Schritt {
    s(vor_min, Vorgang::PersonalDisponieren { personal })
}

pub(super) const fn lage(vor_min: i64, inhalt: &'static str) -> Schritt {
    s(
        vor_min,
        Vorgang::Etb {
            art: EtbArt::Lage,
            inhalt,
            rufname: "Einsatzleitung",
        },
    )
}

pub(super) const fn entscheidung(vor_min: i64, inhalt: &'static str) -> Schritt {
    s(
        vor_min,
        Vorgang::Etb {
            art: EtbArt::Entscheidung,
            inhalt,
            rufname: "Einsatzleitung",
        },
    )
}

pub(super) const fn abschnitt(vor_min: i64, vorlage: AbschnittVorlage) -> Schritt {
    s(vor_min, Vorgang::Abschnitt(vorlage))
}

pub(super) const fn einheit(
    vor_min: i64,
    schluessel: &'static str,
    name: &'static str,
    typ: &'static str,
    abschnitt: &'static str,
    sortier: i64,
) -> Schritt {
    s(
        vor_min,
        Vorgang::Einheit(EinheitSchritt {
            schluessel,
            name,
            typ,
            abschnitt,
            ueber: None,
            sortier,
            tz_fachaufgabe: None,
            quali_soll: &[],
        }),
    )
}

/// Einheit unter einer früher gebildeten Einheit (`ueber`).
#[allow(clippy::too_many_arguments)]
pub(super) const fn untereinheit(
    vor_min: i64,
    schluessel: &'static str,
    name: &'static str,
    typ: &'static str,
    abschnitt: &'static str,
    ueber: &'static str,
    sortier: i64,
) -> Schritt {
    s(
        vor_min,
        Vorgang::Einheit(EinheitSchritt {
            schluessel,
            name,
            typ,
            abschnitt,
            ueber: Some(ueber),
            sortier,
            tz_fachaufgabe: None,
            quali_soll: &[],
        }),
    )
}

/// Rettungshundeeinheit (LLH-2533): Fachaufgabe „Rettungshunde“ und eigenes Qualifikationssoll.
#[allow(clippy::too_many_arguments)]
const fn rh_einheit(
    vor_min: i64,
    schluessel: &'static str,
    name: &'static str,
    typ: &'static str,
    ueber: Option<&'static str>,
    sortier: i64,
    quali_soll: &'static [(&'static str, i64)],
) -> Schritt {
    s(
        vor_min,
        Vorgang::Einheit(EinheitSchritt {
            schluessel,
            name,
            typ,
            abschnitt: "ea4",
            ueber,
            sortier,
            tz_fachaufgabe: Some("rettungshunde"),
            quali_soll,
        }),
    )
}

const fn handstatus_label(vor_min: i64, einheit: &'static str, status: &'static str) -> Schritt {
    s(vor_min, Vorgang::HandstatusLabel { einheit, status })
}

pub(super) const fn besatzung(
    vor_min: i64,
    fahrzeug: &'static str,
    personal: &'static [&'static str],
) -> Schritt {
    s(vor_min, Vorgang::Besatzung { fahrzeug, personal })
}

pub(super) const fn material(
    vor_min: i64,
    material: &'static str,
    einheit: &'static str,
) -> Schritt {
    s(vor_min, Vorgang::MaterialDisponieren { material, einheit })
}

pub(super) const fn personal_zu(
    vor_min: i64,
    personal: &'static str,
    einheit: &'static str,
) -> Schritt {
    s(vor_min, Vorgang::PersonalZuEinheit { personal, einheit })
}

pub(super) const fn personal_an_uhs(
    vor_min: i64,
    personal: &'static str,
    uhs: &'static str,
) -> Schritt {
    s(vor_min, Vorgang::PersonalAnUhs { personal, uhs })
}

#[allow(clippy::too_many_arguments)]
const fn person(
    vor_min: i64,
    vorname: &'static str,
    name: &'static str,
    geschlecht: &'static str,
    alter_geschaetzt: i64,
    antreff_ort: &'static str,
    antreff: Option<Punkt>,
    zustand: Option<&'static str>,
    sichtung: Option<Sichtungskategorie>,
    uhs: Option<&'static str>,
) -> Schritt {
    s(
        vor_min,
        Vorgang::Person(PersonVorlage {
            vorname,
            name,
            geschlecht,
            alter_geschaetzt,
            antreff_ort,
            antreff,
            zustand,
            sichtung,
            uhs,
            schluessel: None,
            anlass: None,
            einheit: None,
            platz: None,
        }),
    )
}

pub(super) const fn rueckmeldung(
    vor_min: i64,
    absender: &'static str,
    einheit: &'static str,
    inhalt: &'static str,
) -> Schritt {
    s(
        vor_min,
        Vorgang::Meldung(MeldungVorlage {
            absender,
            empfaenger: Some("Einsatzleitung"),
            meldeweg: "funk",
            inhalt,
            meldungsart: crate::meldung::ART_RUECKMELDUNG,
            prioritaet: crate::meldung::PRIO_NORMAL,
            richtung: crate::meldung::RICHTUNG_INTERN,
            einheit: Some(einheit),
            bestaetigt: false,
        }),
    )
}

pub(super) const fn lagemeldung(
    vor_min: i64,
    absender: &'static str,
    inhalt: &'static str,
) -> Schritt {
    s(
        vor_min,
        Vorgang::Meldung(MeldungVorlage {
            absender,
            empfaenger: Some("Einsatzleitung"),
            meldeweg: "telefon",
            inhalt,
            meldungsart: crate::meldung::ART_LAGEMELDUNG,
            prioritaet: crate::meldung::PRIO_NORMAL,
            richtung: crate::meldung::RICHTUNG_EXTERN,
            einheit: None,
            bestaetigt: false,
        }),
    )
}

const fn auftrag(
    vor_min: i64,
    schluessel: &'static str,
    einheit: &'static str,
    text: &'static str,
    ort: Option<&'static str>,
) -> Schritt {
    s(
        vor_min,
        Vorgang::Auftrag(AuftragVorlage {
            schluessel,
            text,
            einheit,
            ort,
        }),
    )
}

const fn vollzug(vor_min: i64, auftrag: &'static str, meldung: &'static str) -> Schritt {
    s(vor_min, Vorgang::AuftragVollzug { auftrag, meldung })
}

const fn erinnerung(
    vor_min: i64,
    schluessel: &'static str,
    titel: &'static str,
    beschreibung: &'static str,
    faellig_vor_min: i64,
) -> Schritt {
    s(
        vor_min,
        Vorgang::Erinnerung(ErinnerungVorlage {
            schluessel,
            titel,
            beschreibung,
            faellig_vor_min,
        }),
    )
}

const fn lagebesprechung_termin(vor_min: i64, termin_vor_min: i64) -> Schritt {
    s(vor_min, Vorgang::LagebesprechungTermin { termin_vor_min })
}

const fn erledigt(vor_min: i64, erinnerung: &'static str) -> Schritt {
    s(vor_min, Vorgang::ErinnerungErledigt { erinnerung })
}

/// Grundriss der UHS Turnhalle: sechs Plätze in zwei Reihen.
const UHS_PLAETZE: &[PlatzVorlage] = &[
    PlatzVorlage {
        typ: PlatzTyp::Wartebereich,
        bezeichnung: "Wartebereich",
        pos: (10.0, 10.0),
    },
    PlatzVorlage {
        typ: PlatzTyp::Behandlungsplatz,
        bezeichnung: "Behandlungsplatz 1",
        pos: (170.0, 10.0),
    },
    PlatzVorlage {
        typ: PlatzTyp::Behandlungsplatz,
        bezeichnung: "Behandlungsplatz 2",
        pos: (330.0, 10.0),
    },
    PlatzVorlage {
        typ: PlatzTyp::Behandlungsplatz,
        bezeichnung: "Behandlungsplatz 3",
        pos: (490.0, 10.0),
    },
    PlatzVorlage {
        typ: PlatzTyp::Trage,
        bezeichnung: "Trage 1",
        pos: (10.0, 130.0),
    },
    PlatzVorlage {
        typ: PlatzTyp::TransportBereitstellung,
        bezeichnung: "Transportbereitstellung",
        pos: (170.0, 130.0),
    },
];

/// Einsatzbefehl (Vorlage LAD) des Szenarios.
pub const BEFEHL: DokumentVorlage = DokumentVorlage {
    vorlage: "befehl_lad",
    titel: "Einsatzbefehl Nr. 1 – Starkregen Musterstadt",
    abschnitte: &[
        (
            "lage",
            "Starkregen über Musterstadt, der Mühlbach ist in der Unterstadt über die Ufer \
             getreten. Mit weiteren Betroffenen ist zu rechnen.",
        ),
        (
            "auftrag",
            "Sanitätsdienstliche Versorgung und Betreuung der Betroffenen, Unterstützung der \
             Evakuierung in der Unterstadt.",
        ),
        (
            "durchfuehrung",
            "EA 1 Sanitätsdienst übernimmt Erstversorgung und Transport. EA 2 Betreuung richtet \
             Betreuungsstellen ein. EA 3 Logistik stellt Material, Verpflegung und Strom sicher.",
        ),
    ],
};

/// Lagebericht (Vorlage „Lagevortrag zur Information“), Zeitstand T−1 h.
pub const LAGEBERICHT: DokumentVorlage = DokumentVorlage {
    vorlage: "lagebericht",
    titel: "Lagebericht 1 – Starkregen Musterstadt",
    abschnitte: &[
        (
            "auftrag",
            "Sanitätsdienst, Betreuung und Logistik im Übungseinsatz Starkregen Musterstadt.",
        ),
        (
            "gefahren_schadenlage",
            "Unterstadt überflutet (Warnstufe hoch), Hangrutsch am Kirchberg (Warnstufe \
             mittel). Mühlbachweg 1–40 wird evakuiert.",
        ),
        (
            "eigene_lage",
            "Fünf Einheiten im Einsatz, UHS Turnhalle und Betreuungsstelle Gesamtschule in \
             Betrieb. KTW Musterstadt 85-2 nicht einsatzbereit.",
        ),
        (
            "lageentwicklung",
            "Aufnahmekapazität der UHS nahezu erschöpft, weitere Betroffene angekündigt.",
        ),
        ("fuehrungsprobleme", ""),
        (
            "antraege_vorschlaege",
            "Weitere Sanitätsgruppe über die Leitstelle anfordern.",
        ),
        (
            "zusammenfassung",
            "Lage in EA 1.1 kritisch, übrige Abschnitte planmäßig.",
        ),
    ],
};

/// Außenring „Überflutung Unterstadt“, `(Länge, Breite)`.
const RING_UNTERSTADT: &[Punkt] = &[
    (10.240, 50.950),
    (10.252, 50.950),
    (10.254, 50.955),
    (10.246, 50.958),
    (10.239, 50.955),
];

/// Außenring „Hangrutsch Kirchberg“, `(Länge, Breite)`.
const RING_KIRCHBERG: &[Punkt] = &[
    (10.262, 50.963),
    (10.268, 50.963),
    (10.268, 50.967),
    (10.262, 50.967),
];

/// Das Drehbuch in Zeitfolge: `vor_min` fällt (nicht streng), der erste Schritt liegt beim
/// Einsatzbeginn, der letzte wenige Minuten vor dem Import. Die Reihenfolge sorgt dafür, dass
/// die laufende ETB-Nummer der Zeit folgt.
///
/// Endstand FMS: ELW, RTW 1, GW-San, MTW 4 · RTW 2, LKW 3 · KTW 1 2 · KTW 2 6.
/// Endstand Kräftebaum (LLH-1230): Rettungsstaffel und Sanitätsgruppe UHS unter dem Sanitätszug;
/// Besatzung auf ELW, RTW 1 und 2, GW-San, MTW und LKW, die KTW ohne Besatzung, eine Sanitäterin
/// der UHS-Gruppe ohne Fahrzeug; Sanitätsrucksack der Rettungsstaffel „Desinfektion nötig“,
/// Feldbettensatz der Betreuungsgruppe einsatzbereit.
/// Endstand Kommunikation: Meldungen (vier frisch, Sofortmeldung bestätigt; beim Import keine
/// Rückmeldung überfällig: der Logistiktrupp ist abgelöst, der Erkundungstrupp wird es 15 min
/// nach dem Import, LLH-2512), fünf Aufträge (drei vollzogen, zwei offen ohne Frist), drei
/// Erinnerungen (zwei erledigt, eine in +20 min).
pub const DREHBUCH: &[Schritt] = &[
    lage(
        300,
        "Starkregen über Musterstadt seit den Morgenstunden. Der Mühlbach tritt in der \
         Unterstadt über die Ufer, erste Keller sind überflutet. Übungseinsatz eröffnet.",
    ),
    entscheidung(
        295,
        "Einsatzabschnitte Sanitätsdienst, Betreuung und Logistik werden gebildet.",
    ),
    abschnitt(
        294,
        AbschnittVorlage {
            schluessel: "ea1",
            name: "Sanitätsdienst",
            kurzbezeichnung: "EA 1",
            ueber: None,
            lagezustand: Some(AbschnittLagezustand::Angespannt),
            abschnittsauftrag: "Sanitätsdienstliche Versorgung der Betroffenen",
            sortier: 10,
            rufname: "Rotkreuz Musterstadt 1/10-1",
            mobil: Some("0170 0000101"),
        },
    ),
    abschnitt(
        294,
        AbschnittVorlage {
            schluessel: "ea2",
            name: "Betreuung",
            kurzbezeichnung: "EA 2",
            ueber: None,
            lagezustand: Some(AbschnittLagezustand::Planmaessig),
            abschnittsauftrag: "Betreuung und Unterbringung evakuierter Anwohner",
            sortier: 20,
            rufname: "Rotkreuz Musterstadt 1/20-1",
            mobil: None,
        },
    ),
    abschnitt(
        294,
        AbschnittVorlage {
            schluessel: "ea3",
            name: "Logistik",
            kurzbezeichnung: "EA 3",
            ueber: None,
            lagezustand: Some(AbschnittLagezustand::Planmaessig),
            abschnittsauftrag: "Versorgung mit Material, Verpflegung und Strom",
            sortier: 30,
            rufname: "Rotkreuz Musterstadt 1/30-1",
            mobil: None,
        },
    ),
    s(
        292,
        Vorgang::Gefahrengebiet(GefahrengebietVorlage {
            label: "Überflutung Unterstadt",
            ring: RING_UNTERSTADT,
            gefahrentyp: "ertrinken",
            schutzobjekt: "menschen",
            warnstufe: Warnstufe::Hoch,
            beschreibung: "Wasserstand in Straßen und Kellern bis 80 cm, starke Strömung",
        }),
    ),
    einheit(290, "zug", "Sanitätszug Musterstadt", "Zug", "ea1", 10),
    untereinheit(
        290,
        "rettung",
        "Rettungsstaffel",
        "Staffel",
        "ea1",
        "zug",
        20,
    ),
    einheit(290, "betreuung", "Betreuungsgruppe", "Gruppe", "ea2", 30),
    einheit(290, "logistik", "Logistiktrupp", "Trupp", "ea3", 40),
    dispo_fahrzeug(285, "elw"),
    dispo_fahrzeug(284, "rtw1"),
    dispo_fahrzeug(284, "rtw2"),
    dispo_fahrzeug(283, "gwsan"),
    dispo_fahrzeug(282, "mtw"),
    dispo_fahrzeug(282, "lkw"),
    zu_einheit(280, "elw", "zug"),
    zu_einheit(280, "rtw1", "rettung"),
    zu_einheit(280, "rtw2", "rettung"),
    zu_einheit(280, "mtw", "betreuung"),
    zu_einheit(280, "lkw", "logistik"),
    s(
        279,
        Vorgang::Schicht {
            einheit: "logistik",
            rhythmus_min: 220,
        },
    ),
    dispo_personal(278, "zugfuehrer"),
    dispo_personal(278, "gruppenfuehrer_san"),
    dispo_personal(278, "notarzt"),
    dispo_personal(278, "notsan1"),
    dispo_personal(278, "rettsan1"),
    dispo_personal(278, "rettsan2"),
    s(
        277,
        Vorgang::Einsatzleiter {
            personal: "zugfuehrer",
        },
    ),
    personal_zu(276, "zugfuehrer", "zug"),
    personal_zu(276, "notarzt", "rettung"),
    personal_zu(276, "notsan1", "rettung"),
    personal_zu(276, "rettsan1", "rettung"),
    personal_zu(276, "rettsan2", "rettung"),
    besatzung(275, "rtw1", &["notarzt", "notsan1"]),
    besatzung(275, "rtw2", &["rettsan1", "rettsan2"]),
    s(275, Vorgang::Befehl(BEFEHL)),
    auftrag(
        272,
        "a_wache",
        "rettung",
        "Sanitätswache am Marktplatz einrichten, Erstversorgung der Betroffenen aus der \
         Unterstadt.",
        Some("Marktplatz Musterstadt"),
    ),
    material(271, "sanrucksack", "rettung"),
    fms(270, "elw", 4),
    fms(270, "rtw1", 4),
    fms(270, "rtw2", 4),
    fms(265, "mtw", 4),
    lagemeldung(
        258,
        "Leitstelle Musterstadt",
        "Mehrere Notrufe aus der Unterstadt: Keller vollgelaufen, Anwohner im Mühlbachweg \
         bitten um Hilfe beim Verlassen der Häuser.",
    ),
    entscheidung(
        250,
        "Unterabschnitt UHS Turnhalle unter EA 1 wird eingerichtet, dazu eine Sanitätsgruppe \
         für die UHS.",
    ),
    abschnitt(
        248,
        AbschnittVorlage {
            schluessel: "ea11",
            name: "UHS Turnhalle",
            kurzbezeichnung: "EA 1.1",
            ueber: Some("ea1"),
            lagezustand: Some(AbschnittLagezustand::Kritisch),
            abschnittsauftrag: "Sichtung und Erstversorgung in der Turnhalle Musterstadt",
            sortier: 11,
            rufname: "Rotkreuz Musterstadt 1/11-1",
            mobil: None,
        },
    ),
    s(
        247,
        Vorgang::Uhs(UhsVorlage {
            schluessel: "turnhalle",
            bezeichnung: "Turnhalle Musterstadt",
            typ: UhsTyp::Behandlungsplatz,
            abschnitt: "ea11",
            standort: "Turnhalle an der Schulstraße",
            plaetze: UHS_PLAETZE,
        }),
    ),
    untereinheit(
        246,
        "uhs",
        "Sanitätsgruppe UHS",
        "Gruppe",
        "ea11",
        "zug",
        50,
    ),
    dispo_fahrzeug(245, "ktw1"),
    dispo_fahrzeug(245, "ktw2"),
    zu_einheit(244, "gwsan", "uhs"),
    zu_einheit(244, "ktw1", "uhs"),
    zu_einheit(244, "ktw2", "uhs"),
    dispo_personal(243, "gruppenfuehrer_bt"),
    dispo_personal(243, "truppfuehrer"),
    dispo_personal(243, "san1"),
    dispo_personal(243, "san2"),
    dispo_personal(243, "san3"),
    dispo_personal(243, "funker"),
    personal_zu(242, "gruppenfuehrer_san", "uhs"),
    personal_zu(242, "san1", "uhs"),
    personal_zu(242, "gruppenfuehrer_bt", "betreuung"),
    personal_zu(242, "truppfuehrer", "logistik"),
    personal_zu(242, "funker", "zug"),
    besatzung(242, "elw", &["zugfuehrer", "funker"]),
    // Die Sanitäterin der UHS-Gruppe arbeitet in der Turnhalle und sitzt auf keinem Fahrzeug
    // („Ohne Fahrzeug“ im Meldebild); die KTW bleiben ohne Besatzung.
    besatzung(242, "gwsan", &["gruppenfuehrer_san"]),
    besatzung(242, "mtw", &["gruppenfuehrer_bt"]),
    besatzung(242, "lkw", &["truppfuehrer"]),
    personal_an_uhs(241, "gruppenfuehrer_san", "turnhalle"),
    personal_an_uhs(241, "san1", "turnhalle"),
    personal_an_uhs(241, "notarzt", "turnhalle"),
    fms(240, "gwsan", 4),
    s(
        239,
        Vorgang::Verpflegungsstelle(VerpflegungsstelleVorlage {
            schluessel: "feldkueche",
            bezeichnung: "Feldküche Gesamtschule",
            standort: "Gesamtschule Musterstadt, Schulhof",
            punkt: (10.236, 50.959),
            abschnitt: "ea3",
        }),
    ),
    s(
        239,
        Vorgang::Zeitfenster(ZeitfensterVorlage {
            schluessel: "fruehstueck",
            bezeichnung: "Frühstück",
            von_vor_min: 270,
            bis_vor_min: 210,
            bedarf_kraefte: 24,
            bedarf_betreute: 40,
            stellen: &["feldkueche"],
        }),
    ),
    s(
        239,
        Vorgang::Zeitfenster(ZeitfensterVorlage {
            schluessel: "mittag",
            bezeichnung: "Mittagessen",
            von_vor_min: 30,
            bis_vor_min: -90,
            bedarf_kraefte: 26,
            bedarf_betreute: 55,
            stellen: &["feldkueche"],
        }),
    ),
    vollzug(
        238,
        "a_wache",
        "Sanitätswache Marktplatz besetzt, zwei Behandlungsplätze betriebsbereit.",
    ),
    auftrag(
        236,
        "a_uhs",
        "uhs",
        "UHS Turnhalle betriebsbereit machen und Sichtung nach BBK durchführen.",
        Some("Turnhalle Musterstadt"),
    ),
    s(
        234,
        Vorgang::Bereitstellungsraum(BrVorlage {
            bezeichnung: "Parkplatz Stadion Nord",
            abschnitt: "ea3",
            standort: "Stadionstraße, Parkplatz Nord",
        }),
    ),
    person(
        232,
        "Erika",
        "Mustermann",
        "weiblich",
        64,
        "Mühlbachweg 3",
        Some((10.244, 50.953)),
        Some("Unterkühlt, Prellung am Unterarm"),
        Some(Sichtungskategorie::Sk3),
        Some("turnhalle"),
    ),
    fms(230, "ktw1", 4),
    fms(230, "ktw2", 4),
    s(
        228,
        Vorgang::Bezirk(BezirkVorlage {
            schluessel: "muehlbachweg",
            bezeichnung: "Mühlbachweg 1–40",
            abschnitt: "ea2",
            plan_personen: 120,
            plan_erhebung: Erhebung::Geschaetzt,
            sammelstelle: "Wendeplatz Mühlbachweg",
        }),
    ),
    s(
        227,
        Vorgang::Schaden(SchadenVorlage {
            schluessel: "strasse",
            typ: "infrastruktur",
            ausmass: "gross",
            gefahrenart: None,
            ort: "Mühlbachweg zwischen Brücke und Wehr",
            punkt: Some((10.247, 50.953)),
            beschreibung: "Fahrbahn auf 20 m unterspült, Gehweg abgesackt",
        }),
    ),
    s(
        226,
        Vorgang::Stelle(StelleVorlage {
            schluessel: "gesamtschule",
            bezeichnung: "Gesamtschule",
            art: BetreuungsstelleArt::Betreuungsstelle,
            abschnitt: "ea2",
            kapazitaet: 150,
            standort: "Gesamtschule Musterstadt, Aula und Mensa",
        }),
    ),
    person(
        225,
        "Hans",
        "Beispielmann",
        "maennlich",
        71,
        "Mühlbachweg 8",
        Some((10.245, 50.954)),
        Some("Atemnot nach Kälteexposition"),
        Some(Sichtungskategorie::Sk2),
        Some("turnhalle"),
    ),
    material(223, "feldbetten", "betreuung"),
    auftrag(
        222,
        "a_betreuung",
        "betreuung",
        "Betreuungsstelle Gesamtschule einrichten und Aufnahme der Evakuierten vorbereiten.",
        Some("Gesamtschule Musterstadt"),
    ),
    s(
        220,
        Vorgang::StelleInBetrieb {
            stelle: "gesamtschule",
            lage: Some((10.258, 50.960)),
        },
    ),
    vollzug(
        216,
        "a_uhs",
        "UHS Turnhalle betriebsbereit, Sichtung läuft.",
    ),
    // Volle Ausgabe fürs Frühstück (24 + 40 EP) gegen Ende des Fensters: ein abgelaufenes
    // Zeitfenster ohne Ausgabe zählte als Unterdeckung (LLH-2512).
    s(
        214,
        Vorgang::Ausgabe {
            zeitfenster: "fruehstueck",
            stelle: "feldkueche",
            menge: 64,
        },
    ),
    person(
        214,
        "Gisela",
        "Musterfrau",
        "weiblich",
        58,
        "Mühlbachweg 12",
        None,
        Some("Schnittwunde am Bein"),
        Some(Sichtungskategorie::Sk3),
        Some("turnhalle"),
    ),
    erinnerung(
        208,
        "lagebesprechung",
        "Lagebesprechung vorbereiten",
        "Lagekarte und Kräfteübersicht für die Lagebesprechung aktualisieren.",
        120,
    ),
    s(
        205,
        Vorgang::Person(PersonVorlage {
            vorname: "Otto",
            name: "Normalverbraucher",
            geschlecht: "maennlich",
            alter_geschaetzt: 45,
            antreff_ort: "Brückenstraße 2",
            antreff: None,
            zustand: Some("Leichte Schürfwunden"),
            sichtung: Some(Sichtungskategorie::Sk3),
            uhs: None,
            // Halter der Katze (LLH-2316).
            schluessel: Some("otto"),
            anlass: None,
            einheit: None,
            platz: None,
        }),
    ),
    s(
        204,
        Vorgang::Tier(TierVorlage {
            status: "aktiv",
            spezies: "katze",
            rufname: "Minka",
            beschreibung: "Getigert, mit Halsband ohne Marke",
            halter: Some("otto"),
            halter_kontakt: None,
            antreff_ort: "Brückenstraße 2",
        }),
    ),
    vollzug(
        200,
        "a_betreuung",
        "Betreuungsstelle Gesamtschule in Betrieb, 150 Plätze vorbereitet.",
    ),
    person(
        190,
        "Karl",
        "Exempel",
        "maennlich",
        80,
        "Mühlbachweg 21",
        Some((10.247, 50.955)),
        Some("Sturz auf der Treppe, Verdacht auf Hüftfraktur"),
        Some(Sichtungskategorie::Sk2),
        Some("turnhalle"),
    ),
    lage(
        180,
        "Pegel Mühlbach weiter steigend. Die Unterstadt ist in Teilen nur noch mit \
         geländegängigen Fahrzeugen erreichbar.",
    ),
    s(
        179,
        Vorgang::Nachforderung(NachforderungVorlage {
            schluessel: "tauchpumpe",
            art: "Tauchpumpe",
            anzahl: Some(3),
            adressat_kategorie: crate::nachforderung::ADRESSAT_ANDERE_BOS,
            adressat_bezeichnung: Some("THW OV Musterstadt"),
            begruendung: Some("Keller in der Unterstadt lenzen"),
            prioritaet: crate::nachforderung::PRIO_DRINGEND,
        }),
    ),
    s(
        179,
        Vorgang::Schaden(SchadenVorlage {
            schluessel: "keller",
            typ: "umweltschaden",
            ausmass: "mittel",
            gefahrenart: Some("chemische_stoffe"),
            ort: "Mühlbachweg 31, Keller",
            punkt: Some((10.248, 50.955)),
            beschreibung: "Keller unter Wasser, Heizöltank aufgeschwommen, Ölfilm auf dem Wasser",
        }),
    ),
    lage(
        178,
        "Hangrutsch am Kirchberg gemeldet: die Böschung oberhalb der Kirchstraße ist in \
         Bewegung.",
    ),
    s(
        176,
        Vorgang::Gefahrengebiet(GefahrengebietVorlage {
            label: "Hangrutsch Kirchberg",
            ring: RING_KIRCHBERG,
            gefahrentyp: "einsturz",
            schutzobjekt: "sachwerte",
            warnstufe: Warnstufe::Mittel,
            beschreibung: "Böschung in Bewegung, Gebäude der Kirchstraße gefährdet",
        }),
    ),
    s(
        175,
        Vorgang::NachforderungZusage {
            nachforderung: "tauchpumpe",
            rufnamen: &[],
            eintreffen_in_min: -120,
        },
    ),
    entscheidung(
        174,
        "Kirchberg: der Gefahrenbereich wird abgesperrt, Anwohner der Kirchstraße werden \
         informiert.",
    ),
    person(
        172,
        "Frieda",
        "Probe",
        "weiblich",
        34,
        "Mühlbachweg 27",
        None,
        Some("Unterkühlt"),
        Some(Sichtungskategorie::Sk3),
        Some("turnhalle"),
    ),
    s(
        171,
        Vorgang::Tier(TierVorlage {
            status: "vermisst",
            spezies: "hund",
            rufname: "Bello",
            beschreibung: "Labrador, schwarz, rotes Halsband",
            halter: None,
            halter_kontakt: Some("Halterin Frieda Probe, in der UHS Turnhalle"),
            antreff_ort: "Mühlbachweg 27",
        }),
    ),
    s(
        170,
        Vorgang::Stand {
            bezirk: "muehlbachweg",
            evakuiert: 45,
            erhebung: Erhebung::Geschaetzt,
        },
    ),
    person(
        160,
        "Paula",
        "Platzhalter",
        "weiblich",
        88,
        "Mühlbachweg 30",
        None,
        Some("Schwerste Verletzungen nach Sturz, abwartende Behandlung"),
        Some(Sichtungskategorie::Sk4),
        Some("turnhalle"),
    ),
    erinnerung(
        155,
        "abloesung",
        "Ablösung Rettungsstaffel prüfen",
        "Einsatzdauer der Rettungsstaffel prüfen und Ablösung einplanen.",
        45,
    ),
    s(
        151,
        Vorgang::NachforderungStufe {
            nachforderung: "tauchpumpe",
            von: crate::nachforderung::STATUS_ZUGESAGT,
            nach: crate::nachforderung::STATUS_UNTERWEGS,
        },
    ),
    fms(150, "rtw2", 3),
    s(
        150,
        Vorgang::Schicht {
            einheit: "rettung",
            rhythmus_min: 240,
        },
    ),
    s(
        148,
        Vorgang::Belegung {
            stelle: "gesamtschule",
            belegt: 38,
        },
    ),
    person(
        140,
        "Bernd",
        "Vorlage",
        "maennlich",
        52,
        "Brückenstraße 9",
        None,
        Some("Prellungen"),
        Some(Sichtungskategorie::Sk3),
        None,
    ),
    // LLH-2533: Vermisstensuche mit der Rettungshundegruppe (Konzept LLH-2300: A, Z1, S1).
    lagemeldung(
        138,
        "Leitstelle Musterstadt",
        "Angehörige melden einen älteren Anwohner aus dem Mühlbachweg als vermisst, zuletzt \
         vor zwei Stunden am Ufer des Mühlbachs gesehen.",
    ),
    entscheidung(
        136,
        "Einsatzabschnitt Personensuche wird gebildet, Rettungshundegruppe über die Leitstelle \
         alarmiert.",
    ),
    abschnitt(
        135,
        AbschnittVorlage {
            schluessel: "ea4",
            name: "Personensuche",
            kurzbezeichnung: "EA 4",
            ueber: None,
            lagezustand: Some(AbschnittLagezustand::Angespannt),
            abschnittsauftrag: "Suche nach der vermissten Person entlang des Mühlbachs",
            sortier: 40,
            rufname: "Rotkreuz Musterstadt 1/40-1",
            mobil: None,
        },
    ),
    rh_einheit(
        130,
        "rh_gruppe",
        "Rettungshundegruppe",
        "Gruppe",
        None,
        60,
        &[("Gruppenführer", 1)],
    ),
    rh_einheit(
        130,
        "rh_flaeche1",
        "RH-Trupp Fläche 1",
        "Trupp",
        Some("rh_gruppe"),
        61,
        &[("Rettungshundeführer Fläche", 1)],
    ),
    rh_einheit(
        130,
        "rh_flaeche2",
        "RH-Trupp Fläche 2",
        "Trupp",
        Some("rh_gruppe"),
        62,
        &[("Rettungshundeführer Fläche", 1)],
    ),
    rh_einheit(
        130,
        "rh_mantrailing",
        "RH-Trupp Mantrailing",
        "Trupp",
        Some("rh_gruppe"),
        63,
        &[("Rettungshundeführer Mantrailing", 1)],
    ),
    dispo_personal(128, "rh_gf"),
    dispo_personal(128, "rh_hf1"),
    dispo_personal(128, "rh_helfer1"),
    dispo_personal(128, "rh_hf2"),
    dispo_personal(128, "rh_helfer2"),
    dispo_personal(128, "rh_hf3"),
    dispo_personal(128, "rh_helfer3"),
    personal_zu(126, "rh_gf", "rh_gruppe"),
    personal_zu(126, "rh_hf1", "rh_flaeche1"),
    personal_zu(126, "rh_helfer1", "rh_flaeche1"),
    personal_zu(126, "rh_hf2", "rh_flaeche2"),
    personal_zu(126, "rh_helfer2", "rh_flaeche2"),
    personal_zu(126, "rh_hf3", "rh_mantrailing"),
    personal_zu(126, "rh_helfer3", "rh_mantrailing"),
    fms(120, "ktw2", 6),
    erledigt(119, "lagebesprechung"),
    entscheidung(
        118,
        "KTW Musterstadt 85-2 wegen Wasserschaden an der Elektrik außer Betrieb. Transporte \
         übernimmt RTW Musterstadt 83-2.",
    ),
    s(
        117,
        Vorgang::Nachforderung(NachforderungVorlage {
            schluessel: "betreuung",
            art: "Betreuungsgruppe",
            anzahl: Some(1),
            adressat_kategorie: crate::nachforderung::ADRESSAT_UEBERGEORDNET,
            adressat_bezeichnung: Some("Kreisverband Musterstadt"),
            begruendung: Some("Notunterkunft Gesamtschule, weitere Evakuierte erwartet"),
            prioritaet: crate::nachforderung::PRIO_NORMAL,
        }),
    ),
    s(
        113,
        Vorgang::NachforderungStufe {
            nachforderung: "tauchpumpe",
            von: crate::nachforderung::STATUS_UNTERWEGS,
            nach: crate::nachforderung::STATUS_EINGETROFFEN,
        },
    ),
    s(
        112,
        Vorgang::Meldung(MeldungVorlage {
            absender: "Rettungsstaffel",
            empfaenger: Some("Einsatzleitung"),
            meldeweg: "funk",
            inhalt: "Kellerabgang Mühlbachweg 34: eine schwer verletzte Person geborgen, \
                     Transport in die UHS Turnhalle.",
            meldungsart: crate::meldung::ART_SOFORTMELDUNG,
            prioritaet: crate::meldung::PRIO_SOFORT,
            richtung: crate::meldung::RICHTUNG_INTERN,
            einheit: None,
            bestaetigt: true,
        }),
    ),
    person(
        110,
        "Ida",
        "Muster",
        "weiblich",
        41,
        "Mühlbachweg 34",
        Some((10.249, 50.956)),
        Some("Bewusstlos, Verdacht auf Schädel-Hirn-Trauma"),
        Some(Sichtungskategorie::Sk1),
        Some("turnhalle"),
    ),
    s(
        108,
        Vorgang::NachforderungZusage {
            nachforderung: "betreuung",
            rufnamen: &["Rotkreuz Kreisverband 2/20-1"],
            eintreffen_in_min: 45,
        },
    ),
    s(
        105,
        Vorgang::MaterialStatus {
            material: "sanrucksack",
            status: MaterialStatus::DesinfektionNoetig,
        },
    ),
    handstatus_label(101, "rh_mantrailing", STATUS_SUCHE),
    handstatus_label(101, "rh_flaeche2", STATUS_SUCHE),
    rueckmeldung(
        100,
        "Logistiktrupp",
        "logistik",
        "Beleuchtungssatz an der Gesamtschule aufgebaut, Rückkehr zum Bereitstellungsraum.",
    ),
    s(
        99,
        Vorgang::SchadenUebergabe {
            schaden: "strasse",
            an: "Bauhof Musterstadt",
        },
    ),
    person(
        95,
        "Moritz",
        "Beispiel",
        "maennlich",
        9,
        "Mühlbachweg 36",
        None,
        Some("Platzwunde am Kopf, ansprechbar"),
        Some(Sichtungskategorie::Sk2),
        Some("turnhalle"),
    ),
    fms(90, "ktw1", 2),
    auftrag(
        85,
        "a_strom",
        "logistik",
        "Stromerzeuger 8 kVA zur UHS Turnhalle verlegen und anschließen.",
        Some("Turnhalle Musterstadt"),
    ),
    person(
        75,
        "Luise",
        "Exempel",
        "weiblich",
        27,
        "Brückenstraße 14",
        None,
        Some("Verstauchung Sprunggelenk"),
        Some(Sichtungskategorie::Sk3),
        None,
    ),
    // Leon Muster und Tim Exempel stehen seit Minute 243 ohne Einheit bereit (LLH-2316).
    einheit(
        72,
        "erkundung",
        "Erkundungstrupp Mühlbach",
        "Trupp",
        "ea3",
        50,
    ),
    personal_zu(71, "san2", "erkundung"),
    personal_zu(71, "san3", "erkundung"),
    s(
        70,
        Vorgang::Handstatus {
            einheit: "erkundung",
            fms: 3,
        },
    ),
    s(
        70,
        Vorgang::Stand {
            bezirk: "muehlbachweg",
            evakuiert: 96,
            erhebung: Erhebung::Gezaehlt,
        },
    ),
    s(
        69,
        Vorgang::Handstatus {
            einheit: "rh_mantrailing",
            fms: 4,
        },
    ),
    lagemeldung(
        65,
        "Leitstelle Musterstadt",
        "Wetterdienst: Unwetterwarnung für Musterstadt bis in die Abendstunden verlängert.",
    ),
    s(
        62,
        Vorgang::Handstatus {
            einheit: "erkundung",
            fms: 4,
        },
    ),
    s(
        60,
        Vorgang::SchichtVollzug {
            einheit: "logistik",
            abloeser: "erkundung",
            folge_rhythmus_min: 480,
        },
    ),
    lage(
        60,
        "Lage in EA 1.1 kritisch: Aufnahmekapazität der UHS Turnhalle nahezu erschöpft, \
         weitere Betroffene angekündigt.",
    ),
    s(60, Vorgang::Lagebericht(LAGEBERICHT)),
    s(
        59,
        Vorgang::Nachforderung(NachforderungVorlage {
            schluessel: "rtw",
            art: "RTW",
            anzahl: Some(2),
            adressat_kategorie: crate::nachforderung::ADRESSAT_LEITSTELLE,
            adressat_bezeichnung: Some("Leitstelle Musterstadt"),
            begruendung: Some("Transportkapazität für die UHS Turnhalle, KTW 85-2 ausgefallen"),
            prioritaet: crate::nachforderung::PRIO_DRINGEND,
        }),
    ),
    auftrag(
        55,
        "a_erkundung",
        "zug",
        "Erkundung Kirchberg: Hangbereich oberhalb der Kirchstraße beobachten und \
         Veränderungen sofort melden.",
        Some("Kirchstraße"),
    ),
    handstatus_label(51, "rh_flaeche2", STATUS_PAUSE),
    rueckmeldung(
        50,
        "RH-Trupp Fläche 2",
        "rh_flaeche2",
        "Westufer bis zum Wehr abgesucht, ohne Befund. Hund in Ruhezeit.",
    ),
    person(
        50,
        "Emil",
        "Unbekannt",
        "unbekannt",
        30,
        "Brückenstraße, Höhe Bushaltestelle",
        None,
        None,
        None,
        None,
    ),
    // Nach der Übernahme der Logistik: ohne sie wäre der Erkundungstrupp (Eintreffen vor 62 min)
    // beim Import schon überfällig; so wird er es erst 15 min danach (LLH-2512).
    rueckmeldung(
        45,
        "Erkundungstrupp Mühlbach",
        "erkundung",
        "Logistik EA 3 übernommen, Stromerzeuger an der UHS Turnhalle läuft.",
    ),
    rueckmeldung(
        45,
        "Sanitätszug Musterstadt",
        "zug",
        "Einsatzleitwagen am Marktplatz, Verbindung zu allen Einheiten steht.",
    ),
    erledigt(44, "abloesung"),
    s(
        40,
        Vorgang::Belegung {
            stelle: "gesamtschule",
            belegt: 71,
        },
    ),
    // Innerhalb der Rückmeldefrist: überfällig ist im Drehbuch nur eine Einheit.
    rueckmeldung(
        38,
        "RH-Trupp Mantrailing",
        "rh_mantrailing",
        "Spur vom Wohnhaus bis zum Mühlbachufer verfolgt, sie endet an der Fußgängerbrücke.",
    ),
    rueckmeldung(
        35,
        "Rettungsstaffel",
        "rettung",
        "RTW Musterstadt 83-2 mit Patientin auf dem Weg ins Krankenhaus, RTW 83-1 am \
         Marktplatz.",
    ),
    entscheidung(
        30,
        "Weitere Sanitätsgruppe über die Leitstelle nachgefordert. Die Betreuung richtet \
         zusätzliche Plätze in der Gesamtschule ein.",
    ),
    // Die nachgeforderte Gruppe ist noch nicht eingetroffen und löst die Rettungsstaffel ab; die
    // UHS-Gruppe betreibt die UHS und taugt nicht als Ablöser (LLH-2512).
    einheit(29, "sangruppe2", "Sanitätsgruppe 2", "Gruppe", "ea1", 25),
    s(
        29,
        Vorgang::SchichtAbloeser {
            einheit: "rettung",
            abloeser: &["sangruppe2"],
        },
    ),
    auftrag(
        27,
        "a_flaeche",
        "rh_flaeche1",
        "Flächensuche am Ostufer des Mühlbachs zwischen Fußgängerbrücke und Wehr, Befund sofort \
         melden.",
        Some("Mühlbach, Ostufer an der Fußgängerbrücke"),
    ),
    handstatus_label(26, "rh_flaeche1", STATUS_SUCHE),
    rueckmeldung(
        25,
        "Betreuungsgruppe",
        "betreuung",
        "Gesamtschule: 71 Personen in Betreuung, Verpflegung für den Abend angefordert.",
    ),
    s(
        22,
        Vorgang::Ausgabe {
            zeitfenster: "mittag",
            stelle: "feldkueche",
            menge: 30,
        },
    ),
    erinnerung(
        20,
        "naechste_lagebesprechung",
        "Nächste Lagebesprechung",
        "Lagebesprechung mit allen Abschnittsleitern im Einsatzleitwagen.",
        -20,
    ),
    // Derselbe Zeitpunkt als Termin am Einsatz (LLH-1752): sonst zeigten die Seite
    // Lagebesprechung und ihr Großbild „kein Termin“, während die Erinnerung läuft.
    lagebesprechung_termin(20, -20),
    rueckmeldung(
        18,
        "Rettungshundegruppe",
        "rh_gruppe",
        "Fläche 1 sucht am Ostufer, Fläche 2 in Ruhezeit, Mantrailing an der Fußgängerbrücke.",
    ),
    rueckmeldung(
        15,
        "Sanitätsgruppe UHS",
        "uhs",
        "UHS Turnhalle: acht Patienten in Behandlung, zwei zum Transport bereit.",
    ),
    lage(
        10,
        "Regen lässt nach, Pegel Mühlbach stagniert. Nächste Lagebesprechung ist angesetzt.",
    ),
];

/// Die Starkregen-Lage (LFH-690) als [`Szenario`].
pub const STARKREGEN: Szenario = Szenario {
    lage: DemoLage::Starkregen,
    einsatz_bezeichnung: EINSATZ_BEZEICHNUNG,
    einsatz_stichwort: EINSATZ_STICHWORT,
    beginn_vor_min: BEGINN_VOR_MIN,
    standort: STANDORT,
    bemerkung: BEMERKUNG,
    fahrzeuge: &FAHRZEUGE,
    personal: &PERSONAL,
    material: &MATERIAL,
    einheiten_vorlagen: &EINHEITEN_VORLAGEN,
    qualifikationen: &QUALIFIKATIONEN,
    einheitenstatus: &EINHEITENSTATUS,
    zeichen_begriffe: &ZEICHEN_BEGRIFFE,
    uebung_drehbuch: Some(include_str!("drehbuch_starkregen.json")),
    schichtmodell: Some(SchichtmodellVorlage {
        bezeichnung: SCHICHTMODELL_BEZEICHNUNG,
        werte: schichtmodell,
    }),
    planung: None,
    einsatzort: Some(EinsatzortVorlage {
        adresse: "Mühlbachweg, 99999 Musterstadt",
        punkt: (10.246, 50.954),
    }),
    lagekennzahlen: &[],
    einsatzplan: &[],
    drehbuch: DREHBUCH,
};

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    fn alle_eindeutig<'a>(werte: impl IntoIterator<Item = &'a str>, was: &str) {
        let mut gesehen = BTreeSet::new();
        for w in werte {
            assert!(gesehen.insert(w), "{was} doppelt: {w}");
        }
    }

    /// Schlüssel und fachliche Kennungen sind je Art eindeutig: ein doppelter Schlüssel
    /// überschriebe
    /// die ID, eine doppelte Kennung ließe den zweiten Eintrag den ersten mitbenutzen.
    #[test]
    fn schluessel_und_kennungen_sind_eindeutig() {
        alle_eindeutig(FAHRZEUGE.iter().map(|f| f.schluessel), "Fahrzeug-Schlüssel");
        alle_eindeutig(FAHRZEUGE.iter().map(|f| f.funkrufname), "Funkrufname");
        alle_eindeutig(PERSONAL.iter().map(|p| p.schluessel), "Personal-Schlüssel");
        alle_eindeutig(PERSONAL.iter().map(|p| p.personalnummer), "Personalnummer");
        alle_eindeutig(MATERIAL.iter().map(|m| m.schluessel), "Material-Schlüssel");
        alle_eindeutig(MATERIAL.iter().map(|m| m.bestandsnummer), "Bestandsnummer");
    }

    /// Die Kennungen folgen dem festen Schema.
    #[test]
    fn kennungen_folgen_dem_schema() {
        for (i, p) in PERSONAL.iter().enumerate() {
            assert_eq!(p.personalnummer, format!("DEMO-P-{:03}", i + 1));
        }
        for (i, m) in MATERIAL.iter().enumerate() {
            assert_eq!(m.bestandsnummer, format!("DEMO-M-{:03}", i + 1));
        }
        for f in FAHRZEUGE {
            assert!(
                f.funkrufname.starts_with("Musterstadt "),
                "Funkrufname an Musterstadt gebunden: {}",
                f.funkrufname
            );
        }
    }

    /// `staerke_position` trägt nur Werte, die der CHECK in `0010_personal.sql` erlaubt.
    #[test]
    fn staerke_position_gueltig() {
        for p in PERSONAL {
            assert!(
                ["fuehrer", "unterfuehrer", "mannschaft"].contains(&p.staerke_position),
                "{}: {}",
                p.schluessel,
                p.staerke_position
            );
        }
    }

    #[test]
    fn stammdaten_bedarf_ist_jede_qualifikation_und_jeder_vorlagentyp_einmal() {
        let bedarf = STARKREGEN.katalog_bedarf_stammdaten();
        let mut labels: Vec<&str> = Vec::new();
        let mut typen: Vec<&str> = Vec::new();
        for e in &bedarf {
            match e {
                Katalogeintrag::Qualifikation(l) => {
                    assert!(typen.is_empty(), "Qualifikationen stehen vorn: {bedarf:?}");
                    labels.push(l);
                }
                Katalogeintrag::Einheitstyp(t) => typen.push(t),
                andere => panic!("Stammdaten brauchen Qualifikationen und Typen: {andere:?}"),
            }
        }
        alle_eindeutig(labels.iter().copied(), "Qualifikation im Bedarf");
        alle_eindeutig(typen.iter().copied(), "Einheitstyp im Bedarf");
        for p in PERSONAL {
            for q in p.qualifikationen {
                assert!(labels.contains(q), "{q} fehlt im Bedarf");
            }
        }
        for v in EINHEITEN_VORLAGEN {
            assert!(typen.contains(&v.typ), "{} fehlt im Bedarf", v.typ);
        }
    }

    /// Die Demo-Vorlagen verweisen nur auf vorhandene Schlüssel, Eltern stehen vor ihren Kindern,
    /// ein Fahrzeug oder eine Person steht im Baum höchstens einmal, und die Fahrzeugbindung einer
    /// Person zeigt auf ein Fahrzeug derselben Vorlage — sonst lehnte das Repo den Import ab.
    #[test]
    fn demo_vorlagen_sind_in_sich_stimmig() {
        alle_eindeutig(
            EINHEITEN_VORLAGEN.iter().map(|v| v.schluessel),
            "Vorlagen-Schlüssel",
        );
        alle_eindeutig(EINHEITEN_VORLAGEN.iter().map(|v| v.name), "Vorlagen-Name");
        let mut frueher = BTreeSet::new();
        for v in EINHEITEN_VORLAGEN {
            if let Some(u) = v.ueber {
                assert!(
                    frueher.contains(u),
                    "{}: {u} steht nicht davor",
                    v.schluessel
                );
            }
            frueher.insert(v.schluessel);
            for f in v.fahrzeuge {
                assert!(FAHRZEUGE.iter().any(|x| x.schluessel == *f), "Fahrzeug {f}");
            }
            for p in v.personal {
                assert!(
                    PERSONAL.iter().any(|x| x.schluessel == p.personal),
                    "{}",
                    p.personal
                );
                if let Some(f) = p.fahrzeug {
                    assert!(
                        v.fahrzeuge.contains(&f),
                        "{}: {f} nicht in der Vorlage",
                        p.personal
                    );
                }
            }
        }
        // Beide Vorlagen bilden einen Baum: alles darin höchstens einmal.
        alle_eindeutig(
            EINHEITEN_VORLAGEN
                .iter()
                .flat_map(|v| v.fahrzeuge.iter().copied()),
            "Fahrzeug im Vorlagen-Baum",
        );
        alle_eindeutig(
            EINHEITEN_VORLAGEN
                .iter()
                .flat_map(|v| v.personal.iter().map(|p| p.personal)),
            "Person im Vorlagen-Baum",
        );
        assert_eq!(EINHEITEN_VORLAGEN[0].name, "Sanitätszug Musterstadt");
        assert_eq!(EINHEITEN_VORLAGEN[1].name, "Rettungsstaffel");
        assert_eq!(EINHEITEN_VORLAGEN[1].ueber, Some("san_zug"));
    }

    /// Zeitfolge: `vor_min` fällt nicht streng, der erste Schritt liegt nicht vor dem
    /// Einsatzbeginn,
    /// der letzte vor dem Importzeitpunkt (nichts in der Zukunft).
    #[test]
    fn drehbuch_steht_in_zeitfolge() {
        for lage in DemoLage::ALLE {
            let sz = lage.szenario();
            let drehbuch = sz.drehbuch;
            assert!(!drehbuch.is_empty());
            for paar in drehbuch.windows(2) {
                assert!(
                    paar[0].vor_min >= paar[1].vor_min,
                    "Zeitfolge verletzt: {:?} vor {:?}",
                    paar[0],
                    paar[1]
                );
            }
            assert!(drehbuch[0].vor_min <= sz.beginn_vor_min);
            assert!(drehbuch[drehbuch.len() - 1].vor_min > 0);
        }
    }

    /// Jeder Schlüssel, auf den ein Schritt verweist, ist vorher definiert: Stammdaten in den
    /// Listen oben, Abschnitte und Einheiten in einem früheren Schritt, ein Fahrzeug vor
    /// Zuordnung und Status disponiert. Jedes Objekt entsteht genau einmal.
    #[test]
    fn drehbuch_verweist_nur_auf_frueher_angelegtes() {
        for lage in DemoLage::ALLE {
            verweise_pruefen(lage.szenario());
        }
    }

    fn verweise_pruefen(sz: &Szenario) {
        let mut personen = BTreeSet::new();
        let mut plaetze = BTreeSet::new();
        let mut abschnitte = BTreeSet::new();
        let mut einheiten = BTreeSet::new();
        let mut fahrzeuge = BTreeSet::new();
        let mut personal = BTreeSet::new();
        let mut zugeordnet = BTreeSet::new();
        let mut uhs = BTreeSet::new();
        let mut bezirke = BTreeSet::new();
        let mut stellen = BTreeSet::new();
        let mut in_betrieb = BTreeSet::new();
        let mut auftraege = BTreeSet::new();
        let mut vollzogen = BTreeSet::new();
        let mut erinnerungen = BTreeSet::new();
        let mut erledigt = BTreeSet::new();
        let mut an_uhs = BTreeSet::new();
        let mut nachforderungen = BTreeSet::new();
        let mut verpflegungsstellen = BTreeSet::new();
        let mut zeitfenster = BTreeSet::new();
        let mut schaeden = BTreeSet::new();
        let mut schichten = BTreeSet::new();
        let mut einsatzleiter = 0;
        // Einheit je Fahrzeug und je Kraft, für die Besatzung (D4 von LLH-1025: unter dem
        // Fahrzeug stehen nur Kräfte der eigenen Einheit).
        let mut einheit_von: std::collections::BTreeMap<&str, &str> = Default::default();
        let mut besatzung = BTreeSet::new();
        let mut material = BTreeSet::new();
        for schritt in sz.drehbuch {
            match schritt.vorgang {
                Vorgang::PersonalZuEinheit {
                    personal: p,
                    einheit,
                } => {
                    assert!(personal.contains(p), "{p} nicht disponiert");
                    assert!(einheiten.contains(einheit), "{einheit} nicht gebildet");
                    assert!(zugeordnet.insert(p), "{p} doppelt zugeordnet");
                    einheit_von.insert(p, einheit);
                }
                Vorgang::Besatzung {
                    fahrzeug,
                    personal: kraefte,
                } => {
                    assert!(!kraefte.is_empty(), "{fahrzeug}: Besatzung leer");
                    let einheit = einheit_von.get(fahrzeug).copied();
                    assert!(einheit.is_some(), "{fahrzeug} keiner Einheit zugeordnet");
                    for p in kraefte {
                        assert_eq!(
                            einheit_von.get(p).copied(),
                            einheit,
                            "{p} nicht in der Einheit von {fahrzeug}"
                        );
                        assert!(besatzung.insert(*p), "{p} doppelt als Besatzung");
                    }
                }
                Vorgang::MaterialDisponieren {
                    material: m,
                    einheit,
                } => {
                    assert!(
                        sz.material.iter().any(|v| v.schluessel == m),
                        "Material {m}"
                    );
                    assert!(einheiten.contains(einheit), "{einheit} nicht gebildet");
                    assert!(material.insert(m), "{m} doppelt disponiert");
                }
                Vorgang::MaterialStatus { material: m, .. } => {
                    assert!(material.contains(m), "{m} nicht disponiert");
                }
                Vorgang::PersonalAnUhs {
                    personal: p,
                    uhs: u,
                } => {
                    assert!(personal.contains(p), "{p} nicht disponiert");
                    assert!(uhs.contains(u), "{u} vor {p}");
                    assert!(an_uhs.insert(p), "{p} doppelt an einer UHS");
                }
                Vorgang::Einsatzleiter { personal: p } => {
                    assert!(personal.contains(p), "{p} nicht disponiert");
                    einsatzleiter += 1;
                }
                Vorgang::Gefahrengebiet(v) => assert!(v.ring.len() >= 3, "{}", v.label),
                Vorgang::Uhs(v) => {
                    assert!(abschnitte.contains(v.abschnitt), "{}", v.abschnitt);
                    assert!(uhs.insert(v.schluessel), "{} doppelt", v.schluessel);
                    for p in v.plaetze {
                        assert!(
                            plaetze.insert((v.schluessel, p.bezeichnung)),
                            "{}",
                            p.bezeichnung
                        );
                    }
                }
                Vorgang::Bereitstellungsraum(v) => {
                    assert!(abschnitte.contains(v.abschnitt), "{}", v.abschnitt)
                }
                Vorgang::Person(v) => {
                    if let Some(u) = v.uhs {
                        assert!(uhs.contains(u), "{u} vor {}", v.name);
                    }
                    if let Some(e) = v.einheit {
                        assert!(einheiten.contains(e), "{e} vor {}", v.name);
                    }
                    if let Some(k) = v.schluessel {
                        assert!(personen.insert(k), "Person {k} doppelt");
                    }
                    if let Some(p) = v.platz {
                        let u = v.uhs.expect("Platz nur mit UHS");
                        assert!(
                            plaetze.contains(&(u, p)),
                            "Platz {p} nicht in {u} ({})",
                            v.name
                        );
                    }
                }
                Vorgang::Verbleib(v) => {
                    assert!(personen.contains(v.person), "{} nicht erfasst", v.person);
                    if let Some(f) = v.fahrzeug {
                        assert!(fahrzeuge.contains(f), "{f} nicht disponiert");
                    }
                }
                Vorgang::Bezirk(v) => {
                    assert!(abschnitte.contains(v.abschnitt), "{}", v.abschnitt);
                    assert!(bezirke.insert(v.schluessel), "{} doppelt", v.schluessel);
                }
                Vorgang::Stand { bezirk, .. } => assert!(bezirke.contains(bezirk), "{bezirk}"),
                Vorgang::Stelle(v) => {
                    assert!(abschnitte.contains(v.abschnitt), "{}", v.abschnitt);
                    assert!(stellen.insert(v.schluessel), "{} doppelt", v.schluessel);
                }
                Vorgang::StelleInBetrieb { stelle, .. } => {
                    assert!(stellen.contains(stelle), "{stelle}");
                    assert!(in_betrieb.insert(stelle), "{stelle} doppelt in Betrieb");
                }
                Vorgang::Belegung { stelle, .. } => {
                    assert!(in_betrieb.contains(stelle), "{stelle} nicht in Betrieb")
                }
                Vorgang::Meldung(v) => {
                    if let Some(e) = v.einheit {
                        assert!(einheiten.contains(e), "{e} nicht gebildet");
                    }
                }
                Vorgang::Auftrag(v) => {
                    assert!(einheiten.contains(v.einheit), "{}", v.einheit);
                    assert!(auftraege.insert(v.schluessel), "{} doppelt", v.schluessel);
                }
                Vorgang::AuftragVollzug { auftrag, meldung } => {
                    assert!(auftraege.contains(auftrag), "{auftrag} nicht erteilt");
                    assert!(vollzogen.insert(auftrag), "{auftrag} doppelt vollzogen");
                    assert!(!meldung.trim().is_empty());
                }
                Vorgang::Befehl(_) | Vorgang::Lagebericht(_) => {}
                Vorgang::Erinnerung(v) => {
                    assert!(
                        erinnerungen.insert(v.schluessel),
                        "{} doppelt",
                        v.schluessel
                    )
                }
                Vorgang::ErinnerungErledigt { erinnerung } => {
                    assert!(erinnerungen.contains(erinnerung), "{erinnerung}");
                    assert!(erledigt.insert(erinnerung), "{erinnerung} doppelt erledigt");
                }
                Vorgang::LagebesprechungTermin { .. } => {}
                Vorgang::Abschnitt(v) => {
                    if let Some(ueber) = v.ueber {
                        assert!(abschnitte.contains(ueber), "{ueber} vor {}", v.schluessel);
                    }
                    assert!(abschnitte.insert(v.schluessel), "{} doppelt", v.schluessel);
                }
                Vorgang::Einheit(v) => {
                    assert!(abschnitte.contains(v.abschnitt), "{}", v.abschnitt);
                    if let Some(ueber) = v.ueber {
                        assert!(einheiten.contains(ueber), "{ueber} vor {}", v.schluessel);
                    }
                    assert!(einheiten.insert(v.schluessel), "{} doppelt", v.schluessel);
                }
                Vorgang::FahrzeugDisponieren { fahrzeug } => {
                    assert!(sz.fahrzeuge.iter().any(|f| f.schluessel == fahrzeug));
                    assert!(fahrzeuge.insert(fahrzeug), "{fahrzeug} doppelt disponiert");
                }
                Vorgang::FahrzeugZuEinheit { fahrzeug, einheit } => {
                    assert!(fahrzeuge.contains(fahrzeug), "{fahrzeug} nicht disponiert");
                    assert!(einheiten.contains(einheit), "{einheit} nicht gebildet");
                    einheit_von.insert(fahrzeug, einheit);
                }
                Vorgang::FmsStatus { fahrzeug, fms } => {
                    assert!(fahrzeuge.contains(fahrzeug), "{fahrzeug} nicht disponiert");
                    assert!((0..=9).contains(&fms), "FMS {fms}");
                }
                Vorgang::PersonalDisponieren { personal: p } => {
                    assert!(sz.personal.iter().any(|v| v.schluessel == p));
                    assert!(personal.insert(p), "{p} doppelt disponiert");
                }
                Vorgang::Etb { inhalt, .. } => assert!(!inhalt.trim().is_empty()),
                Vorgang::Nachforderung(v) => {
                    assert!(crate::nachforderung::prioritaet_gueltig(v.prioritaet));
                    assert!(crate::nachforderung::adressat_kategorie_gueltig(
                        v.adressat_kategorie
                    ));
                    assert!(
                        nachforderungen.insert(v.schluessel),
                        "{} doppelt",
                        v.schluessel
                    );
                }
                Vorgang::NachforderungZusage { nachforderung, .. }
                | Vorgang::NachforderungStufe { nachforderung, .. } => {
                    assert!(nachforderungen.contains(nachforderung), "{nachforderung}");
                }
                Vorgang::Verpflegungsstelle(v) => {
                    assert!(abschnitte.contains(v.abschnitt), "{}", v.abschnitt);
                    assert!(verpflegungsstellen.insert(v.schluessel), "{}", v.schluessel);
                }
                Vorgang::Zeitfenster(v) => {
                    assert!(
                        v.von_vor_min > v.bis_vor_min,
                        "{}: Ende vor Beginn",
                        v.bezeichnung
                    );
                    for st in v.stellen {
                        assert!(verpflegungsstellen.contains(st), "{st}");
                    }
                    assert!(zeitfenster.insert(v.schluessel), "{}", v.schluessel);
                }
                Vorgang::Ausgabe {
                    zeitfenster: z,
                    stelle,
                    ..
                } => {
                    assert!(zeitfenster.contains(z), "{z}");
                    assert!(verpflegungsstellen.contains(stelle), "{stelle}");
                }
                Vorgang::Tier(v) => {
                    assert!(
                        crate::tier::Spezies::parse(v.spezies).is_some(),
                        "{}",
                        v.spezies
                    );
                    assert!(
                        crate::tier::TierStatus::parse(v.status).is_some(),
                        "{}",
                        v.status
                    );
                    if let Some(h) = v.halter {
                        assert!(personen.contains(h), "Halter {h}");
                    }
                }
                Vorgang::Schaden(v) => {
                    assert!(
                        crate::schaden::SchadenTyp::parse(v.typ).is_some(),
                        "{}",
                        v.typ
                    );
                    assert!(
                        crate::schaden::Ausmass::parse(v.ausmass).is_some(),
                        "{}",
                        v.ausmass
                    );
                    if let Some(g) = v.gefahrenart {
                        assert!(crate::gefahr::Gefahrentyp::parse(g).is_some(), "{g}");
                    }
                    assert!(schaeden.insert(v.schluessel), "{}", v.schluessel);
                }
                Vorgang::SchadenUebergabe { schaden, .. } => {
                    assert!(schaeden.contains(schaden), "{schaden}");
                }
                Vorgang::Handstatus { einheit, fms } => {
                    assert!(einheiten.contains(einheit), "{einheit} nicht gebildet");
                    assert!((0..=9).contains(&fms), "FMS {fms}");
                }
                Vorgang::HandstatusLabel { einheit, status } => {
                    assert!(einheiten.contains(einheit), "{einheit} nicht gebildet");
                    assert!(
                        STARKREGEN.einheitenstatus.iter().any(|s| s.label == status),
                        "Status {status} bringt die Lage nicht mit"
                    );
                }
                Vorgang::Schicht { einheit, .. } => {
                    assert!(einheiten.contains(einheit), "{einheit} nicht gebildet");
                    assert!(schichten.insert(einheit), "{einheit}: zweite Schicht");
                }
                Vorgang::SchichtAbloeser { einheit, abloeser } => {
                    assert!(schichten.contains(einheit), "{einheit} ohne Schicht");
                    for a in abloeser {
                        assert!(einheiten.contains(a), "{a} nicht gebildet");
                    }
                }
                Vorgang::SchichtVollzug {
                    einheit, abloeser, ..
                } => {
                    assert!(schichten.remove(einheit), "{einheit} ohne Schicht");
                    assert!(einheiten.contains(abloeser), "{abloeser} nicht gebildet");
                    schichten.insert(abloeser);
                }
            }
        }
        // Ein zweiter Schritt schriebe eine Übergabe statt der Übernahme (LLH-1169).
        assert_eq!(einsatzleiter, 1, "genau ein Einsatzleiter");
    }

    /// Das Meldebild zeigt in der Demo einen Kräftebaum (LLH-1230): ein Zug mit zwei
    /// Untereinheiten, Fahrzeuge mit Besatzung, eine Kraft „Ohne Fahrzeug“ in einer Einheit mit
    /// Fahrzeugen und ein Posten mit Ausfall (Status mit Rolle `alarm` oder `achtung`).
    #[test]
    fn drehbuch_traegt_den_kraeftebaum() {
        let mut ueber: Vec<(&str, &str)> = Vec::new();
        let mut einheit_von: std::collections::BTreeMap<&str, &str> = Default::default();
        let mut mit_fahrzeug = BTreeSet::new();
        let mut besatzung = BTreeSet::new();
        let mut ausfall = Vec::new();
        for schritt in DREHBUCH {
            match schritt.vorgang {
                Vorgang::Einheit(EinheitSchritt {
                    schluessel,
                    ueber: Some(u),
                    ..
                }) => ueber.push((u, schluessel)),
                Vorgang::FahrzeugZuEinheit { einheit, .. } => {
                    mit_fahrzeug.insert(einheit);
                }
                Vorgang::PersonalZuEinheit { personal, einheit } => {
                    einheit_von.insert(personal, einheit);
                }
                Vorgang::Besatzung { personal, .. } => besatzung.extend(personal.iter().copied()),
                Vorgang::MaterialStatus { material, status } => {
                    if matches!(
                        status,
                        MaterialStatus::Defekt
                            | MaterialStatus::Verbraucht
                            | MaterialStatus::DesinfektionNoetig
                    ) {
                        ausfall.push(material);
                    }
                }
                _ => {}
            }
        }
        assert_eq!(
            ueber,
            vec![
                ("zug", "rettung"),
                ("zug", "uhs"),
                ("rh_gruppe", "rh_flaeche1"),
                ("rh_gruppe", "rh_flaeche2"),
                ("rh_gruppe", "rh_mantrailing"),
            ],
            "zwei Untereinheiten unter dem Zug, drei Trupps unter der Rettungshundegruppe"
        );
        assert!(besatzung.len() >= 2, "Besatzung: {besatzung:?}");
        let ohne_fahrzeug: Vec<_> = einheit_von
            .iter()
            .filter(|(p, e)| mit_fahrzeug.contains(*e) && !besatzung.contains(*p))
            .map(|(p, _)| *p)
            .collect();
        assert_eq!(ohne_fahrzeug, vec!["san1"], "„Ohne Fahrzeug“");
        assert_eq!(ausfall, vec!["sanrucksack"], "Posten mit Ausfall");
    }

    /// Der Einsatz-Bedarf folgt dem Drehbuch: jeder Einheitstyp und jeder FMS-Anker, der
    /// vorkommt, dazu die beiden `gebunden`-Kategorien der Dispositionen, die Qualifikationen
    /// aus dem Soll der Einheiten und die Handstatus nach Namen (ADR-0174).
    #[test]
    fn einsatz_bedarf_folgt_dem_drehbuch() {
        let bedarf = STARKREGEN.katalog_bedarf_einsatz();
        for erwartet in [
            Katalogeintrag::Einheitstyp("Zug"),
            Katalogeintrag::Einheitstyp("Staffel"),
            Katalogeintrag::Einheitstyp("Gruppe"),
            Katalogeintrag::Einheitstyp("Trupp"),
            Katalogeintrag::FahrzeugstatusFms(2),
            Katalogeintrag::FahrzeugstatusFms(3),
            Katalogeintrag::FahrzeugstatusFms(4),
            Katalogeintrag::FahrzeugstatusFms(6),
            Katalogeintrag::FahrzeugstatusKategorie(StatusKategorie::Gebunden),
            Katalogeintrag::PersonalstatusKategorie(StatusKategorie::Gebunden),
            Katalogeintrag::Qualifikation("Gruppenführer"),
            Katalogeintrag::Qualifikation("Rettungshundeführer Fläche"),
            Katalogeintrag::Qualifikation("Rettungshundeführer Mantrailing"),
            Katalogeintrag::FahrzeugstatusLabel(STATUS_SUCHE),
            Katalogeintrag::FahrzeugstatusLabel(STATUS_PAUSE),
        ] {
            assert!(bedarf.contains(&erwartet), "{erwartet:?} fehlt");
        }
        assert_eq!(bedarf.len(), 15, "jeder Eintrag einmal: {bedarf:?}");
    }

    /// Fachwerte, die der Handler als 400/422 abwiese, prüft schon der Datentest: gültige
    /// Gefahren-Kombination, Geschlecht, Meldungs-Enums, Abschnitte der Vorlagen.
    #[test]
    fn fachwerte_sind_gueltig() {
        for schritt in DemoLage::ALLE.iter().flat_map(|l| l.szenario().drehbuch) {
            match schritt.vorgang {
                Vorgang::Gefahrengebiet(v) => {
                    assert!(crate::gefahr::Gefahrentyp::parse(v.gefahrentyp).is_some());
                    assert!(crate::gefahr::Schutzobjekt::parse(v.schutzobjekt).is_some());
                    assert!(
                        crate::gefahr::kombination_gueltig(v.gefahrentyp, v.schutzobjekt),
                        "{}",
                        v.label
                    );
                }
                Vorgang::Person(v) => {
                    assert!(crate::person::Geschlecht::parse(v.geschlecht).is_some());
                }
                Vorgang::Verbleib(v) => {
                    // Dieselben Paarungsregeln wie die Route (LLH-1332, LLH-1568).
                    crate::person::pruefung::pruefe_fahrer_angabe(
                        v.art,
                        v.status,
                        v.durch,
                        v.fahrzeug.map(|_| 0),
                    )
                    .unwrap_or_else(|e| panic!("{}: {e:?}", v.person));
                    crate::person::pruefung::pruefe_verbleib_angaben(
                        v.art,
                        v.status,
                        v.durch,
                        &crate::person::pruefung::VerbleibAngaben {
                            einsatznummer: v.einsatznummer.map(str::to_string),
                            entlassen_an: v.entlassen_an,
                            gegen_rat: v.gegen_rat,
                            unterschrift: v.unterschrift,
                        },
                    )
                    .unwrap_or_else(|e| panic!("{}: {e:?}", v.person));
                    if let Some(n) = v.einsatznummer {
                        assert!(n.chars().count() <= crate::person::EINSATZNUMMER_MAX);
                    }
                }
                Vorgang::Meldung(v) => {
                    assert!(crate::meldung::meldungsart_gueltig(v.meldungsart));
                    assert!(crate::meldung::prioritaet_gueltig(v.prioritaet));
                    assert!(crate::meldung::richtung_gueltig(v.richtung));
                    assert!(crate::etb::MeldeWeg::parse(v.meldeweg).is_some());
                }
                Vorgang::Befehl(d) => {
                    let v = crate::befehl::vorlage(d.vorlage).expect("Befehlsvorlage");
                    for (k, _) in d.abschnitte {
                        assert!(v.abschnitte.iter().any(|a| a.schluessel == *k), "{k}");
                    }
                }
                Vorgang::Lagebericht(d) => {
                    let v = crate::lagebericht::vorlage(d.vorlage).expect("Berichtsvorlage");
                    for (k, _) in d.abschnitte {
                        assert!(v.abschnitte.iter().any(|a| a.schluessel == *k), "{k}");
                    }
                }
                _ => {}
            }
        }
    }

    /// Alarmbudget und Zeitachse: jede Sofortmeldung ist bestätigt, keine Erinnerung wird vor ihrer
    /// Fälligkeit erledigt, und in der Zukunft liegt genau eine offene Erinnerung.
    #[test]
    fn kein_alarm_und_nur_eine_erinnerung_in_der_zukunft() {
        let mut faellig = std::collections::BTreeMap::new();
        let mut erledigt = BTreeSet::new();
        for schritt in DREHBUCH {
            match schritt.vorgang {
                Vorgang::Meldung(v) => {
                    let sofort = v.meldungsart == crate::meldung::ART_SOFORTMELDUNG
                        || v.prioritaet == crate::meldung::PRIO_SOFORT;
                    if sofort {
                        assert!(v.bestaetigt, "Sofortmeldung unbestätigt: {}", v.inhalt);
                        assert!(
                            schritt.vor_min > crate::meldung::BESTAETIGUNG_FRIST_DEFAULT_MIN,
                            "Frist liegt in der Zukunft"
                        );
                    }
                }
                Vorgang::Erinnerung(v) => {
                    faellig.insert(v.schluessel, v.faellig_vor_min);
                }
                Vorgang::ErinnerungErledigt { erinnerung } => {
                    assert!(
                        schritt.vor_min <= faellig[erinnerung],
                        "{erinnerung} vor der Fälligkeit erledigt"
                    );
                    erledigt.insert(erinnerung);
                }
                _ => {}
            }
        }
        let zukunft: Vec<_> = faellig.iter().filter(|(_, v)| **v < 0).collect();
        assert_eq!(zukunft.len(), 1, "{zukunft:?}");
        assert!(!erledigt.contains(zukunft[0].0));
        for (k, v) in &faellig {
            if *v >= 0 {
                assert!(erledigt.contains(k), "vergangene Erinnerung {k} offen");
            }
        }
    }
}
