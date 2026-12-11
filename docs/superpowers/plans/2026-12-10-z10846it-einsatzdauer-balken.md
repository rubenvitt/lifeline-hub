# Plan: Dienstzeit je Kraft als Balken (LLH-2362)

Entwurf: `docs/superpowers/specs/2026-12-10-z10846it-einsatzdauer-balken-design.md`, freigegeben
von Ruben am 10.12.2026. Umsetzung im Main-Loop (`executing-plans`), jede Aufgabe per TDD.

- [x] 1. `kraefte/zeitachse.ts`: `dienststrecke()` aus `stufeEin` herausziehen; Test
      „laufende Periode < Grenze < Strecke“; bestehende Tests unverändert grün.
- [x] 2. `abloesung/dienstzeitKern.ts` mit Vitest: Zeilen (nur offene Perioden, aufgelöste
      Einheiten fehlen), Einstufung aus `stufeEin`, Sortierung, Kürzung auf 10, Skala, Aussage,
      Ablesung (Rest/Überschreitung, Ruhe-Satz).
- [x] 3. `abloesung/DienstzeitPaneel.tsx` (Paneel und Bild) mit Test: Paneel, Umschalter, Diagramm, Wort rechts,
      „alle N zeigen“, Zustände.
- [x] 4. `pages/AbloesungPage.tsx`: Paneel unter „Laufend“, Abrufe mit den Query-Keys der
      Kräfte-Zeitachse, `?dienstzeit=` in der Adresse; Seitentest.
- [x] 5. Regeln `frontend/src/kraefte/AGENTS.md`, Doku-Kapitel Ablösung.
- [x] 6. `./scripts/check-all.sh --geaendert --ohne-e2e` grün, Bilder der Änderung, PR gegen `alpha`.
