# Regeln G: Entscheidungen und Wächtertests

Geprüft: die Architekturentscheidungen mit Gestaltungsbezug und die Tests in `frontend/src/theme` und `frontend/src/components`, die Aussehen oder Bedienung festschreiben. Stand 23.12.2026. Das ist ein Vorschlag. Bis zur Freigabe gelten die alten Regeln, Entscheidungen und Wächter.

## Ergebnis

Geprüft sind **150 Regeln** an 576 Fundstellen. Eng Verwandtes steht in einer Zeile, gezählt sind Zeilen.

| bleibt | neu gefasst | wandert in einen Baustein | fällt | nicht berührt |
| --- | --- | --- | --- | --- |
| 55 | 44 | 32 | 15 | 4 |

Von den 150 Regeln muss beim Bauen einer Seite kaum noch jemand eine lesen: Übrig bleiben die 13 Sätze am Ende.

**Kurz.** Die Wächter schützen meist das Richtige auf dem falschen Weg: Sie lesen Quelltext, weil antd überall offen steht. Nimmt man Seiten den direkten Zugriff auf antd und gibt den Bausteinen kein `style`, bleiben fünf Prüfungen statt der heutigen Sammlung (Abschnitt 6). Die Verhaltenstests der Bausteine sind dagegen wertvoll. Sie werden zur Abnahmeliste der neuen Bausteine.

**So lesen.** `0053:20` heißt `docs/architektur/entscheidungen/ADR-0053-…md:20`. `t/x:33` heißt `frontend/src/theme/x.test.ts:33`, `k/x:33` heißt `frontend/src/components/x.test.ts:33`, bei beiden auch `.tsx` oder `.guard.test.ts`. Kürzel wie HH2 stehen in den Bedingungen des Entwurfs (Arbeitsordner, `kern/bedingungen.md`).

| Urteil | Bedeutung |
| --- | --- |
| bleibt | gilt weiter, unverändert im Kern |
| neu gefasst | der Zweck bleibt, der Wortlaut ändert sich |
| Baustein | der Zweck bleibt, ein Baustein oder eine der fünf Prüfungen erzwingt ihn; Regeltext und Einzeltest entfallen |
| fällt | schützte nur die alte Gestaltung |
| nicht berührt | vom Entwurf unabhängig |

## Zuerst klären

1. **Der Prototyp dunkelt Fachfarben ab.** `.l-nacht .sk,.l-nacht .z{filter:brightness(.72)}` (`app.css:57`) ändert in der Nacht Sichtungsfarben und taktische Zeichen. Das verletzt FS1 („gleich in jedem Licht“) und FS4 („nicht eingefärbt“). Heute sind die Töne ausdrücklich in beiden Modi gleich (`frontend/src/theme/tokens.ts:35-40`). Vorschlag: Filter streichen, die Nacht über die Helligkeit des ganzen Bildes dunkler machen.
2. **Weiß auf den Sichtungsfarben ist zu schwach.** Heute sind mindestens 7 : 1 verlangt (`t/sichtungKontrast:28`). Gerechnet: SK I 5,9, SK III 6,6, mit dem Nachtfilter 4,7 und 5,0. SK II (15,2) und SK IV (7,2) halten. Vorschlag: die geprüften Flächen aus `frontend/src/theme/tokens.ts:12-18` übernehmen (`#a8071a`, `#135200`).
3. **Drei Farbpaare reichen nur, wenn in der Dämmerung 5 : 1 genügt.** Auf „Erhöht“ hält roter Text 5,1, Nebentext 6,0 und gelber Text 6,8 (gerechnet aus `app.css:4-10`). Die übrigen schwachen Paare nennt Paket A, Punkt 3.
4. **Welche Schwelle gilt in der Dämmerung?** Paket D schlägt „am Tag 7 : 1, sonst 5 : 1“ vor. Das trägt nur, wenn Dämmerung nie bei Tageslicht benutzt wird. Sie ist aber die Vorgabe, also sieht sie jeder, der nichts einstellt, auch mittags im Fahrzeug. LL2 sagt: Die Schwelle folgt dem Licht im Raum. Vorschlag: 7 : 1 auch in der Dämmerung. Dafür müssen nur Nebentext, Rot- und Gelbtext auf „Erhöht“ heller werden. (Gegenprüfung: nachgerechnet und in Paket B und D so übernommen.)
5. **Die Nacht braucht dieselbe Sperre wie der Helligkeitsregler.** Heute geht der Regler bei aktiver Warnung nicht unter 80 % (`t/helligkeit:24`). Ein drittes, dunkleres Licht umgeht diese Sperre. Der neue Boden muss für die Farben der Nacht neu gerechnet werden.
6. **Violett für die Übung ist eine Ausnahme.** Regel 1 sagt, Farbe gehört der Lage. Das Übungsband ist violett (`app.css:88`). Vorschlag: die Ausnahme ausdrücklich nennen, weil eine Verwechslung echte Kräfte kostet (UE1). Wort und Streifen tragen die Aussage auch ohne Farbe.

---

## 1 Architekturentscheidungen

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 1 | Oberfläche aus antd und Tokens (0007:20) | neu gefasst | Bibliothekswahl ist keine Bedingung; offenes antd erzeugt heute die meisten Wächter. | Seiten importieren nur eigene Bausteine. antd darf innerhalb eines Bausteins stecken, bis es ersetzt ist. |
| 2 | Serverzustand in TanStack Query mit zentralen Schlüsseln (0007:22) | nicht berührt | Datenhaltung, keine Gestaltung. | |
| 3 | Keine zweite Komponenten- oder Zustandsbibliothek (0007:24) | bleibt | Zwei Bibliotheken nebeneinander ergeben zwei Bedienweisen. | |
| 4 | PWA: `/api/` nie aus der App-Hülle, Browserspeicher nur nach Regeln (0007:26, 0007:29) | nicht berührt | Technik und Datenschutz. | |
| 5 | Übung nur aus der Einsatzart, nie aus Name, Stichwort, Vorlage (0053:20, 0053:27) | bleibt | Ein Name mit „Übung“ darf keinen echten Einsatz abwerten (UE2). | |
| 6 | Übung immer mit dem Wort, nur über `UebungsMarke`, `UebungsBand`, Druckkopf und Präfix; neue Flächen vom ersten Tag (0053:22, 0053:28) | neu gefasst | Zweck bleibt (UE1); auf der Seite erledigt es `Einsatzname`, niemand soll daran denken müssen. | Wer einen Einsatz nennt, nimmt `Einsatzname`. Der Baustein setzt „ÜBUNG“ selbst, im Titel, im Druck und im Bild als Präfix. |
| 7 | Das Dokument rollt, der Inhalt hat keinen eigenen Rollbereich (0054:24, 0054:26) | neu gefasst | Zurück-Sprung und Fokusabstand hängen daran; Tafel und Karte brauchen aber eine zweite Fläche. | Das Dokument rollt. Einen zweiten Rollbereich stellt nur die Seitenform: Tafel, Karte, Bestand mit Akte. |
| 8 | Zwei Höhen, `--lfh-kopf-oben` und `--lfh-rahmen-oben` (0054:28) | neu gefasst | Rail und Modulpanel entfallen, also auch der Unterschied der beiden Höhen. Neu ist die Leiste unten. | Der Rahmen meldet zwei Höhen: was oben steht und was unten steht. Klebendes und Fokusabstand lesen nur diese. |
| 9 | Seitenkopf klebt nur bis zu einem Drittel der Fensterhöhe (0054:30) | neu gefasst | Oben und unten stehen jetzt Leisten; auf 390 px bleibt sonst zu wenig Inhalt (HH8, BT2). | Kopf und Zeitlinie nehmen zusammen höchstens ein Viertel der Höhe, sonst klappt zuerst die Zeitlinie ein. |
| 10 | Jede Handlung, die beendet, gehört zu einer von fünf Arten mit Verb, Ort, Sicherung (0055:20) | bleibt | Verhindert, dass „Entfernen“ mal löst und mal löscht (SF2, FS9). Tabelle steht in Paket C. | |
| 11 | „Entlassen“ und „Stornieren“ nie als Hauptaktion oder Kopfknopf (0055:24, 0055:25) | Baustein | `Seite` nimmt für die Haupttaste keine beendende Handlung an. | |
| 12 | Kein Rückgängig, das nicht den Stand davor herstellt (0055:28) | bleibt | Ein falsches Rückgängig ist schlimmer als keines (SF1). | |
| 13 | Im ⋮ ist nur Unumkehrbares rot (0055:30) | neu gefasst | Rot gehört der Lage (LL6). Der Schutz kommt aus Ort, Wort und zweiter Handlung. | Unumkehrbares ist nie rot. Es steht zuletzt und abgesetzt, und die zweite Taste nennt Tat und Sache. |
| 14 | `BeendenAbschnitt` und `useHoldGeloest` sind die einzigen Bausteine dafür (0055:32) | Baustein | `Akte` stellt den letzten Abschnitt; die gelöste Zeile hält ihren Platz (MP2). | |
| 15 | Höchstens zwei Knöpfe im Kopf, der Rest im ⋮ (0055:35) | neu gefasst | Regel 2 ist strenger. | Eine Ansicht hat eine Haupttaste. Alles Seltene steht unter „Mehr“. |
| 16 | Der Kopf klebt in jeder Breite (0056:22) | bleibt | Einsatz, Verbindung, Übung, Alarme und Uhr sind immer zu sehen (SF8). | |
| 17 | Rang aus `RAHMEN_RANG`, `top` aus dem Stapel, kein `top: 0`, Neues hängt unter dem Rahmen (0056:24, 0056:27, 0056:29) | Baustein | Der Rahmen ist ein Raster mit festen Plätzen; dann gibt es keinen Stapel mehr zu rechnen. | |
| 18 | Alarme entstehen nur in `lage/alarmZeile.ts`, keine eigene Sammlung je Seite (0057:24, 0057:27) | bleibt | Zwei Alarmlisten widersprechen sich im Einsatz (MP6). | |
| 19 | Lagemonitor zeigt nur Zahlen, Einheiten und Abschnitte; Sofortmeldung ohne Inhalt (0057:29, 0057:31) | bleibt | Der Bildschirm hängt offen im Raum (PD5). | |
| 20 | Überblick und Lagebild teilen keine Kennzahl (0057:34) | neu gefasst | Die Bedingung ist die gleiche Quelle, nicht das Verbot. | Dieselbe Zahl darf zweimal stehen, wenn sie aus derselben Rechnung kommt und dasselbe Wort trägt. |
| 21 | Sechs Schriftstufen, keine Zahl außerhalb des Themes (0058:21, 0058:25, verworfen) | fällt | Schon abgelöst; der Gedanke steht in Zeile 32. | |
| 22 | Schriftstufen wachsen mit der Dichte (0058:27, verworfen) | neu gefasst | Regel 6 holt sie zurück. Der erste Versuch scheiterte am Layout, also gehört der Beweis dazu. | Schrift, Ziel und Abstand wachsen zusammen: 16, 18, 20 px bei 36, 48, 72 px. Jede Seitenform besteht die Bildmessung in allen drei Größen. |
| 23 | Zoom nie sperren (0058:29); Mono nur für Zahl, Zeit, Kennung (0058:30) | bleibt | Zoom ist Bedingung (LL12). Der Mono-Teil fällt mit Zeile 33. | |
| 24 | Abstandsraster je Dichte, antd-Tokens, kein Kompakt-Export, Wächter ohne Schuldliste (0059:21, 0059:24, 0059:25, 0059:27, 0059:29, 0067:22, 0067:25, 0067:26, 0067:28, 0067:30) | neu gefasst | Achtzehn Werte werden zu einem Grundabstand je Hand. | Abstände sind Vielfache des Grundabstands: 8, 10, 16 px. Seiten schreiben keine Abstände, das tun die Bausteine. |
| 25 | Bausteinwahl steht genau einmal, jede Karte dort, README ohne Ticketnummern, Kartenregel an der Karte (0060:18, 0060:20, 0060:22, 0060:24) | bleibt | Mit weniger Regeltext wird diese Tabelle der wichtigste Einstieg. | |
| 26 | Umschalten der Fläche ist eine `tablist`, kein antd `Tabs`, kein `Radio.Group` als Knopf (0061:17, 0061:19, 0061:20) | Baustein | `Wahl` ist der einzige Umschalter und setzt die Rolle für Tastatur und Vorlesen selbst (BT1). | |
| 27 | Höchstens eine Segmentleiste über einer Liste (0061:21) | neu gefasst | Zweck ist Ruhe über der Liste. | Über einer Liste steht höchstens eine `Wahl`, alles andere ist ein genannter Filter. |
| 28 | Führt ein Reiter auf eine andere Seite, wählt Enter (0061:22) | Baustein | Pfeiltasten dürfen niemanden wegtragen (BT5). `Wahl` erkennt Adressen. | |
| 29 | Tabelle: fester Kopf mit gerechneter Mindestbreite, Breiten gerechnet statt gemessen, Aktionsspalte bleibt im Bild, keine Seite baut nach (0062:22, 0062:25, 0062:33, 0062:35) | Baustein | Vergleichen braucht stehenden Kopf und Kennung; Rechnen verhindert Springen (MP2). | |
| 30 | In der Zelle schwebt die Bearbeitung (0062:28) | neu gefasst | In `Bestand` ändert man in der Akte daneben, in der Tabelle selten. | In einer Tabelle öffnet die Änderung über der Zelle. Die Zeile wird nie höher. |
| 31 | Der Spaltenschalter zählt erst nach eigener Wahl (0062:31) | fällt | **(Gegenprüfung)** Paket C, Nr. 16, streicht den Schalter; dann zählt auch nichts. | |
| 32 | Text nur aus Stufe und Ton, keine Zahl, kein `style` (0065:26, 0065:28, 0071:30, 0071:32, 0071:39, 0087:30, 0087:32, 0087:41, 0094:28, 0094:41, 0094:45) | Baustein | `Textstufe` kennt fünf Stufen und drei Töne, sonst nichts. | |
| 33 | Mono für Zahl, Zeit, Kennung, Funkruf; Meta in Textschrift; `monoStil` (0065:29, 0065:31, 0071:35, 0071:36, 0071:37, 0087:33, 0087:36, 0087:39, 0094:34, 0094:37, 0094:38) | neu gefasst | Bedingung sind gleich breite, unverwechselbare Ziffern (FS12), nicht eine zweite Schrift. Paket A sagt: 0 und O trennt DINish kaum. | Eine Schrift mit gleich breiten Ziffern. Kennungen bestehen vor dem Umbau einen Vorleseversuch, sonst bekommen sie eine eigene Schrift. |
| 34 | Boden 11 px, kein kleineres Literal (0087:40, 0094:30, 0094:31) | neu gefasst | 11 px liest im Fahrzeug niemand sicher. | Keine Schrift unter 14 px, außer in Druck und in Zeichnungen mit eigenem Maßstab. |
| 35 | Schriftstufen hängen nicht von der Dichte ab (0071:40, 0087:43, 0094:42) | fällt | Widerspricht Regel 6, siehe Zeile 22. | |
| 36 | Abstand mit `Stapel`, Feldbreite mit `Feld` (0065:32, 0071:42, 0087:44, 0094:43) | Baustein | Bewährt; `Feld` rechnet künftig in Zeichen, damit die Breite mit der Schrift wächst. | |
| 37 | Schuld wächst nicht, beim Anfassen umstellen (0065:34, 0087:46, 0094:46, 0094:47, 0070:26, 0070:28) | fällt | Eine neue Seite ist ganz neu; alte Dateien werden gelöscht statt gelistet. | |
| 38 | Protokollierte Personendaten nie live, eigener protokollfreier Stand (0066:19, 0066:22, 0066:25, 0066:28) | bleibt | Jeder Abruf eines Personendetails wird protokolliert; Nachladen fälscht das Protokoll (PD1, MP5). | |
| 39 | Knopfreihe mit festem Abstand, ohne `style`, ordnet nicht um (0070:20, 0070:23, 0070:24, 0070:25) | neu gefasst | Bedingung ist der Abstand der Ziele (HH2). | `Tastenreihe` hält 8 px, mit Handschuh 16 px. Sie ändert keine Reihenfolge. |
| 40 | Kein Diagrammpaket, `d3-scale` und `d3-shape` erlaubt, eigenes SVG, reiner Rechenkern (0139:20, 0139:22, 0139:26, 0139:31) | bleibt | Kein Paket kennt die Regeln für Zeit, Jetzt-Linie und Lücken; die Zeitlinie nutzt denselben Kern. | |
| 41 | Diagramm folgt dem Dashboard-Baukasten (0139:29) | neu gefasst | Der Baukasten fällt, die Bedingung bleibt (BT7). | Ein Diagramm ist ein Bild mit einem Satz als Aussage und mit der Tastatur ablesbar. |
| 42 | Sprung auf genau das Gezählte (`?nur=`), Zielseite nennt den Filter, einzelner Treffer hervorgehoben (0161:26, 0161:29, 0161:32, 0161:35, 0161:37, 0161:40, 0161:42) | bleibt | Eine Zahl, die man antippt, muss zu ihren Gezählten führen (SF14, SF15). | |
| 43 | Sprung auf ein Feld (`?feld=`): im Bild, hervorgehoben, Fokus, öffnet nichts (0162:22, 0162:25, 0162:27, 0162:31, 0162:32, 0162:33) | bleibt | Der Hinweis führt mit einem Schritt hin (SF15). Steht die Handlung schon im Hinweis, braucht es den Sprung nicht. | |

**Folge für die Dateien.** Eine angenommene Entscheidung wird nicht umgeschrieben, sondern abgelöst. Vorschlag: **eine** neue Entscheidung „Gestaltung Lebenslinie“ löst 0054, 0056, 0061, 0062, 0067, 0070 und 0094 ab und fasst 0007:20, 0053:22, 0055:30, 0055:35 und 0057:34 neu. Ihre Prüfblöcke hängen an festen Dateien (zum Beispiel 0054:36-44, 0056:35-41, 0094:52-68) und müssen im selben Schritt mitgehen, sonst wird der Lauf rot.

## 2 Wächter und Messungen in `frontend/src/theme`

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 44 | Licht wird gemerkt, kein Absturz bei gesperrtem Speicher, feste Ansicht möglich (t/ThemeModeProvider:92, t/ThemeModeProvider:465, t/ThemeModeProvider:522) | bleibt | Ein gesperrter Browserspeicher darf die App nicht lahmlegen. | |
| 45 | Nachtbetrieb ist Vorgabe (t/ThemeModeProvider:210) | neu gefasst | Bedingung ist dunkel ohne hellen Blitz (LL10). | Dämmerung ist Vorgabe. Der erste gemalte Punkt trägt schon das gewählte Licht. |
| 46 | Dichte aus der Zeigerart, eigene Wahl gewinnt, nie Wechsel während der Sitzung, Handschuh nur auf Wahl (t/ThemeModeProvider:127, t/dichte:12, t/dichte:23, t/dichte:48) | bleibt | Handschuh raten macht die App für alle anderen unbrauchbar (HH5). | Maus oder Hand folgt dem Zeiger. Handschuh wählt nur der Mensch, je Gerät. |
| 47 | Dichte kommt nie aus der Person (t/dichteQuelle:40) | bleibt | Dieselbe Person hat am Tablet Handschuhe und am Tisch keine. | |
| 48 | Einzelmaße der antd-Teile: Kreuz, Knopfachse, Switch, Klappkopf, Kästchen, Optionsknopf, Tab, Radio, Fußfuge (t/ThemeModeProvider:172, t/ThemeModeProvider:238, t/ThemeModeProvider:260, t/ThemeModeProvider:321, t/ThemeModeProvider:350, t/ThemeModeProvider:375, t/ThemeModeProvider:426, t/tokens:220, t/tokens:264, t/tokens:303, t/tokens:334, t/tokens:356, t/tokens:381, t/tokens:415, t/tokens:525) | Baustein | Jeder Test misst dasselbe Ziel an einem anderen antd-Teil. Die Bildmessung prüft alle Ziele auf einmal (HH1). | |
| 49 | Bewegung reduzieren kürzt auf 1 ms (t/ThemeModeProvider:543) | bleibt | Eingestellt ist eingestellt (BT9). | |
| 50 | Abstände nur aus dem Raster, Rinne und Kopfpolsterung an allen Stellen verdrahtet, Leistenabstand (t/abstandsraster:142, t/seitenrinne:33, t/kopfpolsterung:55, t/rollen:352, t/tokens:189) | Baustein | `Seite` und Rahmen setzen die Rinne an einer Stelle. | |
| 51 | Kontrast in fünfzehn Einzeltests: Auswahl, Bedienung, Fehlertext, Fundstelle, Gefahr, Gesperrt, Hinweis, Körperschema, Rahmen, Statusknopf, Übung, ETB-Kante, Schäden, Textfarben, Textstufen (t/auswahlKontrast:59, t/bedienKontrast:33, t/bedienKontrast:67, t/bedienKontrast:113, t/fehlertextKontrast:40, t/fundstelleKontrast:23, t/fundstelleKontrast:37, t/gefahrKontrast:33, t/gesperrtKontrast:58, t/hinweisKontrast:30, t/koerperschemaKontrast:19, t/rahmenKontrast:18, t/statusKnopfKontrast:30, t/uebungKontrast:22, t/etbTypKanteKontrast:34, t/etbTypKanteKontrast:50, t/schadenFarben:14, t/tokens:456, t/textstufen:48, t/textstufen:82) | neu gefasst | Die Schwellen sind Bedingung (LL1 bis LL4, BT6), die Aufteilung ist es nicht. | Eine Tabelle nennt jedes erlaubte Paar aus Zeichen und Grund je Licht, auch gewählt, überfahren, gedrückt, getönt und gesperrt. Text 7, nachts 5, Gesperrtes 4,5, Kanten und Fokus 3. |
| 52 | Übung teilt ihren Ton mit nichts anderem (t/uebungKontrast:49) | bleibt | Sonst sieht eine Warnung nach Übung aus. | |
| 53 | Farbe nur aus der Rollenquelle, keine kopierten Werte, CSS gleich TypeScript (t/cssFarbquelle:91, t/gate5:82, t/rollen:199, t/rollen:264) | neu gefasst | Zwei handgepflegte Listen brauchen einen Wächter, eine Quelle nicht. | Farben, Schrift und Maße stehen in einer CSS-Datei. TypeScript wird daraus erzeugt. Farbwerte stehen sonst nirgends. |
| 54 | Rot bedient nichts, Statusrollen sind verschieden (t/rollen:313, t/rollen:314, t/rollen:322) | bleibt | Regel 1 und LL6; heute schon geprüft, jetzt ohne Ausnahme für den Gefahrknopf. | |
| 55 | Schriften liegen lokal und sind vor dem ersten Bild da, mit Frist (t/rollen:329, t/schriften:24, t/schriften:107) | bleibt | Ohne Netz und ohne fremden Abruf (TE2, NW5); späte Schrift lässt alles springen (MP2). | |
| 56 | Rahmen in jedem Modus gleich dunkel (t/rollen:378) | neu gefasst | Nur der Kontrast bei Tageslicht ist Bedingung (LL2). | Der Kopf hat eigene Farben je Licht, sein Text hält am Tag 7 : 1. |
| 57 | Schriftskala: Stufen, Literale, Boden 11 (t/rollen:411, t/rollen:433, t/rollen:490, t/schriftgroesse:100) | neu gefasst | Mit fünf Stufen im Baustein bleibt ein Verbot. | `font-size` steht nur in der CSS-Datei der Stufen. Lint-Regel ohne Schuldliste. |
| 58 | Kein künstlicher Fettdruck (t/rollen:498) | bleibt | Verschmierte Ziffern liest man falsch; es gibt nur die geladenen Schnitte. | |
| 59 | Feste Feldbreiten (t/rollen:516) | Baustein | `Feld` rechnet in Zeichen. | |
| 60 | Feldschrift bei Berührung mindestens 16 px (t/rollen:533) | Baustein | Sonst zoomt iOS beim Tippen; mit 16, 18, 20 px immer erfüllt. | |
| 61 | Dichte-Staffel; „Handschuh ändert die Hand, nicht das Auge“ (t/tokens:36, t/tokens:43) | neu gefasst | Regel 6 kehrt genau diesen Satz um. | Drei Hände: 36, 48, 72 px Ziel mit 16, 18, 20 px Schrift. |
| 62 | Flächenmaße und Navigations-Drawer (t/tokens:168, t/tokens:201) | fällt | Rail, Modulpanel und Drawer gibt es nicht mehr. | |
| 63 | Meldung am Feld ohne Kasten (t/tokens:557) | Baustein | `Feld` und `Angabe` bringen ihre Meldung mit (SF5). | |
| 64 | Zeichenplatte: taktische Zeichen stehen nachts auf hellem Grund, mindestens 7 : 1 (t/tokens:574) | bleibt | Einzige Art, Zeichen nachts zu lesen, ohne sie umzufärben (FS4). Der Prototyp dunkelt stattdessen ab. | Taktische Zeichen stehen in jedem Licht auf ihrer Platte und werden nie gefiltert. |
| 65 | Vier Flächenstufen, je Schritt mindestens 1,10 : 1 (t/tokens:610) | neu gefasst | Ohne Rahmen trägt die Fläche die Gliederung. Der Prototyp liegt nachts bei 1,08. | Steht als Zeile in der Kontrasttabelle. |
| 66 | Gesperrt heißt gestrichelt, und gestrichelt ist nie frei (t/gesperrtZeichen:76, t/gesperrtZeichen:135) | neu gefasst | Regel 2 gibt ein klareres Zeichen: Was keine Unterkante hat, ist nicht bedienbar. | Gesperrtes verliert die Unterkante, trägt ein Schloss, bleibt lesbar und nennt den Grund als Text. |
| 67 | Helligkeit: Stufen 100 bis 20 %, bei Warnung nie unter 80 %, Boden gerechnet, nicht im Druck, vor dem ersten Bild (t/helligkeit:24, t/helligkeit:56, t/helligkeit:99, t/helligkeit:120, t/helligkeit:148, t/helligkeitProvider:48, t/helligkeitProvider:101) | bleibt | Ein Alarm darf nicht weggedimmt sein (LL8). | Gilt für jedes Licht, auch für „Nacht“. |
| 68 | Sichtung: Schrift mindestens 7, Kante 3, getönt und schraffiert erkennbar, Tote eigen (t/sichtungKontrast:28, t/sichtungKontrast:34, t/sichtungKontrast:38, t/sichtungKontrast:62, t/sichtungKontrast:84) | bleibt | Eine verwechselte Sichtung kostet Leben (FS1). Der Prototyp verfehlt es, siehe Punkte 1 und 2. | |
| 69 | Statusvertrag: jeder Wert hat ein Wort, kein kräftiger Ton für Normales, zweiter Kanal neben der Farbe; Zuordnungen nur in `statusFarben.ts` (t/statusFarben:48, t/statusFarben:126, t/statusFarben:140, t/statusVertrag:326) | neu gefasst | Regel 1 und LL5 leben hier. Aus 39 Karten mit eigenen Tönen wird eine Einordnung. | Jeder Zustand wird einmal eingeordnet: handeln, beachten oder ruhig. Dazu ein Wort. Ein neuer Wert ohne Einordnung baut nicht. |
| 70 | Fachliche Zuordnung je Karte: Fristen, Ablösung, Aufbewahrung, Verpflegung, Betreuung, Auslastung, Material, Betroffene, Einsatz, Dringlichkeit, Abschnitt, Wasserfall (t/statusFarben:95, t/statusFarben:101, t/statusFarben:112, t/statusFarben:121, t/statusFarben:145, t/statusFarben:150, t/statusFarben:159, t/statusFarben:170, t/statusFarben:177, t/statusFarben:185, t/statusFarben:452, t/statusFarben:463, t/statusFarben:497, t/statusFarben:510, t/statusFarben:520, t/statusFarben:549, t/statusFarben:602, t/statusFarben:635, t/statusFarben:666, t/statusFarben:690, t/statusFarben:945, t/statusFarben:1084) | neu gefasst | Was dringend ist, hat das Fach entschieden; diese Entscheidung zieht mit um, der Farbton nicht. | Jede heutige Zuordnung geht einzeln in die Tabelle aus Zeile 69. Wer eine Stufe ändert, begründet es fachlich. |
| 71 | Amtliche Stufen: DWD, CAP, Pegel, Hochwasser, Luft, Strahlung und Copernicus (t/statusFarben:238, t/statusFarben:286, t/statusFarben:362, t/statusFarben:379, t/statusFarben:396, t/statusFarben:424, t/statusFarben:705, t/statusFarben:734, t/statusFarben:770, t/statusFarben:812, t/statusFarben:908) | bleibt | Die Behörde bestimmt die Stufe, nicht die Gestaltung (FS11). | Stufe und Wortlaut bleiben amtlich. In der Liste steht sie als `Stand`, die amtliche Farbe nur auf der Karte. |
| 72 | Farben der Kartenebenen und Fremdebenen unterscheidbar (t/statusFarben:956, t/statusFarben:1049) | neu gefasst | Auf der Karte trennt Farbe viele Flächen auf einmal. | Kartenfarben gibt es nur auf der Karte, und keine ist Rot, Gelb oder eine Sichtungsfarbe. Amtliche Stufen sind die Ausnahme. |
| 73 | Eigene Farbe je ETB-Typ (t/statusFarben:848) | fällt | Der Typ steht als Wort da, Farbe gehört der Lage. | |
| 74 | antds Nachtberechnung verändert die Signalfarben nicht (t/statusFarben:925) | fällt | Reine Folge der Bibliothek. | |
| 75 | Zoom bleibt frei (t/zoomFrei:11) | bleibt | Wer schlecht liest, zieht die Seite groß (LL12). | |

## 3 Quelltextwächter in `frontend/src/components`

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 76 | Seite mit Sprungadresse sagt, wenn das Ziel fehlt; ein Filter darf das Ziel nicht verstecken (k/DeeplinkHinweis:48, k/DeeplinkHinweis:69) | bleibt | Ein stilles Nichts nach dem Tippen auf einen Alarm ist gefährlich (SF16, SF14). | `Seite` verlangt für jede Sprungadresse einen Text für „nicht gefunden“. |
| 77 | Der Rückweg führt an die gemerkte Liste (k/ListenRueckweg:39) | Baustein | `Akte` bringt den Rückweg mit alter Auswahl mit. | |
| 78 | Keine veralteten antd-Eigenschaften (k/antdVeraltet:37) | fällt | Reine Pflege der Bibliothek; sie steckt nur noch in Bausteinen. | |
| 79 | Listen gehen über `Datensicht`, Kataloge über `KatalogTabelle`, mit Bestandslisten und Freistellungen (k/datensicht:675, k/katalogTabelle:302, k/katalogTabelle:378, k/katalogTabelle:501, k/katalogTabelle:569, k/katalogTabelle:605) | Baustein | `Bestand` und `Tabelle` sind die einzigen Wege; ohne antd-Import gibt es keinen Umweg. | |
| 80 | Eine Maske schließt nicht, wenn etwas eingegeben ist (k/dialogEingabe:140) | bleibt | Ein Tipp daneben darf keine Eingabe löschen (SF4). | Der Dialogbaustein schließt nie durch Tippen daneben. Kein Schalter dagegen. |
| 81 | Keine Klein-Angabe an Bedienelementen (k/dichte:335) | Baustein | Bausteine nehmen kein `size` an (HH1). | |
| 82 | Verben: Erfassen, Anlegen, Speichern (k/erfassungsVerb:143); Erklärtexte (k/erklaertext:110); „Erreichbarkeit“ und ihre Wörter (k/erreichbarkeit:44); „Vorgabe“ statt Default (k/vorgabe:159); „‹Feld› fehlt“ (k/pflichtRegel:50) | neu gefasst | Ein Begriff je Sache ist Bedingung (FS9). Fünf Wächter dafür sind zu viel. | Eine Wortliste mit einem Wächter: verbotenes Wort, richtiges Wort, Grund. „Übernehmen“ kommt als Verb für Angaben dazu. |
| 83 | Breite eines Felds nur über `Feld` (k/feld:262) | Baustein | `Feld` und `Angabe` sind die einzigen Eingaben. | |
| 84 | Knopfreihen nur über `Knopfreihe` (k/knopfreihe:153) | Baustein | Den Abstand misst die Bildmessung, nicht der Quelltext (HH2). | |
| 85 | Rechtsklick und ⋮ zeigen dieselben Handlungen, Auslöser einheitlich (k/kontextMenue:56, k/menueAusloeser:54) | Baustein | Ein Ding nennt seine Handlungen einmal, Zeile, Akte und Rechtsklick lesen sie. | |
| 86 | Rot im Menü nur für Unumkehrbares (k/menueFarbe:49) | fällt | Bausteine kennen keine rote Taste, siehe Zeile 13. | |
| 87 | Rang des Rahmens (k/rahmenOben:141) | Baustein | Festes Raster, siehe Zeile 17. | |
| 88 | Die rote Taste nennt die Handlung (k/rueckfrage:102) | neu gefasst | Bedingung ist der Wortlaut (SF2), nicht die Farbe. | Der Baustein `Rueckfrage` verlangt Tat und Sache als Text. „OK“, „Ja“ und „Bestätigen“ stehen auf der Wortliste. |
| 89 | Kein Radio als Knopf, nur `Segmentleiste` (k/segmentleiste:47) | Baustein | `Wahl` ist der einzige Umschalter. | |
| 90 | Ungespeichertes ist sichtbar (k/speicherKnopf:39) | Baustein | `Angabe` und `Erfassung` zeigen offene Eingaben selbst (SF4). | |
| 91 | Kein Fehler als Toast (k/speicherfehler:88) | bleibt | Der Grund muss dort stehen bleiben, wo gedrückt wurde (SF5). | Es gibt keinen Toast. Ein Lint-Verbot auf `message` und `notification` genügt. |
| 92 | Harte Zeitgrenzen sind selten; eine Rückfrage sieht nicht aus wie eine Ablehnung (k/ungewoehnlich:75, k/ungewoehnlich:112) | bleibt | Der Einsatz ist ungewöhnlich; sperren hieße falsche Zeiten erzwingen (SF3). | |
| 93 | Fensterbreite nur über `useViewport` (k/useViewport:152) | neu gefasst | Teile richten sich nach ihrem Platz, nicht nach dem Fenster. | Bausteine nutzen Container Queries. Nur der Rahmen fragt nach dem Fenster. |
| 94 | Zahlenfelder kappen und runden nicht still (k/zahlfeld:56) | bleibt | Aus 1200 darf nicht 999 werden (SF4). | Das Zahlenfeld meldet statt zu ändern. |

## 4 Bausteintests, die Aussehen oder Bedienung festschreiben

Hier zählt die Trennung: Maße und Farben fallen, Verhalten bleibt. Die Verhaltenstests sind die Abnahmeliste der neuen Bausteine.

| Nr. | Regel, Fundstelle | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- | --- |
| 95 | Paneel mit Rahmen, Radius 0, Kopf 38 px; Fugenraster (k/instrument/Paneel:49, k/instrument/Paneel:57, k/instrument/Paneel:64, k/instrument/DashboardPaneel:40, k/instrument/DashboardPaneel:116, k/instrument/fugenraster:16) | fällt | Kästen und Fugen sind die alte Sprache. | |
| 96 | Augenbraue in Großbuchstaben, Meta-Zeile mit Mittelpunkten (k/instrument/Augenbraue:7, k/instrument/MetaZeile:15) | fällt | Blasse Etiketten und Ketten liest niemand; Überschriften werden echte Überschriften (BT3). | |
| 97 | Feldname sichtbar, Fehlerzeile mit dem Feld verbunden, Breiten (k/instrument/Feldetikett:7, k/instrument/FeldFehler:7, k/instrument/Feld:14, k/instrument/Feld:153, k/instrument/Feld:190) | Baustein | Sichtbare Beschriftung und Grund am Ort sind Bedingung (BT8, SF5). | |
| 98 | `Textstufe`, `Stapel`, `rollenwerte` (k/instrument/Textstufe:8, k/instrument/Stapel:13, k/instrument/rollenwerte:5) | Baustein | Bleiben als Bausteine mit weniger Stufen. | |
| 99 | Knopfreihe: Abstand, am Handy gestapelt, Haupttaste zuletzt (k/instrument/Knopfreihe:21, k/instrument/Knopfreihe:80) | neu gefasst | Daumenweg (HH6). | Am Handy liegt die Haupttaste unten in voller Breite, „Abbrechen“ darüber. |
| 100 | Kennzahl: Laden, leer, gesperrt, Ausfall verschieden; unbekannt „—“ (k/instrument/Kennzahl:25, k/instrument/PaneelZustand:25, k/SeitenZustand:22, k/SeitenZustand:72, k/SeitenZustand:118, k/SeitenZustand:225, k/SeitenZustand:307, k/SeitenZustand:372) | bleibt | „0 Vermisste“ ist eine Aussage, „nicht geladen“ eine andere (SF10). | Jeder Teil einer Seite nennt seinen Zustand. |
| 101 | Kennzahl: Ton, Kante, Band, Statuspunkt, Zielmaß (k/instrument/Kennzahl:57, k/instrument/Kennzahl:128, k/instrument/Kennzahl:154, k/instrument/Kennzahl:271, k/instrument/Kennzahl:401) | neu gefasst | Eine Zahl ohne Bezug hilft nicht. | `Maß` zeigt Zahl und Bezug, die Uhrzeit nur nach Paket D, Nr. 33 (Gegenprüfung). Ist sie antippbar, trägt sie die Unterkante und führt zu den Gezählten. |
| 102 | Status: randlos getönt, 24 px; Marke; Statusfläche; Legende (k/instrument/Status:27, k/instrument/Marke:8, k/instrument/statusFlaeche:16, k/instrument/diagramm/Legende:22, k/instrument/diagramm/Legende:48) | neu gefasst | Regel 5 braucht mehr als „getönt“. | `Stand` kennt gefüllt (offen), umrandet (quittiert) und schlicht (ruhig), immer mit Wort. |
| 103 | Segmentleiste: Tastatur, Rolle, Zielmaße (k/instrument/Segmentleiste:46, k/instrument/Segmentleiste:375, k/instrument/Segmentleiste:445, k/instrument/Segmentleiste:517, k/instrument/Segmentleiste:543); ihre 1-px-Kante (k/instrument/Segmentleiste:204) | Baustein | Tastaturweg und Rollen ziehen unverändert in `Wahl` um (BT1). Die Kante entfällt. | |
| 104 | Schnellerfassung: Rahmen in Bedienfarbe, mindestens 40 px (k/instrument/Schnellerfassungszeile:32, k/instrument/Schnellerfassungszeile:176) | neu gefasst | Sie steht künftig an der Zeitlinie. | Eine Schreibzeile je Einsatzseite, unten, in der Höhe der gewählten Hand. Enter trägt ein. |
| 105 | Sammelbanner: Neues wartet, blau statt rot (k/instrument/Sammelbanner:20, k/instrument/Sammelbanner:37) | neu gefasst | Warten bleibt (MP2), Blau als Bedienfarbe gibt es nicht mehr. | „2 neue zeigen“ steht farblos als Taste über der Liste. |
| 106 | Zufluss-Schleuse: Liste springt nicht unter Finger und Fokus (k/useZuflussSchleuse:1, k/Datensicht:1921, k/Datensicht:2667, k/organigramm/HaengenderBaum:183, k/organigramm/baumSchleuse:1) | bleibt | Wer die falsche Person antippt, handelt falsch (MP2). | |
| 107 | Alarmzeile: feste Höhe, Zielmaße, wird vorgelesen, „ruhig“ nur bei vollständigem Stand (k/instrument/AlarmZeile:40, k/instrument/AlarmZeile:53, k/instrument/AlarmZeile:59, k/instrument/AlarmZeile:90); 28 px am Monitor (k/instrument/AlarmZeile:119) | bleibt | „Nichts offen“ bei halb geladenen Daten ist die gefährlichste Falschaussage (SF10). Die feste Höhe wird zu „schiebt einmal um eine Zeile“. | |
| 108 | Übungsband und Marke (k/instrument/Uebung:10, k/instrument/Uebung:38, k/instrument/Uebung:71), Demo-Marke (k/DemoMarke:7, k/DemoMarke:18) | bleibt | Eine Verwechslung schickt echte Kräfte oder lässt sie zu Hause (UE1, UE3). | |
| 109 | Filterhinweis, Filter im Kopf, Chips (k/instrument/Filterhinweis:8, k/Datensicht.kopffilter:120, k/Datensicht.vorfilter:1) | neu gefasst | Bedingung ist: genannt und gezählt (SF14). | „8 von 41, nur vermisste“ mit „Alle zeigen“, farblos über der Liste. |
| 110 | Bearbeiten: Ausgangswert eingefroren, fremde Änderung fragt, Verlassen fragt, Enter und Esc (k/instrument/BearbeitbaresPaneel:92, k/instrument/DatenfeldEingabe:46, k/instrument/eingabeSperre:42, k/instrument/eingabeSperre:83, k/InlineAngabe:46, k/InlineAngabe.praesenz:1, k/useFeldKonflikt:1, k/offeneBearbeitung:1) | bleibt | Kein fremder Wert wird still überschrieben, kein eigener still verloren (MP1, SF4). | Diese Tests sind die Abnahmeliste für `Angabe`. |
| 111 | Zeitachseneintrag, Strom- und Listenpaneel, Klappband, Matrix, Verteilung, Gliederung, Datenraster, Aufgliederung, Warnstufenhinweis (k/instrument/Zeitachseneintrag:24, k/instrument/StromPaneel:28, k/instrument/ListenPaneel:29, k/instrument/KlappBand:34, k/instrument/matrixGeometrie:22, k/instrument/MatrixPaneel:1, k/instrument/VerteilungsPaneel:83, k/instrument/GliederungsPaneel:46, k/instrument/Datenraster:81, k/instrument/Aufgliederung:20, k/instrument/WarnstufenHinweis:6) | neu gefasst | Neun Paneelarten zeigen dieselben drei Dinge. | Drei Formen genügen: `StromZeile`, `Bestandszeile`, `Tabelle`. Überschriften tragen echte Ebenen. |
| 112 | Kennung in Mono, Zusatz gedämpft darunter (k/instrument/Kennung:7, k/KennungMitZusatz:1) | neu gefasst | Kein Test verhindert heute, dass zwei Fahrzeuge abgeschnitten gleich heißen (FS12). | **(Gegenprüfung)** `Kennung` wird nie gekürzt, sie bricht um (Paket A, Nr. 25, Paket B, Nr. 77). Dafür gibt es einen Test. |
| 113 | Diagramme: ein Bild mit Aussage, Tastatur, reine Kerne (k/instrument/diagramm/Diagramm:50, k/instrument/diagramm/Bilanz:28, k/instrument/diagramm/Wasserfall:63) | bleibt | BT7; Rechenkerne sind Fachlogik. | |
| 114 | Großbild: Größen, Maßstab, Bildschirm bleibt an (k/grossbild/GrossKennzahl:11, k/grossbild/GrossZeile:8, k/grossbild/GrossbildFlaeche:98, k/grossbild/grossMass:14, k/grossbild/useBildschirmWach:26) | neu gefasst | Zahl ab 72, Text ab 28 px sind Bedingung (LL11), der Rest wird Seitenform „Anzeige“. | Eine Anzeige hat nichts zu bedienen. Ist der Stand älter als 2 min, sagt sie es unübersehbar. |
| 115 | Hängender Baum: Aufbau, Klappen, Zielmaß, veralteter Stand, Druck (k/organigramm/HaengenderBaum:46, k/organigramm/HaengenderBaum:88, k/organigramm/HaengenderBaum:113, k/organigramm/HaengenderBaum:364, k/organigramm/haengenderBaumPrint:27) | bleibt | Führungsorganisation liest man als Baum. Farben kommen aus der neuen Quelle. | |
| 116 | Kopfleiste: Name vor Suche, Wort bei Störung, „NICHT GESENDET“, Serveruhr mit Abweichung (k/Kopfleiste:36, k/Kopfleiste:146, k/Kopfleiste:177, k/Kopfleiste:192, k/Kopfleiste:317, k/Kopfleiste:338, k/Kopfleiste:377) | bleibt | Genau das verlangt SF8 und MP7. Im Prototyp fehlt es noch (Paket A, Punkt 2). | |
| 117 | Kopfleiste: 52 px, Rail-Spalte, Bildmarke, Handy-Kopf; App-Rahmen (k/Kopfleiste:103, k/Kopfleiste:114, k/Kopfleiste:121, k/Kopfleiste:238, k/Kopfleiste:253, k/AppLayout:107, k/AppLayout:149) | fällt | Alte Maße und Rail. Schloss mit Grund bleibt über Zeile 66 (k/AppLayout:192). | |
| 118 | Seitenkopf: Titel als `h1`, eine Haupttaste, Nebenwege gebündelt, Arbeitsmodus (k/EinsatzSeite:61, k/EinsatzSeite:472, k/EinsatzSeite:819, k/EinsatzSeite:834, k/EinsatzSeite.weitere:43, k/EinsatzSeite.weitere:166, k/EinsatzSeite.weitere:177, k/EinsatzSeite.weitere:247, k/EinsatzSeite.weitere:297) | neu gefasst | Regel 2 und BT3. | `Seite` verlangt Form, Titel und höchstens eine Haupttaste. Seltenes steht in jeder Breite unter „Mehr“. |
| 119 | Seitenbreite, Ortspfad (k/EinsatzSeite:127, k/EinsatzSeite:141, k/EinsatzSeite:163, k/EinsatzSeite:331, k/AdminPage:52, k/AdminPage:85, k/ebene1Seite:4) | fällt | Breite folgt aus der Form; im Einsatz zeigt der Kopf den Ort schon. Der Rückweg bleibt (Zeile 77). | |
| 120 | Platz halten: Datenstand, `BreiteHalten`, Gerippe verzögert einblenden (k/EinsatzSeite:227, k/Datenstand:19, k/BreiteHalten:1, k/SeitenZustand:63) | neu gefasst | Bedingung ist das Bild ohne Sprung (MP2), nicht der Handgriff. | Bildmessung je Seitenform: Verschiebung höchstens 0,1. Ein Stand steht nur da, wenn er alt ist. |
| 121 | Klebende Seitenköpfe, Resthöhe, untere Leiste, Band darüber, Speicherleiste (k/seitenkopfKleben:46, k/seitenkopfKleben:59, k/AdminPage:159, k/rahmenOben:141, k/restHoehe:22, k/untereLeiste:31, k/untereLeiste:58, k/untereLeiste:93, k/speicherLeiste:10) | Baustein | Der Rahmen vergibt oben und unten je einen Platz; nichts schwebt mehr übereinander. | |
| 122 | Fokus nie verdeckt (k/fokusUnterKopf:7, k/fokusUnterKopf:57, k/fokusabstandUnten:1, k/KatalogTabelle:1074, k/KatalogTabelle:1163) | bleibt | BT2; mit der Zeitlinie unten wird es wichtiger, weil jetzt zwei Seiten verdecken können. | Bildmessung: Tab durch jede Seitenform, kein Ziel liegt unter einer Leiste. |
| 123 | Sprung zum Inhalt (k/SprungZumInhalt:1, k/SprungZumInhalt.rahmen:1) | bleibt | BT3; am Kopf mit Navigation nötiger als zuvor. | |
| 124 | Datensicht: Karten am Handy, drei Nebenfelder, eine Hauptaktion je Zeile, Zielmaße, Aktionsspalte im Bild (k/Datensicht:735, k/Datensicht:832, k/Datensicht:842, k/Datensicht:1032, k/Datensicht:2455, k/Datensicht:2858, k/Datensicht:2896, k/aktionsSpalte:1, k/menueSpalte:7) | neu gefasst | Aus drei Darstellungen wird eine Zeile, die umbricht. | Eine Bestandszeile zeigt Name, Stand, eine Nebenangabe und höchstens den nächsten Schritt. Das Übrige trägt die Akte. |
| 125 | Lange Listen, stückweises Laden, Fehler an der Zeile, Sprungziel (k/Datensicht.virtuell:89, k/Datensicht.stueckweise:1, k/Datensicht.zeilenfehler:99, k/Datensicht.sprungziel:1, k/Datensicht.tastaturaktionen:1, k/listenGedaechtnis:1, k/RollWiederherstellung:1) | bleibt | Schnell bei tausend Zeilen, Grund am Ort, zurück an dieselbe Stelle (SF5, SF9). | |
| 126 | Tabelle: Kopf und Kennung stehen, Druck in einer Tabelle, Suche nur über Sichtbares, Blättern (k/KatalogTabelle:69, k/KatalogTabelle:203, k/KatalogTabelle:401, k/KatalogTabelle:602, k/KatalogTabelle:734, k/kopfBreite:65) | bleibt | Vergleichen und Drucken sind Bedingung (TE6). | |
| 127 | Tabelle: 10-px-Kopf in Großbuchstaben, 30-px-Sortierfläche, Kopftext-Ton (k/kopfBreite:16, k/kopfBreite:51, k/KatalogTabelle:1225, k/KatalogTabelle:1282) | fällt | Unter dem neuen Boden von 14 px und unter 36 px Ziel. | |
| 128 | Erfassung: Fokus aufs erste Feld, Enter sendet, Serie, Werte behalten, Doppelsenden gesperrt, Abbruch mit Eingabe fragt, ohne Netz „nicht gesendet“ (k/Erfassung:127, k/Erfassung:194, k/Erfassung:224, k/Erfassung:291, k/Erfassung:327, k/Erfassung:520, k/Erfassung:815, k/Erfassung:1091, k/Erfassung:1130, k/Erfassung:1595, k/Erfassung:1845, k/Erfassung.speicherfehler:1, k/Erfassung.ungewoehnlich:1, k/enterVertrag:1, k/useVerwerfenSchutz:1, k/VerlassenRueckfrage:1) | bleibt | Unter Druck getippte Meldungen dürfen weder doppelt noch verloren sein (SF4, SF9, NW2). | Diese Tests sind die Abnahmeliste für die Form „Erfassung“. |
| 129 | Erfassung: Fuß klebt in Varianten, Kreuzabstand, Tastenkürzel im Knopf (k/Erfassung:544, k/Erfassung:604, k/Erfassung:878, k/Erfassung:1023, k/Erfassung:1213, k/Erfassung:1463, k/Tastenkuerzel:1) | Baustein | Die Form „Erfassung“ hat einen Fuß, der über der Bildschirmtastatur bleibt. | |
| 130 | Beenden-Abschnitt, Storno-Banner, Statuswahl mit Bedarf (k/BeendenAbschnitt:1, k/StornoBanner:1, k/StatusWahl:1, k/StatusWahl.bedarf:1) | bleibt | Verhalten nach Zeile 10; nur Rot und Rahmen gehen. | |
| 131 | Liste: Überschriftenebenen, Rolle als Liste, Aktion als eigene Zeile (k/Liste:10, k/Liste:117, k/Liste:186, k/Liste:206, k/Liste:288) | Baustein | Ebenen zählt `Seite` weiter (BT3). | |
| 132 | Sichtungsmarke mit Kürzel und Wort (k/SichtungsTag:1) | bleibt | FS1, LL5. | |
| 133 | Zahl- und Dezimalfelder, Zeichengrenze, Codeeingabe, Datei-, Mengen- und Geheimfelder, Stammdatenwahl, Verbindungen, Ortsangaben (k/zahlBausteine:1, k/zahlRegel:1, k/DezimalFeld:1, k/zeichenGrenze:1, k/OtpEingabe:1, k/DateiFeld:1, k/MengenFeld:1, k/Geheimfeld:1, k/StammdatenFeld:1, k/VerbindungenFeld:1, k/GeoKennzahlen:1) | bleibt | Fachverhalten; neu ist nur die Hülle. | |
| 134 | Bemerkung in der Zelle, Menüauslöser, Klickbar, Sprungpaletten-Knopf, Benutzermenü: Maße und Aussehen (k/BemerkungZelle:494, k/MenueAusloeser:1, k/ZeilenMenueAusloeser:1, k/Klickbar:1, k/CommandPaletteTrigger:54, k/BenutzerMenu:161) | Baustein | Alle werden `Taste` oder `Bestandszeile`; Zielmaße misst das Bild. | |
| 135 | Nach einem Zug geht der erste echte Klick nicht verloren, eigener Sensor statt des nackten (k/zugPointerSensor:1) | bleibt | Sonst tippt man nach dem Umsetzen einer Person ins Leere. Ziehen bleibt immer nur der zweite Weg (BT4). | |
| 136 | Druckkopf und Druckwege (k/druck/Druckkopf:51, k/druck/druckDialog:1, k/druck/useDrucken:1) | nicht berührt | Eigenes Paket; der Druck bleibt schwarz auf weiß (TE6). | |
| 137 | Markdown, Kopierknopf, Download, Anhänge, Upload, Fehlergrenzen, Tab-Titel, Punktanker (k/Markdown:1, k/KopierbarerText:1, k/DownloadAnker:20, k/AnhangVorschau:34, k/anhangWirdGeholt:1, k/UploadFortschritt:1, k/Fehlergrenze:1, k/KachelGrenze:1, k/useDokumentTitel:1, k/PunktankerMenue:1) | nicht berührt | Technik und Sicherheit, kein Aussehen. | |
| 138 | Status eines Felds in Worten: wer hat wann geändert, was ist ungespeichert (k/FeldVermerkAnzeige:1, k/feldVermerk:1, k/aenderungsstand:1, k/SpeicherKnopf:1) | bleibt | Man sieht, wessen Wert dasteht und was noch offen ist (MP4, SF4). | `Angabe` zeigt beides am Wert selbst. |
| 139 | Verlassen mit offener Eingabe fragt, bei unterbrochener Sitzung nicht; Ausgangsstand eingefroren; Entwurf je Einsatz und Maske (k/useFormularVerlassenSchutz:1, k/VerlassenRueckfrage.unterbrechung:1, k/useEditSitzung:1, k/erfassungsSitzung:1) | bleibt | Eingaben gehen nie still verloren und landen nie im falschen Einsatz (SF4). | |
| 140 | Grund einer Ablehnung im Dialog und an der Zeile, Servermeldung im Wortlaut (k/AnlegenModal:1, k/useZeilenFehler:1, k/SpeicherHinweis:1) | bleibt | SF5. | |
| 141 | Fehlendes Recht und Abschluss werden mit Namen genannt (k/nurAnsicht:1); eine unbekannte Zahl steht als „—“ (k/SeitenAnfang:1) | bleibt | Wer nicht handeln darf, muss wissen warum (BT6, SF10). | |
| 142 | Kontextmenü: gleiche Einträge wie das ⋮, Gesperrtes mit Grund, langer Druck ohne Fehlklick, Fokus zurück (k/KontextMenue:1, k/useKontextMenue:1, k/kartenKontext:1, k/nachklickRiegel:1, k/Datensicht.kontextmenue:1, k/KatalogTabelle.kontextmenue:1, k/useKartenKontext:1, k/useDatensatzKontextMenue:1) | Baustein | Verhalten zieht unverändert in den einen Menübaustein um (Zeile 85). | |
| 143 | Liste mit Detail: Wahl, Vorauswahl, Anordnung (k/ListeDetail:1) | neu gefasst | Daraus wird die Seitenform. | `Bestand` zeigt links die Zeilen, rechts die Akte. Betroffene werden nie von selbst geöffnet, weil jeder Abruf protokolliert wird (PD1). |
| 144 | Liste hält Folge und Stand: offene Bearbeitung, gehaltener Baum, Fenster, stückweise, gemerkt gerendert, Suche am Server (k/Datensicht.schwebend:1, k/organigramm/useGehaltenerBaum:1, k/listenFenster:1, k/fensterAusschnitt:1, k/fensterBeideRichtungen:1, k/stueckweise:1, k/Datensicht.gemerkt:1, k/Datensicht.serverseitig:1, k/InlineAngabe.bedarf:1, k/useErstBeiBedarf:1) | bleibt | Nichts springt, auch lange Listen antworten sofort (MP2, SF9). | |
| 145 | Spaltenschalter, Filterknopf mit Zahl, Filterchips (k/Datensicht.spaltenschalterAussen:1, k/SpaltenSchalter:1, k/KatalogTabelle.spaltenschalter:1, k/KatalogTabelle.filterzustand:1, k/FilterKnopf:1) | neu gefasst | Bedingung ist nur: genannt und gezählt (SF14). | **(Gegenprüfung)** Spalten blendet niemand aus (Paket C, Nr. 16); was nicht passt, zeigt die Akte. Filter stehen als Wort mit Zahl darüber. |
| 146 | Zielhöhe für Links in Zellen, Wechsler und Zeilenziele, Tastaturversatz am Handy (k/kennungsLink:1, k/linkZeilenziel:1, k/EinstiegSwitcher:1, k/tastaturVersatz:1) | Baustein | Bildmessung und die Form „Erfassung“ tragen es (HH1, BT2). | |
| 147 | Sprung ist ein echter Link mit „›“ (k/Sprung:1) | bleibt | In neuem Tab öffnen und Vorlesen gehen nur mit einem Link. | |
| 148 | Feldname als echtes `label`, 12 px (k/FeldLabel:1); Sektionskopf (k/SektionHeader:1) | Baustein | Das `label` ist Bedingung (BT8), 12 px liegen unter dem neuen Boden. | |
| 149 | Auswahl mit Tippsuche, Schnellanlegen, Sprechgruppen, Funk und Telefon getrennt, Vorgabetext, Status über die Palette (k/Select:1, k/SchnellAnlegen:1, k/SprechgruppenPicker:1, k/FunkUndTelefon:1, k/vorgabeText:1, k/StatusWahl.palette:1) | bleibt | Fach- und Tastaturwege, die schnell machen (BT1, FS9). | |
| 150 | Platzhalterseite mit Bauarbeiter-Marker (k/Platzhalter:1); Gruppe „Anzeige“ mit Umschaltern (k/AnzeigeLeisten:1) | fällt | Unfertiges steht nicht in der Navigation; Licht und Hand wählt man an einer Stelle. | |

## 5 Außerhalb dieses Pakets

**Entscheidungen, deren Regeln die Gestaltung nur streifen.** Gelesen: 0012 (Zeit in der Anzeigezone), 0063 (Ausfall je Einheit), 0074 (wer ist hier), 0089 (Lint), 0102 (Kartenausgabe), 0110 (PDF), 0127 (Schutzköpfe), 0159 (lange Schicht fragt nach), 0165 (Stand auf Geräten), 0166 (Erinnerung ohne Netz), 0175 (Ziel eines Hinweises), 0178 (Textvorschlag). Keine widerspricht den sechs Regeln, alle bleiben. Drei verdienen Beachtung beim Bauen:

- 0110: Das Server-PDF bettet Archivo ein. Wechselt die Schrift, sehen App und Fax verschieden aus. Das schadet nicht, sollte aber gewollt sein.
- 0127: Keine Skripte im HTML. Der Prototyp darf nicht wörtlich übernommen werden.
- 0175: Der Hinweis endet dort, wo gehandelt wird. Mit Regel 4 steht die Taste oft schon am Hinweis; der Sprung bleibt für alles Größere.

Nur nach dem Titel eingeordnet, Regeln **nicht geprüft**: 0003, 0005, 0008, 0015, 0018, 0041, 0043, 0044, 0064, 0079, 0083, 0090, 0095, 0100, 0106, 0123, 0124, 0126, 0135, 0150, 0154, 0157, 0168, 0170, 0172, 0179, 0181, 0182, 0183, 0186.

**Wächter an anderen Orten.** Sie gehören zu anderen Paketen, müssen aber mitziehen: `pages/farbliteral`, `pages/lagekarte/leistenAbstand`, `icons/icons`, `marke/marke`, `designSystem`, `kommunikation/kopfStatus`, `kommunikation/wortlaut`, `anredeText`, `personen/descriptions`, `alarm/handyLeisteFokusabstand`, die Zeit- und Zahlwächter unter `anzeige/` und die Messungen in `frontend/e2e`.

## 6 Fünf Prüfungen statt vieler Wächter

| Prüfung | Was sie hält | Ersetzt |
| --- | --- | --- |
| **Eine Quelle** | Farben, Schrift, Maße stehen in einer CSS-Datei, TypeScript wird erzeugt | Zeilen 50, 53, 57, 59, 61 |
| **Kontrasttabelle** | jedes erlaubte Paar in drei Lichtern und allen Zuständen | Zeilen 51, 56, 65 |
| **Importgrenze** | Seiten importieren keine Bibliothek und schreiben kein `style`, kein `size`, keine Farbe | Zeilen 78, 79, 81, 83, 84, 85, 86, 89, 90 |
| **Bildmessung je Seitenform** | Ziel, Abstand, Überlauf, verdeckter Fokus, Verschiebung; in 390 und 1280 px, mit drei Händen | Zeilen 48, 87, 120, 121, 122 |
| **Wortliste** | ein Begriff je Sache, verbotene Knopftexte | Zeilen 82, 88 |

Dazu bleiben die Einordnung der Zustände (Zeilen 69 bis 71) und die Verhaltenstests der Bausteine.

**Reihenfolge.** Zuerst die eine Quelle und die Kontrasttabelle, dann die Bausteine mit ihren übernommenen Verhaltenstests, dann die Importgrenze für neue Seiten, dann die Bildmessung je Form. Ein alter Wächter wird erst gelöscht, wenn die letzte alte Seite weg ist, die er schützt. Bis dahin prüft er nur alte Dateien. Beide Schuldlisten (31 Dateien für Schriftgrößen, 34 für Knopfreihen) verschwinden so mit ihren Seiten.

## 7 Nachtrag: e2e-Regeln, Lint, Typprüfung

Beim Abgleich (`abdeckung.md`) war `frontend/e2e/AGENTS.md` nicht beurteilt. `e2e:` nennt dort die Zeile, `F:` die in `frontend/AGENTS.md`. In der Zählung oben nicht enthalten.

| Regel | Urteil | Grund | Was sich mit den neuen Formen ändert |
| --- | --- | --- | --- |
| e2e prüft nur, was der Browser zeigt (e2e:5-11) | bleibt | Trägt die Bildmessung je Seitenform. | |
| Layout-Prüfungen laufen vollständig (e2e:12-13) | bleibt | | Gemessen wird je Form statt je Seite, dazu jede Seite einmal auf Überlauf. |
| Anmelden über die Schnittstelle (e2e:14-22) | nicht berührt | Testbau. | Der Zugang bekommt neue Beschriftungen, `anmeldenImFormular` folgt. |
| Eine Ladung je Dichtestufe (e2e:23-25) | neu gefasst | Drei Griffe statt der heutigen Stufen, dazu drei Lichter. | Eine Ladung je Griff und Licht. |
| Sichtbar heißt nicht klickbar (e2e:27-28) | bleibt | Rahmen oben und unten können Ziele verdecken. | |
| Rollenabhängige Zustände auch ohne Recht messen (e2e:29-45) | neu gefasst | Der Sinn bleibt. Die Liste nennt Seiten, die zusammenfallen (Einheiten, Personal, FMS-Tableau). | Jede Form wird einmal mit und einmal ohne Schreibrecht gemessen, dazu mit gesperrtem Teil (MP9). |
| Warten auf einen Zustand, Wackler beheben (e2e:46-58) | nicht berührt | Testbau. | |
| Umwege über das Netz (e2e:59-67) | nicht berührt | Testbau. | |
| Admin ist Betreiber, Bau, Räumen, Cloud (e2e:68-73, 107-122, 146-147) | nicht berührt | Testbau. | |
| Kontrast misst eingeschwungen, ein ausgehängtes Ziel neu (e2e:74-83) | bleibt | Die Kontrasttabelle rechnet, der Browser prüft die echte Seite. | Paare in drei Lichtern. |
| Fester Rufname „ELW 1“ (e2e:84-87) | nicht berührt | Testbau. | |
| Einsatz über die Oberfläche nur im Kern, erst klicken, wenn der Dialog steht (e2e:88-101) | neu gefasst | Anlegen wird eine Seite, Dialoge gibt es fast keine mehr. | Erst klicken, wenn die seitliche Fläche steht und ihre Sperre von einer Sekunde vorbei ist. |
| Bildlauf der Anwenderdoku ist kein e2e-Lauf (e2e:102-106) | nicht berührt | | Alle Bilder entstehen neu, siehe `ansichten/17-druck-und-marke.md`, Abschnitt 10. |
| Systemeinträge im ETB einblenden (e2e:123-128) | neu gefasst | Paket 02 zählt und zeigt sie anders. | Der Test folgt dem neuen Schalter. |
| WebKit und Firefox: Seitenfehler, Karte (e2e:129-140) | nicht berührt | Grenzen der Testbrowser. | |
| Auf `/live` warten (e2e:141-145) | nicht berührt | | Gilt auch für die Zeitlinie. |
| Kein Versand, kein Wetter, kein Weg nach draußen (e2e:148-174) | nicht berührt | Schutz vor echten Nachrichten. | |
| Mauszug lässt erst nach festem Ziel los (e2e:175-181) | bleibt | | Neu dazu: Es gibt zu jedem Zug einen Weg ohne Ziehen, auch er wird geprüft. |
| Lint: oxlint, Abhängigkeiten, Namen, Riegel, Quelltext lesen (F:2329-2347) | nicht berührt | Bauweise. Die Importgrenze aus Abschnitt 6 wird ein weiterer Riegel mit Musterdateien. | |
| Typprüfung mit TypeScript 7 (F:2349-2354) | nicht berührt | Werkzeug. | |

**Reihenfolge.** Diese Prüfungen hängen an Seiten, Beschriftungen und Markern (`data-lfh`). Jede Seite zieht mit ihrem Test um, sonst ist der Lauf wochenlang rot und niemand liest ihn mehr.

## Was beim Streichen gefährlich wäre

| Zeile | Heute geschützt durch | Fällt es ersatzlos, dann | Muss vorher stehen |
| --- | --- | --- | --- |
| 22, 35, 61 | Schrift wächst nicht mit | laufen Tasten und Tabellen im Handschuhbetrieb über | Bildmessung in drei Größen für jede Form |
| 9, 17, 121, 122 | Rahmenstapel | verschwindet der Fokus unter Kopf oder Zeitlinie | Messung „kein Ziel verdeckt“ |
| 13, 86, 88 | rote Taste für Unumkehrbares | wirkt „Auflösen“ wie jede andere Taste | letzter Platz, Tat und Sache im Text, zweite Handlung |
| 48, 81, 84 | Zielmaße je antd-Teil | trifft der Handschuh daneben | Bildmessung der Ziele und Abstände |
| 51 | fünfzehn Kontrasttests | wird ein Sonderfall blass, etwa gewählt und gesperrt zugleich | Kontrasttabelle mit allen Zuständen |
| 69, 70 | Statusvertrag mit 39 Karten | wird eine Frist oder ein Ausfall still zu „ruhig“ | jede alte Zuordnung einzeln übertragen |
| 67 | Sperre bei Warnung | ist der Alarm nachts zu dunkel | Boden für das Licht „Nacht“ gerechnet |
| 64, 68 | Zeichenplatte, Sichtungstest | sind Fachfarben nachts verfälscht | Filter aus dem Entwurf entfernt |
| 33 | Mono für Kennungen | werden 0 und O am Funk verwechselt | Vorleseversuch mit Kennungen |
| 66 | gestrichelter Rand | sieht Gesperrtes wie Text aus | Schloss und Grund als Text |

## Die neuen Regeln dieses Pakets

1. Seiten importieren nur eigene Bausteine. Bausteine nehmen kein `style`, keine Größe und keine Farbe an.
2. Farben, Schrift und Maße stehen in einer Datei. Alles andere wird daraus erzeugt.
3. Jedes Paar aus Zeichen und Grund steht in der Kontrasttabelle, in jedem Licht und Zustand: Text 7 : 1, nachts 5, Gesperrtes 4,5, Kanten und Fokus 3.
4. Schrift, Ziel und Abstand wachsen zusammen: 16, 18, 20 px bei 36, 48, 72 px. Den Handschuh wählt nur der Mensch.
5. Sichtungsfarben und taktische Zeichen sind in jedem Licht gleich. Nichts dunkelt oder färbt sie um.
6. Jeder Zustand ist einmal eingeordnet: handeln, beachten oder ruhig, immer mit Wort. Amtliche Stufen bestimmt die Behörde.
7. Unumkehrbares ist nie rot. Es steht zuletzt und abgesetzt, und die zweite Taste nennt Tat und Sache.
8. Gesperrtes verliert die Unterkante, trägt ein Schloss und nennt den Grund.
9. Bei offener Warnung bleibt der Schirm mindestens 80 % hell, in jedem Licht.
10. Das Dokument rollt. Oben und unten hat der Rahmen je einen Platz, zusammen höchstens ein Viertel der Höhe. Nichts Klebendes verdeckt den Fokus.
11. Jede Seitenform besteht die Bildmessung bei 390 und 1280 px mit Maus, Hand und Handschuh: Ziele, Abstände, Überlauf, Fokus, Verschiebung.
12. Ein Wort je Sache, geprüft an einer Wortliste.
13. Ein alter Wächter fällt erst, wenn sein Ersatz prüft und die letzte Seite weg ist, die er schützt.

## Nicht geprüft

- Kein Test und keine Messung ist gelaufen, die App wurde nicht gestartet.
- Bei Bausteintests habe ich meist nur die Titel gelesen, nicht jede Prüfzeile. Fundstellen mit `:1` meinen die ganze Datei; einige davon kenne ich nur nach dem Dateinamen (zum Beispiel `Klickbar`, `OtpEingabe`, `Geheimfeld`). Vor dem Umbau eines Bausteins ist seine Testdatei ganz zu lesen.
- Nicht aufgeführt sind reine Rechen- und Technikkerne: die Kerne unter `instrument/diagramm/`, `direkteinstiegKern`, `kommunikationsmittel`, `stammdatenFeldKern`, `volltextFundstellen`, `markdownTitelbloecke`, `MarkdownEditor`, `dateiSpeichern`, `anhangHerunterladen`, `erfassungsAnhaenge/`, `useFunkprotokollLauf`, `druck/schreibweise` und `druck/useDruckNebenwege`.
- Kontraste sind aus den Farbwerten in `app.css` gerechnet, nicht am Bild gemessen.
- Namen neuer Bausteine (`Seite`, `Akte`, `Bestand`, `Angabe`, `Wahl`, `Stand`, `Maß`, `Einsatzname`, `Tastenreihe`, `Rueckfrage`) sind Vorschläge, abgestimmt mit Paket A und C.
