# Regeln, Paket E: Erfassung, Adressen, Wetter, Tagebuch, Karte

Entwurf vom 23.12.2026. Kein Produktcode, keine Regel ist geändert.

## Kern

198 Regeln geprüft. 52 bleiben, 44 sind neu gefasst, 64 wandern in einen Baustein, 34 fallen, 4 sind nicht berührt.

Aus 1215 Zeilen und rund 12 300 Wörtern (gemessen mit `wc`) werden 50 nummerierte Regeln mit rund 830 Wörtern. Sie stehen in Abschnitt 12.

**Drei Sätze tragen das Paket.**

1. Eine Regel bleibt nur als Text stehen, wenn sie im Einsatz etwas schützt und kein Baustein sie erzwingen kann.
2. Wie ein Baustein das macht, steht in seinem Code und seinem Test, nicht in der `AGENTS.md`.
3. **Erst Baustein und Test, dann Text löschen.** Bis eine Seite umgezogen ist, gilt für sie der alte Text.

## Lesart

**Fundstellen:** `F` = `frontend/AGENTS.md`, `E` = `frontend/src/etb/AGENTS.md`, `K` = `frontend/src/pages/lagekarte/AGENTS.md`, jeweils mit Zeile. Kürzel wie MP1 oder NW6 stehen in den Bedingungen dieses Durchgangs, „Paket 02“ meint `ansichten/02-….md`.

**Urteile:** *bleibt* = gilt weiter, höchstens kürzer. *Neu gefasst* = der Kern bleibt, die Form wechselt. *Fällt* = kein Einsatzgrund oder geht in einer anderen Regel auf. *Wandert* = die Wirkung bleibt voll erhalten, der Baustein erzwingt sie. *Nicht berührt* = reine Server- oder Rechenregel, sie gehört nach `src/AGENTS.md`.

**Bausteine** (Arbeitsnamen):

| Name | Was er trägt |
| --- | --- |
| Feld | ein Wert: zeigen, am Ort ändern, prüfen, vorschlagen, Grund nennen, fremde Änderung zeigen |
| Erfassung | mehrere Felder als Fläche neben dem Inhalt, am Handy ganze Fläche (Paket 16) |
| Angefangenes | jede ungesendete Eingabe: sichern, wiederfinden, räumen |
| Schreibzeile | ein Eintrag ins Tagebuch, von jeder Einsatzseite |
| Strom | fortlaufende Liste nach Zeit: ETB, Chat, Infotelefon |
| Zeitplan | Bahnen auf einer Zeitachse (Paket 06), dazu die Zeitlinie |
| Karte | vier Größen: Ausschnitt, Ort wählen, Arbeitskarte, Anzeige (Paket 10) |
| Zustand | lädt, leer, gesperrt, ausgefallen, nicht mehr da (Paket 15) |
| Adresse | Sprung, Filter, Auswahl, Rückweg |
| Rahmen | Kopf, Navigation, Alarm, Hinweiszeile, Platz für Fokus |

## 1 Wetter & Pegel

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| W1 Datenstand je Teil, Warnung im Kopf, kein Einsatzort (F:1889-1893) | neu gefasst | Ein Wert ohne Alter führt in die Irre (SF10, SF11). | Jede Bahn nennt Ort und Stand; fällt eine Quelle aus, sagt das der Satz oben zuerst. Ohne Einsatzort bleibt der Pegel nutzbar. |
| W2 Kommendes zuerst, einspaltig, kein Raster (F:1895-1898) | neu gefasst | Der Kern ist gut, die vier Kästen trennen Regen und Wasserstand. | Warnung, Regen, Böen, Temperatur und Pegel liegen auf einer Zeitachse, darüber ein Satz mit dem, was kommt. |
| W3 Vorhersage als Tabelle, acht Blöcke zu drei Stunden (F:1899-1901) | neu gefasst | Zahlen zum Vorlesen braucht man weiter, sie sind aber nicht das Bild. Freigabe des Inhabers vom 04.12.2026, deshalb nicht gestrichen. | Die Tabelle in Dreistundenblöcken bleibt als zweite Sicht, am Handy ist sie die erste. |
| W4 Regen und Wind gelten für die Stunde vor dem Stempel, Temperatur zu ihm (F:1901-1904) | wandert → Rechenkern (`wetter/vorhersageBloecke.ts`) | Falsch gerechnet kommt der Regen eine Stunde zu spät, aber niemand muss das beim Gestalten lesen. | |
| W5 Fehlt eine Stunde, steht ein Strich, nie eine Teilsumme (F:1904-1905) | bleibt | Eine Teilsumme sieht aus wie wenig Regen (SF10). | Fehlt ein Wert, fehlt auch die Summe. |
| W6 Server holt 27 h (F:1905-1906) | nicht berührt | Reine Abrufregel. | |
| W7 Einheit im Spaltenkopf, Tag als Zwischenzeile (F:1907-1908) | wandert → Tabelle, Zeitplan | Gilt für jede Zahlentabelle, nicht nur fürs Wetter. | |
| W8 Feste Breiten: 800 px, sechs Spalten, „Warnkriterium“ (F:1908-1912) | fällt | Folge der Tabelle mit einer meist leeren Spalte; „die Seite rollt nie quer“ (HH8) reicht. | |
| W9 Balken auf fester Skala, nur Schmuck (F:1913-1914) | neu gefasst | Eine mitwachsende Skala macht Niesel zum Starkregen. | Regen und Böen haben eine feste, beschriftete Skala, die nie mit den Werten wächst. |
| W10 Nur DWD-Kriterien, je Größe eine Marke mit Wort, geprüft in der gezeigten Genauigkeit (F:1915-1917, 1920) | bleibt | Eigene Schwellen wären erfundene Warnungen (FS11, SF12). | Wetter wird nur nach den Kriterien des DWD bewertet, immer mit Wort. |
| W11 Marke ist keine amtliche Warnung und löst nichts aus (F:1917-1920) | neu gefasst | Heute sehen beide gleich aus (Paket 09); der Satz darunter rettet das nicht. | Amtliche Warnung: gefüllter Balken. Berechnete Marke: dünne Linie mit Wort, nie auf der Zeitlinie, nie im Alarm. |
| W12 Aktuelle Bedingungen ohne Bewertung (F:1921) | fällt | In W10 enthalten. | |
| W13 Warnung zeigt Stufe, Ereignis, Zeitraum; Wortlaut des DWD unverändert (F:1922-1924) | wandert → Zeitplan | Der Balken zeigt den Zeitraum selbst. | Der amtliche Wortlaut ist immer erreichbar und wird nie umformuliert. |
| W14 Abgelaufene und aufgehobene Warnungen bleiben, zählen nicht (F:1925-1933) | neu gefasst | In der Nachbereitung zählt, was wann galt; eine dritte Gruppe braucht es dafür nicht. | Abgelaufenes steht links von „jetzt“, ohne Farbe, mit „abgelaufen“ oder „aufgehoben um“. Es zählt nirgends mit. |
| W15 Quellen in einer sichtbaren Zeile (F:1934-1937) | bleibt | Lizenzpflicht (TE9). | |
| W16 Pegelkurve mit Achsen, 24 h, Mindestspanne, keine Meldestufe ohne Quelle (F:1938-1941) | wandert → Zeitplan | Achsen gehören jedem Verlauf; ohne Mindestspanne wird ein Zentimeter zum Hochwasser. | |
| W17 Kennwerte sind Bezüge, ausgeschrieben, nie „Meldestufe“ (F:1942-1947) | bleibt | Ein Bezug, der wie eine Warnstufe aussieht, löst falsche Maßnahmen aus (SF12, FS8). | „Mittleres Hochwasser 7,25 m“, blass, nie als Kürzel und nie als Stufe. Die Skizze in Paket 09 schreibt „MHW 480“ und muss folgen. |

## 2 Keine Arbeitsplatzachse

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| A1 Keine Wahl einer Arbeitsweise, keine Vorbelegung je Person (F:1951-1961) | neu gefasst | Geschützt wird, dass alle dasselbe sehen und nach einem Personenwechsel nichts fehlt. Mitdenken darf die App trotzdem. | Die eigene Stelle darf vorschlagen und vorbelegen, aber nie verstecken. Die Vorgabe zeigt jedem alles; „Meine Stelle“ ist ein sichtbarer Filter. |
| A2 Was je Standort verschieden ist, gilt am Gerät (F:1958-1959) | bleibt | Größen, die mit der Person springen, kosten Treffer (HH5). | Licht, Größe und Helligkeit gelten für das Gerät. |
| A3 Startmodul gilt je Einsatz (F:1960-1961) | bleibt | Alle beginnen am selben Ort; Paket 03 behält es als „Einstiegsmodul“. | |
| A4 Fläche für einen Arbeitsplatz nur über Einstieg mit Adresse (F:1955-1958) | fällt | Geht in D2 auf: jedes Ding hat eine Adresse. | |
| A5 Liste der je Person gespeicherten Werte (F:1961-1965) | wandert → Code | Der Text nennt zwei Schlüssel, der Code führt sieben (`crates/lifeline-fachmodule/src/benutzer_einstellungen/mod.rs:66-74`). | |
| A6 Rechte kommen nur vom Server (F:1966-1968) | bleibt | Verstecken ist kein Schutz (MP8). | Rechte setzt der Server; die Oberfläche begründet oder blendet aus. |
| A7 Einstieg prüft die Freigabe seines Ziels, gesperrt sichtbar (F:1968-1970) | wandert → Adresse | Kennt der Sprung sein Ziel, sperrt er sich selbst und nennt den Grund. | |
| A8 Rahmen fängt gesperrte Adressen ab und wartet beim Start auf die Freigaben (F:1970-1975) | wandert → Rahmen, Zustand | Muss an einer Stelle sitzen, sonst vergisst es eine Seite. | |
| A9 Zwei Einstiege zur Aufnahme, kein Befehl in der Palette (F:1976-1978) | fällt | Es gibt nur noch eine Erfassung einer Person (Paket 07); sie soll überall erreichbar sein, auch in der Suche. | |
| A10 Wiedervorlage nur mit Feldbefund; Transport ohne Fläche (F:1979-1981) | fällt | Notiz zu einer Entscheidung, keine Regel. | |

## 3 Erfassung

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| C1 Jede Erfassung nimmt die gemeinsame Hülle (F:1985-1986) | bleibt | An ihr hängen alle Schutzregeln dieses Abschnitts. | Eingaben gehen nur durch Feld, Erfassung oder Schreibzeile. |
| C2 Zwei Muster: Zeile und Dialog (F:1988-1998) | neu gefasst | Der Dialog verdeckt, worauf sich die Eingabe bezieht, und liegt über dem Alarm (SF7). | Ein bis drei Angaben: an der Sache. Mehr: Fläche daneben, am Handy ganze Fläche. Mehrere Schritte: eigene Seite. Kein Fenster. |
| C3 Eigene Seite ab rund fünf Pflichtfeldern, Ausnahme Einsatzrollen (F:1996-2000) | fällt | In C2 enthalten. | |
| C4 Drei feste Sendeverben „Erfassen“, „Anlegen“, „Speichern“ (F:2001-2008) | neu gefasst | Wer unter Stress nur die Taste liest, muss die Folge kennen. | Die Taste nennt Verb und Sache, wenn nötig das Ziel: „RTW 83-1 nach Nord verlegen“. Im Tagebuch „Eintragen“. Ohne Netz „Vormerken“, wo das geht. |
| C5 Wächter mit Liste erlaubter Verben (F:2008-2010) | fällt | Wer Verb und Sache nennt, passt in keine Liste. Ein kurzer Wächter genügt: „Speichern“, „OK“, „Ja“ und „Bestätigen“ stehen nie allein. | |
| C6 Eingabetaste nach Feldart (F:2011-2016) | neu gefasst | Fünf Fälle merkt sich niemand; ein Versehen im ETB bleibt für immer (HH4, BT5, BE5). | Einzeilig sendet die Eingabetaste, mehrzeilig bricht sie um. Strg/⌘ + Eingabetaste sendet immer. Eine Ausnahme: S14. |
| C7 Pflichtfehler heißt „‹Feld› fehlt“ (F:2017-2021) | wandert → Feld | Aus Beschriftung und „Pflicht“ entsteht der Satz von selbst. | |
| C8 Absende-Taste liegt im Formular (F:2023-2025) | wandert → Erfassung | Reine Bauweise. | |
| C9 Auswahlfeld schluckt die Eingabetaste (F:2026-2028) | fällt | Eigenheit von antd; ein eigenes Feld hat sie nicht. Der Test bleibt. | |
| C10 Fokus im ersten Feld, auch nach dem Senden (F:2029) | wandert → Erfassung | Spart den ersten Griff. Ausnahme bleibt die Sichtung: kein Fokus auf SK I (FS3). | |
| C11 Bei Fehlern zum Feld rollen, Grund an der Taste (F:2030-2034) | wandert → Erfassung | Schützt SF5, darf aber keine Seite selbst bauen. | |
| C12 Taste klebt unten und rückt über die Bildschirmtastatur (F:2035-2040) | wandert → Erfassung | Schützt die Bedienung mit einer Hand (HH6). | |
| C13 Sonderaufbau des Dialogfußes am Handy (F:2041-2047) | fällt | Am Handy gibt es keinen Dialog mehr. | |
| C14 Zurücksetzen auf jedem Weg hinaus (F:2048-2049) | neu gefasst | Die nächste Person darf keine Werte der vorigen erben. Weggeworfen werden muss dafür nichts. | Eine neue Erfassung beginnt leer. Was übernommen wird, steht sichtbar im Feld. |
| C15 „Eingaben verwerfen?“ auf jedem Weg hinaus (F:2050-2056) | neu gefasst | Geschützt wird der Text, nicht die Frage (SF4). | Schließen verwirft nie. Angefangenes liegt an seiner Sache, mit „Weiter“ und „Verwerfen“. Gefragt wird nur, wo es nicht liegen bleiben darf: Angaben zu Betroffenen und Geheimnisse. |
| C16 Schutz für handgebaute Dialoge (F:2057-2063) | fällt | Fällt mit dem letzten Dialog, keinen Tag früher (Risiko 1). | |
| C17 Bei Ablehnung bleiben die Felder stehen (F:2064) | wandert → Erfassung | Kern von SF4, muss niemand mehr von Hand richtig machen. | |
| C18 Zahlen prüfen statt kappen (F:2065-2072) | wandert → Feld | Alter 250 wird sonst still zu 120. | Eine Eingabe wird nie still geändert: Unlesbares, Zu Großes und Zu Langes bleibt stehen, mit Grund. |
| C19 Ein alter gespeicherter Wert sperrt nicht (F:2073) | wandert → Feld | Sonst lässt sich eine Person wegen eines fremden Altwerts nicht ändern. | |
| C20 Frist vorbelegt mit „jetzt + 30 min“ (F:2074-2075) | neu gefasst | Eine stille Vorgabe übersieht man; ein Griff auf „30 min“ ist genauso schnell. | Fristen werden als Abstand angeboten (15 min, 30 min, 1 h). „Jetzt“ ist nie die Vorgabe. |
| C21 Serienmodus „Speichern und nächste“ (F:2076-2079) | neu gefasst | Reihen bleiben nötig, die internen Marken gehören in den Baustein. | Wo Reihen vorkommen, steht neben der Haupttaste „… und nächste“. Bei Betroffenen bleibt die Fläche immer offen. |
| C22 Schalter „Werte behalten“, Vorgabe aus (F:2080-2084) | neu gefasst | Ein vergessener Schalter schreibt falsche Absender. Der Schutz darunter muss bleiben. | Halten ist sichtbar am Feld und einzeln lösbar, Vorgabe aus. Nie gehalten: Ereigniszeit, Veranlassung, Dateien. |
| C23 Tastenkürzel steht am Knopf, nie im Text (F:2085-2087) | wandert → Taste | So lernt man es beim Benutzen; nur mit Maus und Tastatur sichtbar. | |
| C24 Freitext neben Stammdaten erlaubt, „frei“ als Wort, Herkunft sichtbar (F:2088-2093) | wandert → Feld | Im Einsatz fehlt immer jemand im Katalog. | Jedes Feld mit Vorschlägen nimmt auch freien Text und zeigt, was frei ist. |
| C25 Bedienung der Vorschlagsliste, auch für mehrere Werte (F:2093-2098, 2101-2107) | wandert → Feld | Eine Hand, ein Verhalten; die Eingabetaste bei offener Liste sendet nie. | |
| C26 „In Stammdaten übernehmen“ nur mit Recht und Katalog (F:2098-2100) | wandert → Feld | Folgt aus A6. | |
| C27 Liste der Stellen, an denen es eingebaut ist (F:2100-2101) | fällt | Findet jede Suche im Code. | |
| C28 Eigener Baustein für Kataloge mit ein, zwei Feldern (F:2108) | fällt | Das ist eine Erfassung mit wenig Feldern. | |
| C29 Feldbudget 3, 4 oder 6 mit benannten Ausnahmen (F:2109-2120) | neu gefasst | Die Zahl kommt aus dem engen Dialog und hat schon zwei Ausnahmen. | Sichtbar ist, was Pflicht ist oder beim Sprechen genannt wird. Der Rest steht hinter „Weitere Angaben“; Gesetztes steht danach offen da. |
| C30 Pflichtfeld nie hinter dem Klappteil (F:2121-2125) | wandert → Erfassung | Sonst scheitert das Senden an etwas Unsichtbarem. Der Baustein öffnet den Teil selbst. | |
| C31 Freitext nie länger als der Server erlaubt, nie gekürzt (F:2126-2135) | wandert → Feld | Schützt den Wortlaut (SF4). Grenzen kommen aus der erzeugten Datei, geprüft vor Warteschlange und Hochladen. | |
| C32 Höhen lassen sich in Vitest nicht belegen (F:2136-2137) | fällt | Hinweis zum Testaufbau von antd; Maße prüft der Browserlauf. | |

## 4 Adressen und Rückwege

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| D1 Pfade nur aus einer Quelle (F:2146-2147) | wandert → Adresse | Ein getippter Pfad bricht still; der Typ des Sprungs lässt ihn nicht zu. | |
| D2 Eigene Route oder Parameter, je Modul verschieden (F:2149-2154, 2182-2187) | neu gefasst | Die Unterscheidung kennt nur, wer sie gebaut hat. | Jedes Ding hat genau eine Adresse. Am breiten Schirm öffnet sie Liste und Akte, am schmalen die Akte. |
| D3 `?einheit=`, `?personal=`, `?befehl=` als Sonderfälle (F:2188-2195) | fällt | Sie leiten auf die eine Adresse des Dings weiter. | Alte Adressen landen am neuen Ort und sagen es einmal (TE7). |
| D4 `?neu=1` öffnet die Erfassung (F:2154) | bleibt | Die Suche und Lesezeichen führen damit in einem Schritt zur Eingabe. | |
| D5 Detailseite: „gibt es nicht (mehr)“, ein Ausweg (F:2155-2162) | wandert → Zustand | Kern ist SF16; eine Form für alle Seiten. | Fehlt das Ziel, sagt die Seite das und bietet die Liste an. Sie springt nie still woanders hin. |
| D6 Dasselbe in der Liste, nur bei sicherem Befund (F:2163-2173) | wandert → Adresse | Ein alter Stand darf nicht „gibt es nicht“ behaupten; das ist Rechenarbeit, keine Lesestoff-Regel. | |
| D7 Sprung gewinnt gegen den Filter und nennt Verborgenes (F:2174-2181) | wandert → Adresse | Kern ist SF14. Der größte Teil des Textes entfällt mit D10. | |
| D8 Feldmarke `?feld=`: rollen, hervorheben, nichts öffnen (F:2196-2204, ADR-0162) | bleibt | Wer nur nachsieht, soll nichts angefangen haben (SF15). Mechanik wandert ins Feld. | Ein Hinweis auf eine fehlende Angabe führt genau an ihr Feld und ändert dabei nichts. |
| D9 Ansicht, Filter und Suche stehen in der Adresse (F:2205-2212, 2214-2225) | bleibt | „Sieh dir das an“ geht nur so; die sieben Hilfsfunktionen wandern in den Baustein. | Was die Ansicht bestimmt, steht in der Adresse. Ein Neueinstieg beginnt ungefiltert. |
| D10 Sitzung merkt Sortierung, Spaltenfilter und Suche (F:2212-2214) | fällt | Widerspricht dem Satz davor: ein gemerkter Spaltenfilter versteckt genauso (SF14). Paket 04 sagt es schon so. | Gemerkt wird am Gerät nur die Sortierung, nie ein Filter und keine Spaltenwahl; ausblendbare Spalten gibt es nicht mehr (Paket C, Nr. 16, Gegenprüfung). Zurück im Browser stellt alles her. |
| D11 Personensuche nie in der Adresse (F:2215-2216) | bleibt | Namen stünden im Verlauf des Browsers (PD2). | |
| D12 `nur` grenzt auf die Betroffenen eines Hinweises ein (F:2226-2235, ADR-0161) | neu gefasst | Kern ist MP6: Zahl und Liste dürfen sich nicht widersprechen. Die Sonderregeln zum Löschen braucht ein normaler Filter nicht. | Ein Hinweis mit Zahl führt auf genau diese Dinge, als sichtbarer, entfernbarer Filter mit derselben Rechenregel. |
| D13 Rückweg zur Liste mit Filter und Stelle (F:2236-2246) | wandert → Adresse | Wer eine Akte schließt, will weiterlesen, wo er war. | |
| D14 Rollposition beim Zurück (F:2247-2252) | wandert → Rahmen | Wie D13. | |
| D15 Zeit in der Adresse ist UTC (F:2253-2254) | wandert → Adresse | Falsch gelesen verschiebt sich der Zeitraum um eine Stunde (FS6). Der Test bleibt. | |
| D16 Filterleiste neu aufsetzen, Hinweise für Tests (F:2255-2256) | fällt | Eigenheit der heutigen Leiste. | |

## 5 Browserspeicher

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| B1 Speicher nur über `lib/sichererSpeicher` (F:2358-2363) | bleibt | Ohne das bleibt die Seite auf gehärteten Rechnern weiß (TE3). Der Wächter erzwingt es. | |
| B2 Kein Inline-Skript (F:2364-2368, ADR-0117) | bleibt | Sicherheit und Start ohne Server (TE2). | |
| B3 Einstellung wirkt auch ohne Speicher (F:2369-2370) | bleibt | Licht umschalten muss gehen, auch wenn nichts gemerkt wird. Vorgabe heißt künftig „Dämmerung“. | |
| B4 Jeder Speicherort ist angemeldet (F:2371-2372) | bleibt | Sonst bleiben Daten nach dem Abmelden liegen (TE4, PD9). | |

## 6 Tagebuch: lesen

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| S1 Keine Sortierung oder Filter je Spalte (E:6-9) | wandert → Strom | Ein Strom hat eine Ordnung; Spaltenköpfe entfallen ganz. | |
| S2 Zwei Ordnungen, Nummer (Vorgabe) und Zeit; der Server ordnet, Druck und Akte immer nach Nummer (E:9-12, 35-37, 41) | bleibt | Beweismittel (BE4). | Das Tagebuch ordnet nach Nummer, auf Wunsch nach Ereigniszeit. Papier und Akte immer nach Nummer. |
| S3 Ort des Umschalters, Dreieck, Merkmal im Kopf (E:37-40) | fällt | Nur Gestaltung; er heißt „Reihenfolge“ und sitzt bei den Filtern. | |
| S4 Zeit einer Lagemeldung ist die Ereigniszeit (E:12-15) | bleibt | Ereignis und Erfassung sind zweierlei (BE3). | |
| S5 Lagemeldungen sind Meldungen, kein eigenes Objekt (E:16-18, 27-28) | bleibt | Zwei Listen mit eigenem „Neu“ widersprechen sich heute (Paket 12). | „In der Lage“ ist eine Sicht der Meldungen, kein eigenes Modul mit eigener Zahl. |
| S6 Aufbau der Zeile und Dialog der Lagemeldung (E:18-27) | fällt | Seite und Dialog entfallen (Paket 12). Rechte und Kenntnisnahme folgen A6 und dem Eingang. | |
| S7 Älteste oben, neueste unten an der Erfassung (E:29-34) | bleibt | Entscheidung des Inhabers vom 10./17.10.2026, vom Funk her richtig. | |
| S8 Vorgemerktes ganz unten, Abgelehntes zuletzt (E:32-33, 36) | bleibt | Ohne Nummer gibt es keinen Platz in der Folge (NW3). | Vorgemerkt steht unten, ohne Nummer, bis der Server sie vergibt. |
| S9 Nachtrag oberhalb der Lesestelle wird gemeldet (E:41-54) | wandert → Strom | Sonst liest niemand, was später dazwischenkam. Lang ist nur die Zählung. | Kommt etwas oberhalb der Lesestelle dazu, steht es an der Zeitlinie: „1 Nachtrag weiter oben“. |
| S10 Umschalten lädt neu, übernimmt nichts (E:55-57) | wandert → Strom | Reine Bauweise. | |
| S11 Mitlaufen am Ende, sonst steht alles still (E:57-65) | wandert → Strom | Unter dem Finger springt nichts (MP2). | Am Ende läuft der Strom mit. Wer liest, dem springt nichts weg; Neues steht als Zahl an „jetzt“. |
| S12 Lesemarke als Trennlinie, sonst Banner (E:65-67) | neu gefasst | Wiedereinstieg nach Pause; das Banner überdeckt Zeilen. | „Neu seit 2134“ steht als Linie im Strom und als Marke auf der Zeitlinie. |
| S13 „Nach oben“ mit eigener Platzprüfung (E:67-71) | fällt | Liegt heute auf dem Vermerk einer Zeile (`shots/fuekw-nacht/02-etb.png`); die Zeitlinie springt besser. | |
| S15 Lagemeldungen neueste zuerst; Eigenbau-Liste leer; Zeilenmarken für Tests (E:71-72, 237-239) | fällt | Seite entfällt, der Rest ist Buchhaltung der heutigen Tabelle. | |
| S16 Zahlen kommen vom Server über denselben Filter (E:146-158) | bleibt | Zwei Zahlen für dieselbe Menge lösen Streit aus (MP6). | Jede Zahl am Tagebuch zählt der Server mit dem Filter der Liste. Ohne Zählung steht keine Zahl. |
| S17 Sendestatus mit „alles übertragen“ (E:158-163) | neu gefasst | Ruhe braucht kein Wort, Wartendes schon. | Wartendes und Abgelehntes stehen im Kopf mit Zahl und führen hin. Sonst steht nichts. |
| S18 Liste „Berichtigungen“ entfällt (E:164) | fällt | Schon geschehen. | |
| S19 Eine Filterleiste mit fester Aufteilung (E:165-171) | neu gefasst | Fünf Bedienteile nebeneinander, dazu Farbpunkte ohne Lagebezug. | Eine Zeile: Arten als Wörter mit Zahl, dazu eine Suche, die Eingrenzungen vorschlägt. |
| S20 Zeitraum immer mit festen Grenzen; „seit letzter Lagebesprechung“ (E:171-173) | bleibt | Ein weitergegebener Link muss morgen dasselbe zeigen. | Dazu „seit letzter Übergabe“. |
| S21 Drei klebende Köpfe mit Drittelregel (E:174-187) | wandert → Rahmen | Zu viele Leisten waren die Ursache. Es bleibt eine Filterzeile; der Rahmen hält Platz für den Fokus (BT2). | |
| S22 Systemeinträge aus, aber genannt und gezählt (E:188-200) | bleibt | Sie sind Teil der Spur (SF14). | Systemeinträge sind ausgeblendet und gezählt; ein Sprung auf einen blendet sie ein und sagt es. |
| S23 Systemeinträge leise, ab drei gebündelt (E:201-208) | wandert → Strom | Gutes Muster, gilt für jeden Strom. Nie im Druck, nie bei Suche. | |
| S24 Modulzähler (E:209-215) | nicht berührt | Zählt am Server und betrifft das Menü, nicht das Tagebuch. Gehört nach `src/AGENTS.md`. | |
| S25 Seitenweise laden, höchstens fünf Seiten (E:216-231) | wandert → Strom | Teilen sich schon drei Ströme. | |
| S26 Gemerktes Rendern (E:232-236) | wandert → Strom | Als Messwert prüfbar statt als Bauanleitung. | Tippen und Eintragen zeigen in höchstens 100 ms Wirkung, auch bei langem Tagebuch (SF9). |
| S27 Eine Liste der Handlungen für Taste, ⋮ und Rechtsklick (E:240-245) | neu gefasst | Vier Wege zum Rest eines Eintrags sind drei zu viel. | Antippen öffnet den Eintrag mit allem, was dazugehört. Rechtsklick zeigt dieselben Tasten. |
| S28 Kein langer Druck im Tagebuch (E:245-247) | bleibt | Entscheidung des Inhabers vom 09.11.2026: Text am Tablet markierbar. | |
| S29 Spaltenzeile mit festen Breiten je Dichte (E:248-257, 270-271) | neu gefasst | Von und An sind heute fast überall abgeschnitten (`shots/fuekw-nacht/02-etb.png`), gerade der Empfänger. | Zeit, Nummer, Art, Von und An stehen in einer Flucht. Von und An werden nie abgeschnitten. |
| S30 Schrift ≥ 12 px, Auslassung mit Titel (E:258-260) | fällt | Kleinste Stufe ist 14 px; Wichtiges steht nie nur im Hinweis beim Zeigen (HH3). | |
| S31 Verfasser nur im Titel und Menü, Vermerke mit „+n“ (E:261-266) | neu gefasst | Der Verfasser gehört zum Beleg und muss ohne Maus erreichbar sein. | Der offene Eintrag nennt Verfasser, Zeit des Eintragens, Dateien und alle Folgen. |
| S32 Lange Einträge geklemmt, bei Suche und Sprung offen (E:267-269) | wandert → Strom | Übersicht am Schirm, voller Text im Druck (BE11). | |
| S33 Maße: 36 px je Zeile, 14 Einträge, 45 % Inhalt (E:272-275) | neu gefasst | Als Nachweis gut, die Zahlen gehören zur alten Gliederung. | Nachweis im Browser: mindestens 14 Einträge am Führungswagen, sechs am Tablet mit Handschuh (Vorschlag, heute zwei). |

## 7 Tagebuch: schreiben

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| S14 Mit Finger sendet die Eingabetaste nie, mit Maus nur einen Einzeiler (E:102-113) | bleibt | Sie liegt neben dem Buchstaben, der Eintrag bleibt für immer (HH4, BE5). | Eine Ausnahme von C6: In der Schreibzeile sendet die Eingabetaste mit Maus einen Einzeiler. |
| S34 Erfassung fest unten, höchstens halbe Höhe (E:73-76) | wandert → Rahmen | Sie steht künftig auf jeder Einsatzseite; der Fokus liegt nie darunter (BT2). | |
| S35 Sonderaufbau unter 768 px, eingeklappter Start (E:77-79, 117-125) | neu gefasst | Mit Handschuh passen heute zwei Einträge ins Bild (Paket 02). | Am Handy und mit Handschuh nimmt das Schreiben erst Platz, wenn jemand schreibt. |
| S36 Feldzeile: Art, Zeit, Von, An, Weg, dann Text; Tab in dieser Folge (E:80-88) | neu gefasst | Die Folge entspricht dem Funkspruch, die vier Reihen nicht. | Die Schreibzeile liest sich als Satz: Zeit, Art, von, an, über, was. Tab läuft genau so. |
| S37 Ein Grund, eine Stelle, Fokus dorthin (E:88-96) | wandert → Feld | Wie C11. | |
| S38 Nachtrag ab einer Minute wird genannt, Taste nennt die Zeit (E:96-98) | bleibt | Nachgetragenes heißt so (BE3). | „Eintragen als 1912“, daneben „Nachtrag, vor 14 min“. |
| S39 Fußzeile und Reiter für Entwürfe (E:98-101) | neu gefasst | Reiter verlangen eine Ablage, bevor der Funk dazwischenkommt. | Ein Griff legt den halben Text beiseite. Seltenes steht unter „Dazu“, Gesetztes offen in der Zeile. |
| S40 Feld nimmt mindestens 60 % der Zeile (E:114-116) | fällt | Hat eine eigene Reihe. | |
| S41 `/typ`, `/zeit` und `@` im Text (E:126-132) | bleibt | Schnellster Weg für Geübte; die Tasten daneben bleiben für alle anderen. | |
| S42 Rahmen in der Farbe der Art (E:126-128) | fällt | Farbe gehört der Lage; die Art steht als Wort. | |
| S43 Ein Befehl wird nie Text im Tagebuch (E:133-135) | bleibt | Er ließe sich nicht mehr entfernen (BE5). | |
| S44 Zeit in der Zukunft sendet nicht (E:135-137) | neu gefasst | **Der Text ist überholt.** Seit LLH-2276 fragt der Code einmal nach (`etb/Schnellerfassung.tsx:451-456`, F:1671-1680). | Eine Zeit in der Zukunft fragt einmal nach und sperrt nicht. |
| S45 Unlesbare Zeit sendet nicht (E:137-143) | wandert → Feld | Kern von BE5 und C18; eine Regel für alle Zeitfelder. | |
| S46 Andere Formulare senden dann den alten Wert (E:143-144) | fällt | **Ebenfalls überholt:** auch sie sperren (F:1461-1468). | |
| S47 Nachtrag über Mitternacht nennt den Tag (E:144-145) | neu gefasst | Nach Mitternacht hat der Strom heute keine Tagesgrenze (Paket 02). | Jeder Tag beginnt mit einer Zeile mit Datum. Gehört ein Ereignis zu einem anderen Tag, steht der Tag an der Zeit. |
| S48 Entwurf überlebt Neuladen, eigener Schlüssel je Entwurf (E:276-281) | wandert → Angefangenes | Das Einzige, was der Server nicht wieder liefert (BE6). | Ungesendeter Text überlebt Neuladen, Tabwechsel und Sitzungsende. |
| S49 Entwurf gehört der Person, die ihn schreibt; Abmelden räumt (E:282-291, ADR-0179) | bleibt | Datenschutz am gemeinsamen Gerät (PD9). | Beim Abmelden nennt die App vorher, was verloren geht. |
| S50 Leere Entwürfe nach 24 h räumen, Text nie nach Frist (E:292-296) | wandert → Angefangenes | Entscheidung des Inhabers vom 06.10.2026, gilt für ETB-Text. | |
| S51 Von und An sind Pflicht (E:297-301) | bleibt | Ohne Absender ist ein Eintrag kein Beleg (BE2). | |
| S52 Eigene Stelle je Person, Vorgabe nach Art (E:302-313) | bleibt | Spart je Eintrag ein Feld. Paket 02 will die Stelle am Gerät merken: abgelehnt, nach einem Personenwechsel stünde der falsche Absender im Beweismittel. | Die eigene Stelle gehört zur Person, steht sichtbar im Feld und lässt sich je Eintrag ändern. |
| S53 Vorschläge für Von und An (E:314-318) | wandert → Feld | Wie C24 und C25. | Zuerst, wer zuletzt gesprochen hat. |
| S54 Schalter „Auch in den Meldungseingang“, Vorgabe nach Von und An (E:319-335) | bleibt | Sonst erreicht eine Meldung niemanden, oder jeden Vermerk alle. | Steht offen in der Zeile und springt nach jedem Eintrag auf die Vorgabe zurück. |
| S55 Zielbild Meldungsmodell (E:337-342) | fällt | Vorschau statt Regel; die genannte Herleitung unter `/mnt/project-files/` ist hier nicht zu finden. | |
| S56 Mehrzahl „Lagefeststellungen“ (E:344) | wandert → Wörterliste | Ein Begriff heißt überall gleich (FS9), das gehört an eine Stelle für alle Wörter. | |

## 8 Karte: lesen

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| K1 Leiste 300 px, darunter unter der Karte, kein Drawer; Modi geben die Karte frei (K:6-15, 209-214) | neu gefasst | Die Leiste nimmt Platz, auch wenn niemand sie braucht (`rundgang/fuekw/044-e-lagekarte.png`). | Rechts geht ein Feld nur auf, wenn jemand etwas wählt. Es rückt die Karte und verdeckt nichts; fehlt Platz, kommt es von unten. |
| K2 Warnstufe steht als Text, Unbekanntes sieht nie harmlos aus (K:17-20) | bleibt | Entwarnung aus Versehen ist gefährlich (SF11, LL5). | |
| K3 Trefferzone an jedem Marker (K:21-26) | wandert → Karte | Der Baustein setzt sie aus der Bedienstufe: 48 oder 72 px (HH1). | |
| K4 Kontur als Doppelkante hell und dunkel (K:22, 27-28) | bleibt | Der Grund wechselt, das Zeichen muss auf jedem stehen (LL4). | |
| K5 Griffe zum Einpassen eines Bilds (K:28-31) | neu gefasst | Mit Handschuh trifft man Ecken schlecht. | Ein Bild wird über zwei gemeinsame Punkte eingepasst; Griffe sind der zweite Weg. |
| K6 Karte ohne Einsatz ruft nie eine Einsatzroute (K:32-39) | wandert → Karte | Der Baustein bekommt seine Quelle; ohne Einsatz hat er keine. Test bleibt. | |
| K7 Planungskarte zeichnet über eine Ablage (K:40-45, ADR-0181) | wandert → Karte | Reine Bauweise. | |
| K8 Skizze nur im Speicher, nie gesichert (K:46-50, ADR-0182) | neu gefasst | Ein Absturz des Browsers kostet heute die ganze Skizze (Paket 10). | Eine Skizze ist Angefangenes wie jedes andere: sie bleibt am Gerät, bis sie abgelegt, verworfen oder abgemeldet wird. |
| K9 Startausschnitt um die Zeichnung, einmal (K:51-54) | wandert → Karte | Wie K22. | |
| K10 Einsatzbezogene Ebenen nur über die Einsatzroute (K:55-58) | nicht berührt | Rechte setzt der Server (MP8), kein Gestaltungsthema. | |
| K11 Ein Tipp gehört genau einem Ziel (K:59-63) | wandert → Karte | Sonst öffnen sich zwei Dinge. Rangfolge und Wächter bleiben im Baustein. | |
| K12 Liegen mehrere Flächen unter dem Tipp, wählt der Mensch (K:64-68) | bleibt | Raten verschiebt das Falsche (HH9). | Gilt für alles, nicht nur für Flächen. |
| K13 Kontextmenü am Ort, langer Druck, Riegel beim Abheben (K:69-80) | neu gefasst | Rechtsklick und langer Druck bleiben ein Weg, aber nie der einzige. | „Hier“ am Ort bietet Setzen, Messen, Koordinate und Erfassen mit ausgefülltem Ort. |
| K14 Stellen, Räume, Tiere, Sammelstellen: vier Absätze mit demselben Muster (K:81-110) | wandert → Karte | Eine Tabelle „was verortet werden kann“ mit Quelle, Zeichen und Sperre ersetzt sie. | |
| K15 „Geplant“ als gestrichelter Ring mit Wort (K:91-93) | bleibt | Geplantes darf nicht wie Vorhandenes aussehen (LL5). | Gilt für jedes Geplante. |
| K16 Kein erfundenes Zeichen; Tier als Kreis „T“ (K:98-101) | bleibt | Fachsprache (FS4). | |
| K17 Abgeschlossene, stornierte und aufgehobene Dinge fehlen auf der Karte; „geräumt“ bleibt (K:98-99, 107) | bleibt | Die Karte zeigt, was ist. | |
| K18 Eine Betreuungsstelle verorten schreibt nichts ins Tagebuch (K:84) | bleibt | Sonst ertrinkt es in Kartenarbeit. | |
| K19 Quelle eines Moduls nur mit Freigabe, gesperrt ist kein Ausfall (K:111-119) | wandert → Karte | Muss an der Quelle sitzen, nicht an der Anzeige (MP9). Risiko 5. | |
| K20 Objektsuche prüft die Sperre je Art (K:120-124) | wandert → Karte | Folgt aus K19. | |
| K21 Bezeichnung wird beim Verlassen gespeichert (K:124-127, 441-442) | fällt | Am Feld gilt eine Regel für alle: übernehmen oder zurück. Still speichern beim Verlassen erzeugt Fehltipper. | |
| K22 Adresse nur auf Absenden suchen (K:128-133) | bleibt | Nutzungsregeln (TE10). | |
| K23 Suchnadel ohne eigenen Klick (K:133-136) | wandert → Karte | Reine Bauweise; „Entfernen“ steht am Schild. | |
| K24 Schwebende Bänder werden gestapelt (K:137-142) | fällt | Es gibt nur noch vier feste Orte und keine Bänder. | |
| K25 Kartenknöpfe tragen ein Wort (K:143-148) | bleibt | Unter Stress liest man Wörter. Die Handy-Skizze in Paket 10 zeigt für „Position“ nur ein Zeichen und muss folgen. | Jede Taste trägt ein Wort, außer „+“ und „−“. |
| K26 Zeitachsen-Band der Karte, Knopf „Stand sichern“ (K:149-159) | neu gefasst | Zweite Zeitachse neben der Zeitlinie. **(Gegenprüfung)** Die Handlung darf nicht mitfallen: Von selbst sichert heute nichts (Paket 10), ohne Taste gibt es keinen belegten Lagestand mehr. | „Stand sichern“ steht mit Wort an der „jetzt“-Marke, auch wenn es noch keinen Stand gibt. Gesicherte Stände sind Marken auf der Zeitlinie. Ein alter Stand trägt Rahmen und „nicht jetzt“, Ändern fehlt. |
| K27 Nach einer Bedienung bewegt sich die Karte nicht von selbst (K:160-164) | bleibt | Sonst springt der Ort unter dem Finger (MP2). Die Kennzeichnung je Aufruf wandert. | |
| K28 Tippen auf ein Ding fliegt nicht hin, Anflug zoomt nur heran (K:165-173) | wandert → Karte | Wie K27; geschoben wird nur, bis das Ding sichtbar ist. | |
| K29 Karte kippt nicht (K:174) | wandert → Karte | Eine Zeile Einstellung. | |
| K30 Karte ohne Grafik: Rest bleibt bedienbar (K:175-188) | neu gefasst | Bedienbar reicht nicht, wenn die Lage nur auf der Fläche steht (NW6, BT7). | Zu jeder Karte gehört eine Liste mit denselben Dingen und Orten in Worten. Fällt die Karte aus, trägt die Liste alles. |
| K31 Fachebenen nennen ihr Alter (K:189-195) | bleibt | Alte Warnung für neu halten ist gefährlich (NW1). | Fremde Daten zeigen Stand und „veraltet“ an der Ebene. |
| K32 Warnungen enden nach 6 h Abrufalter oder mit ihrem Ende (K:196-203) | bleibt | Eine abgelaufene Warnung ist schlimmer als keine. Server und Schirm filtern beide. | |
| K33 Bedingte Antworten der Fachebenen (K:204-208) | nicht berührt | Spart Datenmenge am Server. | |
| K34 Drei Ansichten der Leiste, Vorrang der Auswahl (K:237-249, 253-255) | fällt | Das Feld zeigt immer genau eins. | |
| K35 Esc nimmt eine Stufe zurück, in fester Folge (K:249-253, 448-456, 475-477) | neu gefasst | Drei Stellen beschreiben eine Regel; ein Druck zu viel darf nie die Figur kosten (BT5). | Esc nimmt genau eine Stufe zurück: Menü, Figur, Werkzeug, Auswahl, Hervorhebung. |
| K36 Objekte als eine Liste, „nicht verortet“ (K:256-266) | neu gefasst | Wird zur Liste aus K30. | Was keinen Ort hat, wird gezählt und lässt sich der Reihe nach setzen. |
| K37 Ebenenbaum: Aufbau, Schalter, Klappzustand (K:267-280) | neu gefasst | Leere Zeilen und Farbfelder, die nichts erklären. „Jede Ebene genau einmal“ prüft der Wächter weiter. | Die Ebenenliste ist die Legende: in der Zeile steht das Zeichen der Karte. Leere Ebenen stehen zusammen. |
| K38 Ablauf beim Wechsel der Kartengrundlage (K:281-288) | wandert → Karte | Reine Bauweise. | |
| K39 Zeichen bekommen auf dunklem Grund einen hellen Rand, nie umgefärbt (K:289-295, 297-302) | bleibt | Die Farbe ist die Fachaussage (FS4). | |
| K40 Online-Karte folgt dem Licht nie (K:295-297) | neu gefasst | Eine helle Karte blendet im dunklen Fahrzeug. Risiko 4. | In Dämmerung und Nacht liegt eine dunkle Schicht über dem Grund, nie über Zeichen und Sichtung. „Grund hell lassen“ bleibt wählbar. |
| K41 Vertagte Kartendaten, Reihenfolge (K:303-310) | wandert → Karte | Reine Bauweise. | |
| K42 Offenes Bündel bleibt bei neuen Daten offen (K:311-317) | wandert → Karte | Folgt aus MP2. Ab sieben Dingen öffnet es eine Liste. | |
| K43 Liste der Nachweise (K:318-321) | fällt | Tests findet die Suche. | |
| K44 Fokus auf einen Abschnitt ist Darstellung, kein Filter (K:458-469) | bleibt | Nichts verschwindet, keine Zahl ändert sich (SF14). | Hervorheben macht Fremdes blass, es versteckt nichts. |
| K45 Einstiege, Kamera und Band des Fokus (K:470-479) | wandert → Karte | Bauweise; `?abschnitt=` bleibt gültig. | |
| K46 Zielgliederung: Leiste bleibt 300 px (K:481-492) | fällt | Durch K1 ersetzt. | |

## 9 Karte: setzen, zeichnen, messen, ausgeben

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| K47 Je Breite eine Bedienstelle für laufende Handlungen (K:215-223) | neu gefasst | Kern: nie zwei Tasten für dasselbe. | Was gerade läuft, steht unten an einer Stelle, mit genau einer hellen Taste. |
| K48 Auftrag von außen: `?platzieren=`, Ebene wird eingeblendet, Rückweg (K:224-233, 235-236) | bleibt | Von der Akte in einem Schritt zum Ort und zurück (SF15). Ohne Vorrang der Ebene setzt man Unsichtbares. | Neu mit „Rückgängig“ (SF1). |
| K49 Rückweg nie aus der Adresse lesen (K:233-234) | wandert → Adresse | Sicherheit: kein fremdes Ziel über einen Link. | |
| K50 Messen ohne Schreibrecht (K:323-326) | bleibt | Alle müssen Abstände lesen können. | |
| K51 Namen der Zeichenebenen; Abbau vor dem Ende der Karte (K:327-338) | wandert → Karte | Reine Bauweise, abgesichert durch `e2e/lagekarte-modulwechsel.spec.ts`. | |
| K52 Lageplan: Legende nur aus dem Gezeichneten (K:339-345) | bleibt | Ein Blatt darf nichts behaupten, was nicht darauf ist (BE11). Aufnahmeweg wandert. | |
| K53 Zeichnen per Link, mit Bezirk und Kreis (K:346-360, 367-371) | bleibt | Bestehende Adressen gelten weiter (TE7). Prüfung wandert in die Adresse. | |
| K54 Den Kreis rechnet der Server (K:361-367) | bleibt | Ein Sperrkreis muss überall gleich groß sein. | |
| K55 Zone bearbeiten: genau ein Schreibzug, eigene Griffe (K:372-382) | neu gefasst | Heute gewinnt bei zwei Bearbeitern still der Letzte (Paket 10), das verletzt MP1. | Eine neue Form wird mit „Neue Form übernehmen“ geschrieben. Hat jemand sie inzwischen geändert, zeigt die Karte beide und fragt. |
| K56 Werkzeugmenü für Flächen, getrennt von „Zeichen“ (K:383-393) | fällt | Zwei fast gleiche Wörter für eine Absicht. | Ein Weg auf die Karte: „Setzen“. Was es im Einsatz gibt, steht vor gemalten Zeichen. |
| K57 Schnellwahl und Stempel, Rückgängig je Zeichen (K:394-399, 405-411) | neu gefasst | Mehrfach setzen und zurücknehmen bleibt, wird Teil von „Setzen“. | Nach dem Setzen steht da, was wohin kam, mit „Rückgängig“ und dem Nächsten. |
| K58 Kürzel nur eingeführt oder mit Name daneben (K:399-404) | wandert → Wörterliste | Kern ist FS8, der Wächter bleibt. | |
| K59 Baukasten bietet nur an, was sich zeichnen lässt (K:412-420) | wandert → Karte | Der Wächter erzwingt es; der Dialog wird ein Teil des Felds. | |
| K60 Schnellwahl am Punkt (K:421-435) | fällt | Geht in „Hier“ (K13) auf. | |
| K61 Auswahl eines freien Zeichens, Anheften (K:436-447) | neu gefasst | Name, Organisation und Tausch bleiben an Ort und Stelle; die Mechanik gehört ins Feld. | Die Auswahl ist die kurze Akte: Name, Stand, Ort und eine erste Handlung. |
| K62 Griffe lassen los, bevor eine Figur verworfen wird (K:454-456) | wandert → Karte | Sonst schreibt der Griff nach dem Verwerfen. | |
| K63 Verweis der Karte ohne Einsatz (`frontend/src/karte/AGENTS.md:1-5`) | fällt | Überflüssig, sobald beide Seiten denselben Baustein nehmen. | |

## 10 Wo es riskant ist

Diese Streichungen verletzen eine Bedingung, wenn der Ersatz fehlt.

1. **„Eingaben verwerfen?“ (C15, C16).** Die Frage darf erst weg, wenn „Angefangenes“ auf dieser Seite läuft. Angaben zu Betroffenen liegen nur im offenen Fenster: Ein Absturz kostet sie weiter, dort bleibt die Frage beim Verlassen.
2. **Eingabetaste (C6, S14).** Wird die Ausnahme der Schreibzeile auf alle Geräte ausgedehnt, gehen halbe Einträge ins Beweismittel.
3. **Farbe der Eintragsarten (S42).** Die Farbe half beim Überfliegen. Ersatz: Wort in fester Flucht, Anordnung und Entscheidung halbfett. Mit einer Tagebuchführung erproben, nicht nur ansehen.
4. **Dunkle Schicht über der Karte (K40).** Kontrast von Zeichen, Sperrlinien und Fachebenen auf gedämpftem Grund ist nicht gemessen. Grenze: Kanten ≥ 3:1.
5. **Sperre je Quelle (K14, K19, K20).** Vier Absätze werden eine Tabelle. Vergisst eine Zeile ihre Sperre, stehen gesperrte Daten auf der Karte. Der Baustein muss ohne Angabe sperren, nicht öffnen.
6. **Feldbudget (C29).** Was hinter „Weitere Angaben“ rutscht, wird seltener ausgefüllt. Bei der Meldung gehört „dringend“ nach vorn; Paket 12 legt es unter „Dazu“.
7. **Listengedächtnis (D10).** Wer über das Menü zurückkommt, findet seinen Filter nicht mehr. Dafür muss „Zurück“ (D13) sicher tragen.
8. **Zweite Zeitachse der Karte (K26).** Sie fällt erst, wenn die Zeitlinie einen alten Stand unverwechselbar rahmt.
9. **Regeltext ohne Baustein.** 64 von 198 Regeln wandern. Wer den Text löscht, bevor der Test steht, verliert Schutz, ohne es zu merken.

## 11 Was beim Prüfen auffiel

- **Zwei Regeln beschreiben Verhalten, das es nicht mehr gibt:** S44 (Zukunft sperrt) und S46 (andere Formulare senden den alten Wert). A5 nennt zu wenige Schlüssel. Das ist der stärkste Grund, Mechanik aus dem Text zu nehmen: Er veraltet still. Auch die Bedingung BE5 dieses Durchgangs nennt „keine Zeit in der Zukunft“ und müsste „fragt nach“ heißen.
- **Zwei Regeln widersprechen einander:** D9 und D10.
- **Drei Entwürfe weichen von Regeln ab, die bleiben sollen:** „MHW“ als Kürzel (W17), eigene Stelle am Gerät (S52), Zeichen ohne Wort am Handy (K25).
- **Entscheidungen, die mitziehen müssten:** ADR-0061 erlaubt antd-Reiter nur für die Entwürfe des Tagebuchs, die mit S39 entfallen. ADR-0161 trägt die Löschregeln aus D12. ADR-0182 regelt die Ablage der Skizzen, zu prüfen für K8.
- **Bestätigt durch den Inhaber, nicht angetastet:** S7, S28, S50. Die Tabelle aus W3 bleibt, wird aber nicht mehr die erste Sicht am Rechner; das sollte er sehen.

## 12 Die neuen Regeln dieses Pakets

Nur was hier steht, muss jemand lesen. Alles andere tragen Bausteine und Tests.

**Eingeben**

1. Eingaben gehen nur durch Feld, Erfassung oder Schreibzeile.
2. Ein bis drei Angaben: an der Sache. Mehr: Fläche daneben, am Handy ganze Fläche. Mehrere Schritte: eigene Seite. Kein Fenster.
3. Die Taste nennt Verb und Sache, wenn nötig das Ziel. „Speichern“, „OK“, „Ja“ und „Bestätigen“ stehen nie allein. Ohne Netz heißt sie „Vormerken“, aber nur bei Neuem, das warten kann; Bestehendes ändern ist ohne Netz gesperrt, mit Grund (NW4, Gegenprüfung). Ohne Wort bleiben nur „+“ und „−“ der Karte.
4. Einzeilig sendet die Eingabetaste, mehrzeilig bricht sie um. Strg/⌘ + Eingabetaste sendet immer. Nur die Schreibzeile sendet mit Maus einen Einzeiler.
5. Schließen verwirft nie. Angefangenes liegt an seiner Sache. Gefragt wird nur, wo es nicht liegen bleiben darf: Angaben zu Betroffenen und Geheimnisse.
6. Eine Eingabe wird nie still geändert, gekürzt oder ersetzt. Sie bleibt stehen, mit Grund.
7. Sichtbar ist, was Pflicht ist oder beim Sprechen genannt wird. Gesetztes steht immer offen da.
8. Eine neue Erfassung beginnt leer. Gehaltene Werte sieht man am Feld; Ereigniszeit, Veranlassung und Dateien werden nie gehalten.
9. Felder mit Vorschlägen nehmen auch freien Text und zeigen, was frei ist.
10. Fristen werden als Abstand angeboten. „Jetzt“ ist nie die Vorgabe.

**Finden und zurückkommen**

11. Jedes Ding hat genau eine Adresse, `?neu=1` öffnet die Erfassung. Alte Adressen landen am neuen Ort und sagen es.
12. Was die Ansicht bestimmt, steht in der Adresse, Personennamen nie. Ein Neueinstieg beginnt ungefiltert.
13. Ein Hinweis mit Zahl führt auf genau diese Dinge, als sichtbarer, entfernbarer Filter mit derselben Rechenregel.
14. Ein Hinweis auf eine fehlende Angabe führt an ihr Feld und ändert dabei nichts.
15. Fehlt das Ziel sicher, sagt die Seite das und bietet die Liste an. Sie springt nie still woanders hin.

**Stelle, Rechte, Gerät**

16. Die eigene Stelle darf vorschlagen und vorbelegen, nie verstecken. Sie gehört zur Person. Das Einstiegsmodul gilt für den ganzen Einsatz.
17. Licht, Größe und Helligkeit gehören zum Gerät.
18. Rechte setzt der Server; die Oberfläche begründet oder blendet aus.
19. Jeder Speicherort im Browser ist angemeldet und hat eine Löschregel. Ohne Speicher läuft alles weiter. Kein Inline-Skript.

**Tagebuch**

20. Das Tagebuch ordnet nach Nummer, auf Wunsch nach Ereigniszeit; Papier und Akte immer nach Nummer. Neuestes steht unten, Vorgemerktes ganz unten ohne Nummer.
21. Von und An sind Pflicht und werden nie abgeschnitten.
22. Ereignis und Eintrag haben je eine Zeit. Nachgetragenes heißt Nachtrag, jeder Tag beginnt mit einer Zeile mit Datum. Unlesbares sperrt, Zukunft fragt einmal nach.
23. `/typ`, `/zeit` und `@` gehen im Text. Ein Befehl wird nie Teil des Eintrags.
24. Am Ende läuft der Strom mit. Wer liest, dem springt nichts weg; was oberhalb dazukommt, wird genannt.
25. Jede Zahl zählt der Server mit dem Filter der Liste. Systemeinträge sind ausgeblendet und gezählt. Wartendes und Abgelehntes steht im Kopf.
26. Jeder Zeitraum hat feste Grenzen, damit ein Link morgen dasselbe zeigt.
27. Der offene Eintrag nennt Verfasser, Zeit des Eintragens, Dateien und alle Folgen.
28. Kein langer Druck im Tagebuch: Text bleibt markierbar.
29. „In der Lage“ ist eine Sicht der Meldungen, kein eigenes Modul. Ob ein Eintrag auch in den Meldungseingang geht, steht vor dem Senden offen da.
30. Beim Abmelden nennt die App vorher, was verloren geht.

**Karte**

31. Rechts geht ein Feld nur auf, wenn jemand etwas wählt. Es verdeckt nichts. Was gerade läuft, steht unten mit genau einer hellen Taste.
32. Nach einer Bedienung bewegt sich die Karte nicht von selbst.
33. Liegt mehreres unter dem Tipp, wählt der Mensch.
34. Zu jeder Karte gehört eine Liste mit denselben Dingen und Orten in Worten.
35. Ein Weg auf die Karte: „Setzen“. Was es im Einsatz gibt, steht vor gemalten Zeichen. Jedes Setzen hat „Rückgängig“; was keinen Ort hat, wird gezählt.
36. Zeichen werden nie umgefärbt und nie erfunden; nachts wird nur der Grund dunkler, und jedes Zeichen behält eine helle und eine dunkle Kante. Geplantes ist gestrichelt und heißt „geplant“.
37. Fremde Daten zeigen ihren Stand, Warnstufen stehen als Wort. Eine unbekannte Stufe sieht nie harmlos aus. Abgelaufene Warnungen verschwinden von der Karte.
38. Hervorheben macht Fremdes blass, es versteckt nichts und ändert keine Zahl.
39. Esc nimmt genau eine Stufe zurück.
40. Hat jemand eine Form inzwischen geändert, zeigt die Karte beide und fragt.
41. „Stand sichern“ steht immer mit Wort bereit (Gegenprüfung). Ein alter Stand trägt Rahmen und „nicht jetzt“, Ändern fehlt.
42. Die Legende nennt nur, was gezeichnet ist.
43. Die Karte zeigt, was ist: Abgeschlossenes, Storniertes und Aufgehobenes fehlt.
44. Messen darf jeder. Eine Adresse wird erst auf Absenden gesucht. Einen Sperrkreis rechnet der Server.
45. Von der Akte führt ein Schritt zum Ort und zurück. Eine Betreuungsstelle verorten schreibt nichts ins Tagebuch.

**Wetter und Pegel**

46. Alles liegt auf einer Zeitachse, darüber ein Satz mit dem, was kommt. Jede Bahn nennt ihren Stand.
47. Fehlt ein Wert, fehlt auch die Summe. Skalen wachsen nie mit den Werten.
48. Bewertet wird nur nach den Kriterien des DWD. Amtliches ist ein gefüllter Balken, Berechnetes eine dünne Linie mit Wort und löst nie Alarm aus.
49. Der amtliche Wortlaut bleibt unverändert, Quellen sind sichtbar.
50. Pegelkennwerte sind ausgeschriebene Bezüge, nie Warnstufen.

## 13 Nachtrag: Live-Daten, Druck, mehrere Tabs

Beim Abgleich (`abdeckung.md`) fehlten diese Abschnitte aus `frontend/AGENTS.md`. Sie sind in der Zählung oben nicht enthalten.

| Regel | Urteil | Grund | Neuer Wortlaut |
| --- | --- | --- | --- |
| Druck über den Browser, Verweis auf die Druckregeln (F:2139-2142) | bleibt | TE6. Die Einzelheiten beurteilt `f-bereiche.md`. | |
| Quelle, jeder Schlüssel einmal eingeordnet (F:2258-2263) | nicht berührt | Reine Bauweise. Eine neue Seite, die mehrere Quellen zusammenführt, braucht trotzdem für jede eine Einordnung. | |
| Der Einsatzkopf ist live (F:2264-2273) | nicht berührt | Trägt Name, Einsatzleiter und Termin im neuen Kopf. | |
| Einsatzliste und Stammdaten sind live, eine Verbindung je Tab (F:2274-2280) | bleibt | TE8. Zeitlinie, Lagemonitor und Verwaltung öffnen keinen eigenen Strom. | Je Tab eine Live-Verbindung. |
| Präsenz ist kein Cache, gemeldet nur am Feld (F:2281-2283) | wandert → Feld | MP4. Heute an drei Stellen, künftig in jeder Akte; Entwurf in `ansichten/16-dialoge.md`, Abschnitt 4. | Bearbeitet jemand dieselbe Angabe, steht es am Feld. Es sperrt nichts. |
| Abgleich nur über den Sammler, Zähler im Sekundentakt (F:2284-2290) | nicht berührt | Die Zeitlinie wird ein neuer Abnehmer und nutzt den Sammler, sonst kostet jeder Eintrag einen Abruf je Tab. | |
| Gezielter Abgleich nach Kennung, keine protokollierte Route als Zeilenquelle (F:2291-2307) | nicht berührt | Wichtig für die Akte neben der Liste: Blättern darf keine Person laden (PD1). | |
| Storno sperrt offene Seiten, Getipptes bleibt lesbar (F:2308-2316) | wandert → Akte, Zustand | MP5. Heute vier Seiten, künftig jede Akte. | Wird eine Sache storniert, sperrt ihre Akte sofort und nennt Person und Uhrzeit. Getipptes bleibt lesbar. |
| Keine Schlüssel im Text, Wire-Namen fest, Unterschlüssel, Testfallen (F:2317-2323) | nicht berührt | Reine Bauweise. | |
| Neuer Prefix entscheidet über das Lagebild ohne Netz (F:2324-2327) | bleibt | Jede neue Ansicht muss sagen, was sie ohne Netz zeigt (NW1, SF10). | Jede Ansicht nennt, was ohne Netz da ist. |
| Schreiben nur über den gemeinsamen Weg mit erwarteter Person (F:2374-2377) | nicht berührt | MP10. Wächter der Anmeldung; Regeln in `frontend/src/auth/AGENTS.md`. | |

## Nicht geprüft

- Ob alle genannten Bausteine jede heutige Eigenheit tragen. Das zeigt erst der erste Umzug; Vorschlag: Tagebuch zuerst, weil es Strom, Schreibzeile, Feld und Angefangenes zugleich braucht.
- Die Mechanikregeln der Karte sind gelesen, aber nicht einzeln gegen den Code gehalten. Gegen den Code geprüft sind S44, A5, D10 und die Namen der Wächter; S46 nur gegen den jüngeren Regeltext (F:1461-1468).
- Bilder angesehen: Tagebuch, Lagekarte, Wetter am Führungswagen. Handy und Handschuh nach den Paketen 02, 09 und 10.
