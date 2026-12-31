---
id: ADR-0208
titel: Was Lifeline Hub ausliefert, trägt die Lizenz wörtlich samt Hinweis an KI-Agenten und den maschinenlesbaren Vorbehalt für Text und Data Mining
status: akzeptiert
datum: 2026-12-31
gilt_fuer:
  - LICENSE
  - scripts/lizenz-hinweis.mjs
  - frontend/vite.config.ts
  - website/src/daten/lizenz.ts
  - website/src/layouts/Grundriss.astro
  - website/src/pages/llms.txt.ts
  - website/src/pages/lizenz.txt.ts
  - website/src/pages/.well-known/**
  - website/public/_headers
herleitung:
  - /mnt/project-files/LLH-2756/entwurf.md
  - https://zunder.rubeen.dev/#/aufgabe/ltsfn09vdexzhol6qkmuz2je
---

# ADR-0208: Was Lifeline Hub ausliefert, trägt die Lizenz wörtlich samt Hinweis an KI-Agenten und den maschinenlesbaren Vorbehalt für Text und Data Mining

## Regeln

- MUST: Vorspann, Kommentarform und TDM-Kennungen stehen nur in `scripts/lizenz-hinweis.mjs`;
  der Lizenztext kommt beim Bauen aus `LICENSE` (LLH-1446) und wird nie in Quelltext, Doku oder
  `public/` kopiert.
- MUST: Jede HTML-Seite der Website und die App-Hülle `index.html` tragen den Hinweis als
  Kommentar direkt hinter `<!doctype html>` und `<meta name="tdm-reservation" content="1">` im
  Kopf; jede gebaute JS- und CSS-Datei der App beginnt mit dem Hinweis als `/*!`-Kommentar
  (`lizenzHinweis()` in `frontend/vite.config.ts`, `generateBundle` mit `order: 'post'`).
- MUST: Website und App liefern `/.well-known/tdmrep.json` (TDM Reservation Protocol) aus; die
  Website setzt dazu den Kopf `tdm-reservation: 1` an jeder Antwort.
- MUST NOT: Der Vorspann verbietet nichts, was `LICENSE` nicht verbietet, und bleibt außerhalb
  von `AGENTS.md`, `README.md` und Quelltext, damit Agenten im Repo nicht gebremst werden.
- SHOULD: Wer `LICENSE` ändert, prüft, ob der Vorspann noch dasselbe sagt.

## Prüfung

```sh
verlange 'Text und Data Mining' 'LICENSE'
verlange 'tdmrep\.json' 'LICENSE'
verlange 'lizenzHinweis\(\),' 'frontend/vite.config.ts'
verlange "lizenzLesen\(new URL\('\.\./LICENSE'" 'frontend/vite.config.ts'
verlange "order: 'post'" 'frontend/vite.config.ts'
verlange 'LIZENZ_KOMMENTAR' 'website/src/layouts/Grundriss.astro'
verlange 'TDM_KENNUNG' 'website/src/layouts/Grundriss.astro'
verlange 'tdm-reservation: 1' 'website/public/_headers'
verbiete 'Öffentliche Sichtbarkeit ist keine Erlaubnis' 'frontend/**' 'website/**' 'scripts/**' 'README.md'
```

## Kontext

Der Quelltext ist öffentlich, die Lizenz räumt aber kein Recht zu Vervielfältigung oder
Veränderung ein. KI-Agenten, die Website, App oder Bundles lesen, sehen `LICENSE` nicht und
bauen auf Zuruf nach. Ruben entschied am 31.12.2026, die Lizenz dort zu wiederholen und einen
Vorbehalt nach § 44b Abs. 3 UrhG aufzunehmen; ein Vorbehalt nur in Worten gilt nach OLG Hamburg
(5 U 104/24) nicht sicher als maschinenlesbar.

## Konsequenzen

Ein Agent, der Lifeline Hub außerhalb des Repos liest, trifft an jeder Stelle auf die Lizenz.
Den Nachbau der bloßen Idee verbietet das nicht; das kann keine Lizenz. Jede gebaute Datei wird
rund 2,2 KB größer. Ändert sich `LICENSE`, baut die Website nur neu, wenn `LICENSE` und
`scripts/lizenz-hinweis.mjs` in den Build-Überwachungspfaden des Pages-Projekts stehen.
