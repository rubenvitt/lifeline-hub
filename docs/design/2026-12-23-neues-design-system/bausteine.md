# Bausteine und Seitenformen

ENTWURF, 23.12.2026. Führt die 17 Pakete unter `ansichten/` und das Regelpaket `regeln/b-bausteine-und-formen.md` zusammen. Kein Produktcode, keine Regel. Wo ein Paket einen anderen Namen benutzt, gilt der Name aus dieser Datei.

## Kern

- **14 Seitenformen** statt 12. Dazu kommen „Schritte“ und „Zählfläche“; beide haben ein anderes Gerüst und werden in mehreren Paketen gebraucht.
- **35 Bausteine und 11 Fachwerkzeuge** statt heute 143 Dateien mit Oberfläche (`*.tsx` ohne Tests unter `components/`). Jeder heutige Baustein ist unten zugeordnet.
- **Eine Form gilt für einen Teil der Seite, nicht für die Seite.** Zwei Anbauten sind überall erlaubt: oben „Nächster Schritt“, daneben die Akte. Alles andere ist eine neue Form und braucht einen Grund.
- **Neben dem Inhalt gibt es genau einen Platz**, den Seitenplatz. Dort stehen Akte, Erfassung, Hilfe oder Alarme, nie zwei zugleich. Reicht die Breite nicht, ersetzt er die Liste.
- **Höchstens eine helle Taste zu jedem Zeitpunkt.** Sie wandert zur begonnenen Eingabe. Anzeige, Listen mit Reihenfolge, Einrichtung in Ruhe und reine Lese-Ansichten haben keine.
- **Der Rahmen muss kleiner werden als in Paket 15 gerechnet.** Klebt dort alles, nimmt er am Tablet 35 % der Höhe, erlaubt ist ein Viertel. Vorschlag: Die Ortszeile rollt mit.

## Belege und Lesart

- `01` bis `17` meinen die Dateien in `ansichten/`, `B` und `G` die Regelpakete. `PD1`, `HH8`, `SF7` und so weiter sind die Einsatzbedingungen, wie sie die Pakete zitieren.
- Bausteine liegen unter `frontend/src/components/`, wenn kein anderer Pfad dasteht. Verwendungen sind mit `grep` über `*.tsx` ohne Testdateien gezählt, je Datei einmal.
- `Name` in Codeschrift ist ein heutiger Baustein. **Name** in fetter Schrift ist ein neuer. Die neuen Namen sind deutsche Arbeitsnamen; technische Teile folgen beim Bau der Regel zur Bezeichner-Sprache.
- Höhen und Breiten stammen aus den Paketen und sind gerechnet, nicht am Bild gemessen.

---

## 1. Der gemeinsame Rahmen

Gilt für jede Form, solange sie nicht ausdrücklich „ohne Rahmen“ sagt.

```
 Kopf         Einsatz  ÜBUNG   Verbindung    Alarme   Suchen   Uhr      klebt
 Alarmzeile   nur bei Alarm, schiebt den Inhalt, einmal                 klebt
 Ortszeile    Titel, Module, Mehr, [[ Haupttaste ]]                     rollt mit
 ------------------------------------------------------------------------------
 Nächster Schritt   (Anbau, wo es etwas zu tun gibt)                    rollt mit
 Inhalt der Form                              | Seitenplatz             Dokument rollt,
                                              | Akte oder Erfassung     der Seitenplatz in sich
 ------------------------------------------------------------------------------
 Zeitlinie                                                              klebt
 Schreibzeile                                                           klebt
```

| | Rechner, Maus | Tablet, Handschuh | Handy, Hand | Handy, Handschuh |
| --- | --- | --- | --- | --- |
| Ziel, Schrift, Abstand | 36, 16, 8 px | 72, 20, 16 px | 48, 18, 8 px | 72, 20, 16 px |
| Bereiche | im Kopf | unten | unten, fünf | hinter „Bereiche“ |
| Module | alle in der Ortszeile, sonst Titel mit ▾ | Titel mit ▾ | Titel mit ▾ | Titel mit ▾ |
| Haupttaste | Ortszeile; bei offenem Seitenplatz in dessen Fuß | unten rechts, fest | unten, volle Breite neben „Eintragen“ | unten, volle Breite |
| Seitenplatz | neben dem Inhalt | neben dem Inhalt, wenn er passt, sonst an dessen Stelle | an Stelle des Inhalts, mit „‹ zurück“ | ebenso |
| Zeitlinie | flach oder voll | eine Zeile | eine Zeile | entfällt, in „Bereiche“ |

**Was überall gilt**

- Das Dokument rollt. Einen zweiten Rollbereich stellt nur die Seitenform. Die Seite rollt nie quer (HH8).
- Was klebt, nimmt in Ruhe höchstens ein Viertel der Höhe. Kommt ein Alarm, darf es mehr sein; dann gibt zuerst der klebende Gruppenkopf nach.
- Bei offener Bildschirmtastatur weichen Bereiche, Zeitlinie und Hinweiszeile. Kopf, Alarm und Haupttaste bleiben (`15`, Vorrang).
- Der Fokus liegt nie unter Klebendem (BT2). Nichts springt; Neues wartet mit Zahl (MP2).

**Rechnung zum Viertel**, aus den Maßen in `15`, Tabelle „Vorrang, wenn es eng wird“:

| Gerät | Klebt die Ortszeile mit | Ortszeile rollt mit |
| --- | --- | --- |
| Rechner 1440 × 900, Zeitlinie flach | 228 px, 25 % | 168 px, 19 % |
| Rechner 1440 × 900, Zeitlinie voll | 263 px, 29 % | 203 px, 23 % |
| Rechner 1366 × 768, flach | 228 px, 30 % | 168 px, 22 % |
| Tablet 1280 × 800, Handschuh | 276 px, 35 % | 188 px, 24 % |
| Handy 390 × 844, Hand | 234 px, 28 % | 178 px, 21 % |
| Handy 390 × 844, Handschuh, mit Haupttaste | 336 px, 40 % | 256 px, 30 % |

Die letzte Zeile reicht auch dann nicht. Vorschlag: Hat die Seite eine Haupttaste, stehen dort nur zwei Tasten, `[[ Haupttaste ]] [ Bereiche ]`. „Überblick“ und „Eintragen“ liegen dann im Blatt der Bereiche. Das sind 168 px, 20 %.

Der Preis: Am Rechner rollt die Haupttaste in Bestand und Tafel mit weg, solange keine Akte offen ist. Das ist vertretbar, denn dort heißt sie „anlegen“. Wo sie den Ablauf trägt (Handlung, Akte, Erfassung, Dokument, Schritte, Zählfläche), steht sie an der Sache oder im Fuß.

### Anbau „Nächster Schritt“

Eine bis drei Zeilen über dem Inhalt: was offen ist, seit wann, eine Taste. Mehr steht als Zahl dahinter. Mit Handschuh und am Handy eine Zeile und „2 weitere“. Ohne Offenes fehlt der Anbau ganz. Erlaubt in Bestand, Akte, Tafel, Plan, Strom.

### Anbau „Akte daneben“, der Seitenplatz

- Er rechnet seine Breite selbst. Keine Seite nennt eine Zahl. Richtwert 420 px; er steht daneben, solange dem Inhalt danach mindestens 580 px bleiben, zusammen also ab rund 1000 px Inhaltsbreite.
- Auf der Karte darf er schmaler sein (380 px in `10`) und steht am Handy von unten auf einem Drittel, damit die Karte sichtbar bleibt.
- „Breit“ gibt es nur beim Zusammenstellen einer Einheit (`04`).
- Die offene Fläche steht in der Adresse. Zurück schließt sie. Schließen verwirft nie. F6 wechselt zwischen Inhalt und Seitenplatz (Vorschlag aus `16`, Tastenbelegung nicht geprüft).
- Bei Personen zeigt er zuerst den **Seitenblick**: nur, was die Liste schon hat, ohne Abruf. Die Akte lädt erst auf „Akte öffnen“ (PD1).

---

## 2. Die 14 Seitenformen

Jede Tabelle nennt nur, was vom gemeinsamen Rahmen abweicht oder ihn füllt.

### 2.1 Handlung

„Was ist jetzt zu tun?“ Eine Rangliste. Jede Zeile ist eine Handlung mit Grund, Alter und Taste.

| | |
| --- | --- |
| Bereiche | Rangliste, am Rechner rechts der Stand der Lage oder die Akte; darunter Zurückgestelltes mit Zahl |
| Klebt | nur der Rahmen |
| Rollt | das Dokument, eine Spalte |
| Haupttaste | erste Taste der gewählten Zeile, ohne Wahl die der obersten |
| Rechner | Liste und rechts Akte oder Stand; Pfeile wandern, Enter drückt |
| Tablet, Handschuh | eine Spalte, Zeile 72 px, Taste rechts in der Zeile |
| Handy | eine Spalte, Taste unter dem Text in voller Breite |
| Zeitlinie | voll im Überblick, sonst flach |
| Leer | ein Satz mit Stand: „Nichts offen, Stand 2127“ (nur, wenn die Quelle geladen ist) |

### 2.2 Bestand

„Was haben wir, wo ist es?“ Viele gleiche Dinge, finden und ansehen.

| | |
| --- | --- |
| Bereiche | Nächster Schritt (wenn etwas offen ist), Fragenleiste mit Suchfeld, Liste in Gruppen, Seitenplatz |
| Klebt | der Gruppenkopf mit Summe |
| Rollt | das Dokument; der Seitenplatz in sich |
| Haupttaste | anlegen oder holen; bei offener Akte deren nächster Schritt |
| Rechner | Zeilen, auf Wunsch Spalten zum Vergleichen; Akte daneben |
| Tablet, Handschuh | Zeilen 72 px, zwei Textzeilen; Akte daneben, wenn sie passt, sonst an Stelle der Liste |
| Handy | zwei Textzeilen je Ding, Suchfeld und Fragen in einer Zeile; Akte ist eine eigene Fläche |
| Zeitlinie | flach |
| Regel | Die Fragenleiste rollt nie quer. Passt sie nicht, zeigt sie zwei Fragen und „Alle Fragen“, am Handy nur Suche und „Alle Fragen“ (Nachtrag 28.12.2026) |

Spielarten: **Gruppen nach fehlendem Schritt** (Aufträge, Nachforderungen), **Baum** (Einheiten-Vorlage), **Reihenfolge am Griff** (Listen der Verwaltung), **mit Vorschau** (Dokumente).

### 2.3 Akte

„Was ist mit diesem einen Ding?“ Eine Sache mit Stand, nächstem Schritt, Angaben und Verlauf. Dieselbe Akte steht im Seitenplatz oder als ganze Seite.

| | |
| --- | --- |
| Bereiche | Kopf (Name, Stand, seit wann), Nächster Schritt, Angaben, Verlauf, zuletzt „Beenden“ |
| Klebt | der Aktenkopf; im Seitenplatz und am Handy auch der Fuß mit der Haupttaste |
| Rollt | als Seite das Dokument, im Seitenplatz die Fläche |
| Haupttaste | der nächste Schritt der Sache; ist eine Angabe geändert, deren „Übernehmen“ |
| Rechner | als ganze Seite zwei Spalten: links Handlung und Angaben, rechts Verlauf |
| Tablet, Handschuh | eine Spalte, Angaben als Zeilen von 72 px, Verlauf zugeklappt mit Zahl |
| Handy | eine Spalte, Haupttaste unten |
| Zeitlinie | flach, die Marken der Sache treten hervor |

Spielarten: **mit Tafel** (Hilfsstelle), **mit Vergleich** (Einsatzrollen).

### 2.4 Tafel

„Wer ist wo, wer kann woanders hin?“ Verteilen auf wenige Orte.

| | |
| --- | --- |
| Bereiche | Nächster Schritt, Fragenleiste, Spalten mit Kopf und Summe, Seitenplatz |
| Klebt | die Spaltenköpfe |
| Rollt | das Dokument senkrecht; die Spalten quer in sich, spaltenweise einrastend |
| Haupttaste | bilden, aufnehmen oder buchen; sie wechselt nicht mit der bloßen Auswahl |
| Rechner | Spalten nebeneinander, Ziehen und Zielwahl |
| Tablet, Handschuh | zwei bis drei Spalten; Zielwahl ist der erste Weg, Ziehen der zweite (BT4) |
| Handy | Spalten werden zu Gruppen, die eigene ist offen; verschieben über „Verschieben“ und Liste der Ziele |
| Zeitlinie | flach |

Spielart: **hängender Baum** (Führungsorganisation, Fernmeldewesen nach Abschnitt); am Handy eingerückte Liste.

### 2.5 Strom

„Was ist geschehen?“ Einträge in der Reihenfolge der Zeit, nie geändert, nur ergänzt.

| | |
| --- | --- |
| Bereiche | Fragenleiste mit Suchfeld, Verlauf mit Tagesgrenzen, Schreibzeile oder eigenes Schreibfeld |
| Klebt | der Tageskopf und unten das Schreibfeld |
| Rollt | das Dokument; Neues wartet als „3 neue zeigen“ |
| Haupttaste | eintragen oder senden, hell erst mit Text |
| Rechner | Eintrag öffnet an seiner Stelle |
| Tablet, Handschuh | eine Zeile je Eintrag, Text ungekürzt, Aktionen erst im geöffneten Eintrag |
| Handy | Uhrzeit und Art über dem Text |
| Zeitlinie | flach, im Tagebuch zugleich der Regler für den Ausschnitt |
| Regel | Hat der Strom ein eigenes Schreibfeld (Chat), weicht die Schreibzeile |

### 2.6 Plan

„Was kommt wann?“ Zeit als Achse, links war, rechts kommt.

| | |
| --- | --- |
| Bereiche | Nächster Schritt (Pflicht), Zeitplan mit Namensspalte, Seitenplatz wo es Einzelnes zu öffnen gibt |
| Klebt | die Zeitachse oben; die Namensspalte beim Querrollen |
| Rollt | das Dokument senkrecht, der Zeitplan quer in sich |
| Haupttaste | der nächste fällige Schritt mit Name, sonst planen |
| Rechner | Ausschnitt 6 h, 12 h, Einsatz; „früher“, „später“, „Jetzt“ als Tasten |
| Tablet, Handschuh | Ausschnitt 6 h, höhere Zeilen |
| Handy | kein Raster: Liste nach Uhrzeit, „Jetzt“ als Trennlinie |
| Zeitlinie | flach, eine Klammer zeigt den Ausschnitt; voll nur bei den Terminen |

Spielarten: **Bahnen** (Ablösung, Kräfte im Verlauf), **Tagesband** (Verpflegung), **Kurven** (Wetter und Pegel), **Stränge** (Lagebild: je Strang ein Satz, war, kommt).

### 2.7 Karte

„Wo ist es, was ist drum herum?“ Die Fläche ist der Inhalt, die Liste ihr gleichwertiger Ersatz (NW6).

| | |
| --- | --- |
| Bereiche | Kartenfläche, Suche links oben, Seitenplatz für Auswahl, Setzen oder Ebenen; „Liste“ zeigt dasselbe in Worten |
| Klebt | alles; die Karte füllt den Platz zwischen den Rahmenteilen |
| Rollt | nichts; nur der Seitenplatz in sich |
| Haupttaste | „Setzen“, beim Setzen „Hier setzen“ oder der Name der Fläche |
| Rechner | Seitenplatz rechts, schmal; Tasten für Zoom rechts am Rand |
| Tablet, Handschuh | Fadenkreuz statt Tippen als Vorgabe, Zoomtasten 72 px |
| Handy | Seitenplatz von unten, ein Drittel oder ganz; Fadenkreuz |
| Zeitlinie | eine Zeile von 56 px; dort liegen die Lagestände |
| Regel | Eine offene Handlung trägt auf der Karte immer Fahne und Wort, nie nur Farbe |

Vier Größen: Ausschnitt, Ort wählen, Arbeitskarte, Anzeige. Spielart: **ohne Ort** (Fernmeldeskizze, Zeichenfläche mit derselben Bedienung).

### 2.8 Dokument

„Lesen, schreiben, freigeben, drucken.“ Ein zusammenhängender Text mit Fassungen oder ein Blatt.

| | |
| --- | --- |
| Bereiche | links Gliederung, Fassungen oder Wahl; Mitte Text oder Blatt; rechts Prüfen oder Quellen |
| Klebt | die linke Spalte und am Handy der Fuß mit der Haupttaste |
| Rollt | das Dokument |
| Haupttaste | freigeben, fortschreiben, drucken; nennt Empfänger oder Menge |
| Rechner | bis zu drei Spalten, Text höchstens rund 70 Zeichen breit |
| Tablet, Handschuh | zwei Spalten; schreiben ist hier die Ausnahme |
| Handy | eine Spalte; Gliederung als Liste über dem Text |
| Zeitlinie | flach beim Schreiben, keine beim Drucken und in der Hilfe |
| Regel | Nur das Dokument sichert sich selbst. Das Blatt ist in jedem Licht hell |

### 2.9 Erfassung

„Etwas Neues schnell und vollständig festhalten.“

| | |
| --- | --- |
| Bereiche | Pflichtfelder offen, „Weitere Angaben“ zugeklappt mit Zahl, Folge als Satz, Fuß |
| Klebt | der Fuß mit Haupttaste, darüber die Quittung des letzten Eintrags |
| Rollt | im Seitenplatz die Fläche, als ganze Seite das Dokument |
| Haupttaste | nennt Verb, Ding und Ziel; daneben „und nächster“ |
| Rechner | im Seitenplatz; ganze Fläche nur bei Einsatz anlegen, Planung anlegen, Registrierung, Unterkunft planen |
| Tablet, Handschuh | nur Pflicht offen, je Zeile eine Angabe, Wahl als Flächen von 72 px |
| Handy | ganze Fläche; Haupttaste über der Bildschirmtastatur |
| Zeitlinie | bleibt im Seitenplatz stehen; keine bei ganzer Fläche |

Spielart: **mit Ergebnis** (Unterkunft planen: rechts oder darunter rechnet das Ergebnis mit).

### 2.10 Schritte (neu)

„Etwas Großes oder Seltenes in fester Folge, mit Prüfung vor der Wirkung.“ Gebraucht in `01`, `02`, `03`, `06`, `14`, `16`.

| | |
| --- | --- |
| Bereiche | Schrittleiste mit Nummer und Wort, Stand als Satz („Noch nichts geändert“), Inhalt des Schritts, Fuß |
| Klebt | der Fuß mit „Zurück“ und Haupttaste |
| Rollt | das Dokument |
| Haupttaste | die Wirkung des Schritts mit Menge: „46 Einträge übernehmen“ |
| Rechner | ganze Breite; Unklares zuerst, Vergleich in zwei Spalten |
| Tablet, Handschuh | geht, aber ein Schritt je Schirm |
| Handy | Schrittleiste wird „Schritt 2 von 3, Prüfen“; große Tabellen zeigen nur Unklares |
| Zeitlinie | flach bei Lagebesprechung und Übergabe; keine beim Abschließen, Einlesen und in der Verwaltung |
| Regel | Eigene Adresse. „Zurück“ behält alle Entscheidungen. Die Vorschau rechnet neu, wenn sie veraltet ist |

### 2.11 Zählfläche (neu)

„Dieselbe Handlung hundertmal, ohne hinzusehen.“ Gebraucht in `06`, `13`; auch für das Eintreffen vieler denkbar (nicht geprüft).

| | |
| --- | --- |
| Bereiche | oben Stand und Rest, Mitte die Wahl (Kräfte oder Betreute), unten Zurück und die Zähltaste |
| Klebt | alles; nichts rollt |
| Haupttaste | „+1“, mindestens 72 px hoch, unten, volle Breite (HH7) |
| Rechner | dieselbe Fläche schmal in der Mitte; Leertaste zählt |
| Tablet und Handy | gleich, unabhängig vom Handschuh |
| Zeitlinie, Schreibzeile | keine |
| Regel | Gezählt wird am Gerät sofort, gebucht in Bündeln. Noch nicht Gebuchtes steht als Zahl da. Keine Bewegung bei „+1“ |

### 2.12 Anzeige

„Aus fünf Metern lesen.“ Monitor, Großbild, Lagebild für Externe, QR-Code am Schirm.

| | |
| --- | --- |
| Bereiche | höchstens drei Sätze, ein großes Bild oder Zahlen, unten Stand und Uhr |
| Klebt | alles; nichts rollt. Was nicht passt, blättert nicht, sondern fällt nach Rang weg und wird gezählt |
| Haupttaste | keine; nur vor dem Start „Anzeige starten“ |
| Größen | Zahl ab 72 px, Text ab 28 px (LL11) |
| Tablet, Handy | nur zum Einrichten; das Lagebild für Externe ist dort eine Spalte und rollt |
| Zeitlinie | groß im Bild, nicht als Leiste; keine für Externe |
| Regel | Keine Personen (PD5). Älter als zwei Minuten: gelber Rand und Wort |

### 2.13 Einrichtung

„Selten, in Ruhe, am Schreibtisch.“ Vorgaben und persönliche Einstellungen.

| | |
| --- | --- |
| Bereiche | links Abschnitte, rechts Angaben mit einem Satz, für wen sie gelten |
| Klebt | die Liste der Abschnitte |
| Rollt | das Dokument |
| Haupttaste | in Ruhe keine; an der offenen Angabe „Übernehmen“ |
| Tablet, Handschuh | geht, ohne Verdichtung |
| Handy | Abschnitte als Liste, dann je Abschnitt eine Fläche |
| Zeitlinie, Schreibzeile | keine |
| Regel | Wahl wirkt sofort, Text und Zahl mit „Übernehmen“. Kein Speichern am Seitenende |

### 2.14 Zugang

„Wer bist du, was ist dieses Gerät?“ Ohne Rahmen, weil vor der Anmeldung nichts gezeigt werden darf.

| | |
| --- | --- |
| Bereiche | eine Spalte: wo man ist, eine Frage, höchstens zwei Felder, Haupttaste, Hilfe |
| Klebt | nichts; am Handy die Haupttaste über der Tastatur |
| Haupttaste | sagt, was geschieht: „Anmelden“, „Koppeln“, „Weiterarbeiten“ |
| Rechner | Spalte links, blickdicht |
| Tablet, Handy | volle Breite |
| Regel | Kein Einsatzname, bevor das Recht feststeht. Kein zuletzt benutzter Name |

---

## 3. Die Bausteine

Jede Zeile: Zweck, Vorkommen (Pakete), was er ersetzt, Zustände. Alle Bausteine nehmen kein `style`, keine Farbe und keine Größe an (`G`). Zustände, die jeder hat: bereit, Fokus, gesperrt mit Grund.

### Rahmen

| Baustein | Zweck und Vertrag | Vorkommen | Ersetzt heute | Zustände |
| --- | --- | --- | --- | --- |
| **Kopf** | Einsatz, ÜBUNG, Verbindung, Alarme, Uhr, dazu eine Alarmzeile und eine Hinweiszeile. Nimmt keine Tasten der Seite an | alle; am Gerät eigene Fassung (`13`) | `AppLayout`, `Kopfleiste`, `Ebene1OrtKontext`, `DemoMarke`, `Datenstand`, `WarnstufenHinweis`, `BenutzerMenu`, `AnzeigeLeisten` | ruhig (Zeichen), gestört (Wort), Alarm, andere Stelle führt, Anmeldung endet, Ton blockiert |
| **Navigation** | Bereiche und Module; alle oder keiner. Titel, Rückweg, „Mehr“, Platz der Haupttaste | alle außer Zugang, Anzeige, Zählfläche | `EinsatzSeite`, `AdminPage`, `SektionHeader`, `EinstiegSwitcher`, `ListenRueckweg`, `CommandPaletteTrigger` | gesperrtes Modul mit Grund, Zähler, aktueller Ort |
| **Zeitlinie** | War, jetzt, kommt; voll, flach, Zeile, keine. Keine Personennamen | jede Einsatzseite nach Tabelle in `15` | nichts, neu | ruhig, bald, überfällig, neuer Eingang, zugeklappt |
| **Schreibzeile** | Eintrag ins ETB von jeder Seite. Enter nur mit Fokus in der Zeile | jede Einsatzseite außer Betroffene (zu), Chat, Gerät, Zählfläche | `Schnellerfassungszeile` als Eingabe für das ETB | leer, Text, mit Zeit oder Datei, vorgemerkt, Quittung |
| **Suche** | Ein Feld für Orte, Dinge, Befehle. Trägt nie etwas ein | überall mit `/` oder Strg+K | `Direkteinstieg`, die Sprungpalette unter `command-palette/`, `Fundstellen` | leer mit Vorschlägen, Treffer, nichts, ohne Netz |

### Gerüst

| Baustein | Zweck und Vertrag | Vorkommen | Ersetzt heute | Zustände |
| --- | --- | --- | --- | --- |
| **Seite** | Stellt Form, Seitenplatz und Rollbereiche. Nimmt Form, Titel, höchstens eine Haupttaste. Keine eigene Kopfzeile | alle | `ListeDetail`, `DashboardFlaeche`, `RollWiederherstellung`, `SprungZumInhalt`, `FensterRahmen`, `Stapel`, `Paneel`, `ErfassungsModal` als Hülle | Inhalt allein, mit Seitenplatz, Seitenplatz an Stelle des Inhalts |
| **Nächster Schritt** | Was offen ist, seit wann, eine Taste. Größen: Zeile in der Liste, Anbau über dem Inhalt | `01`, `03` bis `09`, `11` bis `14` | `AlarmZeile`, `SeitenAnfang` | überfällig, bald, ohne Zuständige, zurückgestellt, in Arbeit bei |
| **Ding** | Ein Ding, eine Beschreibung, drei Größen: Wort im Satz, Zeile, Block auf der Tafel. Die vierte Größe ist die Akte. Das Ding „Einsatz“ zeigt immer ÜBUNG | alle | `kennungsLink`, `Kennung`, `KennungMitZusatz`, `Klickbar`, `Sprung`, `KopierbarerText`, `Uebung`, `GeoKennzahlen` | ausgewählt, ohne Ort, entfallen, nicht mehr da |
| **Akte** | Ein Ding ganz. Kopf, nächster Schritt, Angaben, Verlauf, Beenden. Bei Personen erst der Seitenblick | `01`, `03` bis `10`, `12` bis `14` | `BeendenAbschnitt`, `StornoBanner`, `DashboardPaneel`, `ListenPaneel`, `GliederungsPaneel`, `BearbeitbaresPaneel`, `offeneBearbeitung` | Seitenblick, offen, nur lesen, storniert, von anderen geändert, nicht mehr da |

### Inhalt

| Baustein | Zweck und Vertrag | Vorkommen | Ersetzt heute | Zustände |
| --- | --- | --- | --- | --- |
| **Liste** | Zeilen in Gruppen mit Summe; auf Wunsch Spalten zum Vergleichen. Höchstens eine Taste je Zeile. Zahl aller, nicht der geladenen Zeilen | alle Bestände, `16`, `14` | `Liste`, `Datensicht`, `KatalogTabelle`, `aktionsSpalte`, `SpaltenSchalter`, `BemerkungZelle`, `Sammelbanner` | lädt, leer, gefiltert leer, „2 neue zeigen“, eine Zeile offen |
| **Tafel** | Spalten mit Summe, Blöcke darin; Spielart hängender Baum | `03`, `04`, `05`, `08`, `12`, `13` | `HaengenderBaum`, die Spalten in Kräfte und Hilfsstelle | Zielwahl läuft, Spalte voll, zu viele (kurze Blöcke) |
| **Zeitplan** | Bahnen auf einer Achse; Ist gefüllt, Soll umrandet, Ungewisses gestrichelt. Jede Aussage auch als Satz | `03`, `04`, `06`, `09`, `11` | die Raster in Ablösung und Verpflegung, `Zeichen` | nachgeführt, angehalten, Neues wartet |
| **Verlauf** | Ereignisse in Reihenfolge. Größen: Strom, Verlauf in der Akte, **Spur** als eine Bahn in der Zeile | `01`, `02`, `04`, `05`, `07`, `12`, `14` | `Zeitachseneintrag`, `StromPaneel`, `aenderungsstand`, `FeldVermerkAnzeige`, `ZumKopfKnopf` | unquittiert, quittiert, berichtigt, vorgemerkt, Neues wartet |
| **Gegenüberstellung** | Zwei Stände nebeneinander, nur Unterschiede hervorgehoben, je Zeile eine Entscheidung | `07` Abgleich, `09` Tier, `11` Fassungen, `14` Einlesen und Rollen, `10` Lagestände | `GewanderteGruende`, `useFeldKonflikt` als Bild, die Vergleiche beim Einlesen | gleich, abweichend, entschieden, veraltet |
| **Dokumenttext** | Text lesen und schreiben, mit Quellenvermerk. Sichert sich selbst | `01`, `11`, `15` | `Markdown`, `MarkdownEditor`, `DokumentEntwurf` | Entwurf mit Zeit, freigegeben, abgelöst, ein anderer schreibt |

### Angaben

| Baustein | Zweck und Vertrag | Vorkommen | Ersetzt heute | Zustände |
| --- | --- | --- | --- | --- |
| **Angabe** | Ein Wert, am Ort lesbar und änderbar. Nimmt immer den Altwert mit (MP1). Mehrere Zusammengehörige haben ein „Übernehmen“ | alle Akten, Einrichtung | `InlineAngabe`, `Datenraster`, `Feld`, `DatenfeldEingabe`, `Formularpaneel`, `GeaendertPunkt`, `angabeForm`, `SpeicherHinweis`, `SpeicherKnopf` | leer („eintragen“), unbekannt („—“), offen, Entwurf liegt, fremder Wert, ohne Recht |
| **Stand** | Wort plus Form für einen Zustand. Farbe folgt aus dem Zustand, nie als Eigenschaft | alle | `Status`, `Marke`, `StatusKnopf` | handeln, beachten, ruhig; unquittiert gefüllt, quittiert umrandet |
| **SK** | Sichtungskategorie in fester Farbe mit Kürzel. Immer gefüllt, nie vorbelegt | `07`, `08`, `10`, `13`, `17` | `SichtungsTag`, `personen/SichtungsWahl` | gesetzt, nicht gesichtet, ändert sich |
| **Zahl** | Eine Zahl mit Einheit und Quelle; mit Maßstab wird sie „x von y“ mit Balken. Führt zu ihren Gezählten | alle | `Kennzahl`, `KlappBand`, `GrossKennzahl`, `Bilanz` | bekannt, unbekannt „—“, alt mit Uhrzeit, über dem Maß |
| **Zeit** | Uhrzeit, Dauer, Frist in einer Schreibweise; Datum nur, wenn nicht heute | alle | die verstreuten Zeitformate unter `anzeige/` | vergangen, läuft, bald, überfällig |
| **Diagramm** | Vier Arten: Anteil, Kurve, Säulen, Zerlegung. Beschriftet am Bild, ohne Legende. Maß gehört zu Zahl, Spur zu Verlauf | `09`, `11`, `04` | `Diagramm`, `Formen`, `Legende`, `Wasserfall`, `Aufgliederung`, `VerteilungsPaneel` | lädt, zu wenig Daten (dann Satz), alt |

### Bedienung

| Baustein | Zweck und Vertrag | Vorkommen | Ersetzt heute | Zustände |
| --- | --- | --- | --- | --- |
| **Taste** | Verb, Ding, Ziel. Hell oder normal, sonst nichts. Gesperrt nur mit Text | alle | `Knopfreihe`, `DruckKnopf`, `DownloadAnker` und die Knöpfe von antd | bereit, hell, läuft, gesperrt mit Schloss und Grund, Frage, Quittung |
| **Feld** | Text, Zahl, Zeit, Datum, Ziffern. Etikett bleibt sichtbar, Fehler darunter mit Weg | alle Erfassungen | `ZahlFeld`, `DezimalFeld`, `MengenFeld`, `RadiusEingabe`, `OtpEingabe`, `FeldLabel`, `Feldetikett`, `FeldFehler`, `FeldmarkeZiel`, `zeichenGrenze`, `anzeige/ZeitpunktEingabe` | leer, gefüllt, ungewöhnlich (fragt), falsch (sperrt), Getipptes erhalten |
| **Wahl** | Eine oder mehrere Möglichkeiten. Wählt selbst: Reihe, Flächen oder Liste. Pfeile bewegen nur | alle | `Select`, `Segmentleiste`, `StatusWahl`, `SprechgruppenPicker`, `SprechgruppenAngabe`, `anlegenInAuswahl`, `SchnellAnlegen` | offen, gewählt, nicht vorbelegt, Möglichkeit gesperrt |
| **Fragenleiste** | Fragen mit Zahl, ein Druck filtert; dazu ein Suchfeld für Text und Filter | `02`, `04`, `05`, `07` bis `09`, `12`, `14` | `FilterKnopf`, `Filterhinweis`, `tabellenFilter` | keine aktiv, aktiv und gezählt, Frage ohne Daten |
| **Menü** | „Mehr“: Seltenes mit Wort. Nie der einzige Weg zu etwas Eiligem | Ortszeile, Akte, Karte | `KontextMenue`, `MenueAusloeser`, `ZeilenMenueAusloeser`, `PunktankerMenue`, `useDatensatzKontextMenue`, `useKartenKontext` | zu, offen, Punkt gesperrt mit Grund |
| **Erfassung** | Etwas Neues. Größen: Satz mit änderbaren Teilen in der Zeile (**Meldezeile**), Seitenplatz, ganze Fläche. Kein Schließen mit Verlust | alle Pakete außer `17` | `Erfassung`, `AnlegenModal`, `FormularEingehaengt`, `VerlassenRueckfrage` im Alltag, `ungewoehnlich` | leer, angefangen, läuft, vorgemerkt, abgelehnt, nächster |
| **Zähler** | Menge mit − und +, Zahl antippbar. Zählt Bewegungen, setzt keinen neuen Stand | `05`, `06`, `08`, `13` | die Zählknöpfe in `geraet/material/MaterialZaehlSeite` und `verpflegung/AusgabeAnsicht` | Grenze erreicht, noch nicht gebucht, Rest reicht nicht |
| **Zielwahl** | Erst die Sache, dann das Ziel antippen. Ersetzt Ziehen als einzigen Weg. Zeigt unten, was gerade verschoben wird | `03`, `04`, `08`, `10`, `12`, `13` | die Umhänge- und Platzdialoge (`16`) | Ziel wählen, Ziel voll, abgebrochen mit Esc |

### Antwort

| Baustein | Zweck und Vertrag | Vorkommen | Ersetzt heute | Zustände |
| --- | --- | --- | --- | --- |
| **Rückfrage** | Zweite Handlung am Ort: Die Taste wird zur Frage mit Folge, „Behalten“ liegt auf dem alten Platz. Nie „OK“, nie rot | 72 Stellen (`16`) | `Popconfirm` von antd (36 Dateien) und Bestätigungsfenster, `VerlassenRueckfrage` | Frage, kurz gesperrt, läuft |
| **Quittung** | Sagt am Ort, was geschah, mit „Rückgängig“ oder „Zurücknehmen“, solange der Server das annimmt | alle | Meldungen am Bildschirmrand, `SpeicherHinweis` bei Erfolg | gespeichert, vorgemerkt, abgelehnt mit Grund, zurückgenommen |
| **Zustandszeile** | Laden, Leer, gefiltert leer, veraltet, ohne Netz, Teil ausgefallen, gesperrt, nicht mehr da, abgestürzt | jeder Teil jeder Seite | `SeitenZustand`, `PaneelZustand`, `Platzhalter`, `DeeplinkHinweis`, `Fehlergrenze`, `KachelGrenze` | genau diese; Wortlaut in `15`, Ansicht 12 |

### Mitgeben

| Baustein | Zweck und Vertrag | Vorkommen | Ersetzt heute | Zustände |
| --- | --- | --- | --- | --- |
| **Datei** | Aufnehmen, ablegen, ansehen, zuordnen | `02`, `03`, `07`, `09`, `11`, `12` | `DateiFeld`, `AnhangVorschau`, `UploadFortschritt`, `ErfassungsAnhaenge`, `ErfassungsAnhangAblegenModal` | lädt hoch, wird geprüft, gesperrt, bereit, kein Ansehen möglich |
| **Blatt** | Papier: Kopf, Inhalt, Schluss, Laufzeile. Sechs Arten: Liste, Protokoll, Beleg, Aushang, Mappe, Planblatt | `17` und alle „Ausgeben“ | `DruckVorschau`, `Druckkopf`, `SchreibweisePfeil`, `druck/DruckTabelle` | lädt („120 von 199“), bereit, storniert, veraltet |
| **Code** | QR-Code oder Einmalwort mit Frist und Zweck. Bleibt, bis „Notiert“ | `03`, `11`, `13`, `14` | die Fenster zum Koppeln und für Einmalpasswörter | gültig bis, benutzt, abgelaufen, gesperrt |

### Fachwerkzeuge

Sie sind keine allgemeinen Bausteine, sondern je ein Fachgegenstand. Sie bleiben im Kern und bekommen nur neue Kleider.

| Werkzeug | Wo | Heute |
| --- | --- | --- |
| **Karte** (vier Größen, Werkzeuge Setzen, Messen, Ebenen) | `10`, `07`, `13`, `03`, `09` | `pages/lagekarte/`, `karte/`, `anzeige/KarteWaehlen` |
| **Taktisches Zeichen** | `10`, `04`, `12`, `14` | `zeichen/`; Aussehen bleibt nach DV 102 |
| **Körperschema** | `07`, `17` | `personen/koerperschema/` |
| **Grundriss** | `08`, `13` | `pages/uhs/Grundriss` |
| **Gefahrenmatrix** | `09`, `17` | `MatrixPaneel` und die Gefahrenmatrix |
| **Funkskizze** | `12` | Fernmeldeskizze |
| **Ortsfeld** | jede Erfassung mit Ort | `anzeige/Ortsfeld` |
| **Stammdatenfeld** | Fahrzeug, Person, Material holen | `StammdatenFeld` |
| **Geheimfeld** | `14`, `15` | `Geheimfeld` |
| **Verbindungen** | `03`, `04`, `12` | `VerbindungenFeld`, `FunkUndTelefon` |
| **Taktische Stärke** | überall, wo Kräfte gezählt werden | eigene Schreibweise 0/1/7//8 an **Zahl** |

### Was keinen Nachfolger bekommt oder unsichtbar bleibt

| Heute | Urteil |
| --- | --- |
| `Augenbraue`, `MetaZeile`, `Textstufe` | entfallen. Großbuchstaben-Etikett und Punktkette sind verboten, Schriftstufen kommen aus dem Baustein. `Augenbraue` steht heute in 64 Dateien, `MetaZeile` in 21 |
| `Paneel` und seine Arten | entfallen als Kasten; Abschnitte trennt Abstand und Überschrift. Heute in 118 Dateien |
| `GrossbildFlaeche`, `GrossZeile` | gehen in der Form Anzeige auf |
| `Tastenkuerzel` | bleibt als Angabe an Taste, Menü und Hilfe |
| `BreiteHalten`, `eingabeSperre` und Kerne ohne Bild (Zuflussschleuse, Fokus unter Klebendem, Tastaturversatz, Riegel gegen Doppelklick, Altwertvergleich) | bleiben als Technik in den Bausteinen. Sie tragen viel Erfahrung und dürfen beim Umbau nicht neu erfunden werden |

---

## 4. Zusammengelegt: viele Namen, eine Sache

| In den Paketen | Gilt | Grund |
| --- | --- | --- |
| Zeigen-Leiste (`04`), Sichtungsleiste (`07`), Fragen (`08`), Filterzeile (`02`), Filterwörter, Artzähler (`12`, `13`) | **Fragenleiste** | Sie beantwortet Fragen mit Zahl; Filtern ist nur das Mittel |
| Feld rechts (`10`), seitliche Fläche (`16`), rechte Spalte, Bogen, Blatt von unten (`13`, `15`) | **Seitenplatz** | ein Ort, viele Inhalte. „Blatt“ heißt nur noch Papier |
| kurze Akte (`10`), Akte klein, Palettenvorschau, Schublade | **Akte**, bei Personen **Seitenblick** | derselbe Inhalt in weniger Platz |
| Karte als Größe eines Dings (`B`, `04`) | **Block** | „Karte“ ist die Landkarte |
| Handlungskopf, „Als Nächstes“ (`06`), Handlungszeile (`01`, `04`) | **Nächster Schritt** | „Als Nächstes“ bleibt das Wort auf der Zeitlinie |
| Tagesband, Planungsraster, Kräfteverlauf, Bahnen, Stränge | **Zeitplan** | eine Achse, eine Bedienung |
| Lebenslinie, Zeitachse, Leiste unten | **Zeitlinie** | „Lebenslinie“ ist der Name der Richtung, nicht des Teils |
| Meldeweg, Historie, Ablauf, Spur | **Verlauf**, klein **Spur** | Ereignisse in Reihenfolge |
| Meldezeile (`08`), Rückmeldezeile (`04`), Satz mit Teilen (`12`) | **Erfassung**, Größe Meldezeile | gleiche Regeln für Entwurf und Verlust |
| Schnellerfassung, ETB-Zeile | **Schreibzeile** | nur für das ETB, nicht für Personen |
| Platz geben, Umhängen, Verschieben, Ziel antippen, Zuordnen | **Zielwahl** | ein Griff, ein Abbruch |
| zweite Handlung, Taste wird zur Frage, Bestätigen | **Rückfrage** | |
| Toast, Bestätigung, Rückgängig-Zeile | **Quittung** | |
| Balken, „x von y“, Füllstand, Maß | **Zahl** mit Maßstab | |
| Verlauf als Diagrammart | **Kurve** | „Verlauf“ ist vergeben |
| Einmal-Anzeige, QR-Anzeige, Kopplungscode | **Code** | |
| Vergleich, Abgleich, Prüfansicht, „inzwischen geändert“ | **Gegenüberstellung** | bei einem Wert steht sie in der Angabe |
| Bild (`B`) | **Diagramm** | „Bild“ ist ein Foto |

Der Menüpunkt „Verlauf“ bei den Kräften (`04`) zeigt einen Zeitplan. Vorschlag: „Zeiten“. Sonst heißt dasselbe Wort zweierlei.

---

## 5. Was in keine Form passt

**Gelöst durch eine neue Form**

| Ansicht | Warum keine der zwölf | Jetzt |
| --- | --- | --- |
| Lagebesprechung, Übergabe, Einsatz abschließen, Planung in Einsatz übernehmen, Einlesen, Löschersuchen, Archiv einspielen, Instanz koppeln | feste Folge mit Prüfung | Schritte |
| Verpflegung ausgeben, Material zählen | ein Griff, hundertmal; keine Linie, keine Schreibzeile | Zählfläche |

**Gelöst durch Anbau oder Spielart**

| Ansicht | Zusammensetzung |
| --- | --- |
| Meldungen | Handlung mit Akte daneben |
| Hilfsstelle | Akte, darin eine Tafel |
| Vermisste | Handlung, darin Gegenüberstellung |
| Lagebild | Plan, Spielart Stränge |
| Unterkunft planen | Erfassung mit Ergebnis |
| Einsatzrollen | Akte mit Vergleich; sammelt Änderungen, statt je Angabe zu speichern |
| Führungsorganisation | Tafel als Baum |
| Verpflegung | Plan ohne Seitenplatz |
| Fernmeldeskizze | Karte ohne Ort |
| Aufnahme von Kontakten am Handy | Erfassung mit Liste darunter |

**Passt nicht und soll nicht passen**

| Ansicht | Urteil |
| --- | --- |
| Fernmeldewesen | drei Formen auf einer Seite (Tafel, Bestand, Karte ohne Ort). Es hält zusammen, weil Kopf, Suche und Akte gleich bleiben. Die Ausnahme ist beabsichtigt und die einzige |
| Einsatzdaten | Akte, deren Hälfte eine Karte ist. Geht als Akte, die Karte steht als Angabe „Ort“ darin |
| Kopf, Navigation, Zeitlinie, Suche, Alarme, Verbindung, Umstände, Ich | Rahmen, keine Seitenform |
| Laden, leer, gesperrt, nicht gefunden, abgestürzt | Zustandszeile, keine Seitenform |
| Messen, Setzen, Ebenen, Lagestände, Gefahrenmatrix | Werkzeuge in einer Form |
| Marketing-Seite, Bildmarke, Bilder der Anwenderdoku, native Helfer-Apps | außerhalb dieses Baukastens; sie übernehmen Farben, Schrift und Wörter |

---

## 6. Jede Ansicht: Form und Haupttaste

„mit Schritt“ heißt: Anbau Nächster Schritt. „mit Akte“ heißt: Anbau Seitenplatz. `‹…›` ist ein Platzhalter. Mehrere Tasten in einer Zelle gelten nach Zustand, nie zugleich.

### Führung (`01`, `02`, `03`)

| Ansicht | Form | Haupttaste |
| --- | --- | --- |
| Überblick | Handlung, rechts die Lage | erste Taste der gewählten Zeile |
| Aufträge und Befehle | Bestand mit Akte, nach fehlendem Schritt | „Auftrag erteilen“; offen der nächste Schritt |
| Auftrag erteilen | Erfassung im Seitenplatz | „An S3 und SEG 2 erteilen“ |
| Einsatzbefehl | Dokument | „An 5 Empfänger freigeben“, „Neue Fassung schreiben“, „Quittieren“ |
| Termine | Plan mit Schritt | „Erinnerung anlegen“ |
| Lagebesprechung | Schritte | „Termin setzen“, „Besprechung beginnen“, „Nr. 4 abschließen, Entschluss ins Tagebuch“ |
| Tagebuch | Strom | „Eintragen“, hell erst mit Text |
| Eintrag, geöffnet | Teil des Stroms | „Nr. 196 berichtigen“, „Auftrag erteilen“ |
| Tageswechsel | Teil des Stroms | keine eigene |
| Übergabe | Schritte | „Übergabe bereitstellen“, „S3 übernehmen“ |
| Einsätze mit „Geplant“ | Bestand mit Schritt | „Einsatz anlegen“ |
| Einsatz anlegen | Erfassung, ganze Fläche | „Einsatz anlegen“, „Übung anlegen“ |
| Einsatzdaten | Akte | „3 Angaben ergänzen“, dann „Einsatzbericht ausgeben“, zuletzt „Einsatzakte ausgeben“ |
| Einsatz abschließen | Schritte | „Einsatz abschließen“ |
| Führungsorganisation | Tafel als Baum, mit Akte | „Abschnitt anlegen“ |
| Dokumente | Bestand mit Vorschau | „Datei ablegen“ |
| Einrichtung des Einsatzes | Einrichtung | keine; an der offenen Angabe „Übernehmen“ |
| Zugang zum Einsatz | Bestand mit Schritt | „Zugang geben“ |
| Planung | Plan | „In Einsatz übernehmen“ |
| Planung anlegen | Erfassung, ganze Fläche | „Planung anlegen“ |
| Planung in Einsatz übernehmen | Schritte | „In Einsatz übernehmen“ |

### Kräfte und Mittel (`04`, `05`, `06`)

| Ansicht | Form | Haupttaste |
| --- | --- | --- |
| Kräfte, Tafel | Tafel mit Schritt und Akte | „Einheit bilden“ |
| Kräfte, Personen | Bestand mit Akte | „Personal holen“ |
| Kräfte, Verlauf | Plan | keine |
| Akte der Einheit | Akte | „Rückmeldung eintragen“; aufgelöst keine |
| Einheit bilden | Erfassung | nennt das Ergebnis: „‹Einheit› mit 4 Kräften bilden“ |
| Akte der Einsatzkraft | Akte | „Einteilen“, „Woanders einteilen“, „Erneut holen“ |
| Helfer alarmieren | Erfassung im Seitenplatz | „‹Gruppe› alarmieren“ |
| Fahrzeuge | Bestand mit Akte | „Fahrzeuge holen“ |
| Material | Bestand mit Akte, nach Ort | „Material holen“ |
| Nachforderungen | Bestand mit Schritt, Spur je Zeile | „Nachfordern“ |
| Bereitstellungsräume | Tafel mit Akte | „Eintreffen buchen“, „In Betrieb nehmen“, „Raum anlegen“ |
| Ablösung | Plan mit Schritt und Akte | „‹Einheit› ablösen“, „Schicht beginnen“ |
| Akte der Schicht | Akte | „‹Einheit› ablösen“ |
| Posten füllen | Erfassung im Seitenplatz | „6 Schichten anlegen“ |
| Schichtplan einlesen | Schritte | „36 Schichten übernehmen“ |
| Verpflegung | Plan mit Schritt | „‹Mahlzeit› ausgeben“, „Mahlzeit planen“ |
| Tag aus Vorlage | Zustand der Verpflegung | „3 Mahlzeiten für 24. Dez. anlegen“ |
| Ausgabe | Zählfläche | „+1“ |

`05` ordnet Nachforderungen der Handlung zu. Sie sind aber wie die Aufträge ein Bestand nach fehlendem Schritt: Man sucht dort auch Erledigtes. Beide bekommen dieselbe Spielart.

### Betroffene und Stellen (`07`, `08`)

| Ansicht | Form | Haupttaste |
| --- | --- | --- |
| Betroffene | Bestand mit Seitenblick | „Person erfassen“; mit offener Wahl deren Taste |
| Seitenblick | Teil des Bestands | nur mit offener Wahl |
| Sichtung | Erfassung am Ort, sechs Flächen | „R-009 auf SK I sichten“ |
| Person erfassen | Erfassung | „Erfassen“, „Vermisst melden“, „Versorgt und entlassen“ |
| Akte der Person | Akte | nächster Schritt der Person |
| Vermisste und Abgleich | Handlung mit Gegenüberstellung | „Vermisst melden“, „… als dieselbe Person vorschlagen“ |
| Transport | Handlung | „R-009 anmelden“ |
| Karte der Betroffenen | Karte | „Person erfassen“, „Fundort für R-012 setzen“ |
| Hilfsstellen, Übersicht | Tafel | „Hilfsstelle anlegen“ |
| Hilfsstelle | Akte mit Tafel | „Patient aufnehmen“, „In Betrieb nehmen“ |
| Evakuierung | Bestand mit Meldezeile | „Bezirk anlegen“ |
| Bezirk | Akte | „Stand melden“, „Erneut anordnen“ |
| Betreuung | Bestand mit Meldezeile | „Betreuungsstelle anlegen“ |
| Betreuungsstelle | Akte | „Haushalt registrieren“, „Belegung melden“, „In Betrieb nehmen“, „Wieder öffnen“ |
| Registrierung | Erfassung, ganze Fläche | „Registrieren, nächster“ |
| Unterkunft planen | Erfassung mit Ergebnis | „96 Plätze als Kapazität übernehmen“, „Posten anfordern“ |

### Lage (`09`, `10`, `11`)

| Ansicht | Form | Haupttaste |
| --- | --- | --- |
| Gefahren | Bestand mit Akte und Matrix | „‹Gebiet› bestätigen“, „Gefahrengebiet anlegen“ |
| Wetter und Pegel | Plan, Kurven | „Vorhersage für ‹Leitpegel› eintragen“, „Pegel festlegen“ |
| Schäden | Bestand mit Akte | „Schaden erfassen“ |
| Tiere | Bestand mit Akte | „Tier erfassen“ |
| Schaden, Detail | Akte | „S-002 übergeben“, „S-002 abschließen“ |
| Tier, Detail | Akte | „T-002 als aufgefunden eintragen“ |
| Schaden erfassen, Tier erfassen | Erfassung | „Schaden erfassen“, „Hund als gefunden erfassen“ |
| Lagekarte | Karte mit Akte | „Setzen“ |
| Setzen | Werkzeug der Karte | „Hier setzen“, „Gefahrengebiet anlegen“ |
| Auswahl auf der Karte | Akte im Seitenplatz | erste Handlung des Dings |
| Ebenen und Ansichten | Werkzeug der Karte | keine; geändert „Für alle speichern“ |
| Messen | Werkzeug der Karte | „Fertig“ |
| Lagestände | Karte, zurückgestellt | „Zurück zu jetzt“ |
| Karte ausgeben | Dokument | „Blatt drucken“, „KMZ mit 14 Dingen speichern“ |
| Karte ohne Einsatz | Karte | „Setzen“, „Als Skizze ablegen“ |
| Skizze, Planungskarte | Karte | „Setzen“ |
| Ort wählen | Karte, klein | „Diesen Ort nehmen“ |
| Lagebild | Plan, Stränge | „Ersten Lagevortrag schreiben“, „Neuen Lagevortrag daraus machen“, „Entwurf weiterschreiben, 5 von 8 Abschnitten“ |
| Lageberichte | Dokument mit Fassungen | „Fassung 2 freigeben, geht an …“, „Fortschreiben“, „Entwurf weiterschreiben“, „Zur gültigen Fassung“ |
| Lagemonitor | Anzeige | keine; vor dem Start „Anzeige starten“ |
| Großbild Lagebild | Anzeige | keine; vor dem Start „Anzeige starten“ |
| Großbild Lagebesprechung, Lagevortrag vortragen | Anzeige | keine; „Weiter“ und „Zurück“ sind normale Tasten |
| Lagebild für Externe, zwei Stufen | Anzeige, zum Lesen | keine |
| Dateien senden (`/eingang`) | Erfassung ohne Konto | „Foto aufnehmen“, dann „3 Dateien senden“ |
| QR-Anzeige am Rechner | Anzeige mit Code | keine; gesperrt „Neuen Code zeigen“ |

### Kommunikation (`12`)

| Ansicht | Form | Haupttaste |
| --- | --- | --- |
| Meldungen | Handlung mit Akte | „Empfang bestätigen“, „Gelesen, nächste“, „Ich übernehme das“, „Erledigt“ |
| Nicht geprüfte Eingänge | Gruppe der Meldungen | „Als Meldung übernehmen“ |
| Meldung, geöffnet | Akte | wie oben, der nächste Schritt |
| Meldung erfassen | Erfassung als Meldezeile | „Meldung eintragen“ |
| Nachrichtenvordruck | Dokument, Beleg | „Vordruck drucken oder als PDF“ |
| Lagemeldungen („In der Lage“) | Sicht der Meldungen | „Eingearbeitet“ |
| Chat | Strom mit eigenem Schreibfeld | „Senden“, hell erst mit Text |
| Informationstelefon | Strom mit Schritt (Rückrufe) | „Anruf festhalten“ |
| Fernmeldewesen nach Abschnitt | Tafel als Baum, mit Akte | „Fassung 3 ausgeben“ |
| Fernmeldewesen nach Sprechgruppe | Bestand mit Akte | „Fassung 3 ausgeben“ |
| Fernmeldeskizze | Karte ohne Ort | „Fassung 3 ausgeben“ |

Die Wortlaute „Meldung eintragen“ und „Vordruck drucken oder als PDF“ sind hier nach den Mustern aus `02` und `17` ergänzt.

### Gekoppelte Geräte (`13`)

| Ansicht | Form | Haupttaste |
| --- | --- | --- |
| Hülle | Rahmen | die der Ansicht |
| Hilfsstelle, Tablet | Tafel | „Patient aufnehmen“ |
| Hilfsstelle, Laptop „Stelle“ | Akte | „Melden“ |
| Personen am Gerät | Bestand mit Seitenblick | „Person aufnehmen“ |
| Aufnahme | Erfassung, ganze Fläche | „Aufnehmen, SK II“; ohne Netz „Vormerken“ |
| Person am Gerät | Akte | „Notiz eintragen“, dann die begonnene Handlung |
| Material, Liste | Bestand | „Nachschub melden“ |
| Material zählen | Zählfläche | „+1“ |
| Material weitergeben | Erfassung | „8 weitergeben an UHS Turnhalle“ |
| Betreuungsstelle | Bestand mit Meldezeile | „Belegung melden“, „Person aufnehmen“, „Haushalt registrieren“ |
| Einsatzabschnitt | Handlung | „Melden“ |
| Karte des Abschnitts | Karte, zum Lesen | „Melden“ |
| Einheit am Handy | Handlung | nächster Status, etwa „4 Am Einsatzort“; bei zwei Angeboten ist keins heller; sonst „Quittieren“ |
| Kontakte am Handy | Erfassung mit Liste | „Versorgt und entlassen“ |
| Bereitstellungsraum | Tafel | „Eintreffen buchen“, „In Betrieb nehmen“ |
| Verpflegung | Handlung, dann Zählfläche | „Ausgabe zählen“, „+1“ |
| Melden | Erfassung im Seitenplatz | „Senden“, „Als Sofortmeldung senden“ |
| Lagemonitor | Anzeige | „Anzeige starten“ |
| Koppeln | Zugang | „Koppeln“, „Loslegen“ |
| Kopplung beendet | Zugang | „Neuen Code eingeben“, ohne Netz „Erneut prüfen“ |
| Helfer-Weichen (`/helfer`, `/helfer-org`) | Zugang | „In Lifeline Helfer öffnen“ |

„Melden“ am Laptop der Hilfsstelle ist aus dem Kreis der fünf Geräte mit „Melden“ abgeleitet; `13` nennt für diese Seite keine eigene Haupttaste ausdrücklich.

### Verwaltung (`14`)

Ohne Zeitlinie, ohne Schreibzeile.

| Ansicht | Form | Haupttaste |
| --- | --- | --- |
| Stand | Handlung | die oberste fehlende Sache, etwa „Benutzer anlegen“; sonst keine |
| Fahrzeuge | Bestand mit Akte | „Fahrzeug anlegen“ |
| Personal | Bestand mit Akte | „Person anlegen“ |
| Material | Bestand mit Akte | „Material anlegen“ |
| Externe Stellen | Bestand mit Akte | „Stelle anlegen“ |
| Einlesen und prüfen | Schritte | „9 anlegen, 4 ändern“ |
| Einheiten-Vorlage | Bestand als Baum, breite Akte | „Vorlage anlegen“ |
| Status, Qualifikationen, Einheitstypen | Bestand, Reihenfolge am Griff | keine |
| ETB-Bausteine, Sprechgruppen, Zeichenbegriffe | Bestand, Reihenfolge am Griff | keine |
| Schichtmodelle, Verpflegungsplan | Bestand, Reihenfolge am Griff | keine |
| Stichworte und Einsatz-Vorlagen | Bestand mit Akte | „Vorlage anlegen“ |
| Benutzer | Bestand mit Akte | „Benutzer anlegen“ |
| Einsatzrollen | Akte mit Vergleich | „Rolle anlegen“; mit Änderungen „Übernehmen“ |
| Führungsfunktionen | Bestand | keine |
| Helfergeräte | Bestand mit Schritt | „Freischalten“; leer der QR-Code |
| Vorgaben | Einrichtung | keine |
| Verbindungen | Bestand mit Akte | „Verbindung anlegen“ |
| Instanzkopplung | Bestand mit Akte | „Instanz koppeln“ |
| Instanz koppeln, Notübernahme | Schritte | nennt Gegenstelle und Folge |
| Karten | Bestand, zwei Gruppen | „Region auf den Server holen“ |
| Anmeldewege | Einrichtung | keine |
| Archiv | Bestand mit Akte | „Schlüssel eintragen“, sonst keine |
| Archivakte | Akte | „Frist ändern“, „Wiederherstellen“, sonst keine |
| Löschersuchen, Archiv einspielen | Schritte | nennt Menge und Folge |
| Zugangsprotokoll | Strom, nur lesen | keine |
| Üben | Handlung | „Aufstellen“ |

### Rahmen, Hilfe, Zugang (`15`, `16`)

| Ansicht | Form | Haupttaste |
| --- | --- | --- |
| Kopf, Navigation, Zeitlinie, Schreibzeile | Rahmen | „Eintragen“, nur mit Text |
| Suche | Rahmen, über der Seite | der oberste Treffer |
| Alarme und Eingänge | Handlung im Seitenplatz | „Öffnen“ |
| Hinweiszeile, Verbindung | Rahmen, Einzelheiten im Seitenplatz | bei Abgelehntem „Neu erfassen“ |
| Umstände, Ich | Menü | keine |
| Profil und Hinweise | Einrichtung | keine |
| Hilfe, Tastenkürzel, Rundgang, Willkommen | Dokument | keine |
| Neuigkeiten | Dokument | keine |
| Anmelden | Zugang | „Anmelden“ |
| Code eingeben | Zugang | „Weiter“ |
| Neues Passwort | Zugang | „Speichern und weiter“ |
| Wartet auf Freischaltung | Zugang | „Erneut prüfen“ |
| App-Anmeldung | Zugang | „In der App anmelden“, bei kaputtem Link „In der App neu beginnen“ |
| Anmeldung beendet | Zugang | „Weiterarbeiten“ |
| Anderes Konto angemeldet | Zugang | „Als ‹Name› neu laden“ |
| Verlassen mit nicht Sicherbarem | Rückfrage, Zeile an der Fläche | „Weiter eintragen“ |
| Laden, leer, gesperrt, Fehler, nicht gefunden | Zustandszeile | keine; „Erneut laden“ ist eine normale Taste |

### Druck (`17` und „Ausgeben“ in `02`, `03`, `06`, `07`, `09`)

Alle: Form Dokument, links die Wahl, Mitte das Blatt, keine Zeitlinie. Wortlaut immer Ding und Menge.

| Ansicht | Blattart | Haupttaste |
| --- | --- | --- |
| Tagebuch | Protokoll | „199 Einträge drucken oder als PDF“ |
| Betroffene, PASS, Anmeldung | Liste | „12 Personen drucken oder als PDF“ |
| Registrierliste | Liste | „Liste mit 31 Personen drucken oder als PDF“ |
| Schäden, Tiere | Liste | „9 Schäden drucken oder als PDF“ |
| Einsatzbericht, Einsatzakte | Mappe | „Einsatzakte drucken oder als PDF“ |
| Einzelauftrag | Beleg | „Auftrag drucken oder als PDF“ |
| Personenblatt | Beleg | „Blatt R-009 drucken oder als PDF“ |
| Schichtplan, Planung | Aushang | „6 Aushänge drucken oder als PDF“ |
| Zwölf Blätter ohne eigene Druckseite (Befehl, Lagebericht, Gefahren, Meldeblatt, Funkplan und weitere) | nach Sache | Ding und Menge nach demselben Muster |
| Blätter mit Code | Aushang | „Aushang drucken“ |

---

## 7. Widersprüche und Vorschlag

| Nr. | Widerspruch | Vorschlag |
| --- | --- | --- |
| 1 | `15` stellt den Rahmen auf bis zu 276 px am Tablet, `G` erlaubt ein Viertel, also 200 px von 800 | Ortszeile rollt mit; am Handy mit Handschuh nur Haupttaste und „Bereiche“ |
| 2 | „Eine Seite, eine Form“ gegen Hilfsstelle, Meldungen, Kräfte, Fernmeldewesen | Form gilt je Teil; zwei Anbauten; zwei neue Formen |
| 3 | „Genau eine Haupttaste“ gegen Einrichtung, Anzeige, Listen, Protokoll | höchstens eine zu jedem Zeitpunkt; folgt der begonnenen Eingabe, nicht der bloßen Auswahl. Ausnahme Handlung und Meldungen: dort ist die gewählte Zeile die Aufgabe |
| 4 | Unumkehrbares ist in `01` und `10` rot, in `13`, `14`, `16` nicht | nie rot (LL6). Vorsicht steckt in Rückfrage und Wortlaut |
| 5 | Gefüllt und umrandet: quittiert (`Richtung`), Soll (`06`), frei (`08`), Stufe (`09`) | Quittung nur bei Alarm, Meldung, Auftrag; im Zeitplan Ist und Soll. Sichtung immer gefüllt. Überall steht das Wort dabei |
| 6 | Gesperrt sieht dreimal anders aus | keine Unterkante, Schloss, Grund daneben; mit Tab erreichbar |
| 7 | Angefangenes bei Personen: `B` hält die Akte fest, `07` und `16` lassen weiterblättern | es bleibt an der Sache liegen („Angefangen 1420. Weiter, Verwerfen“); Angaben zu Personen nur im Speicher, nie im Browserspeicher |
| 8 | Breite der Akte: 420, 380, Schwelle 1000 oder 1100 | der Seitenplatz rechnet; eine Zahl an einer Stelle |
| 9 | „Rückgängig“ gilt 6 Sekunden, 10 Sekunden, 10 Minuten | so lange, wie der Server es annimmt; die Zeile nennt das Ende. Danach steht es in der Akte |
| 10 | Personendruck: `07` lädt beim Öffnen, `17` erst beim Griff | erst beim Griff, denn jeder Abruf wird protokolliert |
| 11 | Sperre nach dem Druck: 400 ms (`ungewoehnlichRiegel.ts:12`) gegen 2 Sekunden (`01`, `13`) | 400 ms bei der Rückfrage; 2 Sekunden nur, wenn dieselbe Taste danach etwas anderes bedeutet |
| 12 | Fragenreihe am Handy rollt quer (`09`, Zeile 254), HH8 verbietet das | zwei Fragen und „Alle Fragen“; gebaut nur Suche und „Alle Fragen“ (Nachtrag 28.12.2026) |
| 13 | Gefahr „niedrig“ ist in `09` farblos, auf der Karte gelb | auf der Karte gelb mit Wort, in der Liste farblos mit Wort. Farblos heißt auf der Karte „Absperrung“ |
| 14 | Wörter für Kenntnisnahme: gesehen, gelesen, bestätigt, quittiert, übernommen | „Gesehen“ für die Person am Alarm, „Empfang bestätigen“ an der Meldung, „Quittieren“ an Auftrag und Befehl, „Ich übernehme das“ für Zuständigkeit. „Gelesen“ nur für den eigenen Lesestand |
| 15 | Benutzer deaktivieren: `14` sofort, `16` mit Rückfrage | Rückfrage, weil Sitzungen enden und das nicht zurückgeht |
| 16 | Taste an der offenen Angabe: `16` hält sie normal, `15` macht die begonnene Eingabe hell | hell, sobald sich der Wert ändert. Vorher bleibt die Taste der Seite hell; es ist also immer höchstens eine |
| 17 | Zeitlinie bei „Schritte“: `16` lässt sie im Einsatz stehen, `15` nimmt sie beim Abschließen weg | bei laufender Führung flach, beim Abschließen keine |

## Nicht geprüft

- Kein Gerüst ist gebaut oder am Bild gemessen. Besonders offen: ob die mitrollende Ortszeile am Rechner stört und ob 580 px neben der Akte für die breiteste Liste reichen.
- Dass 35 Bausteine genügen, ist aus den Texten der Pakete geschlossen, nicht aus einem gebauten Beispiel. Ein guter Test wären drei Seiten: Betroffene, Kräfte, Meldungen.
- Kopfkommentare der heutigen Bausteine sind gelesen, ihr Verhalten und ihre Tests nicht vollständig. Vor dem Ersetzen ist je Baustein die Testdatei zu lesen.
- Die Zuordnung der heutigen Bausteine nennt den Hauptnachfolger. Einzelne Verwendungen können anders fallen.
- Seiten außerhalb der 17 Pakete habe ich nicht gesucht.
