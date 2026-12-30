# Dialoge, Modale, Schubladen, Rückfragen

Entwurf vom 23.12.2026. Kein Produktcode. Dateien ohne Pfad liegen unter `frontend/src/`; in den Tabellen steht nur der Dateiname mit Zeile, er ist eindeutig. „Doku“ sind Bilder unter `docs/anwender/bilder/`, „fuekw“ und „handy“ die Aufnahmen dieses Durchgangs (`shots/`). In Skizzen ist `[[ … ]]` die eine helle Haupttaste, `[ … ]` jede andere, `_…_` am Ort änderbar.

## Kern

1. Von 309 Fensterstellen bleiben 6 als echte Unterbrechung, und nur zwei Fragen davon sperren den Schirm: „Sitzung beendet“ und „Anderer Benutzer angemeldet“.
2. Was man gerade beantwortet, bleibt sichtbar: 191 Stellen arbeiten direkt an der Sache, 80 in einer Fläche daneben, 16 als eigene Seite, 16 entfallen ganz.
3. Kein Fenster verdeckt mehr einen Alarm, das Übungsband, die Verbindung oder die Uhr.
4. „Eingaben verwerfen?“ gibt es nicht mehr. Schließen verwirft nie; Angefangenes liegt an seiner Sache und lässt sich fortsetzen.
5. Unumkehrbares fragt dort nach, wo die Taste war. Der Knopf nennt Handlung, Sache und Folge, und ein Doppeltipp löst nichts aus.
6. Alles Umkehrbare gilt sofort und trägt „Rückgängig“.

## 1. Regeln, nach denen entschieden wird

Die Fragen werden von oben nach unten gestellt. Die erste, die zutrifft, entscheidet.

| Nr. | Frage | Urteil |
| --- | --- | --- |
| 1 | Kann ein Vorschlag, „Rückgängig“, Selbstsicherung oder eine Quittung die Frage ersetzen? | **weg** |
| 2 | Wäre jede Arbeit auf dem Schirm falsch oder unzulässig, solange die Frage offen ist? | **echte Unterbrechung**, nur nach der Liste in Abschnitt 5 |
| 3 | Geht es um ein bis drei Angaben einer Sache, die schon dasteht? Oder um etwas Unumkehrbares an einer Sache? | **an Ort und Stelle** |
| 4 | Braucht es mehr Angaben, während Liste, Plan oder Karte daneben lesbar bleiben muss? | **seitliche Fläche** |
| 5 | Sind es mehrere Schritte, eine breite Tabelle, eine Vorschau vom Server oder eine Folge für den ganzen Einsatz? | **Schritt in der Seite** |

Dazu acht Sätze, die immer gelten:

- **Ein Alarm ist nie ein Fenster.** Er schiebt den Inhalt und verdeckt nichts (SF7).
- **Nichts wird abgedunkelt.** Wer eine Fläche offen hat, kann die Seite weiter lesen und bedienen.
- **Nie zwei Ebenen.** Höchstens eine Fläche ist offen, und aus ihr öffnet sich keine zweite. Weiteres klappt in ihr auf oder wird ein Schritt.
- **Eine Haupttaste.** Hat die Fläche eine, tritt die der Seite zurück, bis die Fläche zu ist.
- **Umkehrbar heißt: der Server kann genau zurück.** „Wieder aufnehmen mit neuem Status“ ist kein Rückgängig.
- **Die Taste nennt Verb, Sache und Ziel:** „An S3 und SEG 2 erteilen“, nie „Speichern“, „OK“ oder „Ja“.
- **Rot bedient nichts** (LL6). Die Vorsicht steckt im Satz und im zweiten Druck, nicht in der Farbe.
- **Ungewöhnliches fragt am Feld und sperrt nicht** (SF3). Ein Satz neben dem Wert, die Taste trägt ihn mit: „Trotzdem 26 h eintragen“.

## 2. Was heute bricht

- **Menge.** 309 Stellen in 215 Dateien öffnen ein Fenster oder eine Schublade, dazu 45 kleine Rückfragen am Knopf und 15 Schwebeflächen (gezählt im Code, ohne Tests und Kommentare). Darin sind einige gemeinsame Hüllen mitgezählt.
- **Alarm unter dem Fenster.** Alarmzone, Kopf und Übungsband liegen auf Ebene 100, jedes Fenster ab 1000 (`components/rahmenOben.ts:46-49`, `alarm/AlarmZone.tsx:91`, `frontend/AGENTS.md:239-240`). Kommt ein Alarm, während jemand einen Auftrag schreibt, liegt er abgedunkelt darunter und lässt sich nicht antippen. Das verstößt gegen SF7 und SF8.
- **Das Fenster verdeckt, wonach es fragt.** „Auftrag erteilen“ steht über den Aufträgen, auf die man sich bezieht (`fuekw-nacht/20-dialog-auftrag.png`). „Einheit bilden“ verdeckt die Tafel mit den Abschnitten (`fuekw-nacht/21-dialog-einheit.png`). Die Freigabe verdeckt den Text, den man freigibt (nach `11-lagebild-berichte.md`).
- **Am Handy fehlt die Taste.** Das Auftragsfenster ist länger als der Schirm. „Auftrag erteilen“ liegt unter dem Rand, zu sehen ist nur „Speichern und nächste“ mit „Strg + ↵“ (`handy-nacht/31-dialog-auftrag.png`).
- **Die Hilfe deckt den Kopf zu:** Glocke, Verbindung, Uhr (`fuekw-nacht/28-drawer-hilfe.png`). Die Suche dunkelt auch „ÜBUNG“ ab (`fuekw-nacht/25-palette.png`).
- **Frage auf Frage.** Eine kürzere Aufbewahrungsfrist öffnet nach dem ersten Fenster ein zweites (`aufbewahrung/FristPaneel.tsx:142`, `:185`), ebenso das Deaktivieren der letzten Person mit einem Recht (`pages/BenutzerPage.tsx:762`, `:793`).
- **Fragen, die nichts nützen.** „Die Sitzung auf diesem Gerät endet.“ (`auth/AbmeldenRueckfrage.tsx`) sagt nicht, ob noch Einträge auf Übertragung warten. Das wäre der einzige Grund zu fragen.
- **Rot an Rückfragen.** „Entfernen“ trägt dieselbe Farbe wie ein roter Alarm (Regel heute: `frontend/AGENTS.md:1626-1639`).
- **Ein gutes Vorbild gibt es schon:** Im Funkplan entsteht die Eingabe am Wert, höchstens eine ist offen, der Fokus kehrt zurück (`fernmeldewesen/eingabeAmOrt/EingabeAmOrt.tsx:41-55`). Nur schwebt sie noch und verdeckt Zeilen.

## 3. Die Formen

### 3.1 An Ort und Stelle

**Aufgabe:** Eine Angabe setzen oder eine Handlung auslösen, ohne die Zeile aus dem Blick zu verlieren. Alle, ständig.

Es gibt vier Spielarten. Alle schieben den Inhalt darunter nach unten und schweben nicht darüber.

**Feld am Wert.** Die Unterkante zeigt, was sich ändern lässt. Antippen oder Eingabetaste macht das Wort zum Feld, Eingabetaste übernimmt, Esc stellt den alten Wert zurück; danach steht für kurze Zeit „eigene Eingabe wieder einsetzen“.

```
Fahrer        _Beispiel, Anna_
Funkrufname   [ Florian Muster 83-2___ ]  [ Übernehmen ]   Esc: 83-1 behalten
Standort      _Deichstraße 4_
```

**Zweite Handlung.** Die Taste wird an ihrer Stelle zur Frage. „Behalten“ liegt dort, wo der Finger gerade war. Die ausführende Taste steht auf der Gegenseite und nimmt 400 ms lang nichts an (diese Sperre gibt es schon, `components/ungewoehnlichRiegel.ts:12`).

```
vorher    Weiteres    Zeit berichtigen    Drucken    Abschnitt auflösen

danach    Abschnitt Nord auflösen? 2 Einheiten kommen auf „ohne Abschnitt“.
          Das lässt sich nicht zurücknehmen.
          [ Nord auflösen ]                                        [ Behalten ]
```

- Verlangt die Handlung einen Grund, steht das Feld zwischen Satz und Taste. Die Taste sagt, was fehlt: „Grund eintragen, dann auflösen“.
- Tippt jemand woanders hin, geht die Frage zu und nichts geschieht. Ein schon geschriebener Grund bleibt liegen.
- Handschuh: beide Tasten 72 px hoch, mindestens 20 px dazwischen, am Handy untereinander mit „Behalten“ unten.
- Der Einsatzabschluss verlangt zusätzlich das Eintippen der Nummer. Das bleibt die einzige dritte Stufe im Einsatz; beim Löschersuchen bleibt das Eintippen der Kennung.

**Ziel antippen.** Verschieben, Zuordnen, Zuweisen, Verbinden: Sache wählen, Taste drücken, Ziel dort antippen, wo es steht. Ein Suchfeld und die Pfeiltasten leisten dasselbe ohne Zeigen (BT4). Ziehen bleibt ein Zusatz für die Maus.

```
Sanitätsgruppe 2 verschieben. Ziel antippen oder suchen [ ______ ]      [ Abbrechen ]
Nord  12 ->            Süd  8 ->            ohne Abschnitt  3 ->
```

**Einmal-Anzeige.** Codes, Adressen mit Schlüssel und Einmalpasswörter stehen an der Zeile, zu der sie gehören, bis jemand „Notiert“ drückt. Sie schließen sich weder durch Esc noch durch Tippen daneben. Wer die Seite verlässt, bekommt vorher den Satz: „Der Code ist danach nicht mehr zu sehen, ein neuer lässt sich jederzeit erzeugen.“ Am Handy füllt der QR-Code den Schirm unter dem Kopf, immer dunkel auf hell.

**Haupttaste:** keine helle; die Taste am Feld ist eine normale. Hell wird sie nur, wenn der nächste Schritt der Seite selbst hier liegt, etwa „Vollzug von Nr. 12 melden“.

### 3.2 Seitliche Fläche

**Aufgabe:** Etwas mit mehr als drei Angaben erfassen oder nachsehen, während die Liste, der Plan oder die Karte lesbar bleibt. Führungsstelle am Rechner, jede Schicht viele Male.

Sie ist kein neuer Kasten, sondern der Platz, an dem sonst die Akte steht. Es gibt ihn auf jeder Seite genau einmal.

```
 Stadtfest   ÜBUNG   verbunden, 3 warten             2 Alarme    Suchen      1432
 ■ UHS Turnhalle: Material kritisch, seit 1430          [ Öffnen ] [ Gesehen ]
--------------------------------------------------------------------------------
 Aufträge            offen 12, überfällig 2    |  Auftrag erteilen      Schließen
                                               |
 Nr. 11  Deich Nord sichern        SEG 1       |  An      _S3_  _SEG 2_   +
 Nr. 12  Verpflegung Halle 2       S4          |  Was     [ Sandsäcke zur Brücke ]
         Angefangen 1420: Auftrag an SEG 2    |  Bis     _1500_    Ort _Brücke_
 Nr. 13  Straße sperren            Polizei     |  Mehr Angaben
                                               |  Steht dann mit 1432 im Tagebuch.
                                               |  [[ An S3 und SEG 2 erteilen ]]
--------------------------------------------------------------------------------
 Zeitlinie   1350 Meldung    1420 Auftrag 12    |1432     1500 Ablösung Nord
```

- **Maß wie die Akte** (`05-mittel.md`): vorläufig 420 px daneben. Am Ende rechnet es der Baustein, keine Seite nennt eine Zahl. Unter 1000 px Inhaltsbreite ersetzt sie die Liste, mit Rückweg oben links. Entscheidend ist der Platz der Seite, nicht die Gerätegröße.
- **Verdeckt nie** Kopf, Übung, Alarm, Uhr und die Zeitlinie am Rechner. Kommt ein Alarm, rückt die Fläche nach unten, Eingabe und Fokus bleiben stehen.
- **Adresse und Zurück:** Die offene Fläche steht in der Adresse. Zurück im Browser schließt sie, Neuladen öffnet sie wieder.
- **Fokus:** beim Öffnen aufs erste leere Feld, beim Ansehen auf die Überschrift, beim Schließen zum Auslöser. Mit `F6` springt man zwischen Seite und Fläche (Vorschlag, Tastenbelegung nicht geprüft).
- **Schließen verwirft nie.** Esc oder „Schließen“ legen Angefangenes an die Sache, siehe Abschnitt 4. „Verwerfen“ ist eine eigene, stille Taste mit „Rückgängig“.
- **Reihe erfassen:** „Erteilen und nächster“ steht neben der Haupttaste. Was stehen bleibt, ist sichtbar gefüllt und einzeln zu leeren. Das ersetzt den Schalter „Werte behalten“ (Doku `funkplan/verbindung`). „Strg + ↵“ steht nur dort, wo es eine Tastatur gibt.
- **Haupttaste:** genau eine, unten in der Fläche, immer sichtbar. Darüber ein Satz, was ins Tagebuch kommt.

**Handy und Handschuh:** ganze Fläche unter dem Kopf, kein halbes Blatt zum Ziehen.

```
 Stadtfest  ÜBUNG   2 Alarme   1432
 < Aufträge        Auftrag erteilen
 An     _S3_  _SEG 2_   +
 Was    [ Sandsäcke zur Brücke      ]
 Bis    _1500_       Ort  _Brücke_
 Mehr Angaben
 ------------------------------------
 [[  An S3 und SEG 2 erteilen      ]]
 [ Bildschirmtastatur ]
```

Die Taste sitzt über der Bildschirmtastatur. Zeitlinie und untere Navigation treten zurück, solange die Fläche offen ist (HH6). Mit Handschuh stehen nur Pflichtangaben offen, je Zeile eine.

### 3.3 Schritt in der Seite

**Aufgabe:** Etwas Großes oder Seltenes in Ruhe tun: Einsatz anlegen, abschließen, Stammdaten einlesen, Löschersuchen. Einsatzleitung oder Verwaltung, wenige Male.

```
 Stammdaten >  Einlesen          1 Datei  -  2 Prüfen  -  3 Ergebnis
 Noch nichts geändert.
 34 neu, 12 geändert, 3 unklar
 83-2   Kennzeichen   MUS-RK 832 -> MUS-RK 833      [ Neu ]  [ Bestand ]
 Zurück zur Datei                               [[ 46 Einträge übernehmen ]]
```

- Eigene Adresse, ganze Breite. Der Stand steht in Worten da: „Noch nichts geändert“, dann „46 übernommen um 1432“.
- „Zurück“ behält alle Entscheidungen. Kommt die Vorschau vom Server und ist inzwischen veraltet, sagt der letzte Schritt das und rechnet neu, bevor er schreibt.
- **Haupttaste:** nennt Menge oder Folge. Kopf, Alarme und im Einsatz die Zeitlinie bleiben.
- **Handy:** ein Schritt je Schirm. Breite Tabellen werden zu Paaren aus „jetzt“ und „neu“.

### 3.4 Echte Unterbrechung

Die Liste ist geschlossen, siehe Abschnitt 5. Der Schirm ist blickdicht statt abgedunkelt, denn dahinter stehen womöglich Namen von Betroffenen (MP10).

```
                 Sitzung beendet um 1432
                 Der angefangene Auftrag liegt auf diesem Gerät.
                 3 Einträge warten noch auf Übertragung.
                 Beim Ende standen 2 Alarme an, Neues kommt erst nach dem Anmelden.
                 Die Seite dahinter bleibt noch 12 Minuten erhalten.
                 Weiter als Muster, Ida     Passwort [ __________ ]
                 [[ Weiterarbeiten ]]       Als jemand anderes anmelden
```

Ob ein Einsatzname, das Wort „ÜBUNG“ und die Uhr stehen bleiben, folgt SF8: ja, sie sind keine personenbezogenen Daten. Alarme stehen als Zahl vom Zeitpunkt des Endes da, ohne Inhalt: Ohne Anmeldung liefert der Server nichts Neues. Das muss der Satz sagen, sonst wiegt die Zahl in Sicherheit.

### 3.5 Weg

**Aufgabe:** die Frage gar nicht erst stellen. Vier Mittel ersetzen sie:

| Mittel | Beispiel |
| --- | --- |
| „Rückgängig“ in der Quittung und am Eintrag | Einheit entlassen, zehn Minuten |
| Angefangenes bleibt liegen | „Eingaben verwerfen?“ |
| Das Ding entsteht sofort und trägt sein Feld bei sich | neuer Befehlsentwurf |
| Der zweite Kasten wird zum Teil der Seite | Navigation, Gliederung, Person |

Die Quittung steht unten an der Handlung, nicht als Wolke oben rechts: „Sanitätsgruppe 2 entlassen, 1432. Rückgängig“.

## 4. Was für alle Flächen gilt

**Angefangenes.** Jede Eingabe sichert sich selbst, je Person, Einsatz und Sache.

- Es steht dort, wo es hingehört: an der Zeile „Angefangen 1420: Auftrag an SEG 2“ mit „Weiter“ und „Verwerfen“. Eine neue Sache liegt oben in ihrer Liste.
- Angaben zu Betroffenen, Passwörter und Schlüssel liegen nur im Arbeitsspeicher dieses Fensters und überleben kein Neuladen. Alles andere liegt auf dem Gerät.
- Beim Abmelden wird Angefangenes geräumt (TE4), die Warteschlange nicht (BE7). Die zweite Handlung nennt beides getrennt: was verloren geht und was noch wartet.
- Weiterblättern bleibt möglich, während etwas angefangen ist. So legt es `04-kraefte.md` fest; `07-betroffene.md` hält den Seitenblick dagegen fest und müsste folgen.

**Zustände**

| Zustand | Was die Fläche zeigt |
| --- | --- |
| leer | Pflichtangaben zuerst, Vorschläge aus dem Einsatz als antippbare Wörter; die Taste nennt, was fehlt |
| lädt | Aufbau und Taste sofort, Auswahllisten füllen sich; Tippen geht ab dem ersten Moment |
| überträgt | Taste gedrückt, „wird übertragen“; die Fläche bleibt offen und schließt erst mit der Quittung |
| gescheitert | Grund an der Taste oder am Feld, Eingaben stehen noch da |
| Netz weg | vormerkbar: Taste heißt „Vormerken“ und nennt die Uhrzeit. Nicht vormerkbar: Der Grund steht schon am Auslöser, vor dem Öffnen (NW4) |
| kein Recht | keine Unterkante, kein Auslöser; wer ihn erwartet, liest den Grund am Ort |
| viele Einträge | Auswahl wird zum Suchfeld mit den zuletzt genutzten zuerst |
| Wert inzwischen geändert | Zeile am Feld, die eigene Eingabe bleibt stehen, siehe unten |
| Sache inzwischen storniert | „Von Beispiel um 1428 storniert“, Tasten gesperrt, Getipptes lesbar und kopierbar (MP5) |
| Alarm kommt | rückt oben ein, schiebt den Inhalt, nimmt weder Fokus noch Eingabe |
| Einsatz abgeschlossen | Lesestand mit Satz; Angefangenes bleibt lesbar |

**Zwischenzeitlich geändert** ist heute an vier Stellen ein Fenster. Künftig:

```
Stärke   [ 0/1/8//9 ]   Beispiel hat um 1431 „0/1/7//8“ eingetragen.
                        [ Meinen Wert übernehmen ]     [ Diesen lassen ]
```

**Gerade in Arbeit** (MP4, nachgetragen beim Abgleich). Ändert eine andere Person dieselbe Angabe, steht es am Feld, bevor man tippt:

```
Einsatzstichwort   _MANV 10_            S2, Beispiel ändert das gerade
```

- Ein Hinweis, keine Sperre. Das Feld bleibt bedienbar; schreiben beide, gilt „Zwischenzeitlich geändert“.
- Der Platz ist freigehalten, nichts springt (MP2, `regeln/d-bedienung-2.md`, Zeile 97). Bei mehreren: „Beispiel und 2 weitere“. Dasselbe Konto in einem anderen Fenster wird so benannt.
- Ohne Netz steht nichts da, denn der Stand wäre geraten (`live/praesenz.ts`).
- Heute gibt es das an drei Stellen: Einsatzdaten, Führungsstelle, Kopf der Einheit (`EinsatzdatenPage`, `EinsatzleiterAngabe`, `einheit/EinheitKopf`). Künftig trägt es der Baustein `Feld` in jeder Akte. Dafür braucht der Server je neue Sache eine feste Feldliste (ADR-0074). Am gekoppelten Gerät gibt es das nicht, die ADR verbietet es.

**Zeitlinie.** Eine offene Fläche setzt eine Marke für ihre Zeit („Bis 1500“), solange sie offen ist. Nach dem Absenden wird daraus ein Ereignis. Abgebrochenes hinterlässt keine Spur. Eine zweite Handlung zeigt nichts, bis sie ausgeführt ist.

## 5. Echte Unterbrechungen, geschlossene Liste

| Unterbrechung | Warum nichts anderes geht | Ausgang |
| --- | --- | --- |
| Sitzung beendet | Niemand ist angemeldet; jede Eingabe hätte keinen Absender | „Weiterarbeiten“, genau dorthin zurück; „Als jemand anderes anmelden“ verwirft und sagt das |
| Anderer Benutzer angemeldet | Der Schirm zeigt Rechte und Entwürfe einer anderen Person | „Als Beispiel, Moritz neu laden“; nennt vorher, was offen ist |
| Verlassen mit nicht Sicherbarem | Angaben zu Betroffenen oder ein Geheimnis gingen sonst verloren | „Weiter eintragen“ oder „Verwerfen und gehen“ |

Die dritte sperrt nur das Verlassen, nicht den Schirm. Innerhalb der App erscheint sie als Zeile an der Fläche. Beim Schließen des Browserfensters fragt der Browser selbst, seinen Wortlaut können wir nicht bestimmen. Neue Einträge in dieser Liste brauchen eine Entscheidung.

Ausdrücklich **nicht** auf der Liste: Alarm, Netzausfall, Konflikt, Fehler vom Server, neue Version der App, Ablauf der Anmeldung in einer Stunde, Einmal-Codes, Einsatzabschluss, Notübernahme der Führung.

## 6. Zählung

| Urteil | Fensterstellen |
| --- | --- |
| an Ort und Stelle | 191, davon 72 als zweite Handlung |
| seitliche Fläche | 80 |
| Schritt in der Seite | 16 |
| weg | 16 |
| echte Unterbrechung | 6, das sind drei verschiedene Fragen |
| **zusammen** | **309** |

Gezählt ist jede Stelle im Code, die ein Fenster zeichnet, auch gemeinsame Hüllen. Eine Hülle steht für mehrere Fragen, etwa die der Kataloge für vier. Die Zahl der Fragen, die ein Mensch sieht, ist deshalb eine andere.

## 7. Jeder Dialog, eine Zeile

### 7.1 Führung, Aufträge, Befehle, Berichte

Einzelheiten in `01-fuehrung-handeln.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Auftrag erteilen | seitliche Fläche | Bogen rechts neben der Auftragsliste, „An 2 Empfänger erteilen“ | `AuftragErteilenDialog:73` |
| Auftrag aus Meldung, aus Chat | seitliche Fläche | derselbe Bogen, vorbelegt; der Wortlaut der Quelle bleibt daneben stehen | `AuftragErteilenModal:62`, `HeraufstufenAuftragModal:55` |
| Auftrag aus Tagebucheintrag | an Ort und Stelle | Zeile am geöffneten Eintrag; „Weitere Angaben“ öffnet den Bogen | `AuftragAusEtbModal:52` |
| Auftrag aufheben | an Ort und Stelle | zweite Handlung in der Akte, Grund bleibt Pflicht | `AuftragAufhebenDialog:38` |
| Vollzug melden | an Ort und Stelle | Textfeld unter dem nächsten Schritt, „Vollzug von Nr. 12 melden“ | `VollzugMeldenModal:80` |
| Neuer Befehlsentwurf | weg | ein leerer Entwurf öffnet sofort; Schema und Titel stehen in seinem Kopf | `BefehlListe:343` |
| Freigeben (Befehl, Lagebericht) | an Ort und Stelle | Prüfung steht immer am Rand, die Freigabe ist dort die zweite Handlung; ändert sich die Zahl der Links oder Monitore, steht das an der Taste | `FreigabeDialog:85` |
| Abschnitt leeren | weg | sofort leer, „Rückgängig“ am Abschnitt, solange der Entwurf offen ist | `DokumentEntwurf:347` |
| Übernahme ersetzt vorhandenen Text | an Ort und Stelle | alter und neuer Text untereinander: „Ersetzen“ oder „Anhängen“ | `AbschnittUebernahme:150` |
| Lagebesprechung abschließen | seitliche Fläche | rechte Spalte der Lagebesprechung, Entschluss und Aufträge daraus zusammen | `LagebesprechungModal:86` |
| Neue Erinnerung | an Ort und Stelle | eine Zeile in „Termine“, dieselbe an Meldung und Eintrag | `ErinnerungAnlegen:295` |
| Senden (E-Mail, Fax, Matrix, Threema) | seitliche Fläche | Empfängerliste neben der Vorschau; „An 3 Stellen senden“ fragt am Ort ein zweites Mal | `SendenDialog:223` |

### 7.2 Tagebuch, Meldungen, Lagemeldungen, Chat, Infotelefon

Einzelheiten in `02-etb.md` und `12-kommunikation.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Baustein einsetzen | weg | Lücken stehen als Felder im Text, Tab springt weiter | `BausteinPlatzhalterModal:46` |
| Wiedervorlage anlegen | an Ort und Stelle | Zeitflächen am Eintrag, ein Griff | `WiedervorlageModal:117` |
| Entwurf verwerfen (Tagebuch) | weg | Beiseitegelegtes geht sofort weg und kommt mit „Rückgängig“ wieder | `EtbEntwurfsTabs:330` |
| Meldung erfassen, Vorschlag übernehmen, Lagemeldung erfassen | an Ort und Stelle | Schreibzeile, die auf jeder Einsatzseite steht; ein Vorschlag wird in seiner Akte ergänzt und übernommen | `MeldungFormular:642` |
| In die Lage übernehmen | an Ort und Stelle | klappt in der Akte der Meldung auf; Ort setzen wie „Auf Karte wählen“ | `LagerelevantModal:70` |
| Mit Auftrag verknüpfen | an Ort und Stelle | Suchfeld in der Zeile „Auftrag“ der Meldung | `AuftragVerknuepfenModal:91` |
| Meldung auf „Erledigt“ setzen | weg | sofort, „Rückgängig“ an der Zeile, später „Zurück auf Neu“ | `MeldungKarte:620` |
| Aus der Lage nehmen | an Ort und Stelle | zweite Handlung an der Karte | `MeldungKarte:631` |
| Nachricht bearbeiten | an Ort und Stelle | die Nachricht wird zum Feld | `BearbeitenModal:47` |
| Bezug setzen | an Ort und Stelle | ein Suchfeld über alle Arten an der Nachricht, statt erst Typ, dann Objekt | `BezugDialog:59` |
| Zu ETB heraufstufen | an Ort und Stelle | Eintrag mit Von, An und Wortlaut als Vorschau unter der Nachricht; Dateien abwählbar; „Ins Tagebuch eintragen“ | `HeraufstufenModal:106` |
| Neuer Kanal | an Ort und Stelle | Zeile am Ende der Kanalliste | `KanalAnlegenDialog:39` |
| Nachricht wirklich löschen | an Ort und Stelle | zweite Handlung an der Nachricht, Taste „Nachricht löschen“ statt „Ja, löschen“ | `NachrichtenStrom:483` |
| Anruf bearbeiten | an Ort und Stelle | Felder an der Zeile des Anrufs, „inzwischen geändert“ steht am Feld | `AnrufBearbeiten:83` |

### 7.3 Einsatz, Einsatzabschnitte, Dokumente, Planung

Einzelheiten in `03-einsatz-und-planung.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Neuen Einsatz anlegen | Schritt in der Seite | eigene Fläche mit Karte, Stichwort zuerst | `EinsaetzePage:727` |
| Einsatz abschließen | Schritt in der Seite | Prüfliste als Seite, Eintippen bleibt | `EinsatzAbschlussDialog:198` |
| Einsatz wieder öffnen | an Ort und Stelle | zweite Handlung auf der Seite des abgeschlossenen Einsatzes, Grund Pflicht | `EinsatzWiedereroeffnenDialog:55` |
| Programmpunkt anlegen | an Ort und Stelle | Zeile im Ablauf, Uhrzeit und Wort | `AblaufPaneel:233` |
| Abschnitt anlegen | an Ort und Stelle | neue Zeile in der Gliederung, Name genügt; der Rest steht danach rechts | `AbschnittAnlegenModal:62` |
| Verschieben unter … | an Ort und Stelle | „Umhängen“, dann das Ziel in der Gliederung antippen | `VerschiebenDialog:51` |
| Abschnitt auflösen | an Ort und Stelle | zweite Handlung in der Akte, Folge mit Zahl | `EinsatzabschnittePage:1272` |
| Dokument ablegen, Datei ablegen | seitliche Fläche | Ablagefläche neben Liste oder Akte; ziehen, einfügen, fotografieren | `DokumentAblegenModal:125`, `ErfassungsAnhangAblegenModal:81` |
| In den Eingang legen | seitliche Fläche | dieselbe Ablagefläche mit anderer Taste | `InDenEingangModal:54` |
| Dokument bearbeiten | an Ort und Stelle | Titel, Kategorie, Bezug je einzeln in der Vorschau | `DokumentBearbeitenModal:89` |
| Dokument entfernen | an Ort und Stelle | zweite Handlung in der Vorschau | `DokumentePage:544` |
| QR-Eingang für Externe | Schritt in der Seite | Anzeige über den ganzen Schirm, eigene Adresse; „Sperren“ und „Schließen“ bleiben zwei Tasten | `QrAnzeige:68` |
| Planung anlegen | seitliche Fläche | Erfassung neben der Liste der Einsätze | `PlanungAnlegenDialog:67` |
| Als Kopie anlegen | seitliche Fläche | dieselbe Erfassung, vorbelegt mit der Quelle | `PlanungKopieDialog:72` |
| In Einsatz übernehmen | Schritt in der Seite | Schritte: Vorlage, Vorschau vom Server, Ergebnis | `PlanungUebernahmeDialog:167` |
| Posten anlegen, ändern | an Ort und Stelle | am Zeilenkopf des Rasters | `PlanungPostenDialog:202` |
| Posten löschen, Planung löschen | an Ort und Stelle | zweite Handlung, nennt die Zahl der Blöcke, die mitgehen | `PlanungPostenListe:210`, `PlanungPage:285` |

### 7.4 Kräfte und Einheiten

Einzelheiten in `04-kraefte.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Einheit bilden, Untereinheit bilden | seitliche Fläche | eine Fläche mit und ohne Vorlage, kein Weiterschicken | `EinheitBildenDialog:120` |
| In Einheit …, Unterstellen unter … | an Ort und Stelle | „Verschieben“, dann das Ziel auf der Tafel antippen | `ZielWahl:64` |
| Einheit entlassen | weg | sofort, Folge steht als Satz an der Taste, „Rückgängig“ zehn Minuten; weicht die Vorschau vom Server ab, hält die Taste an | `EinheitEntlassen:58` |
| Einheit auflösen (Tafel) | an Ort und Stelle | zweite Handlung in der Akte, Folge mit Zahl | `useTafelUmgliedern:330` |
| Personal disponieren, Ad-hoc-Person | seitliche Fläche | „Personal holen“, ein Suchfeld für beides | `PersonalDisponierenModal:150`, `AdhocPersonModal:53` |
| Zeit berichtigen | an Ort und Stelle | am Ereignis, Grund Pflicht, das Alte bleibt durchgestrichen | `KraftZeitachse:544` |
| Ereignis streichen | an Ort und Stelle | zweite Handlung am Ereignis, Grund Pflicht | `KraftZeitachse:579` |
| Zeitachse nachtragen, Periode nachtragen | an Ort und Stelle | eine Zeile „Nachtragen“ mit Wahl Zeitpunkt oder Zeitraum | `KraftZeitachse:457, 493` |
| Einheit übernehmen (unangemeldet) | an Ort und Stelle | oben in der Akte der Einheit, „Übernehmen“ ist dort die Haupttaste | `EinheitUebernahme:131` |
| Schublade Gliederung, Schublade Personen | weg | die Akte hat nur noch einen Nachbarn; bei wenig Platz ein Schritt zurück zur Tafel bzw. das Suchfeld „Zuordnen“ | `EinheitDetailPage:1214, 1231` |

### 7.5 Fahrzeuge, Material, Nachforderungen, Bereitstellungsraum

Einzelheiten in `05-mittel.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Fahrzeuge disponieren, Ad-hoc-Fahrzeug | seitliche Fläche | „Fahrzeuge holen“, ein Suchfeld für beides | `FahrzeugeDisponierenModal:130`, `FahrzeugePage:1864` |
| Angaben des Fahrzeugs | an Ort und Stelle | jede Angabe einzeln in der Fahrzeugakte | `FahrzeugAngabenDialog:58` |
| Als eigene Einheit führen | an Ort und Stelle | Abschnitt „Einheit“ der Fahrzeugakte, Name vorbelegt mit dem Funkrufnamen | `EigeneEinheitDialog:108` |
| Personal der Einheit übernehmen | an Ort und Stelle | Vorschlag im Abschnitt „Besatzung“, „4 Kräfte auf 83-1 setzen“ | `BesatzungUebernehmenDialog:117` |
| Ortung koppeln | an Ort und Stelle | Zeile „Ortung“ der Akte, Auswahl der Kennungen mit Alter; Org-Schalter aus: Satz statt Liste | `OrtungKoppelnDialog:212` |
| Fahrzeug stornieren, Material stornieren | an Ort und Stelle | zweite Handlung in der Akte. Der Server kann zurück, setzt aber den Status neu (`src/routes/einsatz_fahrzeug.rs:1017-1019`) | `FahrzeugePage:1801`, `MaterialPage:1304` |
| Material disponieren, Ad-hoc-Material | seitliche Fläche | „Material holen“, ein Suchfeld für beides | `MaterialPage:1388`, `MaterialAdhocDialog:133` |
| Material hierher | an Ort und Stelle | Menge am Treffer des Suchfelds, „200 Sandsäcke hierher“ | `MaterialHierherModal:67` |
| Ausgeben, Rücknahme, Menge, Aufteilen | an Ort und Stelle | ein Zähler in der Materialakte | `MaterialAusgabeModal:100`, `MaterialMengeModal:52`, `MaterialAufteilenModal:90` |
| Angaben zum Material | an Ort und Stelle | jede Angabe einzeln in der Akte | `MaterialAngabenModal:99` |
| Eintreffen einer Nachforderung | an Ort und Stelle | Schritt „Wer ist da?“ in der Akte der Nachforderung | `EintreffenModal:259` |
| Als Einheit, als Material übernehmen, Posten zuordnen | an Ort und Stelle | derselbe Schritt „Wer ist da?“ | `EinheitUebernahmeModal:160`, `MaterialUebernahmeModal:87`, `PostenZuordnenModal:74` |
| Nachforderung ablehnen, zurückziehen | an Ort und Stelle | zweite Handlung in der Akte, Grund wie heute | `NachforderungenPage:1351, 1382` |
| Eintreffen buchen | an Ort und Stelle | an der Zeile „kommt“; Unangemeldetes über das Suchfeld der Tafel, am Gerät ganze Fläche | `EintreffenDialog:871` |
| Abrufen, Verlegen | an Ort und Stelle | an der Zeile, Ziel antippen | `AbrufDialog:129`, `VerlegenDialog:96` |
| Bereitstellungsraum anlegen | an Ort und Stelle | neue Spalte der Tafel, Name genügt | `BrAnlegenModal:33` |

### 7.6 Ablösung, Schichtplan, Verpflegung

Einzelheiten in `06-zeitplaene.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Schicht beginnen, vollziehen, planen, Schichtlänge | seitliche Fläche | Akte der Schicht neben dem Plan, als Satz mit antippbaren Teilen | `AbloesungDialoge:162, 601, 818, 956` |
| Dienst und Ruhe | an Ort und Stelle | Zeilen in der Einrichtung des Einsatzes und in den Stammdaten | `GrenzwerteModal:54` |
| Schichtmodell anlegen, bearbeiten | seitliche Fläche | Akte in den Stammdaten | `SchichtmodellModal:99` |
| Block anlegen, bearbeiten | seitliche Fläche | Akte neben dem Plan, der Block bleibt sichtbar | `SchichtplanBlockDialog:346` |
| Block löschen (Rechtsklick) | an Ort und Stelle | zweite Handlung am Block | `blockMenue:116` |
| Blöcke erzeugen | seitliche Fläche | Ergebnis steht umrandet im Plan, bevor man es anlegt | `SchichtenErzeugenDialog:116` |
| Wechsel (Schichtplan) | seitliche Fläche | dieselbe Akte der Schicht | `SchichtplanWechselDialog:153` |
| Schichtplan einlesen | Schritt in der Seite | Schritte: Datei, Vorschau, Ergebnis | `SchichtplanEinlesen:146` |
| Helfer anlegen, bearbeiten | an Ort und Stelle | Zeile in der Personenleiste | `HelferListe:100` |
| Helfer löschen | an Ort und Stelle | zweite Handlung in der Personenleiste | `HelferListe:396` |
| Zeitfenster anlegen | an Ort und Stelle | „Mahlzeit planen“ als Zeile unter dem Band | `VerpflegungDialoge:417` |
| Ausgabe nachtragen | an Ort und Stelle | Zeile unter der Mahlzeit | `VerpflegungDialoge:616` |
| Ausgabe zurücknehmen, Zeitfenster löschen, Stelle auflösen oder stornieren | an Ort und Stelle | zweite Handlung an der Stelle (eine Hülle, drei Fragen, Tabelle Rückfragen) | `VerpflegungDialoge:768` |
| Menge zählen (Ausgabe, Gerät) | an Ort und Stelle | Ziffernblock an der Stelle der Zähltasten | `AusgabeAnsicht:1296`, `MaterialZaehlSeite:416` |
| Verpflegungsstelle anlegen, bearbeiten | seitliche Fläche | Akte der Stelle | `StelleDialog:140` |

### 7.7 Betroffene

Einzelheiten in `07-betroffene.md`. Für jede Zeile gilt: Öffnen aus der Liste lädt die Akte nicht (PD1).

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Betroffene erfassen, Vermisst melden | seitliche Fläche | eine Erfassung mit Wahl des Falls, Liste bleibt sichtbar | `PersonErfassungModal:157` |
| Versorgt und entlassen | seitliche Fläche | ein Fall derselben Erfassung | `LeichterFallModal:353` |
| Sichtung erfassen | an Ort und Stelle | sechs Flächen im Seitenblick und in der Akte | `SichtungDialog:99` |
| Verbleib erfassen | an Ort und Stelle | an der Stelle des nächsten Schritts | `VerbleibErfassung:325` |
| Übergabe quittieren | an Ort und Stelle | ebenso, „Übergabe von R-009 quittieren“ | `UebergabeQuittieren:129` |
| In UHS aufnehmen, Verlegen | an Ort und Stelle | ebenso; in der Hilfsstelle Person antippen, Platz antippen | `ZuweisungsDialoge:201` |
| Bezug hinzufügen | an Ort und Stelle | Suchfeld in der Zeile „Bezug“ der Akte | `ZuweisungsDialoge:354` |
| Zielklinik eintragen | an Ort und Stelle | Feld in der gerade vorgelesenen Zeile | `AnmeldeAnsicht:246` |
| Abgleich vorschlagen | an Ort und Stelle | Vermisste und Angetroffene stehen nebeneinander, Paar antippen | `AbgleichVorschlagModal:43` |
| Status setzen | an Ort und Stelle | zweite Handlung unter „Mehr“, mit Nummer und Name | `PersonenDetailPage:1005` |
| Person stornieren | an Ort und Stelle | zweite Handlung unter „Mehr“, mit Nummer und Name | `PersonenDetailPage:1041` |
| Schublade Person | weg | Seitenblick aus dem Listenstand, „Akte öffnen“ ist der bewusste Schritt | `PersonDetailDrawer:28` |
| PASS-Liste | Schritt in der Seite | „Ausgeben“, Zweck und Protokoll stehen vor der Taste | `PassListeDialog:36` |
| Listenzugriffe | Schritt in der Seite | „Ausgeben“, unterer Teil, nur für die Einsatzleitung | `ListenzugriffeDrawer:37` |

### 7.8 Hilfsstellen, Evakuierung, Betreuung, Schäden, Tiere

Einzelheiten in `08-stellen.md`, Schäden und Tiere in `09-lage-gefahren.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Unfallhilfsstelle anlegen | seitliche Fläche | Erfassung neben der Übersicht | `UhsAnlegenModal:53` |
| Patient zuweisen | an Ort und Stelle | Person antippen, Platz antippen | `Grundriss:2240` |
| Unfallhilfsstelle stornieren, auflösen | an Ort und Stelle | zweite Handlung unter „Mehr“; gesperrt mit Zahl, solange jemand dort liegt | `UhsDetailPage:555, 568` |
| Kraft zuordnen, Einheit zuordnen, Kraft erfassen | an Ort und Stelle | ein Suchfeld im Abschnitt „Kräfte“; ohne Treffer „neu aufnehmen“ | `UhsKraefte:376, 398, 422` |
| Evakuierungsbezirk anlegen | seitliche Fläche | rechte Hälfte neben der Karte, Gebiet zeichnen ohne Unterbrechung | `BetreuungDialoge:490` |
| Räumung | an Ort und Stelle | nächster Schritt an der Schrittfolge des Bezirks | `BetreuungDialoge:595` |
| Stand melden, Belegung melden | an Ort und Stelle | Zahl in der Zeile, „Melden“ | `BetreuungDialoge:631, 855` |
| Betreuungsstelle anlegen | seitliche Fläche | Erfassung neben der Übersicht | `BetreuungDialoge:669` |
| Betreuungsstelle schließen | an Ort und Stelle | zweite Handlung unter „Mehr“, mit der letzten Zahl | `BetreuungDialoge:781` |
| Bezirk oder Stelle stornieren | an Ort und Stelle | zweite Handlung unter „Mehr“ | `BetreuungDialoge:899` |
| Meldung zurücknehmen | an Ort und Stelle | zweite Handlung an der jüngsten Meldung | `MeldeVerlauf:240` |
| Anordnung aufheben | an Ort und Stelle | zweite Handlung unter „Mehr“ | `useBezirkHandlungen:332` |
| Registrieren (Haushalt) | Schritt in der Seite | ganze Fläche mit Suche „Schon hier?“ | `RegistrierMaske:168` |
| Haushalt ändern | an Ort und Stelle | Ziel an der Person wählen, „Weber, Lea zu H-24“ | `HaushaltAendernModal:77` |
| Person oder Haushalt abmelden | an Ort und Stelle | zweite Handlung im geöffneten Haushalt, Ziel freiwillig | `RegistrierungPaneel:598` |
| Posten nachfordern (Unterkunft) | an Ort und Stelle | Haken in der Liste, Adressat und Priorität darunter; ein gescheiterter Posten bleibt mit Grund stehen | `NachforderungenDialog:177` |
| Schaden erfassen | seitliche Fläche | Erfassung neben Liste oder Karte, Foto zuerst möglich | `SchadenErfassenModal:179` |
| Schaden übergeben, abschließen | an Ort und Stelle | Zeile in der Akte, „S-002 an Bauhof übergeben“; „Rückgängig“ und „Wieder öffnen“ brauchen den Server | `SchaedenDetailPage:536, 554` |
| Schaden stornieren, Tier stornieren | an Ort und Stelle | zweite Handlung unter „Mehr“, mit Kennung | `SchaedenDetailPage:577`, `TiereDetailPage:709` |
| Tier erfassen, vermisst melden | seitliche Fläche | eine Erfassung mit Wahl des Falls | `TierePage:575` |
| Verbleib eines Tiers | an Ort und Stelle | nächster Schritt der Akte | `TiereDetailPage:672` |

### 7.9 Lagekarte, Skizzen, Gefahren, Wetter

Einzelheiten in `10-karte.md`, Gefahren und Pegel in `09-lage-gefahren.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Auf Karte wählen | seitliche Fläche | kleine Karte beim Feld, Fadenkreuz, „Diesen Ort nehmen“; Koordinate tippen als Weg ohne Karte. Am Handy ganze Fläche | `KarteWaehlen:65` |
| Eigenes Zeichen | seitliche Fläche | klappt im Feld neben der Karte auf, die Karte bleibt sichtbar; Taste „Hier setzen“ | `EigenesZeichenDialog:318` |
| Lageplan als Anlage | seitliche Fläche | „Karte ausgeben“: Wahl rechts, links wird die Karte zum Blatt; „An Lagebericht 1400 anhängen“ | `LageplanAnlageDialog:208` |
| Fremdebene hinzufügen | seitliche Fläche | in „Ebenen“ unter „Amtlich und fremd“; die Ebene erscheint sofort als Vorschau | `FremdebeneDialog:133` |
| Fläche, Linie übernehmen als … | an Ort und Stelle | Arten als Flächen im Feld des gewählten Dings | `FremdebeneUebernehmenDialog:34` |
| Fremdebene umbenennen | an Ort und Stelle | Name in der Ebenenliste wird zum Feld | `FremdebenenZeilen:116` |
| Farbe der Fremdebene | an Ort und Stelle | Farbfelder klappen in der Zeile auf | `FremdebenenZeilen:137` |
| Fremdebene, Bild entfernen | an Ort und Stelle | zweite Handlung in der Zeile | `FremdebenenZeilen:155`, `Ebenenbaum:438` |
| Neue Ansicht, Ansicht umbenennen | an Ort und Stelle | Name in der Liste der Ansichten | `AnsichtSwitcher:202` |
| Ansicht löschen | an Ort und Stelle | zweite Handlung in der Liste | `AnsichtSwitcher:240` |
| Stand sichern | an Ort und Stelle | an der „jetzt“-Marke der Zeitlinie, Name vorbelegt und frei änderbar | `SnapshotLeiste:299` |
| Skizze ablegen | an Ort und Stelle | Name im Kopf der Skizze | `Skizzen:160` |
| Skizzenentwurf verwerfen | weg | sofort, „Rückgängig“; der Entwurf liegt noch auf dem Gerät | `Skizzen:180` |
| Skizze löschen | an Ort und Stelle | zweite Handlung in der Liste | `Skizzen:298` |
| Skizze umbenennen | an Ort und Stelle | Name in der Liste wird zum Feld | `Skizzen:332` |
| Skizze in Einsatz, in Planung übernehmen | seitliche Fläche | Ziel wählen neben der Karte, „ÜBUNG“ steht an jedem Übungseinsatz | `Skizzen:371, 416` |
| Erläuterung einer Gefahr | an Ort und Stelle | rechte Spalte neben der Matrix, zusammen mit Stufe und Verlauf | `GefahrenZelleDetails:76` |
| Prognose eines Pegels | an Ort und Stelle | Zeile des Pegels klappt auf: Wert, Zeitpunkt, Vorschlag mit „Übernehmen“ | `PegelPrognoseModal:103` |

### 7.10 Fernmeldewesen

Einzelheiten in `12-kommunikation.md`, Abschnitt 7.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Eingabe am Ort (Blatt am Handy) | an Ort und Stelle | ein Feld wird am Wort bearbeitet, alles darüber hinaus in der Akte der Stelle; das Schwebefenster entfällt | `EingabeAmOrt:367` |
| Sprechgruppe bearbeiten | an Ort und Stelle | in der Zeile der Gruppe | `SprechgruppeBearbeitenDialog:94` |
| Sprechgruppe zuordnen | an Ort und Stelle | „Zuordnen“, dann Stellen im Plan antippen; Suchfeld als zweiter Weg | `SprechgruppeZuordnenDialog:107` |
| Sprechgruppe entfernen | an Ort und Stelle | zweite Handlung, nennt die Teilnehmer, die ohne Gruppe bleiben | `SprechgruppeEntfernenDialog:73` |
| Stelle hinzufügen, Einheit anlegen | an Ort und Stelle | neue Zeile unter dem Abschnitt, Name und Funkrufname | `KommunikationsplanDialoge:116`, `EinheitAnlegenModal:70` |
| Bezeichnung einer Stelle | an Ort und Stelle | der Name wird zum Feld | `KommunikationsplanDialoge:199` |
| Verbindung hinzufügen, bearbeiten | an Ort und Stelle | Mittel und Nummer in der Zeile der Stelle | `KommunikationsplanDialoge:255` |
| Stelle entfernen | an Ort und Stelle | zweite Handlung an der Zeile | `KommunikationsplanDialoge:321` |
| Ausgeben | an Ort und Stelle | klappt unter der Taste im Kopf auf: Pläne, Ausschnitt, gültig ab, Änderungen, Lücken; hat inzwischen jemand ausgegeben, steht das an der Taste „Fassung 4 ausgeben“ | `FassungAusgebenDialog:115` |
| Fassungen (Schublade am Handy) | an Ort und Stelle | klappt im Kopf auf; die gewählte Fassung trägt „nicht der Arbeitsstand“ | `useFassungAmPlan:223` |
| Skizze: Stelle, Komponente, Bereich anlegen | an Ort und Stelle | Ding erscheint in der Skizze, der Name ist schon Feld | `SkizzenDialoge:81` |
| Skizze: Art einer Verbindung | an Ort und Stelle | Arten an der Linie | `SkizzenDialoge:460` |
| Skizze: Verbinden mit … | an Ort und Stelle | „Verbinden“, dann Ziel antippen; Suchfeld als Weg mit der Tastatur | `SkizzenDialoge:554` |
| Skizze: Rückfragen | an Ort und Stelle | zweite Handlung am Ding; „Neu anordnen“ wird sofort mit „Rückgängig“, sobald die alte Lage gemerkt wird | `SkizzenDialoge:614` |

### 7.11 Stammdaten, Karten und Organisation

Schreibtisch, Einzelheiten in `14-verwaltung.md`. Hier trägt die Form „Bestand mit Akte“: Liste links, der gewählte Eintrag rechts, jede Angabe einzeln.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Fahrzeug, Material, Person anlegen und bearbeiten | seitliche Fläche | Akte neben dem Bestand; Anlegen als Reihe mit „und nächstes“ | `FahrzeugFormModal:91`, `MaterialFormModal:105`, `PersonalFormModal:108` |
| Externe Stelle, Sprechgruppe anlegen und bearbeiten | seitliche Fläche | ebenso | `ExterneStelleFormModal:148`, `SprechgruppeFormModal:68` |
| Einheiten-Vorlage, Einsatz-Vorlage | seitliche Fläche | ebenso | `EinheitVorlageFormModal:73`, `EinsatzVorlageFormModal:150` |
| Baustein, Begriff, Mahlzeit | seitliche Fläche | ebenso; beim Begriff steht das Zeichen groß daneben | `EtbBausteinFormModal:72`, `ZeichenBegriffFormModal:191`, `MahlzeitDialog:133` |
| Status, Qualifikation, Einheitentyp bearbeiten | an Ort und Stelle | kurze Kataloge in der Zeile (eine Hülle, vier Kataloge) | `KatalogVerwaltung:245` |
| Externe Stelle, Sprechgruppe deaktivieren | weg | ausschalten wirkt sofort mit „Rückgängig“; der Server muss dafür wieder einschalten können | `ExterneStellenTab:319`, `SprechgruppenTab:304` |
| Schichtmodell löschen | an Ort und Stelle | zweite Handlung in der Akte | `SchichtmodelleTab:303` |
| Logo entfernen | an Ort und Stelle | zweite Handlung am Bild | `OrganisationTab:342` |
| Stammdaten einlesen | Schritt in der Seite | Schritte: Datei, Vorschau mit Entscheidungen, Ergebnis | `StammdatenEinlesen:290` |
| Helfergerät sperren, entfernen, Org-QR ersetzen, widerrufen | an Ort und Stelle | zweite Handlung an der Zeile bzw. am QR. Sperren kann zurück (`src/app.rs:416`) und geht deshalb sofort mit „Rückgängig“ | `HelferGeraeteTab:497` |
| Gruppen eines Helfergeräts, Freischalten | an Ort und Stelle | Gruppen als Haken in der Zeile, „Freischalten für 2 Gruppen“ | `HelferGeraeteTab:511` |
| Helfergeräte anmelden (QR) | Schritt in der Seite | QR als eigenes Blatt, zeigen oder drucken | `HelferGeraeteTab:560` |
| Helfergruppe löschen, umbenennen | an Ort und Stelle | Name wird zum Feld; löschen als zweite Handlung | `HelferGruppenPaneel:152, 172` |
| Kartenquelle: aus Katalog, hinzufügen, bearbeiten | seitliche Fläche | eine Fläche: Katalog durchsuchen oder Adresse eintragen; Probeausschnitt daneben | `AusKatalogModal:82`, `OnlineQuelleFormModal:108` |
| Offline-Karte: Region, gebaute Region, Adresse | seitliche Fläche | „Region auf den Server holen“, eine Fläche mit drei Quellen; Fortschritt steht danach in der Liste | `OfflineRegionPicker:322`, `OfflineVorhandeneModal:93`, `OfflineDownloadUrlModal:70` |
| Demo-Lage ersetzen, entfernen | an Ort und Stelle | zweite Handlung an der Lage, Folge im Text | `DemoDatenPage:421` |
| Übungskonten (Einmalpasswörter) | an Ort und Stelle | Einmal-Anzeige an der Lage | `UebungskontenDialog:38` |
| Einsatzrolle löschen | an Ort und Stelle | zweite Handlung in der Rolle | `EinsatzrollenTab:517` |

### 7.12 Zugänge, Mitglieder, Geräte, Anbindungen

„Wer sieht diesen Einsatz?“ steht in `03-einsatz-und-planung.md`, Ansicht 9; Benutzer und Anbindungen in `14-verwaltung.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Gerät koppeln, Helfer einladen, Link für Externe | seitliche Fläche | ein Weg „Zugang geben“, am Ende die Einmal-Anzeige | `EinsatzGeraete:498`, `EinsatzHelfer:662`, `EinsatzLagebildExtern:206` |
| Code für …, Link für …, Helfer anmelden (QR) | an Ort und Stelle | Einmal-Anzeige an der Zeile des Zugangs, am Handy schirmfüllend | `EinsatzGeraete:649`, `EinsatzLagebildExtern:271`, `EinsatzHelfer:688` |
| Verlängern (Gerät, Helfer) | an Ort und Stelle | Gültigkeit in der Zeile, „+4 h“, „+12 h“, Uhrzeit | `EinsatzGeraete:603`, `EinsatzHelfer:769` |
| Widerrufen, Helfer entfernen, alle abmelden | an Ort und Stelle | zweite Handlung an der Zeile, Folge mit Zahl | `EinsatzGeraete:635`, `EinsatzHelfer:802, 816`, `EinsatzLagebildExtern:254` |
| Neue Einladung statt der alten | an Ort und Stelle | zweite Handlung am Code: „Der alte Code gilt dann nicht mehr“ | `EinsatzHelfer:546` |
| Helfer bestätigen, ändern | seitliche Fläche | Fläche neben den Wartenden; nächster Wartender ohne Umweg | `HelferBestaetigenDialog:434` |
| Helfer alarmieren | seitliche Fläche | Gruppen, Text, erreichbare Geräte; „6 Helfer alarmieren“ fragt am Ort ein zweites Mal | `HelferAlarmDialog:64` |
| Weitere Einsatzverwaltung bestimmen | an Ort und Stelle | am Hinweis „keine Einsatzverwaltung“, Grund Pflicht | `EinsatzleitungBestimmen:177` |
| Führungsstelle eines Mitglieds | an Ort und Stelle | Zelle der Zeile | `MitgliederAbschnitt:156` |
| Rolle herabstufen, ändern | an Ort und Stelle | zweite Handlung an der Zelle, vor allem bei der eigenen Rolle | `MitgliederAbschnitt:741` |
| Benutzer anlegen, bearbeiten | seitliche Fläche | Akte neben der Benutzerliste | `BenutzerPage:545, 626` |
| Anmeldungen, Passkeys eines Benutzers | seitliche Fläche | Abschnitte derselben Akte | `BenutzerPage:713, 736` |
| Benutzer deaktivieren | an Ort und Stelle | zweite Handlung in der Akte: „Kim abmelden und deaktivieren“. Die beendeten Anmeldungen kommen nicht zurück, also kein „Rückgängig“ | `BenutzerPage:762` |
| Letzte Person mit „Zugriff verwalten“, zweiten Faktor zurücksetzen | an Ort und Stelle | zweite Handlung in der Akte, nennt die betroffenen Einsätze bzw. die Folge | `BenutzerPage:793, 833` |
| Anbindung anlegen, Adapter anlegen, Webhook einrichten, Einwurf-Zugang | seitliche Fläche | Akte neben der Liste der Anbindungen | `Anbindungen:328`, `AdapterPaneel:260`, `AnbindungWebhook:352`, `EinwurfZugaenge:481` |
| Code oder Adresse mit Schlüssel | an Ort und Stelle | Einmal-Anzeige an der Zeile | `AnbindungDialoge:111`, `EinwurfZugaenge:142` |
| Widerrufen, Schlüssel wechseln, Webhook entfernen, Adapter löschen | an Ort und Stelle | zweite Handlung an der Zeile, Folge im Text | `AnbindungDialoge:169`, `EinwurfZugaenge:218`, `AnbindungWebhook:613`, `AdapterAnsicht:660` |
| Neues Ziel entfernt Geheimnisse, Ziel im lokalen Netz | an Ort und Stelle | Satz am Feld „Ziel“, die Taste nennt es: „Speichern und Geheimnisse entfernen“ | `AdapterAnsicht:611, 642` |
| Zertifikat des Ziels | an Ort und Stelle | alter und neuer Fingerabdruck am Feld nebeneinander | `AnbindungWebhook:723` |
| Skelett-Frist, Ortung einschalten | an Ort und Stelle | zweite Handlung am Feld, Folge im Text | `EinsatzDefaults:387, 459` |
| Archiv-Schlüssel eintragen, Probe, entfernen | an Ort und Stelle | Zeile je Empfänger mit eigenem Prüfstand; entfernen als zweite Handlung | `ArchivSchluessel:250, 294, 337` |

### 7.13 Aufbewahrung und Datenschutz

Schreibtisch, selten, unwiderruflich. Hier ist Langsamkeit richtig. Einzelheiten in `14-verwaltung.md`, Abschnitt 14.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Aufbewahrungsfrist ändern, verkürzen | an Ort und Stelle | am Punkt „Frist“ der Zeitlinie in der Archivakte; wird sie kürzer, ist die Taste eine zweite Handlung mit dem Löschdatum | `FristPaneel:142, 185` |
| Frist einer Datenkategorie ändern, verkürzen | an Ort und Stelle | ebenso in der Zeile der Kategorie | `KategorieFristen:219, 268` |
| Nachbereitung ändern | an Ort und Stelle | Zeile am Einsatz | `NachbereitungPaneel:109` |
| Löschersuchen: Einsatz, Person, Person im Archiv, Personensuche | Schritt in der Seite | eine Seite in Schritten: suchen (ohne Namen im Ergebnis), prüfen, Aktenzeichen und Kennung eintippen | `SchwaerzungsantragDialog:110`, `ArchivPersonAntragDialog:95`, `PersonensucheDialog:117` |
| Archiv einspielen | Schritt in der Seite | Schritte: Datei, Prüfung, Ergebnis | `ArchivEinspielen:106` |
| Einsatz wiederherstellen | an Ort und Stelle | am Einsatz, neue Frist bleibt Pflicht | `WiederherstellenDialog:76` |

### 7.14 Instanzkopplung und Führungswechsel

Koppeln steht in `14-verwaltung.md`, die Führung je Einsatz in `03-einsatz-und-planung.md`. Nichts von der Führung geht ohne Netz, und nichts wird vorgemerkt.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Notübernahme, Führung zurückholen | Schritt in der Seite | eigener Schritt mit Stand beider Seiten, Grund und benannter Taste | `FuehrungPaneel:682, 732` |
| Code für die Abgabe | an Ort und Stelle | Einmal-Anzeige in der Zeile „Geführt von“ | `FuehrungPaneel:757` |
| Einsatz beim Gegenüber | seitliche Fläche | Akte neben der Liste, bleibt offen, auch wenn der Einsatz aus der Liste fällt | `EinsaetzeBeimGegenueber:144` |
| Kopplungscode ausstellen, einlösen | seitliche Fläche | „Instanz koppeln“: zwei Fragen, dann Code zeigen oder eingeben | `InstanzkopplungSeite:575, 600` |
| Kopplungscode (Anzeige) | an Ort und Stelle | Einmal-Anzeige mit Restzeit | `InstanzkopplungSeite:776` |
| Schlüssel registrieren, bestätigen | an Ort und Stelle | Zeile des Schlüssels; Fingerabdruck groß zum Vorlesen | `InstanzkopplungSeite:750, 650` |
| Schlüssel zurückweisen, widerrufen, Kopplung widerrufen, als verloren melden | an Ort und Stelle | zweite Handlung an der Zeile, Folge im Text | `InstanzkopplungSeite:722, 884, 828, 854` |
| Konto verknüpfen, umbenennen | an Ort und Stelle | beide Konten stehen nebeneinander, Entscheidung in der Zeile | `KontoKonflikte:115, 150` |

### 7.15 Anmeldung, Profil, Gerät

Einzelheiten in `15-rahmen.md`, Abschnitte 7, 8 und Zugang. Die einzige Gruppe mit echten Unterbrechungen.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Sitzung beendet | echte Unterbrechung | bleibt: blickdicht, nicht schließbar; neu die Zahl der Alarme und der wartenden Einträge zum Zeitpunkt des Endes | `SitzungBeendetDialog:70` |
| Anderer Benutzer angemeldet | echte Unterbrechung | bleibt: eine Taste, „Als Beispiel, Moritz neu laden“; neu nennt sie, was offen ist | `BenutzerKonfliktDialog:64` |
| Anmeldung endet bald, Anmeldung erneuern | seitliche Fläche | Zeile unter dem Kopf „Anmeldung endet 2230“, ab einer Stunde vorher; „Jetzt erneuern“ öffnet die Anmeldung daneben, die Seite bleibt lesbar | `SitzungErneuernDialog:58, 74` |
| Abmelden | an Ort und Stelle | zweite Handlung im Benutzermenü bzw. in der Suche; nennt Wartendes und Angefangenes | `AbmeldenRueckfrage:56` |
| Gerät abmelden | an Ort und Stelle | zweite Handlung im Gerätemenü: „Zurück geht es nur mit einem neuen Code“ | `GeraeteMenue:127` |
| Passwort ändern, zweiten Faktor einrichten, Passkey hinzufügen | an Ort und Stelle | klappt in „Profil“ an der jeweiligen Zeile auf | `PasswortAendernDialog:54`, `TotpPasswortDialog:47`, `PasskeyHinzufuegenDialog:226` |
| Passkey entfernen | an Ort und Stelle | zweite Handlung an der Zeile | `PasskeyListe:155` |

### 7.16 Rahmen und gemeinsame Hüllen

Keine Dialoge eines Fachs, sondern die Bausteine darunter. Suche, Alarme, Verbindung und Hilfe stehen in `15-rahmen.md`.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Erfassungshülle, Anlegen-Hülle | seitliche Fläche | trägt künftig Fläche oder ganze Seite; der Formularkern (Enter, Pflicht, Serie, Prüfung) bleibt | `Erfassung:1098`, `AnlegenModal:92` |
| Eingaben verwerfen | weg | Angefangenes bleibt liegen, Abschnitt 4 | `VerlassenRueckfrage:169, 300`, `Erfassung:912` |
| Ungespeicherte Änderungen (Verlassen) | echte Unterbrechung | Rest: nur noch, wo Angefangenes nicht liegen bleiben darf oder kann, Abschnitt 5 | `VerlassenRueckfrage:100, 68`, `offeneBearbeitung:169`, `EinsatzrollenTab:179` |
| Zwischenzeitlich geändert | an Ort und Stelle | beide Werte am Feld, „Meinen übernehmen“ oder „Diesen lassen“ | `useFeldKonflikt:84`, `BearbeitbaresPaneel:371`, `SchaedenDetailPage:194`, `TiereDetailPage:244` |
| Rückfrage aus Tabelle und Karte | an Ort und Stelle | zweite Handlung in der Zeile | `datensichtKontext:74`, `kartenKontext:67` |
| Bildvorschau | seitliche Fläche | Bild neben der Akte, „Groß“ füllt den Schirm; Esc zurück | `AnhangVorschau:183` |
| Suche (Sprungpalette) | an Ort und Stelle | klappt unter dem Suchfeld im Kopf auf, dunkelt nichts ab; am Handy ganze Fläche | `CommandPalette:610` |
| Alarme und Eingänge (Schublade am Handy) | seitliche Fläche | neben der Seite, am Handy ganze Fläche; Alarme zuerst | `EingaengeKnopf:461` |
| Navigation (Schublade) | weg | Bereiche und Module stehen im Kopf, sonst öffnet der Titel das Modulblatt; am Handy Bereiche unten | `EinsatzLayout:948` |
| Hilfe | seitliche Fläche | steht neben dem Inhalt und verdrängt ihn; heute deckt sie Glocke, Uhr und Übungsband zu | `HilfeSeitenleiste:66`, `HilfeSeitenleisteProvider:105, 184` |
| Nicht übertragene Einträge | seitliche Fläche | Blatt zur Verbindung, vom Wort „3 warten“ an der Uhr erreichbar; je Eintrag Grund und Taste | `OfflineRecoveryDrawer:517` |

## 8. Kleine Rückfragen und Schwebeflächen

**45 Rückfragen am Knopf** (heute eine rote Wolke mit „Abbrechen“). Die Wolke entfällt überall. Wo der Server genau zurück kann, entfällt auch die Frage.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Wechsel zurücknehmen; Übernahme aus Nachforderung stornieren | an Ort und Stelle | zweite Handlung in der Akte: Es ist selbst schon die Rücknahme | `SchichtplanWechselDialog:282`, `EinheitUebernahmeStorno:47` |
| Auftrag abnehmen, Empfang quittieren, Empfang einer Meldung bestätigen | an Ort und Stelle | zweite Handlung, bis es einen Rückweg gibt; „mit deinem Namen und Uhrzeit“ steht an der Taste | `AuftragTeile:462`, `EmpfaengerQuittung:224`, `MeldungKarte:579` |
| Block, Programmpunkt, Einheit, Mitglied, Kraft (Stornieren), Bereitstellungsraum beenden | an Ort und Stelle | zweite Handlung an Zeile oder Akte | `SchichtplanBlockDialog:509`, `AblaufPaneel:343`, `EinheitDetailPage:1177`, `MitgliederAbschnitt:507`, `EinsatzkraftPage:829`, `BeendenAbschnitt:82` |
| Unangemeldete Einheit abweisen, Helfer-Alarm beenden | an Ort und Stelle | zweite Handlung | `EinheitUebernahme:104`, `HelferAlarmPaneel:141` |
| Datei, Dokument, Eingang, Anlage, Plan der Hilfsstelle entfernen | an Ort und Stelle | zweite Handlung, bis Entferntes am Server zurückgeholt werden kann; dann weg | `ErfassungsAnhaenge:252`, `DokumentePage:229`, `EingangFlaeche:90`, `DokumentAnlagen:237`, `UhsPlanPaneel:284` |
| Vorschlag verwerfen, alle Vorschläge einer Quelle verwerfen | an Ort und Stelle | zweite Handlung mit Zahl | `MeldungVorschlaege:231, 283` |
| Zeichen, Fläche, Zone auf der Karte | an Ort und Stelle | zweite Handlung, nur wo etwas verloren geht; „Von der Karte nehmen“ sofort | `FreiesZeichenInspector:430`, `Inspector:396`, `ZonenInspector:611` |
| Maßnahme aufheben | an Ort und Stelle | zweite Handlung an der Zeile; bleibt im Verlauf | `PatientenkopfPaneele:549` |
| Führung übergeben, per Code abgeben, Übernahme bestätigen, widersprechen | an Ort und Stelle | zweite Handlung an „Geführt von“ mit Folge; widersprechen genügt ein Druck auf die benannte Taste | `FuehrungPaneel:154, 174, 473, 525, 551` |
| Nicht nachreichen; ohne Anhänge senden; Offline-Einträge endgültig verwerfen (vier) | an Ort und Stelle | zweite Handlung, nennt Zahl, Art und Alter | `BruchstelleListe:190`, `OfflineRecoveryDrawer:430, 449, 558, 593, 636` |
| Einmalpasswort vergeben, Geheimnis entfernen | an Ort und Stelle | zweite Handlung am Feld, danach Einmal-Anzeige | `EinmalpasswortVergeben:63`, `Geheimfeld:201` |
| Karte, Quelle, Vorlage, Stichwort, Begriff löschen | an Ort und Stelle | zweite Handlung in der Akte | `OfflineKartenVerwaltung:362`, `OnlineQuellenVerwaltung:178`, `EinsatzVorlagenTab:139`, `StichworteTab:209`, `ZeichenBegriffeTab:119` |
| Baustein, Katalogeintrag deaktivieren | weg | „Ausschalten“ sofort mit „Rückgängig“, sobald der Server wieder einschalten kann; bis dahin zweite Handlung | `EtbBausteineTab:156`, `KatalogVerwaltung:154` |
| Rückfrage aus einer Tabelle (Hülle) | an Ort und Stelle | zweite Handlung in der Zeile | `Datensicht:2835` |

**15 Schwebeflächen.** Schweben darf künftig nur, was man liest und sofort wieder schließt.

| Heute | Urteil | Künftig | Beleg |
| --- | --- | --- | --- |
| Kürzel erklärt, Bezug einer Nachricht | bleibt | kleine Erklärung am Wort, auch per Tastatur; verdeckt die eigene Zeile nicht | `KuerzelErklaerung:92`, `NachrichtenStrom:397` |
| Zeitpunkt, Zeitraum, Ortsfeld | an Ort und Stelle | klappt unter dem Feld auf und schiebt | `ZeitpunktEingabe:610`, `ZeitraumWahl:139`, `Ortsfeld:501` |
| Angabe am Ort, Eingabe im Funkplan | an Ort und Stelle | Feld am Wert statt Wolke | `InlineAngabe:947`, `EingabeAmOrt:393` |
| Sichtung in der Zeile, Frage auf der Kräftetafel | an Ort und Stelle | Flächen in der aufgeklappten Zeile | `ZeilenSichtung:156`, `Fragezeile:210` |
| Alarme und Eingänge | seitliche Fläche | dieselbe wie am Handy, verdeckt „ÜBUNG“ nicht mehr (`fuekw-nacht/27-alarm.png`) | `EingaengeKnopf:477` |
| Weitere Alarme in der Zeile | an Ort und Stelle | Alarmzone klappt auf und schiebt | `AlarmZeile:257` |
| Fassungen des Funkplans, frühere Fassungen eines Anrufs | an Ort und Stelle | klappt im Kopf bzw. im Anruf auf | `useFassungAmPlan:236`, `FruehereFassungen:116` |
| Buchstabierhilfe | seitliche Fläche | Teil der Hilfe, bleibt beim Schreiben offen | `BuchstabierHilfe:75` |
| Grund eines gesperrten Kartenknopfs | an Ort und Stelle | der Grund steht als Zeile neben dem Knopf (BT6) | `KartenUeberlagerung:468` |

Die Rückfragen bei Ungewöhnlichem im Schichtplan und bei der Ausgabe sind schon Zeilen am Ort (`SchichtplanEditor:549`, `AusgabeAnsicht:568`). Sie bleiben und werden das Vorbild.

## 9. Was wegfällt und wo es dann ist

| Entfällt | Dafür |
| --- | --- |
| Fenster über abgedunkelter Seite | Fläche, Zeile oder Seite; blickdicht nur die Liste in Abschnitt 5 |
| „Eingaben verwerfen?“ | „Angefangen …“ an der Sache, „Verwerfen“ als eigene Taste |
| Schublade Navigation | Kopf, am Handy unten |
| Schubladen Gliederung und Personen am Arbeitsplatz | Schritt zurück zur Tafel, Suchfeld „Zuordnen“ |
| Schublade Person | Seitenblick aus dem Listenstand, „Akte öffnen“ |
| Titelfenster des Befehlsentwurfs, Lückenfenster der Bausteine | Kopf des Entwurfs, Felder im Text |
| Doppelte Fenster für „ad hoc“ und „aus dem Bestand“ | ein Suchfeld je Art: Personal, Fahrzeuge, Material |
| „Werte behalten“, „Speichern und nächste“ | „… und nächster“, stehen gebliebene Werte sind sichtbar |
| Rote Tasten | Satz mit Folge und zweiter Druck |

Keine Funktion fällt weg. Jede steht in Abschnitt 7 oder 8.

## 10. Wo die Richtung nicht trägt

1. **„Genau eine Haupttaste je Ansicht“** gilt nur, wenn sie wandern darf. Bei offener Fläche gehört sie der Fläche.
2. **„Die Zeitlinie steht immer unten“** geht am Handy mit offener Bildschirmtastatur nicht. Sie muss weichen, sonst ist die Haupttaste nicht zu sehen (HH6).
3. **„Rot bedient nichts“ und die Nachbarentwürfe widersprechen sich.** `01-fuehrung-handeln.md` und `10-karte.md` färben Unumkehrbares rot, `13-geraete.md` und `14-verwaltung.md` nehmen Rot von den Tasten. Dieser Entwurf folgt LL6.
4. **Eine Form „Schritte“ fehlt** unter den zwölf Seitenformen. Einlesen, Abschließen, Übernehmen und Löschersuchen sind weder Erfassung noch Dokument.
5. **SF1 verspricht mehr, als der Server kann.** Für Storno, Löschen von Dateien und Kartendingen fehlt ein genauer Rückweg. „Reaktivieren“ setzt den Status neu (`src/routes/einsatz_fahrzeug.rs:1017-1019`). Dort bleibt die zweite Handlung.

## 11. Fragen an den Inhaber

1. Dürfen angefangene Eingaben ohne Angaben zu Betroffenen auf dem Gerät liegen bleiben, bis sich die Person abmeldet? Empfehlung: ja. Sonst bleibt „Eingaben verwerfen?“ an jeder Fläche.
2. Sollen auch Löschen und Stornieren ohne Rot auskommen? Empfehlung: ja. Dann heißt Rot auf jedem Schirm „hier brennt es“.

## 12. Nicht geprüft

- Dialoge mit Handschuh: Dafür gibt es keine Bilder. Vom Handy lag nur `31-dialog-auftrag.png` vor.
- Die meisten Dialoge kenne ich nur aus dem Code und aus 25 Bildern der Anwenderdokumentation, nicht aus der laufenden App.
- Rückwege am Server sind nur nach den Adressen in `src/app.rs` beurteilt, nicht je Fall. „Bis der Server zurück kann“ heißt: keinen passenden Weg gefunden.
- Ob sich Adresse, Zurück und offene Fläche auf jeder Seite vertragen, vor allem auf Karte und Kräftetafel.
- Alle Maße sind gerechnet oder von `05-mittel.md` übernommen, nicht am Schirm gemessen. Die Belegung von `F6` ist nicht geprüft.
- Mit `01` bis `15` sind die Zeilen nach den Fundstellen zu Fenstern und Rückfragen abgeglichen, nicht Satz für Satz.

## Gegenprüfung

- Geprüft: Jede Datei mit Fenster, Schublade, Rückfrage oder Schwebefläche steht in einer Tabelle (Suche im Code). Die 328 Fundstellen treffen vorhandene Zeilen; inhaltlich gelesen sind 14, dazu 2 Bilder (`27-alarm`, `31-dialog-auftrag`).
- Berichtigt: „Benutzer deaktivieren“ mit „Rückgängig“ brach die eigene Regel, denn die Anmeldungen bleiben beendet. Paket 14 sagt noch „sofort“.
- Berichtigt: Alarmzeile in der Skizze jetzt wie Paket 15, Zeiten in der Schreibweise der Kräfte (FS5), drei falsche Verweise auf Bedingungen.
- Berichtigt: Abmelden räumt Entwürfe, nicht die Warteschlange.
- Modern ist: kein abgedunkelter Schirm, kein „Eingaben verwerfen?“, Angefangenes liegt an der Sache.
- Zweifel: 191 Stellen „an Ort und Stelle“ schieben Inhalt. In der Kräftetafel und in langen Listen kann das springen. Das muss ein Prototyp zeigen.
