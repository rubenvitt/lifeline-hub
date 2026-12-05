# LLH-2425 Planung länger als 14 Tage: ungewöhnlich statt gesperrt — Design

Stand 04.12.2026, Route `entwurf` (E3: Backend und Frontend; E2: die Regel „Drei Sorten Grenze“ in
`frontend/AGENTS.md` nennt zwei weitere Bausteine). Nachzug aus LLH-2276
(`2026-12-03-z2jc1qr8-ungewoehnliches-rueckfrage-design.md`). Der Lösungsweg ist am 04.12.2026 mit
Ruben abgestimmt (Einordnung, Obergrenze 366 Tage, Rückfrage im Kopf nur bei geändertem Zeitraum).
Zunder: https://zunder.rubeen.dev/#/aufgabe/mw2ud1l4toeix0efy9593jfd

## Anlass und Ziel

Eine Vorplanung darf heute höchstens 14 Tage umfassen (`planung::ZEITRAUM_MAX_TAGE`): der Dialog
„Planung anlegen“ und der Kopf der Planung zeigen rot „Höchstens 14 Tage“, der Server antwortet 400
bzw. 422. Seit LLH-2276 gilt: Was möglich, aber vermutlich ein Versehen ist, fragt einmal nach,
statt zu sperren. Ziel: Wer ein Volksfest über 17 Tage oder einen Weihnachtsmarkt über vier Wochen
plant, kann das in einer Planung tun und wird einmal gefragt, ob der lange Zeitraum gewollt ist.

## Befund: was die Grenze schützt

| Was sie schützen könnte | Tatsächlich                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Datenmenge              | Eigene Zähler, unabhängig vom Zeitraum: 2.000 Schichten je Planung, 100 je „Schichten erzeugen“, 100 Posten, 500 Helfer, 200 Planungen je Organisation.                  |
| Blöcke im Zeitraum      | Blöcke dürfen außerhalb des Zeitraums liegen (Spec `vorplanung`); der Zeitraum begrenzt im Speicher nichts.                                                              |
| Aufbewahrung            | Gelöscht wird 90 Tage nach dem Ende (`AUFBEWAHRUNG_TAGE`). Eine längere Planung lebt bis 90 Tage nach ihrem Ende.                                                        |
| Rechnung im Server      | Prüfbefunde und Kennzahlen rechnen über Blöcke, nicht über Tage.                                                                                                         |
| Anzeige                 | Das Raster ist für den ganzen Einsatz gebaut (mindestens 48 px je Stunde, rollt waagerecht). Nur die Tageswahl hört nach 31 Tagen auf (`TAGE_MAX` in `planungZeilen.ts`). |

Der Entwurf der Vorplanung (LLH-1561/LLH-1585) nennt keinen Grund für die 14 Tage. Die Grenze fängt
Versehen ab und sperrt dabei echte Dienste aus: Sorte **Ungewöhnlich**.

Was die Anzeige wirklich nicht trägt, sind Zeiträume über Jahrzehnte (ein Tippfehler im Jahr,
2026 → 2062): rund 13.000 Tage in der Tageswahl und ein Raster von mehreren Millionen Pixeln Breite.
Dafür bleibt eine harte Obergrenze.

## Ziele, Nicht-Ziele

- **Ziel:** Ein Zeitraum über 14 Tage wird angenommen; die Oberfläche fragt einmal nach.
- **Ziel:** Die Rückfrage sitzt in den Formular-Hüllen, damit das nächste Formular sie ohne
  Eigenbau bekommt.
- **Nicht-Ziel:** „Schicht länger als 24 h“ (`schichtplan/zerlegung.rs`), der zweite Kandidat aus
  LLH-2276. Bleibt, wie er ist.
- **Nicht-Ziel:** Umbau von Raster oder Tageswahl über das Nötige hinaus (kein Wochenraster, keine
  Suche in der Tageswahl).
- **Anti-Ziel:** Eine Rückfrage, die bei jedem Speichern wiederkommt. Wer an einer 18-Tage-Planung
  nur die Bezeichnung ändert, wird nicht gefragt.

## Ansätze

**Wo die Rückfrage lebt**

1. **In den Hüllen `ErfassungsModal`/`ErfassungsFormular` und `BearbeitbaresPaneel` (gewählt).**
   Der Aufrufer nennt je Feld eine Prüffunktion, die Hülle trägt Hinweis, ersten Druck, Fokus und
   Knopftext, so wie `InlineAngabe` seit LLH-2276 über die Prop `ungewoehnlich`. Kostet zwei
   Bausteine mit vielen Aufrufern eine optionale Prop; dafür gibt es das Muster danach an allen
   drei Formular-Formen einmal.
2. **Eigenbau in `PlanungAnlegenDialog` und `PlanungKopf`** mit `useUngewoehnlich` direkt.
   Verworfen: beide Hüllen besitzen das Absenden (`onFinish`) und den Hauptknopf; ohne Eingriff in
   die Hülle lässt sich der erste Druck nicht abfangen, und mit Eingriff wäre es Ansatz 1 ohne
   Wiederverwendung.
3. **Server fragt („bestätigter zweiter Versuch“, 409 mit Flag).** Verworfen: `src/AGENTS.md`,
   Statuscode-Konvention, sieht das nur vor, wenn allein der Server weiß, ob etwas ungewöhnlich
   ist. Den Zeitraum kennt die Oberfläche.

**Obergrenze** (Entscheidung Ruben, 04.12.2026): 366 Tage als Sperre mit Grund. Verworfen: keine
Obergrenze außer dem Jahresbereich 2000–2100 (die Anzeige müsste selbst kappen und zeigte dann
einen Teil der Planung nicht) und 92 Tage (eine Gartenschau bräuchte mehrere Planungen).

## Entwurf

### Server

- `planung::ZEITRAUM_MAX_TAGE` wird **366**. Der Doc-Kommentar nennt Sorte und Grund: Sperre, weil
  Tageswahl und Raster der Oberfläche auf höchstens ein Jahr ausgelegt sind; was darunter
  ungewöhnlich lang ist, fragt die Oberfläche nach (LLH-2425).
- `repo::check_zeitraum` bleibt, wie es ist: „Ende nach Beginn“ (Sperre, Daten wären
  widersprüchlich) und die Obergrenze, Text „Eine Planung umfasst höchstens 366 Tage“. Statuscodes
  unverändert: 400 an der Route, 422 beim Zusammenführen im `PATCH` (`als_422`).
- Kein Flag, kein 409, keine Migration. Bestehende Planungen sind höchstens 14 Tage lang.
- Der Spiegel `PLANUNG_ZEITRAUM_MAX_TAGE` in `frontend/src/api/eingabegrenzen.ts` zieht auf 366
  (`tests/eingabegrenzen_spiegel.rs` hält beide gleich).

### Oberfläche: die Prüfung der Planung (`planung/planungRegeln.ts`)

- `zeitraumRegel` (rot, Sperre): „Beginn und Ende angeben“, „Das Ende muss nach dem Beginn liegen“,
  neu „Höchstens 366 Tage“ aus `PLANUNG_ZEITRAUM_MAX_TAGE`.
- Neu `PLANUNG_ZEITRAUM_UEBLICH_TAGE = 14` (nur Oberfläche, kein Spiegel) und
  `zeitraumUngewoehnlich(z)`: liefert für einen vollständigen Zeitraum über 14 × 24 h den Grund mit
  dem Wert, sonst `null`. Wortlaut: **„umfasst 18 Tage, üblich sind höchstens 14“**; gezählt werden
  angefangene Tage (14 Tage und 1 Stunde sind „15 Tage“). Ein Zeitraum, den `zeitraumRegel`
  ablehnt, ist nicht ungewöhnlich, sondern gesperrt.

### Oberfläche: die Rückfrage in den Hüllen

Verhalten in beiden Hüllen, nach `frontend/AGENTS.md`, „Drei Sorten Grenze“:

1. Der Grund steht sofort unter dem Feld, in Achtung, als `UngewoehnlichHinweis`.
2. Der erste Druck auf den Hauptknopf (oder Enter) sendet nicht und setzt den Fokus auf das Feld.
   Der Knopf heißt danach „Trotzdem <Verb>“ und nennt den Hinweis als Beschreibung
   (`aria-describedby`).
3. Der zweite Druck sendet. Die Bestätigung gilt nur für diesen Wert; ändert er sich und ist
   wieder ungewöhnlich, fragt die Hülle erneut.
4. Feldregeln gehen vor: solange eine Regel rot ist, gibt es keine Rückfrage.

**`ErfassungsFormular` / `ErfassungsModal`:** neue optionale Prop `ungewoehnlich` mit den Prüfungen
je Feld (`(wert, werte) => string | null`) und dem Verb für den Knopf. Mehrere Felder gelten
zusammen als ein Wert: bestätigt ist die Kombination. Die Prüfung greift für jeden Abschluss der
Hülle (Hauptknopf, „Speichern und nächste“, Nebenaktionen); den Text wechselt nur der Hauptknopf.
Nach dem Erfassen und beim Abbrechen ist die Bestätigung verworfen.

**`BearbeitbaresPaneel`:** neues optionales `ungewoehnlich` an `BearbeitbaresFeld`. Gefragt wird
nur für Felder, deren Wert sich gegenüber dem Stand beim Öffnen geändert hat (derselbe Vergleich
nach Inhalt wie für den Patch). Der Speichern-Knopf heißt „Trotzdem speichern“. „Meine Änderung
übernehmen“ nach einem Sperrkonflikt fragt nicht erneut.

**Hinweis am Feld:** `Feld` und `DatenfeldEingabe` zeigen den Hinweis ihres Feldes selbst, sobald
die Hülle einen Grund für ihren Namen meldet; der Aufrufer setzt nichts in den Feldbaum.

**Aufrufer:** `PlanungAnlegenDialog` (Feld `zeitraum`, Verb „anlegen“ → „Trotzdem anlegen“) und
`PlanungKopf` (Feld `zeitraum`, „Trotzdem speichern“), beide mit `zeitraumUngewoehnlich`.

So sieht es aus (Dialog „Planung anlegen“, nach dem ersten Druck):

```
Zeitraum *
[ 19.09.2027 10:00 ] – [ 06.10.2027 23:00 ]
umfasst 18 Tage, üblich sind höchstens 14            (Achtung, nicht rot)

                            [ Abbrechen ]  [ Trotzdem anlegen ]
```

### Oberfläche: Tageswahl

`planungTage` zählt bis zur Obergrenze statt bis 31 (ein Zeitraum von 366 Tagen berührt bis zu 367
Kalendertage); die Schleifengrenze bleibt als Schutz gegen Endlosschleifen und hängt an
`PLANUNG_ZEITRAUM_MAX_TAGE`. Ab acht Tagen ist die Tageswahl schon heute eine Auswahlliste.

## Regeln und Doku

- `frontend/AGENTS.md`, „Drei Sorten Grenze“: beim Muster stehen neben `InlineAngabe` die Prop
  `ungewoehnlich` von `ErfassungsFormular`/`ErfassungsModal` und von `BearbeitbaresFeld`; die
  Beispiele nennen die Planung über 14 Tage. Die Angabe „Zeitraum (höchstens 14 Tage)“ der
  eingefrorenen Spec `vorplanung` ist damit überholt und wird dort als überholt genannt.
- Kapitel `docs/anwender/kapitel/vorplanung.md`: der Satz „Eine Planung umfasst höchstens 14 Tage“
  wird zu: länger als 14 Tage fragt die App einmal nach, höchstens 366 Tage. Zeigt ein Bild des
  Kapitels Dialog oder Kopf, wird es neu erzeugt (Mitänderungsregel).
- Zunder: Kommentar mit Entscheidung und Begründung an LLH-2425 (Akzeptanzkriterium).

## Tests

- **Rust** (`tests/planung.rs`): 15 Tage werden angelegt (201) und per `PATCH` gesetzt (200);
  367 Tage sind 400 beim Anlegen und 422, wenn nur das Ende geändert wird; der Spiegel-Test bleibt
  grün.
- **Vitest:** `zeitraumUngewoehnlich` (14 Tage `null`, 14 Tage 1 h „15 Tage“, 367 Tage gesperrt);
  `ErfassungsFormular` (Hinweis steht, erster Druck sendet nicht und fokussiert, zweiter sendet,
  Wertwechsel fragt neu, rote Regel geht vor); `BearbeitbaresPaneel` (dasselbe, dazu: unveränderter
  ungewöhnlicher Wert fragt nicht); `PlanungenPage` (der bisherige Fall „über 14 Tage wird
  abgewiesen“ wird zu „fragt nach und legt beim zweiten Druck an“, neu „über 366 Tage wird
  abgewiesen“); `planungTage` über 31 Tage.
- **Ansehen** (`verify`): Dialog und Kopf mit 18 Tagen; „Ganze Planung“ und Tageswahl bei 366
  Tagen bleiben bedienbar. Bilder der zwei Stellen in den PR.

## Eigene Entscheidungen (zum Abnicken)

1. Der Hinweis lautet „umfasst 18 Tage, üblich sind höchstens 14“ und zählt angefangene Tage.
2. Die Hüllen nehmen Prüfungen je Feld; mehrere ungewöhnliche Felder werden zusammen einmal
   bestätigt, nicht nacheinander.
3. `BearbeitbaresPaneel` fragt allgemein nur für geänderte Felder, nicht nur in der Planung.
4. `Feld` und `DatenfeldEingabe` zeigen den Hinweis selbst; der Aufrufer platziert ihn nicht.
5. Die 14 stehen als `PLANUNG_ZEITRAUM_UEBLICH_TAGE` nur im Frontend; der Server kennt nur die 366.
6. Die neue Sperre (366 Tage) steht mit Sorte und Grund am Doc-Kommentar der Konstante; der Wächter
   `ungewoehnlich.guard.test.ts` zählt nur `keineZukunftstage` und bleibt unverändert.

## Dem Umsetzenden überlassen

Innere Form der Hüllen-Erweiterung (Kontext für den Hinweis, Beobachten der Feldwerte), Text-Prop
am `SpeicherKnopf`, Namen der neuen Typen, Aufteilung der Tests auf Dateien.

## Risiko

„Ganze Planung“ bei 366 Tagen ist rund 420.000 px breit und trägt einige tausend Stundenmarken.
Zeigt das Ansehen, dass das hakt, ist das ein Befund für eine eigene Aufgabe (gröbere Marken ab
einer Spanne), kein Grund, die Obergrenze in diesem PR zu senken; vorgelegt wird es trotzdem.
