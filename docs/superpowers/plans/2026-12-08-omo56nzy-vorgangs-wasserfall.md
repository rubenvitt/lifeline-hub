# Plan: Vorgangs-Wasserfall (LLH-2360)

Zunder: https://zunder.rubeen.dev/#/aufgabe/omo56nzycsx5gb1pfp1gersn
Design: `docs/superpowers/specs/2026-12-08-omo56nzy-vorgangs-wasserfall-design.md`

Jede Aufgabe per TDD (erst der rote Test, dann der Code), Vitest mit `TZ=Europe/Berlin`.

- [x] 1. **Kern `diagramm/wasserfallKern.ts`**: `Vorgangszeile` (Phasen, Abbruch), `wasserfallFenster`
      (frühester Beginn bis jetzt, Rand), `zeilenDauer`, `phasenAblesung`. Test
      `wasserfallKern.test.ts`.
- [x] 2. **Farben**: `vorgangsPhaseFarbenHell/Dunkel` in `theme/tokens.ts`, `vorgangsPhaseFarbe`
      in `theme/statusFarben.ts`, Kontrast-Test.
- [x] 3. **Baustein `diagramm/Wasserfall.tsx`**: Namen, Diagramm, Dauer, Legende, Abbruch-Linie,
      Ablesung; Test `Wasserfall.test.tsx` (Aussage, Tastatur-Ablesung, offen gestrichelt,
      Abbruchwort).
- [x] 4. **Nachforderungen**: `nachforderungVerlaufKern.ts` (+ Test: Phasen, Rücknahme zeigt offen,
      12-h-Auswahl, Folge), Ansicht „Board | Verlauf“ in `NachforderungenPage` mit `?sicht=`.
- [x] 5. **Aufträge**: `auftragVerlaufKern.ts` (+ Test: vier Phasen, fehlender Beginn, Quittung
      unvollständig, aufgehoben, 12-h-Auswahl), Ansicht „Verlauf“ in `AuftraegeListe`, Seiten
      nachladen bis außerhalb 12 h.
- [x] 6. **Doku**: Abläufe in `nachforderung` und `auftraege-befehle`, Bilder-Specs, Bilder.
- [x] 7. **Design System**: Karte `Wasserfall` in `PREVIEWS`, `pnpm design-system`.
- [x] 8. **Gates** (`check-all.sh --geaendert --ohne-e2e`), Bilder der Änderung, PR gegen `alpha`.
