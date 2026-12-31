# Mobile Oberfläche, Stufe 2: Aufträge und Befehle

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aufträge bekommen im neuen Rahmen eine eigene Fassung: Die Liste sagt, welcher Schritt fehlt, und der nächste Schritt steht unten beim Daumen.

**Architecture:** Eine Seite `lebenslinie/auftraege/AuftraegeSeite.tsx` aus `Seite`, `Akte`, `Fragenleiste` und dem Baustein `Zeilen` aus dem Meldungen-PR. Aufträge und Befehle stehen in einer Liste, gemischt erst beim Zeichnen. Weiche nur an `/auftraege`; Befehl- und Druckseite bleiben alt. Der Server kommt vorab als eigener PR (Task 0).

**Tech Stack:** React, TanStack Query, CSS des Ordners `lebenslinie/`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-nj8658vv-mobile-oberflaeche-design.md` (Weg), `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md` (Regeln), `docs/design/2026-12-23-neues-design-system/ansichten/01-fuehrung-handeln.md` Abschnitte 2 und 3 (Umfang), `proto/a-termine.js:13-124` (Gestalt, geht der Skizze vor).

**Antworten von Ruben (LLH-2742, 30.12.2026):** Quittieren und Erledigen haben getrennte Fristen, beide mit Alarm. Gelb ohne Frist nach 15 Minuten, bei sofort nach 5. Quittung und Abnahme lassen sich zurücknehmen, mit Vermerk im Tagebuch.

**Baut auf:** Meldungen-PR (`Zeilen`, Gerippe je Modul, Verallgemeinertes aus `kraefte/`).

## Global Constraints

- Ab Task 1 nur `frontend/`, dazu Doku. Geteilte alte Teile bleiben unberührt: `AuftragKarte`, `AuftragListe`, `VollzugMeldenModal`, `EmpfaengerQuittung`, `AuftragFormular`, `EmpfaengerWahl` (Gerätehülle, Palette, drei fremde Dialoge). Kerne ohne Oberfläche sind frei zu nutzen.
- Ordner per `import()`; Wächter `startbuendel`, `grenze`, `neueModule`, `randkante`, `wortlaut`, `serveruhr`, `schnellaktionen` gelten.
- Keine farbige Kante, keine Großbuchstaben-Etiketten, kein Kasten im Kasten, kein Mittelpunkt, keine Riesenzahl. Wortlaut Zeichen für Zeichen.
- Eine Zeile sagt nur Abweichungen. Nie „Normal“ oder „Offen“.
- Rot nur, was der Server überfällig nennt und noch offen ist (Quittung oder Vollzug fehlt nach Ablauf der jeweiligen Frist), nie an Vollzogenem.
- Erster Eintrag bei 390 × 844 und 360 × 800 höchstens bei 300 px, ohne Alarm. Kein Seitwärtsrollen bei 360 px. Ziele 48 px, mit Handschuh 72 px, auch 844 × 390.
- Keine Aufgabe braucht mehr Griffe als heute, Ausnahmen nur aus „Entschieden“.
- Jede Mutation trägt ihren `einsatzId`. Unbekannte Zahl ist „—“, nie 0. Zeit nur mit der Serveruhr.

## Entschieden

1. **Gruppen, Fragen und Zeile vom Prototyp, Umfang vom Text.** Gruppen: „Auftrag fehlt“, „Quittung fehlt“, „Abnahme fehlt“, „Läuft“, „Entwürfe“, „Abgeschlossen“. Bearbeitung beginnen, Berichtigen, Aufheben, Erinnerung und Druck stehen unter „Mehr“.
2. **Zwei Fristen:** „Quittieren bis“ (die heutige) und „Erledigen bis“ (neu). Beim Erteilen steht „Erledigen bis“ offen da, „Quittieren bis“ dahinter.
3. **Quittung, Vollzug und Abnahme** gehen mit einem Druck und lassen sich zurücknehmen, wie bei den Kräften über die Quittung und den Verlauf. Erteilen nimmt nur Aufheben mit Grund zurück.
4. **„Abnahme fehlt“** kommt aus `GET …/tasks?status=vollzogen`; aus „Abgeschlossen“ werden vollzogene aussortiert.
5. **Eine Liste mit Befehlen.** Befehle mit offener Quittung und Entwürfe stehen in ihren Gruppen. Lesen und Quittieren geht in der Akte; Schreiben, Freigeben, Senden und Drucken bleiben auf der heutigen Vollseite.
6. **Gelb ohne Frist** nach 15 Minuten, bei „sofort“ nach 5: nur Anzeige, mit der Serveruhr.
7. **„Auftrag fehlt“** zeigt Sofortmeldungen ohne geltenden Auftrag, nur mit Freigabe Meldungen. Erteilen geht dann über die Route der Meldung.
8. **Berichtigen:** Frist, Dringlichkeit, Ort und Mittel am Wort; Empfänger und Text zusammen in einem Formular. Vor dem Senden frisch lesen, bei Abweichung ablehnen.
9. **Erteilen wird neu gebaut**, als Akte „Neuer Auftrag“. Die drei fremden Dialoge behalten das alte Formular.
10. **Fristwahl:** Ist eine Vorgabe gesetzt, heißt der erste Chip „Vorgabe, 10 min“ und „ohne“ fehlt. Kein Chip ist vorgewählt, der heute leer wäre.
11. **Übernommen** wird nur angezeigt, keine Taste.
12. **Der Balken-Verlauf entfällt** am Handy; Ersatz ist der Satz in der Zeile und der Verlauf in der Akte. Am Rechner zeigt die Treppe des Prototyps Erteilt, Quittiert, Vollzogen, Abgenommen als Spalten.
13. **Ohne Netz** sind alle Schritte gesperrt mit Grund. Beim Erteilen steht daneben „Als Tagebucheintrag vormerken“; die Quittung sagt „Vorgemerkt, noch nicht erteilt“.

## Review Focus

- Netz reißt nach „Erteilen“: Erst neu laden, dann entscheiden, kein zweiter Auftrag (Aufgabe 3).
- Doppeltipp auf „Abnehmen“ oder „Quittung eintragen“ in der Zeile: Die nachrückende Zeile wird nicht mitgetroffen (Aufgabe 2).
- Jemand hebt den offenen Auftrag auf: Tasten weg, Grund und Name stehen da, getippter Vollzugstext bleibt (Aufgabe 2).
- Zwei Leute berichtigen und quittieren zugleich: 422 und 404 stehen in der Akte, die Eingabe bleibt (Aufgabe 2).
- „Alle Quittungen eintragen“ gelingt halb: Je Empfänger steht, was fehlt (Aufgabe 2).

---

### Task 0: Server (LLH-2743, seit 31.12.2026 in `alpha`)

- [x] Erledigt durch eine andere Sitzung. Was der gemergte Code liefert:

- Am Auftrag: `frist_at` (Quittierfrist), `erledigungsfrist_at` (Erledigungsfrist), `quittierfrist_ueberschritten`, `erledigungsfrist_ueberschritten`, `ist_ueberfaellig` (eine von beiden), `fristen_aenderbar` (auch nach der ersten Quittung, bis zum Vollzug; `PATCH …/tasks/{aid}` nimmt dann einen Patch nur mit Fristen).
- Erledigungsfrist vor der Quittierfrist ist 422, beim Erteilen und beim Ändern.
- Rücknahmen, alle `POST` unter `/api/incidents/{id}/tasks/{aid}`: `/recipients/{empf}/undo`, `/execution/undo`, `/accept/undo`. Vollzug nur zurück, solange nicht abgenommen. Vollzug zurück leert die Vollzugsmeldung, ihr Tagebucheintrag bleibt.
- Am aufgehobenen Auftrag und an einer Zeile, die die Helfer-App beantwortet hat, keine Rücknahme (422): Dort steht keine Taste „Zurücknehmen“.

### Task 1: Liste und Weiche

**Files:**
- Create: `frontend/src/pages/AuftraegeWeiche.tsx`, `frontend/src/lebenslinie/auftraege/{AuftraegeSeite,AuftraegeGerippe,AuftragZeile,AuftragAkte}.tsx`, `lebenslinie/auftraege/{schritt,gruppen,fragen,auftraegeWeiche}.ts`, je mit Test; `frontend/e2e/lebenslinie-auftraege.spec.ts`
- Modify: `App.tsx`, `lebenslinie/rahmen/navigation.ts` (`NEUE_MODULE`, `isNeueSeite`), `api/auftraege.ts` (`q` bei `status`), `command-palette/schnellaktionen.guard.test.ts`

**Interfaces:**
- Produces: `getSchritt(a: Auftrag): 'aufgehoben' | 'abgenommen' | 'abnahme' | 'quittung' | 'laeuft'` in dieser Reihenfolge; `isAltDringend(a, jetzt)` (Entschieden 6); `buildGruppen({ auftraege, befehle, sofortmeldungen, jetzt })`; `isAlteAuftraegeAnsicht(pfad)` für Befehl und Druck.

- [ ] **Step 1:** Tests für `getSchritt` (vollzogen ohne Quittung ist „abnahme“; in Arbeit ohne Quittung ist „quittung“; aufgehoben vor allem anderen) und `buildGruppen` (vollzogene nicht in „Abgeschlossen“; Sofortmeldung mit aufgehobenem Auftrag zählt als „Auftrag fehlt“; sofort vor dringend, dann Frist, dann älteste).
- [ ] **Step 2:** Tests für Weiche und `isNeueSeite`: Befehl- und Druckseite behalten Licht und Gerippe der alten.
- [ ] **Step 3:** Rot sehen, bauen. Der Key der offenen Liste ist der geteilte `auftraegePhase(id,'offen','alle','alle','')`. Alte Adressen abbilden (Karte, Abschnitt 5), auch `?reiter=befehle`, `?befehl=`, `?empf=`, `?nur=ueberfaellig` als „3 von 13, aufheben“.
- [ ] **Step 4:** Zustände: lädt und Fehler je Quelle getrennt, leer, ohne Netz, kein Recht, nicht gefunden, Einzelabruf eines abgeschlossenen, „Ältere laden“ mit doppelten Kennungen.
- [ ] **Step 5:** Browsertest mit Maßen, beide Hände. Commit.

### Task 2: Akte und Schritte

**Files:** Create: `lebenslinie/auftraege/{AuftragVerlauf,AuftragEmpfaenger,AuftragAngaben,AuftragBerichtigen}.tsx`, `useAuftragSchritte.ts`, je mit Test. Modify: `AuftragAkte.tsx`, `AuftragZeile.tsx`, `kommunikation/wortlaut.guard.test.ts`.

**Interfaces:**
- Produces: `useAuftragSchritte(einsatzId)` mit `quittiere(auftrag, empfaengerIds)`, `beginne`, `vollziehe(auftrag, text)`, `nimmAb`, `hebeAuf(auftrag, grund)`, `berichtige(auftrag, aenderung)`.

- [ ] **Step 1:** Test je Schritt: Fuß nach `getSchritt`; „Quittung eintragen“ und „Abnehmen“ mit einem Druck und „Zurücknehmen“; Vollzug klappt auf, das Feld hat den Fokus, der Text ist Pflicht und lässt sich aus der verknüpften Meldung übernehmen; Aufheben verlangt den Grund und nennt die Folge.
- [ ] **Step 2:** Tests zum Review Focus: Zeile hält still, Aufhebung von außen, 422 und 404, halb gelungenes Quittieren.
- [ ] **Step 3:** Bauen. Die Akte zeigt alles aus Karte 3.1 („Was die Akte sonst zeigt“), je Empfänger die Quittung, abgelehnte Helfer zuerst, Verlauf nur aus Belegtem.
- [ ] **Step 4:** Erinnerung nach eigenem Recht, Druck in jeder Phase, Verweise zu Meldung, Tagebuch und Karte. Commit.

### Task 3: Neuer Auftrag

**Files:** Create: `lebenslinie/auftraege/{NeuerAuftrag,StellenWahl}.tsx`, `neuerAuftragKern.ts`, je mit Test. Modify: `AuftraegeSeite.tsx`.

**Interfaces:**
- Produces: `StellenWahl({ wert, onWert })` für Abschnitt, Einheit, Funktion und Freitext, mehrere; `NeuerAuftrag({ meldung? })`, aus einer Sofortmeldung über deren Route.

- [ ] **Step 1:** Tests: Taste heißt „An 41-1 erteilen“ oder „An 3 Stellen erteilen“; 1 bis 50 Empfänger; Text Pflicht, höchstens 10 000; Fristchips nach Entschieden 10; Zielort, Mittel, Verbindung, Sicherheit auf Druck; „Werte behalten“ behält die Frist nicht.
- [ ] **Step 2:** Tests: `?neu=1`; Herkunft einer Sofortmeldung steht als Zeile „Aus Nr. 166“; Verlassen verwirft nicht still; Antwort verloren → neu laden, gefundenen Auftrag zeigen, sonst „ungewiss“ und Eingabe behalten.
- [ ] **Step 3:** Bauen, Vormerken nach Entschieden 13. Commit.

### Task 4: Befehle in der Liste

**Files:** Create: `lebenslinie/auftraege/{BefehlZeile,BefehlAkte}.tsx`, je mit Test. Modify: `gruppen.ts`, `AuftraegeSeite.tsx`.

- [ ] **Step 1:** Tests: nur die jüngste freigegebene Fassung ist quittierbar; Quittieren je Empfänger mit „Zurücknehmen“; Entwurf führt zur Vollseite; ohne Netz fehlt der Volltext und das steht da; Befehl entwerfen über „Mehr“ mit Schema und Titel.
- [ ] **Step 2:** Bauen. Suche trifft beide Quellen; der Rückweg der Vollseiten führt zur Akte. Commit.

### Task 5: Rechneransicht

- [ ] **Step 1:** Tests: ab breiter Fläche zeigt die Zeile vier Spalten; fehlt ein Schritt, sitzt seine Taste in der Spalte; bei offener Akte fällt sie auf den Satz zurück.
- [ ] **Step 2:** Bauen mit `auftragVerlaufKern.ts`. Commit.

### Task 6: Nachweise

- [ ] **Step 1:** e2e: erteilen, quittieren, vollziehen, abnehmen; zwei Fenster gleichzeitig; Zurück, Neuladen, Link; Handy, Tablet, Rechner, beide Hände, quer.
- [ ] **Step 2:** Bestehende Browsertests umstellen (Karte, Abschnitt 6); `lebenslinie-rahmen.spec.ts` braucht eine andere alte Seite als Beispiel. Grenze 300 px nicht heben.
- [ ] **Step 3:** In der App ansehen (Skill `verify`): hell und dunkel, alle Größen, Handschuh, quer. Griffe je Aufgabe gegen die Tabelle in Abschnitt 3.4 der Karte.
- [ ] **Step 4:** Regeln in `lebenslinie/AGENTS.md`, Anwenderdoku nach Mitänderungsregel, Bilder vorher und nachher. Aufgaben in Zunder: „ohne Frist“ trotz Vorgabe, Name des Handelnden.
- [ ] **Step 5:** `./scripts/check-all.sh --geaendert --ohne-e2e`, ein Review durch einen Agenten, PR gegen `alpha` mit Label `voll`.
