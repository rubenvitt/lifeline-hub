//! Teil von `ios_push` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen. Das Modul
//! selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad weiter.

use crate::benachrichtigung::BenachrichtigungEreignis;
use crate::helfer::pager::PagerKlartext;
use crate::helfer::push::{HelferGeraetPush, HelferPushAnmeldung};

pub mod relais;
pub mod repo;

/// Eine Benachrichtigung für einen Nutzer: an jedes seiner Geräte.
#[derive(Debug, Clone)]
pub struct IosSendung {
    pub benutzer_id: i64,
    /// Das Live-Ereignis der Benachrichtigung (nur Kennungen); den Text bildet der Versand.
    pub ereignis: BenachrichtigungEreignis,
    /// Alarm: zeitkritisch und auch bei stummer Art; sonst Hinweis.
    pub alarm: bool,
}

/// Der Versand an iPhones, wie Fach A und B ihn kennen (LLH-2040; Schnittstelle seit LLH-2699,
/// ADR-0204): `benachrichtigung` übergibt die Sendungen, den Text bildet der Versand selbst. Für
/// die Helfer-App übergibt `helfer` (Fach B) den Klartext, verschlüsselt wird beim Versand
/// (LLH-2700). Der Versand (`IosPush`) liegt in `lifeline-fachmodule`, weil er die Inhalte der
/// Meldungen liest; er wird beim Start mit `--ios-push` am Live-Hub eingerichtet
/// (`LiveHub::ios_push_einrichten`).
pub trait IosVersand: std::any::Any + Send + Sync {
    /// Versendet die Sendungen an alle Geräte ihrer Nutzer, in einem eigenen Task: der Aufrufer
    /// wartet nie auf das Relais.
    fn versenden(&self, sendungen: Vec<IosSendung>);

    /// Schickt einen Auftrag an die Push-Anmeldungen der Helfer-App (ADR-0111), im Hintergrund.
    fn versenden_helfer(
        &self,
        auftrag_id: i64,
        sendungen: Vec<(HelferPushAnmeldung, PagerKlartext)>,
    );

    /// Schickt einen Alarm an die Push-Anmeldungen der Helfergeräte (ADR-0176), im Hintergrund;
    /// meldet die Übergabe je Gerät der Leitung über `live`.
    fn versenden_helfer_alarm(
        &self,
        alarm_id: i64,
        live: crate::live::LiveHub,
        sendungen: Vec<(HelferGeraetPush, PagerKlartext)>,
    );
}
