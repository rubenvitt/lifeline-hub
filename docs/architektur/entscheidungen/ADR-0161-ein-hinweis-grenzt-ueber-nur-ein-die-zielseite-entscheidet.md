---
id: ADR-0161
titel: Ein Hinweis der Alarmzeile grenzt über den Parameter nur ein, die Zielseite wendet die Regel des Zählers an
status: akzeptiert
datum: 2026-12-04
gilt_fuer:
  - frontend/src/lage/alarmZiel.ts
  - frontend/src/routing/deeplinks.ts
  - frontend/src/routing/rollGedaechtnis.ts
  - frontend/src/pages/MeldungenPage.tsx
  - frontend/src/auftraege/AuftraegeListe.tsx
  - frontend/src/pages/ErinnerungenPage.tsx
  - frontend/src/pages/NachforderungenPage.tsx
  - frontend/src/pages/EinsatzabschnittePage.tsx
  - crates/lifeline-einsatz/src/meldung/repo.rs
herleitung:
  - docs/superpowers/specs/2026-12-04-psx4j98y-alarmzeile-sprungziele-design.md
  - docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md
  - Zunder LLH-2428 (Entwurf freigegeben 04.12.2026)
---

# ADR-0161: Ein Hinweis der Alarmzeile grenzt über den Parameter nur ein, die Zielseite wendet die Regel des Zählers an

## Regeln

- MUST: Ein Eintrag der Alarmzeile, hinter dem eine Teilmenge einer Liste steht, springt mit
  `?nur=<wert>` auf die Zielseite (`lage/alarmZiel.ts`, Pfadbauer in `routing/deeplinks.ts`);
  die Werte je Seite stehen dort in einem exhaustiven `…_NUR_ERLAUBT`.
- MUST: Die Zielseite liest `nur` mit `useAdressWahl`, filtert ihren geladenen offenen Bestand
  mit derselben Regel wie der Zähler des Hinweises und zeigt das Band `Filterhinweis` ohne
  Zahlen (`frontend/AGENTS.md`, „Ansicht und Filter gehören in die Adresse“). Am Handy im neuen
  Rahmen steht die Eingrenzung statt des Bands als aufhebbare Wahl in der Filterzeile
  (`frontend/src/lebenslinie/AGENTS.md`, „Am Handy“).
- MUST: Was die Zielseite nicht geladen hat, grenzt der Server ein: erledigte Meldungen mit
  überfälliger Bestätigung über `bestaetigung_ueberfaellig=true`; die Bedingung steht einmal
  in `bestaetigung_ueberfaellig_sql!` und speist auch die Kennzahl.
- MUST: Wo `nur` wirkt und was es wieder löscht, regelt `frontend/AGENTS.md`, „Ansicht und
  Filter gehören in die Adresse“ (Absatz „`nur` grenzt auf die Betroffenen eines Hinweises ein“).
- MUST: Bleibt bei der Ankunft genau ein Treffer, findet man ihn ohne Suchen: Kartenlisten und
  das Brett heben ihn hervor und rollen ihn einmal in den Blick, die Auftragsliste und die
  Gliederung wählen ihn ins Detail. Hervorhebung und Rollziel eines Einzel-Deeplinks gewinnen.
- MUST NOT: Die Alarmzeile lädt eine Liste oder der Modulzähler liefert Kennungen, nur um ein
  Sprungziel zu bestimmen.
- MUST NOT: `nur` in `ZIEL_PARAMETER` (`routing/rollGedaechtnis.ts`) aufnehmen: es ist ein
  Filter, kein Ziel.

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verlange 'nur: e\.art' 'frontend/src/lage/alarmZiel.ts'
verbiete 'useQuery|queryFn|fetch\(' 'frontend/src/lage/alarmZiel.ts'
verbiete "^  'nur'," 'frontend/src/routing/rollGedaechtnis.ts'
for seite in pages/MeldungenPage auftraege/AuftraegeListe pages/ErinnerungenPage \
  pages/NachforderungenPage pages/EinsatzabschnittePage; do
  verlange "useAdressWahl\('nur'" "frontend/src/${seite}.tsx"
  verlange 'Filterhinweis' "frontend/src/${seite}.tsx"
done
verlange 'bestaetigung_ueberfaellig_sql!\(\)' 'crates/lifeline-einsatz/src/meldung/repo.rs'
```

## Kontext

Die Alarmzeile nannte „3 Aufträge überfällig“ und führte auf die ganze Liste; wer die drei
suchte, las alle Zeilen. Die Zähler kommen aus gruppierten Abfragen und kennen keine Kennungen,
die Zielseiten haben ihren offenen Bestand ohnehin vollständig geladen. Ein Sprung, der die
Betroffenen als Kennungen mitgäbe, veraltete in der Adresse und verlangte neue Listenabrufe.

## Konsequenzen

Jeder Hinweis erreicht die auflösende Handlung mit einem Klick, und Zahl und Liste können nur
auseinanderlaufen, wenn die Regel an zwei Stellen verschieden steht; deshalb teilt die Seite
die Funktion oder das Feld des Zählers. Ein neuer Hinweis braucht einen Wert in
`…_NUR_ERLAUBT` und den Filter auf seiner Zielseite. Die Adresse bleibt teilbar, zeigt aber
den Stand von jetzt, nicht den vom Klick.
