//! `updater-signatur`: Werkzeug für den Signaturschlüssel des Desktop-Updaters (LLH-2656).
//!
//! - `schluessel-erzeugen`: neues SLH-DSA-Paar; Passwort aus `UPDATER_SIGNATUR_PASSWORT`.
//! - `algorithmus`: `slh-dsa` oder `ed25519` für den Schlüssel in `UPDATER_SIGNATUR_SCHLUESSEL`.
//! - `signiere --version <v> --oeffentlich <datei.pub> <archiv>…`: schreibt `<archiv>.sig`.
//!
//! Schlüssel und Passwort nur aus der Umgebung, nie als Argument (sonst stünden sie in der
//! Prozessliste und im Protokoll des Laufs).

use std::path::PathBuf;
use std::process::ExitCode;

use updater_signatur::{
    geheim_lesen, oeffentlich_lesen, paar_erzeugen, schluesselzeile, signiere_datei, Algorithmus,
};

fn umgebung(name: &str) -> Result<String, String> {
    std::env::var(name).map_err(|_| format!("{name} fehlt"))
}

fn passwort() -> String {
    std::env::var("UPDATER_SIGNATUR_PASSWORT").unwrap_or_default()
}

fn lauf(args: Vec<String>) -> Result<(), String> {
    match args.first().map(String::as_str) {
        Some("schluessel-erzeugen") => {
            let (pk, sk) = paar_erzeugen(&passwort()).map_err(|e| e.to_string())?;
            println!("Privater Schlüssel (Secret TAURI_SIGNING_PRIVATE_KEY, nie ins Repo):");
            println!("{sk}");
            println!();
            println!("Öffentlicher Schlüssel (in src-tauri/updater-schluessel.pub eintragen):");
            println!("{pk}");
            Ok(())
        }
        Some("algorithmus") => {
            let sk = geheim_lesen(&umgebung("UPDATER_SIGNATUR_SCHLUESSEL")?, &passwort())
                .map_err(|e| e.to_string())?;
            println!(
                "{}",
                match sk.algorithm() {
                    Algorithmus::SlhDsa => "slh-dsa",
                    Algorithmus::Ed25519 => "ed25519",
                }
            );
            Ok(())
        }
        Some("signiere") => {
            let mut version = None;
            let mut oeffentlich = None;
            let mut dateien = Vec::new();
            let mut rest = args[1..].iter();
            while let Some(a) = rest.next() {
                match a.as_str() {
                    "--version" => version = rest.next().cloned(),
                    "--oeffentlich" => oeffentlich = rest.next().map(PathBuf::from),
                    _ => dateien.push(PathBuf::from(a)),
                }
            }
            let version = version.ok_or("--version fehlt")?;
            let pub_datei = oeffentlich.ok_or("--oeffentlich fehlt")?;
            let text = std::fs::read_to_string(&pub_datei)
                .map_err(|e| format!("{}: {e}", pub_datei.display()))?;
            let zeile = schluesselzeile(&text)
                .ok_or_else(|| format!("{}: kein Schlüssel eingetragen", pub_datei.display()))?;
            let pk = oeffentlich_lesen(zeile).map_err(|e| e.to_string())?;
            let sk = geheim_lesen(&umgebung("UPDATER_SIGNATUR_SCHLUESSEL")?, &passwort())
                .map_err(|e| e.to_string())?;
            if dateien.is_empty() {
                return Err("keine Datei zum Signieren".into());
            }
            for d in &dateien {
                signiere_datei(&sk, &pk, d, &version).map_err(|e| e.to_string())?;
                println!("signiert ({}): {}", sk.algorithm(), d.display());
            }
            Ok(())
        }
        _ => Err("Aufruf: updater-signatur schluessel-erzeugen | algorithmus | signiere --version <v> --oeffentlich <datei.pub> <archiv>…".into()),
    }
}

fn main() -> ExitCode {
    match lauf(std::env::args().skip(1).collect()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("FEHLER: {e}");
            ExitCode::FAILURE
        }
    }
}
