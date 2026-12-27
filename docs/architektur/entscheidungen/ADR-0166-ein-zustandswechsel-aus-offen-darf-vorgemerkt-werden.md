---
id: ADR-0166
titel: Ein Zustandswechsel aus „offen“ darf ohne Netz vorgemerkt werden, wenn er seine Erfassungszeit mitbringt
status: akzeptiert
datum: 2026-12-06
gilt_fuer:
  - frontend/src/offline/**
  - src/routes/erinnerung.rs
  - crates/lifeline-fachmodule/src/erinnerung/repo.rs
  - crates/lifeline-fachmodule/src/abloesung/repo/ruecknahme.rs
herleitung:
  - docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md
  - docs/superpowers/plans/2026-12-06-qycptac1-schaden-erinnerung-ohne-netz.md
  - Zunder LLH-2495 (Antworten 06.12.2026)
---

# ADR-0166: Ein Zustandswechsel aus „offen“ darf ohne Netz vorgemerkt werden, wenn er seine Erfassungszeit mitbringt

## Regeln

- MUST: Ein Zustandswechsel aus `offen` darf ohne Netz vorgemerkt werden, wenn seine Route eine
  Erfassungszeit annimmt und sie als Zeitpunkt des Wechsels schreibt. Er ergänzt die Ausnahmen
  von ADR-0008 und braucht keine `client_id`: der Wechsel ist über Status und Erfassungszeit
  idempotent. Bisher gilt das für Erledigen und Erübrigen einer Erinnerung.
- MUST: Steht das Objekt beim Nachreichen schon im Ziel, antwortet der Server mit Erfolg und
  ändert nichts.
- MUST: Ein anderer Abschluss und eine Wiederöffnung nach der Erfassungszeit werden mit 422 und
  Grund abgelehnt; dafür führt das Objekt den Zeitpunkt seiner letzten Wiederöffnung.
- MUST NOT: Ein anderer Wechsel an bestehenden Daten (Bearbeiten, Löschen, Rücknahme) wird
  vorgemerkt; ADR-0008 gilt dafür unverändert.
- MUST NOT: Ohne Erfassungszeit ändert sich die Antwort des Servers; ein schon abgeschlossener
  Datensatz bleibt dort 422.

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verlange 'wieder_geoeffnet_at' 'crates/lifeline-fachmodule/src/erinnerung/repo.rs'
verlange "art: 'erinnerung_abschluss'" 'frontend/src/offline/queue.ts'
verlange 'fn vorgemerkt_anderer_abschluss_lehnt_ab' 'tests/erinnerung.rs'
```

## Kontext

ADR-0008 merkt ohne Netz nur neue Datensätze vor, weil ein nachgereichter Wechsel an Bestehendem
einen Stand überschreiben kann, der sich inzwischen geändert hat. „Erledigt“ und „Erübrigt“ an
einer Erinnerung kennen aber nur einen Ausgangszustand (`offen`) und zwei Ziele; ob der Wechsel
noch gilt, lässt sich am Status und am Zeitpunkt der letzten Wiederöffnung sicher entscheiden.
Im Feld fallen genau diese Wechsel ohne Netz an, etwa die Erinnerung an eine Lagemeldung.

## Konsequenzen

Die Erinnerungsseite schließt ohne Netz ab, und der Wechsel steht mit seiner Erfassungszeit im
Verlauf. Jede weitere vormerkbare Zustandsänderung braucht dieselben drei Antworten (Ziel
erreicht, anderer Abschluss, Wiederöffnung) und eine eigene Prüfung; ohne sie bleibt sie online.
Am Spiegel bleibt der Abschluss gesperrt (`NICHT_BEANTRAGBAR`).
