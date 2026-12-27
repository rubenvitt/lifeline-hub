//! Stammdaten-Katalog „Externe Stellen“ je Organisation (LFH-1194): Leitstellen, Behörden,
//! Polizei, Hilfsorganisationen und Krankenhäuser, mit denen ein Einsatz zu tun hat.
//! Vorschlagsquelle für die meldende Stelle, den Adressaten einer Nachforderung und das Ziel eines
//! Transports (LLH-2551); alle speichern nur Text (Speicherform A). Herleitung:
//! `openspec/changes/archive/2026-10-11-lfh-1194-externe-stellen-katalog/design.md`, Krankenhäuser:
//! `docs/superpowers/specs/2026-12-09-ucw3lvpd-pzc-anmeldung-zielkliniken-design.md`, Teil 3.

pub mod kanal;
pub mod repo;

use crate::person::transport_repo::Fachrichtung;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

/// Höchstlänge der Bezeichnung nach dem Trimmen (`src/AGENTS.md`, „Eingabegrenzen“). Gleich
/// [`crate::einsatz::MELDENDE_STELLE_MAX`]: jede Bezeichnung passt in die meldende Stelle.
pub const BEZEICHNUNG_MAX: usize = 200;

/// Höchstlänge von Rufnummer, Funkrufname und Ort nach dem Trimmen.
pub const KURZ_MAX: usize = 100;

/// Höchstzahl der Fachrichtungen eines Krankenhauses, gezählt vor dem Entdoppeln (`src/AGENTS.md`,
/// „Eingabegrenzen“, Listen von außen): jede Fachrichtung einmal.
pub const FACHRICHTUNGEN_MAX: usize = Fachrichtung::ALLE.len();

wire_enum! {
    /// Art einer externen Stelle (Schema-Anker für die OpenAPI-Union, LFH-120). Bewusst nicht
    /// die `Stellenart` des Kommunikationsplans: die beschreibt die Rolle im Plan und kennt weder
    /// Polizei noch Hilfsorganisation (design.md D2).
    ///
    /// Die Reihenfolge der Varianten ist die Anzeigereihenfolge der Gruppen.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum ExterneStelleArt {
        Leitstelle => "leitstelle",
        Polizei => "polizei",
        Behoerde => "behoerde",
        Hilfsorganisation => "hilfsorganisation",
        // Ziel eines Transports (LLH-2551); nur hier gelten Fachrichtungen und Ort.
        Krankenhaus => "krankenhaus",
        Sonstige => "sonstige",
    }
    try_from = |s| format!("Ungültige Art einer externen Stelle: {s}");
}

wire_enum! {
    /// Kanal, über den eine externe Stelle erreichbar ist (LLH-2093). Alle vier stehen im CHECK der
    /// Tabelle `org_externe_stelle_kanal`; seit LLH-2096 nehmen API und Oberfläche alle vier an.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum KanalArt {
        Email => "email",
        Fax => "fax",
        Matrix => "matrix",
        Threema => "threema",
    }
    try_from = |s| format!("Ungültiger Kanal: {s}");
}

impl KanalArt {
    /// Ob API und Oberfläche den Kanal annehmen: E-Mail, Fax (LLH-2095), Matrix (LLH-2094) und
    /// Threema (LLH-2096).
    pub fn is_freigeschaltet(self) -> bool {
        true
    }

    /// Code der Adapter-Art, über die der Ausgangskorb diesen Kanal zustellt (Spec Matrix,
    /// Abschnitt 6, „Zugang je Kanal“).
    pub fn adapter_art(self) -> Option<&'static str> {
        match self {
            KanalArt::Email => Some(crate::adapter::smtp_art::CODE),
            KanalArt::Fax => Some(crate::adapter::sipgate_fax_art::CODE),
            KanalArt::Matrix => Some(crate::adapter::matrix_art::CODE),
            KanalArt::Threema => Some(crate::adapter::threema_art::CODE),
        }
    }
}

/// Eine Kanaladresse einer externen Stelle. Wire englisch, Rust-Feld = Wire-Feld.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct ExterneStelleKanal {
    pub id: i64,
    pub externe_stelle_id: i64,
    #[sqlx(rename = "kanal", try_from = "String")]
    pub channel: KanalArt,
    #[sqlx(rename = "adresse")]
    pub address: String,
    #[sqlx(rename = "bezeichnung")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

/// Eine Kanaladresse samt ihrer Stelle, für die Auswahl im Senden-Dialog.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct KanalMitStelle {
    pub channel: ExterneStelleKanal,
    pub agency_id: i64,
    pub agency_name: String,
}

/// Fachrichtungen eines Krankenhauses in der Folge von [`Fachrichtung::ALLE`], gespeichert als
/// JSON-Array in `org_externe_stelle.fachrichtungen` (NULL = keine).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(transparent)]
pub struct Fachrichtungen(pub Vec<Fachrichtung>);

impl Fachrichtungen {
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Entdoppelt und in die Folge von [`Fachrichtung::ALLE`] gebracht.
    pub fn geordnet(liste: impl IntoIterator<Item = Fachrichtung>) -> Self {
        let menge: Vec<Fachrichtung> = liste.into_iter().collect();
        Fachrichtungen(
            Fachrichtung::ALLE
                .iter()
                .copied()
                .filter(|f| menge.contains(f))
                .collect(),
        )
    }

    /// Speicherform: `NULL` für keine, sonst das JSON-Array der Wire-Werte.
    pub fn als_spalte(&self) -> Option<String> {
        if self.0.is_empty() {
            return None;
        }
        let werte: Vec<&str> = self.0.iter().map(|f| f.as_str()).collect();
        Some(serde_json::to_string(&werte).expect("Liste von Wire-Werten ist serialisierbar"))
    }
}

impl TryFrom<Option<String>> for Fachrichtungen {
    type Error = String;

    /// Liest die Spalte; ein unbekannter Wert (neuere Instanz am Hub) fällt still weg, statt die
    /// ganze Stelle unlesbar zu machen.
    fn try_from(spalte: Option<String>) -> Result<Self, Self::Error> {
        let Some(text) = spalte else {
            return Ok(Fachrichtungen::default());
        };
        let werte: Vec<String> = serde_json::from_str(&text)
            .map_err(|e| format!("Fachrichtungen sind kein JSON-Array: {e}"))?;
        Ok(Fachrichtungen::geordnet(
            werte.iter().filter_map(|w| Fachrichtung::parse(w)),
        ))
    }
}

/// Eine externe Stelle des Katalogs.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct ExterneStelle {
    pub id: i64,
    pub bezeichnung: String,
    #[sqlx(try_from = "String")]
    pub art: ExterneStelleArt,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rufnummer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub funkrufname: Option<String>,
    pub aktiv: bool,
    /// Die zuständige Leitstelle der Organisation; höchstens eine, nur aktiv und Art
    /// `leitstelle`.
    pub zustaendig: bool,
    /// Nur bei Art `krankenhaus` (LLH-2551); Folge von [`Fachrichtung::ALLE`], leer weggelassen
    /// wie Rufnummer und Funkrufname.
    #[sqlx(try_from = "Option<String>")]
    #[serde(skip_serializing_if = "Fachrichtungen::is_empty")]
    #[schema(value_type = Option<Vec<Fachrichtung>>)]
    pub fachrichtungen: Fachrichtungen,
    /// Nur bei Art `krankenhaus` (LLH-2551): Stadt oder Stadtteil.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ort: Option<String>,
}

/// Ein Krankenhaus des Katalogs als Vorschlag für das Ziel eines Transports (LLH-2551). Nur
/// Bezeichnung, Ort und Fachrichtungen: keine Rufnummer, damit die Liste auch ohne Netz auf dem
/// Gerät liegen darf. Neuer Typ, deshalb englische Wire-Felder.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct KrankenhausAuswahl {
    pub id: i64,
    #[sqlx(rename = "bezeichnung")]
    pub name: String,
    #[sqlx(rename = "ort")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[sqlx(rename = "fachrichtungen", try_from = "Option<String>")]
    #[schema(value_type = Vec<Fachrichtung>)]
    pub specialties: Fachrichtungen,
}

#[cfg(test)]
mod tests;
