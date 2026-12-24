# Bedingungen, die jeder neue Entwurf erfüllen muss

Hier steht nur, was aus Einsatz [E], Recht [R] oder Datenschutz [D] kommt, dazu Technik, die wirklich bindet [T]. Nicht hier: Geschmack und Folgen der heutigen Technik. Sie stehen am Ende und dürfen fallen.
Prüffrage für jede Regel: Was geht im Einsatz, vor Gericht oder beim Patienten schief, wenn sie fällt? Keine Antwort heißt: keine Bedingung.

Quellen: `F` = `frontend/AGENTS.md`; `P`, `E`, `O`, `G`, `K`, `A`, `D`, `B`, `I` = `frontend/src/{personen, etb, offline, geraet, pages/lagekarte, auth, druck, betreuung, infotelefon}/AGENTS.md`;
`L` = `docs/superpowers/specs/2026-07-25-bedien-leitlinie-einsatzkontexte.md`; `Q`, `R` = `docs/architektur/10-qualitaetsanforderungen.md`, `02-randbedingungen.md`; `S` = `src/AGENTS.md`; `ADR-n` = `docs/architektur/entscheidungen/`.
Die Normen (MIL, WCAG, EEMUA, DV 810, BBK) sind nach diesen Dateien zitiert, die Originale wurden nicht geprüft.

## Zuerst lesen: wo die neue Richtung an Bedingungen stößt
1. **Bestand „mit dem Gewählten daneben“ bei Betroffenen:** Jeder Abruf des Personendetails schreibt ins Zugriffsprotokoll. Pfeiltasten durch die Liste dürfen es nicht laden. Daneben steht zuerst nur, was die Liste schon hat; das volle Detail öffnet eine bewusste Handlung (PD1).
2. **Nachtkontrast:** Der Auftrag sagt „≥ 4,5:1 sonst“. Heute gilt nachts ≥ 5:1, 4,5 nur für Gesperrtes (F:842-850, L:293-294). Vorschlag: 5:1 behalten. Für „Dämmerung“ gibt es noch keinen Wert; steht dabei Tageslicht im Raum, gilt 7:1 (LL2).
3. **„Gefüllt = unquittiert, umrandet = quittiert“** trifft auf die Sichtung: SK wird heute umrandet angezeigt und gefüllt gewählt (F:756-765). Form darf an der Sichtung nicht nach „quittiert“ aussehen. Das ist zu entscheiden.
4. **„Ins ETB nur, was ein Mensch eingegeben oder bestätigt hat“:** Heute stehen dort auch Systemeinträge, in der Vorgabe ausgeblendet und gezählt (E:146-152, 188-190). Sie dürfen nicht still wegfallen, sie sind Teil der Spur.
5. **Zeitlinie auf jeder Einsatzseite:** Sie braucht dieselben Schranken wie die Seite: keine Personennamen (PD2), am Gerät nur die eigene Stelle (PD6), ohne Netz ein Stand (NW1). Am Handy darf sie die Handlung und die Alarme nicht aus dem Daumenbereich drängen.
6. **„Rot = handeln, Gelb = beachten“** verschiebt die heutige Bedeutung (Gelb = bald handeln, Rot = überfällig, Ausfall, Gefahr; F:1572-1573). Wird jede Aufgabe rot, ist das Alarmbudget weg (SF6).

## 1 Licht und Lesbarkeit
- **LL1 Text hält am Tag ≥ 7:1 und nachts ≥ 5:1, auch die leiseste Stufe.** [E, R] Sonne auf dem Tablet; 4,5:1 ist der Rechtsboden. L:293-294, F:842-848, Q:57
- **LL2 Die Schwelle folgt dem Umgebungslicht, nicht dem Farbschema.** [E] Eine Leiste, die auch am Tag dunkel ist, wird am Tag gelesen: 7:1. F:1603-1606, L:388-392
- **LL3 Gemessen wird auf dem Grund, auf dem der Text steht: Hover, gewählt, getönt, gesperrt.** [E, R] Sonst ist genau die gewählte Zeile schlecht lesbar. F:834-841, 851-856
- **LL4 Kanten, Zustandszeichen und Fokus halten ≥ 3:1.** [R] WCAG 1.4.11; gilt auch für die neue Unterkante, weil sie allein „bedienbar“ sagt. L:294-296, F:1582-1585
- **LL5 Kein Zustand steht nur in der Farbe; Wort, Zeichen oder Form gehört dazu.** [R, E] 1 von 12 Männern trennt Rot und Grün nicht sicher; Ausdruck in Schwarzweiß. L:283-288, F:1570-1571
- **LL6 Eine Farbe hat eine Bedeutung, kräftige Farbe steht nur für Abnormes, Rot bedient nichts.** [E] Alarm muss auffallen. Welche Farbe die Bedienung trägt, ist frei. L:289-292, F:1570-1577
- **LL7 Weder reines Weiß auf reinem Schwarz noch umgekehrt.** [E] Blendet im dunklen Fahrzeug. L:299-304
- **LL8 Helligkeit ist regelbar; bei aktiver Warnung geht sie nicht bis dunkel.** [E] Eine Warnung darf nicht weggedimmt sein. F:1592-1602, L:397-398
- **LL9 Lesbarer Text blinkt nie.** [E] Blinkender Text ist nicht lesbar. L:346-350, F:1862
- **LL10 Ein dunkles Schema ist da und wirkt beim Start ohne hellen Blitz.** [E] Regelfall ist das abgedunkelte Fahrzeug. Welches Schema Vorgabe ist, ist frei. L:64-66, F:42-44
- **LL11 Der Lagemonitor ist aus der Ferne lesbar, rollt nicht und hebt einen alten Stand hervor.** [E] Niemand bedient ihn. Heutige Maße: Zahl ≥ 72 px, Text ≥ 28 px, alt ab 2 min. G:155-159
- **LL12 Zoom ist nie gesperrt.** [R, E] Wer schlecht sieht, zieht groß. F:1057-1060

## 2 Hand und Handschuh
- **HH1 Ziele: ≥ 24 px Rechtsboden, ≥ 48 px bei Berührung, ≥ 72 px mit Handschuh (19 mm).** [R, E] L:148-153, 179-182, F:1047-1048
- **HH2 Abstand zwischen Zielen: ≥ 8 px bei Berührung, ≥ 16 px mit Handschuh.** [E] Der falsche Knopf ist der Schaden. L:152, 183-187
- **HH3 Nichts Wichtiges steht nur im Hover.** [E, R] Finger und Handschuh haben keinen. Das gilt für Unterscheidungen, Sperrgründe und Zeilenaktionen. F:909-910, 1151-1152
- **HH4 Bei Berührung sendet die Eingabetaste im mehrzeiligen Feld nie.** [E] Sie liegt neben dem Buchstaben, das ETB vergisst nichts. E:105-108, F:2011-2014
- **HH5 Handschuh wird gewählt, nie geraten; die Stufe folgt dem Gerät, nicht der Person.** [E] Springende Größen kosten Treffer. F:1064-1067
- **HH6 Am Handy geht alles einhändig: Handlung in Daumennähe, über der Bildschirmtastatur sichtbar.** [E] Die andere Hand hält Funkgerät oder Patient. L:60, F:2035-2040
- **HH7 Eine Zähltaste für Massenerfassung ist in jeder Stufe ≥ 72 px und steht unten.** [E] Gezählt wird ohne Hinsehen. F:1053-1056
- **HH8 Die Seite rollt nie quer; quer rollt nur eine Tabelle oder Karte in sich.** [R, E] Geprüft bei 1366, 1024, 390 px. Der neue Auftrag nennt 1440, 1280, 390, 1920: 1366 mitprüfen. L:83-87
- **HH9 Liegen auf der Karte mehrere Dinge unter dem Finger, wählt der Mensch.** [E] Raten verschiebt die falsche Einheit. K:59-68

## 3 Stress und Fehler
- **SF1 Umkehrbares geht sofort, mit Rückgängig, das den Zustand davor wirklich herstellt.** [E] Rückfragen, die immer kommen, liest niemand. F:1663-1670
- **SF2 Storno, Abschluss, Löschen, Alarmieren und Wiedereröffnen brauchen eine zweite Handlung; der Knopf nennt sie beim Namen.** [E] L:189-192, F:1626-1639, 1150
- **SF3 Ungewöhnliches fragt nach und sperrt nicht; gesperrt wird nur, was Daten beschädigt.** [E] Die Lage ist ungewöhnlicher als jede Regel. F:1671-1674
- **SF4 Eingaben gehen nie still verloren und werden nie still geändert.** [E] Rückfrage beim Verlassen, Text bleibt nach Ablehnung stehen, Unlesbares bleibt mit Grund. F:2050-2055, 1461-1468
- **SF5 Der Grund einer Ablehnung steht am Ort der Handlung und bleibt bis zum nächsten Versuch.** [E] Ein Toast ist weg, bevor jemand hinsieht. F:1721-1739
- **SF6 Alarme sind knapp: 1 bis 2 je 10 min, höchstens 3 Stufen, jede Warnung quittierbar, jeder Ton auch sichtbar.** [E] Alarmmüdigkeit. L:328-340, 351-352
- **SF7 Ein Alarm verdeckt weder Inhalt noch Eingabe; ein normaler Eingang ist kein Alarm.** [E] F:233-240, 1869-1874
- **SF8 Auf jeder Einsatzseite steht immer: Einsatzname, Verbindung, Übung, Alarme, Uhr.** [E] Kein ruhiger Modus blendet das aus. F:272-279
- **SF9 Jede Eingabe zeigt in ≤ 100 ms Wirkung, Antwort ≤ 2 s, über 15 s mit Fortschritt.** [E] Sonst wird doppelt gedrückt. L:353-357, 382-383
- **SF10 Laden, leer, gesperrt, ausgefallen und „ohne Netz nicht geladen“ sehen verschieden aus; unbekannt ist „—“, nie 0.** [E] „0 Vermisste“ ist eine Aussage. F:423-424
- **SF11 „Nicht beurteilt“ sieht nie aus wie Entwarnung.** [E] F:741-745
- **SF12 Keine erfundenen Daten: ohne Quelle keine Anzeige.** [E] F:338-339
- **SF13 Fällt ein Teil aus, bleiben Rahmen und Rest bedienbar.** [E] F:295-300
- **SF14 Was gefiltert oder ausgeblendet ist, wird genannt und gezählt; ein Neueinstieg beginnt ungefiltert.** [E] Ein vergessener Filter versteckt Patienten. F:967-970, 984-989, 2211-2214
- **SF15 Ein Hinweis, der eine Handlung verlangt, führt mit einem Schritt dorthin; darf die Person nicht, steht der Grund da.** [E] F:1743-1751, 1756-1759
- **SF16 Ein Sprung auf ein Objekt, das es nicht mehr gibt, sagt das.** [E] F:2155-2160

## 4 Mehrere Personen
- **MP1 Ein fremder Wert wird nie still überschrieben: die App zeigt den aktuellen Wert, wer ihn wann gesetzt hat, und fragt.** [E] Gilt auch für Ziehen und Platzieren ohne offenes Feld (Tafel, Karte). F:621-637, P:51-57, Q:68
- **MP2 Unter Zeiger, Fokus oder offenem Menü springt nichts; Neues wartet mit Zahl (CLS ≤ 0,1).** [E, R] Sonst trifft der Tipp die falsche Zeile. Ausnahme: der Alarm schiebt. F:698-708, 1860-1868, L:318-323
- **MP3 Rückgängig nimmt niemandem etwas weg, der inzwischen weitergearbeitet hat.** [E] F:1185-1188, 1667-1669
- **MP4 Man sieht, wenn jemand anderes gerade dieselbe Angabe bearbeitet.** [E] Hinweis, keine Sperre. F:2281-2283, ADR-0074
- **MP5 Wird ein Datensatz storniert, sperrt die offene Seite sofort und lässt Getipptes lesbar.** [E] F:2308-2316
- **MP6 Eine Zahl hat eine Quelle: dieselbe Größe steht nirgends mit zwei Werten.** [E] Der Stab streitet sonst über Zahlen statt über die Lage. F:435-464
- **MP7 Uhr, Alter und „jetzt“ laufen nach der Serveruhr; eine falsch gehende Geräteuhr wird genannt.** [E] O:421-425, 434-437, F:1510-1516
- **MP8 Rechte setzt der Server; die Oberfläche blendet nur aus oder begründet.** [D, E] Verstecken ist kein Schutz. G:9-14, F:1966-1970
- **MP9 Rechte gelten je Modul und können fehlen, auch das Lesen.** [D] Eine zusammengelegte Seite braucht je Teil einen gesperrten Zustand. ADR-0170, ADR-0172
- **MP10 Wechselt die Person am Gerät oder endet die Sitzung, ist die Seite blickdicht verdeckt; dieselbe Person macht danach weiter.** [D, E] A:43-52, 61-64

## 5 Netz weg
- **NW1 Das Lagebild bleibt ohne Netz bis 24 h lesbar, sichtbar als „offline“ mit Stand.** [E] O:16-20, 155-159, 187-193, F:1525-1528, Q:62
- **NW2 Erfassen geht ohne Netz: ETB, Meldung, Person samt medizinischer Einträge, Schaden, Anruf, Eintreffen, Ausgabe.** [E] O:308-328, I:19-24, ADR-0008
- **NW3 Vorgemerktes heißt „vorgemerkt“, nie „gespeichert“, steht getrennt, zählt nicht als erledigt und ist von überall erreichbar.** [E] O:399-411
- **NW4 Bestehendes ändern geht ohne Netz nicht; das steht da, bevor jemand tippt.** [E] Später überschriebe es still einen fremden Wert. „Direkt an der Sache bearbeiten“ braucht deshalb überall eine gesperrte Form mit Grund. O:331-339, ADR-0008
- **NW5 Kein Weg hängt am Internet: Schriften, Zeichen und Skripte kommen vom eigenen Server.** [E, T] Der Server muss ohne Internet laufen. F:2364-2368, ADR-0127, Q:46
- **NW6 Fällt die Karte aus, bleibt der Rest der Seite bedienbar.** [E, R] Folge für die Form „Karte“: kein Weg darf nur über die Fläche gehen (Ableitung, heute nicht überall geprüft). K:175-188
- **NW7 Führt eine andere Stelle den Einsatz, wird beantragt statt geschrieben, und das ist zu sehen.** [E] O:458-462

## 6 Beweis und ETB
- **BE1 Ein ETB-Eintrag wird nie geändert oder gelöscht, nur durch einen neuen berichtigt; der alte bleibt lesbar und als überholt erkennbar.** [R, E] `openspec/specs/etb-berichtigung/spec.md:4-7`, Q:48
- **BE2 Jeder neue Eintrag trägt Von und An.** [E] E:297-300
- **BE3 Ereigniszeit und Erfassungszeit sind zweierlei; Nachgetragenes heißt so.** [R, E] E:96-98, P:99-105
- **BE4 Die laufende Nummer ist sichtbar; Druck und Akte ordnen nach ihr.** [R] E:9-12, D:118-119
- **BE5 Ins ETB geht nie etwas aus Versehen: kein Befehlstext, keine unlesbare Zeit, keine Zeit in der Zukunft.** [E] Es lässt sich nicht mehr entfernen. E:126-145
- **BE6 Ungesendeter Text überlebt Neuladen, Tabwechsel und Sitzungsende.** [E] Er ist das Einzige, was der Server nicht wieder liefert. E:276-289
- **BE7 Die Warteschlange bleibt auch nach dem Abmelden.** [R, E] Beweissicherung. O:172-175, 231-234
- **BE8 Aufgehobenes bleibt im Verlauf stehen, mit Zeit des Aufhebens.** [R] P:105-106, 127-129
- **BE9 Am geteilten Gerät ist „bestätigt von“ eine Angabe, keine Anmeldung; Erfasser bleibt das Gerät.** [R] G:102-107
- **BE10 Ausgegebene Fassungen und Freigaben sind eingefroren.** [R] Wer nach Fassung 2 funkt, muss Fassung 2 wiederfinden. ADR-0183
- **BE11 Ein Ausdruck ist vollständig und hängt nicht an Einstellungen des Geräts.** [R] F:1482-1483, D:118-129
- **BE12 Nachrichten nach außen löst ein Mensch aus; der Versand ist belegt.** [R, E] ADR-0104
- **BE13 Maschinell formulierter Text ist als Entwurf gekennzeichnet und geht nie ungeprüft hinaus.** [R, D] ADR-0178

## 7 Patientendaten
Gesundheitsdaten nach Art. 9 DSGVO (`docs/datenschutz/dsfa-vorlage-sichtung.md`, Abschnitt 3; `docs/betrieb/endgeraete.md:116`).
- **PD1 Das Personendetail lädt nur nach bewusstem Öffnen: keine Vorschau, kein Vorladen bei Hover oder Auswahl, kein Nachladen im Hintergrund.** [D] Jeder Abruf ist eine Protokollzeile. P:265-268, 259-263, ADR-0066
- **PD2 Namen stehen nie in Adresse, Tab-Titel oder Ortspfad, die Personensuche nie in der Adresse; automatische ETB-Einträge nennen keine (belegt für die Registrierung).** [D] P:43-45, 196-198, B:104-110, F:2215-2216
- **PD3 Adressen von Personen gehen nie an einen fremden Dienst.** [D] F:1360-1362
- **PD4 Auf dem Gerät liegt ohne Netz nur eine gekürzte Fassung; Fehlendes heißt „nicht geladen“.** [D] „Leer“ wäre medizinisch falsch. O:61-74
- **PD5 Der Lagemonitor zeigt keine Personen, nur Zahlen, Einheiten und Abschnitte.** [D] Jeder im Raum liest mit. G:155-159, ADR-0057
- **PD6 Ein gekoppeltes Gerät sieht nur seine Stelle, das Gerät einer Einheit keine Personalien.** [D] G:15-21, 63-66
- **PD7 Drucken und Ausgeben von Personenlisten wird je Abruf protokolliert; Gesundheitsangaben nur auf Wunsch.** [D] D:164-166, 187-193
- **PD8 PASS-Liste und Zugriffsprotokoll sieht nur die Einsatzleitung, mit genannter Zweckbindung.** [D] P:271-287
- **PD9 Abmelden, Sitzungsende und Personenwechsel räumen das Gerät.** [D] O:169-174, 231-234
- **PD10 Nach der Frist sind Personendaten weg, und die Ansicht hält das aus.** [R, D] Folgerung: „geschwärzt“ ist ein eigener Zustand, kein leeres Feld. S:1842, 1908, Q:66-67, ADR-0189
- **PD11 Kein Zugriff über die Grenze der Organisation, auch nicht für Admins.** [D] ADR-0136, Q:63
- **PD12 Medizinische Angaben (Anlass, Kostform, Unverträglichkeit, „gegen Rat“) kommen nie ins ETB.** [D] P:106-112, 221-227, B:104-117
- **PD13 Dem Menschen, der eine Person öffnet, wird gesagt, dass der Zugriff protokolliert wird.** [D] F:916-918

## 8 Fachsprache und taktische Zeichen
- **FS1 Sichtungsfarben nach BBK: SK I rot, II gelb, III grün, IV blau, Tote schwarz, unverletzt ohne Farbe.** [E] Eingeübt; gleich in jedem Licht, nie vom Schema umgefärbt. F:756-765
- **FS2 Sichtung ist die einzige Farbe an der Person.** [E] P:131-133
- **FS3 Die Sichtung wird mit einem Griff aus sichtbaren Flächen gewählt, nicht vorbelegt.** [E] Ein Ausklappmenü kostet Zeit, ein Fokus auf SK I erzeugt falsche Rote. F:759-768
- **FS4 Taktische Zeichen nach DV 102, nicht eingefärbt, nicht umgekehrt, nicht erfunden.** [E] Die Farbe ist die Fachaussage. K:289-302, 412-420, 96-103
- **FS5 Zeiten in der Schreibweise der Einsatzkräfte (`101430okt26`), auf Wunsch deutsch; die Eingabe versteht beides.** [E] FwDV/DV 810. F:1472-1481, 1416-1419
- **FS6 Zeiten stehen in der Zone der Organisation, nie des Browsers.** [E] F:1391-1395, ADR-0012
- **FS7 Stärke immer als F/UF/M//Σ mit Summe.** [E] F:945-949
- **FS8 Ein Kürzel ist eingeführt oder auf derselben Fläche erklärt, auch auf Tippen.** [E] F:938-943, 949-953
- **FS9 Ein Begriff heißt überall gleich: „Quittieren“ ist Empfang bestätigt, Rollen und Meldungsarten haben einen Namen.** [E] F:1152, 1116-1119, 1135-1137
- **FS10 Zahlen mit Komma, Kennungen zum Vorlesen am Funk (Funkrufname, `R-012`), nie Datenbanknummern.** [E] „1.20 km“ wird als 1200 gelesen. F:1385-1388, 966-967, P:6-9
- **FS11 Wetter wird nur nach den Kriterien des DWD bewertet, eigene Marken sind keine amtliche Warnung.** [E, R] F:1915-1920
- **FS12 Ziffern sind gleich breit und unverwechselbar.** [E] Untereinander verglichen und durchgegeben. Für DINish ist 0/O und 1/l/I nicht geprüft. Heutige Regel zur Breite: F:150-151

## 9 Übung und Echtbetrieb
- **UE1 Jede Fläche, die einen Einsatz zeigt oder zur Wahl stellt, kennzeichnet eine Übung mit dem Wort „ÜBUNG“ und einer Form.** [E] Auch Gerät, Lagemonitor, Wechsler, Tab-Titel, Druck, Bild. Eine Verwechslung alarmiert echte Kräfte oder lässt sie zu Hause. F:260-271, ADR-0053
- **UE2 Entschieden wird aus der Einsatzart, nie aus dem Namen.** [E] ADR-0053
- **UE3 Beispieldaten sind markiert und stehen beim Disponieren hinter den echten.** [E] F:1588-1590

## 10 Barrierefreiheit und Tastatur
Der Boden ist BITV 2.0 / EN 301 549 / WCAG AA (L:38-42). Ob jede Trägerorganisation rechtlich gebunden ist, ist nicht geprüft.
- **BT1 Alles geht mit der Tastatur, im Führungswagen auch schnell.** [R, E] L:414-418
- **BT2 Der Fokus ist immer sichtbar und nie von klebenden Leisten verdeckt.** [R] Betrifft neu Zeitlinie und Schnellerfassung unten. L:409-410, F:227-232
- **BT3 Ein Sprunglink führt zum Inhalt; jede Seite hat eine `h1`, darunter Überschriften in Folge.** [R] F:285-292, 150-151
- **BT4 Für jedes Ziehen gibt es einen Weg ohne Ziehen.** [R, E] WCAG 2.5.7; für Tafel und Plan von Anfang an. Heutiges Menü mit Taste: F:1197-1199
- **BT5 Eingabetaste und Esc bedeuten überall dasselbe; Esc verwirft nie still Getipptes.** [E] F:2011-2017, 2050-2053, K:448-450
- **BT6 Gesperrtes ist ohne Farbe erkennbar, lesbar (≥ 4,5:1) und nennt den Grund.** [R, E] F:849-860, 909-910
- **BT7 Diagramm, Zeitlinie und Karte haben eine Aussage in Worten und sind mit der Tastatur ablesbar.** [R] F:363-367
- **BT8 Beschriftungen stehen sichtbar am Feld, Fehler werden angesagt.** [R] Ein Platzhalter ist keine Beschriftung. L:415-418, F:2032
- **BT9 Bewegung folgt der Systemeinstellung „weniger Bewegung“ und trägt nie allein die Aussage.** [R] Heute berücksichtigt in `frontend/src/index.css:402`; als Bedingung mein Zusatz (WCAG 2.3.3, AAA).

## 11 Technik, die wirklich bindet
- **TE1 Eine Oberfläche für Browser, Desktop-, iOS- und Android-Hülle; die Hüllen tragen keine Logik.** [T] ADR-0083, ADR-0068, ADR-0084
- **TE2 Keine Inline-Skripte, keine fremden Skripte, kein `eval`.** [T, D] Schriften als eigene Datei. ADR-0127, F:2364-2366
- **TE3 Die App läuft auch, wenn der Browserspeicher fehlt.** [E, T] Gehärtete Rechner. F:2356-2370
- **TE4 Wer etwas auf dem Gerät ablegt, sagt, wann es gelöscht wird.** [D] O:225-234
- **TE5 Die Karte braucht WebGL2 und darf fehlen.** [T] K:175-188
- **TE6 Gedruckt wird über den Browser; jedes Druckstück braucht eine eigene Druckansicht.** [T] Server-PDF nur für Fax und Mail. D:6-9, ADR-0110
- **TE7 Bestehende Adressen landen weiter am Ziel.** [E, T] Sie stehen in Hinweisen, Push und Lesezeichen. Neue Navigation heißt umleiten, nicht abschneiden. F:2144-2154, ADR-0161, ADR-0162
- **TE8 Eine Live-Verbindung je Tab.** [T] Keine Kachel öffnet ihren eigenen Strom. F:2276-2279
- **TE9 Quellenangaben für Karte, Wetter und Warnungen bleiben sichtbar.** [R] Lizenzpflicht. R:38, F:1934-1937
- **TE10 Ortssuche nur auf Absenden, nie beim Tippen.** [R] Nutzungsregeln von Nominatim. F:1352-1354

## Klingt wie eine Bedingung, ist keine
Links die heutige Regel, rechts der Kern, der bleibt. „—“ heißt: nichts bleibt.

| Heutige Regel | Was davon bindet |
| --- | --- |
| antd und alle Umwege um seine Token (F:784-815, ADR-0007) | — (Umbauaufwand, kein Grund für eine Form) |
| Benannte Schriftstufen, Boden 11 px, „Schrift wächst nicht mit der Dichte“ (F:77-82, L:225-229; ADR-0058 verworfen, ADR-0087 ersetzt) | LL1, LL12. Größere Schrift mit Handschuh ist erlaubt |
| Archivo, JetBrains Mono, „Mono nur für Zahlen“ (F:64-82, ADR-0094) | FS12 |
| Radius 0, vier Flächenstufen (F:45-52), Abstandsraster (F:83-96, ADR-0059, ADR-0067) | LL4 |
| „Rahmen heißt bedienbar“ (F:771-777), Bedienfarbe blau (F:1570) | Bedienbares ist ohne Farbe erkennbar (LL4, LL5) |
| Kompakt genau 30 px (F:1047); Nachtbetrieb als Vorgabe (F:42-44) | HH1; LL10 |
| Rail 90 px und Modulpanel links (F:182-199) | SF8, HH6, TE7 |
| Drawer-Verbot, feste Breiten, höchstens 3 Felder im Dialog, Feldbudget (F:566-585, 2109-2120) | SF4, MP1 |
| Sechs Kennzahlen im Band, festes Paneelraster (F:342-358, 382-426) | MP6, SF10 |
| Trennung Überblick/Lagebild (F:427-434), eine Alarmzeile als Baustein (ADR-0057) | MP6, SF15 |
| Kopf klebt, Stapel nach Rang (ADR-0054, ADR-0056) | SF8, BT2; wie, ist frei |
| Kein Schalter Tabelle/Karten (F:666-671), Filter im Spaltenkopf (F:982-985) | SF14; Vergleichen braucht stehende Köpfe und Kennung (L:411-413) |
| ETB neueste unten (E:29-34, Entscheidung des Inhabers vom 10./17.10.2026) | Reihenfolge eindeutig, Nummer sichtbar (BE4). Umdrehen: vorher fragen |
| Sichtungsflächen genau 72 × 96 px (F:765) | HH1, FS3 |
| Maus: Eingabetaste sendet den Einzeiler im ETB (E:107-110) | BT5, BE5 |
| Text erklärt nie die Bedienung, keine Absätze unter Titeln (F:904-918) | — (guter Hausstil, behalten) |
| Höchstens zwei Handlungen im Kopf, Knopfreihen, Icons8-Satz (ADR-0055, ADR-0070, F:1640-1650) | SF2 |
| Kein Stab-Modul (ADR-0015); Wächter und Schuldlisten der Tests | — (Produktentscheidung bzw. Werkzeug, keine Einsatzbedingung) |

Vorsicht umgekehrt: „Lädt nicht live“ (PD1), „vorgemerkt“ statt „gespeichert“ (NW3), „nicht geladen“ (PD4) und die Rückfrage nach fremder Änderung (MP1) wirken unmodern. Sie sind Bedingungen. Modern wird ihre Form, nicht ihr Wegfall.
