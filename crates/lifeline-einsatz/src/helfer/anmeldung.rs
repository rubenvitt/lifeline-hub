//! Teil von `helfer::anmeldung` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das
//! Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

wire_enum! {
    /// Warum eine Helfer-Kopplung endet. Jedes Ende ist für das Gerät 401, auch die Ablehnung:
    /// sie löscht die Sitzungen (`routes::helfer::ablehnen`). Die App nennt den Grund aus der
    /// letzten bekannten Antwort selbst; `rejected` liefert `GET /api/devices/me` nur für eine
    /// abgelehnte Kopplung, die noch eine Sitzung hätte.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum HelferEndeGrund {
        /// Der Einsatz ist beendet. Steht in `geraet_kopplung.ende_grund`, wenn der Abgleich die
        /// Kopplung am abgeschlossenen Spiegel widerruft (`geraet::repo::widerrufe_am_spiegel`).
        EinsatzBeendet => "incident_closed",
        /// Die Leitung hat die Kopplung widerrufen.
        Widerrufen => "revoked",
        /// Die Kopplung ist abgelaufen.
        Abgelaufen => "expired",
        /// Die Leitung hat die Anmeldung abgelehnt.
        Abgelehnt => "rejected",
        /// Die Kraft hat sich abgemeldet.
        Abgemeldet => "signed_out",
        /// Die Führung des Einsatzes ist gewechselt (LLH-2392); steht in
        /// `geraet_kopplung.ende_grund` (CHECK in Migration 0417), wie `incident_closed`.
        LeadChanged => "lead_changed",
    }
}
