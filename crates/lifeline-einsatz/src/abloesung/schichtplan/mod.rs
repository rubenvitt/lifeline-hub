//! Teil von `abloesung::schichtplan` in Fach A (LLH-2699, ADR-0204): nur, was Module hier brauchen.
//! Das Modul selbst liegt in `lifeline-fachmodule` und gibt diesen Teil unter demselben Pfad
//! weiter.

use crate::wire_enum::wire_enum;
use serde::Serialize;
use utoipa::ToSchema;

pub mod hinweis;
pub mod kopplung;
pub mod vollzug;
pub mod wechselpunkte;

wire_enum! {
    /// Art eines Postens im Plan (`einsatz_planschicht.posten_art`). Wire == `as_str()`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum PostenArt {
        /// Eine Einheit des Einsatzes.
        Einheit => "einheit",
        /// Eine Unfallhilfsstelle.
        Uhs => "uhs",
        /// Die Zeile „Pause“: nimmt viele Personen zu verschiedenen Zeiten auf, ohne Soll.
        Pause => "pause",
    }
    try_from = |s| format!("Ungültige Art eines Postens: {s}");
}

/// Ein Posten: Art und die zur Art passende Kennung.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Posten {
    Einheit(i64),
    Uhs(i64),
    Pause,
}

impl Posten {
    pub fn art(self) -> PostenArt {
        match self {
            Posten::Einheit(_) => PostenArt::Einheit,
            Posten::Uhs(_) => PostenArt::Uhs,
            Posten::Pause => PostenArt::Pause,
        }
    }

    pub fn einheit_id(self) -> Option<i64> {
        match self {
            Posten::Einheit(id) => Some(id),
            _ => None,
        }
    }

    pub fn uhs_id(self) -> Option<i64> {
        match self {
            Posten::Uhs(id) => Some(id),
            _ => None,
        }
    }

    /// Aus den gespeicherten Spalten; `None` bei einer Zeile, die der CHECK nicht zulässt.
    pub fn aus_spalten(art: &str, einheit_id: Option<i64>, uhs_id: Option<i64>) -> Option<Self> {
        match (PostenArt::parse(art)?, einheit_id, uhs_id) {
            (PostenArt::Einheit, Some(id), None) => Some(Posten::Einheit(id)),
            (PostenArt::Uhs, None, Some(id)) => Some(Posten::Uhs(id)),
            (PostenArt::Pause, None, None) => Some(Posten::Pause),
            _ => None,
        }
    }
}
