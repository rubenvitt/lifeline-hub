//! Quellwurzeln der Bibliothek aus `quellwurzeln.txt` (LLH-2697, ADR-0204), für Wächter und
//! Tests, die den Quelltext durchsuchen. Seit dem Schnitt in Crates liegt der Code nicht mehr nur
//! unter `src/`; wer nur dort sucht, übersieht still, was umgezogen ist. Nur für Tests: im Kern
//! unter `cfg(test)`, für die Crates darüber über das Feature `testhilfen`.

use std::path::{Path, PathBuf};

/// Wurzel des Repos (Workspace): zwei Ebenen über diesem Crate.
pub fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .expect("Repo-Wurzel lesbar")
}

/// Die Quellwurzeln, relativ zur Repo-Wurzel, in der Reihenfolge der Liste (`src` zuerst).
pub fn liste() -> Vec<String> {
    let pfad = repo().join("quellwurzeln.txt");
    let text =
        std::fs::read_to_string(&pfad).unwrap_or_else(|e| panic!("{} lesbar: {e}", pfad.display()));
    text.lines()
        .map(|z| z.split('#').next().unwrap_or("").trim())
        .filter(|z| !z.is_empty())
        .map(str::to_string)
        .collect()
}

/// Alle Rust-Dateien unter allen Quellwurzeln, als Pfad relativ zur Repo-Wurzel
/// (`src/app.rs`, `crates/lifeline-kern/src/db.rs`), sortiert.
pub fn rust_dateien() -> Vec<PathBuf> {
    let wurzel = repo();
    let mut dateien = Vec::new();
    for w in liste() {
        sammle(&wurzel, &wurzel.join(&w), &mut dateien);
    }
    dateien.sort();
    dateien
}

fn sammle(wurzel: &Path, dir: &Path, aus: &mut Vec<PathBuf>) {
    let Ok(eintraege) = std::fs::read_dir(dir) else {
        panic!("Quellwurzel {} fehlt", dir.display());
    };
    for e in eintraege.flatten() {
        let p = e.path();
        if p.is_dir() {
            sammle(wurzel, &p, aus);
        } else if p.extension().is_some_and(|x| x == "rs") {
            aus.push(p.strip_prefix(wurzel).unwrap_or(&p).to_path_buf());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Jedes Crate, das `src/lib.rs` oder die `lib.rs` einer gelisteten Wurzel per
    /// `pub use lifeline_<name>::` weitergibt, steht mit `crates/lifeline-<name>/src` in der Liste
    /// (die Fachmodule geben Fach A und B weiter, LLH-2699, LLH-2700); jede Wurzel der Liste hat
    /// Rust-Dateien.
    #[test]
    fn liste_deckt_die_fassade() {
        let liste = liste();
        assert_eq!(liste.first().map(String::as_str), Some("src"), "src zuerst");
        let lib: String = liste
            .iter()
            .filter_map(|w| std::fs::read_to_string(repo().join(w).join("lib.rs")).ok())
            .collect();
        let mut crates: Vec<String> = lib
            .lines()
            .filter_map(|z| z.trim_start().strip_prefix("pub use lifeline_"))
            .filter_map(|rest| rest.split("::").next())
            .map(|name| format!("crates/lifeline-{}/src", name.replace('_', "-")))
            .collect();
        crates.sort();
        crates.dedup();
        assert!(!crates.is_empty(), "src/lib.rs gibt kein Crate weiter");
        assert!(crates.contains(&"crates/lifeline-einsatz/src".to_string()));
        assert!(crates.contains(&"crates/lifeline-fuehrung/src".to_string()));
        for c in &crates {
            assert!(liste.contains(c), "quellwurzeln.txt nennt {c} nicht");
        }
        for w in &liste {
            let n = rust_dateien().iter().filter(|p| p.starts_with(w)).count();
            assert!(n > 0, "Quellwurzel {w} ohne Rust-Dateien");
        }
    }

    #[test]
    fn rust_dateien_reichen_ueber_alle_wurzeln() {
        let dateien = rust_dateien();
        assert!(dateien.contains(&PathBuf::from("src/app.rs")));
        assert!(dateien.contains(&PathBuf::from("crates/lifeline-kern/src/db.rs")));
    }
}
