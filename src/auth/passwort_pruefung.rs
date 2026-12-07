//! Prüfung eines selbst gewählten neuen Passworts (LLH-2284).
//!
//! Zwei Stufen, Regel in `src/AGENTS.md`, „Benutzername und KDF“:
//!
//! - [`pruefe_sofort`] ohne Netz: Länge und die eingebettete Liste häufiger Passwörter.
//!
//! Die Liste `haeufige_passwoerter.txt` stammt aus SecLists
//! (`Passwords/Common-Credentials/xato-net-10-million-passwords-10000.txt`, abgerufen am
//! 07.12.2026), MIT-Lizenz, Copyright (c) 2018 Daniel Miessler. Gefiltert auf 8 bis 128 Zeichen
//! (kürzere lehnt die Länge ab), kleingeschrieben, sortiert, ohne Doppelte:
//!
//! ```text
//! curl -sS https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/Common-Credentials/xato-net-10-million-passwords-10000.txt \
//!   | LC_ALL=C awk '{sub(/\r$/,"")} length($0)>=8 && length($0)<=128' | tr 'A-Z' 'a-z' \
//!   | LC_ALL=C sort -u > src/auth/haeufige_passwoerter.txt
//! ```

use crate::error::AppError;
use std::collections::HashSet;
use std::sync::LazyLock;

/// Meldung bei einem Treffer, gleich für Liste und Leckdienst: sie verrät nicht, ob die
/// Online-Prüfung eingeschaltet ist.
pub(crate) const MELDUNG_LECK: &str =
    "Dieses Passwort ist aus bekannten Datenlecks bekannt und deshalb unsicher. Bitte ein anderes wählen.";

/// Die eingebettete Liste, eine Zeile je Passwort (kleingeschrieben, 8–128 Zeichen, sortiert).
const LISTE: &str = include_str!("haeufige_passwoerter.txt");

static HAEUFIGE: LazyLock<HashSet<&'static str>> = LazyLock::new(|| LISTE.lines().collect());

/// Die Stufe ohne Netz: 400 bei falscher Länge (`pruefe_passwort_laenge`), 422 mit
/// [`MELDUNG_LECK`], wenn das Passwort (ohne Groß- und Kleinschreibung) in der Liste steht.
pub(crate) fn pruefe_sofort(passwort: &str) -> Result<(), AppError> {
    crate::routes::benutzer::pruefe_passwort_laenge(passwort)?;
    if HAEUFIGE.contains(passwort.to_lowercase().as_str()) {
        return Err(AppError::UnprocessableEntity(MELDUNG_LECK.into()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn haeufiges_passwort_ist_422_auch_in_grossbuchstaben() {
        for pw in ["password", "PassWord", "12345678", "QWERTYUIOP"] {
            match pruefe_sofort(pw) {
                Err(AppError::UnprocessableEntity(m)) => assert_eq!(m, MELDUNG_LECK),
                x => panic!("{pw}: {x:?}"),
            }
        }
    }

    #[test]
    fn seltenes_passwort_ist_ok() {
        assert!(pruefe_sofort("Kaffeekanne-Lagekarte-7").is_ok());
    }

    #[test]
    fn laenge_geht_vor_liste() {
        assert!(matches!(
            pruefe_sofort("1234567"),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn liste_ist_sortiert_klein_und_8_bis_128_zeichen() {
        let zeilen: Vec<&str> = LISTE.lines().collect();
        assert!(zeilen.len() > 3000, "{}", zeilen.len());
        for z in &zeilen {
            let n = z.chars().count();
            assert!((8..=128).contains(&n), "{z:?}");
            assert_eq!(*z, z.to_lowercase(), "{z:?}");
        }
        for paar in zeilen.windows(2) {
            assert!(paar[0] < paar[1], "{paar:?}");
        }
    }
}
