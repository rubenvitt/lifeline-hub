# Kräfteverlauf im Einsatzbericht (LLH-2546) — Plan

Entwurf: `docs/superpowers/specs/2026-12-19-w115aoeg-kraefteverlauf-einsatzbericht-design.md`
(freigegeben 19.12.2026). Zunder: https://zunder.rubeen.dev/#/aufgabe/w115aoegw5u9js4ese072n5a

- [x] **1. Bild herauslösen.** `kraefte/verlauf/VerlaufBild.tsx` (Bild + Legende) aus
      `Kraefteverlauf.tsx`; Ausschnitt `zeilen`, Stärke abschaltbar (`mitStaerke`), eigene Kennung.
      Bildschirm unverändert (bestehende Tests grün).
- [x] **2. Block in Auswahl und Quellen.** `auswahl.ts`: `kraefteverlauf` nach `kraefte`, im
      Standardumfang, nicht im Kurzbericht. `quellen.ts`: Einheiten, aufgelöste Einheiten,
      Perioden der Einheiten und Personen.
- [x] **3. Verdichtung.** `verdichtung.ts`: `kraefteverlaufBlock` mit Überblick (Zeitraum,
      Höchststand, Einheiten), Bild, Tabelle „Stärke je Stunde“ (`ablesestellen`) und
      „Kommen und Gehen der Einheiten“ (älteste oben, Hauptwörter wie die Zeitachse);
      Vermerke für fehlende Zeitachse, Personal nicht genutzt, Modul nicht genutzt.
- [x] **4. Darstellung.** `Bloecke.tsx`: Stücke zu 20 Einheiten (`bildStuecke`), Stärke nur im
      ersten, Legende nach dem letzten, Bild auf Papierbreite gedeckelt (`DRUCK_BILD_BREITE`);
      `druck.css` schrumpft Diagramme in der Druckwurzel auf Blattbreite.
- [x] **5. Tests.** `kraefteverlauf.test.tsx` (Zahlen gleich dem Bildschirm-Kern, Stücke, Ränder),
      Listen in `auswahl`/`quellen`/`verdichtung`/Druckseiten-Tests, e2e
      `einsatzbericht-druck.spec.ts`; Serveruhr in den Druckseiten-Tests fest.
- [x] **6. Doku.** Kapitel `einsatzabschluss.md` (Ablauf „Nur den Kräfteverlauf drucken“,
      Hintergrund), Bild `bericht-kraefteverlauf.png` hell/dunkel, `kraefte/AGENTS.md`.
