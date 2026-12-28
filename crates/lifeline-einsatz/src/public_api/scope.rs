//! Teil von `public_api::scope` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::wire_enum::wire_enum;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

wire_enum! {
    /// Was ein Maschinenzugang darf (Konzept D2). Wire-Werte nach LFH-1312: Fachbegriff deutsch,
    /// Zugriffsart englisch. Neue Werte kommen nur hinzu (Stabilitätszusage v1).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, ToSchema)]
    pub enum Scope {
        LageRead => "lage:read",
        EinsaetzeRead => "einsaetze:read",
        EventsRead => "events:read",
        AlarmmeldungenWrite => "alarmmeldungen:write",
        PositionenWrite => "positionen:write",
        RechnerUse => "rechner:use",
        /// Meldungen als unverifizierte Vorschläge einreichen (Route `POST /api/v1/report-suggestions`).
        MeldungenWrite => "meldungen:write",
        /// Die laufenden Einsätze der eigenen Org auflisten, nur ihren Kopf, ohne Freigabe
        /// (Route `GET /api/v1/organization/incidents`, ADR-0186). Kein Einsatzbezug.
        EinsaetzeList => "einsaetze:list",
    }
}

impl Scope {
    /// Scope mit Einsatzbezug: Er wirkt nur auf den Einsatz, den die Einsatzleitung für den
    /// Zugang freigegeben hat (`super::freigabe`, ADR-0113); ein Lese-Scope sieht nur ihn, ein
    /// Schreib-Scope (`meldungen:write`) reicht nur dafür ein. Ein neuer solcher Scope kommt hier
    /// dazu, sobald seine Route steht; vorher zeigte das Paneel „Anbindungen“ einen Schalter
    /// ohne Wirkung.
    ///
    /// `events:read` gehört nicht dazu: allein öffnet es keine Ereignisart
    /// (`super::events::EventType::scope`), ein Schalter hätte keine Folge (LLH-1655).
    /// `einsaetze:list` auch nicht: es listet die laufenden Einsätze der Org ohne Freigabe
    /// (ADR-0186), eine Freigabe hätte keine Wirkung.
    pub fn has_einsatzbezug(self) -> bool {
        matches!(
            self,
            Scope::LageRead | Scope::EinsaetzeRead | Scope::MeldungenWrite
        )
    }
}
