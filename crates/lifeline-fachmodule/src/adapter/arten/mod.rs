//! Die Adapterarten dieses Builds (`art::Verzeichnis::produktiv`).

pub mod divera;
pub mod divera_fms;
pub mod hiorg_efs;
pub mod stammdaten_abruf;

/// Herkunft der Kennungen, die eine Art ohne Einstellung „Herkunft“ selbst setzt (Anzeige und
/// Vorgabe im Stammdaten-Eingang).
pub fn herkunft_vorgabe(art: &str) -> Option<&'static str> {
    (art == hiorg_efs::CODE).then_some(hiorg_efs::HERKUNFT)
}
