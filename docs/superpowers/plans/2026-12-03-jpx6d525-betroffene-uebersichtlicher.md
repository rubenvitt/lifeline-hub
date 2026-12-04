# LLH-2420 · Betroffene übersichtlicher — Plan

Entwurf: `docs/superpowers/specs/2026-12-03-jpx6d525-betroffene-uebersichtlicher-design.md`
(freigegeben 03.12.2026, Raster A „Bahnen“, Kurzeingabe entfällt an Touch).

Zunder: https://zunder.rubeen.dev/#/aufgabe/jpx6d52522vzor2loqbfq3p2

## Aufgaben

- [x] **B1 Kopf:** `EinsatzSeite` bekommt `weitere.gebuendelt` (Nebenwege immer hinter ⋮);
  Betroffene: „Betroffene erfassen“, „Vermisst melden“, ⋮ mit Versorgt und entlassen,
  Druckansicht, CSV, PASS-Liste, Listenzugriffe. Tests `EinsatzSeite.weitere.test.tsx`,
  `PersonenPage.test.tsx`.
- [x] **B5 Erfassungsweg:** `Datensicht.vorDenZeilen` trägt die Kurzeingabe als erste Zeile der
  Liste (`BetroffeneZeile`), nur in Stufe `kompakt` ab `md`; „Maske“ nimmt das Getippte mit
  (`personBefehl.ts` → `PersonErfassungModal`). Der Bereich ist Freiraum der Zuflussschleuse
  (`data-zufluss-frei`), sonst friert das Tippen die Liste ein. Tests
  `useZuflussSchleuse.test.tsx`.
- [x] **B3 Spalten:** Vorgabe je Statusreiter (`mitSpaltenJeKontext`, Schlüssel
  `lfh:spalten:personen:<reiter>`), Status als Marke am Namen, Zustand einzeilig
  (`BemerkungZelle.einzeilig`), Verbleib-Marke „offen“, Zeilengrund weg (`betroffene.css`
  entfällt). Tests `personenSpalten.test.tsx`, `PersonenPage*.test.tsx`.
- [x] **B2 Raster:** `Sichtungsboard` als Bahnen je Kategorie, Karten mit Mindestbreite, leere
  Bahn schmal, gleiche Form an jeder Breite. Tests `Sichtungsboard.test.tsx`.
- [x] **B4 Patientenkopf:** `ohneAngabe.tsx` (Zeile „Ohne Angabe“, `useAngabeOrte`), leere
  Angaben als „+ Etikett“, rechte Spalte nur mit Inhalt, Handlungen als Textknöpfe, Austragen
  nicht mehr rot; PAT-Nummer und Kontamination aus `PatKennzeichen` in die Zeile. Tests
  `Patientenkopf.test.tsx`, `PersonenDetailPage.test.tsx`.
- [x] **Regeln und Doku:** `frontend/src/personen/AGENTS.md`, `frontend/AGENTS.md`, Kapitel
  `betroffene` (neuer Ablauf „Das Sichtungsraster ablesen“, Bild `raster.png`), Bilder neu.
- [x] **Prüfung:** Vitest der Bausteine und Wächter, e2e `betroffene-*`, `personen-detail`,
  `personen-leichter-fall`, `gate3-trefflaeche`, `seitenkopf-werkzeuganteil`; Bilder
  vorher/nachher.

## Abweichungen vom Entwurf

- „Verbleib offen“ unter dem Namen bleibt: es nennt auch einen fehlenden Fundort, wenn die Spalte
  Fundort ausgeblendet ist.
- Die Kürzelhilfe der Kurzeingabe bleibt eine eigene, eingeklappte Zeile.
