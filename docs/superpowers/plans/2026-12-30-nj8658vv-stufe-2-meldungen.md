# Mobile Oberfläche, Stufe 2, Seite 1: Meldungen und Lagemeldungen

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Meldungen und Lagemeldungen bekommen im neuen Rahmen eine eigene Fassung: ruhige Zeilen, der nächste Schritt steht in der geöffneten Meldung unten beim Daumen.

**Architecture:** Eine Seite `lebenslinie/meldungen/MeldungenSeite.tsx` für beide Routen, gebaut aus `Seite`, `Akte`, `Fragenleiste` und einem neuen Baustein `Zeilen`. Eine Weiche an den Routen wählt sie, solange der neue Rahmen steht; die alten Seiten bleiben unberührt. Kein Backend.

**Tech Stack:** React, TanStack Query, CSS des Ordners `lebenslinie/`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-nj8658vv-mobile-oberflaeche-design.md` (Weg), `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md` (Regeln), `docs/design/2026-12-23-neues-design-system/ansichten/12-kommunikation.md` Abschnitte 1 bis 4 (Fachliches). Gestalt: Prototyp `proto/a-funk.js`, Seite `meldungen`. Er geht den ASCII-Skizzen vor, weil Ruben ihn am 24.12.2026 freigegeben hat.

## Global Constraints

- Nur `frontend/`, dazu Doku. Kein Backend, keine Migration. Alte Seiten, `MeldungKarte` und `MeldungFormular` behalten ihr Verhalten (Gerätehülle und Lagekarte nutzen sie mit).
- Ordner per `import()`; Wächter `startbuendel`, `grenze`, `neueModule`, `randkante` gelten. Alte Teile nur mit Eintrag und Grund in `UEBERGANG`.
- Keine farbige Kante, keine Großbuchstaben-Etiketten, kein Kasten im Kasten, kein Mittelpunkt, keine Riesenzahl. Trenner ist das Komma. Wortlaut einer Meldung steht Zeichen für Zeichen da.
- Eine Zeile sagt nur Abweichungen: Sofortmeldung, dringend, bestätigen bis, von außen, nicht geprüft, an wen (falls nicht Einsatzleitung). Nie „Normal“ oder „Neu“.
- Rot gefüllt nur ohne Bearbeiter oder ohne bestätigten Empfang (Regel 20), sonst umrandet. Gelb ist Schrift mit Zeichen.
- Erster Eintrag bei 390 × 844 und 360 × 800 höchstens bei 300 px, ohne Alarm. Kein Seitwärtsrollen bei 360 px. Ziele 48 px, mit Handschuh 72 px, auch 844 × 390.
- Griffe: keine Aufgabe braucht mehr als heute, Ausnahmen nur aus „Entschieden“.
- Zähler und Regeln kommen aus `meldungen/meldungKennzahlen.ts`; keine zweite Fassung.
- Jede Mutation trägt ihren `einsatzId`. Unbekannte Zahl ist „—“, nie 0.
- Bezeichner nach `AGENTS.md` (Fach deutsch, Technik englisch).

## Entschieden

1. **Übernehmen** geht über `POST …/takeovers` (Regel 21: Stelle, Uhrzeit, der Erste gewinnt, 15 Minuten), danach Status „in Bearbeitung“. Erst die Übernahme, dann der Status: Scheitert der zweite Aufruf, steht ein Name da, aber nie „in Arbeit“ ohne Person. Läuft die Frist ab, steht die Meldung unter „Gelesen, ohne Bearbeiter“.
2. **Eine Seite, zwei Adressen.** `/lagemeldungen` öffnet dieselbe Seite mit der Frage „Lage“. Der Menüpunkt bleibt und führt dorthin (`15-rahmen.md`), bis Ruben Frage 2 beantwortet.
3. **„Eingearbeitet“** ist in der geöffneten Meldung ein Druck ohne Rückfrage, heißt „Eingearbeitet, nächste“ und führt weiter. „Bis hier eingearbeitet“ (alle angezeigten) fragt nach, weil es keinen Rückweg gibt.
4. **Haupttaste der Seite** bleibt „Meldung erfassen“. Der Prototyp zeigt „Neue lesen“; dort erfasst die Schreibzeile Meldungen, das kann sie heute nicht. Beim Umbau von „Eintragen“ neu entscheiden.
5. **Erfassen und `?neu=1`** öffnen das heutige Formular im Platz der Seite, nicht darüber. Es wird mit „Eintragen“ neu gebaut.
6. **Auftrag, Patient und „Mit Auftrag verknüpfen“** behalten ihre heutigen Dialoge. Sie werden mit den Seiten Aufträge und Betroffene umgebaut.
7. **Empfang bestätigen** steht zusätzlich in der Zeile unter „Zuerst“, damit es bei zwei Griffen bleibt.
8. **Lesen** kostet einen Griff zum Öffnen, danach einen je Meldung; der Wortlaut steht in der Zeile, dafür muss niemand öffnen.
9. **Reihenfolge:** „Zuerst“, „Nicht geprüft“, „Neu“, „Gelesen, ohne Bearbeiter“, „In Arbeit“; innen dringende zuerst, dann älteste zuerst.
10. **Nicht in diesem PR:** Vordruck A5, „wer hat gelesen, wer erledigt“, Suche über Erledigtes, Schutz vor Überschreiben beim Status. Die letzten drei brauchen den Server; alle werden Aufgaben.
11. **Verlauf in der Akte** nennt nur Belegtes: eingegangen, Empfang bestätigt, in die Lage übernommen, eingearbeitet, übernommen von, erledigt um. Fehlendes bleibt weg.
12. **Zurück-Taste:** „Gelesen, nächste“ ersetzt die offene Akte im Verlauf. Ein „Zurück“ führt immer zur Liste.

## Review Focus

- Jemand anderes erledigt die offene Meldung: Die Akte bleibt stehen, sagt „erledigt um …“, Eingaben bleiben (Aufgabe 2).
- Doppeltipp mit Handschuh auf „Gelesen, nächste“: Die zweite Meldung wird nicht mit abgehakt (Aufgabe 2).
- Neue Meldungen kommen, während jemand zielt: Keine Zeile rutscht unter den Finger, nur „Zuerst“ wächst (Aufgabe 6).
- Link auf eine Meldung, die es nicht mehr gibt, oder auf eine erledigte: Hinweis statt leerer Akte, bzw. Akte über Einzelabruf (Aufgabe 1).
- Netz weg mitten in der Akte: Schritte gesperrt mit Grund, Wortlaut bleibt lesbar, getippter Lage-Text bleibt (Aufgaben 2 und 3).

---

### Task 1: Liste und Weiche

**Files:**
- Create: `frontend/src/pages/MeldungenWeiche.tsx`, `frontend/src/lebenslinie/bausteine/Zeilen.tsx` mit `.css`, `frontend/src/lebenslinie/meldungen/{MeldungenSeite,MeldungenGerippe,MeldungZeile}.tsx`, `frontend/src/lebenslinie/meldungen/{gruppen,fragen}.ts`, je mit Test
- Modify: `frontend/src/App.tsx`, `lebenslinie/rahmen/navigation.ts` (`NEUE_MODULE`), `lebenslinie/rahmen/Rahmen.tsx` (`buildGerippe` nach Modul)

**Interfaces:**
- Produces: `buildGruppen(meldungen: Meldung[], jetzt: Date): Gruppe[]` mit `key: 'zuerst' | 'neu' | 'gelesen' | 'arbeit' | 'erledigt'`; Baustein `Zeilen({ gruppen, aktiv, onWahl, unten })` mit Pfeiltasten, Eingabetaste und `aria-current`; `MeldungenSeite({ sicht })` mit `sicht: 'meldungen' | 'lage'`; offene Meldung aus `?meldung=` über `usePlatzAdresse`.
- Die Zeile: Uhrzeit, Absender, Wortlaut (am Handy zwei Zeilen, dann gekürzt), Abweichungen. Ungelesen ist fett.

- [x] **Step 1:** Tests für `buildGruppen`: bestätigte Sofortmeldung bleibt in „Zuerst“, bis sie erledigt ist; überfällige Bestätigung in „Zuerst“; „in Bearbeitung“ ohne Bearbeiter steht in „Gelesen, ohne Bearbeiter“; dringende vor älteren, sonst älteste zuerst.
- [x] **Step 2:** Tests für die Weiche (alter Rahmen: alte Seite; neuer Rahmen: neue; beide Routen behalten das Bauteil) und für `Zeilen` (Pfeile, Eingabetaste, `aria-current`, 48/72 px).
- [x] **Step 3:** Tests rot sehen, dann bauen. Fragen: neu, ohne Bearbeiter, in Arbeit, Lage, erledigt; `?sicht=`, `?richtung=`, `?nur=` weiter lesen und als „3 von 13, aufheben“ zeigen. Suche über Absender, Text, Nummer in den geladenen Meldungen; unter „erledigt“ sagt sie, dass sie nur Geladenes trifft.
- [x] **Step 4:** Zustände: lädt, Fehler, leer, alles erledigt, ohne Netz, kein Recht, Meldung nicht gefunden, Einzelabruf einer erledigten.
- [x] **Step 5:** Browsertest: erster Eintrag ≤ 300 px, kein Seitwärtsrollen bei 360, beide Hände. Commit.

### Task 2: Akte und nächster Schritt

**Files:** Create: `lebenslinie/meldungen/{MeldungAkte,MeldungVerlauf}.tsx`, `lebenslinie/meldungen/{naechsterSchritt,useMeldungSchritte}.ts`, je mit Test. Modify: `MeldungenSeite.tsx`.

**Interfaces:**
- Consumes: `buildGruppen`, `usePlatzAdresse`.
- Produces: `getNaechsterSchritt(meldung, uebernahme, recht): Schritt` nach der Tabelle in `12-kommunikation.md` Abschnitt 1; `useMeldungSchritte(einsatzId)` mit `bestaetige, lies, uebernimm, erledige, oeffneWieder`.

- [x] **Step 1:** Tabellentest für `getNaechsterSchritt`: Bestätigung offen → „Empfang bestätigen“; neu → „Gelesen, nächste“ und „Erledigt“; gelesen → „Ich übernehme das“; Sofort dazu „Auftrag daraus erteilen“; bei mir → „Erledigt“; bei anderen → „Von S2 übernehmen“; erledigt → „Wieder öffnen“.
- [x] **Step 2:** Tests: die nächste Meldung wird vor dem Schreiben festgelegt; zweiter Druck innerhalb der Riegelzeit wirkt nicht; 409 beim Übernehmen zeigt den Text des Servers in der Akte; zweiter Aufruf scheitert → Ablehnung nennt es, Übernahme bleibt.
- [x] **Step 3:** Bauen. Am Handy stehen höchstens zwei Tasten im Fuß, der Rest unter „Mehr“. Empfang bestätigen und „Von S2 übernehmen“ über `Rueckfrage`. Quittung mit „Zurücknehmen“ für gelesen, übernommen, erledigt; nicht für bestätigt.
- [x] **Step 4:** Bestätigen-Taste in der Zeile unter „Zuerst“ (Entschieden 7), Trefffläche getrennt von der Zeile.
- [x] **Step 5:** Ohne Netz gesperrt mit Grund, fremde Änderung an der offenen Meldung, kein Recht. Commit.

### Task 3: Folgen aus der Meldung

**Files:** Create: `lebenslinie/meldungen/{InDieLage,Weitergeben,MeldungAngaben}.tsx`, je mit Test. Modify: `MeldungAkte.tsx`, `lebenslinie/grenze.guard.test.ts` (Dialoge aus Entschieden 6, mit Grund).

- [x] **Step 1:** Tests: „In die Lage“ klappt in der Akte auf (Text vorbelegt, Ort), Eingabe überlebt Schließen; „Weitergeben an“ setzt `empfaenger_funktion`; Berichtigen nur mit `darfMeldungKorrigieren`; Heraufstufen auf Sofort nennt vorher, dass es alarmiert.
- [x] **Step 2:** Bauen, dazu Erinnerung mit 15, 30, 60 Minuten, Auftrag, Patient, Verknüpfen, Lösen, Aus der Lage nehmen, unbekannte Einheit. Folgen stehen als „Daraus wurde …“ mit Link.
- [x] **Step 3:** Zweiter Aufruf nach „Auftrag erteilen“ behält den Riegel auf den Ausgangsstatus. Commit.

### Task 4: Ungeprüfte Eingänge

**Files:** Create: `lebenslinie/meldungen/VorschlagAkte.tsx` mit Test. Modify: `gruppen.ts`, `MeldungenSeite.tsx`.

- [x] **Step 1:** Tests: Gruppe „Nicht geprüft“ nennt die Quelle; Fehler beim Laden ist sichtbar; Haupttaste „Als Meldung übernehmen“, daneben „Verwerfen“; verfällt der Vorschlag unter der offenen Akte, bleibt der Text und lässt sich als neue Meldung erfassen; „Alle … verwerfen“ fragt nach; nichts davon zählt in den Zahlen.
- [x] **Step 2:** Bauen (`api/meldungen.ts:129-166`). Commit.

### Task 5: Sicht „Lage“

**Files:** Create: `lebenslinie/meldungen/{LageZeile,LageAkteTeil}.tsx`, `lebenslinie/meldungen/lageSicht.ts`, je mit Test. Modify: `MeldungenSeite.tsx`, `App.tsx`, `navigation.ts`.

- [x] **Step 1:** Tests: Zeile zeigt Lage-Text und Ort statt Wortlaut; `?von=`, `?bis=`, `?ort=`, `?herkunft=` bleiben gültig; Hinweis auf Nachträge außerhalb des Zeitraums bleibt; „gelesen“ setzt nicht „eingearbeitet“ und umgekehrt.
- [x] **Step 2:** Rechte: „Eingearbeitet“ hängt an Lagemeldungen, Text und Ort an Meldungen. Wer nur Lagemeldungen darf, sieht nur diese Sicht, die übrigen Fragen sind gesperrt mit Grund.
- [x] **Step 3:** Bauen. „Eingearbeitet, nächste“ und „Bis hier eingearbeitet“ (nur angezeigte Kennungen, höchstens 500, mit Rückfrage). Commit.

### Task 6: Erfassen, Nachladen, Live

**Files:** Create: `lebenslinie/meldungen/{ErfassenAkte,useGehalteneZeilen}.tsx|ts` mit Test. Modify: `MeldungenSeite.tsx`, `Zeilen.tsx`.

- [x] **Step 1:** Tests: „Meldung erfassen“ und `?neu=1` öffnen das Formular im Platz; Vorgemerktes und Beantragtes steht über „Neu“ und zählt nicht; passt die neue Meldung nicht zum Filter, wird er aufgehoben.
- [x] **Step 2:** Neues schiebt nichts weg: außerhalb des Bilds steht „3 neue Meldungen“ am unteren Rand und führt hin. Beim Zielen hält die Liste still. „Erledigt“ lädt nach, doppelte Kennungen aussortiert, Seitenfenster aus `components/listenFenster.ts`.
- [x] **Step 3:** Kürzel G, L, A, E und `/` nur mit Fokus auf Liste oder Akte, nie in Feldern. Commit.

### Task 7: Nachweise

- [x] **Step 1:** e2e `lebenslinie-meldungen.spec.ts`: Sofortmeldung bestätigen, übernehmen, Auftrag erteilen; zwölf neue Meldungen in dreizehn Griffen lesen; Zurück, Neuladen, Link; zwei Fenster gleichzeitig. Handy, Tablet, Rechner, beide Hände, quer.
- [x] **Step 2:** Bestehende Browsertests des neuen Rahmens umstellen (`handy-seiten-kern`, `lebenslinie-handy-seiten`, `-zahlen`, `-filter`, `-ein-kopf`), Grenze 300 px nicht heben.
- [x] **Step 3:** In der App ansehen (Skill `verify`): hell und dunkel, Handy, Handschuh, quer, Tablet, Rechner. Griffe je Aufgabe zählen und gegen heute stellen.
- [x] **Step 4:** Regeln in `lebenslinie/AGENTS.md`, Anwenderdoku nach Mitänderungsregel, Bilder vorher/nachher.
- [x] **Step 5:** `./scripts/check-all.sh --geaendert --ohne-e2e`, ein Review durch einen Agenten, PR gegen `alpha` mit Label `voll`.
