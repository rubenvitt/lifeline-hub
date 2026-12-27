# Regeln A: Gestaltungssprache und Einstieg der Verwaltung

Geprüft: `frontend/AGENTS.md`, Abschnitte „Gestaltungssprache“ (Zeile 7 bis 472) und „Verwaltung: Einstieg“ (Zeile 474 bis 486), Stand 23.12.2026. Das ist ein Vorschlag; bis zur Freigabe gelten die alten Regeln.

## Ergebnis

153 Zeilen geprüft; jede Zeile der beiden Abschnitte ist einer davon zugeordnet. **29 bleiben, 60 sind neu gefasst, 38 wandern in Bausteine oder Wächter, 21 fallen, 5 sind nicht berührt.**

- Aus 43,7 KB Regeltext werden 3,1 KB (19 Regeln am Ende). Dazu kommen die fünf nicht berührten Regeln, möglichst an ihrem Fachort, und was in Dateiköpfe wandert.
- Keine Zeile, die an einer Einsatzbedingung hängt, fällt ersatzlos. In neun Fällen ist das Streichen trotzdem gefährlich, solange der Ersatz nicht steht (Tabelle weiter unten).
- Das meiste, was fällt, beschreibt Kästen, Haarlinien, die Navigation links, Mono-Stufen und Umwege um antd.
- Der Prototyp hält einige der Bedingungen selbst noch nicht ein. Das steht zuerst.

**So lesen.** `F:42` heißt `frontend/AGENTS.md:42`. Kürzel wie HH2 oder SF10 stehen in den Bedingungen des Entwurfs (Arbeitsordner, `kern/bedingungen.md`), „Moderne 10“ in `kern/moderne.md`; beide liegen nicht im Repo. „Ansichten 01“ ist `../ansichten/01-….md`, „Prototyp“ sind `../app.css` und `../app.js`.

| Urteil | Bedeutung |
| --- | --- |
| bleibt | gilt weiter und muss gelesen werden |
| neu gefasst | der Zweck bleibt, der Wortlaut ändert sich |
| Baustein | der Zweck bleibt, aber ein Baustein oder Wächter erzwingt ihn; der Text entfällt |
| fällt | schützte nur die alte Gestaltung |
| nicht berührt | Ablauf oder Fachkern, vom Entwurf unabhängig |

## Zuerst klären: was beim Durchgehen aufgefallen ist

Die Punkte 1 bis 5 sind Mängel des Prototyps gegen die eigenen Bedingungen. Sie gehören behoben, bevor aus ihm Regeln werden.

1. **Abstände mit Handschuh sind zu klein.** Verlangt sind 16 px zwischen Zielen (HH2). Der Prototyp hat 12 px (`app.css:17`), in der Handlungsliste 4 px (`.handeln .weg`), zwischen Wahltasten 2 px (`.wahl`) und zwischen den Sichtungsflächen 9 px (`.sicht-wahl`). Heute rückt `zielEinzug` die Ziele auseinander (F:351-354). Fällt das ersatzlos, trifft jemand die falsche Sichtung.
2. **Der Kopf zeigt nicht alles, was immer da sein muss.** Verbindung und Alarme fehlen im Kopf des Prototyps (`app.js:189-191`), die Uhr steht nur auf der Zeitlinie, und die verschwindet am Handy, sobald eine Akte offen ist (`app.css`, `.mitte:has(.akte)+.dock`). SF8 verlangt alle fünf Angaben auf jeder Einsatzseite.
3. **Einige Farbpaare reichen nicht.** Gerechnet aus `app.css:5-11`:

   | Licht | Paar | Ist | Soll |
   | --- | --- | --- | --- |
   | Nacht | Unterkante auf „Erhöht“ | 2,8 : 1 | 3 : 1 (LL4) |
   | Nacht | roter Text auf „Erhöht“ | 4,5 : 1 | 5 : 1 (LL1) |
   | Tag | roter und gelber Text auf „Erhöht“ | 6,7 und 6,3 : 1 | 7 : 1 (LL1) |
   | Tag | gelbe Fläche auf „Blatt“ | 1,3 : 1 | 3 : 1 (LL4), also dunkle Kante dazu |
   | Nacht | „Blatt“ auf „Raum“ | 1,08 : 1 | 1,10 : 1 (F:47) |

4. **Zwei Rollbereiche statt einem.** Der Prototyp rollt in sich (`.app` mit fester Höhe, `.rolle`). Heute rollt das Dokument, weil daran Zurück-Sprung, Fokusabstand und rund 40 Klebestellen hängen (ADR-0054). Vorschlag: Das Dokument rollt weiter. Nur Tafel, Bestand mit Akte und Karte dürfen einen zweiten Bereich haben, und den stellt die Seitenform.
5. **DINish unterscheidet 0 und O kaum.** Im Bild gerendert: Bei 14 und 16 px sind 0 und O nur an der Breite zu trennen, l und I nur am kleinen Bogen des l. Eine Null mit Strich hat die Schrift nicht (geprüft an den Schriftmerkmalen). Gleich breite Ziffern hat sie. Wer Mono abschafft (Zeile 24), muss Kennungen in einer Übung vorlesen lassen.
6. **Dieselbe Zahl, zwei Rechnungen.** Der Lagemonitor zählt als „belegt“ jede Person in der Hilfsstelle, auch Wartende (`crates/lifeline-fachmodule/src/lagemonitor.rs:847-848`). Die Seite der Stelle zählt nur Personen auf einem Platz (`frontend/src/pages/uhs/uhsLage.ts:68-73`). Die Regel „Eine Heimat je Zahl“ gibt es längst, verhindert hat sie es nicht. Der gemeinsame Prüffall enthält keine Belegung einer Hilfsstelle (`tests/fixtures/verdichtung/regeln.json`).
7. **„Umrandet“ hat drei Bedeutungen.** Es heißt quittiert (Regel 5), „Stufe hoch“ bei Gefahren (Ansichten 09) und „erwartet“ bei Kräften (`.erwartet`). Eindeutig wird es nur mit dem Wort: `Stand` schreibt „quittiert“ immer aus.
8. **„Lebenslinie“ heißt schon die Bildmarke** (F:178). Für die Leiste unten nimmt dieser Text „Zeitlinie“.

---

## 1 Herkunft und Ablauf

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 1 | Instrumententafel ist maßgeblich: dunkel, Radius 0, Archivo und JetBrains Mono, Blau (F:7-11) | neu gefasst | Genau diese Gestaltung wird abgelöst. | Maßgeblich ist der freigegebene Entwurf „Lebenslinie“. Eine Seite ist ganz alt oder ganz neu, nie gemischt, auch ihre Dialoge. |
| 2 | Bei Konflikten gewinnt das Design, außer bei der Sichtung (F:12-13) | neu gefasst | Der Vorrang gilt für alle Bedingungen, nicht nur für die Sichtung. | Bei Konflikten gewinnt die Einsatzbedingung, danach die Fachfarbe, zuletzt die Gestaltung. |
| 3 | Umgekehrte Altregeln tragen „Neuentwurf 22.09.2026“ (F:13) | fällt | Eine Regel braucht ihr Alter nicht im Text, das weiß Git. | |
| 4 | Größere Entwürfe macht der Agent selbst mit `/design`, Ablage unter `docs/design/` (F:15-21) | nicht berührt | Ablauf, vom Inhaber entschieden (19.10.2026). | |
| 5 | Design System ist aus dem Code erzeugt, Liste der Auslöser, Karte je Baustein (F:22-32, F:148-149) | neu gefasst | Der Wächter vergleicht alles Erzeugte (`frontend/src/designSystem.guard.test.ts:89-101`), die Liste der Auslöser ist doppelt. | Ist `designSystem.guard.test.ts` rot, neu erzeugen und mitcommitten. Ein neuer Baustein bekommt eine Karte in drei Lichtern und drei Größen. |
| 6 | Nach dem Merge neu veröffentlichen, Schrittfolge und Freigabe (F:33-40) | nicht berührt | Ablauf; besser aufgehoben in `docs/design/design-system/ARTIFACT.md`, weil beim Bauen einer Seite niemand ihn braucht. Die Freigabe vom 18.11.2026 zieht wörtlich mit um. | |

## 2 Licht, Fläche, Farbe

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 7 | Nachtbetrieb ist Vorgabe (F:42) | neu gefasst | Verlangt ist nur ein dunkles Schema ohne Blitz (LL10); welches Licht Vorgabe ist, ist frei. | Drei Lichter: Tag, Dämmerung, Nacht. Dämmerung ist Vorgabe. „Tag“ ist aus dem Kopf mit einem Griff erreichbar. |
| 8 | Vorgabe steht zweimal, in `ThemeModeProvider` und `vorlauf.js`, immer beide ändern (F:42-44) | Baustein | Zwei Stellen von Hand gleich zu halten ist Arbeit für einen Wächter; der Schutz vor dem hellen Blitz bleibt. | |
| 9 | Hellpalette aus der Nachtpalette abgeleitet (F:43-44) | fällt | Jedes Licht wird für seine Umgebung gemessen, nicht umgerechnet. | |
| 10 | Vier Flächenstufen, je Schritt mindestens 1,10 : 1, ein fünfter Wert ist eine Entscheidung (F:45-49) | neu gefasst | Ohne Rahmen muss die Fläche allein trennen, also zählt der Schritt mehr als heute. | Vier Flächen: Raum, Blatt, Erhöht, Eingabe. Raum zu Blatt und Blatt zu Erhöht mindestens 1,10 : 1 in jedem Licht. Der Test misst, niemand liest. |
| 11 | Der Rahmen ist immer dunkel und hält eigene Werte, `rahmenFarben` ist keine Rolle (F:49-50, F:59-60) | neu gefasst | Eine am Tag dunkle Leiste wird am Tag gelesen (LL2). | Der Kopf hat eigene Rollen je Licht. Sein Text hält am Tag 7 : 1. |
| 12 | Rollen statt Farbwerte, in `tokens.ts` und `rollen.css` gleich (F:57-59) | Baustein | Der Wächter `theme/rollen.guard.test.ts` hält beide Dateien gleich; es bleiben etwa 20 Rollen (`app.css:5-11`) statt der heutigen Liste. | |
| 13 | Eigene Palette je ETB-Typ (F:60-61) | fällt | Der Typ steht als Wort da; Farbe gehört der Lage (Ansichten 02). | |
| 14 | Eigene Palette je Warnstufe (F:61-62) | neu gefasst | Orange und Rot der Warnstufe treffen im Lagebild auf die Farben der Sichtung (Rundgang `043-e-lage-dashboard`). | Warnstufe ist ein `Stand`: akut rot gefüllt, hoch rot umrandet, mittel gelb umrandet, niedrig farblos. Das Wort steht immer dabei. |
| 15 | Eigene Palette je Fachebene der Karte (F:62-63) | neu gefasst | Auf der Karte unterscheidet Farbe viele Flächen auf einmal, das kann ein Wort dort nicht. | Kartenfarben gibt es nur auf der Karte. Rot und Gelb tragen dort nur Gefahr und offene Handlung, Sichtungsfarben nur Betroffene (Ansichten 10). |

## 3 Tasten und Wahl

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 16 | Knöpfe: ohne Schatten, 600, Kante ringsum, Textknopf in Blau (F:53-55) | neu gefasst | Bedienbares braucht eine Kante mit 3 : 1 (LL4); Ringsum und Blau sind Geschmack. | `Taste` hat drei Formen: Haupttaste (hell gefüllt), Taste, stille Taste. Alle tragen die Unterkante. |
| 17 | Gefahrknopf rot getönt (F:55) | neu gefasst | Rot gehört der Lage (LL6); geschützt wird durch die zweite Handlung (SF2), nicht durch Farbe. | Löschen, Storno und Abschluss sind nicht rot. Sie brauchen eine zweite Handlung, die beim Namen nennt, was geschieht. |
| 18 | Aussehen nur zentral, nie je Knopf (F:55-56) | Baustein | `Taste` nimmt kein `style` und keine Farbe an. | |
| 19 | Segmentleiste ist eine Spur: gewählt mit Fläche, blauem Wort und Kante (F:50-52) | Baustein | „Gewählt“ muss ohne Farbe erkennbar sein (LL5); `Wahl` zeigt es mit Fläche und dicker Unterkante. | |
| 20 | Wortlaut der Segmente einzeilig, ein `\n` als Ausnahme im Handschuhbetrieb (F:107-110) | fällt | `Wahl` bricht in zwei Reihen um, statt ein Wort zu teilen. | |
| 21 | Ortsmarke in der Bedienfarbe, nie in `marke` (F:319-322) | fällt | Es gibt keine Bedienfarbe mehr; der aktive Bereich trägt Fläche, Kante und `aria-current`. | |

## 4 Schrift und Abstand

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 22 | `schriftskala` in TypeScript und CSS gleich, Text nur über `Textstufe` und Ton (F:64, F:72, F:123) | neu gefasst | Fünf Stufen kann man sich merken. | Fünf Stufen: 14, 16, 20, 28, 44 px. Der Titel der Seite hat 28, der Name eines Dings 16 fett. Text setzt `Textstufe`. |
| 23 | Zahlen immer Mono mit gleich breiten Ziffern (F:64-65) | neu gefasst | Verglichen werden Ziffern untereinander (FS12); dafür genügt die Breite. | Ziffern sind überall gleich breit. Das steht einmal an der Wurzel. |
| 24 | Mono trägt nur Zahl, Zeit, Kennung und Funkrufname; `data-schrift`, Wächter „Mono ohne Worte“ (F:65-71) | neu gefasst | **(Gegenprüfung)** „Fällt“ war falsch: Punkt 5 oben zeigt, dass DINish 0/O und l/I kaum trennt, und genau das verlangt FS12. Eine am Funk falsch durchgegebene Kennung schickt das falsche Fahrzeug. | Fließtext, Zahl und Zeit stehen in einer Schrift. Kennung, Funkrufname, Code und Zugangsdaten stehen in einer Schrift, in der 0 und O, 1, l und I sicher zu trennen sind. Solange keine Vorleseprobe DINish freigibt, ist das die heutige Mono-Schrift. |
| 25 | Ein Funkrufname setzt `Kennung` (F:68) | neu gefasst | Zwei Rettungswagen hießen im Tableau beide „Musterstadt 83…“ (`../seite.js`, Befunde). | **(Gegenprüfung)** `Kennung` wird nie gekürzt, weder vorn noch hinten; wird es eng, bricht sie vor der Nummer um. Auch das Wort vorn unterscheidet: Zwei Organisationen können dieselbe Nummer führen. So steht es auch in Paket B, Nr. 77. |
| 26 | 13 px nur für Mono, `meta` 11 px, vier Mono-Stufen, `monoStil` (F:73-77) | fällt | Alle diese Stufen entfallen. | |
| 27 | Boden 11 px, Augenbraue und Rail 11 px, Seitentitel 16/600 (F:77-80) | neu gefasst | Der Titel ist nur 1,19-mal so groß wie die Grundschrift (`../seite.js`, Befunde). Ein belegter Mindestwert für Schrift fehlt; 14 px ist eine Hausregel. | Keine Schrift unter 14 px. Ausnahmen: Druck und Zeichnungen mit eigenem Maßstab. Der Prototyp verletzt das mit 13 px in der Leiste am Handy (`app.css`, `.haupt-nav button`). |
| 28 | Dichte 30, 48, 72 px (F:71-72) | neu gefasst | Nur 48 und 72 sind Bedingung (HH1). | Drei Größen: Maus 36, Hand 48, Handschuh 72 px. Gewählt, nie geraten (HH5). |
| 29 | Die Stufen wachsen nicht mit der Dichte (F:80) | fällt | Widerspricht Regel 6; 72 px hohe Tasten standen neben 11-px-Schrift. ADR-0058 wollte das Wachsen schon und wurde verworfen: Die Layouts müssen es tragen. | Schrift, Ziel und Abstand wachsen zusammen. Jede Seitenform ist bei 390 px und 1280 px mit Handschuh geprüft. |
| 30 | `fontSize`-Zahlen verboten, Altlast in der Schuldliste (F:80-82) | Baustein | Wächter bleibt, für neue Seiten ohne Schuldliste. | |
| 31 | Abstandsraster: sechs Stufen mal drei Dichten, Werteliste (F:83-86) | neu gefasst | Achtzehn Zahlen muss niemand kennen. | Ein Grundabstand je Größe: 8, 10, 16 px (der Prototyp hat mit Handschuh 12). Alles andere ist ein Vielfaches davon. Zwischen zwei Zielen steht mindestens ein Grundabstand. |
| 32 | antd-Tokens für Abstände, feste Inhaltspolster von antd, `--lfh-luft-*` als Ausweg (F:86-93) | fällt | Reine Folge der Bibliothek. | |
| 33 | Zahlen über 2 px in Abständen verboten, feste Ausnahmen (F:90-94) | Baustein | Der Wächter `theme/abstandsraster.guard.test.ts` bleibt und nennt die Ausnahmen selbst. | |
| 34 | Elemente reiht `Stapel`, nie `Space` oder ein eigenes `div` (F:94-96, F:123) | bleibt | Bewährt: 228 Dateien nutzen `Stapel`. | |

## 5 Bausteine

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 35 | Bausteine liegen an einem Ort, der Dateikopf nennt die Regel (F:97) | bleibt | Genau so verschwindet Regeltext. | Was der Dateikopf sagt, steht nicht noch einmal in einer `AGENTS.md`. |
| 36 | `Augenbraue` als Kopf von Paneel, Zahl, Gruppe (F:98-99, F:101) | fällt | Großbuchstaben-Etiketten sind blasser und kleiner als ihr Inhalt. | Überschriften sind echte Sätze oder Wörter, 20 px fett, `h2` bis `h6` in Folge (BT3). |
| 37 | `Feldetikett` benennt ein Feld, sichtbar und ohne `style` (F:99-101) | Baustein | Die sichtbare Beschriftung ist Bedingung (BT8); `Feld` und `Angabe` setzen sie selbst. | |
| 38 | `Paneel`, `PaneelZeile`, `Formularpaneel` (F:101) | fällt | Kästen in Kästen; bedienbar und gerahmt sahen gleich aus. | Eine Gruppe trennt Abstand und Überschrift, notfalls die Fläche „Blatt“. Kein Blatt im Blatt. |
| 39 | `PaneelZustand`: Laden, Fehler, leer, gesperrt sehen verschieden aus, Unbekanntes ist „—“, nie 0 (F:102, F:423-424) | bleibt | „0 Vermisste“ ist eine Aussage (SF10). | `Teil` verlangt einen Zustand: lädt, leer, gesperrt, ausgefallen, ohne Netz nicht geladen. Unbekannt ist „—“. |
| 40 | `Kennzahl` und `Kennzahlenband`, „Zahl führt“ (F:102) | neu gefasst | Eine Zahl ohne Maßstab und Uhrzeit hilft nicht zu entscheiden. | `Maß`: Zahl und Bezug (Plan, Kapazität oder Verlauf). **(Gegenprüfung)** Eine Uhrzeit nur, wenn der Stand alt oder ohne Netz ist oder die Zahl aus einer Meldung stammt (Nr. 61, Paket D, Nr. 33); an Anzeigen aus der Ferne immer. Eine Grenze nur, wenn jemand sie festgelegt hat. |
| 41 | Balken ergänzen die Zahl, ersetzen sie nie (F:102-103, F:424-425) | Baustein | `Maß` nimmt keinen Balken ohne Zahl an. | |
| 42 | `Zeitachseneintrag` (F:103) | neu gefasst | Dieselbe Zeile gibt es dann in allen Strömen. | `StromZeile`: Zeit, Art als Wort, von, an, Inhalt. ETB, Chat und Infotelefon nutzen dieselbe. |
| 43 | `Status` und `StatusZelle`: Wort Pflicht, Übersetzung an einer Stelle (F:103-104) | Baustein | Nie Farbe allein (LL5). `Stand` verlangt das Wort und kennt nur rot, gelb und ruhig. „In Ordnung“ ist ruhig, nie grün. | |
| 44 | `Marke`: Kennzeichnung ohne Zustand, bedienbar mit `onEntfernen` (F:105) | neu gefasst | Heute sehen Marke und Status ähnlich aus. | Eine Kennzeichnung ist Text. Lässt sie sich entfernen, trägt sie die Unterkante. |
| 45 | `StatusKnopf`, `StatusBlock`, nur über `StatusWahl` (F:106-107) | Baustein | Ein bedienbarer Stand ist eine `Wahl`; eine eigene Knopfart entfällt. | |
| 46 | `Segmentleiste`, `SegmentFeld`, `SegmentUmschalter` statt antds Umschalter (F:107-108) | Baustein | Aus drei Namen wird `Wahl`. | |
| 47 | `Sammelbanner` für Neues, das wartet (F:110) | bleibt | Unter Finger und Fokus springt nichts (MP2). | Neues wartet als „2 neue zeigen“. Nur ein Alarm schiebt. |
| 48 | `Filterhinweis`: Band über einer gefilterten Liste, Zahlen vom Server (F:111) | neu gefasst | Ein vergessener Filter versteckt Patienten (SF14), aber er ist keine Lage, also nicht gelb. | Über einer gefilterten Liste steht farblos, wie viele fehlen, mit „Alle zeigen“. |
| 49 | `Schnellerfassungszeile` (F:112) | neu gefasst | Sie wandert an die Zeitlinie. | Eine Schreibzeile je Einsatzseite, unten. Nicht auf Lagemonitor, externen Seiten und Geräten mit eigener Stelle. |
| 50 | `Datenraster`, `Datenfeld`, `DatenfeldEingabe`, `BearbeitbaresPaneel` (F:112-117) | neu gefasst | Bearbeitet wird der Wert, nicht das Paneel. Prüffehler unter dem Feld, Schutz vor fremder Änderung und Zwischenstand müssen mitkommen (MP1, SF4). | `Angabe`: antippen, ändern, „Übernehmen“. Kein Speichern beim bloßen Verlassen. Ohne Netz gesperrt mit Grund (NW4). |
| 51 | `FeldFehler`: Fehlerzeile mit `aria-describedby` (F:118-119) | Baustein | `Feld` und `Angabe` bringen sie mit (BT8, SF5). | |
| 52 | `rollenwerte` und `useRollen` (F:121) | neu gefasst | CSS-Variablen reichen fast überall; heute nennen rund 400 Dateien `useRollen` oder `rollenwerte`. | Farben als Wert liest nur, was in eine Zeichenfläche malt (Karte, Bildausgabe). |
| 53 | `Textstufe`, `Stapel`, `Feldetikett` nehmen kein `style` (F:100, F:123) | Baustein | Gilt für alle neuen Bausteine und steht in ihren Typen. | |
| 54 | `Knopfreihe` mit festem Abstand (F:123) | neu gefasst | Der Abstand zwischen Zielen ist die Bedingung (HH2). | `Tastenreihe` hält den Grundabstand, mit Handschuh 16 px. |
| 55 | `MetaZeile`: Angaben mit „·“ verkettet (F:123-124, F:151) | fällt | Eine Mittelpunkt-Kette liest sich nicht als Aussage. | Nebenangaben stehen als Satzteil mit Komma. Mehr als drei gehören in die Akte. |
| 56 | `Feld`-Breiten kurz, schmal, mittel, voll; `abstand` und `zeile` statt eigener Werte (F:124-134) | neu gefasst | Feste Pixel wachsen nicht mit der Schrift. | `Feld` hat vier Breiten in Zeichen: kurz, schmal, mittel, ganz. |
| 57 | Wächter über Bereiche, die `Feld` nutzen müssen (F:127-134) | Baustein | Auf neuen Seiten gilt er überall, die Bereichsliste entfällt. | |
| 58 | Weitere Bausteine mit eigener Regel: Zeiteingabe, Zeitanzeige, Ortsfeld, Stammdaten, Verbindungen, Filterchips, Eingänge, Sichtung, Körperschema, taktische Zeichen (F:135-145) | bleibt | Sie tragen Fachregeln (FS1 bis FS5, PD3); neu wird ihr Aussehen, nicht ihr Verhalten. | Die Liste steht nur in der Bausteinwahl, nicht zweimal. |
| 59 | `grossbild/`: Größen nur über `grossMass`, nur ansehen (F:145-149, F:393-395) | neu gefasst | Großbild und Lagemonitor werden dieselbe Fläche (Ansichten 11). | Form „Anzeige“: nichts zu bedienen, keine Haupttaste, Zahl ab 72 px, Text ab 28 px, alter Stand nach 2 min unübersehbar (LL11). |

## 6 Seitenkopf, Orientierung, Text

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 60 | `EinsatzSeite`: Titel als `h1`, Meta, Aktionen rechts, 44 px, Primär blau (F:150-152) | neu gefasst | Die `h1` ist Bedingung (BT3), der Rest Geschmack. | `Seite` verlangt Form, Titel und höchstens eine Haupttaste. Bei Akte, Handlung und Erfassung nennt sie Verb, Ding und Ziel. Am Handy liegt sie unten. |
| 61 | Der Datenstand steht am Kopf und hält seine Breite (F:152-153, F:385) | neu gefasst | Alter zählt, wo es die Entscheidung ändert (NW1); „Stand 2204“ neben der Uhr „2204“ sagt nichts (Rundgang `043-e-lage-dashboard`). | Solange live, steht kein Stand da. Ist er alt oder das Netz weg, steht „Stand 1408“ an der Sache. |
| 62 | Nichts bricht nachträglich um: `metaPlatzhalter`, späte Teile, `BreiteHalten`, feste Notizhöhe (F:153-158, F:355-357) | neu gefasst | Bedingung ist, dass unter dem Finger nichts springt (MP2); vier Handgriffe dafür sind zu viel. | Was später kommt, steht unter dem, was schon steht, oder hat seinen Platz vorher. Gemessen: CLS höchstens 0,1. |
| 63 | `breite` voll oder schmal, `seiteBreit` fällt (F:158-159) | fällt | Die Breite folgt aus der Seitenform. | |
| 64 | Tab-Titel setzt nur der Rahmen, aus dem Modulnamen (F:160-162) | Baustein | `Seite` setzt ihn; nie mit Personennamen (PD2). | |
| 65 | Einsatzstatus nie in der `h1`, Marke nur wenn nicht aktiv (F:162-164) | bleibt | Das Übliche schweigt, das Besondere fällt auf. | |
| 66 | Ortspfad kürzt in der Mitte, am Handy nur Rückweg (F:164-166) | neu gefasst | Bereich und Modul stehen im Kopf, der Pfad sagt dasselbe noch einmal. | Im Einsatz kein Ortspfad. Eine Akte trägt den Rückweg „‹ Betroffene“, mit der alten Auswahl. |
| 67 | Markdown: `unterEbene`, kein Bild aus Nutzertext, nur sichere Links, `noopener` (F:167-173) | Baustein | Schutz vor fremden Abrufen (NW5, TE2). Der Baustein erzwingt es bereits; der Grund steht in seinem Dateikopf. | |
| 68 | `Liste`: Überschriftenebene unter dem Kopf, nur bei eigenständigen Dingen (F:174-177) | Baustein | Folge der Überschriften (BT3). `Seite` und `Teil` zählen die Ebene selbst weiter. | |
| 69 | Bildmarke: eine Geometrie, Symbole nur aus dem Skript (F:178-181) | nicht berührt | Wächter `marke/marke.guard.test.ts` trägt sie. | |
| 70 | App-Farben im Manifest: Kopf-Schwarz (F:181) | neu gefasst | Sonst blitzt beim Start das alte Schwarz auf (`marke/pwaManifest.json:5-6`). | Manifest-Farben folgen dem Kopf in Dämmerung. |

## 7 Rahmen

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 71 | Rail 90 px, Modulpanel, Etikett nie abgekürzt (F:182-185) | neu gefasst | 298 px Navigation neben abgeschnittenen Namen (Rundgang `018-e-ueberblick`). | Fünf Bereiche im Kopf, am Handy unten, immer mit ganzem Wort. Die Module des Bereichs stehen neben dem Titel. |
| 72 | Rail-Fuß klebt nicht, Panel mit fester Spalte und Einsatzdauer (F:194-199) | fällt | Rail und Panel entfallen; die Einsatzdauer zeigt der Anfang der Zeitlinie. | |
| 73 | `navPersistenz`, Griff „Menü“, Selbstklick (F:323-324) | fällt | Es gibt nichts mehr ein- und auszuklappen. | |
| 74 | Der Kopf klebt in jeder Breite (F:186-187) | bleibt | Einsatz, Verbindung, Übung und Alarme müssen immer zu sehen sein (SF8). | |
| 75 | Betriebszeile bei Störung am Handy über dem Kopf (F:188-189, F:249-250) | neu gefasst | Netz weg ist ein Zustand, kein Fehler. | „Ohne Netz seit 1432, 3 nicht gesendet“ steht als Wort im Kopf, in jeder Breite. **(Gegenprüfung)** „3 warten“ sagt nicht, wer wartet; am Lagemonitor heißt es „8 warten“ und meint Menschen (Paket 13). |
| 76 | Einsatzkopf am Handy in einer Zeile; Suche und Benutzermenü in der Schublade (F:189-193, F:241) | neu gefasst | Die eine Zeile hält Platz für die Lage. Alarme liegen heute in der Leiste am Daumen, das ist gut. | Am Handy eine Kopfzeile: Einsatz, ÜBUNG, Verbindung, Zahl der Alarme, Uhr. **(Gegenprüfung)** Die Alarmzeile mit ihrer Taste steht am Handy unten, direkt über der Leiste, sonst geht der Griff zum Alarm verloren, den der Daumen heute hat (HH6, F:241). Suche und Person liegen unter „Mehr“ in der Leiste unten. |
| 77 | Der Seitenkopf klebt, wenn er höchstens ein Drittel der Höhe nimmt (F:200-205) | neu gefasst | Heute beginnt die erste Einheit bei 297 von 900 px (`../seite.js`, Befunde). | Was klebt, nimmt höchstens ein Viertel der Höhe; der Seitentitel klebt nicht. Gerechnet aus `app.css`: Führungswagen 23 %, Tablet mit Hand 21 %, Tablet mit Handschuh und Handy knapp 26 %. Dort klappt die Zeitlinie auf eine Zeile ein. |
| 78 | Modulwechsel zeigt sofort Kopf und Gerippe, auch beim ersten Aufruf (F:206-216, F:218-219) | Baustein | Jede Eingabe wirkt in 100 ms (SF9). `Seite` liefert das Gerippe ihrer Form selbst, keine Seite baut eines. | |
| 79 | Späte Daten reservieren ihre Zeile, CLS unter 0,1 (F:215-218) | neu gefasst | Geht in Zeile 62 auf; der Nachweis `e2e/erstaufruf-cls.spec.ts` bleibt. | Siehe 62. |
| 80 | Zwei Höhen, Stapel nach Rang, `offsetHeader`, Ausnahme mit Vermerk (F:220-230) | Baustein | Mit einer Kopfhöhe und ohne klebenden Seitenkopf braucht es keinen Rang mehr; der Rahmen gibt oben und unten je eine gemessene Höhe aus. | |
| 81 | Fokusabstand unter klebenden Leisten (F:230-232) | neu gefasst | Neu klebt auch unten etwas, das den Fokus verdeckt (BT2). | Der Rahmen hält den Fokus oben und unten frei. Nachweis mit der Tabulatortaste in jeder Seitenform. |
| 82 | Alarme stehen in der Alarmzone, verdecken nichts, schieben den Inhalt; Nachweis im Browser (F:233-240, F:243-244) | bleibt | Bedingung (SF7). | Ein Alarm steht unter dem Kopf und schiebt. **(Gegenprüfung)** Am Handy steht er über der Leiste unten (Nr. 76); der Rahmen meldet die neue Unterkante, damit er weder Inhalt noch Fokus verdeckt. Nie eine schwebende Meldung. |
| 83 | Ab zwei Einträgen bündelt die Zone (F:240) | neu gefasst | Bündeln darf man zum Lesen, nicht zum Quittieren (Moderne 10). | Das Bündel nennt Zahl und Dringendstes. Quittiert wird jeder Alarm einzeln. |
| 84 | ✕ blendet aus, quittiert nur „Öffnen“ und „Gelesen“ (F:242-243) | neu gefasst | Ein Kreuz sieht aus wie erledigt. | „Ausblenden“ steht als Wort da. Ausgeblendetes bleibt gefüllt und im Kopf gezählt. |
| 85 | Im Kopf hat der Einsatzname Vorrang vor Suche und Anzeigen (F:245-248) | bleibt | Wer den Einsatz verwechselt, schreibt ins falsche Tagebuch. | Der Einsatzname hat Vorrang vor allem außer Alarm. Der Prototyp kürzt ihn am Handy zuerst (`app.css`, `.kopfz .einsatz`). |
| 86 | Ohne Handlungsbedarf nur Symbol, Störung mit Wort (F:248-250) | bleibt | Ruhe, die trotzdem zeigt, dass sie geprüft ist. | |
| 87 | Breite freihalten für „Ton blockiert“ (F:250-252) | Baustein | Der Kopf hält feste Plätze; die Regel braucht keinen Leser. Dass ein stummer Alarm genannt wird, bleibt (SF6). | |
| 88 | Tastenhinweise nur bei feinem Zeiger (F:252-253) | Baustein | `Taste` zeigt ihr Kürzel von selbst, wenn eine Maus da ist. | |
| 89 | Wortmarke, „?“ und Hilfe je Breite, Versionszeile (F:192-193, F:253-259) | neu gefasst | Fünf Sonderfälle für einen Verweis. | Hilfe steht im Menü der Person und in der Suche, in jeder Breite gleich. Im Einsatz keine Wortmarke. „Abmelden“ ist ohne Rollen erreichbar. |
| 90 | Jede Fläche mit einem Einsatz kennzeichnet eine Übung, Liste der Flächen (F:260-264) | bleibt | Bedingung (UE1). Die Liste ersetzt der Baustein `Einsatzname`, der die Marke immer mitbringt. | Wer einen Einsatz nennt, nimmt `Einsatzname`. |
| 91 | Übung nur aus der Einsatzart, nie aus dem Namen (F:265-266) | bleibt | Bedingung (UE2). | |
| 92 | Übung nur über `UebungsMarke`, `UebungsBand`, Druckkopf und Vorsatz „ÜBUNG“ (F:119-120, F:266-268) | Baustein | Geht in `Einsatzname`, Rahmen und Druckkopf auf. | |
| 93 | Übung erkennt man an Form und Wort, nicht am Violett (F:268-270) | neu gefasst | Bedingung (UE1). | Schraffur und das Wort „ÜBUNG“. Violett heißt nur noch Übung; der Abschnitt auf der Karte wird farblos (Ansichten 10). |
| 94 | Das Band klebt unter dem Kopf, im Gerät nicht (F:270-271) | neu gefasst | 8 px Schraffur oben und das Wort im Kopf tun dasselbe mit weniger Höhe. | Schraffur über dem Kopf, Wort neben dem Einsatznamen. Beides in jeder Hülle, auch am Gerät. |
| 95 | Arbeitsmodus ohne Rahmen für ETB und Karte (F:272-275, F:278-284) | fällt | Er schaffte Platz, den die Spalten links nahmen (Ansichten 02 und 10). | `?arbeitsmodus=1` landet weiter auf der Seite (TE7). |
| 96 | Was einen Zustand zeigt, wird nie ausgeblendet (F:275-278) | neu gefasst | Das ist die Bedingung hinter dem Arbeitsmodus (SF8). | Immer sichtbar, in jeder Breite und jedem Modus: Einsatzname, ÜBUNG, Verbindung, Alarme, Uhr. Wenn es zutrifft auch: „eine andere Stelle führt“, „Anmeldung endet“, „Ton blockiert“. |
| 97 | Sprunglink zum Inhalt, Ziel je Rahmen (F:285-294) | Baustein | Bedingung (BT3); der Rahmen bringt ihn mit, neu dazu „Zur Schreibzeile“. | |
| 98 | Jede Rahmenebene hat eine Fehlergrenze, letztes Netz an der Wurzel, kein Stack, ein sicherer Ort (F:295-306) | Baustein | Fällt etwas aus, bleibt der Rahmen bedienbar (SF13); der Wächter `App.fehlergrenze.guard.test.tsx` hält es. | |
| 99 | Jede Kachel hat ihre eigene Fehlergrenze (F:307-318) | Baustein | Dieselbe Bedingung, eine Ebene tiefer. `Teil` bringt Fehlergrenze und Zustand mit, nicht nur auf Lageflächen, sondern überall. | **(Gegenprüfung)** Am Lagemonitor bedient niemand: Dort versucht der Teil es mit dem nächsten Datenstand selbst neu, ohne Taste. |

## 8 Module, Namen, Daten

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 100 | Startseite ist der Überblick (F:325-326) | bleibt | Erst die Handlung, dann die Lage. | |
| 101 | ETB direkt dahinter, Aufträge unter Führung (F:326) | Baustein | Die Reihenfolge steht in `einsatz/modulRegistry.ts`, sonst nirgends. | |
| 102 | „Kräfteübersicht“ heißt so, Schlüssel und Route bleiben (F:327-328) | neu gefasst | Übersicht, Einheiten und Personal werden eine Seite (Ansichten 04). | Das Modul heißt „Kräfte“. Schlüssel und Adressen bleiben, alte leiten weiter (TE7). |
| 103 | „Sachverhalt / Meldebild“ bleibt als Begriff der Leitstelle (F:328-329) | bleibt | Fachsprache (FS9). | |
| 104 | Synonyme in `schlagworte`, alter Name bleibt suchbar (F:330-332) | bleibt | Gerade beim Umbau sucht jeder das alte Wort. | |
| 105 | Ein Name je Modul, nur über `modulName` (F:333-335, F:336-337) | bleibt | Ein Begriff heißt überall gleich (FS9). | |
| 106 | `beschreibung` als zweite Zeile, wenige Fachwörter, keine Bedienung (F:335-336) | neu gefasst | Im Kopf ist kein Platz für eine zweite Zeile. | Die Beschreibung erscheint nur in der Suche. |
| 107 | Keine erfundenen Daten, Abwesenheit wird getestet (F:338-339) | bleibt | Bedingung (SF12). | |
| 108 | Liste der eingelösten Tickets (F:339-341) | fällt | Vergangenheit; steht in Git. | |

## 9 Zahlen und Bilder

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 109 | „Lage in Zahlen“ hat immer sechs Plätze, der Überblick kein Band (F:342-343, F:402-404) | fällt | Sechs gleiche Kästen machen „Vermisste 0“ so groß wie „Betroffene 12“ (Rundgang `043-e-lage-dashboard`). | |
| 110 | Lagekennzahlen setzt ein Mensch am Einsatz, nie ein Messwert (F:343-346) | bleibt | Was zu sehen ist, darf nicht von selbst wechseln. | Ein Strang erscheint oder verschwindet nur durch eine Entscheidung am Einsatz. |
| 111 | Neuzuschnitt während der Betrachtung wartet (F:346-347) | Baustein | Geht in Zeile 47 auf (MP2). | |
| 112 | Fuge zeichnet die Zelle, `data-fugenraster` (F:347-351) | fällt | Ohne Kästen keine Fugen. | |
| 113 | Klickbare Zelle rückt um 0, 4 oder 8 px ein, auch Segmente und Karte (F:351-354) | neu gefasst | Der Abstand zwischen Zielen ist Bedingung (HH2), der Einzug nur ein Weg dahin. | Siehe 31 und 54. Ein Test misst den Abstand mit Handschuh in jeder Seitenform. |
| 114 | Notizhöhe fest, Längeres endet mit „…“ und steht im `title` (F:355-358) | neu gefasst | Der `title` erscheint nur beim Zeigen mit der Maus (HH3). **(Gegenprüfung)** Der Grund der festen Höhe ist aber MP2: Ändert sich die Lage, wächst die Notiz und schiebt alles darunter unter dem Finger weg (LFH-691). | Eine Notiz bricht um und wird nie abgeschnitten. Ihre Zeilen sind vorher freigehalten; braucht sie mehr, wartet das Wachsen, solange jemand dort zeigt oder den Fokus hat. Das Wichtige steht vorn. |
| 115 | Diagramme sind eigenes SVG ohne Fremdpaket, Rechnung in reinen Kernen mit Tests, gemeinsame Teile an einem Ort (F:359-363, F:368) | bleibt | Kein Weg hängt am Netz (NW5), und ein Rechenfehler im Bild ist ein falsches Lagebild (ADR-0139). | |
| 116 | Ein Bild mit Aussage in Worten, ein Tab-Stopp, Ablesen mit Zeiger, Finger und Pfeilen (F:363-366) | Baustein | Bedingung (BT7); `Diagramm` verlangt die Aussage als Pflichtangabe. | |
| 117 | Farben vom Aufrufer, offene Spanne gestrichelt (F:366-367, F:425) | neu gefasst | Farbe gehört der Lage. | War ist durchgezogen, kommt ist gestrichelt, jetzt ist eine Linie. Unterschieden wird durch Form und Helligkeit. |
| 118 | Keine Bewegung beim Zeichnen, die Ablesung druckt nicht (F:367-368) | bleibt | Entscheidung des Inhabers vom 02.12.2026. | |
| 119 | Jede Legende ist `Legende`, bei Reihen als Schalter, letzte bleibt an (F:369-375) | fällt | Eine Legende zwingt zum Hin- und Hersehen. | Die Beschriftung steht am Bild. Höchstens drei Reihen, sonst kleine Bilder untereinander. **(Gegenprüfung)** Gilt nur für Diagramme. Karte und gedruckter Lageplan behalten ihre Legende (Paket E, K37, und Paket F, Nr. 57). |
| 120 | `Wasserfall` mit blauer Phasenpalette (F:376-378) | neu gefasst | Die Rechnung aus Zeitstempeln ist gut, die Palette entfällt. | `Spur`: Ist gefüllt, Soll umrandet, in der Zeile des Vorgangs. |
| 121 | `Bilanz`: Brücke mit Farben, `bilanzFehler` prüft die Summe (F:379-381) | neu gefasst | Die Prüfung schützt vor einer Zahl, die nicht aufgeht. | `Zerlegung` unter „Woraus?“ an der Zahl. Geht sie nicht auf, steht das da. |
| 122 | Jede Lagefläche baut sich aus dem Dashboard-Baukasten (F:121-122, F:382-384, F:426) | neu gefasst | Der Gedanke bleibt, die Teile wechseln. | Eine Seite hat genau eine Form und nimmt deren Bausteine. Fehlt einer, entsteht er bei den Bausteinen, nicht in der Seite. |
| 123 | Paneelreihen `1fr 1fr 1.1fr`, `DashboardFlaeche`, `DashboardPaneel`, fünf Paneelarten, Fußband (F:410-420) | fällt | Ein Raster aus gleichen Kästen macht alles gleich wichtig. | |
| 124 | Warnstufe im Kopf, nur bei Achtung und Alarm (F:385-386) | neu gefasst | Sie ist Lage und gehört zur Gefahr, nicht an den Titel. | Offene Gefahr steht als Handlung im Überblick und als Strang im Lagebild. |
| 125 | Handlungsbedarf entsteht nur in `lage/alarmZeile.ts`, für Überblick, Lagebild und Monitor (F:386-389, F:391-393) | bleibt | Drei Flächen dürfen nicht drei Lagen melden (MP6, ADR-0057). | Eine Quelle für „was zu tun ist“. Keine Seite baut eine zweite Sammlung. |
| 126 | Die Zeile hat feste Höhe (F:389) | neu gefasst | Am Handy bleibt vom zweiten Alarm nur „+1“ (Rundgang `handy/018-e-ueberblick`). **(Gegenprüfung)** Ersatzlos fallen darf sie nicht: Als wachsende Liste schöbe jeder neue Alarm die Seite (MP2), und Paket D, Nr. 96, sowie Paket G, Nr. 107, erlauben nur eine Zeile, einmal. | Im Überblick ist sie die Liste selbst, mit ganzem Satz und Taste je Zeile. Überall sonst ist sie eine Zeile, die einmal schiebt; danach ändert sich nur die Zahl. |
| 127 | „Kein akuter Handlungsbedarf“ nur bei vollständigen Quellen (F:389-390) | bleibt | „Nicht geladen“ darf nie wie Entwarnung aussehen (SF10, SF11). | |
| 128 | Sprung grenzt über `?nur=` auf das Gemeinte ein (F:390-391) | bleibt | Ein Hinweis führt mit einem Schritt zur Handlung (SF15, ADR-0161). | Jede Zahl führt zu ihren Gezählten. |
| 129 | „Einsatz starten“: nur offene Punkte, nur mit Schreibrecht, aus einer Quelle (F:395-398) | neu gefasst | Im frischen Einsatz ist das die Handlungsliste. | Ein leerer Einsatz zeigt die Startpunkte als Handlungen, jede mit Taste. |
| 130 | Reihen warten beim ersten Aufbau gemeinsam, später hängt nichts aus (F:398-401, F:406-409) | Baustein | Nichts springt (MP2); die Handlungsliste löst es einmal für alle. | |
| 131 | Fristen stehen über der Falz, am Handy zuerst (F:404-406) | neu gefasst | Bedingung ist, dass die Frist nicht übersehen wird. | Fälliges ist eine Handlung, Kommendes steht rechts auf der Zeitlinie, am Handy als eine Zeile „Als Nächstes“. |
| 132 | Kurze Listen mit höchstens drei Einträgen je Modul (F:420-422) | neu gefasst | Wer führt, denkt in Dringlichkeit, nicht in Modulen. | Geordnet wird nach Dringlichkeit. **(Gegenprüfung)** Umgeordnet wird nie unter Zeiger oder Fokus, dann wartet das Neue mit Zahl (MP2). Was nicht hineinpasst, ist gezählt und nennt seinen schlimmsten Wert. |
| 133 | Ein Abschnitt fällt nie weg, auch leer, gesperrt oder ausgefallen (F:422-423) | neu gefasst | Fehlt etwas, weiß niemand, ob es ruhig ist oder kaputt (SF10). | Ruhiges steht in einer Zeile „Nichts offen bei“. Dort steht ein Name nur, wenn seine Quelle geladen ist. |
| 134 | Überblick sagt, was zu tun ist, Lagebild, was los ist (F:427-431, F:434) | bleibt | Zwei Fragen, zwei Seiten. | |
| 135 | Eine Zahl steht auf genau einer der beiden Seiten (F:431-433) | neu gefasst | Bedingung ist eine Quelle (MP6), nicht ein Ort. | Eine Zahl darf mehrfach stehen, wenn sie aus derselben Rechnung kommt und dieselbe Uhrzeit trägt. |
| 136 | Beide Seiten verweisen im Kopf aufeinander (F:433) | fällt | Dafür ist die Navigation da. | |

## 10 Eine Heimat je Zahl

Diese Regeln sind Fachkern. Keine fällt. Sie nehmen heute 38 Zeilen ein, weil jede Zahl ihre Datei nennt. Vorschlag: ein Modul `lage/zahlen.ts`, das alle Rechnungen weiterreicht, und ein Wächter, der das Zählen in Seiten verbietet. Dann genügt ein Satz.

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 137 | Aufträge, Meldungen, Nachforderungen, Erinnerungen, Lagemeldungen nur aus dem Modulzähler (F:435-441) | Baustein | Der Stab soll über die Lage streiten, nicht über Zahlen (MP6). | Eine Zahl kommt aus `lage/zahlen.ts`. Keine Seite zählt selbst. |
| 138 | Betroffene, Sichtung, Kräfte, Warnstufe, Materialausfall je aus einer Funktion (F:441-443) | Baustein | Wie 137. | **(Gegenprüfung)** Erst Zählung und Farbe trennen: `kraefte/materialVerdichtungKern.ts:23-28` zählt nach der Farbrolle. Wird „verbraucht“ farblos (Paket D, Nr. 38), fehlt es hier im Ausfall, am Server aber nicht. |
| 139 | Ausfall einer Einheit nur über `toenungsGruende`, der Server zählt dieselbe Regel nach (F:443-448) | Baustein | Der Prüffall bindet beide Seiten bereits; die Gründe überleben, auch wenn die Tönung fällt. | |
| 140 | Rückmeldung urteilt je Einheit, nicht über die jüngste Meldung (F:449-450) | Baustein | Sonst verdeckt eine Meldung das Schweigen der anderen. | |
| 141 | Stärke nur über `summiereStaerke` und `staerkeText`, im Abschnitt mit eigener Stärke (F:450-453) | Baustein | Doppelt gezählte Untereinheiten sind eine falsche Stärke (FS7). | |
| 142 | „Kräfte“ sind Köpfe, Fahrzeuge zählen eigens, nur aktive Hilfsstellen (F:453-455) | bleibt | Ein Wort, eine Bedeutung; das muss auch beim Texten bekannt sein. | „Kräfte“ sind Menschen. Fahrzeuge haben eine eigene Zahl. |
| 143 | Belegung eines Bereitstellungsraums nur vom Server, Stärke über `staerkeImRaum`, „noch n belegt“ (F:455-459) | Baustein | Wie 137. | |
| 144 | Lage einer Hilfsstelle nur über `uhsLage.ts` (F:459-461) | neu gefasst | Wird heute vom Lagemonitor verletzt, siehe Punkt 6 oben. | Personen auf Plätzen, Plätze und Wartende sind drei Zahlen, überall. Der Prüffall in `regeln.json` bekommt die Belegung einer Hilfsstelle für Server und Client. |
| 145 | Einheiten ohne Schicht nur über `findOhneSchicht` (F:461-462) | Baustein | Wie 137. | |
| 146 | Lagebild und Lagebesprechung teilen `useLagebild`, Prüffall für beide Sprachen (F:462-464) | Baustein | Der gemeinsame Prüffall ist der eigentliche Schutz. | Zählen Server und Client dasselbe, steht der Fall in `regeln.json`. |
| 147 | Eine Baumlogik der Kräfte, kein eigener Baum je Abnehmer, jede Kraft einmal (F:465-469) | nicht berührt | Fachkern `kraefte/kraeftebaumKern.ts`. Die Tafel ist nur ein neuer Abnehmer. | |
| 148 | Abgestellte Einheiten lösen sich vom Verband, außer in Gliederung, FMS, Funkplan, Fernmeldeskizze (F:469-472) | nicht berührt | Fachentscheidung; gehört in den Dateikopf des Kerns oder nach `frontend/src/kraefte/AGENTS.md`. | |

## 11 Verwaltung: Einstieg

Seitenform: Einrichtung, die oberste Seite als Handlungsliste. Gesehen: Rundgang `fuekw/013-admin-uebersicht` und `handy/013-admin-uebersicht`. „fehlt“ steht dort dreimal gelb, den nächsten Schritt muss man selbst erraten.

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 149 | `/admin` führt auf die Übersicht, immer über `defaultAdminPfad()` (F:479-481) | bleibt | Ein Ziel, alte Verweise halten (TE7). | |
| 150 | Was fehlt, bestimmt nur `admin/bereitschaft.ts`, der Server zählt (F:482-483) | Baustein | Ein Rechenkern mit Dateikopf, der die Regel schon nennt. | |
| 151 | Pflicht sind ein weiterer Benutzer und Fahrzeuge oder Personal, Vorlagen sind Empfehlung (F:483-484) | bleibt | Fachentscheidung. | Was fehlt, steht als Satz mit Taste: „Noch kein Fahrzeug. [Fahrzeug anlegen]“. Ohne Gelb, denn das ist keine Lage. |
| 152 | Zahlen, keine Namen; Demo-Daten zählen nicht mit (F:485) | bleibt | Wer Demo-Fahrzeuge für echte hält, hat im Einsatz keine (UE3). | |
| 153 | Auch die Führungskraft sieht die Übersicht, der Sprung zu Benutzern nur für System-Admins (F:485-486) | bleibt | Rechte setzt der Server, die Oberfläche begründet (MP8). | Wer nicht darf, liest, wer es kann, statt eines fehlenden Knopfs. |

---

## Wo das Streichen gefährlich ist

Diese Zeilen erst umsetzen, wenn der Ersatz steht und geprüft ist.

| Zeile | Was wegfällt | Was passieren kann | Vorher nötig |
| --- | --- | --- | --- |
| 24 | Mono für Kennungen und Funkrufnamen | 0 und O, l und I werden verwechselt und am Funk falsch durchgegeben | Vorleseprobe mit 14 und 16 px, auch mit Handschuhgröße im Dunkeln |
| 29 | Schrift wächst nicht mit | lange Namen brechen oder werden gekürzt, ein Schriftwechsel scheiterte am 17.11. schon an rund 30 Layouttests (`../README.md`) | jede Seitenform bei 390 und 1280 px mit Handschuh |
| 71 bis 80 | klebender Rahmen, Handy-Kopf | Verbindung, Alarm oder Uhr verschwinden | Test, der die fünf Angaben in jeder Breite sucht |
| 17 | Rot am Löschknopf | jemand schließt den Einsatz ab, ohne zu stutzen | zweite Handlung mit genauem Wort in `Rückfrage` |
| 14, 43 | Farben der Warnstufe, Grün für „in Ordnung“ | „akut“ und „hoch“ sind nur an Füllung und Wort zu trennen; umrandet liest sich als quittiert | Probe in Nacht und Sonne, Wort nie weglassen |
| 109, 133 | feste Plätze für Zahlen | eine nicht geladene Zahl gilt als „nichts offen“ | Test: fehlende Quelle bleibt als eigene Zeile stehen |
| 113 | Einzug im Raster | Fehltipper mit Handschuh | gemessener Abstand 16 px, siehe Punkt 1 oben |
| 138 | Farbrolle als Zählregel des Materials (Gegenprüfung) | verbrauchtes Material verschwindet still aus dem Ausfall, Überblick und Lagemonitor nennen zwei Zahlen (MP6) | Zählung nach Statuswert, Prüffall in `regeln.json` |
| 84 | ✕ an der Alarmzone | ein ausgeblendeter Alarm gilt als erledigt | Ausgeblendetes bleibt im Kopf gezählt, bis jemand es quittiert |

## Entscheidungen, die mitgehen müssten

Nichts davon ist geändert. Eine Freigabe des Entwurfs hieße:

| ADR | Was sich ändern müsste |
| --- | --- |
| 0054, 0056 (Rahmen klebt, zwei Höhen, Rang) | „das Dokument rollt“ bleibt; die Ausnahmen für Tafel, Bestand und Karte kommen dazu, Rang und zweite Höhe entfallen |
| 0057 (eine Quelle für den Handlungsbedarf) | der Kern bleibt; dass Überblick und Lagebild keine Zahl teilen, wird „eine Rechnung“ |
| 0067, 0070 (Abstandsraster, Knopfreihe) | Grundabstand statt sechs Stufen, keine antd-Tokens |
| 0094 (Mono, Boden 11 px, Stufen ohne Dichte) | wird abgelöst: eine Schrift (Kennungen erst nach der Vorleseprobe, Gegenprüfung), Boden 14 px, wächst mit |
| 0139 (Diagramme) | bleibt; der Verweis auf den Dashboard-Baukasten entfällt |
| 0053 (Übung), 0161 (`?nur=`) | bleiben; bei 0053 ändern sich die Namen der Bausteine |

## Die neuen Regeln dieses Pakets

Alles darüber hinaus steht in Bausteinen, ihren Dateiköpfen oder Wächtern.

**Gestaltung**

1. Eine Seite ist ganz alt oder ganz neu. Bei Konflikten gewinnt die Einsatzbedingung, dann die Fachfarbe, dann die Gestaltung.
2. Eine Seite hat genau eine Form und höchstens eine Haupttaste. Die Form „Anzeige“ hat keine.
3. Rot heißt handeln, Gelb heißt beachten. Nichts anderes ist rot oder gelb, auch kein Löschknopf und kein Filter. Ausgenommen sind Sichtung und taktische Zeichen an ihrer festen Form. „In Ordnung“ ist farblos.
4. Bedienbares trägt die Unterkante, Information nie.
5. Am `Stand` heißt gefüllt unquittiert und umrandet quittiert, und das Wort steht dabei. Für Sichtung gilt das nicht.
6. Drei Lichter, Dämmerung ist Vorgabe. Fünf Schriftstufen, keine unter 14 px. Schrift, Ziel und Abstand wachsen zusammen. Zwischen zwei Zielen steht mindestens der Grundabstand, mit Handschuh 16 px.
7. Kein Kasten im Kasten, keine Großbuchstaben-Etiketten, keine Mittelpunkt-Ketten, keine Legende an Diagrammen. `Kennung` wird nie gekürzt, sie bricht um; 0 und O, l und I sind darin sicher zu trennen. (Gegenprüfung)
8. Fehlt ein Baustein, entsteht er bei den Bausteinen, mit Karte in drei Lichtern und drei Größen. Seine Regel steht in seinem Dateikopf und nirgends sonst. Elemente reiht `Stapel`.

**Rahmen**

9. Immer sichtbar, in jeder Breite: Einsatzname, ÜBUNG, Verbindung, Alarme, Uhr; dazu jede Störung (andere Stelle führt, Anmeldung endet, Ton blockiert). Der Einsatzname wird zuletzt gekürzt. Was ruhig ist, steht als Zeichen da, was stört, als Wort. Ein nicht aktiver Einsatz trägt seinen Status neben dem Titel.
10. Was klebt, nimmt höchstens ein Viertel der Höhe und verdeckt nie den Fokus. Das Dokument rollt; einen zweiten Rollbereich stellt nur die Seitenform.
11. Wer einen Einsatz nennt, nimmt `Einsatzname`. Eine Übung folgt aus der Einsatzart, nie aus dem Namen.
12. Ein Alarm schiebt, einmal und um eine Zeile; er verdeckt nichts. Am Handy steht er unten beim Daumen, die Zahl im Kopf. (Gegenprüfung) Quittiert wird einzeln, Ausgeblendetes bleibt gezählt.
13. Sonst springt nichts: Neues wartet mit Zahl, Spätes hat seinen Platz vorher.

**Daten**

14. Jeder `Teil` nennt seinen Zustand. Unbekannt ist „—“. „Nichts offen“ steht nur da, wenn die Quelle geladen ist. Ohne Quelle keine Anzeige.
15. Eine Zahl kommt aus `lage/zahlen.ts` und führt zu ihren Gezählten. Zählen Server und Client dasselbe, steht der Fall in `regeln.json`. „Kräfte“ sind Menschen, Fahrzeuge zählen eigens.
16. Was zu tun ist, kommt aus `lage/alarmZeile.ts`. Der Überblick sagt, was zu tun ist, das Lagebild, was los ist. Welche Stränge es zeigt, entscheidet ein Mensch, nie ein Messwert.
17. Ein Diagramm sagt etwas, das ein Satz nicht so schnell sagt: links war, rechts kommt, eine Linie ist jetzt, beschriftet am Bild, ohne Bewegung, ohne Fremdpaket. Gerechnet wird in einem getesteten Kern.
18. Ein Modul hat einen Namen, aus `modulName`. Der alte bleibt suchbar, die alte Adresse gilt. „Sachverhalt / Meldebild“ bleibt der Begriff der Leitstelle.

**Verwaltung**

19. `/admin` führt über `defaultAdminPfad()` auf die Übersicht. Was fehlt, steht als Satz mit Taste. Pflicht sind ein weiterer Benutzer und Fahrzeuge oder Personal. Demo-Daten zählen nicht mit, Namen stehen dort keine. Wer etwas nicht darf, liest, wer es kann.

## Nicht geprüft

- Lagemonitor, Großbild und Handschuhbetrieb habe ich für diese Datei nicht als Bild angesehen, nur im Code und über die Ansichten 11 und 13.
- Namen neuer Bausteine (`Seite`, `Teil`, `Maß`, `Angabe`, `Wahl`, `Einsatzname`) sind Vorschläge. Technische Wörter folgen beim Bau der Regel zur Bezeichner-Sprache.
- Ob ein Wächter jede Regel mit dem Urteil „Baustein“ wirklich erzwingen kann, zeigt erst der Bau.
- Die Regeln zu Knopfreihen, Rückfragen und Filtern in anderen Abschnitten gehören zu anderen Paketen.
