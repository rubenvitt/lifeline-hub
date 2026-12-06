# Sprung auf eine Zeile hinter gemerktem Filter: Personal und Material, Regel und Wächter

Zunder: https://zunder.rubeen.dev/#/aufgabe/hrkawbb4984s0whoc4qzdlst (LLH-2502)
Vorgänger: LLH-2473 (Fahrzeugliste)

## Absicht

Ein Sprung auf eine bestimmte Zeile (`?personal=<id>` aus Lagekarte, Schaden und Kräfteübersicht,
`?material=<id>` aus der Nachforderung) soll immer die Zielzeile zeigen oder sagen, warum sie fehlt,
und einen Ausweg bieten. Heute stellt das Listen-Gedächtnis beim Öffnen den gemerkten Filter der
Sitzung her; schließt er das Ziel aus, wird nichts hervorgehoben, und niemand sagt, warum. Für
Fahrzeuge ist das mit LLH-2473 gelöst. Hier werden die beiden übrigen Listen nachgezogen, und das
Muster wird Regel mit Wächter, damit eine künftige Liste nicht in dieselbe Lücke fällt
(Entscheidung des Menschen, 06.12.2026: „Regel + Wächter“).

## Ziele

- Personal- und Materialliste verhalten sich beim Sprung wie die Fahrzeugliste:
  - **Gemerkter Filter der Sitzung:** der Sprung gewinnt, die Liste öffnet für diesen Aufruf ohne
    den gemerkten Stand; dieser bleibt für den nächsten Einstieg ohne Ziel gemerkt.
  - **Filter der gerade offenen Liste** (Sprung per Link innerhalb der Seite, Stand in der
    Adresse): verbirgt er das Ziel, steht über der Liste „‹Name› ist vom Filter verborgen“ mit
    „‹Name› zeigen“, das Suche und Filter zurücksetzt und zur Zeile führt.
- Regel in `frontend/AGENTS.md`, „Deeplink-Muster“, mit Wächter.
- Anwenderdoku der Kapitel Personal und Material im selben PR (Mitänderungsregel).

## Nicht-Ziele

- Keine Änderung an `useListenGedaechtnis`, `Datensicht` oder `useQueryParamSelektion`: die
  Bausteine aus LLH-2473 tragen.
- Keine Änderung an Listen ohne Zeilen-Deeplink. Geprüft: von allen Seiten mit
  `useListenGedaechtnis` rufen nur Fahrzeuge, Personal und Material `useQueryParamSelektion`.
  Tiere heben nur eine eben angelegte Zeile hervor, Personen leiten `?person=` auf die
  Detailseite um.

## Ansätze

1. **Regel mit Wächter** (gewählt): Absatz im „Deeplink-Muster“ und eine Prüfung im bestehenden
   Wächter `components/DeeplinkHinweis.guard.test.ts`. Kostet wenig, fängt die nächste Liste ab.
2. Regel ohne Wächter: lesbar, aber eine neue Liste verliert das Muster still.
3. Keine Regel, nur Hinweis am `zielParameter`: die Lücke käme mit der nächsten Liste wieder.

Ein struktureller Weg (Gedächtnis und Deeplink-Hook verschmelzen, damit die Kopplung nicht
vergessen werden kann) wurde verworfen: er griffe in zwei breit genutzte Hooks für drei Aufrufer.

## Entwurf

**Seiten** (Muster `pages/FahrzeugePage.tsx`):

- `PersonalPage.tsx`: `zielParameter: 'personal'` am Gedächtnis; Zustand
  `sprungziel: { schluessel: number; name: string } | null`, im `anwenden` des Deeplinks gesetzt
  (`name` = Name der Kraft), an die `Datensicht` als `sprungziel`.
- `MaterialPage.tsx`: `zielParameter: 'material'`; `sprungziel` mit `name` = `bezeichnung` des
  Postens. Die Liste ist gruppiert (Ort oder Status); die `Datensicht` prüft das Ziel über die
  flachen Zeilen, die Gruppierung stört nicht.

**Regel** (`frontend/AGENTS.md`, „Deeplink-Muster“, neuer Punkt): Eine Liste mit Listen-Gedächtnis
(`useListenGedaechtnis`) und Zeilenmarke (`useQueryParamSelektion`) setzt den Parameter der Marke
als `zielParameter` und reicht das Ziel jedes Sprungs als `sprungziel` an die `Datensicht`. Grund
in einem Satz, Wächter genannt.

**Wächter** (in `DeeplinkHinweis.guard.test.ts`, eigener Fall): jede Quelldatei (ohne Tests) mit
`useListenGedaechtnis(` und `useQueryParamSelektion(` enthält `zielParameter:` und `sprungziel=`.
Gegenprobe: mindestens drei solche Dateien. Er sieht nicht, ob `zielParameter` zum Parameter der
Marke passt; das belegen die Seitentests.

**Tests** je Seite (Muster `FahrzeugePage.test.tsx`, LLH-2473):

1. Gemerkter Filter in der Sitzung (`listenGedaechtnisBinden`, `sessionStorage`), der das Ziel
   ausschließt; Aufruf mit `?personal=10` bzw. `?material=<id>` → Zeile hervorgehoben, Parameter
   geräumt, gemerkter Stand unverändert.
2. Filter in der Adresse verbirgt das Ziel, Sprung über einen Link → Hinweis mit `role="status"`,
   „‹Name› zeigen“ → Zeile hervorgehoben, Hinweis weg.

**Doku:** in `docs/anwender/kapitel/personal.md` und `material.md` unter „Filter und Sortierung
bleiben stehen“ der Absatz aus `fahrzeuge.md`, mit „‹Name›“ bzw. „‹Bezeichnung›“.

## Dem Bauenden überlassen

Welcher Filter im Test das Ziel ausschließt (ein Wert, den die Testdaten nicht tragen), Wortlaut
von Regel und Doku im Rahmen oben.
