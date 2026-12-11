# Plan: Bilanz-Wasserfall (LLH-2361)

Zunder: https://zunder.rubeen.dev/#/aufgabe/uvwmvx6offsp02xm9jvywoy2
Design: `docs/superpowers/specs/2026-12-10-uvwmvx6o-bilanz-wasserfall-design.md` (freigegeben 10.12.2026)

Jede Aufgabe per TDD (erst der rote Test, dann der Code), Vitest mit `TZ=Europe/Berlin`.

- [x] 1. **Säulen mit Sockel** (`diagramm/saeulen.ts`): optional `sockel` je Band; der Stapel
      beginnt bei `skala.y(sockel)` statt auf der Grundlinie, ohne Sockel unverändert. Test in
      `saeulen.test.ts`.
- [x] 2. **Kern `diagramm/bilanzKern.ts`**: Schritte (`start` | `ab` | `ende`, Teile der
      Endsäule) → Bänder und Sockel für `saeulenGeometrie`, Prüfung Start − Abgänge = Ende,
      Aussage und Ablesung. Test `bilanzKern.test.ts`.
- [x] 3. **Baustein `diagramm/Bilanz.tsx`**: Diagramm mit Säulen, Verbindungslinien, Zahl über
      und Wort unter jeder Säule (im SVG), Ablesung je Säule, Farben vom Aufrufer; Export in
      `index.ts`. Test `Bilanz.test.tsx` (Aussage, Wort und Zahl je Schritt, Tastatur-Ablesung).
- [x] 4. **Betroffene** (`personen/personenBilanz.ts`): `betroffenenBilanz(personen)`; Test pinnt
      Ende = `inVersorgung().gesamt` an `lage/verdichtungFixture` und die Regeln je Verbleib.
- [x] 5. **Kräfte** (`kraefte/kraefteBilanz.ts`): `kraefteBilanz(aktiv, entlassen, perioden, bisMs)`;
      Test pinnt Ende = `baueKraeftebild().staerke.gesamt`, Teile vor Ort, alarmiert, abgelöst,
      ohne Zeitachse; ohne Perioden ungeteilt.
- [x] 6. **Entwurf im Design System**: `docs/design/2026-12-10-bilanz-wasserfall/` (Paneel im
      Lagebild und Druck, Nacht und Tag), veröffentlicht.
- [x] 7. **Lagebild**: Quellen „entlassenes Personal“ und „Personal-Perioden“ (Keys wie der
      Kräfteverlauf, Modul Personal), `BilanzPaneel` in eigener Reihe unter den Paneelen; ohne
      Freigabe Personal nur Betroffene. Test am Paneel und an den Quellen.
- [x] 8. **Einsatzbericht**: Inhaltsart `bilanz` in `verdichtung.ts`, Zeichnung in `Bloecke.tsx`
      (alle Verzweigungen über `Inhalt.art`), Betroffene im Block „Bilanz“, Kräfte im Block
      „Kräfte“ mit Stand `bisMs`. Tests in `verdichtung.test.ts` und am Block.
- [x] 9. **Design System**: Karte `Bilanz` in `PREVIEWS`, `pnpm design-system`.
- [x] 10. **Doku**: Kapitel Lagebild und Einsatzbericht, Bilder per Bildlauf.
- [x] 11. **Gates** (`check-all.sh --geaendert --ohne-e2e`), Bilder der Änderung, PR gegen `alpha`.
