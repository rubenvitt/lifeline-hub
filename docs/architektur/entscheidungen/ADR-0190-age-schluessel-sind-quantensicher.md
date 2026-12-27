---
id: ADR-0190
titel: age-Schlüssel sind quantensicher (age-pq), klassische nur im Übergang bis 1.0.0
status: akzeptiert
datum: 2026-12-23
gilt_fuer:
  - crates/lifeline-kern/src/age_schluessel.rs
  - crates/lifeline-fachmodule/src/backup/verschluesselung.rs
  - crates/lifeline-fachmodule/src/config.rs
  - src/main.rs
  - crates/lifeline-fachmodule/src/adapter/geheimnis.rs
  - crates/lifeline-fachmodule/src/org/archiv_empfaenger.rs
  - crates/lifeline-fachmodule/src/einsatz/archiv/umschluesseln.rs
  - crates/lifeline-fachmodule/src/instanz/melden.rs
  - crates/lifeline-fachmodule/src/instanz/stammdaten/geheimnis.rs
  - src-tauri/src/main.rs
herleitung:
  - Zunder LLH-2638 (Entwurf und vier Antworten Rubens 23.12.2026, Projektdatei LLH-2638/entwurf.md)
---

# ADR-0190: age-Schlüssel sind quantensicher (age-pq), klassische nur im Übergang bis 1.0.0

## Regeln

- MUST: Nur `src/age_schluessel.rs` nennt `age::x25519` oder `age::pq`; alle anderen nehmen
  `age_schluessel::Empfaenger`, `Identitaet` oder `Schluesselpaar`.
- MUST: Neue Schlüssel, die der Server selbst erzeugt, sind pq (`neue_identitaet`); ein
  klassischer (`neue_klassische_identitaet`) nur für den Instanzschlüssel an Gegenüber vor
  LLH-2638 und für Tests.
- MUST: Eine verschlüsselte Datei geht an genau eine Schlüsselsorte (`age_schluessel::einheitlich`).
  Gemischte `--backup-empfaenger` beenden den Start (`Config::pruefe_backup_empfaenger`), ein
  klassischer warnt.
- MUST: Hat eine Org einen geprüften pq-Archiv-Schlüssel, gehen neue Archivblöcke nur an ihre
  pq-Schlüssel (`archiv_empfaenger::gepruefte`); die Verwaltung markiert klassische als „nicht
  genutzt“. Ältere Blöcke bringt der Befehl `archiv umschluesseln` auf den Stand.
- MUST: Die meldende Seite schickt `age_empfaenger_pq` neben `age_empfaenger`; die erreichte
  Seite verschlüsselt Kontogeheimnisse an den pq-Empfänger, sobald er kommt (`MeldenAnfrage::age_ziel`).
- MUST NOT: Das Lesen klassisch verschlüsselter Daten entfällt nie (auch nach 1.0.0 mindestens
  das age-Feature `legacy-decrypt`): alte Sicherungen und Archive bleiben einspielbar.
- SHOULD: Texte und Doku nennen `age-keygen -pq` (age ≥ 1.3.0, rage ≥ 0.13.0).

## Prüfung

```sh
test -z "$(git grep -n -E 'age::(x25519|pq)::' -- 'src/**/*.rs' 'tests/**/*.rs' ':!crates/lifeline-kern/src/age_schluessel.rs' || true)"
verlange 'fn einheitlich' 'crates/lifeline-kern/src/age_schluessel.rs'
verlange 'pruefe_backup_empfaenger' 'src/main.rs'
verlange 'fn age_ziel' 'crates/lifeline-fachmodule/src/instanz/melden.rs'
verlange 'PQ_PRAEFIX' 'crates/lifeline-fachmodule/src/org/archiv_empfaenger.rs'
verlange 'legacy' 'Cargo.toml'
verlange 'aws_lc_rs::default_provider' 'src-tauri/src/main.rs'
```

## Kontext

Sicherungen, Archive und Kontogeheimnisse liegen jahrelang; wer sie heute mitschneidet, könnte
sie mit einem künftigen Quantenrechner öffnen („harvest now, decrypt later“). age 0.13 bietet
hybride Empfänger (ML-KEM-768 und X25519, `age1pq1…`), verbietet aber, sie mit klassischen in
einer Datei zu mischen. Heutige Hubs weisen Empfänger über 128 Zeichen ab (`AGE_EMPFAENGER_MAX`),
darum geht der Instanzschlüssel in ein zweites Feld.

## Konsequenzen

Betreiber erzeugen neue Schlüssel mit `age-keygen -pq`; Debian 13 bringt erst age 1.2.1, die
Doku nennt rage oder das offizielle Release. Klassische Schlüssel tragen bis 1.0.0 mit Warnung;
danach werden sie abgewiesen und nur noch gelesen (Folgeaufgabe in Zunder). Ein pq-Empfänger
ist rund 2000 Zeichen lang, die Eingabe in der Verwaltung ist mehrzeilig. TLS verhandelt am
Server schon hybrid (rustls mit aws-lc-rs, X25519MLKEM768); die Desktop-Hülle setzt denselben
Provider vor dem Updater, der sonst `ring` nähme (src-tauri/AGENTS.md).
