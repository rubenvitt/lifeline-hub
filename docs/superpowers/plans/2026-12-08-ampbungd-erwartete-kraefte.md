# Plan: Erwartete Kräfte vor dem Eintreffen (LLH-2295)

Entwurf: `docs/superpowers/specs/2026-12-08-ampbungd-erwartete-kraefte-design.md` (freigegeben
08.12.2026). Zunder: https://zunder.rubeen.dev/#/aufgabe/ampbungdb6m6fff5ttradi8p

Ausführung: `executing-plans` im Main-Loop (kurzer Plan, Aufgaben bauen aufeinander auf), jede
Aufgabe per TDD.

## Aufgaben

- [x] **1 Kern `kraefte/erwartet.ts`** (D2, D3): `restMenge` aus `zulauf.ts` exportieren und dort
  nutzen; `erwarteteNachforderungen(liste, jetzt)` (zugesagt/unterwegs, Restmenge > 0, Folge wie
  die Kachel, `ueberfaellig` über `istUeberfaellig`) und `erwarteteRufnamen(liste, einheiten | null,
  jetzt)` (nur mit Rufnamen, offene Rufnamen über `einheitenVorbelegung`, ohne Einheitenliste die
  ersten bis zur Restmenge). Tests `erwartet.test.ts`.
- [x] **2 Block `kraefte/ErwartetBlock.tsx`** (D1, D4, D6): lädt selbst (Freigaben, Nachforderungen,
  Räume/Abschnitte nur bei Zielen, Einheiten nur in Art `rufname`), Augenbraue „Erwartet“ mit
  Zahl, Zeilen mit Stufe, Eintreffen, „überfällig“ (Achtung), Ziel (`zielZeile`), Knopf
  „Eintreffen buchen“ (gesperrt mit Grund ohne Schreibrecht/Bedienbarkeit), ⋮ „Zur Nachforderung“;
  Fehlerzustand mit „Neu laden“; nichts ohne Zeilen oder ohne Freigabe. Tests.
- [x] **3 Seiten** (D1, D7): Block unter der Liste in Kräfteübersicht (beide Darstellungen),
  Einheiten, Fahrzeuge, jeweils vor „Entlassen“; Test: Kennzahlen/Treffer unverändert.
- [x] **4 Kachel „Zulauf“** (D5): `kraefteuebersichtPfad(…, { erwartet: true })`, Link-Auftrag rollt
  zum Block. Tests (deeplinks, Seite).
- [x] **5 Dialog** (D4): `EintreffenModal` aus LLH-2296 anbinden, sobald verfügbar (Stapel auf
  dessen Branch, falls nicht in `alpha`).
- [x] **6 Doku** (D8): Kapitel `meldebild`, `einheiten`, `fahrzeuge`, `nachforderung`, Bilder neu.
- [x] **7 Abschluss**: `./scripts/check-all.sh --geaendert --ohne-e2e`, Guards, Bilder der Änderung,
  PR gegen `alpha`.
