//! Eigene Begriffe der Organisation im Wortkatalog der taktischen Zeichen (LLH-2579). Ergänzt den
//! festen Katalog des Clients (`frontend/src/zeichen/wortkatalog.ts`) in gleicher Form: Kürzel,
//! Name, Suchwörter, Kurzbeschreibung und die Zeichenbeschreibung als kanonische Serialisierung von
//! `@einsatzzeichen`. Die Schnellwahl der Lagekarte sucht in beiden.
//!
//! Regeln:
//! - Das Kürzel ist je Org eindeutig, Groß/klein egal (409); es ist auch der natürliche Schlüssel
//!   der Verteilung an gekoppelte Instanzen (`instanz::stammdaten::art`).
//! - Die Zeichenbeschreibung prüft der Server wie die eines freien Zeichens
//!   (`freies_zeichen::pruefung`); ob sie zeichnet, entscheidet der Client und blendet sonst aus.
//! - Löschen ist echtes Löschen: ein gesetztes Zeichen speichert seine Spec, nicht den Begriff.
//! - Höchstens [`BEGRIFFE_JE_ORG_MAX`] Begriffe je Org (422).

pub mod repo;

use serde::Serialize;
use utoipa::ToSchema;

/// Höchstlänge des Kürzels nach dem Trimmen; die Karte beschriftet ein Zeichen ohne Bezeichnung
/// damit.
pub const KUERZEL_MAX: usize = 20;

/// Höchstlänge des Namens nach dem Trimmen.
pub const NAME_MAX: usize = 100;

/// Höchstlänge der Kurzbeschreibung in der Trefferliste nach dem Trimmen.
pub const BESCHREIBUNG_MAX: usize = 100;

/// Höchstzahl Suchwörter je Begriff (nach dem Entdoppeln), sonst 400.
pub const SUCHWOERTER_MAX: usize = 10;

/// Höchstlänge eines Suchworts nach dem Trimmen.
pub const SUCHWORT_MAX: usize = 40;

/// Höchstzahl Begriffe je Organisation; darüber 422 beim Anlegen.
pub const BEGRIFFE_JE_ORG_MAX: i64 = 200;

/// Ein eigener Begriff der Organisation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct ZeichenBegriff {
    pub id: i64,
    pub kuerzel: String,
    pub name: String,
    /// Weitere Wörter, unter denen die Schnellwahl den Begriff findet.
    pub suchwoerter: Vec<String>,
    /// Kurzbeschreibung in der Trefferliste; fehlt, wenn keine gepflegt ist.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub beschreibung: Option<String>,
    /// Kanonische Zeichenbeschreibung (`serializeAnySpec`), wie sie ein freies Zeichen speichert.
    pub zeichen_spec: String,
}
