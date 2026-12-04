---
id: ADR-0157
titel: Ein Hinweis auf eine fehlende Angabe springt mit der Feldmarke auf das Feld und öffnet nichts
status: akzeptiert
datum: 2026-12-04
gilt_fuer:
  - frontend/src/routing/deeplinks.ts
  - frontend/src/routing/rollGedaechtnis.ts
  - frontend/src/routing/useFeldmarke.ts
  - frontend/src/components/FeldmarkeZiel.tsx
  - frontend/src/pages/EinheitDetailPage.tsx
  - frontend/src/pages/EinsatzabschnittePage.tsx
herleitung:
  - docs/superpowers/specs/2026-12-04-w3usu761-funkplan-luecken-feldsprung-design.md
  - Zunder LLH-2432 (Entwurf, freigegeben 04.12.2026)
---

# ADR-0157: Ein Hinweis auf eine fehlende Angabe springt mit der Feldmarke auf das Feld und öffnet nichts

## Regeln

- MUST: Ein Hinweis, der auf eine fehlende Angabe an einem Feld einer Detailansicht führt, trägt
  die Feldmarke `?feld=<name>` als Auftrag an der Adresse der Ansicht (Item-Route oder
  Auswahl-Parameter), gebaut über `routing/deeplinks.ts`.
- MUST: Die Namen der Feldmarke sind je Seite ein erschöpfender Typ in `routing/deeplinks.ts`
  (`EinheitFeld`, `AbschnittFeld`) mit eigenem Parser; ein unbekannter Wert wird verworfen.
- MUST: Die Ankunft läuft über `routing/useFeldmarke.ts`: Feld im Bild, hervorgehoben
  (`frontend/AGENTS.md`, „Deeplink-Hervorhebung“), Fokus auf dem Auslöser des Feldes (ohne
  Auslöser, etwa ohne Schreibrecht, auf dem Feld selbst), danach ist der Parameter aus der Adresse
  geräumt.
- MUST NOT: Die Ankunft öffnet eine Eingabe, einen Dialog oder eine Bearbeitung.
- MUST: `feld` steht in `ZIEL_PARAMETER` (`routing/rollGedaechtnis.ts`).
- SHOULD: Ein neuer Hinweis dieser Art nimmt die Feldmarke und erweitert den Typ der Seite, statt
  einen eigenen Parameter einzuführen.

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verlange "'feld'" 'frontend/src/routing/rollGedaechtnis.ts'
verlange 'feld\?: EinheitFeld' 'frontend/src/routing/deeplinks.ts'
verlange 'feld\?: AbschnittFeld' 'frontend/src/routing/deeplinks.ts'
verlange 'raeume\(.feld.\)' 'frontend/src/routing/useFeldmarke.ts'
```

## Kontext

Die Regel „Ein Hinweis trägt seinen Ausweg“ (LLH-2274) verlangt, dass ein Hinweis mit einem Klick
an die Stelle führt, an der die Handlung geschieht. Die Lücken des Funkplans führten auf den
Datensatz, an dem das Feld erst gesucht werden musste. Zur Wahl standen das Hervorheben des
Feldes, das zusätzliche Öffnen seiner Eingabe und eine eigene Bearbeitung im Funkplan.

## Konsequenzen

Ein Hinweis auf ein fehlendes Feld kostet künftig einen Namen im Typ der Seite und eine Marke am
Feld, keinen neuen Parameter und keine neue Ankunftslogik. Die Ankunft ändert nichts und fragt
nichts: wer nur nachsehen will, verlässt die Seite ohne Rückfrage. Der Klick zum Bearbeiten
bleibt bei der Person; dafür liegt der Fokus schon auf dem Auslöser, wo es einen gibt.
