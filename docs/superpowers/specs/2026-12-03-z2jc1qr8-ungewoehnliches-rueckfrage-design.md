# LLH-2276 Unplausibles mit Rückfrage zulassen statt verbieten — Design

Stand 03.12.2026, Route `entwurf` (E2: Regeländerung in `frontend/AGENTS.md` und `src/AGENTS.md`).
Freigegeben von Ruben am 03.12.2026 (alle sieben Entscheidungen). Zunder: https://zunder.rubeen.dev/#/aufgabe/z2jc1qr8kkwkkts9jpgztitd

## Ausgangslage

Ruben (30.11., Kapitel Verpflegung): Was vermutlich falsch, aber möglich ist, soll nicht verboten
sein. Die App soll per Hinweis oder mit sehr guter Bedienung fragen, ob es so gewollt ist.

Die Bestandsaufnahme (Server und Oberfläche, Tabelle unten) zeigt drei Sorten von Grenzen, die
heute alle gleich aussehen: rote Sperre, Knopf fehlt oder 400/422.

## Regel: drei Sorten Grenze

| Sorte                      | Wann                                                                                                                                                                                                                                                                                                                       | Was die App tut                                                                                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sperre**                 | beschädigt Daten oder Zustand (Ende vor Beginn, Teilmenge größer als das Ganze, ein künftiges Eintreffen, das die Stärke „jetzt“ verfälscht), verletzt Rechte oder eine Sicherheitsgrenze (Kopplung höchstens 72 h), kann fachlich nie stimmen (Geburtsdatum morgen), oder ist reine Uhrentoleranz einer Offline-Erfassung | bleibt hart: Grund am Feld, Server 400/422 wie bisher                                                                                                                                                          |
| **Ungewöhnlich**           | möglich, aber vermutlich ein Versehen (Zeit in der Zukunft im ETB, Einsatzleiter „seit“ morgen, Ausgabe für ein vergangenes Zeitfenster)                                                                                                                                                                                   | **einmal nachfragen**: Hinweis am Ort in Achtung (gelb, nie rot), nennt den Grund mit dem Wert („liegt 25 min in der Zukunft“); der Knopf bestätigt mit benannter Handlung („Trotzdem eintragen“); kein Verbot |
| **Folgenreich, umkehrbar** | Handlung mit Folgen, die sich zurückholen lässt                                                                                                                                                                                                                                                                            | wie bisher (LFH-343): keine Rückfrage, dafür Rückgängig                                                                                                                                                        |

### So fragt die Oberfläche (Muster „Hinweis, dann bestätigen“)

1. Der Hinweis steht **sofort**, sobald der Wert im Feld ungewöhnlich ist, am Feld selbst (Achtung,
   ein Satz mit dem Wert). Kein Toast, kein Tooltip.
2. Der **erste** Druck auf den Hauptknopf (oder Enter) sendet nicht, sondern setzt den Fokus auf
   das Feld und schaltet den Knopf auf die bestätigende Fassung („Trotzdem eintragen“,
   „Trotzdem speichern“). Der **zweite** Druck sendet. Vorbild: das ETB, in dem ein zweites
   „Erfassen“ schon heute sendet, nachdem eine Zeit aus dem Text ins Feld gewandert ist.
3. Die Bestätigung gilt nur für **diesen Wert**. Ändert sich der Wert, gilt sie nicht mehr; ist
   der neue Wert wieder ungewöhnlich, fragt die App erneut. Nie zwei Rückfragen für denselben Wert.
4. Gibt es einen passenderen Weg, nennt ihn die Rückfrage als zweite Handlung
   (Verpflegung: „Ausgabe nachtragen“ neben „Trotzdem zählen“).
5. Für eine Handlung ohne Formular (ein Knopf, der sonst fehlte) ist die Rückfrage ein neutraler
   Dialog (`FreigabeDialog`-Form: Titel, ein Satz Grund, benannter Knopf, nicht rot).
6. Ein gemeinsamer Baustein trägt das: `components/ungewoehnlich.tsx`
   (`useUngewoehnlich(wert, pruefe, gleich?)` → `{ grund, bereit, vorAbsenden, zuruecksetzen }`,
   dazu `trotzdemText`), `UngewoehnlichHinweis` am Feld und `UngewoehnlichRueckfrage` für eine
   Handlung ohne Formular; `InlineAngabe` nimmt die Prop `ungewoehnlich`. Ein Wächter (`ungewoehnlich.guard.test.ts`) hält die Liste der
   harten Zeitsperren (`keineZukunftstage`) mit Begründung je Aufrufer als Ratsche fest; eine neue
   Sperre braucht einen Eintrag mit Sorte.

### Serverseite (`src/AGENTS.md`, Statuscode-Konvention)

- **Plausibilität ist keine Validierung.** 400/422 nur für die Sorte „Sperre“. Was ungewöhnlich
  ist, nimmt der Server an; die Rückfrage ist Sache der Oberfläche.
- Braucht die Rückfrage Wissen, das nur der Server hat (Dublette, letzte Einsatzleitung), gilt
  das bestehende Muster **„bestätigter zweiter Versuch“**: 409 mit `grund` und den Angaben für die
  Rückfrage, der Client sendet erneut mit einem ausdrücklichen Flag (`trotzdem_anlegen`,
  Bestätigung bei `LetzteEinsatzleitung`). Ein neuer Fall nimmt diese Form, keine eigene.
- Eine offline vormerkbare Erfassung hängt nie an einer Rückfrage des Servers: geprüft und
  bestätigt wird vor der Warteschlange.

## Bestandsaufnahme und Einordnung

### Wird umgestellt (in diesem PR)

| Stelle                                                                                                                   | Heute                                                                                                 | Neu                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Verpflegung, „Ausgabe öffnen“ bei vergangenem Zeitfenster** (`ZeitfensterKarte.tsx:226`, `AusgabeAnsicht.tsx:331/456`) | Knopf fehlt, Zähltasten gesperrt „Zeitfenster vorbei“; nur im Client, der Server nimmt die Ausgabe an | Knopf bleibt. Beim Öffnen fragt die App einmal: „Zeitfenster ‚Mittag‘ ist seit 13:30 vorbei. Gezählt wird mit der Uhrzeit jetzt.“ – „Trotzdem zählen“ / „Ausgabe nachtragen“. In der Ansicht bleibt ein Achtung-Hinweis „Zeitfenster vorbei seit 13:30“, die Tasten zählen. |
| **Einsatzleiter „seit“ in der Zukunft** (`EinsatzleiterAngabe.tsx:230`, `src/routes/einsatz_fuehrungsstelle.rs:173`)     | Tage nach heute gesperrt, Server 422                                                                  | Server nimmt an (Jahresbereich 2000–2100 bleibt). Feld ohne `keineZukunftstage`; Hinweis „liegt in der Zukunft (morgen 06:00) – bis dahin steht die Angabe schon jetzt“; Speichern bestätigt.                                                                               |
| **ETB, Ereigniszeit in der Zukunft** (`schnellerfassungModell.ts:243`, `Schnellerfassung.tsx:966`, Spec LLH-1088)        | Erfassung sendet nicht, Fußzeile „Zeit liegt in der Zukunft“; nur im Client                           | Fußzeile nennt „Zeit liegt 25 min in der Zukunft“ in Achtung; erstes „Erfassen“ markiert das Feld, zweites sendet. Gilt auch für die Warteschlange (Server prüft schon heute nicht).                                                                                        |

### Bleibt Sperre (mit Grund)

| Stelle                                                                                                                  | Warum                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Kräfte-Zeitachse: Nachtrag, Periode, Berichtigung in der Zukunft (`routes/zeitachse.rs:110`)                            | Ein künftiges Eintreffen oder eine künftige Entlassung verfälscht Stärke und Anwesenheit „jetzt“ (Zustand) |
| Betreuung, Evakuierung, BR-Eintreffen, Personen-Verlauf > 60 s Zukunft (`support::meldezeitpunkt`)                      | Uhrentoleranz der Offline-Erfassung, gekappt auf jetzt                                                     |
| „vermisst seit“ in der Zukunft, Geburtsdatum nach heute, Alter > 120                                                    | fachlich nie richtig                                                                                       |
| Kopplung: Ende in der Vergangenheit, > 72 h; Anbindung `gueltig_bis` vergangen; Aufbewahrungsfrist nicht in der Zukunft | Sicherheits- und Datenschutzgrenze                                                                         |
| Reihenfolgen (Ende vor Beginn, ETA vor Anforderung, Vollzug vor Schichtbeginn, Sonderkost > Gesamt, Tag 23–25 h)        | Daten wären widersprüchlich                                                                                |
| Public API: `timestamp` > 5 min Zukunft                                                                                 | Maschine, keine Rückfrage möglich                                                                          |

### Folgenreich ohne Rückfrage (Ticket-Punkt 2)

- **„Eintreffen zurücknehmen“** (Nachforderung, LLH-1539) und **„Von Nachforderung lösen“**
  (Material, LLH-1403) haben beide einen Rückgängig-Hinweis (6 s) und sind mit verknüpftem
  Material bzw. Einheit gesperrt. Das ist Sorte 3 und entspricht LFH-343.
  **Vorschlag: so lassen**, nur das Kapitel `nachforderung` ergänzt bei „Eine Rückfrage gibt es
  nicht“, dass „Rückgängig“ den Schritt zurückholt.

### Kandidaten für Folgeaufgaben (nicht in diesem PR)

- Maßnahme „Durchgeführt“ vor dem Einsatzbeginn (400, `support::durchfuehrungszeitpunkt`): der
  Einsatz wird oft später angelegt, als er begann → ungewöhnlich.
- Schicht länger als 24 h (`schichtplan/zerlegung.rs`), Planung länger als 14 Tage
  (`planung/repo.rs`): eher ungewöhnlich als unmöglich.
- `art="ereignis"` verschiebt eine Uhrzeit ohne Tag still auf gestern (nur Hinweis „gestern“):
  prüfen, ob das als ungewöhnlich gelten soll.

## Doku

Kapitel `verpflegung`, `einsatztagebuch`, `einsatzdaten` (Führungsstelle) und `nachforderung`
nachziehen (Mitänderungsregel). Spec-Abschnitt LLH-1088 im Design-Doc als überholt vermerken.

## Tests

- Vitest: `useUngewoehnlich` (Hinweis, erster Druck bestätigt nicht, Wertwechsel setzt zurück),
  Verpflegung (Knopf da, Rückfrage, Zählen in vergangenem Fenster), Einsatzleiter (Zukunft mit
  Bestätigung), ETB (zweites Erfassen sendet), Wächter für `keineZukunftstage`.
- Rust: `einsatz_fuehrungsstelle` – „seit“ in der Zukunft wird gespeichert (der bisherige
  422-Fall im Test `einsatzleiter_zusammenhaenge_sind_422_und_speichern_nichts` entfällt).
- Bilder der drei Stellen, hell.

## Umsetzung: Abweichung vom Entwurf

- **Verpflegung fragt mit einem Band am Ort, nicht mit einem Dialog** (Punkt 5 oben). Die Rückfrage
  steht als `UngewoehnlichRueckfrage` in der Ausgabeansicht selbst, solange das vergangene
  Zeitfenster nicht bestätigt ist; die Zähltasten sind bis dahin mit dem Grund gesperrt. So greift
  sie auf jedem Weg in die Ansicht (Karte, Deeplink, gebundenes Gerät), und die Seite bleibt
  lesbar. Ein Modal hätte nur den Weg über die Karte abgedeckt.
- Spec LLH-1088 (ETB-Zeit in der Zukunft sperrt die Erfassung) ist damit überholt.
