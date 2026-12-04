//! Review-Zugang der Helfer-App (LLH-2405, ADR-0157, Spec
//! `docs/superpowers/specs/2026-12-04-wfgllaqq-review-zugang-helfer-app-design.md`).
//!
//! Für die Prüfung der Helfer-App durch die App-Stores hält ein Testserver mit dem Startschalter
//! `--review-zugang-code` selbst einen Einsatz mit einer Helfer-Einladung ohne Ablauf und
//! bestätigt Anmeldungen darüber ohne Einsatzleitung. Ohne den Schalter tut dieses Modul nichts,
//! außer eine übrig gebliebene Review-Einladung zu widerrufen.
//!
//! - [`Schalter`]: der Startschalter. Er hält nur den SHA-256 des Codes, nie den Code.

use crate::geraet::code;
use std::sync::Arc;
use std::time::Duration;

/// So lange nach dem Einlösen wartet die Vorbestätigung: die Antwort auf das Einlösen bleibt
/// `unbestaetigt`, die App geht ihren gewohnten Weg über „Wartet auf Bestätigung“.
pub const BESTAETIGEN_NACH: Duration = Duration::from_secs(2);
/// So lange nach der Bestätigung kommt der Beispielauftrag.
pub const AUFTRAG_NACH: Duration = Duration::from_secs(30);

/// Der Startschalter `--review-zugang-code` (`LIFELINE_REVIEW_ZUGANG_CODE`). Vorgabe aus.
#[derive(Clone, Default)]
pub struct Schalter(Option<Arc<Aktiv>>);

struct Aktiv {
    code_hash: String,
    bestaetigen_nach: Duration,
    auftrag_nach: Duration,
}

impl std::fmt::Debug for Schalter {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(if self.is_an() {
            "Schalter(an)"
        } else {
            "Schalter(aus)"
        })
    }
}

impl Schalter {
    /// Baut den Schalter aus der Startoption: ohne Wert, leer oder nur Leerzeichen ist er aus.
    /// Ein Wert, der nicht die Form eines Einladungscodes hat, ist ein Fehler (der Start bricht
    /// ab); die Meldung nennt den Wert nicht.
    pub fn aus_code(roh: Option<&str>) -> Result<Self, String> {
        let Some(roh) = roh.map(str::trim).filter(|r| !r.is_empty()) else {
            return Ok(Self(None));
        };
        let normal = code::normalisiere(roh).ok_or_else(|| {
            "LIFELINE_REVIEW_ZUGANG_CODE hat nicht die Form eines Einladungscodes \
             (8 Zeichen aus dem Code-Alphabet)."
                .to_string()
        })?;
        Ok(Self(Some(Arc::new(Aktiv {
            code_hash: code::hash(&normal),
            bestaetigen_nach: BESTAETIGEN_NACH,
            auftrag_nach: AUFTRAG_NACH,
        }))))
    }

    /// Derselbe Schalter mit anderen Fristen; nur Tests rufen das, um nicht zu warten.
    pub fn mit_fristen(self, bestaetigen_nach: Duration, auftrag_nach: Duration) -> Self {
        Self(self.0.map(|a| {
            Arc::new(Aktiv {
                code_hash: a.code_hash.clone(),
                bestaetigen_nach,
                auftrag_nach,
            })
        }))
    }

    pub fn is_an(&self) -> bool {
        self.0.is_some()
    }

    /// SHA-256 des Codes; `None` ohne Schalter.
    pub fn code_hash(&self) -> Option<&str> {
        self.0.as_deref().map(|a| a.code_hash.as_str())
    }

    /// (Wartezeit bis zur Bestätigung, danach bis zum Beispielauftrag); `None` ohne Schalter.
    pub fn fristen(&self) -> Option<(Duration, Duration)> {
        self.0
            .as_deref()
            .map(|a| (a.bestaetigen_nach, a.auftrag_nach))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schalter_ohne_wert_ist_aus() {
        for roh in [None, Some(""), Some("  ")] {
            assert!(!Schalter::aus_code(roh).unwrap().is_an(), "{roh:?}");
        }
        assert!(!Schalter::default().is_an());
    }

    #[test]
    fn schalter_normalisiert_wie_die_app() {
        let a = Schalter::aus_code(Some("rev1-ew23")).unwrap();
        let b = Schalter::aus_code(Some(" REV1EW23 ")).unwrap();
        assert!(a.is_an());
        assert_eq!(a.code_hash(), Some(code::hash("REV1EW23").as_str()));
        assert_eq!(a.code_hash(), b.code_hash());
    }

    #[test]
    fn falsche_form_nennt_den_wert_nicht() {
        let fehler = Schalter::aus_code(Some("geheim!")).unwrap_err();
        assert!(!fehler.contains("geheim"), "{fehler}");
        assert!(fehler.contains("LIFELINE_REVIEW_ZUGANG_CODE"), "{fehler}");
    }

    #[test]
    fn debug_zeigt_keinen_hash() {
        let an = Schalter::aus_code(Some("REV1EW23")).unwrap();
        assert_eq!(format!("{an:?}"), "Schalter(an)");
        assert_eq!(format!("{:?}", Schalter::default()), "Schalter(aus)");
    }

    #[test]
    fn fristen_sind_vorgabe_und_im_test_stellbar() {
        let an = Schalter::aus_code(Some("REV1EW23")).unwrap();
        assert_eq!(an.fristen(), Some((BESTAETIGEN_NACH, AUFTRAG_NACH)));
        let kurz = an.mit_fristen(Duration::ZERO, Duration::from_millis(5));
        assert_eq!(kurz.fristen(), Some((Duration::ZERO, Duration::from_millis(5))));
    }
}
