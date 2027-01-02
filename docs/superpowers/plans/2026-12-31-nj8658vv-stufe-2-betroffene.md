# Mobile Oberfläche, Stufe 2: Betroffene, Aufnahme und Akte

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Betroffene lassen sich im neuen Rahmen am Handy finden, sichten und erfassen, ohne für jeden Blick die protokollierte Akte zu öffnen.

**Architecture:** Drei PRs auf einer Weiche. PR 1: Liste mit Seitenblick und Sichtung (`lebenslinie/betroffene/BetroffeneSeite.tsx` aus `Seite`, `Akte`, `GehalteneZeilen`). PR 2: Aufnahme im Platz des Seitenblicks. PR 3: Akte an ihrer eigenen Route. Karte, Transport (Anmeldung), Vermisstenabgleich und alle Ausgaben bleiben die heutigen Seiten, erreichbar über „Mehr“. Kein Backend.

**Tech Stack:** React, TanStack Query, CSS des Ordners `lebenslinie/`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-nj8658vv-mobile-oberflaeche-design.md` (Weg), `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md` (Regeln), `docs/design/2026-12-23-neues-design-system/ansichten/07-betroffene.md` Abschnitte 1 bis 5 (Fachliches), `proto/a-kern.js` und `proto/teile.js` (Gestalt; Ausnahmen in „Entschieden“ 12).

**Antworten von Ruben (LLH-2747, 31.12.2026):** CSV der Betroffenen bleibt mit Leserecht. Adresse, Melder und Notiz stehen nur in der Akte.

**Baut auf:** dem Branch der Aufträge; `GehalteneZeilen`, `ListenAnker`, `ListenStand`, `useRuhigeAnsage` und `zielen` liegen dort in `lebenslinie/liste/`. Der PR geht erst nach ihm auf.

## Global Constraints

- Nur `frontend/`, dazu Doku. Alte Seiten, Masken und `personen/*` bleiben unberührt: Gerätehülle, Palette und UHS-Grundriss nutzen sie mit. Kerne ohne Oberfläche sind frei zu nutzen.
- **Der Seitenblick lädt nie das Detail.** Kein `ladePerson`, kein Vorabruf, kein Live-Abo darauf, auch nicht nach 409 und nicht nach dem Speichern. Eine Akte öffnen schreibt genau eine Protokollzeile.
- Namen nie im ETB, nie auf der Zeitlinie, nie in einer Adresse und nie im Titel des Browser-Tabs; dort nur die R-Nummer.
- Sichtungsfarben fest, in jedem Licht gleich, immer mit Ziffer und Wort. SK-Farbe nie als bloße Fläche. Reihenfolge `SK_REIHE`.
- Keine farbige Kante, keine Großbuchstaben-Etiketten, kein Kasten im Kasten, kein Mittelpunkt, keine Riesenzahl. Trenner ist das Komma.
- Unbekannt ist „—“, auf der Platte Fehlendes „nicht geladen“, Geschwärztes „geschwärzt“. Nie eine Null für „unbekannt“.
- Erster Eintrag bei 390 × 844 und 360 × 800 höchstens bei 300 px, ohne Alarm. Kein Seitwärtsrollen bei 360 px, auch nicht in der Sichtungsleiste. Ziele 48 px, mit Handschuh 72 px, auch 844 × 390.
- Keine Aufgabe braucht mehr Griffe als heute, Ausnahmen nur aus „Entschieden“. Maß ist Abschnitt 5 der Bestandskarte, hier wiederholt in Task 3, 5 und 8.
- Entwürfe nur im Arbeitsspeicher, je Person. Jede Mutation trägt `einsatzId` und Personenkennung.
- Geladene Listen nie mit `setQueryData` ändern (`api/replaceDaten.ts`).

## Entschieden

1. **Ein Tipp auf die Zeile öffnet den Seitenblick** (`?blick=<id>`), ohne Protokoll. `?person=` und alle alten Links öffnen weiter die Akte. Die Akte kostet aus der Liste damit zwei Griffe statt einem; was heute höchstens drei Griffe braucht, steht im Seitenblick selbst.
2. **Der Seitenblick zeigt** Sichtung mit Zeit, Name, Nummern, Alter, Geschlecht, Zustand, Ort, Verbleib, Transportziel, Anlass, Kontamination. Adresse, Melder und Notiz nennt er nicht einmal als Klappe; dort steht „Adresse, Melder, Verlauf und Maßnahmen in der Akte“.
3. **Sichten:** Die sechs Flächen stehen im Seitenblick sofort da, zwei Griffe nach dem Öffnen: Fläche, dann „R-009 auf SK I sichten“. Keine vorgewählt, Fokus nie auf SK I, Fläche und Taste nie an derselben Stelle. Kein Weg zurück außer einer neuen Sichtung; das steht unter der Taste.
4. **„tot“** zeigt darunter das Häkchen „Status auch auf verstorben setzen“, nicht angehakt. Zwei Aufrufe nacheinander; scheitert der zweite, steht beides da. Ohne Netz ist das Häkchen gesperrt.
5. **Hat inzwischen jemand anderes gesichtet,** steht „inzwischen SK II, 1901“ über der Wahl. Wer es war, sagt der Server nicht; das wird nicht behauptet.
6. **Die Sichtungsleiste** zählt nur Angetroffene. Ohne Sichtung heißt „nicht gesichtet“ und steht links. „offen“ gehört allein dem Verbleib. Am Handy bricht sie um; passt sie nicht in 300 px, stehen dort nur „nicht gesichtet“, SK I, SK II und „weitere“.
7. **Gliedern** (ohne, nach Sichtung, nach Ort) merkt sich das Gerät, Filter und Suche nie.
8. **Schnitt:** `?ansicht=karte|anmeldung|raster`, Drucke, CSV, PASS und Listenzugriffe bleiben die alten Seiten. `isAlteBetroffeneAnsicht(pfad)` nimmt sie aus `isNeueSeite` aus, bis sie umgebaut sind; bis PR 2 bzw. PR 3 auch `/aufnahme` und die Akte. `raster` führt auf die Gliederung nach Sichtung.
9. **Eine Haupttaste** im Stab: „Person erfassen“. Die Aufnahme bleibt nach „Erfassen“ offen, wie bei Meldungen; „zurück“ zur Liste ist ein Griff mehr. Am Gerät bleibt die alte Maske.
10. **„Stehen lassen“** gilt nur für Fundort und Aufenthalt, ist sichtbar benannt und liegt nur im Arbeitsspeicher.
11. **Kurzeingabe** bleibt als oberste Zeile der Aufnahme, nur mit Maus und Tastatur, mit allen Kürzeln aus `personen/personBefehl.ts`.
12. **Nicht vom Prototyp übernehmen:** Namen im Tagebuch, fehlendes „unverletzt“, vertauschte Reihe.
13. **Nächster Schritt in der Akte** folgt nur aus fehlenden Angaben, nie als Rat, nach der Tabelle in `07-betroffene.md` Abschnitt 5. Die Zeile „Abgleich zu R-004“ führt auf die alte Akte-Ansicht des Abgleichs.
14. **Vermisste und Abgleich, Transportliste, Ausgeben, Palettenvorschau, UHS-Schublade:** nicht hier; je eine Aufgabe in Zunder.

## Review Focus

- Öffnen, Blättern, Sichten und ein Konflikt im Seitenblick schreiben keine Zeile ins Zugriffsprotokoll (Task 2, im Browser gegen das echte Backend gezählt).
- Person wechselt im selben Bauteil: Kein Fehler, keine halbe Notiz und keine gewählte Sichtung steht danach an der falschen Person (Task 2 und 7).
- Nach dem Sichten rutscht die Person in eine andere Gruppe: Der nächste Tipp trifft nicht die nachrückende (Task 2).
- Doppeltipp oder verlorene Antwort bei „Erfassen“ legt keine zweite Person an; „Weitere Angaben“ sendet nichts ungesehen mit (Task 5).
- Neustart ohne Netz: gekürzte Liste sagt „nicht geladen“, nie „keine Angabe“; Transport bleibt gesperrt, sonst löscht der volle Stand Fachrichtung und PZC (Task 3 und 8).

---

## PR 1: Liste, Seitenblick, Sichten

### Task 1: Liste und Weiche

**Files:**
- Create: `frontend/src/pages/BetroffeneWeiche.tsx`; `frontend/src/lebenslinie/bausteine/Sichtung.tsx` mit `.css` und Test; `frontend/src/lebenslinie/betroffene/{BetroffeneSeite,BetroffeneGerippe,PersonZeile,Sichtungsleiste}.tsx`, `lebenslinie/betroffene/{gruppen,fragen,betroffeneWeiche}.ts`, je mit Test; `frontend/e2e/lebenslinie-betroffene.spec.ts`
- Modify: `App.tsx` (nur Stab-Routen, nie `:464` und `:482`), `lebenslinie/rahmen/navigation.ts`, `lebenslinie/grenze.guard.test.ts` (`FACHORDNER` um `personen/`), `lebenslinie/kontrast.test.ts`

**Interfaces:**
- Produces: `Sichtung({ kategorie })` (Marke mit Ziffer und Wort); `getSichtungszahlen(personen)` mit `nichtGesichtet` nur aus Angetroffenen; `buildGruppen(personen, gliederung)`; `isAlteBetroffeneAnsicht(pfad, suche)`.

- [x] **Step 1:** Tests für `getSichtungszahlen` (Vermisste, Stornierte und Abgemeldete zählen nicht als „nicht gesichtet“; unbekannte Kategorie steht als eigenes Wort da, nicht als „nicht gesichtet“) und `buildGruppen` (nicht gesichtet zuerst, dann `SK_REIHE`; innen älteste Sichtung zuerst).
- [x] **Step 2:** Tests für Weiche und `isNeueSeite`: Druck, Karte, Anmeldung, Aufnahme und Akte behalten Licht und Gerippe der alten; Geräteroute unverändert.
- [x] **Step 3:** Rot sehen, bauen. Zeile: Marke, Name (sonst „Unbekannt“), Nummer mit Alter und Geschlecht, Zustand zweizeilig, Ort, „Verbleib offen“. UHS-Namen aus deren Liste, ohne deren Recht nur „Hilfsstelle“. Suche über Nummern, Name, Fundort, nie in der Adresse.
- [x] **Step 4:** Alte Filter in der Adresse abbilden (`filter=`, `luecken=`, `abgeschlossen=`) als „4 von 12: Verbleib offen, aufheben“; „3 Abgeschlossene nicht gezeigt“ am Listenende.
- [x] **Step 5:** Zustände: lädt, Fehler, leer mit „Person erfassen“ und „Vermisst melden“, ohne Treffer, ohne Netz mit vorgemerkten Personen, kein Recht, geschwärzt, 1000 Personen. Browsertest mit Maßen, beide Hände. Commit.

### Task 2: Seitenblick und Sichten

**Files:** Create: `lebenslinie/betroffene/{Seitenblick,Sichten}.tsx`, `usePersonSchritte.ts`, je mit Test. Modify: `BetroffeneSeite.tsx`; `routing/deeplinks.ts` (`blick`).

**Interfaces:**
- Produces: `Sichten({ person, onFertig })`; `usePersonSchritte(einsatzId)` mit `sichte(person, kategorie, { grund, istVerstorben })`, erweitert in Task 3.

- [x] **Step 1:** Tests: nichts vorgewählt, Fokus auf der Gruppe; Taste nennt Nummer und Kategorie; zweiter Druck in der Riegelzeit wirkt nicht; „tot“ mit und ohne Häkchen, zweiter Aufruf scheitert; fremde Sichtung während der Wahl; 422 (abgemeldet) und 409 (storniert) behalten die Wahl und sperren die Taste mit Grund; ohne Netz „vormerken“.
- [x] **Step 2:** Test: Kein Abruf von `/persons/{pid}` beim Öffnen, Blättern, Sichten und nach 409.
- [x] **Step 3:** Rot sehen, bauen. Wechsel der Person setzt Wahl und Gründe zurück, ein begonnener Text bleibt an seiner Person und wird an der Zeile genannt. Nach dem Sichten hält die Liste still wie bei Meldungen.
- [x] **Step 4:** Tasten 1 bis 4, T, U nur bei offenem Seitenblick und außerhalb von Feldern; Pfeile blättern, Eingabetaste öffnet die Akte.
- [x] **Step 5:** Browsertest gegen das echte Backend: Zeilen im Zugriffsprotokoll zählen (Seitenblick 0, Sichten 0, Akte 1). Commit.

### Task 3: Handlungen im Seitenblick

**Files:** Create: `lebenslinie/betroffene/{BlickAngabe,BlickVerbleib,BlickHilfsstelle}.tsx`, je mit Test. Modify: `usePersonSchritte.ts`, `Seitenblick.tsx`.

Griffe heute, ab der Liste (nicht mehr): Zustand 4, Notiz 3, Übergabe quittieren 3, Verbleib ohne Ziel 5, In Hilfsstelle aufnehmen 5, Austragen 2, Maßnahme 4, Verletzung 4, Transportpriorität 4, Zielklinik 5.

- [x] **Step 1:** Tests je Handlung: Zustand am Wort mit altem Wert, 409 zeigt beide Werte aus der Liste; Verbleib mit Art als Flächen, danach nur die Felder dieser Art; Übergabe nur bei laufendem Eigentransport; Aufnehmen, Verlegen und Austragen nach beiden Rechten, Austragen mit „Rückgängig“; Notiz; Vermisste ohne diese Handlungen.
- [x] **Step 2:** Bauen. Höchstens zwei Tasten im Fuß, Rest unter „Mehr“; Austragen und Notiz nicht unter „Mehr“. „Auf Lagekarte verorten“ als Taste beim Verbleib (unter „Mehr“ wäre es ein Griff mehr als heute), „Abgleich vorschlagen“ (vorhandener Dialog) unter „Mehr“, „Akte öffnen“ immer sichtbar mit „wird protokolliert“. „Maßnahme“, „Verletzung“ und „Transport“ stehen als sichtbare Verweise da und öffnen die Akte mit genau diesem Vorgang (`?vorgang=`), so bleibt es bei vier Griffen. Bis PR 3 öffnen sie die alte Akte und kosten dort einen Griff mehr; das steht im PR.
- [x] **Step 3:** Ohne Netz: vormerkbar nur `PERSON_EINTRAG_ARTEN`, alles andere gesperrt mit Grund. Unter jeder Taste steht, ob ein Tagebuchsatz entsteht. Commit.

### Task 4: Nachweise PR 1

- [x] **Step 1:** Bestehende Browsertests umstellen (Bestandskarte, Abschnitt 8); Grenze 300 px nicht heben.
- [x] **Step 2:** In der App ansehen: hell und dunkel, alle Größen, Handschuh, quer. Griffe zählen. Regeln in `lebenslinie/AGENTS.md`, Anwenderdoku, Bilder vorher und nachher.
- [x] **Step 3:** `./scripts/check-all.sh --geaendert --ohne-e2e`, Review durch einen Agenten (Anlass: Datenschutz), PR gegen `alpha` mit `voll`.

## PR 2: Aufnahme

### Task 5: Person erfassen

**Files:** Create: `lebenslinie/betroffene/{Aufnahme,AufnahmeFelder,Kurzeingabe}.tsx`, `aufnahmeKern.ts`, je mit Test. Modify: `BetroffeneSeite.tsx` (`?neu=1`, `?erfassen=angetroffen|vermisst|entlassen`), `betroffeneWeiche.ts`.

Griffe heute: mit Sichtung erfassen 3, nächste 2, Vermisst melden 4, Versorgt und entlassen 4.

**Interfaces:**
- Consumes: Flächen aus `Sichten`. Produces: `buildAufnahme(werte, fall): AufnahmeBody`; `Aufnahme({ uhsId?, meldung? })`.

- [ ] **Step 1:** Tests für `buildAufnahme` je Fall (Angetroffen ohne Pflicht, Vermisst mit einer Angabe und ohne Sichtung, Entlassen mit Anlass) und dafür, dass die Klappe „Weitere Angaben“ im Titel nennt, was sie sendet.
- [ ] **Step 2:** Tests: „Erfassen“ leert, bleibt offen, zeigt „R-013 erfasst, 1903“ mit „Öffnen“; Fokus danach auf der Sichtungsgruppe; Doppeltipp und verlorene Antwort mit derselben `client_id`; Einsatzwechsel während des Sendens; Stehenlassen nur für Fundort und Aufenthalt; Eingabetaste im Fundort sendet nicht; `?uhs=` und der Rückweg nach „Hilfsstelle anlegen“.
- [ ] **Step 3:** Bauen. Geschlecht als Flächen, Alter mit Zifferntastatur, Name und Zustand sichtbar. SK I nennt die Folge „Hinweis an alle, die Betroffene lesen“, Vermisst den Alarm.
- [ ] **Step 4:** „Passt zu R-004, vermisst“ aus der geladenen Liste, nur als Hinweis. Verlassen verwirft nicht still. Ohne Netz „Vormerken“, „Nummer folgt“. Commit.

### Task 6: Nachweise PR 2

- [ ] **Step 1:** Wie Task 4, dazu 390 × 500 (offene Tastatur) und zehn Personen hintereinander im Browser: zehn Nummern, keine doppelt, kein Wert der vorigen.

## PR 3: Akte

### Task 7: Kopf, nächster Schritt, Verlauf

**Files:** Create: `lebenslinie/betroffene/akte/{PersonAkte,AkteKopf,PersonVerlauf}.tsx`, `naechsterSchritt.ts`, je mit Test; `pages/PersonAkteWeiche.tsx`. Modify: `App.tsx`, `betroffeneWeiche.ts`.

**Interfaces:**
- Produces: `getNaechsterSchritt(person, recht)` nach der Tabelle des Entwurfs; `useAkte(einsatzId, personId)` mit genau einem Abruf je Öffnen und dem Stand ohne Protokoll.

- [ ] **Step 1:** Tabellentest für `getNaechsterSchritt`; Test, dass Fokus, Wiederverbinden und zweiter Versuch nicht nachladen und „Neu laden“ sagt, dass es protokolliert wird.
- [ ] **Step 2:** Tests: Personenwechsel an derselben Route; storniert oder geändert während offen; kein Recht zeigt nur Nummer und Grund; ohne Netz nach Neustart Kopf aus der Liste.
- [ ] **Step 3:** Bauen. Kopf bleibt stehen, Titel und Adresse nur mit Nummer, Verlauf die letzten zehn, „alle 34 zeigen“. Rückweg führt an dieselbe Stelle der Liste. Commit.

### Task 8: Vorgänge und Angaben

**Files:** Create: `lebenslinie/betroffene/akte/{Transport,Massnahme,Verletzung,Angaben,AkteTeile}.tsx`, je mit Test. Modify: `usePersonSchritte.ts`.

Griffe heute: Maßnahme 4, Verletzung 4, Transportpriorität 4, Status verstorben 4, Stornieren 4.

- [ ] **Step 1:** Tests: Transport sendet `erwartet` (LLH-2744), 409 zeigt beide Werte; ohne Netz nur bei vollem Stand vormerkbar; Maßnahme und Verletzung mit Aufheben, 409 beim zweiten Aufheben; Personendaten feldweise mit altem Wert.
- [ ] **Step 2:** Tests: verstorben und Stornieren mit zweiter Handlung, Nummer und Name; „tot“ ohne Status verstorben wird genannt.
- [ ] **Step 3:** Bauen. Immer nur ein Vorgang offen; leere Angaben in einer Zeile, jedes Wort tippbar. Dateien nur mit Name, Art, Größe, nie als Bild. Bezüge, Zugriffe und Anhänge laden erst beim Aufklappen. Verletzung am Körperschema auch als Liste. Commit.

### Task 9: Nachweise PR 3

- [ ] **Step 1:** Wie Task 4. Dazu im Browser: jede Handlung der Akte und ihre Zahl der Protokollzeilen gegen die alte Akte, nie mehr als heute.
- [ ] **Step 2:** Aufgaben in Zunder: Vermisste und Abgleich, Transportliste, Ausgeben, Palettenvorschau und UHS-Schublade auf Listendaten, „wer hat gesichtet“, doppelte Abgleichvorschläge.
