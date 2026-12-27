---
id: ADR-0182
titel: Skizzen an der Karte ohne Einsatz liegen in eigenen Tabellen am Konto
status: akzeptiert
datum: 2026-12-13
gilt_fuer:
  - migrations/0465_skizze.sql
  - crates/lifeline-fachmodule/src/zeichnung/**
  - crates/lifeline-fachmodule/src/skizze/**
  - src/routes/skizze.rs
  - src/routes/zeichnung.rs
  - frontend/src/pages/lagekarte/zeichnungsAblage.ts
  - frontend/src/karte/**
herleitung:
  - docs/superpowers/specs/2026-12-13-ip9tsoln-skizzen-karte-ohne-einsatz-design.md
  - https://zunder.rubeen.dev/#/aufgabe/ip9tsolnxk0qamujiiqjmeoo
---

# ADR-0182: Skizzen an der Karte ohne Einsatz liegen in eigenen Tabellen am Konto

## Regeln

Die Regel für das Frontend steht in `frontend/src/pages/lagekarte/AGENTS.md`, „Karte ohne
Einsatz“; hier nur die Entscheidung:

- MUST: Eine Skizze ist eine benannte Ablage von Zeichnungen an der Karte ohne Einsatz. Sie liegt
  in `skizze`, ihre Zonen und freien Zeichen in `skizze_zone` und `skizze_zeichen`, mit
  `ON DELETE CASCADE` an `skizze`; nie in `lage_zone`, `freies_zeichen` oder den Tabellen einer
  Planung.
- MUST: Eine Skizze gehört dem Konto, das sie angelegt hat. Ohne `geteilt` liest sie nur dieses
  Konto (auch kein Admin), geteilt liest sie die ganze Organisation. Ändern und teilen darf nur
  der Ersteller; löschen der Ersteller und an einer geteilten Skizze auch der Admin. Eine nicht
  lesbare Skizze ist 404.
- MUST: Skizzen gibt es nur am Hub mit einem Konto; jede Route weist eine Gerätesitzung ab.
- MUST: Eine Skizze kennt nur die Zonentypen der reinen Zeichnung, wie eine Planung (ADR-0181);
  Datenbank (`CHECK`) und `typ_ohne_einsatz` sagen dasselbe.
- MUST: Planung und Skizze teilen einen Zeichenkern (`src/zeichnung`, `Ablage`); Prüfung,
  Grenzen und Übernahme stehen dort einmal. Eine dritte Ablage kommt als Variante von `Ablage`,
  nicht als Kopie.
- MUST: Die Übernahme kopiert die Zeichnungen: in einen laufenden Einsatz über die Anlegewege der
  Lagekarte mit einem ETB-Eintrag, in eine Planung über `kopieren_tx` mit deren Grenzen. Die
  Skizze bleibt unverändert.
- MUST: Das Frontend schreibt Zeichnungen nur über eine `ZeichnungsAblage`; Seiten der Karte
  ohne Einsatz rufen keine Einsatzroute selbst.
- SHOULD: Eine Skizze kennt keine Frist; sie bleibt, bis jemand sie löscht.

## Prüfung

```sh
verlange "CHECK \(typ IN \('absperrbereich','absperrgrenze','sperrgebiet','freie_skizze'\)\)" 'migrations/0465_skizze.sql'
verlange 'REFERENCES skizze\(id\) ON DELETE CASCADE' 'migrations/0465_skizze.sql'
verlange 'pub enum Ablage' 'crates/lifeline-fachmodule/src/zeichnung/mod.rs'
verlange 'pub fn typ_ohne_einsatz' 'crates/lifeline-fachmodule/src/zeichnung/mod.rs'
verlange 'GeraetKontext' 'crates/lifeline-fachmodule/src/skizze/zugriff.rs'
verlange 'fn darf_loeschen' 'crates/lifeline-fachmodule/src/skizze/zugriff.rs'
verlange 'schreibbar_tx' 'crates/lifeline-fachmodule/src/skizze/repo.rs'
verlange 'zeichnung::kopieren_tx' 'crates/lifeline-fachmodule/src/skizze/repo.rs'
verlange 'export function skizzeAblage' 'frontend/src/pages/lagekarte/zeichnungsAblage.ts'
verbiete '/api/incidents' 'frontend/src/karte/KartePage.tsx' 'frontend/src/karte/SkizzeKartePage.tsx' 'frontend/src/karte/KartenZeichnen.tsx'
```

## Kontext

Die Karte ohne Einsatz (`/karte`) konnte nur ansehen. Wer eine Absperrung vorab skizzieren, sie
später wieder öffnen oder in einen laufenden Einsatz bringen will, brauchte bisher eine Planung
(LLH-2583). Eine Planung trägt Zeitraum, Kräfte und Programm und gehört der Organisation; eine
schnelle Skizze braucht nichts davon und ist zuerst persönlich.

## Konsequenzen

Skizzen sind Arbeitsstände des Kontos: Sie haben keinen Live-Strom (eine geteilte Skizze liest
man beim Öffnen frisch) und erscheinen nicht im Archiv eines Einsatzes; dort steht nur, was die
Übernahme angelegt hat. Wird ein Konto gelöscht, gehen seine Skizzen mit. Gefahrengebiete,
Bezirke und Ansichten gibt es an einer Skizze nicht; sie entstehen erst im Einsatz.
