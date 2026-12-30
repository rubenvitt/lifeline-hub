---
id: ADR-0158
titel: Ein Review-Zugang bestätigt Helfer nur mit Startschalter und nur an der Review-Einladung
status: akzeptiert
datum: 2026-12-04
gilt_fuer:
  - crates/lifeline-fachmodule/src/helfer/review_zugang.rs
  - crates/lifeline-fuehrung/src/helfer/bestaetigung.rs
  - crates/lifeline-fachmodule/src/helfer/bestaetigung.rs
  - crates/lifeline-fuehrung/src/helfer/einladung.rs
  - src/routes/helfer.rs
  - crates/lifeline-fachmodule/src/einsatz/mod.rs
  - crates/lifeline-fachmodule/src/einsatz/archiv.rs
  - crates/lifeline-einsatz/src/einsatz/repo.rs
  - crates/lifeline-fachmodule/src/config.rs
  - src/main.rs
  - crates/lifeline-fuehrung/src/instanz/spiegel/**
  - crates/lifeline-fuehrung/src/instanz/fuehrung/repo.rs
  - migrations/0426_helfer_review_zugang.sql
  - scripts/ios/appstore-vorbereiten.mjs
  - ios/Helfer/Store/**
herleitung:
  - docs/superpowers/specs/2026-12-04-wfgllaqq-review-zugang-helfer-app-design.md
  - Zunder LLH-2405 (Entwurf 04.12.2026, freigegeben)
---

# ADR-0158: Ein Review-Zugang bestätigt Helfer nur mit Startschalter und nur an der Review-Einladung

## Regeln

- MUST: Eine Helfer-Kopplung bestätigt außer der Einsatzleitung (`src/routes/helfer.rs`) nur
  `helfer::review_zugang`, und nur, wenn der Startschalter `LIFELINE_REVIEW_ZUGANG_CODE` gesetzt
  ist und die Kopplung aus der Review-Einladung mit dem Code des Schalters stammt. Das ist die
  einzige Ausnahme von „bleibt `unbestaetigt`, bis die Einsatzleitung bestätigt“ (ADR-0153);
  Aufträge gehen weiter nur an bestätigte Kopplungen (ADR-0111).
- MUST NOT: Keine Route und kein Request-Typ setzt die Marke `helfer_einladung.review_zugang`;
  sie schreibt nur `helfer::review_zugang`. Die Einladung eines Review-Einsatzes lässt sich über
  die Routen weder anlegen (ersetzen) noch widerrufen (409).
- MUST: Ein Review-Einsatz verlässt die Instanz nie (kein Spiegel, keine Führungsakte, kein
  Hinweis an den Hub); jede Abfrage, die dafür Demo-Einsätze ausnimmt, nimmt ihn über denselben
  Baustein `einsatz::verlaesst_instanz_sql!` aus.
- MUST: Ohne Schalter widerruft der Start jede Review-Einladung; ein Wert, der kein
  Einladungscode ist, bricht den Start ab.
- MUST: Der Code steht nur in der Umgebung des Servers und im Geheimnis `HELFER_REVIEW_ZUGANG`,
  nie im Repo, in einem Log, einer Zusammenfassung oder im Klartext in der Datenbank.

## Prüfung

```sh
verbiete 'review_zugang (=|<>) ?[0-9?]' 'src/**/*.rs' ':(exclude)crates/lifeline-fachmodule/src/helfer/review_zugang.rs' ':(exclude)crates/lifeline-fuehrung/src/helfer/einladung.rs'
verbiete 'review_zugang = ' 'crates/lifeline-fuehrung/src/helfer/einladung.rs'
verbiete '(^|[^:])bestaetigung::bestaetigen\(|helfer::bestaetigung::bestaetigen\(' 'src/**/*.rs' ':(exclude)src/routes/helfer.rs' ':(exclude)crates/lifeline-fachmodule/src/helfer/review_zugang.rs'
verbiete 'FROM demo_import d WHERE d\.einsatz_id = e\.id' 'src/**/*.rs' ':(exclude)crates/lifeline-fachmodule/src/einsatz/mod.rs'
verlange 'review_zugang::nach_einloesen' 'src/routes/helfer.rs'
verlange 'review_zugang::start' 'src/main.rs'
verbiete 'console\.(log|error)\([^)]*HELFER_REVIEW_ZUGANG' 'scripts/ios/appstore-vorbereiten.mjs'
```

## Kontext

Die App-Review von Apple prüft die Helfer-App zu einer Zeit, die niemand kennt, und kam ohne
Handbestätigung der Einsatzleitung nicht über „Wartet auf Bestätigung“ hinaus; die Einladung
lief nach höchstens 72 Stunden ab (ADR-0154). Ein Weg, der die Bestätigung im Echtbetrieb
umgehen könnte, scheidet aus: sie ist die Schranke, hinter der Aufträge und Positionen liegen.
Übrig bleibt ein Schalter, den nur setzt, wer den Server startet, und der nur an einer vom
Server selbst gehaltenen Einladung wirkt.

## Konsequenzen

Eine Einreichung braucht während der Prüfung keinen Handgriff mehr; Zugang und Beispielauftrag
hält der Testserver. Ein Server ohne Schalter verhält sich wie zuvor und räumt eine frühere
Review-Einladung beim Start ab. Der Review-Einsatz ist ein gewöhnlicher Einsatz der Instanz und
bleibt dort sichtbar; er zählt als Übung und wird nie gespiegelt. Wer den Code wechselt, zieht
Geheimnis und Review-Notizen von Hand nach (`docs/betrieb/helfer-app.md`).
