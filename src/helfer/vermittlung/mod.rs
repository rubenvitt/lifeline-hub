//! Vermittlung der Helfergeräte vom Hub an das ELW (LLH-2392, ADR-0153): Der Hub reicht Anmeldung,
//! Ziel, „Ich bin raus“ und Position über die Instanzkopplung an das ELW weiter, das den Einsatz
//! führt. Hier der Schalter der Fähigkeit `helfer_vermittlung`, die Grenzen und die Einträge der
//! Helferfelder im `SpiegelPaket`.
//!
//! - [`ausgang`]: der Ausgang des Hubs; eine Meldung bleibt, bis das ELW sie quittiert.
//! - [`abbildung`]: Verweise auf Zeilen des Einsatzes zwischen Hub und ELW.
//! - [`hub`]: die vermittelte Helfer-Kopplung am Hub.
//! - [`fern`]: das ELW verarbeitet die Meldungen des Hubs.

pub mod abbildung;
pub mod ausgang;
pub mod fern;
pub mod hub;

use crate::wire_enum::wire_enum;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// Höchstzahl Meldungen je Antwort des Hubs.
pub const HELFER_MELDUNGEN_MAX: usize = 200;
/// Höchstens so viele Bytes Meldungen je Antwort, die älteste zuerst; Stopp an der ersten, die
/// nicht mehr passt.
pub const HELFER_MELDUNGEN_BYTES_MAX: usize = 64 * 1024;
/// Größte `daten` (JSON) einer Meldung oder eines Entscheids.
pub const HELFER_DATEN_BYTES_MAX: usize = 16 * 1024;
/// Höchstzahl Entscheide je Anfrage des ELW.
pub const HELFER_ENTSCHEIDE_MAX: usize = 100;
/// Höchstzahl Meldungs- bzw. Entscheid-Quittungen je Paket.
pub const HELFER_QUITTUNGEN_MAX: usize = 200;
/// Höchstzahl gewünschter bzw. gelieferter Positionen je Paket.
pub const HELFER_POSITIONEN_MAX: usize = 200;
/// Alle Helferfelder der Anfrage des ELW zusammen.
pub const HELFER_ANFRAGE_BYTES_MAX: usize = 32 * 1024;
/// Alle Helferfelder der Antwort des Hubs zusammen.
pub const HELFER_ANTWORT_BYTES_MAX: usize = 96 * 1024;
/// Höchstzahl offener Meldungen je Einsatz am Hub; darüber 503 [`GRUND_AUSGANG_VOLL`].
pub const AUSGANG_JE_EINSATZ_MAX: usize = 500;
/// Danach löscht der Takt eine Meldung ohne Zustellung.
pub const AUSGANG_ALTER_MAX: Duration = Duration::from_secs(24 * 60 * 60);
/// Danach verfällt eine gepufferte Position.
pub const POSITION_ALTER_MAX: Duration = Duration::from_secs(120);
/// Größte `ferne_kennung` (UUID v4 in Bindestrich-Form).
pub const KENNUNG_BYTES_MAX: usize = 36;

/// `reason` des 503, wenn der Ausgang eines Einsatzes [`AUSGANG_JE_EINSATZ_MAX`] erreicht hat.
pub const GRUND_AUSGANG_VOLL: &str = "relay_backlog";

/// Ob eine Kennung eines Helfers ins Paket darf: höchstens [`KENNUNG_BYTES_MAX`] Byte und
/// nennbar wie eine Aktenkennung (belegt im JSON genau ihre Länge).
pub fn is_kennung_gueltig(kennung: &str) -> bool {
    kennung.len() <= KENNUNG_BYTES_MAX
        && crate::instanz::spiegel::paket::is_kennung_nennbar(kennung)
}

/// Ob `daten` einer Meldung oder eines Entscheids als JSON höchstens
/// [`HELFER_DATEN_BYTES_MAX`] Byte belegen.
pub fn is_daten_klein(daten: &serde_json::Value) -> bool {
    serde_json::to_vec(daten).is_ok_and(|v| v.len() <= HELFER_DATEN_BYTES_MAX)
}

impl HelferMeldung {
    /// Die Art der Meldung; `None`, wenn diese Seite sie nicht kennt.
    pub fn art(&self) -> Option<MeldungArt> {
        MeldungArt::parse(&self.art)
    }

    /// Ob die Meldung die Prüfung des Pakets beim ELW besteht (`SpiegelPaket::check`): Kennung,
    /// Einsatzkennung und Größe der Daten.
    pub fn is_gueltig(&self) -> bool {
        is_kennung_gueltig(&self.kennung)
            && crate::instanz::spiegel::paket::is_kennung_nennbar(&self.einsatz)
            && is_daten_klein(&self.daten)
    }
}

impl HelferPosition {
    /// Ob die Koordinaten im Wertebereich liegen und die Genauigkeit endlich und nicht negativ
    /// ist.
    pub fn is_gueltig(&self) -> bool {
        is_kennung_gueltig(&self.kennung)
            && (-90.0..=90.0).contains(&self.lat)
            && (-180.0..=180.0).contains(&self.lon)
            && self.genauigkeit.is_none_or(|g| g.is_finite() && g >= 0.0)
    }
}

wire_enum! {
    /// Art einer Meldung des Hubs an das ELW (`helfer_vermittlung_ausgang.art`, CHECK in
    /// Migration 0417).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
    pub enum MeldungArt {
        /// Das Helfergerät hat sich angemeldet (Profil und Ziel in `daten`).
        Angemeldet => "angemeldet",
        /// Das Gerät hat sein Ziel geändert.
        ZielGeaendert => "ziel_geaendert",
        /// Das Gerät hat sich abgemeldet.
        Abgemeldet => "abgemeldet",
        /// „Ich bin raus“.
        Raus => "raus",
        /// Die Ortung ist pausiert.
        Pausiert => "pausiert",
        /// Die Ortung läuft wieder.
        Fortgesetzt => "fortgesetzt",
        /// Ein Schritt an einem Auftrag (Annehmen, Ablehnen, Erledigt).
        Quittung => "quittung",
    }
}

/// Eine Meldung des Hubs an das ELW, das den Einsatz führt.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelferMeldung {
    /// Kennung der Meldung im Ausgang des Hubs; das ELW quittiert sie damit.
    pub id: i64,
    /// `ferne_kennung` der Helfer-Kopplung.
    pub kennung: String,
    /// `einsatz.kennung` des Einsatzes.
    pub einsatz: String,
    /// Wire-Wert von [`MeldungArt`], bewusst als Text: Eine Art, die diese Seite nicht kennt
    /// (neuer Hub, `PROTOKOLL` bleibt 6), darf das Paket nicht unlesbar machen. [`Self::art`]
    /// liefert die bekannte Art, `None` heißt: quittieren und verwerfen. Der Hub setzt hier
    /// immer `MeldungArt::as_str()`.
    pub art: String,
    pub daten: serde_json::Value,
    /// Wann der Hub die Meldung eingereiht hat (`zeit::FORMAT`, UTC).
    pub seit: String,
}

/// Ein Entscheid des ELW zu einer vermittelten Helfer-Kopplung.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelferEntscheid {
    /// `ferne_kennung` der Helfer-Kopplung.
    pub kennung: String,
    pub art: String,
    pub daten: serde_json::Value,
}

/// Die letzte Position eines vermittelten Helfergeräts (`zeitpunkt` in `zeit::FORMAT`, UTC).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HelferPosition {
    /// `ferne_kennung` der Helfer-Kopplung.
    pub kennung: String,
    pub lat: f64,
    pub lon: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub genauigkeit: Option<f64>,
    pub zeitpunkt: String,
}

static AKTIV: AtomicBool = AtomicBool::new(true);

/// Ob diese Instanz die Fähigkeit `helfer_vermittlung` beim Melden nennt und verarbeitet: immer,
/// außer ein Test stellt eine ältere Version nach ([`helfer_vermittlung_fuer_tests`]).
pub fn is_aktiv() -> bool {
    AKTIV.load(Ordering::Relaxed)
}

/// Test-Hook: lässt diese Instanz wie eine ältere Version auftreten (`false`): sie nennt die
/// Fähigkeit nicht, verarbeitet keine Helferfelder und quittiert nichts. Prozessweit für jede
/// Instanz, also nur in einem Test-Binary mit nacheinander laufenden Tests aufrufen. Nicht
/// `cfg(test)`, kein Aufrufer im Produktcode.
#[doc(hidden)]
pub fn helfer_vermittlung_fuer_tests(an: bool) {
    AKTIV.store(an, Ordering::Relaxed);
}
