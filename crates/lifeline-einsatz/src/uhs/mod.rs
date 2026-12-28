//! Teil von `uhs` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

pub mod anhang;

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
