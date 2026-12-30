# Mobile Oberfläche, Stufe 2: „Eintragen“ und Tagebuch

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine Stelle zum Eintragen auf jeder Seite, die alles kann, was heute nur die Tagebuchseite kann; danach das Tagebuch als lesbarer Strom ohne eigene Erfassung.

**Architecture:** Zwei PRs. PR A baut `Schreibzeile` und `useSchreibzeile` aus; Entwurf, Prüfung und Sendeweg bleiben die vorhandenen. PR B baut `lebenslinie/etb/EtbSeite.tsx` auf einem Baustein `Strom` und schaltet „Eintragen“ dort frei. Kein Backend.

**Tech Stack:** React, TanStack Query, CSS des Ordners `lebenslinie/`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-nj8658vv-mobile-oberflaeche-design.md` (Weg), `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md` (Regeln), `docs/design/2026-12-23-neues-design-system/ansichten/02-etb.md` und `15-rahmen.md` (Umfang), `regeln/e-erfassung-und-rest.md:146-206` (Schicksal jeder Regel), `proto/a-kern.js:36-48` (Gestalt).

**Baut auf:** PR A nur auf Stufe 1. PR B auf dem Meldungen-PR (`Zeilen`, Gerippe je Modul).

## Global Constraints

- Nur `frontend/`, dazu Doku. Kein Backend. `EtbPage`, `Schnellerfassung` und die Druckseite bleiben unverändert; sie tragen den alten Rahmen.
- Es ist immer nur eine Erfassung montiert. Entwurfs-id ist `client_id`; je Person und Einsatz gibt es einen aktiven Entwurf.
- Ein Entwurf geht nie verloren: 409 bekommt eine neue id, 401 löscht nichts, eine Ablehnung behält den Text, `null` von `erfassen` heißt vorgemerkt oder beantragt.
- Der Wortlaut bleibt Zeichen für Zeichen. Die eigene Stelle wird erst beim Senden eingesetzt und nie in den Entwurf geschrieben. „Meldungseingang“ hat drei Werte: an, aus, Vorgabe.
- Nichts wird umsortiert: Nummer und Zeit-Ordnung kommen vom Server. Jede Zahl zählt der Server mit dem Filter der Liste; ohne Zählung keine Zahl.
- Mit Finger sendet die Eingabetaste nie. Kein langer Druck im Tagebuch.
- Keine farbige Kante, keine Großbuchstaben-Etiketten, kein Kasten im Kasten, kein Mittelpunkt. Art als Wort, Anordnung und Entscheidung halbfett.
- Ziele 48 px, mit Handschuh 72 px, auch 844 × 390. Kein Seitwärtsrollen bei 360 px. Erster Eintrag höchstens bei 300 px, ohne Alarm.
- Keine Aufgabe braucht mehr Griffe als heute, Ausnahmen nur aus „Entschieden“. Wer von einer anderen Seite einträgt, braucht für den einfachen Eintrag weiter 3.
- Jede Mutation trägt ihren `einsatzId`. Zeit nur mit der Serveruhr. Wächter wie beim Meldungen-Plan.

## Entschieden

1. **Eine Erfassung**, die im Rahmen. Sie wird zuerst ausgebaut, weil sie auf allen Seiten nützt und allein prüfbar ist.
2. **Seltenes steht unter „Dazu“** (Regel S39): Meldeweg, Datei, Veranlassung, Meldungseingang, Textbaustein. Was gesetzt ist, steht offen da und lässt sich dort ändern. Datei kostet damit einen Griff mehr als auf der alten Tagebuchseite, dafür geht sie nun überall.
3. **Berichtigen** übernimmt Von, An, Weg und den Wortlaut; ohne Änderung ist es nicht sendbar und sagt warum. So steht es im freigegebenen Entwurf. Die Berichtigung hat einen eigenen Entwurf und überschreibt den begonnenen Eintrag nie.
4. **Kein „Zurücknehmen“** im Tagebuch. Die Quittung eines Eintrags bietet „Berichtigen“.
5. **Meldungen** erfasst „Eintragen“ wie heute nur einfach (Schalter „Meldungseingang“). Dringlichkeit, Art und Empfänger brauchen den Server und werden eine Aufgabe.
6. **Beiseitelegen statt Reiter:** Schließen behält den Entwurf, „Neuer Eintrag“ legt ihn beiseite, „1 beiseite“ führt zurück.
7. **Der Eintrag geht an seiner Stelle auf**, keine Akte im Platz: Strom und „Eintragen“ bleiben stehen.
8. **Erinnerung am Ort** mit festen Fristen. Auftrag vorerst im heutigen Fenster, bis die Aufträge umgebaut sind.
9. **Eine Art zugleich** im Filter, weil der Server nur eine nimmt.
10. **Gelesen von Hand:** Linie „Neu seit 2134“ mit einer Taste. Von selbst weiterrücken hieße gelesen, obwohl nur gerollt wurde.
11. **Ordnung nach Nummer oder Zeit** bleibt je Gerät, am Handy unter „Filter“.
12. **Abgelehntes verwerfen** fragt nach (ein Griff mehr, der Text ist danach weg).
13. **Nicht dabei:** Übergabe, Zahlen je Tag, Zeitlinie als Regler, „Antworten“, Wortvergleich, neue Druckseite; „Sofort“, Empfang und Erinnerung am Eintrag (Server).

## Review Focus

- Wer eine Berichtigung beginnt, während ein Eintrag halb getippt ist, findet beide danach wieder (Task 3).
- Datei gewählt, Netz weg: Der Eintrag darf nicht ohne die Datei hinausgehen, ohne dass es dasteht (Task 2).
- Wer oben liest, dem springt durch neue Einträge nichts weg; ein aufgeklappter Eintrag bleibt stehen (Task 5).
- Zurück aus einem Auftrag landet auf derselben Zeile, auch gefiltert und in Zeit-Ordnung (Task 6).
- Mitarbeit sieht keine Tasten, die der Server ablehnt (Task 1, Task 6).

---

## PR A: „Eintragen“

### Task 1: „Dazu“ mit Meldeweg, Veranlassung und Meldungseingang

**Files:**

- Create: `frontend/src/lebenslinie/rahmen/SchreibDazu.tsx` mit Test
- Modify: `lebenslinie/rahmen/{Schreibzeile.tsx,useSchreibzeile.ts,schreibzeileKern.ts,Rahmen.css}` und ihre Tests

**Interfaces:**

- Produces: `useSchreibzeile` liefert zusätzlich `dazu: { meldeweg, veranlassung, eingang: { isMoeglich, isAn, isVorgabe } }`, `changeMeldeweg(weg | undefined)`, `changeVeranlassung(text)`, `changeEingang(isAn)`; `getGesetztes(werte): DazuFeld[]` mit `DazuFeld = 'meldeweg' | 'veranlassung' | 'eingang' | 'dateien'`; `SchreibDazu({ zeile, form })`.
- Consumes: `auchInMeldungseingang`, `meldungseingangVorgabe` (`etb/standardRufname.ts`), `isEingangMoeglich` (`etb/eintragPruefung.ts`).

- [ ] **Step 1:** Tests in `useSchreibzeile.test.tsx`: gewählter Meldeweg, Veranlassung (höchstens 500 Zeichen) und „Meldungseingang aus“ stehen im gesendeten Eintrag; ohne Anfassen wird die Vorgabe gesendet wie bisher; nach dem Senden steht der Meldungseingang wieder auf Vorgabe; Wechsel der Art ändert die Vorgabe, nicht die eigene Wahl.
- [ ] **Step 2:** Tests in `Schreibzeile.test.tsx`: „Dazu“ klappt auf, gesetzte Felder stehen auch zugeklappt offen da; „Eingang“ fehlt, wo `isEingangMoeglich` falsch ist; Mitarbeit bekommt nur Meldung und Lage.
- [ ] **Step 3:** Rot sehen, bauen. Am Handy im Blatt unter dem Text, am Rechner in der Zeile als eine Taste, die eine Reihe darüber öffnet. `describeWeitere` entfällt, soweit die Felder jetzt selbst dastehen.
- [ ] **Step 4:** Im Browser ansehen: 390 × 844, 360 × 800, 844 × 390, 1440 × 900, beide Hände. Die Sendetaste bleibt mit aufgeklapptem „Dazu“ sichtbar. Commit.

### Task 2: Dateien, Textbausteine, Vorschläge, eigene Stelle

**Files:**

- Create: `lebenslinie/rahmen/{SchreibDateien,SchreibStelle,SchreibBausteine}.tsx`, je mit Test
- Modify: `useSchreibzeile.ts`, `SchreibDazu.tsx`, `Schreibzeile.tsx`

**Interfaces:**

- Produces: `zeile.dateien: { liste, isErlaubt, grund: string | null, add(dateien), remove(index) }` über `EntwurfsDateienContext`; `zeile.stelle: { wert, change(wert) }` über `useStandardRufname`.

- [ ] **Step 1:** Tests: höchstens 10 Dateien, je höchstens 25 MiB, sonst Grund an der Stelle; ohne Netz und am Spiegel gesperrt mit Grund; Dateien gewählt und Netz weg → Senden hält an und sagt es, der Eintrag geht nicht ohne sie; Hochladen scheitert → Entwurf und Dateien bleiben.
- [ ] **Step 2:** Tests: Vorschläge für Von und An aus denselben Quellen wie auf der alten Seite (`stammdaten/vorschlagsquellen.ts`); eigene Stelle setzen und ändern im Blatt; ohne Stelle werden beide Felder gefragt; Textbaustein einsetzen, seine Lücken lassen sich nacheinander füllen; `/` und `@` tun dasselbe wie auf der alten Seite.
- [ ] **Step 3:** Bauen, Kerne aus `etb/` ohne deren Oberfläche nutzen; was in `Schnellerfassung.tsx` steckt und gebraucht wird, als `.ts` herauslösen, ohne ihr Verhalten zu ändern (eigener `refactor`-Commit, ihre Tests bleiben unverändert grün). Commit.

### Task 3: Beiseitelegen und Berichtigen

**Files:**

- Modify: `etb/entwuerfe/{entwurfModell,entwurfStore,useEtbEntwuerfe}.ts`, `useSchreibzeile.ts`, `Schreibzeile.tsx`; Create: `lebenslinie/rahmen/eintragenKontext.ts` mit Test

**Interfaces:**

- Produces: `useEintragen(): { open(vorgabe?: { berichtigt: EtbEintrag }): void } | null`, vom Rahmen gestellt, `null` wo niemand eintragen darf. Darüber öffnen Seiten das Blatt (`?neu=1`, „Berichtigen“).
- Produces: ein Entwurf kann eine Berichtigung sein (`berichtigt: { id, laufende_nummer } | null`); alte gespeicherte Entwürfe ohne das Feld lesen sich als `null`.

- [ ] **Step 1:** Tests am Speicher: alter Bestand ohne Feld; Berichtigung neben begonnenem Eintrag, beide überleben Neuladen; die alte `Schnellerfassung` zeigt eine Berichtigung aus dem Speicher nicht als gewöhnlichen Eintrag und sendet sie nicht als solchen.
- [ ] **Step 2:** Tests an der Zeile: „Berichtigt Nr. 184“ steht im Kopf; Von, An, Weg und Wortlaut übernommen; unverändert nicht sendbar mit Grund; gesendet als `typ: berichtigung` mit Bezug; Abbrechen führt zum begonnenen Eintrag zurück; Mitarbeit nur Eigenes und nicht in der Lage.
- [ ] **Step 3:** Tests: „Neuer Eintrag“ legt beiseite, „1 beiseite“ nennt die Zahl und führt zurück; Verwerfen eines beiseitegelegten fragt nach. Die Quittung eines Eintrags bietet „Berichtigen“.
- [ ] **Step 4:** Bauen. Commit.

### Task 4: Nachweise für „Eintragen“

- [ ] **Step 1:** e2e in `lebenslinie-schreibzeile.spec.ts`: Eintrag mit Weg, Datei und Veranlassung am Handy; Berichtigen neben begonnenem Eintrag; ohne Netz vormerken; Tastatur am Rechner (Tab in der Folge Zeit, Art, Von, An, Weg, Text).
- [ ] **Step 2:** Griffe zählen: einfacher Eintrag weiter 3. In der App ansehen (Skill `verify`), hell und dunkel, alle Größen, Handschuh, quer.
- [ ] **Step 3:** Regeln in `lebenslinie/AGENTS.md`, Anwenderdoku nach Mitänderungsregel, Bilder vorher und nachher.
- [ ] **Step 4:** `./scripts/check-all.sh --geaendert --ohne-e2e`, Review durch einen Agenten (Anlass: Schreiben ohne Netz), PR gegen `alpha` mit Label `voll`.

---

## PR B: Tagebuch

### Task 5: Baustein `Strom`

**Files:** Create: `lebenslinie/bausteine/Strom.tsx`, `Strom.css`, Test. Modify: `bausteine/index.ts`.

**Interfaces:**

- Produces: `Strom<T>({ eintraege, keyVon, kopfVon, zeile, isOffen, onOeffnen, vorgemerkt, ungelesenAb, onAeltere, onNeuere })`: älteste oben, Start am Ende, Mitlaufen nur am Ende, Nachladen oben ohne Sprung, sonst „3 neue zeigen“.
- Consumes: `components/useFunkprotokollLauf.ts`, `fensterBeideRichtungen.ts`, `listenFenster.ts`.

- [ ] **Step 1:** Tests: eigener Eintrag erscheint sofort (`client_id`), fremder wartet, wenn hochgerollt, wenn der Fokus in einer Zeile steht oder ein Eintrag offen ist; Pfeiltasten; Zurück hält die Zeile.
- [ ] **Step 2:** Bauen; der Lauf misst die feste Fläche unten samt Blatt. Browsertest für den Rollstand. Commit.

### Task 6: Tagebuchseite

**Files:** Create: `pages/EtbWeiche.tsx`, `lebenslinie/etb/{EtbSeite,EtbGerippe,EtbZeile,EtbEintragOffen,EtbErinnerung}.tsx`, je mit Test; `frontend/e2e/lebenslinie-etb.spec.ts`. Modify: `App.tsx`, `rahmen/navigation.ts` (Ausnahme für `/etb/druck`), `rahmen/Rahmen.tsx` (`hasEintragen` auf der neuen Seite wahr, auf der alten falsch).

- [ ] **Step 1:** Tests Zeile: Zeit, Nummer, Art, Von und An nie abgeschnitten, darunter der Text; Vorgemerktes ohne Nummer unten; Systemeinträge ab drei gebündelt; Tageskopf; „berichtigt durch Nr. 190“.
- [ ] **Step 2:** Tests offener Eintrag: Verfasser, Zeit des Eintragens, Weg, Dateien, alle Verweise aus `vermerke.ts`; Berichtigen, Erinnerung, Auftrag nach Recht; abgelehnt: erneut senden, nur protokollieren, verwerfen mit Rückfrage.
- [ ] **Step 3:** Tests Seite: alle Adressen aus `etbPfad` und `etbFilterPfad` samt `?eintrag=` außerhalb des Filters und `?neu=1`; Suche, Filter, Ordnung, Lesemarke; Nachtrag-Hinweis; leer, lädt, Fehler über dem Strom, ohne Netz nie „Noch keine Einträge“, kein Recht, abgeschlossen.
- [ ] **Step 4:** Bauen, Weiche. Commit.

### Task 7: Nachweise Tagebuch

- [ ] **Step 1:** Bestehende Browsertests umstellen (Karte, Abschnitt 7); `/etb` als Beispiel einer alten Seite durch eine andere ersetzen. Schwelle 300 px nicht heben.
- [ ] **Step 2:** e2e: eintragen auf der Seite, zwei Fenster, ohne Netz, Rollstand, Sprung von außen, Druck; Handy, Tablet, Rechner, beide Hände, quer. Am Führungswagen mindestens 14 Einträge im Bild, am Tablet mit Handschuh sechs; verfehlt es das, im PR nennen.
- [ ] **Step 3:** In der App ansehen, Bilder vorher und nachher, Griffe gegen die Tabelle der Karte, Regeln und Anwenderdoku.
- [ ] **Step 4:** Gate, Review durch einen Agenten, PR gegen `alpha` mit Label `voll`.
