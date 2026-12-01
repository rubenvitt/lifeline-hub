# „Braucht Aufmerksamkeit“ hält mit der gehaltenen Liste (LLH-2246)

Zunder: https://zunder.rubeen.dev/#/aufgabe/wnleoszoxjhq131vula2tleo
Folge aus LLH-2241 (`2026-11-30-c51heg4u-kraefteuebersicht-verstaendlich-design.md`, D3).
Größe: kleine Änderung, kurzes Design-Doc.

## Absicht

Wer in der Kräfteübersicht mit dem Zeiger auf eine Einheit zielt, hält die Liste (`Datensicht`,
Spec `datensicht-zufluss`): neue Zeilen warten hinter dem Sammelbanner. Das Paneel „Braucht
Aufmerksamkeit“ darüber folgt dem Live-Strom aber sofort. Es wächst bei jedem neuen Hinweis (neue
Einheit ohne Rückmeldung, Ausfall, Material, Rückmeldefrist verstrichen) und schrumpft, sobald
eine Rückmeldung eingeht. Die Liste springt dann um etwa 30 px unter dem Zeiger, im Einsatz ein
Fehlklick. Gemessen: CLS 0,005–0,006 bei 1366/1440 px.

**Ziel:** Solange die Liste hält, ändert das Paneel seine Höhe nicht. **Nicht-Ziel:** Bewegung
innerhalb des Paneels, wenn der Zeiger auf dem Paneel selbst steht; die Sicht „Abschnitte“
(keine `Datensicht`, hält nicht). **Anti-Ziel:** Ein gehaltenes Paneel, das Erledigtes weiter als
Problem zeigt, oder eine dauerhaft reservierte Fläche ohne Eintrag.

## Ansätze

- **A · Paneel hält mit der Liste (gewählt, Ruben 01.12.2026).** Die Sicht meldet ihren
  Haltezustand, das Paneel friert seine Plätze ein. Kein Platzverbrauch, wenn nichts hakt; ein
  neuer Hinweis erscheint erst nach dem Verlassen der Liste, der Kopf zählt ihn sofort.
- **B · Feste Höhe bis zur Bündelungsgrenze (6 Zeilen).** Etwa 200 px dauerhaft belegt, auch ohne
  Eintrag; widerspricht D3 („ohne Eintrag entfällt das Paneel“). Verworfen.
- **C · Als hinnehmbar dokumentieren.** Billig, aber der Sprung trifft genau den Moment des
  Zielens. Verworfen.

## Entwurf

### 1 · Die Sicht meldet ihren Haltezustand

Neue Prop der `Datensicht`: `onGehaltenAenderung?: (gehalten: boolean) => void`. Gehalten heißt:
die Schleuse steht auf `gefroren`. Der Auftrag `neu` (Bannerklick, Sortierung, Suche, Filter) meldet
kurz `false`, das erneute Einfrieren gleich danach `true`: eine Benutzeraktion zeigt alles Wartende,
auch das des Paneels (Nachtrag beim Bauen, 01.12.2026: sonst stand nach dem Bannerklick die neue
Zeile in der Liste, ihr Eintrag im Paneel aber weiter als „1 neu“). Gemeldet wird nur der
Wechsel, aus einem Layout-Effekt (vor dem Bildaufbau, damit kein Bild mit gewachsenem Paneel
durchrutscht); beim Aushängen meldet die Sicht `false`, falls sie zuletzt `true` gemeldet hat.
Eine Quelle: die Seite baut keine eigene Zeiger- oder Fokuslogik.

### 2 · Das Paneel friert seine Plätze ein

`AufmerksamkeitPaneel` bekommt `halten: boolean`. Wechselt es auf `true`, merkt sich das Paneel
die Schlüssel der **gezeigten** Einträge (höchstens 6) in ihrer Folge. Solange es hält:

1. **Plätze:** je gemerktem Schlüssel ein Platz, in der gemerkten Folge, Inhalt frisch (Text,
   Ton, Klickziel).
2. **Erledigt:** Gibt es den Eintrag nicht mehr, bleibt sein Platz als leere Zeile gleicher Form
   stehen (`aria-hidden`, kein Knopf, kein Text). Keine falsche Meldung, kein Hochrutschen.
3. **Neu:** Einträge, die keinen Platz haben, warten. Der Kopf zeigt die echte Gesamtzahl und
   dahinter „· n neu“ (Meta, feste Kopfhöhe). „alle n zeigen“ folgt der echten Zahl.
4. **Leer:** Sind alle gemerkten Einträge erledigt, bleibt das Paneel mit leeren Plätzen stehen.
   War das Paneel beim Halten gar nicht da, erscheint es erst nach der Freigabe.

Mit `halten: false` zeigt das Paneel sofort den frischen Stand (Verhalten wie heute). Die Logik
der Plätze ist eine reine Funktion neben `hinweise.ts`, damit sie ohne DOM geprüft wird.

Ein neuer Ausfall an einer schon gezeigten Einheit ist trotzdem sofort zu sehen: die Kante ihrer
Zeile in der Liste folgt dem frischen Stand (Inhalt fließt).

### 3 · Seite

`KraefteuebersichtPage` reicht `onGehaltenAenderung` der Liste in einen Zustand und diesen als
`halten` an das Paneel. In der Sicht „Abschnitte“ ist `halten` immer `false`.

### 4 · Regel, Doku, Prüfung

- **Regel** (E2), ein Satz im Zufluss-Absatz von `frontend/AGENTS.md`: Wächst über einer
  `Datensicht` eine Fläche mit dem Live-Strom, hält sie mit ihr über `onGehaltenAenderung`;
  Erledigtes lässt seinen Platz frei, Neues wartet mit Zahl im Kopf.
- **Anwenderdoku** `docs/anwender/kapitel/meldebild.md`, Schritt 3: ein Satz, dass ein neuer
  Eintrag wartet, solange der Zeiger auf der Liste steht, und der Kopf ihn als „n neu“ zählt.
- **Tests:** Vitest für die Meldung der Sicht (Zeiger rein/raus, Aushängen), die reine
  Platzfunktion und das Paneel (neu, erledigt, leer, Freigabe). e2e
  `e2e/meldebild-sammelbanner.spec.ts` misst wieder mit lesbaren Rückmeldungen: die neue Einheit
  bringt „Keine Rückmeldung“ mit, CLS ≤ 0,001, Kopf zeigt „1 neu“, nach Verlassen der Liste steht
  der Eintrag da.

## Dem Bauenden überlassen

- Name und Ort der reinen Funktion (Vorschlag `kraefte/meldebild/aufmerksamkeitPlaetze.ts`).
- Form der leeren Zeile, solange sie dieselbe Mindesthöhe und Unterkante wie ein Eintrag hat.
