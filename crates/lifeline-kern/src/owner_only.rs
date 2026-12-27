//! Dateien und Verzeichnisse, die nur das Konto des Servers lesen darf (LLH-2189).
//!
//! Datenbank, Sicherungen, Akte-ZIPs und TLS-Schlüssel tragen Passwort-Hashes, TOTP-Secrets,
//! den privaten Instanzschlüssel und Gesundheitsdaten. Diese Helfer legen sie mit festen Rechten
//! an; `File::create`, `create_dir_all` oder `tempfile::tempdir_in` setzen sie aus der umask,
//! typischerweise 0644 und 0755, und auf einem gemeinsam genutzten Rechner (Mini-PC im ELW) läse
//! dann jedes andere Konto mit. Im Binary fängt die umask aus [`restrict_umask`] die übrigen
//! Stellen ab. Rechte vorhandener Dateien ändert hier nichts; offene
//! Rechte meldet der Start ([`open_mode_warning`]).
//!
//! Außerhalb von Unix gibt es keinen Modus; dort tun die Helfer, was ihr std-Gegenstück tut.

use std::fs::File;
use std::io;
use std::path::Path;

/// `OpenOptions`, die eine neue Datei mit 0600 anlegen.
fn new_file_0600() -> std::fs::OpenOptions {
    let mut optionen = std::fs::OpenOptions::new();
    optionen.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        optionen.mode(0o600);
    }
    optionen
}

/// Legt `pfad` leer an, falls es ihn noch nicht gibt. Eine vorhandene Datei bleibt, wie sie ist.
pub fn create_file(pfad: &Path) -> io::Result<()> {
    match new_file_0600().open(pfad) {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        Err(e) => Err(e),
    }
}

/// Öffnet `pfad` neu zum Schreiben; gibt es ihn schon, scheitert der Aufruf (`AlreadyExists`).
pub fn open_new(pfad: &Path) -> io::Result<File> {
    new_file_0600().open(pfad)
}

/// Wie `std::fs::create_dir_all`, legt jede fehlende Ebene aber mit 0700 an. Vorhandene Ebenen
/// bleiben, wie sie sind: ein vom Betreiber gewähltes Verzeichnis gehört ihm.
pub fn create_dir_all(pfad: &Path) -> io::Result<()> {
    let mut bauer = std::fs::DirBuilder::new();
    bauer.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        bauer.mode(0o700);
    }
    bauer.create(pfad)
}

/// Ein Zwischenverzeichnis unter `basis` mit 0700, das beim Fallenlassen verschwindet.
pub fn tempdir_in(basis: &Path, praefix: &str) -> io::Result<tempfile::TempDir> {
    let mut bauer = tempfile::Builder::new();
    bauer.prefix(praefix);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        bauer.permissions(std::fs::Permissions::from_mode(0o700));
    }
    bauer.tempdir_in(basis)
}

/// Ersetzt `pfad` durch `inhalt`, ohne dass der Inhalt je in einer Datei mit weiteren Rechten
/// steht: geschrieben wird in eine Zwischendatei mit 0600 daneben, die dann `pfad` ersetzt. Wer
/// die alte Datei geöffnet hält, sieht den neuen Inhalt nicht.
pub fn replace(pfad: &Path, inhalt: &[u8]) -> io::Result<()> {
    use std::io::Write;
    let verzeichnis = match pfad.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    // `tempfile` legt die Zwischendatei mit 0600 an und räumt sie bei jedem Fehler weg.
    let mut zwischen = tempfile::Builder::new()
        .prefix(".lifeline-ersetzen-")
        .tempfile_in(verzeichnis)?;
    zwischen.write_all(inhalt)?;
    zwischen.as_file().sync_all()?;
    zwischen.persist(pfad).map_err(|e| e.error)?;
    Ok(())
}

/// Der Modus einer Datei, wenn Gruppe oder andere darauf zugreifen dürfen (Unix); sonst `None`.
/// Folgt Symlinks wie das Lesen selbst.
pub fn offener_modus(pfad: &Path) -> Option<u32> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let modus = std::fs::metadata(pfad).ok()?.permissions().mode() & 0o777;
        (modus & 0o077 != 0).then_some(modus)
    }
    #[cfg(not(unix))]
    {
        let _ = pfad;
        None
    }
}

/// Eine Warnung für das Start-Log, wenn Gruppe oder andere auf `pfad` zugreifen dürfen (Unix);
/// sonst `None`, auch wenn es die Datei nicht gibt. `was` nennt die Datei für Menschen.
pub fn open_mode_warning(pfad: &Path, was: &str) -> Option<String> {
    let modus = offener_modus(pfad)?;
    Some(format!(
        "{was} {} ist für Gruppe oder andere zugänglich (Modus {modus:o}): chmod 600",
        pfad.display()
    ))
}

/// Setzt die umask des Prozesses auf 0o077 (Unix): Was ein Teil des Servers ohne die Helfer
/// oben anlegt, bekommt so dennoch nur Besitzerrechte. Nur das Binary ruft das beim Start auf,
/// nie ein Test: die umask gilt für alle Threads.
pub fn restrict_umask() {
    #[cfg(unix)]
    rustix::process::umask(rustix::fs::Mode::from_raw_mode(0o077));
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn modus(pfad: &Path) -> u32 {
        std::fs::metadata(pfad).unwrap().permissions().mode() & 0o777
    }

    fn setze(pfad: &Path, modus: u32) {
        std::fs::set_permissions(pfad, std::fs::Permissions::from_mode(modus)).unwrap();
    }

    #[test]
    fn create_file_legt_leer_mit_0600_an() {
        let dir = tempfile::tempdir().unwrap();
        let pfad = dir.path().join("neu.db");
        create_file(&pfad).unwrap();
        assert_eq!(modus(&pfad), 0o600);
        assert_eq!(std::fs::metadata(&pfad).unwrap().len(), 0);
    }

    #[test]
    fn create_file_laesst_eine_vorhandene_datei_samt_rechten_stehen() {
        let dir = tempfile::tempdir().unwrap();
        let pfad = dir.path().join("alt.db");
        std::fs::write(&pfad, "inhalt").unwrap();
        setze(&pfad, 0o640);
        create_file(&pfad).unwrap();
        assert_eq!(modus(&pfad), 0o640);
        assert_eq!(std::fs::read_to_string(&pfad).unwrap(), "inhalt");
    }

    #[test]
    fn open_new_legt_mit_0600_an_und_ueberschreibt_nie() {
        let dir = tempfile::tempdir().unwrap();
        let pfad = dir.path().join("sicherung.part");
        drop(open_new(&pfad).unwrap());
        assert_eq!(modus(&pfad), 0o600);
        assert_eq!(
            open_new(&pfad).unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
    }

    #[test]
    fn create_dir_all_legt_fehlende_ebenen_mit_0700_an_und_laesst_vorhandene_stehen() {
        let dir = tempfile::tempdir().unwrap();
        let vorhanden = dir.path().join("vorhanden");
        std::fs::create_dir(&vorhanden).unwrap();
        setze(&vorhanden, 0o750);
        let ziel = vorhanden.join("a").join("b");

        create_dir_all(&ziel).unwrap();
        create_dir_all(&ziel).unwrap();

        assert_eq!(modus(&vorhanden), 0o750);
        assert_eq!(modus(&vorhanden.join("a")), 0o700);
        assert_eq!(modus(&ziel), 0o700);
    }

    #[test]
    fn tempdir_in_hat_0700_und_traegt_das_praefix() {
        let dir = tempfile::tempdir().unwrap();
        let zwischen = tempdir_in(dir.path(), ".lifeline-test-").unwrap();
        assert_eq!(modus(zwischen.path()), 0o700);
        assert!(zwischen
            .path()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with(".lifeline-test-"));
    }

    #[test]
    fn replace_schreibt_nie_in_die_offene_alte_datei() {
        use std::io::Read;
        let dir = tempfile::tempdir().unwrap();
        let pfad = dir.path().join("schluessel.pem");
        std::fs::write(&pfad, "alt").unwrap();
        setze(&pfad, 0o644);
        let mut offen_gehalten = File::open(&pfad).unwrap();

        replace(&pfad, b"neu").unwrap();

        let mut gesehen = String::new();
        offen_gehalten.read_to_string(&mut gesehen).unwrap();
        assert_eq!(gesehen, "alt");
        assert_eq!(std::fs::read_to_string(&pfad).unwrap(), "neu");
        assert_eq!(modus(&pfad), 0o600);
        assert_eq!(
            std::fs::read_dir(dir.path()).unwrap().count(),
            1,
            "keine Zwischendatei bleibt liegen"
        );
    }

    #[test]
    fn open_mode_warning_nennt_datei_und_modus_bei_offenen_rechten() {
        let dir = tempfile::tempdir().unwrap();
        let pfad = dir.path().join("lifeline.db");
        std::fs::write(&pfad, "").unwrap();

        setze(&pfad, 0o600);
        assert_eq!(open_mode_warning(&pfad, "Datenbank"), None);

        setze(&pfad, 0o640);
        let warnung = open_mode_warning(&pfad, "Datenbank").expect("Warnung bei 0640");
        assert!(warnung.contains("Datenbank"), "{warnung}");
        assert!(warnung.contains(&pfad.display().to_string()), "{warnung}");
        assert!(warnung.contains("640"), "{warnung}");
        assert!(warnung.contains("chmod 600"), "{warnung}");
    }

    #[test]
    fn open_mode_warning_schweigt_ohne_datei() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            open_mode_warning(&dir.path().join("fehlt.db"), "Datenbank"),
            None
        );
    }
}
