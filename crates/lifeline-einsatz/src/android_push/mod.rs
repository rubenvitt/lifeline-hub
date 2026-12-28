//! Meldungen an die Android-App bei geschlossener App (LLH-2633, ADR-0197).
//!
//! Die App hält einen Dauerdienst (`remoteMessaging`) mit einer Verbindung je Server, an dem die
//! Person den Schalter „Auch bei geschlossener App“ an hat; kein Google-Dienst, kein Relais. Der
//! Server reicht über `GET /api/android-push/live` dieselben Benachrichtigungen weiter wie über
//! die Live-Ströme der Oberfläche ([`crate::benachrichtigung::zustellen`]), je Empfänger mit Text
//! wie `GET /api/notifications/{id}` (`ios_push::inhalt::klartext`).
//!
//! - Stilles nie, eine auf dem Gerät stumme Hinweis-Art nie, ein Alarm immer (wie iOS-Push).
//! - Ein Quittieren geht als `quittiert` mit, damit die Meldung am Gerät verschwindet.
//! - Kein Hub-Weg: jeder Server, an dem das Gerät angemeldet ist, meldet selbst.
//! - Kein Geheimnis und kein Text in einem Log.

pub mod repo;

use crate::benachrichtigung::BenachrichtigungEreignis;
use crate::wire_enum::wire_enum;
use std::sync::Arc;
use tokio::sync::broadcast;

wire_enum! {
    /// Ereignisse des Gerätestroms `GET /api/android-push/live`: eine eigene Familie neben
    /// `LiveEvent` (ADR-0197), gepinnt in `tests/enum_wire_kontrakt.rs` und im Leser der App
    /// (`Meldungsleser` in `android/kern`).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
    pub enum AndroidPushEreignis {
        /// Eine neue Benachrichtigung mit Text (`ios_push::inhalt::Klartext`).
        Benachrichtigung => "benachrichtigung",
        /// Quittiert: die Mitteilung verschwindet am Gerät.
        Quittiert => "quittiert",
        /// Bis zu welcher Kennung der Strom nachgereicht hat (`{"bis": n}`).
        Stand => "stand",
    }
}

/// Puffer des Verteilers. Ein Strom im Rückstand endet; das Gerät verbindet neu und holt das
/// Verpasste über `seit` nach.
const KAPAZITAET: usize = 1024;

/// Was der Verteiler je Zustellung weiterreicht: Empfänger und Ereignis, wie die Live-Ströme.
pub type Zustellung = Arc<Vec<(i64, BenachrichtigungEreignis)>>;

/// Verteiler der Benachrichtigungen an die offenen Ströme der Android-Geräte. Billig zu klonen;
/// ohne Strom geht nichts verloren, was das Gerät nicht über `seit` nachholt.
#[derive(Clone)]
pub struct AndroidPush {
    tx: broadcast::Sender<Zustellung>,
}

impl Default for AndroidPush {
    fn default() -> Self {
        Self {
            tx: broadcast::channel(KAPAZITAET).0,
        }
    }
}

impl AndroidPush {
    /// Reicht die Ereignisse an alle offenen Ströme; jeder filtert seinen Empfänger.
    pub fn verteilen(&self, ereignisse: &[(i64, BenachrichtigungEreignis)]) {
        if ereignisse.is_empty() || self.tx.receiver_count() == 0 {
            return;
        }
        let _ = self.tx.send(Arc::new(ereignisse.to_vec()));
    }

    pub fn abonnieren(&self) -> broadcast::Receiver<Zustellung> {
        self.tx.subscribe()
    }
}
