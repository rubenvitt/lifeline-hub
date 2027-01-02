//! Die App unter ihrem alten Namen „Lifeline Hub“ (LLH-2804), nur macOS.
//!
//! Der Updater tauscht den Inhalt des Bündels am alten Ort; dort bleibt es eine App. Wer Lageline
//! dagegen aus dem Disk-Image nach „Programme“ zieht, hat die alte daneben: gleiche Bundle-ID,
//! zwei Symbole, und `lifeline://` träfe mal die eine, mal die andere. Diese legt die neue beim
//! Start in den Papierkorb. Unter Windows räumt der Installer auf (`nsis/umbenennung.nsh`).

use std::path::{Path, PathBuf};

const ALTES_BUENDEL: &str = "Lifeline Hub.app";

/// Wo die alte App läge: neben dem Bündel, aus dem `programm` läuft. `None` außerhalb eines
/// Bündels (Entwicklungslauf) und wenn dort das eigene Bündel liegt: nach einem Update trägt es
/// noch den alten Dateinamen, womöglich in anderer Schreibweise oder hinter einem Symlink.
fn daneben(programm: &Path) -> Option<PathBuf> {
    let buendel = programm
        .ancestors()
        .find(|pfad| pfad.extension().is_some_and(|endung| endung == "app"))?;
    let alt = buendel.with_file_name(ALTES_BUENDEL);
    (alt != buendel && !dasselbe(&alt, buendel)).then_some(alt)
}

/// Ob beide Pfade zum selben Verzeichnis führen. Ein Vergleich der Namen genügt nicht: das
/// Dateisystem von macOS unterscheidet üblicherweise keine Groß- und Kleinschreibung.
#[cfg(unix)]
fn dasselbe(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (std::fs::metadata(a), std::fs::metadata(b)) {
        (Ok(a), Ok(b)) => (a.dev(), a.ino()) == (b.dev(), b.ino()),
        _ => false,
    }
}

/// Nur für die Tests unter Windows; aufgeräumt wird hier allein auf macOS.
#[cfg(not(unix))]
fn dasselbe(a: &Path, b: &Path) -> bool {
    a == b
}

/// Legt eine alte App neben der eigenen in den Papierkorb, wenn sie dieselbe Bundle-ID trägt.
/// Im eigenen Konto läuft sie dann nicht: `tauri-plugin-single-instance` lässt je Bundle-ID nur
/// eine Instanz zu. In einem zweiten, gerade angemeldeten Konto kann sie offen sein; dort läuft sie
/// bis zum Beenden weiter.
/// Scheitert es (etwa ohne Schreibrecht in „Programme“), bleibt sie liegen und die Hülle startet.
#[cfg(target_os = "macos")]
pub fn aufraeumen(kennung: &str) {
    use objc2_foundation::{NSBundle, NSFileManager, NSString, NSURL};

    let Some(alt) = std::env::current_exe()
        .ok()
        .and_then(|programm| daneben(&programm))
        .filter(|alt| alt.exists())
    else {
        return;
    };
    let url = NSURL::fileURLWithPath(&NSString::from_str(&alt.to_string_lossy()));
    let gleiche_app = NSBundle::bundleWithURL(&url)
        .and_then(|buendel| buendel.bundleIdentifier())
        .is_some_and(|gefunden| gefunden.to_string() == kennung);
    if !gleiche_app {
        return;
    }
    match NSFileManager::defaultManager().trashItemAtURL_resultingItemURL_error(&url, None) {
        Ok(()) => log::info!("Alte App in den Papierkorb gelegt: {}", alt.display()),
        Err(fehler) => log::warn!(
            "Alte App {} bleibt liegen: {}",
            alt.display(),
            fehler.localizedDescription()
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn die_alte_app_liegt_neben_der_neuen() {
        assert_eq!(
            daneben(Path::new(
                "/Applications/Lageline.app/Contents/MacOS/lifeline-desktop"
            )),
            Some(PathBuf::from("/Applications/Lifeline Hub.app"))
        );
    }

    /// Nach einem Update trägt das eigene Bündel noch den alten Namen: die App legte sich selbst
    /// in den Papierkorb.
    #[test]
    fn das_eigene_buendel_ist_nie_die_alte_app() {
        assert_eq!(
            daneben(Path::new(
                "/Applications/Lifeline Hub.app/Contents/MacOS/lifeline-desktop"
            )),
            None
        );
    }

    /// Nur anders geschrieben oder über einen Symlink gestartet: beide Pfade führen zum selben Bündel.
    #[cfg(unix)]
    #[test]
    fn dasselbe_buendel_unter_anderem_namen_ist_nie_die_alte_app() {
        let ordner =
            std::env::temp_dir().join(format!("lageline-alter-name-{}", std::process::id()));
        let alt = ordner.join("Lifeline Hub.app");
        std::fs::create_dir_all(&alt).unwrap();
        let neu = ordner.join("Lageline.app");
        std::os::unix::fs::symlink(&alt, &neu).unwrap();
        let gefunden = daneben(&neu.join("Contents/MacOS/lifeline-desktop"));
        std::fs::remove_dir_all(&ordner).unwrap();
        assert_eq!(gefunden, None);
    }

    #[test]
    fn ausserhalb_eines_buendels_gibt_es_keine() {
        assert_eq!(
            daneben(Path::new("/src/target/debug/lifeline-desktop")),
            None
        );
    }
}
