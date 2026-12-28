//! Struktureller Guard: Jede Route, die einen Zugriff ins Zugriffsprotokoll schreibt, ist bekannt,
//! und das Frontend ruft sie nie von selbst ab (ADR-0066, `frontend/src/offline/AGENTS.md`,
//! „Erholung nach einem Verbindungsfehler“).
//!
//! Ein GET, der protokolliert, darf nach einer Störung nicht still nachladen: Im Protokoll stünde
//! sonst ein Zugriff auf den Namen einer Person, die nichts getan hat. Das Frontend erkennt solche
//! Abfragen am Key (`MANUAL_ONLY_KEYS` in `frontend/src/api/queryKeys.ts`). Dieser Guard sucht
//! deshalb jede Funktion unter `src/`, die `person_zugriff_audit` oder `anhang_zugriff_audit`
//! schreibt, geht von einer Hilfsfunktion zu ihren Aufrufern weiter und vergleicht mit [`WEGE`].
//!
//! Parst Quelltext zeilenweise, bewusst ohne `regex`-Dependency, wie `anmelde_audit_guard.rs`.
//! Kommentarzeilen zählen nicht; ab `#[cfg(test)]` endet der Produktionscode einer Datei, und eine
//! `tests.rs` oder `*_tests.rs` zählt gar nicht.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

/// Wie das Frontend einen protokollierenden Weg ruft.
enum Aufruf {
    /// Abfrage mit Cache: diese Namen aus `EINSATZ_KEYS` stehen in `MANUAL_ONLY_KEYS`.
    Abfrage(&'static [&'static str]),
    /// Download auf Klick, nie eine Abfrage.
    Klick,
    /// Schreibweg, kein GET.
    Schreibweg,
}

/// Jede protokollierende Funktion: Datei, Name, Aufruf im Frontend.
const WEGE: &[(&str, &str, Aufruf)] = &[
    (
        "src/routes/betreuung_registrierung.rs",
        "druck",
        Aufruf::Abfrage(&["registrierlisteDruck"]),
    ),
    (
        "src/routes/einsatz_person.rs",
        "detail",
        Aufruf::Abfrage(&["person"]),
    ),
    (
        "src/routes/einsatz_person.rs",
        "detail_druck",
        Aufruf::Abfrage(&["personDruck"]),
    ),
    (
        "src/routes/einsatz_person.rs",
        "druck",
        Aufruf::Abfrage(&[
            "personenDruck",
            "passListeDruck",
            "anmeldelisteDruck",
            "einsatzakteDruck",
        ]),
    ),
    ("src/routes/einsatz_person.rs", "export", Aufruf::Klick),
    ("src/routes/einsatzakte.rs", "anlagen_zip", Aufruf::Klick),
    ("src/routes/person_anhang.rs", "datei", Aufruf::Klick),
    ("src/routes/uhs_anhang.rs", "datei", Aufruf::Klick),
    ("src/routes/uhs_plan.rs", "uebernehmen", Aufruf::Schreibweg),
];

/// Die beiden Tabellen und die einzigen Dateien, die in sie schreiben dürfen.
const TABELLEN: [(&str, &str); 2] = [
    (
        "person_zugriff_audit",
        "crates/lifeline-einsatz/src/person/audit_repo.rs",
    ),
    (
        "anhang_zugriff_audit",
        "crates/lifeline-einsatz/src/anhang/audit_repo.rs",
    ),
];

/// Die schreibenden Funktionen der beiden `audit_repo`.
const SCHREIBER: [&str; 4] = ["create", "create_tx", "anlegen", "anlegen_tx"];

/// Eine Funktion im Quelltext: Datei, Name und Text von der Kopfzeile bis zur nächsten Funktion.
struct Funktion {
    datei: String,
    name: String,
    text: String,
}

fn is_wortzeichen(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// Name der Funktion, die in dieser Zeile beginnt.
fn fn_name(zeile: &str) -> Option<String> {
    let mut t = zeile.trim_start();
    for praefix in ["pub(crate) ", "pub(super) ", "pub ", "async "] {
        t = t.strip_prefix(praefix).unwrap_or(t);
    }
    let name: String = t
        .strip_prefix("fn ")?
        .chars()
        .take_while(|c| is_wortzeichen(*c))
        .collect();
    (!name.is_empty()).then_some(name)
}

/// Produktionscode einer Datei ohne Kommentarzeilen.
fn produktionscode(quelle: &str) -> Vec<&str> {
    quelle
        .lines()
        .take_while(|z| z.trim() != "#[cfg(test)]")
        .filter(|z| !z.trim_start().starts_with("//"))
        .collect()
}

fn funktionen(datei: &str, quelle: &str) -> Vec<Funktion> {
    let zeilen = produktionscode(quelle);
    let anfaenge: Vec<(usize, String)> = zeilen
        .iter()
        .enumerate()
        .filter_map(|(i, z)| fn_name(z).map(|n| (i, n)))
        .collect();
    anfaenge
        .iter()
        .enumerate()
        .map(|(k, (start, name))| {
            let ende = anfaenge.get(k + 1).map_or(zeilen.len(), |(e, _)| *e);
            Funktion {
                datei: datei.to_string(),
                name: name.clone(),
                text: zeilen[*start..ende].join("\n"),
            }
        })
        .collect()
}

/// Namen, unter denen eine Datei ein `audit_repo` anspricht (`audit_repo as x`, `self as x`).
fn audit_namen(quelle: &str) -> Vec<String> {
    let mut namen = vec!["audit_repo".to_string()];
    for zeile in produktionscode(quelle)
        .iter()
        .filter(|z| z.contains("audit_repo"))
    {
        for (pos, muster) in zeile.match_indices(" as ") {
            let name: String = zeile[pos + muster.len()..]
                .chars()
                .take_while(|c| is_wortzeichen(*c))
                .collect();
            let davor = zeile[..pos].trim_end();
            if davor.ends_with("audit_repo") || davor.ends_with("self") {
                namen.push(name);
            }
        }
    }
    namen
}

/// Ruft `text` die Funktion `name` auf (`name(` ohne Bezeichnerzeichen davor, nicht `fn name(`)?
fn ruft_auf(text: &str, name: &str) -> bool {
    text.match_indices(&format!("{name}(")).any(|(pos, _)| {
        let davor = &text[..pos];
        !davor.ends_with(is_wortzeichen) && !davor.ends_with("fn ")
    })
}

/// Protokollierende Wege als `(Datei, Name)`: Funktionen, die ein `audit_repo` schreiben lassen.
/// Eine Funktion ohne axum-Zustand (`State(`) ist eine Hilfsfunktion; statt ihrer zählen ihre
/// Aufrufer.
fn protokollierende_wege(quellen: &[(String, String)]) -> BTreeSet<(String, String)> {
    let alle: Vec<Funktion> = quellen
        .iter()
        .flat_map(|(datei, quelle)| funktionen(datei, quelle))
        .collect();
    let mut offen: Vec<&Funktion> = Vec::new();
    for (datei, quelle) in quellen {
        if TABELLEN.iter().any(|(_, repo)| repo == datei) {
            continue;
        }
        let muster: Vec<String> = audit_namen(quelle)
            .iter()
            .flat_map(|n| SCHREIBER.iter().map(move |s| format!("{n}::{s}")))
            .collect();
        offen.extend(
            alle.iter()
                .filter(|f| &f.datei == datei && muster.iter().any(|m| ruft_auf(&f.text, m))),
        );
    }
    let mut wege = BTreeSet::new();
    let mut gesehen = BTreeSet::new();
    while let Some(f) = offen.pop() {
        if !gesehen.insert((f.datei.clone(), f.name.clone())) {
            continue;
        }
        let aufrufer: Vec<&Funktion> = alle
            .iter()
            .filter(|a| !(a.datei == f.datei && a.name == f.name) && ruft_auf(&a.text, &f.name))
            .collect();
        if f.text.contains("State(") || aufrufer.is_empty() {
            wege.insert((f.datei.clone(), f.name.clone()));
        } else {
            offen.extend(aufrufer);
        }
    }
    wege
}

fn sammle_rs(verzeichnis: &Path, ziel: &mut Vec<PathBuf>) {
    for eintrag in fs::read_dir(verzeichnis)
        .expect("Verzeichnis lesbar")
        .filter_map(Result::ok)
    {
        let pfad = eintrag.path();
        if pfad.is_dir() {
            sammle_rs(&pfad, ziel);
        } else if pfad.extension().is_some_and(|e| e == "rs")
            && pfad
                .file_stem()
                .is_none_or(|s| s != "tests" && !s.to_string_lossy().ends_with("_tests"))
        {
            ziel.push(pfad);
        }
    }
}

fn quellen() -> Vec<(String, String)> {
    let mut dateien = Vec::new();
    for w in lifeline_kern::quellwurzeln::liste() {
        sammle_rs(Path::new(&w), &mut dateien);
    }
    dateien.sort();
    dateien
        .into_iter()
        .map(|p| {
            let text = fs::read_to_string(&p).expect("Quelldatei lesbar");
            (p.to_string_lossy().replace('\\', "/"), text)
        })
        .collect()
}

#[test]
fn jeder_protokollierende_weg_ist_bekannt() {
    let gefunden = protokollierende_wege(&quellen());
    let bekannt: BTreeSet<(String, String)> = WEGE
        .iter()
        .map(|(datei, name, _)| (datei.to_string(), name.to_string()))
        .collect();
    let neu: Vec<_> = gefunden.difference(&bekannt).collect();
    assert!(
        neu.is_empty(),
        "Diese Wege schreiben ins Zugriffsprotokoll und stehen nicht in WEGE: {neu:?}\n\
         Liest das Frontend einen davon als Abfrage, gehört ihr Key nach `MANUAL_ONLY_KEYS` \
         (frontend/src/api/queryKeys.ts) und die Route in `LOGGED_ROUTE` \
         (frontend/src/api/manualOnly.guard.test.ts); sonst schreibt die Erholung nach einer \
         Störung Zugriffe, die niemand getan hat."
    );
    let weg: Vec<_> = bekannt.difference(&gefunden).collect();
    assert!(
        weg.is_empty(),
        "WEGE nennt Wege, die nicht mehr protokollieren: {weg:?}"
    );
}

#[test]
fn die_abfragen_tragen_im_frontend_das_merkmal() {
    let keys = fs::read_to_string("frontend/src/api/queryKeys.ts").expect("queryKeys.ts lesbar");
    let register = keys
        .split_once("export const MANUAL_ONLY_KEYS = [")
        .and_then(|(_, rest)| rest.split_once(']'))
        .map(|(liste, _)| liste)
        .expect("`MANUAL_ONLY_KEYS` in queryKeys.ts nicht gefunden — umbenannt?");
    for (datei, name, aufruf) in WEGE {
        let Aufruf::Abfrage(namen) = aufruf else {
            continue;
        };
        for key in *namen {
            assert!(
                register.contains(&format!("EINSATZ_KEYS.{key},")),
                "{datei}, {name}: `{key}` fehlt in MANUAL_ONLY_KEYS"
            );
        }
    }
}

#[test]
fn nur_die_audit_repos_schreiben_die_tabellen() {
    for (datei, quelle) in quellen() {
        let code = produktionscode(&quelle).join("\n");
        for (tabelle, repo) in TABELLEN {
            assert!(
                datei == repo || !code.contains(&format!("INSERT INTO {tabelle}")),
                "{datei} schreibt `{tabelle}` an {repo} vorbei; der Guard sähe den Weg nicht"
            );
        }
    }
}

/// Der Guard muss greifen, nicht nur per Konstruktion grün sein.
#[test]
fn guard_erkennt_neue_wege_ueber_alias_und_hilfsfunktion() {
    let quelle = r#"
use crate::person::audit_repo as person_audit;
use crate::anhang::audit_repo::{self as anhang_audit, ZugriffFassung};

pub async fn direkt(State(state): State<AppState>) -> Result<(), AppError> {
    person_audit::create(&state.pool, 1, None, 1, "detail").await
}

async fn helfer(pool: &SqlitePool) -> Result<(), AppError> {
    anhang_audit::anlegen_tx(pool, 1).await
}

pub async fn mittelbar(State(state): State<AppState>) -> Result<(), AppError> {
    helfer(&state.pool).await
}

pub async fn nur_lesen(State(state): State<AppState>) -> Result<(), AppError> {
    // person_audit::create(…) steht nur im Kommentar.
    person_audit::liste_je_person(&state.pool, 1, 2).await
}
"#;
    let wege = protokollierende_wege(&[("src/routes/neu.rs".to_string(), quelle.to_string())]);
    let namen: Vec<&str> = wege.iter().map(|(_, n)| n.as_str()).collect();
    assert_eq!(namen, ["direkt", "mittelbar"]);
}
