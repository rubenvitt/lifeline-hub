//! Unterschriftsschlüssel der Org-Admins (LLH-1490, Spec `org-admin-unterschrift`, design.md D7,
//! D8): ein Passkey nur zum Unterschreiben, getrennt von jedem Anmeldeweg. Gekoppelte Instanzen
//! bekommen die öffentlichen Schlüssel der Org und können damit eine Erklärung einem Menschen
//! zuordnen, statt dem Server zu glauben, der sie überbringt (Konzept, Entscheidung 9).
//!
//! Vertrauenskette: den Grundstock liefert die Kopplung (der Code bindet ihn). Jeden weiteren
//! Schlüssel nimmt eine gekoppelte Instanz nur an, wenn ein ihr schon bekannter Schlüssel derselben
//! Org ihn gegengezeichnet hat; einen Widerruf nimmt sie ohne Gegenzeichnung an, er schränkt nur
//! ein.

pub mod pruefen;
pub mod repo;
pub mod zeremonie;

use crate::wire_enum::wire_enum;
use pruefen::UnterschriftAssertion;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

static RP: std::sync::OnceLock<(String, String)> = std::sync::OnceLock::new();

/// Setzt RP-ID und Herkunft dieser Instanz einmal beim Start, wenn Passkeys eingerichtet sind.
/// Ein Unterschriftsschlüssel trägt beides, damit eine andere Instanz seine Unterschrift prüfen
/// kann.
pub fn set_rp(rp_id: String, origin: String) {
    let _ = RP.set((rp_id, normalize_origin(&origin)));
}

/// Herkunft so, wie der Browser sie ins `clientDataJSON` schreibt (`https://host[:port]`, klein,
/// ohne Standardport und Schrägstrich); eine unlesbare Angabe bleibt, wie sie ist.
pub fn normalize_origin(origin: &str) -> String {
    reqwest::Url::parse(origin.trim())
        .map(|u| u.origin().ascii_serialization())
        .unwrap_or_else(|_| origin.to_string())
}

/// Längste Bezeichnung eines Unterschriftsschlüssels.
pub const BEZEICHNUNG_MAX: usize = 80;

#[cfg(test)]
mod tests {
    #[test]
    fn origin_wie_der_browser() {
        assert_eq!(
            super::normalize_origin("https://Hub.Example.org:443/"),
            "https://hub.example.org"
        );
        assert_eq!(
            super::normalize_origin("http://localhost:8080"),
            "http://localhost:8080"
        );
    }
}

/// RP-ID und Herkunft; `None`, wenn Passkeys hier nicht eingerichtet sind.
pub fn rp() -> Option<(&'static str, &'static str)> {
    RP.get().map(|(a, b)| (a.as_str(), b.as_str()))
}

/// Der einzige angenommene Algorithmus (ES256, P-256); `webauthn-rs` bietet bei Passkeys sonst
/// nur RS256 an.
pub const ALG_ES256: &str = "es256";
/// `typ` einer Erklärung, mit der ein Admin einen neuen Schlüssel gegenzeichnet.
pub const TYP_AUFNAHME: &str = "unterschriftsschluessel-aufnahme";

wire_enum! {
    /// Woher ein Unterschriftsschlüssel stammt.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    pub enum UnterschriftSchluesselHerkunft {
        /// An dieser Instanz registriert.
        Lokal => "lokal",
        /// Von einer gekoppelten Instanz übernommen.
        Gegenueber => "gegenueber",
    }
}

wire_enum! {
    /// Zustand eines Unterschriftsschlüssels.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    pub enum UnterschriftSchluesselZustand {
        /// Registriert, die Gegenzeichnung eines bekannten Admins steht aus; wird nicht verteilt.
        WartetAufGegenzeichnung => "wartet_auf_gegenzeichnung",
        /// Vom Gegenüber gegengezeichnet nachgeliefert, die Bestätigung eines Admins hier steht
        /// aus (LLH-1605, R24); zählt weder als Unterschrift noch als Gegenzeichnung.
        WartetAufBestaetigung => "wartet_auf_bestaetigung",
        Gueltig => "gueltig",
        Widerrufen => "widerrufen",
        /// Ein Admin hier hat den nachgelieferten Schlüssel zurückgewiesen; er wird nie gültig.
        Abgelehnt => "abgelehnt",
    }
}

/// Eine Gegenzeichnung: die Erklärung (wörtlich, ihr SHA-256 ist die Challenge), die UnterschriftAssertion und
/// welcher Schlüssel unterschrieben hat.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Gegenzeichnung {
    pub erklaerung: String,
    pub assertion: UnterschriftAssertion,
    pub unterzeichner_credential_id: String,
}

/// Inhalt einer Aufnahme-Erklärung (design.md D7). Als JSON in fester Feldreihenfolge; geprüft
/// wird gegen den wörtlichen Text, nicht gegen eine Neuserialisierung.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AufnahmeErklaerung {
    pub typ: String,
    /// Org-Kennung über Instanzgrenzen (`<instanzkennung>/<org_id>` der registrierenden Instanz).
    pub org: String,
    pub credential_id: String,
    /// SHA-256 des neuen Schlüssels (Bytes des SEC1-Punkts), Base64url.
    pub schluessel_hash: String,
    pub fingerabdruck: String,
    pub inhaber: String,
    pub zeitpunkt: String,
    /// RP-ID, Herkunft und Algorithmus des neuen Schlüssels: die Lieferung trägt sie, die
    /// Erklärung bindet sie.
    pub rp_id: String,
    pub origin: String,
    pub alg: String,
}

/// Ein Schlüssel, wie er an gekoppelte Instanzen geht (Grundstock beim Koppeln, Nachlieferung
/// beim Melden). `id` ist die id an der registrierenden Instanz.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UnterschriftSchluesselLieferung {
    pub id: i64,
    pub benutzer_name: String,
    pub credential_id: String,
    pub alg: String,
    pub schluessel: String,
    pub rp_id: String,
    pub origin: String,
    pub bezeichnung: String,
    pub zustand: UnterschriftSchluesselZustand,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gegenzeichnung: Option<Gegenzeichnung>,
    pub stand: i64,
    /// Weitergereicht über eine Direktkopplung (LLH-1678, design.md D6): die Org-Kennung, unter
    /// der die weiterreichende Instanz den Schlüssel bekam; gegen sie prüft der Empfänger die
    /// Erklärung der Gegenzeichnung. Fehlt bei hier registrierten Schlüsseln.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aufnahme_org: Option<String>,
}

/// Ein Schlüssel, wie die Admin-Seite ihn zeigt.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct UnterschriftSchluesselAnzeige {
    pub id: i64,
    pub benutzer_name: String,
    pub bezeichnung: String,
    pub fingerabdruck: String,
    pub zustand: UnterschriftSchluesselZustand,
    pub herkunft: UnterschriftSchluesselHerkunft,
    /// Gehört dem anfragenden Admin.
    pub eigen: bool,
    pub erstellt_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub widerrufen_at: Option<String>,
    /// Bei `herkunft = gegenueber`: Name der Org dort.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fremde_org_name: Option<String>,
    /// Bei einer Gegenzeichnung: wer gegengezeichnet hat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gegengezeichnet_von: Option<String>,
    /// Bei einer Gegenzeichnung: Fingerabdruck des unterzeichnenden Schlüssels (LLH-1605).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unterzeichner_fingerabdruck: Option<String>,
    /// Bei einer Gegenzeichnung: Zeitpunkt aus der Erklärung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub erklaert_at: Option<String>,
}

/// Ein Konto, dessen Deaktivieren oder Herabstufen die Org ohne gültigen Unterschriftsschlüssel
/// zurückließe, und die Kopplungen, die dann neu aufgebaut werden müssen (LLH-1605, design.md D5).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct LetzterSchluesselHalter {
    pub benutzer_id: i64,
    pub kopplungen: Vec<String>,
}
