# LLH-2312 Erinnerungen überall zur Hand – Entwurf

Stand alpha `03d8bf1a`, 15.12.2026. Zunder: https://zunder.rubeen.dev/#/aufgabe/dcz6t7i2fm16hr5ulinfgd3x

## Absicht

Rubens Notiz am Kapitel „Erinnerungen“: Erinnerungen sollen in der ganzen App präsent sein, nicht
nur im Modul. Geklärt am 15.12. in zwei Runden: **beides**. Man kann eine Erinnerung von überall
anlegen, und die offenen Erinnerungen sind überall sichtbar.

Warum: Eine Erinnerung entsteht meist mitten in einer anderen Arbeit, etwa beim Lesen einer
Meldung („in 20 min nachfragen“). Heute muss man dafür ins Modul wechseln und verliert die Stelle.
Was ansteht, sieht man heute nur im Modul, im Überblick oder als Eingang, wenn es schon fällig ist.

## Heute

- Von Hand anlegen geht nur im Modul Erinnerungen (Knopf „Erinnerung anlegen“ klappt das Formular
  in der Seite auf), dazu die Wiedervorlage am ETB-Eintrag (`WiedervorlageModal`, Dialog über der
  Seite).
- Der Server nimmt einen Bezug schon an: `etb`, `meldung`, `auftrag` (Allowlist und Existenzprüfung
  in `src/routes/erinnerung.rs`). Die Karte verlinkt ihn zurück („› Meldung #12“). Für Meldung und
  Auftrag fehlt nur der Weg in der Oberfläche.
- Die Sprungpalette hat keine Zeile dafür, es gibt kein Tastenkürzel.
- Fällige Erinnerungen melden sich als Eingang „Erinnerung fällig“. Die offenen, noch nicht
  fälligen stehen nur im Modul und im Überblick.

## Ziele

1. **Anlegen von überall** über einen gemeinsamen Dialog „Neue Erinnerung“ über der aktuellen Seite.
   Er hat vier Wege:
   - Sprungpalette: Zeile „Erinnerung anlegen“,
   - Tastenkürzel **Strg+Shift+E** (am Mac **⌘⇧E**),
   - ⋮-Menü und Kontextmenü an **Meldung** und **Auftrag**, mit vorbelegtem Bezug,
   - Knopf „Erinnerung anlegen“ im neuen Block der Eingänge (Ziel 2).
2. **Offene Erinnerungen sichtbar** als Block „Erinnerungen“ oben in der Klappfläche der
   Eingänge, am Handy im Blatt „Alarme und Eingänge“. Es kommt keine neue Kopfzelle dazu.

## Nicht-Ziele

- Keine Änderung am Server, an der API und an den automatischen Fristen (Quittierfrist,
  Bestätigungsfrist, Ablösung). Sie entstehen weiter selbst und zählen an ihrem Anlass.
- Kein Bezug auf Einheit, Befehl oder Person. Ruben hat die Einheit nicht gewählt, und der Server
  kennt diese Bezüge nicht.
- Die Zahl am Eingänge-Knopf bleibt die der ungelesenen Eingänge. Fällige Erinnerungen zählen
  dort weiter über ihren Eingang „Erinnerung fällig“, nicht ein zweites Mal.
- Das Modul Erinnerungen ändert sich nicht. Es behält sein Formular in der Seite mit „Speichern
  und nächste“ für Serien.

## Anti-Ziele

- Die Wiedervorlage am ETB-Eintrag bekommt keinen zweiten, gleichwertigen Eintrag „Erinnerung
  anlegen“. Sie bleibt der Weg am ETB.
- Der Kopf darf bei 820, 1024 und 1280 px nicht umbrechen (bestehende Wächter).
- Kein Erklärtext in der Oberfläche (Regel LFH-1078). Was das Kürzel tut, steht in der Doku und
  als Marke an der Palettenzeile.

## Ansätze

**Wie die offenen Erinnerungen sichtbar werden** (Ruben wählte B):

- A Eigener Kopfknopf mit Zahl und Klappfläche. Am deutlichsten, kostet aber eine Kopfzelle im
  engen Kopf.
- **B Block in den Eingängen (gewählt).** Er braucht keine neue Kopfzelle. Am Handy und am Tablet
  mit Finger steht er automatisch im gebündelten Blatt.
- C Nächste Fälligkeit an der Uhr. Am knappsten, aber bei 1024 px und am Handy ist kein Platz.

**Wo das Formular öffnet** (Ruben wählte „über der aktuellen Seite“): Die Alternative war ein
Sprung ins Modul (`?neu=1`) wie bei den übrigen Schnellaktionen. Damit verlöre man die Stelle.

**Tastenkürzel** (Ruben wählte Strg+Shift+E): Die Alternative war „E“ allein außerhalb von
Eingabefeldern. Das wäre eine neue Art Kürzel in der App.

## Gestaltung

### Dialog „Neue Erinnerung“

- Hülle: `ErfassungsModal`, wie die Wiedervorlage. Darin steht das bestehende
  `ErinnerungFormular` (Titel, Beschreibung, Fällig mit Vorgabe jetzt + 30 Minuten, Intervall,
  Empfänger/Funktion). Abbruch, Rückfrage „Eingaben verwerfen?“, Escape und Handy-Verhalten kommen
  aus der Hülle. *Eigene Festlegung:* Dialog statt Drawer, weil die App jedes Anlegen über der
  Seite so führt (Wiedervorlage, alle `…FormModal`) und es keinen Drawer mit Erfassungsformular
  gibt.
- Ein Provider im Einsatzrahmen (`EinsatzLayout`) hält den Dialog. Ein Hook
  `useErinnerungAnlegen()` liefert `oeffne(bezug?)` und `darf`. Alle vier Wege rufen ihn auf,
  keiner baut einen eigenen Dialog.
- **Mit Bezug** (von Meldung oder Auftrag): Über den Feldern steht der Bezug als Verweis wie an der
  Karte („› Meldung #12“, Wortlautanfang gedämpft daneben). Daneben steht ein ✕ „Bezug entfernen“.
  Der Titel ist vorbelegt mit „Meldung #12: <Anfang des Wortlauts>“ bzw. „Auftrag #9: <Gegenstand>“,
  gekürzt wie bei der Wiedervorlage (`etb/WiedervorlageModal.tsx`). Gesendet werden `bezug_typ` und
  `bezug_id`.
- „Speichern und nächste“ gibt es im Dialog nicht. *Eigene Festlegung:* Der Dialog ist für den
  einzelnen Griff da, Serien legt man im Modul an.
- Nach dem Anlegen schließt der Dialog. Es erscheint ein Hinweis „Erinnerung angelegt“ mit Verweis
  „Anzeigen“ auf die Karte im Modul (`?erinnerung=<id>`). Die Listen der Erinnerungen (`einsatzKeys.erinnerungen`) werden neu
  geladen.
- Ohne Netz gilt dasselbe wie im Modul: „Erfassen“ braucht Netz, die Eingaben bleiben stehen.

### Wer darf

- Der Dialog und alle Wege zu ihm erscheinen nur, wer im Einsatz in den Erinnerungen schreiben darf
  und das Modul frei hat (`darfImEinsatzSchreiben(einsatz, 'erinnerungen')`,
  `istModulFreigegeben`).
- Am Objekt genügt zusätzlich das Lesen der Meldung bzw. des Auftrags (wer die Karte sieht, liest
  sie). Ein beendeter Einsatz zeigt keine Wege, wie heute im Modul.
- Ein Gerät (UHS-Laptop, gekoppelte Geräte) bekommt keine Wege, weil es nicht in den Erinnerungen
  schreibt (`useGeraetDarf`).

### Sprungpalette

- Eine Zeile „Erinnerung anlegen“ in der Gruppe „Schnellaktionen“ mit Icon und Namen des Moduls
  Erinnerungen als Kontext und der Kürzelmarke „Strg+Shift+E“ bzw. „⌘⇧E“. Schlagworte sind
  „wecker“, „frist“, „termin“ und „wiedervorlage“. Sie zählt in der Ordnung nach Nutzung mit.
- Sie **öffnet den Dialog, statt zu springen**. Das ist eine Ausnahme von der Regel „Schnellaktion =
  Ziel mit Leser“ (`command-palette/AGENTS.md`, `schnellaktionen.guard.test.ts`). Die Regel und der
  Wächter bekommen einen ausdrücklichen Zweig für Zeilen, die einen Dialog im Rahmen öffnen. Sie
  werden nicht still umgangen.
- Steht beim Öffnen der Palette der Fokus auf einer Meldungs- oder Auftragskarte (die Fokuszeile
  der Palette), ist der Bezug vorbelegt. *Eigene Festlegung.*

### Tastenkürzel Strg+Shift+E / ⌘⇧E

- Es wirkt auf jeder Seite im Einsatzrahmen, auch aus einem Eingabefeld heraus, und ruft
  `preventDefault`. Es wirkt nicht bei offenem Dialog „Neue Erinnerung“, nicht bei offener
  Sprungpalette und nicht ohne Recht. In diesen Fällen bleibt der Tastendruck ganz unberührt.
- Hat eine Meldungs- oder Auftragskarte den Fokus (Element in `[data-erinnerung-bezug]`), ist der
  Bezug vorbelegt. *Eigene Festlegung:* Die Karten tragen dafür ein Datenattribut
  `data-erinnerung-bezug="meldung:<id>"` bzw. `auftrag:<id>`.
- Angemeldet wird es neben Strg+K im `CommandPaletteProvider` bzw. als eigener Hörer im Provider
  des Dialogs. Die Kürzeltabelle der Doku (Kapitel „Einsatz auswählen und Oberfläche“) nennt es.

### ⋮ an Meldung und Auftrag

- Meldung: Eintrag „Erinnerung anlegen“ im ⋮ der `MeldungKarte` und damit auch im Kontextmenü (es
  liest dieselben Daten). Er steht nach den Statusaktionen und vor „Aus der Lage nehmen“.
- Auftrag: derselbe Eintrag in den Daten der `AuftragHandlungen` (⋮ und Kontextmenü der
  `AuftragKarte`). Befehle bekommen keinen, weil der Server dort keinen Bezug kennt.
- Er erscheint auch bei erledigten Meldungen und Aufträgen. Eine Nachfrage nach dem Abschluss ist
  ein normaler Anlass.

### Block „Erinnerungen“ in den Eingängen

```
EINGÄNGE                         [Stumm] [Alle gelesen]
ERINNERUNGEN                         [+ Erinnerung anlegen]
  14:30  Pegel Brücke prüfen   fällig     [Erledigt] [Erübrigt]
  15:00  Lagemeldung an Leitstelle › Meldung #12
  15:30  Rückfrage Verpflegung      für: S4
                                     Alle Erinnerungen →
NEU
  …
FRÜHER
  …
```

- Er steht zwischen dem Kopf der Klappfläche und „Neu“, am Handy unter dem Abschnitt „Alarme“.
  Er erscheint nur, wenn das Modul Erinnerungen für die Person frei ist (Lesen genügt).
- Er zeigt die offenen Erinnerungen nach derselben Regel wie Überblick und Zahl: Am offenen Bezug
  getragene automatische Fristen fehlen (`amBezugGetragen`, `bezugTraeger`). Zuerst kommen alle
  fälligen mit der Marke „fällig“ in Gelb, wie im Überblick. Danach folgen die nächsten **drei**
  noch nicht fälligen, nach Fälligkeit. *Eigene Festlegung:* drei, damit „Neu“ nicht aus dem Blick
  rutscht.
- Jede Zeile zeigt Zeit (Mono, Anzeigezone), Titel, Bezug als Verweis, „für: <Funktion>“ und „alle
  … Min“ wie an der Karte. Ein Klick auf den Titel öffnet die Karte im Modul und schließt die
  Klappfläche.
- Die Knöpfe „Erledigt“ und „Erübrigt“ stehen nur an fälligen Zeilen und nur mit Schreibrecht. Sie
  laufen über denselben Weg wie an der Karte: Rückgängig sechs Sekunden lang, ohne Netz vorgemerkt.
  Ihre Beschriftung entspricht der Karte. *Eigene Festlegung:* Knöpfe nur an fälligen Zeilen, damit
  der Block ruhig bleibt.
- Mit Schreibrecht steht in der Kopfzeile des Blocks „Erinnerung anlegen“. Er schließt die
  Klappfläche und öffnet den Dialog ohne Bezug.
- Ohne offene Erinnerung steht „Keine offenen Erinnerungen.“ und, mit Recht, der Anlege-Knopf.
- Am Fuß steht „Alle Erinnerungen →“ (Modul, Ansicht „Offen“).
- Die Daten kommen aus dem Fach, das Überblick und Modul schon lesen (`einsatzKeys.erinnerungenPhase(id, 'offen')`).
  Es gibt keinen neuen Abruf und keinen neuen Key. Ohne Netz zeigt der Block, was vorgehalten ist.

### Doku

- Kapitel `erinnerungen`: neuer Ablauf „Eine Erinnerung von überall anlegen“ (Palette, Kürzel, ⋮
  an Meldung/Auftrag, Eingänge) und ein Absatz „In den Eingängen“. Dazu zwei neue Bilder: Dialog
  mit Bezug und Block in den Eingängen.
- Kapitel `meldungen` und `auftraege-befehle`: je ein Satz zum ⋮-Eintrag.
- Kapitel `einsatz-oberflaeche`: Kürzel Strg+Shift+E. Kapitel `benachrichtigungen` bzw. die Stelle,
  die die Klappfläche der Eingänge beschreibt: der Block.
- Schulungsdeck und Leitfaden berührt das erst beim nächsten Leitfaden-Lauf. Hier wird nichts
  angepasst.

## Prüfung

- Vitest: Provider und Hook (Recht, Bezug, Kürzel inkl. Fokuskarte, kein Auslösen bei offener
  Palette), Palettenzeile (Recht, Kürzelmarke, Wächter-Zweig), ⋮-Einträge an Meldung und Auftrag,
  Block in den Eingängen (Auswahl, Reihenfolge, getragene Fristen fehlen, Knöpfe nur mit Recht).
- e2e: ein Lauf „Erinnerung aus Meldung anlegen → Bezug an der Karte im Modul“ und „Block in den
  Eingängen zeigt fällige Erinnerung, Erledigt nimmt sie heraus“. Kopf-Wächter bei 820, 1024 und
  1280 px bleiben grün, weil keine neue Zelle dazukommt.
- Bilder der Änderung: Dialog mit Bezug (hell), Block in den Eingängen (hell, dunkel), Palette mit
  Zeile, Handy-Blatt.

## Dem Bauenden überlassen

- Ob der Hörer für das Kürzel im `CommandPaletteProvider` oder im Dialog-Provider sitzt. Er muss
  „nicht bei offener Palette“ und `isComposing` beachten.
- Die genaue Kürzung des vorgeschlagenen Titels (Länge wie bei der Wiedervorlage).
- Wie der Wächter `schnellaktionen.guard.test.ts` den Dialog-Zweig ausdrückt (eigenes Feld statt
  `parameter`).
