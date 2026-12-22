# LLH-2640 · Leere Listen mit hilfreichem Einstieg: Plan

Design: `docs/superpowers/specs/2026-12-21-vlcwfavc-leere-listen-anfang-design.md` (freigegeben
21.12.2026). Drei PRs gegen `alpha`.

## PR 1: Baustein, Datensicht, Material

- [x] `components/SeitenAnfang.tsx` + `seitenAnfang.css`: Titel mit Markenquadrat, ein bis drei
      Kacheln (erste = Hauptweg), Zahl aus Quelle oder „—“, Sperre gesamt oder je Kachel mit
      sichtbarem Grund, Band „erwartet“; Container-Abfrage unter 560 px.
- [x] `Datensicht`, Prop `anfang`: ersetzt Werkzeugzeile, Spaltenköpfe und `leerText` bei leerer
      Gesamtmenge nach dem Laden; `vorDenZeilen` bleibt darüber; Freiraum des Zuflusses.
- [x] Materialliste: Lager (Zahl aus Stamm im Dienst), Einheit aus Vorlage (Vorlagen mit
      Beladung, Dialog „Einheit bilden“), Ad-hoc; Band aus erwarteten Nachforderungen; keine
      Verdichtung und keine „0 Posten“ bei leerer Liste.
- [x] Tests: `SeitenAnfang.test.tsx`, `Datensicht.test.tsx` (Startfläche), `MaterialPage.test.tsx`.
- [x] Design System: Karte `SeitenAnfang`, Zeile in der Bausteintabelle von `frontend/AGENTS.md`.
- [x] Bilder der Änderung (hell/dunkel, Fükw, Tablet, Handy).

## PR 2: reiche Quellen

- [ ] Fahrzeuge, Kräfte-Tafel, Kräfte → Personen, Betroffene, Dokumente, Verpflegung, Ablösung.

## PR 3: übrige Listen

- [x] Meldungen, Nachforderungen, Tiere, Schäden, Bezirke, Erinnerungen; vorhandene
      `SeitenLeer`-Knöpfe auf den Baustein; Doku-Bilder, Schulungsdeck prüfen.
