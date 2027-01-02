# Mobile Oberfläche, Stufe 2: Überblick

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Der Überblick sagt im neuen Rahmen, was jetzt jemand tun muss und ob sich schon jemand kümmert. Jede Zeile trägt ihren nächsten Schritt.

**Architecture:** Ein reiner Kern `lebenslinie/ueberblick/sachen.ts` macht aus geladenen Listen, Alarmzeile und Übernahmen die Zeilen „Offen“ und „In Arbeit“. `useSachen.ts` lädt über die vorhandenen Query-Keys. `UeberblickSeite.tsx` zeichnet sie mit `Seite` und `GehalteneZeilen`, daneben (am Handy darunter) Termine, Abschnitte und Entscheidungen. Weiche an `/ueberblick`. Der Server ändert sich nicht.

**Tech Stack:** React, TanStack Query, CSS des Ordners `lebenslinie/`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-nj8658vv-mobile-oberflaeche-design.md` (Weg), `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md` (Regeln), `docs/design/2026-12-23-neues-design-system/ansichten/01-fuehrung-handeln.md` Abschnitt 1 (Umfang), `proto/a-kern.js:3-44` (Gestalt, geht der Skizze vor).

**Herkunft:** Neubau. Eine frühere Fassung aus der Cloud-Sitzung wurde nie gepusht. Dateinamen und „Entschieden“ 10 sind so gewählt, dass LLH-2813 und LLH-2814 weiter stimmen.

## Global Constraints

- Nur `frontend/` und Doku. Die alte Seite und ihre Teile (`UeberblickPage`, `OffeneVorgaengePaneel`, `StartlistePaneel`) bleiben unberührt. Ihre Kerne ohne Oberfläche (`offeneVorgaenge.ts`, `ueberblickDaten.ts`, `startliste.ts`, `startlisteSpeicher.ts`) werden benutzt.
- `lage/alarmZeile.ts` bleibt, wie er ist: Lagebild und Lagemonitor hängen daran (ADR-0057).
- Ordner per `import()`; die Wächter `startbuendel`, `grenze`, `neueModule`, `randkante`, `wortlaut`, `serveruhr`, `schnellaktionen`, `iconHuelle` gelten.
- Keine farbige Kante, keine Großbuchstaben-Etiketten, kein Kasten im Kasten, kein Mittelpunkt, keine Riesenzahl. Höchstens eine gefüllte Taste.
- Erster Eintrag bei 390 × 844 und 360 × 800 höchstens bei 300 px, auch mit Startliste: Die Ausnahme von 315 px entfällt. Kein Seitwärtsrollen bei 360 px. Ziele 48 px, mit Handschuh 72 px, auch 844 × 390.
- Keine Aufgabe braucht mehr Griffe als heute, Ausnahmen nur aus „Entschieden“.
- Jede Mutation trägt ihren `einsatzId`. Unbekannte Zahl ist „—“, nie 0. Zeit nur mit der Serveruhr.
- Keine Person wird einzeln geladen: Jeder Abruf schreibt ins Protokoll. Von Betroffenen steht nur die Registriernummer da.

## Entschieden

1. **Gruppen vom Prototyp:** „Offen“, „In Arbeit“, „Nächste Termine“. Umfang vom Text. Tasten stehen an der Zeile, nicht unten für eine gewählte: So wechselt kein Ziel unter dem Daumen.
2. **Eine Zeile je Sache** bei Meldung, überfälligem Auftrag, Nachforderung, Erinnerung, Ablösung, kritischem Abschnitt und bis zu drei vermissten Personen. **Gebündelt** mit allen Namen: Rückmeldung überfällig, Ausfall, Dienstzeit zu lang, Ruhe zu kurz. Ungelesene Meldungen ohne Dringlichkeit und Aufträge ohne Quittung sind je eine Zeile mit Zahl.
3. **Jede Sache steht einmal.** Eine Sofortmeldung mit überfälliger Bestätigung ist eine Zeile mit dem dringenderen Wort. Eine Frist, die am Bezug schon steht, fehlt (`bezugTraeger`).
4. **Ist die Liste nicht da, der Zähler aber schon,** steht die Summenzeile aus `buildAlarmZeile` mit ihrem Sprung. So fehlt nie ein Alarm, den die alte Seite zeigt.
5. **Farbe:** Rot und Gelb wie `ALARM_ROLLE`, mit einer Abweichung: Ausfall ist gelb, wie auf der neuen Kräfteseite und in der Spec (Frage 2). Die Abweichung steht nur in `sachen.ts`. Eine überfällige Ablösung ist rot wie heute, eine bald fällige steht nur bei den Terminen.
6. **Folge:** Rot vor Gelb vor Farblosem, darin `ALARM_FOLGE`, darin die älteste. Ab der achten gelben oder farblosen Zeile „n weitere zeigen“; Rot steht immer ganz da.
7. **„Auftrag erteilen“ öffnet das vorhandene Formular** (`useErteilenSprung`, sonst `?erteilen=frei`), keine drei Felder in der Zeile: „Ein zweites Formular entsteht nirgends“ geht der Skizze vor. Am kritischen Abschnitt ist der Empfänger nicht vorbelegt; das kann die Adresse heute nicht.
8. **Tasten je Art:** Sofort und dringend: erster Schritt aus `getNaechsterSchritt`; Auftrag überfällig: `getZeilenSchritt`, sonst „Auftrag öffnen“; vermisst: „Ansehen“, öffnet den Seitenblick, nie die Akte; Abschnitt: „Auftrag erteilen“; Rückmeldung: bei einer Einheit „Rückmeldung eintragen“, sonst „Einheiten ansehen“; Ausfall: „Ersatz anfordern“; Nachforderung: „Nachforderung öffnen“; Erinnerung: „Erledigt“; Dienstzeit, Ruhe, Ablösung, ohne Schicht: „Ablösung planen“. Die Bestätigung des Empfangs fragt wie heute an derselben Stelle nach. **Beim Bauen geändert:** Eine Taste, die nur täte, was der Druck auf die Zeile tut („Auftrag öffnen“, „Ansehen“, „Nachforderung öffnen“, „Einheiten ansehen“, ohne Schicht), entfällt.
9. **„30 min später“ kommt nicht.** Das gibt es heute nicht und bräuchte eine eigene Erinnerung.
10. **„Ich übernehme das“ nur für Meldung, Auftrag, Ablösung und Person:** Mehr kennt der Server nicht (Nachzug LLH-2814). Übernommen steht unter „In Arbeit“ mit Stelle und Uhrzeit, Rot umrandet, und lässt sich abgeben. Läuft sie ab, steht die Sache wieder unter „Offen“. Sind die Übernahmen nicht aktuell, gilt alles als offen.
11. **„Nichts wartet, Stand 2212“** steht nur, wenn jede erlaubte Quelle geladen und aktuell ist. Sonst nennt die Seite, was fehlt. Gesperrtes steht als letzte Zeile: „Nicht für dich freigegeben: …“.
12. **Startliste:** In einem neuen Einsatz stehen ihre offenen Punkte als erste Gruppe „Einsatz starten“, je mit ihrer Taste, „Ausblenden“ unter der Gruppe statt im Kopf. Erledigte Punkte stehen in einer Zeile. Abweichung: Wartet etwas unter „Offen“, steht „Einsatz starten“ erst darunter. Fehlt nach einer Sekunde noch eine Quelle, steht erst nur Rotes da, der Rest kommt zusammen; späteres Rotes steht darunter.
13. **Daneben:** Abschnitte mit Lagezustand, Stärke, letzter Rückmeldung und Gründen; „Zuletzt entschieden“; Warnstufe mit unbestätigten Gebieten und Pegel als ein Satz. Die Demo-Zahlen des Prototyps (Plätze, Evakuierte) kommen nicht.
14. **„Alle, Meine Stelle“** bleibt als `?vorgaenge=meine` und filtert nur, was einen Stellenbezug hat. Rot ohne Stellenbezug bleibt stehen. Das gilt auch für den roten Rest aus dem Zähler, dessen Zeilen fehlen.
15. **Lagebild und Lagebericht** stehen unter „Mehr“, „Alle Termine“ unter den Terminen. Die Haupttaste entfällt: Die Schreibzeile ist „Eintrag“, am Handy „Eintragen“.

## Wohin jede heutige Funktion geht

| Heute | Neu | Griffe alt, neu |
| --- | --- | --- |
| Alarmzeile, Sprung zur Liste | Zeile unter „Offen“ mit Schritt | bestätigen 3, 2 |
| Offene Vorgänge, je Modul drei | „Offen“, „In Arbeit“, Rest im Modul | Eintrag öffnen 1, 1 |
| alle, meine Stelle | Umschalter über der Liste | 1, 1 |
| n ohne Schicht | gelbe Zeile, „Ablösung planen“ | 1, 1 |
| Nächste Marken | „Nächste Termine“ | 1, 1 |
| Einsatzabschnitte mit Gründen | „Abschnitte“ | 1, 1 |
| Abschnitt anlegen | Startliste und leerer Zustand | 1, 1 |
| Entscheidungen | „Zuletzt entschieden“ | 1, 1 |
| Warnstufe, unbestätigt, Pegel | Satz bei „Lage“ | 1, 1 |
| Eintrag | Schreibzeile, am Handy „Eintragen“ | 1, 1 |
| Lagebild, Lagebericht | „Mehr“, Navigation „Lage“ | 1, 2 (Entschieden 15) |
| Startliste, Ausblenden | erste Gruppe | 1, 1 |
| Rechte-Hinweis, Datenstand | letzte Zeile, „Stand“ bei altem Stand | 0, 0 |

## Review Focus

- Dieselbe Meldung ist sofort, unbestätigt und hat einen überfälligen Auftrag: keine doppelte Zeile, kein verlorener Alarm (Aufgabe 1).
- Der Zähler nennt zwei Sofortmeldungen, die Liste nur eine, weil sie älter ist (Aufgabe 1).
- Zwei Leute übernehmen zugleich: Der Zweite liest, wer es hat (Aufgabe 3).
- Doppeltipp mit Handschuh auf die Taste einer Zeile, die danach verschwindet (Aufgabe 3).
- „Nichts wartet“, obwohl eine Quelle scheiterte, gesperrt ist oder der Live-Strom steht (Aufgaben 1 und 2).
- Der Seitenblick zu „vermisst“ schreibt keine Zeile ins Protokoll (Aufgabe 3).

---

### Task 1: Kern `sachen.ts`

**Files:** Create: `frontend/src/lebenslinie/ueberblick/sachen.ts`, `sachen.test.ts`

**Interfaces:**
- Consumes: `AlarmZeilenInhalt`, `ALARM_FOLGE`, `ALARM_ROLLE` (`lage/alarmZeile.ts`); `vorgangs*`, `*FuerMich`, `MeineStelle` (`pages/fuehrung/offeneVorgaenge.ts`); `bezugTraeger`; `isQuittungUeberfaellig`, `isVollzugUeberfaellig`, `isAltDringend` (`auftraege/schritt.ts`); `UebernahmeAnzeige`.
- Produces: `Sache { key, art, stand: 'handeln' | 'beachten' | 'ruhig', wort, satz, dazu, seit, bezug?, bearbeiter?, ding }`, wobei `ding` das geladene Objekt oder die Kennungen trägt; `buildSachen(eingabe): { offen: Sache[]; inArbeit: Sache[] }`; `buildRuhe(alarm, weitere): { isRuhig, fehlend, laedt }`.

- [x] **Step 1:** Tests: eine Zeile je Sache; sofort und überfällig einmal; Erinnerung am Bezug fehlt; Folge und Stabilität bei gleicher Zeit; Ausfall gelb, alle anderen wie `ALARM_ROLLE` (über alle Arten der `ALARM_FOLGE`, damit eine neue Art bricht).
- [x] **Step 2:** Tests: Liste fehlt, Zähler da, Summenzeile; Zähler größer als Liste, Zeilen plus Rest; Liste größer als Zähler, nur Zeilen.
- [x] **Step 3:** Tests: Übernahme verschiebt nach „In Arbeit“; abgelaufen, unbekannt oder alt bleibt „Offen“; „Meine Stelle“ lässt Rot ohne Stellenbezug stehen; `buildRuhe` je Quelle lädt, gescheitert, veraltet, gesperrt.
- [x] **Step 4:** Rot sehen, bauen, grün. Commit.

### Task 2: Daten `useSachen.ts`

**Files:** Create: `lebenslinie/ueberblick/useSachen.ts` (geprüft über die Seite in `UeberblickSeite.test.tsx`)

**Interfaces:**
- Produces: `useSachen(einsatzId, sicht)` mit `offen`, `inArbeit`, `ruhe`, `gesperrt`, `termine`, `abschnitte`, `entscheidungen`, `warnung`, `startPunkte`, `stand` und `erneut()`.

- [x] **Step 1:** Test: nur vorhandene Query-Keys, gesperrte Module werden nicht gefragt, kein Abruf einer einzelnen Person.
- [x] **Step 2:** Test: Scheitert eine Quelle, stehen die übrigen Zeilen, und die Seite nennt die fehlende.
- [x] **Step 3:** Bauen mit `useAlarmZeile`, `useNaechsteMarken`, `useUhr`, `loadUebernahmen`. Modulfreigaben und Aufträge kommen aus je einem Fach. Commit.

### Task 3: Seite, Zeile, Schritte

**Files:**
- Create: `lebenslinie/ueberblick/{UeberblickSeite,UeberblickGerippe,useSacheTasten,LageSpalte}.tsx`, `Ueberblick.css`, `ziel.ts`, geprüft in `UeberblickSeite.test.tsx`; `pages/UeberblickWeiche.tsx`
- Modify: `App.tsx`, `lebenslinie/rahmen/navigation.ts` (`NEUE_MODULE`), die Stelle, die das Gerippe je Modul wählt

- [x] **Step 1:** Tests je Art: Wortlaut der Taste und Ziel nach „Entschieden“ 8, auch ohne Recht, ohne Netz und bei gesperrtem Zielmodul (Zeile ohne Taste, mit Grund).
- [x] **Step 2:** Tests zum Review Focus: 409 nennt den anderen, Doppeltipp trifft die nachrückende Zeile nicht, „wird vermisst“ führt auf `?blick=`.
- [x] **Step 3:** Bauen. Schritte laufen über `useMeldungSchritte`, `useAuftragSchritte`, `useZeilenSchritte` und `useSchritte().wege`; Ablösung und Person übernimmt `startUebernahme`, zurück mit `returnUebernahme`. Liste über `GehalteneZeilen`, `sofort` ist „Offen“.
- [x] **Step 4:** Zustände: lädt, leer, neuer Einsatz, ohne Netz, kein Recht, nur lesen, viele. Commit.

### Task 4: Browsertests

**Files:** Create: `frontend/e2e/lebenslinie-ueberblick.spec.ts`. Modify: `lebenslinie-handy-seiten`, `-haupttaste`, `-zahlen`, `-schreibzeile`, `-kraefte`, `-ohne-balken` (nur die Stellen zum Überblick).

- [x] **Step 1:** Maße mit `messeSeite` und `messeStand`: 390 × 844, 360 × 800, 844 × 390, 1440 × 900, beide Hände, mit und ohne Startliste.
- [x] **Step 2:** Wege: Sofortmeldung bestätigen und übernehmen, zwei Fenster, abgeben, „Meine Stelle“ nach Neuladen, Protokoll der Zugriffe bleibt leer.
- [x] **Step 3:** Bestehende Specs auf die neue Seite umstellen, Grenze 315 auf 300 senken. Kein Test wird gelockert. Commit.

### Task 5: Nachweise

- [x] **Step 1:** Regeln in `lebenslinie/AGENTS.md` (Überblick, Ausnahme 315 streichen), Kapitel `docs/anwender/kapitel/ueberblick.md` nach `docs/anwender/AGENTS.md` prüfen und nachziehen.
- [x] **Step 2:** Skill `verify`: Bilder vorher und nachher, Handy und Rechner, Tag und Nacht.
- [x] **Step 3:** `./scripts/check-all.sh --geaendert --ohne-e2e`, dazu die Specs `lebenslinie-*`. Review nach `references/review-pruefliste.md`.
- [x] **Step 4:** PR gegen `alpha` mit Label `voll`, Bilder und Griffe im Text; `pr_urls` an LLH-2690 ergänzen.
