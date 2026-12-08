# Plan: Vorgangs-Wasserfall (LLH-2360)

Zunder: https://zunder.rubeen.dev/#/aufgabe/omo56nzycsx5gb1pfp1gersn
Design: `docs/superpowers/specs/2026-12-08-omo56nzy-vorgangs-wasserfall-design.md`

Jede Aufgabe per TDD (erst der rote Test, dann der Code), Vitest mit `TZ=Europe/Berlin`.

- [ ] 1. **Kern `diagramm/wasserfall.ts`**: `Vorgangszeile` (Phasen, Abbruch), `wasserfallFenster`
      (frühester Beginn bis jetzt, Rand), `zeilenDauer`, `phasenAblesung`. Test
      `wasserfall.test.ts`.
- [ ] 2. **Farben**: `vorgangsPhaseFarbenHell/Dunkel` in `theme/tokens.ts`, `vorgangsPhaseFarbe`
      in `theme/statusFarben.ts`, Kontrast-Test.
- [ ] 3. **Baustein `diagramm/Wasserfall.tsx`**: Namen, Diagramm, Dauer, Legende, Abbruch-Linie,
      Ablesung; Test `Wasserfall.test.tsx` (Aussage, Tastatur-Ablesung, offen gestrichelt,
      Abbruchwort).
- [ ] 4. **Nachforderungen**: `nachforderungVerlauf.ts` (+ Test: Phasen, Rücknahme zeigt offen,
      12-h-Auswahl, Folge), Ansicht „Board | Verlauf“ in `NachforderungenPage` mit `?sicht=`.
- [ ] 5. **Aufträge**: `auftragVerlauf.ts` (+ Test: vier Phasen, fehlender Beginn, Quittung
      unvollständig, aufgehoben, 12-h-Auswahl), Ansicht „Verlauf“ in `AuftraegeListe`, Seiten
      nachladen bis außerhalb 12 h.
- [ ] 6. **Doku**: Abläufe in `nachforderungen` und `auftraege-befehle`, Bilder-Specs, Bilder.
- [ ] 7. **Design System**: Karte `Wasserfall` in `PREVIEWS`, `pnpm design-system`.
- [ ] 8. **Gates** (`check-all.sh --geaendert --ohne-e2e`), Bilder der Änderung, PR gegen `alpha`.
