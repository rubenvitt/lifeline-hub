//! Wächter über die Ausnahmen der Lesefrist (LLH-2226, ADR-0125).
//!
//! Eine Leseanweisung, die mit [`OHNE_FRIST`] beginnt, rechnet ohne Frist und kann ihre
//! Verbindung beliebig lange halten. Das ist nur für einen Lesestream recht, dessen Verbraucher
//! je Zeile schreibt oder wartet (die Wanduhr der Anweisung zählte das mit). Damit keine Ausnahme
//! still dazukommt oder als toter Eintrag stehen bleibt, führt [`ERLAUBT`] jede Datei unter
//! den Quellwurzeln (`quellwurzeln.txt`), die den Marker trägt, mit ihrem Grund.

use lifeline_hub::db::OHNE_FRIST;
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

/// Dateien, die den Marker tragen dürfen, mit Grund. Ein neuer Eintrag braucht einen eigenen.
const ERLAUBT: &[(&str, &str)] = &[(
    "crates/lifeline-fachmodule/src/einsatz/archiv/bauen.rs",
    "Archivbau streamt die Quelltabelle und schreibt je Zeile ins Archiv; die Wanduhr zählte die \
     Schreibzeit mit",
)];

/// Wo der Marker definiert und geprüft wird, nicht benutzt.
const DEFINITION: &[&str] = &[
    "crates/lifeline-kern/src/db.rs",
    "crates/lifeline-kern/src/db/lesefrist.rs",
    "crates/lifeline-kern/src/db/lesefrist/tests.rs",
];

fn sammle(dir: &Path, treffer: &mut BTreeSet<String>) {
    for eintrag in fs::read_dir(dir).unwrap() {
        let pfad = eintrag.unwrap().path();
        if pfad.is_dir() {
            sammle(&pfad, treffer);
        } else if pfad.extension().is_some_and(|e| e == "rs") {
            let text = fs::read_to_string(&pfad).unwrap();
            if text.contains("OHNE_FRIST") || text.contains(OHNE_FRIST) {
                treffer.insert(pfad.to_str().unwrap().replace('\\', "/"));
            }
        }
    }
}

#[test]
fn marker_stehen_nur_an_erlaubten_stellen() {
    let mut treffer = BTreeSet::new();
    for w in lifeline_kern::quellwurzeln::liste() {
        sammle(Path::new(&w), &mut treffer);
    }
    let benutzt: BTreeSet<String> = treffer
        .into_iter()
        .filter(|p| !DEFINITION.contains(&p.as_str()))
        .collect();
    let erlaubt: BTreeSet<String> = ERLAUBT.iter().map(|(p, _)| p.to_string()).collect();

    let neu: Vec<_> = benutzt.difference(&erlaubt).collect();
    assert!(
        neu.is_empty(),
        "Lesefrist-Ausnahme ohne Eintrag in ERLAUBT (Grund nötig, ADR-0125): {neu:?}"
    );
    let tot: Vec<_> = erlaubt.difference(&benutzt).collect();
    assert!(
        tot.is_empty(),
        "Eintrag in ERLAUBT ohne Marker in der Datei (entfernen): {tot:?}"
    );
}
