//! LLH-2769: Der Container-Start in `karten-build/Makefile`, gegen eine Docker-Attrappe.
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;
use std::process::{Command, Output};

/// Führt das Ziel mit einer Attrappe aus, deren erste `pull_fehler` Abrufe scheitern. Liefert die
/// Ausgabe von make und die Aufrufe der Attrappe.
fn make(ziel: &str, pull_fehler: u32, abbild_da: bool) -> (Output, Vec<String>) {
    let dir = tempfile::tempdir().unwrap();
    let quelle = Path::new(env!("CARGO_MANIFEST_DIR")).join("../karten-build/Makefile");
    std::fs::copy(quelle, dir.path().join("Makefile")).unwrap();
    let docker = dir.path().join("docker");
    let skript = format!(
        r#"#!/bin/sh
cd "$(dirname "$0")"
echo "$*" >> aufrufe
case "$1" in
  image) {abbild} ;;
  pull) [ "$(grep -c '^pull' aufrufe)" -gt {pull_fehler} ] ;;
esac
"#,
        abbild = if abbild_da { "true" } else { "false" }
    );
    std::fs::write(&docker, skript).unwrap();
    std::fs::set_permissions(&docker, std::fs::Permissions::from_mode(0o755)).unwrap();
    let out = Command::new("make")
        .arg("-C")
        .arg(dir.path())
        .args([ziel, "AREA=bremen", "PULL_PAUSE=0", "LABEL=eigner=ich"])
        .arg(format!("DOCKER={}", docker.display()))
        .output()
        .unwrap();
    let aufrufe = std::fs::read_to_string(dir.path().join("aufrufe")).unwrap();
    (out, aufrufe.lines().map(String::from).collect())
}

fn zahl(aufrufe: &[String], befehl: &str) -> usize {
    aufrufe.iter().filter(|a| a.starts_with(befehl)).count()
}

#[test]
fn einmaliger_abruffehler_kostet_den_bau_nicht() {
    let (out, aufrufe) = make("tiles-start", 1, false);
    assert!(out.status.success(), "{out:?}");
    assert_eq!(zahl(&aufrufe, "pull"), 2);
    assert_eq!(zahl(&aufrufe, "run"), 1);
}

#[test]
fn nach_drei_abruffehlern_startet_kein_container() {
    let (out, aufrufe) = make("tiles-start", 99, false);
    assert!(!out.status.success());
    assert_eq!(zahl(&aufrufe, "pull"), 3);
    assert_eq!(zahl(&aufrufe, "run"), 0);
}

#[test]
fn vorhandenes_abbild_wird_nicht_abgerufen() {
    let (out, aufrufe) = make("tiles-start", 99, true);
    assert!(out.status.success(), "{out:?}");
    assert_eq!(zahl(&aufrufe, "pull"), 0);
}

#[test]
fn dienst_startet_abgekoppelt_mit_label_von_hand_bleibt_es_beim_alten() {
    let (_, aufrufe) = make("tiles-start", 0, true);
    let start = aufrufe.iter().find(|a| a.starts_with("run")).unwrap();
    assert!(start.contains("--detach"), "{start}");
    assert!(start.contains("--label eigner=ich"), "{start}");
    assert!(start.contains("--name ks-bremen"), "{start}");
    assert!(!start.contains("--rm"), "{start}");

    let (_, aufrufe) = make("tiles", 0, true);
    let hand = aufrufe.iter().find(|a| a.starts_with("run")).unwrap();
    assert!(hand.contains("--rm"), "{hand}");
    assert!(!hand.contains("--detach"), "{hand}");
    assert!(!hand.contains("--label"), "{hand}");
}
