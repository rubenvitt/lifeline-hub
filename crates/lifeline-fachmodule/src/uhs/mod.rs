pub mod anhang;
pub mod belegung_repo;
pub mod hooks;
pub mod kraefte;
pub mod plan;
pub mod platz_repo;
pub mod repo;

pub use hooks::{auto_austritt, auto_austritt_tx, AutoAustrittEffekt, AutoAustrittTx};

use crate::wire_enum::wire_enum;

/// Höchste Soll-Anzahl einer UHS (LLH-1553, CHECK in `migrations/0276_…`). Spiegel:
/// `UHS_SOLL_ANZAHL_MAX` in `frontend/src/api/eingabegrenzen.ts`.
pub const SOLL_ANZAHL_MAX: i64 = 200;
use serde::Serialize;
use utoipa::ToSchema;

wire_enum! {
    /// Typ einer Unfallhilfsstelle. String = CHECK-Constraint in
    /// `migrations/0027_uhs.sql`.
    ///
    /// LFH-120: `rename_all` richtet die (bislang ungenutzte) Serde-Serialisierung an
    /// den `as_str()`-Wire-Werten aus, damit das utoipa-Schema die snake_case-Union trifft.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum UhsTyp {
        Patientenablage => "patientenablage",
        Behandlungsplatz => "behandlungsplatz",
        Verletztensammelstelle => "verletztensammelstelle",
        Sonstige => "sonstige",
    }
    try_from = |s| format!("Ungültiger UhsTyp: {s}");
}

impl UhsTyp {
    /// Anzeigelabel (für pseudonyme ETB-Texte, z. B. „BHP 50 (Behandlungsplatz) in Betrieb genommen").
    pub fn anzeige_label(&self) -> &'static str {
        match self {
            UhsTyp::Patientenablage => "Patientenablage",
            UhsTyp::Behandlungsplatz => "Behandlungsplatz",
            UhsTyp::Verletztensammelstelle => "Verletztensammelstelle",
            UhsTyp::Sonstige => "Sonstige",
        }
    }
}

wire_enum! {
    /// Status einer UHS. String = CHECK-Constraint. `aufgeloest` ist terminal.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum UhsStatus {
        Geplant => "geplant",
        Aktiv => "aktiv",
        Aufgeloest => "aufgeloest",
    }
    try_from = |s| format!("Ungültiger UhsStatus: {s}");
}

/// Ob ein UHS-Status-Übergang `von → nach` erlaubt ist. Status-Maschine:
/// `geplant → aktiv → aufgeloest` (terminal); `geplant → aufgeloest` direkt
/// erlaubt (UHS war nie in Betrieb, leerer Abriss). Die Belegungs-Vorbedingung
/// für `→ aufgeloest` (kein aktiv Belegter) prüft der Handler (Task 10).
pub fn darf_uebergehen(von: &str, nach: &str) -> bool {
    use UhsStatus::*;
    let (Some(von), Some(nach)) = (UhsStatus::parse(von), UhsStatus::parse(nach)) else {
        return false;
    };
    if von == nach {
        return false;
    }
    match von {
        Geplant => matches!(nach, Aktiv | Aufgeloest),
        Aktiv => matches!(nach, Aufgeloest),
        Aufgeloest => false, // terminal
    }
}

wire_enum! {
    /// Typ eines Platzes innerhalb einer UHS. String = CHECK-Constraint in
    /// `migrations/0028_uhs_platz.sql`. „Eingang"/„Inbox" ist KEIN Typ — die
    /// Inbox ist implizit über `platz_id = NULL` in der Belegung modelliert.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum PlatzTyp {
        Wartebereich => "wartebereich",
        Behandlungsplatz => "behandlungsplatz",
        Bett => "bett",
        Intensivplatz => "intensivplatz",
        Trage => "trage",
        TransportBereitstellung => "transport_bereitstellung",
        Sonstige => "sonstige",
    }
    try_from = |s| format!("Ungültiger PlatzTyp: {s}");
}

impl PlatzTyp {
    /// Anzeige-Label, Basis für automatisch generierte Platz-Bezeichnungen
    /// („Bett 1", „Intensivplatz 1", …) bei der Typ-basierten Bulk-Anlage (LFH-16).
    pub fn anzeige_label(&self) -> &'static str {
        match self {
            PlatzTyp::Wartebereich => "Wartebereich",
            PlatzTyp::Behandlungsplatz => "Behandlungsplatz",
            PlatzTyp::Bett => "Bett",
            PlatzTyp::Intensivplatz => "Intensivplatz",
            PlatzTyp::Trage => "Trage",
            PlatzTyp::TransportBereitstellung => "Transport-Bereitstellung",
            PlatzTyp::Sonstige => "Sonstige",
        }
    }
}

wire_enum! {
    /// Verfügbarkeit eines Platzes (getrennt von Belegung). String = CHECK in
    /// `migrations/0028_uhs_platz.sql`. `reserviert` ist im DB-CHECK an
    /// `reserviert_fuer_person_id IS NOT NULL` gekoppelt.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum Verfuegbarkeit {
        Frei => "frei",
        Defekt => "defekt",
        Aufbereitung => "aufbereitung",
        Gesperrt => "gesperrt",
        Reserviert => "reserviert",
    }
    try_from = |s| format!("Ungültige Verfügbarkeit: {s}");
}

wire_enum! {
    /// Art eines Belegungs-Events. String = CHECK in
    /// `migrations/0029_person_uhs_belegung.sql`. Append-only.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum BelegungsArt {
        Eintritt => "eintritt",
        Wechsel => "wechsel",
        Austritt => "austritt",
    }
    try_from = |s| format!("Ungültige BelegungsArt: {s}");
}

/// Serialisierbare UHS-Anzeige (1:1 zur Tabelle plus die berechnete Stärke).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct UhsAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    pub abschnitt_id: Option<i64>,
    /// LFH-120: Wire ist `String`; Override zeigt aufs Enum, damit die Union erhalten bleibt.
    #[sqlx(try_from = "String")]
    pub typ: UhsTyp,
    pub bezeichnung: String,
    pub standort: Option<String>,
    pub notiz: Option<String>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    #[sqlx(try_from = "String")]
    pub status: UhsStatus,
    pub erfasst_at: String,
    pub erfasst_von: i64,
    pub geaendert_at: String,
    pub geaendert_von: i64,
    pub storniert_at: Option<String>,
    /// Soll-Anzahl der Kräfte (LLH-1553); `None` = kein Soll.
    pub soll_anzahl: Option<i64>,
    /// Qualifikationssoll (LLH-1553); `None` = keins. Die UHS hat keinen Typ-Katalog, es gibt nur
    /// den eigenen Wert.
    #[schema(value_type = Option<Vec<crate::personal::quali_soll::QualiSollEintrag>>)]
    pub quali_soll: Option<crate::personal::quali_soll::QualiSoll>,
    /// Stärke aus den zugeordneten Einsatzkräften (LFH-1045, Spec `uhs-staerke`), berechnet in
    /// `repo::SELECT_ALLE`, nie gespeichert. `0/0/0` ohne Kräfte.
    #[sqlx(flatten)]
    pub staerke: crate::staerke::Staerke,
}

/// Serialisierbare Platz-Anzeige (1:1 zur Tabelle).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct PlatzAnzeige {
    pub id: i64,
    pub uhs_id: i64,
    #[sqlx(try_from = "String")]
    pub typ: PlatzTyp,
    pub bezeichnung: String,
    pub pos_x: Option<f64>,
    pub pos_y: Option<f64>,
    #[sqlx(try_from = "String")]
    pub verfuegbarkeit: Verfuegbarkeit,
    /// Fehlt ohne Freigabe `personen` (LLH-2198, [`PlatzAnzeige::ohne_personenbezug`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reserviert_fuer_person_id: Option<i64>,
    pub storniert_at: Option<String>,
}

impl PlatzAnzeige {
    /// Ohne Freigabe `personen` (LLH-2198): der Platz nennt nicht, für wen er reserviert ist; die
    /// Verfügbarkeit `reserviert` bleibt.
    pub fn ohne_personenbezug(mut self) -> Self {
        self.reserviert_fuer_person_id = None;
        self
    }
}

/// Belegungs-Verlaufseintrag (1:1 zu `person_uhs_belegung`).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct BelegungAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    /// Immer gesetzt, nur ohne Freigabe `personen` weggelassen (LLH-2198,
    /// [`BelegungAnzeige::ohne_personenbezug`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub person_id: Option<i64>,
    pub uhs_id: i64,
    pub platz_id: Option<i64>,
    #[sqlx(try_from = "String")]
    pub art: BelegungsArt,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notiz: Option<String>,
    pub zeitpunkt_at: String,
    pub erfasst_von: i64,
    /// Nur an der Rücknahme eines Austritts (LLH-1924, design.md D2): der Austritt, den sie
    /// zurücknimmt. Wartezeit und Aufenthalt übergehen das Paar.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ruecknahme_von: Option<i64>,
}

impl BelegungAnzeige {
    /// Ohne Freigabe `personen` (LLH-2198): Platz, Art und Zeit bleiben, Person und Freitext
    /// fallen weg.
    pub fn ohne_personenbezug(mut self) -> Self {
        self.person_id = None;
        self.notiz = None;
        self
    }
}

/// Antwort auf die Rücknahme eines Austritts (LLH-1924, design.md D3): das neue Ereignis und ob
/// die Person ihren Platz davor nicht zurückbekam und im Wartebereich steht.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct BelegungRuecknahme {
    pub ereignis: BelegungAnzeige,
    pub ohne_platz: bool,
}

/// Wo eine Person gerade in einer UHS steht (LLH-1129): für den Patientenkopf im Personen-Detail,
/// damit er UHS- und Platznamen ohne zweiten Abruf nennt. UHS- und Platzbezeichnung sind
/// Lagestruktur, keine Scrub-Werte der Person. `seit` ist der Zeitpunkt der jüngsten Belegung
/// (Eintritt oder Wechsel) in dieser UHS.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct AufenthaltAnzeige {
    pub uhs_id: i64,
    pub uhs_bezeichnung: String,
    pub platz_id: Option<i64>,
    pub platz_bezeichnung: Option<String>,
    pub seit: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uhs_typ_roundtrip() {
        for t in [
            "patientenablage",
            "behandlungsplatz",
            "verletztensammelstelle",
            "sonstige",
        ] {
            assert_eq!(UhsTyp::parse(t).unwrap().as_str(), t);
        }
        assert!(UhsTyp::parse("zeltkrankenhaus").is_none());
        assert!(UhsTyp::parse("bereitstellungsraum").is_none());
        assert_eq!(
            UhsTyp::parse("behandlungsplatz").unwrap().anzeige_label(),
            "Behandlungsplatz"
        );
    }

    #[test]
    fn uhs_status_roundtrip() {
        for s in ["geplant", "aktiv", "aufgeloest"] {
            assert_eq!(UhsStatus::parse(s).unwrap().as_str(), s);
        }
        assert!(UhsStatus::parse("unsinn").is_none());
    }

    #[test]
    fn platz_typ_roundtrip() {
        for t in [
            "wartebereich",
            "behandlungsplatz",
            "bett",
            "intensivplatz",
            "trage",
            "transport_bereitstellung",
            "sonstige",
        ] {
            assert_eq!(PlatzTyp::parse(t).unwrap().as_str(), t);
        }
        assert!(
            PlatzTyp::parse("eingang").is_none(),
            "Eingang ist KEIN Platz-Typ (Inbox ist implizit)"
        );
    }

    #[test]
    fn verfuegbarkeit_roundtrip() {
        for v in ["frei", "defekt", "aufbereitung", "gesperrt", "reserviert"] {
            assert_eq!(Verfuegbarkeit::parse(v).unwrap().as_str(), v);
        }
        assert!(
            Verfuegbarkeit::parse("besetzt").is_none(),
            "Belegung ist KEINE Verfügbarkeit"
        );
    }

    #[test]
    fn belegungs_art_roundtrip() {
        for a in ["eintritt", "wechsel", "austritt"] {
            assert_eq!(BelegungsArt::parse(a).unwrap().as_str(), a);
        }
        assert!(BelegungsArt::parse("verlegung").is_none());
    }

    #[test]
    fn status_uebergaenge_geplant_aktiv_aufgeloest() {
        assert!(darf_uebergehen("geplant", "aktiv"));
        assert!(darf_uebergehen("aktiv", "aufgeloest"));
        // Direkt geplant → aufgeloest: erlaubt (Fehl-Anlage; Spec implizit über
        // „aufgeloest nur wenn keine Belegung" — aus geplant ist es trivial leer).
        assert!(darf_uebergehen("geplant", "aufgeloest"));
        // Rückwege:
        assert!(!darf_uebergehen("aktiv", "geplant"));
        assert!(
            !darf_uebergehen("aufgeloest", "aktiv"),
            "aufgeloest ist terminal"
        );
        assert!(!darf_uebergehen("aufgeloest", "geplant"));
        // Gleichbleibend nicht erlaubt:
        assert!(!darf_uebergehen("aktiv", "aktiv"));
        // Unbekannt:
        assert!(!darf_uebergehen("geplant", "quatsch"));
    }
}

// ── System-ETB-Wortlaute (LFH-690) ──────────────────────────────────────────────────
// Reine Textbausteine: Handler und Demo-Import rufen dieselbe Funktion, damit ein
// importierter Einsatz dieselben ETB-Texte trägt wie ein echter.

/// System-ETB beim Statuswechsel einer UHS. Nur `aktiv` („in Betrieb genommen“, mit Typ) und
/// `aufgeloest` sind lagerelevant; jeder andere Zielstatus liefert `None` (kein ETB-Eintrag).
pub fn etb_text_status(bezeichnung: &str, typ: UhsTyp, neuer_status: &str) -> Option<String> {
    match neuer_status {
        "aktiv" => Some(format!(
            "{} ({}) in Betrieb genommen",
            bezeichnung,
            typ.anzeige_label()
        )),
        "aufgeloest" => Some(format!("{} aufgelöst", bezeichnung)),
        _ => None,
    }
}

#[cfg(test)]
mod etb_text_tests {
    use super::*;

    #[test]
    fn status_aktiv_aufgeloest_und_ohne_eintrag() {
        assert_eq!(
            etb_text_status("BHP 50", UhsTyp::Behandlungsplatz, "aktiv").as_deref(),
            Some("BHP 50 (Behandlungsplatz) in Betrieb genommen")
        );
        assert_eq!(
            etb_text_status("BHP 50", UhsTyp::Behandlungsplatz, "aufgeloest").as_deref(),
            Some("BHP 50 aufgelöst")
        );
        assert_eq!(
            etb_text_status("BHP 50", UhsTyp::Behandlungsplatz, "geplant"),
            None
        );
    }
}
