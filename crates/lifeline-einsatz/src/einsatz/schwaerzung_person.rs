//! Personenbezüge der Schwärzung (LFH-751, Spec `aufbewahrung-loeschersuchen`).
//!
//! Die Registry [`TABELLEN`](super::schwaerzung_registry::TABELLEN) sagt, WELCHE Spalte eines
//! Einsatzes personenbezogen ist; sie kennt aber nur das Scoping auf einen ganzen Einsatz. Ein
//! Löschersuchen nach Art. 17 trifft genau eine Person. [`PERSONENBEZUEGE`] sagt dafür je
//! Personenart, über welche Spalte eine Zeile zu dieser Person gehört und welche ihrer
//! Scrub-Spalten an der Person hängen (`Mit`) und welche nicht (`Ohne(Grund)`).
//!
//! **Teilmenge des Einsatz-Scrubs:** [`scrubbe_person`] schreibt nur `Mit`-Spalten, mit der
//! Strategie aus `TABELLEN`, eingegrenzt auf den Bezug UND das Einsatz-Scoping der Tabelle UND
//! ihren Zeilenfilter. Eine `Retain`-Spalte kann nie `Mit` sein (Guard), der Personen-Scrub
//! entfernt also nie etwas, was die Schwärzung des Einsatzes behält.
//!
//! **Vollständigkeit:** die Guards in `tests` prüfen gegen `pragma_foreign_key_list`, dass jede
//! FK-Spalte einer einsatz-scoped Tabelle, die auf die Wurzel einer Personenart zeigt, hier als
//! Bezug steht und jede ihrer Scrub-Spalten genau eine Markierung trägt. Eine neue Tabelle mit
//! Personenverweis und Freitext macht damit einen Test rot, statt still durchzurutschen.
//!
//! **Dateien an der Person** (LFH-757): ein Linker, dessen Zeile die Registry ganz löscht, steht
//! nicht in [`PERSONENBEZUEGE`], sondern in [`PERSONENANHAENGE`]. Der Vollzug löscht dessen
//! Dateien samt Linker, wie die Schwärzung des Einsatzes.
//!
//! Herleitung: `openspec/changes/archive/2026-10-02-lfh-751-sofort-schwaerzung-auf-antrag/design.md`, D5.

use super::repo::SCHWAERZUNG_PLATZHALTER;
use super::schwaerzung_registry::{
    klassifikation_von, set_zuweisungen, where_klausel, Klassifikation, Strategie, TABELLEN,
};
use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

wire_enum! {
    /// Art einer Person, die ein Löschersuchen nach Art. 17 betreffen kann (LFH-751). Wire ==
    /// [`PersonenArt::as_str`] == `schwaerzung_antrag.ziel_art`, gepinnt in
    /// `tests/enum_wire_kontrakt.rs`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum PersonenArt {
        /// Betroffene im Personenregister (`einsatz_person`).
        Betroffene => "betroffene",
        /// Ad hoc erfasste externe Kraft (`einsatz_personal` ohne Stammdatenbezug).
        ExterneKraft => "externe_kraft",
        /// Anrufende Person am Informationstelefon (`infotelefon_anruf`).
        InfotelefonAnruf => "infotelefon_anruf",
    }
}

impl PersonenArt {
    /// Die Tabelle, deren Zeile die Person ist.
    pub const fn wurzel(self) -> &'static str {
        match self {
            PersonenArt::Betroffene => "einsatz_person",
            PersonenArt::ExterneKraft => "einsatz_personal",
            PersonenArt::InfotelefonAnruf => "infotelefon_anruf",
        }
    }

    /// Pseudonyme Kennung einer Zeile, wie Personensuche, Rückfrage und ETB sie nennen.
    /// Betroffene tragen ihre Registriernummer (`R-042`), die übrigen Arten die Zeilen-ID mit
    /// Präfix (`EK-17`, `IT-5`).
    pub fn kennung(self, id: i64, registrier_nr: Option<i64>) -> String {
        match self {
            PersonenArt::Betroffene => {
                crate::person::registrier_anzeige(registrier_nr.unwrap_or(id))
            }
            PersonenArt::ExterneKraft => format!("EK-{id}"),
            PersonenArt::InfotelefonAnruf => format!("IT-{id}"),
        }
    }

    /// Bezeichnung für Texte (Rückfrage, ETB).
    pub const fn bezeichnung(self) -> &'static str {
        match self {
            PersonenArt::Betroffene => "Betroffene Person",
            PersonenArt::ExterneKraft => "Externe Kraft",
            PersonenArt::InfotelefonAnruf => "Anruf am Informationstelefon",
        }
    }
}

/// Über welche Spalte eine Zeile zur Person gehört.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Bezug {
    /// Die Zeile ist die Person selbst (`WHERE id = ?`).
    SelbstId,
    /// Fremdschlüssel auf die Wurzel der Personenart (`WHERE {spalte} = ?`).
    Spalte(&'static str),
    /// Eine Ebene über einen Datensatz, der die Person führt (LLH-1134): die Zeile gehört zur
    /// Person, wenn ihr `spalte` auf eine Zeile von `eltern` zeigt, deren `fk` die Person ist
    /// (`WHERE {spalte} IN (SELECT id FROM {eltern} WHERE {fk} = ?)`). Beide Kanten prüft der
    /// Guard gegen `pragma_foreign_key_list`.
    Ueber {
        spalte: &'static str,
        eltern: &'static str,
        fk: &'static str,
    },
}

/// Ob eine Scrub-Spalte an der Person hängt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Markierung {
    /// Personengebunden: der Personen-Scrub entfernt sie.
    Mit,
    /// Nicht personengebunden: bleibt bis zur Schwärzung des Einsatzes. Der Text begründet,
    /// warum der Wert nicht (nur) diese Person betrifft.
    Ohne(&'static str),
}

/// Ein Bezug einer Tabelle auf eine Personenart samt Markierung ihrer Scrub-Spalten.
#[derive(Debug, Clone, Copy)]
pub struct PersonenBezug {
    pub art: PersonenArt,
    pub tabelle: &'static str,
    pub bezug: Bezug,
    pub spalten: &'static [(&'static str, Markierung)],
}

use Markierung::{Mit, Ohne};

const O_TIER: &str = "beschreibt das Tier bzw. seinen Fund, nicht den Halter";
const O_UEBERGABE: &str = "Empfängerin der Übergabe, nicht die geschädigte Person";
const O_OBJEKT: &str = "beschreibt Abschnitt bzw. Einheit, nicht die führende Person";
const O_BESTAETIGT: &str = "Name der bestätigenden Einsatzkraft, nicht der betroffenen Person";
const O_BEHANDELT: &str = "beschreibt die betroffene Person, nicht die bestätigende Kraft";
const O_SICHTENDE: &str =
    "Name der sichtenden Person aus der Helfer-App (LLH-2444), weder Betroffene noch Einsatzkraft";
const O_FUEHRUNGSSTELLE_ORT: &str =
    "Standort der Führungsstelle (LFH-1181), nicht des Einsatzleiters";
const O_NACHFORDERUNG: &str =
    "beschreibt die Anforderung des Rettungsmittels (Führungsvorgang), nicht die Person";
const KEINE: &[(&str, Markierung)] = &[];

/// Alle Personenbezüge. Reihenfolge = Ausführungsreihenfolge (reihenfolgeunabhängig korrekt).
pub const PERSONENBEZUEGE: &[PersonenBezug] = &[
    // ---------- Betroffene ----------
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "einsatz_person",
        bezug: Bezug::SelbstId,
        spalten: &[
            ("name", Mit),
            ("vorname", Mit),
            ("geschlecht", Mit),
            ("geburtsdatum", Mit),
            ("alter_geschaetzt", Mit),
            ("herkunft_adresse", Mit),
            ("antreff_ort", Mit),
            ("melder_kontakt", Mit),
            ("notiz", Mit),
            ("aktueller_verbleib", Mit),
            ("zustand", Mit),
            ("antreff_lat", Mit),
            ("antreff_lon", Mit),
            ("aktuelles_verbleib_ziel", Mit),
            ("pat_nummer", Mit),
            ("transport_fachrichtung", Mit),
            // LLH-2550: der PZC des aktuellen Transportstands.
            ("transport_pzc_indikation", Mit),
            ("transport_pzc_dringlichkeit", Mit),
            // LLH-2552: Marke „aus Sichtung“ und Zielklinik des aktuellen Transportstands.
            ("transport_pzc_dringlichkeit_aus_sk", Mit),
            ("transport_zielklinik", Mit),
            ("anlass", Mit),
            // LLH-1612: Gesundheitsangabe der Registrierung.
            ("unvertraeglichkeiten", Mit),
        ],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_anlass",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[("anlass", Mit)],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_sichtung",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[
            ("notiz", Mit),
            ("bestaetigt_name", Ohne(O_BESTAETIGT)),
            ("herkunft_name", Ohne(O_SICHTENDE)),
            // Geführte Vorsichtung (LLH-2449): Grund und gestoppte Blutung gehören zur Person.
            ("grund", Mit),
            ("blutung_gestoppt", Mit),
        ],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_transport",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[
            ("fachrichtung", Mit),
            ("pzc_indikation", Mit),
            ("pzc_dringlichkeit", Mit),
            ("pzc_dringlichkeit_aus_sk", Mit),
            ("zielklinik", Mit),
            ("bestaetigt_name", Ohne(O_BESTAETIGT)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_massnahme",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[("bestaetigt_name", Ohne(O_BESTAETIGT))],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_verletzung",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[
            ("x", Mit),
            ("y", Mit),
            ("notiz", Mit),
            ("bestaetigt_name", Ohne(O_BESTAETIGT)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_verlaufsnotiz",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[("text", Mit)],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_verbleib",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[
            ("transportmittel", Mit),
            ("ziel", Mit),
            ("notiz", Mit),
            ("leitstelle_einsatznummer", Mit),
            ("bestaetigt_name", Ohne(O_BESTAETIGT)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_uhs_belegung",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[("notiz", Mit)],
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_abgleich",
        bezug: Bezug::Spalte("vermisst_person_id"),
        spalten: KEINE,
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_abgleich",
        bezug: Bezug::Spalte("gefunden_person_id"),
        spalten: KEINE,
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "person_zugriff_audit",
        bezug: Bezug::Spalte("person_id"),
        spalten: KEINE,
    },
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "uhs_platz",
        bezug: Bezug::Spalte("reserviert_fuer_person_id"),
        spalten: KEINE,
    },
    // LLH-1612: Bezugsperson eines Haushalts der Registrierstelle; der Haushalt trägt nur Nummer
    // und Verweis, Namen und Adressen stehen an den Personen.
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "haushalt",
        bezug: Bezug::Spalte("bezugsperson_id"),
        spalten: KEINE,
    },
    // Die Chip-/Tätowierungsnummer ist im Haustierregister auf den Halter registriert.
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "einsatz_tier",
        bezug: Bezug::Spalte("halter_person_id"),
        spalten: &[
            ("kennzeichnung", Mit),
            ("halter_kontakt", Mit),
            ("antreff_ort", Ohne(O_TIER)),
            ("notiz", Ohne(O_TIER)),
            ("abschluss_ziel", Ohne(O_TIER)),
        ],
    },
    // Der Schadensort ist faktisch die Adresse der geschädigten Person, die Beschreibung trägt
    // dieselben Angaben.
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "einsatz_schaden",
        bezug: Bezug::Spalte("geschaedigt_person_id"),
        spalten: &[
            ("ort", Mit),
            ("beschreibung", Mit),
            ("geschaedigt_kontakt", Mit),
            ("uebergeben_an", Ohne(O_UEBERGABE)),
        ],
    },
    // Rettungsmittel für eine Person (LLH-1573, design.md D8): die Einsatznummer der Leitstelle
    // führt dort zum Transport dieser Person; die übrigen Freitexte gehören zur Anforderung.
    PersonenBezug {
        art: PersonenArt::Betroffene,
        tabelle: "nachforderung",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[
            ("art", Ohne(O_NACHFORDERUNG)),
            ("bezeichnung", Ohne(O_NACHFORDERUNG)),
            ("adressat_bezeichnung", Ohne(O_NACHFORDERUNG)),
            ("begruendung", Ohne(O_NACHFORDERUNG)),
            ("abgelehnt_grund", Ohne(O_NACHFORDERUNG)),
            ("ziel_text", Ohne(O_NACHFORDERUNG)),
            ("zusage_rufnamen", Ohne(O_NACHFORDERUNG)),
            ("zurueckgezogen_grund", Ohne(O_NACHFORDERUNG)),
            ("leitstelle_einsatznummer", Mit),
        ],
    },
    // ---------- Externe Kräfte (einsatz_personal ohne Stammdatenbezug) ----------
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_personal",
        bezug: Bezug::SelbstId,
        spalten: &[
            ("snap_name", Mit),
            ("snap_funktion", Mit),
            ("snap_traegerorganisation", Mit),
            ("bemerkung", Mit),
            ("einsatzfunktion", Mit),
            // Vorzustand für die Rücknahme der Entlassung (LLH-2325): Einteilung der Person.
            ("entlassung_vorzustand", Mit),
        ],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "auftrag_empfaenger",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[
            ("funktion_text", Mit),
            ("extern_bezeichnung", Mit),
            ("snap_anzeige", Mit),
            // Ablehnungsgrund und Rückmeldung der Person zu ihrer Zeile (LLH-2154) können sie
            // selbst beschreiben („krank“, Ort, Begleitung).
            ("ablehnungsgrund", Mit),
            ("rueckmeldung", Mit),
        ],
    },
    // Einsatzleiter an der eigenen Führungsstelle (LFH-1199).
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_fuehrungsstelle",
        bezug: Bezug::Spalte("einsatzleiter_personal_id"),
        spalten: &[
            ("einsatzleiter_name", Mit),
            ("standort_adresse", Ohne(O_FUEHRUNGSSTELLE_ORT)),
            ("standort_lat", Ohne(O_FUEHRUNGSSTELLE_ORT)),
            ("standort_lon", Ohne(O_FUEHRUNGSSTELLE_ORT)),
        ],
    },
    // Namentliche Bestätigung am Gerät (LFH-1046).
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "person_sichtung",
        bezug: Bezug::Spalte("bestaetigt_personal_id"),
        spalten: &[
            ("bestaetigt_name", Mit),
            ("notiz", Ohne(O_BEHANDELT)),
            ("herkunft_name", Ohne(O_SICHTENDE)),
            ("grund", Ohne(O_BEHANDELT)),
            ("blutung_gestoppt", Ohne(O_BEHANDELT)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "person_transport",
        bezug: Bezug::Spalte("bestaetigt_personal_id"),
        spalten: &[
            ("bestaetigt_name", Mit),
            ("fachrichtung", Ohne(O_BEHANDELT)),
            ("pzc_indikation", Ohne(O_BEHANDELT)),
            ("pzc_dringlichkeit", Ohne(O_BEHANDELT)),
            ("pzc_dringlichkeit_aus_sk", Ohne(O_BEHANDELT)),
            ("zielklinik", Ohne(O_BEHANDELT)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "person_massnahme",
        bezug: Bezug::Spalte("bestaetigt_personal_id"),
        spalten: &[("bestaetigt_name", Mit)],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "person_verletzung",
        bezug: Bezug::Spalte("bestaetigt_personal_id"),
        spalten: &[
            ("bestaetigt_name", Mit),
            ("x", Ohne(O_BEHANDELT)),
            ("y", Ohne(O_BEHANDELT)),
            ("notiz", Ohne(O_BEHANDELT)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "person_verbleib",
        bezug: Bezug::Spalte("bestaetigt_personal_id"),
        spalten: &[
            ("bestaetigt_name", Mit),
            ("transportmittel", Ohne(O_BEHANDELT)),
            ("ziel", Ohne(O_BEHANDELT)),
            ("notiz", Ohne(O_BEHANDELT)),
            ("leitstelle_einsatznummer", Ohne(O_BEHANDELT)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_kraft_zeitachse",
        bezug: Bezug::Spalte("personal_id"),
        spalten: &[("notiz", Mit), ("streichgrund", Mit)],
    },
    // Besatzungswechsel der Ablösung (LLH-1150): nur Verweise, nichts zu entfernen; der Name
    // geht mit `einsatz_personal`.
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_abloesung_besatzung",
        bezug: Bezug::Spalte("personal_id"),
        spalten: &[],
    },
    // Geplanter Besatzungswechsel (LLH-1319): nur Verweise, nichts zu entfernen.
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_abloesung_besatzung_plan",
        bezug: Bezug::Spalte("personal_id"),
        spalten: &[],
    },
    // Eingeteilte Ad-hoc-Kraft im Schichtplan (LLH-1552): nur Verweise, nichts zu entfernen.
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_planschicht_person",
        bezug: Bezug::Spalte("einsatz_personal_id"),
        spalten: &[],
    },
    // Kraft eines Wechsels aus dem Plan (LLH-1555, Mig 0299): nur Verweise, nichts zu entfernen.
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_plan_wechsel_person",
        bezug: Bezug::Spalte("einsatz_personal_id"),
        spalten: &[],
    },
    // Ein Helfer des Plans, als Kraft in den Einsatz übernommen (LLH-1555): dieselbe Person,
    // also gehen Name, Telefon, Organisation und die externe Kennung samt Herkunft (LLH-1556)
    // mit ihr.
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_plan_helfer",
        bezug: Bezug::Spalte("einsatz_personal_id"),
        spalten: &[
            ("name", Mit),
            ("telefon", Mit),
            ("organisation", Mit),
            ("kennung", Mit),
            ("herkunft", Mit),
        ],
    },
    // Helfer-Kopplung, als Person geortet (Helfer-App, Mig 0377): dieselbe Kraft, also geht der
    // Name, den sie in der App eingegeben hat, mit ihr; ebenso Qualifikationen und Telefon aus dem
    // Profil des Helfergeräts (Mig 0415) und der zuletzt an das ELW quittierte Stand, der dieses
    // Profil trägt (Vermittlung, Mig 0417).
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "geraet_kopplung",
        bezug: Bezug::Spalte("person_id"),
        spalten: &[
            ("anzeigename", Mit),
            ("qualifikationen", Mit),
            ("telefon", Mit),
            ("vermittlung_quittiert", Mit),
        ],
    },
    // Letzte Besetzung einer aufgelösten Einheit (LLH-1266): nur Verweise, nichts zu entfernen;
    // der Name geht mit `einsatz_personal`.
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_einheit_letzte_besetzung",
        bezug: Bezug::Spalte("personal_id"),
        spalten: &[],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_schaden",
        bezug: Bezug::Spalte("geschaedigt_personal_id"),
        spalten: &[
            ("ort", Mit),
            ("beschreibung", Mit),
            ("geschaedigt_kontakt", Mit),
            ("uebergeben_an", Ohne(O_UEBERGABE)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatzabschnitt",
        bezug: Bezug::Spalte("leiter_id"),
        spalten: &[
            ("bemerkung", Ohne(O_OBJEKT)),
            ("abschnittsauftrag", Ohne(O_OBJEKT)),
        ],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_einheit",
        bezug: Bezug::Spalte("fuehrer_id"),
        spalten: &[
            ("bemerkung", Ohne(O_OBJEKT)),
            // Vorzustand des Entlassens der Einheit (LLH-2541): nur Kennungen und Zeitpunkt.
            ("entlassung_vorzustand", Ohne(O_OBJEKT)),
        ],
    },
    // Telefon und weitere Verbindungen (LLH-1134): an Abschnitt und Einheit oft die Nummer der
    // führenden Person. Die der Führungsstelle gehören der Stelle und treffen hier nie
    // (`abschnitt_id`/`einheit_id` leer).
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_verbindung",
        bezug: Bezug::Ueber {
            spalte: "abschnitt_id",
            eltern: "einsatzabschnitt",
            fk: "leiter_id",
        },
        spalten: &[("wert", Mit), ("hinweis", Mit)],
    },
    PersonenBezug {
        art: PersonenArt::ExterneKraft,
        tabelle: "einsatz_verbindung",
        bezug: Bezug::Ueber {
            spalte: "einheit_id",
            eltern: "einsatz_einheit",
            fk: "fuehrer_id",
        },
        spalten: &[("wert", Mit), ("hinweis", Mit)],
    },
    // ---------- Anrufende ----------
    PersonenBezug {
        art: PersonenArt::InfotelefonAnruf,
        tabelle: "infotelefon_anruf",
        bezug: Bezug::SelbstId,
        spalten: &[("notiz", Mit), ("anrufer_name", Mit), ("rueckruf", Mit)],
    },
    // LLH-2311: frühere Fassungen desselben Anrufs tragen dieselben Angaben.
    PersonenBezug {
        art: PersonenArt::InfotelefonAnruf,
        tabelle: "infotelefon_anruf_fassung",
        bezug: Bezug::Spalte("anruf_id"),
        spalten: &[("notiz", Mit), ("anrufer_name", Mit), ("rueckruf", Mit)],
    },
];

/// Ein Datei-Linker einer Personenart (LFH-757): bindet Dateien (`anhang`) an die Person. Die
/// Registry führt ihn als `ZeileLoeschen`, das ein Spalten-Scrub nicht kann. Der Personen-Vollzug
/// löscht darum die Dateien selbst; der Linker geht per CASCADE mit, wie bei der Schwärzung des
/// Einsatzes. Auch eine schon entfernte Datei (Linker mit `geloescht_at`) geht.
#[derive(Debug, Clone, Copy)]
pub struct PersonenAnhaenge {
    pub art: PersonenArt,
    pub tabelle: &'static str,
    /// FK-Spalte auf die Wurzel der Personenart.
    pub bezug: &'static str,
    /// FK-Spalte auf `anhang`.
    pub anhang: &'static str,
}

/// Alle Datei-Linker an Personen. Ein Personenverweis steht entweder hier oder in
/// [`PERSONENBEZUEGE`] (Guard `jeder_personenverweis_ist_als_bezug_deklariert`).
pub const PERSONENANHAENGE: &[PersonenAnhaenge] = &[PersonenAnhaenge {
    art: PersonenArt::Betroffene,
    tabelle: "einsatz_person_anhang",
    bezug: "person_id",
    anhang: "anhang_id",
}];

/// Entfernt die personengebundenen Werte der Person `art`/`person_id` im Einsatz `einsatz_id`,
/// auf der Transaktions-Verbindung des Aufrufers (atomar mit Kennzeichen und Audit).
/// Andere Personen und andere Einsätze bleiben unberührt. Prüft nicht, ob die Person existiert
/// — das tut der Antrag; eine unbekannte ID ändert schlicht keine Zeile.
pub async fn scrubbe_person(
    conn: &mut sqlx::SqliteConnection,
    einsatz_id: i64,
    art: PersonenArt,
    person_id: i64,
) -> Result<(), sqlx::Error> {
    for b in PERSONENBEZUEGE.iter().filter(|b| b.art == art) {
        let scrubs: Vec<(&'static str, Strategie)> = b
            .spalten
            .iter()
            .filter(|(_, m)| *m == Mit)
            .map(|(spalte, _)| match klassifikation_von(b.tabelle, spalte) {
                Some(Klassifikation::Scrub(st, _))
                    if !matches!(
                        st,
                        Strategie::ZeileLoeschen | Strategie::ZeileEinzelnLoeschen
                    ) =>
                {
                    (*spalte, st)
                }
                // Die Guards halten das aus; ein Verstoß ist ein Programmierfehler.
                k => unreachable!("{}.{spalte} als Mit markiert, aber {k:?}", b.tabelle),
            })
            .collect();
        if scrubs.is_empty() {
            continue;
        }
        let regel = TABELLEN
            .iter()
            .find(|t| t.tabelle == b.tabelle)
            .expect("Personenbezug auf eine Tabelle außerhalb der Registry (Guard)");
        let bezug = match b.bezug {
            Bezug::SelbstId => "id = ?".to_string(),
            Bezug::Spalte(s) => format!("{s} = ?"),
            Bezug::Ueber { spalte, eltern, fk } => {
                format!("{spalte} IN (SELECT id FROM {eltern} WHERE {fk} = ?)")
            }
        };
        let (sets, platzhalter_binds) = set_zuweisungen(&scrubs);
        let sql = format!(
            "UPDATE {} SET {} WHERE {} AND {bezug}",
            b.tabelle,
            sets.join(", "),
            where_klausel(regel)
        );
        let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
        for _ in 0..platzhalter_binds {
            query = query.bind(SCHWAERZUNG_PLATZHALTER);
        }
        query
            .bind(einsatz_id)
            .bind(person_id)
            .execute(&mut *conn)
            .await?;
    }
    for l in PERSONENANHAENGE.iter().filter(|l| l.art == art) {
        let regel = TABELLEN
            .iter()
            .find(|t| t.tabelle == l.tabelle)
            .expect("Datei-Linker außerhalb der Registry (Guard)");
        let sql = format!(
            "DELETE FROM anhang WHERE id IN \
               (SELECT {} FROM {} WHERE {} AND {} = ?)",
            l.anhang,
            l.tabelle,
            where_klausel(regel),
            l.bezug
        );
        sqlx::query(sqlx::AssertSqlSafe(sql))
            .bind(einsatz_id)
            .bind(person_id)
            .execute(&mut *conn)
            .await?;
    }
    // Die Bruchstelle (LLH-1641, E6) hält ganze Zeilen als JSON; ob die Person darin steht, sagt
    // keine Spalte. Darum geht sie bei jedem Löschersuchen im Einsatz ganz, am Spiegel über die
    // Marke am Kopf (LLH-1649).
    super::repo::nach_schwaerzung_tx(&mut *conn, einsatz_id).await
}

#[cfg(test)]
#[path = "schwaerzung_person_tests.rs"]
mod tests;

#[cfg(any(test, feature = "testhilfen"))]
#[allow(dead_code)]
#[path = "schwaerzung_person_testdaten.rs"]
pub mod testdaten;
