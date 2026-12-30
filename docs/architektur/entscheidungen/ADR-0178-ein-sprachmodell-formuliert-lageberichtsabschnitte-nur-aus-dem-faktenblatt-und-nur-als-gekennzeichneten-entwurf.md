---
id: ADR-0178
titel: Ein Sprachmodell formuliert Lageberichtsabschnitte nur aus dem Faktenblatt und nur als gekennzeichneten Entwurf
status: akzeptiert
datum: 2026-12-11
gilt_fuer:
  - crates/lifeline-fuehrung/src/lagebericht/**
  - crates/lifeline-fachmodule/src/lagebericht/**
  - crates/lifeline-fachmodule/src/adapter/**
  - frontend/src/lageberichte/**
herleitung:
  - docs/superpowers/specs/2026-12-11-w4b4l8l3-lagebericht-ki-vorformulieren-design.md
  - https://zunder.rubeen.dev/#/aufgabe/w4b4l8l3gc4tjwhndeft8l3v
---

# ADR-0178: Ein Sprachmodell formuliert Lageberichtsabschnitte nur aus dem Faktenblatt und nur als gekennzeichneten Entwurf

## Regeln

- MUST: Ein Sprachmodell wird nur über die Adapter-Art `sprachmodell` erreicht (Geheimnis nach
  ADR-0077, Abruf über `adapter::live::live_kontext` nach ADR-0098); kein eigener Client.
- MUST: Ohne eingerichtete, aktive Anbindung `sprachmodell` der Org gibt es weder Knopf noch
  Verbindung; die Vorgabe ist aus.
- MUST: Ins Modell geht nur das Faktenblatt einer Übernahme-Quelle (`UebernahmeQuelle.erzeuge`),
  der Abschnittsname und die feste Anweisung aus `src/lagebericht/vorformulieren.rs`.
- MUST NOT: Freitext aus Auftrag, Meldung, ETB, Personen oder Schäden, Namen oder
  Gesundheitsangaben gehen ins Modell.
- MUST NOT: Faktenblatt oder Antwort des Modells stehen in einem Log oder einer Fehlermeldung.
- MUST: Die Route schreibt nichts; der Vorschlag ersetzt den Abschnitt erst im Editor, nach
  Rückfrage bei nicht leerem Abschnitt, und setzt `vorformuliert_at` am Abschnitt.
- MUST: Die freigegebene Fassung (Lesetext `LageberichtText`, Druck, ETB-Snapshot) nennt die
  Abschnitte mit `vorformuliert_at`.
- SHOULD: Ein Fehler des Modells lässt den Abschnitt unverändert und nennt den Grund als Code.

## Prüfung

```sh
verlange 'sprachmodell_art::SprachmodellArt' crates/lifeline-fachmodule/src/adapter/art.rs
verlange 'live_kontext\(' crates/lifeline-fachmodule/src/lagebericht/vorformulieren.rs
verlange 'fn vorformuliert\(' crates/lifeline-fuehrung/src/lagebericht/mod.rs
verlange 'Vorformuliert mit Sprachmodell' crates/lifeline-fuehrung/src/vorlagendokument/mod.rs
verlange 'vorformulierteAbschnitte' frontend/src/lageberichte/LageberichtText.tsx
verbiete 'tracing::[a-z]+!\(.*(facts|text|anfrage)' crates/lifeline-fachmodule/src/lagebericht/vorformulieren.rs crates/lifeline-fachmodule/src/adapter/sprachmodell.rs
verbiete 'reqwest::Client' crates/lifeline-fachmodule/src/adapter/sprachmodell.rs crates/lifeline-fachmodule/src/adapter/sprachmodell_art.rs crates/lifeline-fachmodule/src/lagebericht/vorformulieren.rs
```

## Kontext

Wer einen Lagevortrag hält, formuliert die Listen der Übernahme von Hand zu Sätzen um. Ein
Sprachmodell kann das, aber Einsatzdaten enthalten Personen- und Gesundheitsdaten, und jede
ausgehende Verbindung ist in der Vorgabe aus. Das Faktenblatt der Übernahme ist bereits frei von
Freitext Dritter (`frontend/src/entwurf/AGENTS.md`, „Weitere Quellen“).

## Konsequenzen

Eine Org entscheidet mit dem Einrichten der Anbindung, ob und wohin Fakten gehen (eigenes Netz
oder Anbieter mit Auftragsverarbeitung). Der Vorschlag hat nicht mehr Gehalt als die Übernahme;
ETB-Texte bräuchten eine neue Entscheidung. Ohne Netz bleibt der Lagebericht wie heute.
