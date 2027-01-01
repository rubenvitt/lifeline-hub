---
titel: Meldungen
gruppen: [alle, fuehrung]
reihenfolge: 520
quellen: [frontend/src/meldungen/AuftragVerknuepfenModal.tsx, frontend/src/components/listenFenster.ts, frontend/src/components/ZumKopfKnopf.tsx, frontend/src/etb/EtbBacklinkBadges.tsx, frontend/src/pages/MeldungenPage.tsx, frontend/src/meldungen/MeldungFormular.tsx, frontend/src/meldungen/MeldungKarte.tsx, frontend/src/meldungen/LagerelevantModal.tsx, frontend/src/pages/einheit/EinheitUebernahme.tsx, frontend/src/components/Erfassung.tsx, frontend/src/kommunikation/phase.ts, frontend/src/kommunikation/rueckgaengig.tsx, frontend/src/einsatz/AlarmZentrale.tsx, frontend/src/alarm/useBenachrichtigungen.ts, frontend/src/alarm/meldungInhalt.ts, frontend/src/alarm/useEingangshinweis.tsx, frontend/src/pages/einstellungen/EinsatzVerhalten.tsx, src/routes/meldung.rs, crates/lifeline-einsatz/src/meldung/repo.rs, crates/lifeline-fachmodule/src/meldung/mod.rs, crates/lifeline-einsatz/src/meldung/benachrichtigung.rs, crates/lifeline-einsatz/src/benachrichtigung/text.rs, src/routes/auftrag.rs, crates/lifeline-fuehrung/src/erinnerung/benachrichtigung.rs, openspec/specs/meldungseingang/spec.md, frontend/src/meldungen/MeldungVorschlaege.tsx, frontend/src/meldungen/maschinenHerkunft.ts, frontend/src/meldungen/MaschinenHerkunftMarke.tsx, crates/lifeline-einsatz/src/meldung/vorschlag.rs, crates/lifeline-fachmodule/src/public_api/meldung_vorschlag.rs, src/routes/meldung_vorschlag.rs, frontend/src/meldungen/MeldungKorrektur.tsx, frontend/src/meldungen/meldungKorrekturKern.ts, src/routes/meldung_korrektur.rs, crates/lifeline-einsatz/src/meldung/korrektur.rs, frontend/src/meldungen/BerichtigtMarke.tsx, frontend/src/meldungen/MeldungVorschau.tsx, frontend/src/components/StammdatenFeld.tsx, frontend/src/stammdaten/vorschlagsquellen.ts, frontend/src/personen/PersonErfassungModal.tsx, frontend/src/personen/AufnahmeFelder.tsx, frontend/src/personen/VersorgtVon.tsx, frontend/src/personen/Patientenkopf.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/queryKeys.ts, frontend/src/api/queryClient.ts, frontend/src/components/SeitenAnfang.tsx, frontend/src/lebenslinie/meldungen/InDieLage.tsx, frontend/src/lebenslinie/meldungen/Weitergeben.tsx, frontend/src/lebenslinie/meldungen/MeldungAngaben.tsx, frontend/src/lebenslinie/meldungen/MeldungTeile.tsx, frontend/src/lebenslinie/meldungen/MeldungAkte.tsx, frontend/src/lebenslinie/meldungen/Daraus.tsx, frontend/src/lebenslinie/meldungen/LageAkteTeil.tsx, frontend/src/lebenslinie/meldungen/LageAendern.tsx, frontend/src/lebenslinie/meldungen/Erinnern.tsx, frontend/src/lebenslinie/meldungen/useMeldungFolgen.ts, frontend/src/lebenslinie/meldungen/VorschlagAkte.tsx, frontend/src/lebenslinie/meldungen/VorschlaegeUnten.tsx, frontend/src/lebenslinie/meldungen/useVorschlaege.ts, frontend/src/lebenslinie/meldungen/vorschlaege.ts, frontend/src/lebenslinie/meldungen/ErfassenAkte.tsx, frontend/src/lebenslinie/meldungen/Ausstehend.tsx, frontend/src/lebenslinie/liste/GehalteneZeilen.tsx, frontend/src/lebenslinie/liste/zielen.ts, frontend/src/lebenslinie/meldungen/useErfasste.ts, frontend/src/lebenslinie/meldungen/useKuerzel.ts]
---

## Überblick

Das Modul „Meldungen“ sammelt, was von außen oder aus den eigenen Einheiten an die Führung kommt:
Funksprüche, Anrufe, persönliche Meldungen. Auch was die Führung nach außen meldet, etwa eine
Lagemeldung an die übergeordnete Stelle, steht hier, mit der Richtung „Extern“. Jede Meldung hat
einen Wortlaut, einen Absender, auf Wunsch einen Empfänger und eine Empfängerfunktion, eine
Meldungsart und eine Priorität. Sie durchläuft die Stufen **Neu**, **Gesichtet**, **In Bearbeitung** und **Erledigt**.

Eine **Sofortmeldung** verlangt eine Bestätigung. Bleibt sie über die Frist hinaus unbestätigt,
schlägt die App Alarm.

Lesen dürfen alle mit Zugang zum Einsatz. Erfassen und Bearbeiten dürfen Einsatzverwaltung und
Führungspersonal, solange der Einsatz läuft. Die Mitarbeit erfasst Meldungen, nur keine
Lagemeldung, und korrigiert eigene; alles andere an der Meldung bleibt ihr verschlossen (siehe
[Rechte im Einsatz](rechte-im-einsatz.md)).

## Abläufe

### Meldungen sichten und abarbeiten

1. Im Einsatz das Modul „Meldungen“ öffnen. Oben stehen die Kennzahlen
   „Unbearbeitet“, „In Arbeit“, „Bestätigung überfällig“ und „Erledigt“. Zählen „Unbearbeitet“
   oder „Bestätigung überfällig“ etwas, öffnet ein Klick darauf die Liste mit genau diesen
   Meldungen (siehe unten, „Gefiltert“); bei 0 sind sie nur eine Zahl.

   ![Meldungen mit Kennzahlen, den Ansichten „Offen“ und „Abgeschlossen“ und offenen Meldungskarten mit „Sichten“ und „Bearbeiter zuweisen“](../bilder/meldungen/meldungen-liste.png)

2. Mit „Offen“ und „Abgeschlossen“ die Ansicht wählen, im Feld „Richtung“ „Alle Richtungen“,
   „Intern“ oder „Extern“.
3. An einer Karte die nächste Stufe wählen: „Sichten“, dann „Bearbeitung beginnen“, dann „Als
   erledigt melden“. Die Rückfrage „Meldung auf „Erledigt“ setzen?“ schließt die Meldung ab.
4. Bei Bedarf unter „Bearbeiter zuweisen“ eine Person aus dem Einsatz eintragen.

Nach einem Stufenwechsel bietet ein Hinweis sechs Sekunden lang „Rückgängig“. Die Liste ordnet
nach Priorität, dann eskalierte Meldungen zuerst, dann die neueste Ereigniszeit oben.

Unter „Abgeschlossen“ holt „Ältere laden“ die nächsten Einträge. Die Liste behält höchstens
500 Einträge; wer weiter zurückblättert, dem fallen die neuesten oben heraus. Dann führt
„Zu den neuesten springen“ über der Liste zurück zum Anfang.

### Eine Meldung erfassen

Für Einsatzverwaltung, Führungspersonal und Mitarbeit. Der Mitarbeit fehlen „Lagemeldung an
übergeordnete Stelle“ und die Meldungsart „Lagemeldung“.

1. „Meldung erfassen“ wählen, hier oder als Schnellaktion der Sprungpalette. Das Formular „Neue
   Meldung erfassen“ öffnet sich über der Liste. Gibt es noch keine Meldung, steht „Keine
   Meldungen“ mit „Erste Meldung erfassen“, das dasselbe öffnet.
2. Für eine eilige Meldung „Sofortmeldung“ wählen; das setzt Meldungsart und Priorität auf
   „Sofort“ und schaltet die Bestätigung ein. „Lagemeldung an übergeordnete Stelle“ belegt die
   Meldungsart „Lagemeldung“ und die Richtung „Extern“ vor.

   ![Formular „Neue Meldung erfassen“ als Sofortmeldung mit Wortlaut, Absender, Empfängerfunktion, Empfänger und aufgeklappten weiteren Angaben samt Bestätigungsschalter](../bilder/meldungen/meldung-erfassen.png)

3. „Inhalt / Wortlaut“ und „Absender (Funkrufname/Stelle)“ ausfüllen. Beim Tippen schlägt das
   Feld Funkrufnamen und Stellen vor, in den Gruppen „Im Einsatz“, „Stammdaten“ und „Zuletzt
   verwendet“. Der oberste passende Vorschlag ist markiert, ein genau getippter steht zuoberst;
   Enter oder Tab übernehmen ihn, die Pfeiltasten wählen einen anderen, ein Klick ebenso. Ist die
   Meldung an eine Führungsfunktion gerichtet, unter „Empfängerfunktion“ die Einsatzleitung oder
   das Sachgebiet wählen; ein leeres „Empfänger / Adressat“ füllt sich dabei mit dem Kürzel, etwa
   „S2“. Bei Bedarf „Empfänger / Adressat“ frei eintragen oder ändern.

   Ist im ETB ein Standard-Rufname gesetzt, steht die eigene Stelle schon da: bei einer Meldung
   als Empfänger, bei der Art „Lagemeldung“ als Absender. Eine gewählte Empfängerfunktion ersetzt
   die vorbelegte eigene Stelle durch ihr Kürzel; was jemand selbst eingetragen hat, bleibt.
4. Unter „Weitere Angaben“ bei Bedarf „Von Einheit / Abschnitt“ (belegt den Absender vor),
   „Meldeweg“, „Meldungsart“, „Priorität“, „Richtung“, „Zeitpunkt des Ereignisses“ und die Frist
   der Bestätigung setzen.
5. „Erfassen“ wählen. Fehlt eine Pflichtangabe, rollt das Formular zum ersten
   betroffenen Feld und setzt den Cursor hinein; über dem Knopf steht in Rot, was fehlt, etwa
   „Inhalt fehlt · Absender fehlt“.

Eine Meldung der Art „Lagemeldung“ steht ab dem Erfassen in den Lagemeldungen, auch nach außen; bei
dieser Art steht unter „Weitere Angaben“ zusätzlich „Ort (optional)“ (Kapitel
[Lagemeldungen](lagemeldungen.md)).

Absender und Empfänger dürfen frei getippt sein, etwa für eine fremde Einheit oder die Polizei vor
Ort. Passt ein Vorschlag, übernimmt der letzte Eintrag der Liste, etwa „„Polizei“ als Freitext
übernehmen“, den getippten Text; passt keiner, gilt der Text. Neben dem Feld steht dann „frei“, bei einem übernommenen Vorschlag seine Herkunft („Im
Einsatz“ oder „Stammdaten“). Neben einem freien Wert legt „In Stammdaten übernehmen“ ihn als
externe Stelle der Art „Sonstige“ an, damit er beim nächsten Mal vorgeschlagen wird; das dürfen
nur System-Admins, alle anderen sehen den Knopf gesperrt mit „nur System-Admin“. Die Art lässt
sich unter Verwaltung › Stammdaten › Externe Stellen ändern. Enter bei offener Vorschlagsliste
übernimmt nur den Wert und schließt die Liste; erst das nächste Enter erfasst die Meldung.

Für mehrere Meldungen hintereinander speichert „Speichern und nächste“ (Strg+Enter, am Mac
⌘+Enter) und leert das Formular. Mit dem Häkchen „Werte behalten“ bleiben dabei „Von Einheit /
Abschnitt“, Absender, Meldeweg, Empfängerfunktion und Empfänger stehen.

### Einen Vorschlag aus dem Maschinen-Eingang übernehmen oder verwerfen

Für alle mit Schreibrecht für Meldungen (Einsatzverwaltung und Führungspersonal). Liefert ein
Fremdsystem Text ein, etwa ein Funk-Gateway im Mesh-Netz, steht er über der Liste im Abschnitt
„Vorschläge · unverifiziert (n)“, mit Zeit, Herkunft und Wortlaut.

1. Den Vorschlag lesen. Die Herkunft nennt das System, den Absender und ob die Nachricht
   signiert ist, etwa „Mesh · Knoten „Nord-1“ (!a1b2c3d4) · nicht signiert“.
2. „Als Meldung übernehmen“ wählen. Das Formular öffnet mit Wortlaut, Absender, Zeit und Art
   „Sonstige“ vorbelegt, der Meldeweg steht auf „Funk“. Angaben prüfen und ergänzen, dann speichern.
3. Oder „Verwerfen“ wählen und „Vorschlag verwerfen“ bestätigen. Er lässt sich danach nicht mehr
   übernehmen.
4. Kommen von einem Fremdsystem zu viele, über den Zeilen „Alle n von „Name“ verwerfen“ wählen und
   „Vorschläge verwerfen“ bestätigen. Das verwirft alle offenen Vorschläge dieser Anbindung.

Wer die Meldung abbricht, lässt den Vorschlag offen. Wer nur lesen darf, sieht keine Knöpfe. Der
Abschnitt zeigt höchstens 200 Vorschläge, die ältesten zuerst; „und n weitere“ darunter nennt den
Rest.

### Eine Sofortmeldung bestätigen

Für Einsatzverwaltung und Führungspersonal:

1. Beim Eingang einer Sofortmeldung erscheint ein Alarm mit Absender und Anfang des Wortlauts,
   etwa „Sofortmeldung · Rettungsstaffel“ und darunter „Kellerabgang Mühlbachweg 34: eine schwer
   verletzte Person …“. Den ganzen Wortlaut zeigt der Zeiger über der Zeile. „Öffnen“ führt zur
   Meldung und hebt ihre Karte hervor, ebenso ein Klick auf die Meldung des Betriebssystems.
2. Die Karte der Sofortmeldung trägt „Bestätigung offen bis …“. An ihr „Bestätigen“ wählen und
   die Rückfrage „Sofortmeldung bestätigen?“ mit „Bestätigen“ beantworten.

Die Karte zeigt danach, wer wann quittiert hat. Wer bestätigt, hat die Meldung gesehen: eine
neue Meldung steht danach auf „Gesichtet“ und zählt nicht mehr unter „Unbearbeitet“. Eine
Meldung, die schon gesichtet, in Bearbeitung oder erledigt ist, behält ihre Stufe.

Kommt die Meldung nicht schnell genug vom Server, steht der Alarm ohne Inhalt da:
„Sofortmeldung eingegangen“ mit „Meldung #…“.

### Eine Meldung in die Lage übernehmen

Für Einsatzverwaltung und Führungspersonal:

1. An der Karte „In die Lage übernehmen“ wählen. Hat die Karte viele Aktionen, steht der Punkt in
   ihrem Menü.
2. Im Dialog „In die Lage übernehmen“ den „Lage-Text“ prüfen; leer bleibt der Wortlaut der
   Meldung.
3. Bei Bedarf unter „Ort (optional)“ eine Adresse oder Koordinate setzen. Ändern lässt er sich
   danach in den Lagemeldungen (Kapitel [Lagemeldungen](lagemeldungen.md)).
4. „Übernehmen“ wählen. Die App meldet „In die Lage übernommen“.

Die Meldung trägt danach „In der Lage ✓“ und erscheint in den Lagemeldungen (Kapitel
[Lagemeldungen](lagemeldungen.md)); verortet auch auf der Lagekarte. Eine Lagemeldung trägt
„In der Lage ✓“ von Anfang an und bietet „In die Lage übernehmen“ nicht an.

### Aus einer Meldung einen Auftrag erteilen

Für Einsatzverwaltung und Führungspersonal:

1. An der Karte „Auftrag erteilen“ wählen, bei vielen Aktionen im Menü der Karte.
2. Den Auftrag wie im Kapitel [Aufträge und Befehle](auftraege-befehle.md) beschrieben ausfüllen
   und erteilen.

Die Meldung geht dabei in Bearbeitung. Ist das Modul Aufträge im Einsatz nicht freigegeben, steht
der Punkt gesperrt als „Auftrag erteilen (keine Berechtigung)“ da.

Wird der Auftrag später aufgehoben, steht an der Karte „Auftrag aufgehoben“ statt des Verweises,
und „Auftrag erteilen“ ist wieder da. Ein neu erteilter oder verknüpfter Auftrag tritt an die
Stelle des alten; der aufgehobene bleibt in den Aufträgen unter „Abgeschlossen“ und im
Einsatztagebuch nachlesbar.

### Eine Meldung mit einem bestehenden Auftrag verknüpfen

Für Einsatzverwaltung und Führungspersonal:

1. An der Karte „Mit Auftrag verknüpfen …“ wählen, bei vielen Aktionen im Menü der Karte. Der Punkt
   steht dort, wo auch „Auftrag erteilen“ steht.
2. Unter „Auftrag“ den Auftrag wählen. Die Auswahl zeigt Kennung, Text und Empfänger, offene
   Aufträge zuerst; aufgehobene und solche, die schon eine Meldung haben, fehlen.
3. „Verknüpfen“ wählen.

Die Karte zeigt danach „› Auftrag“, der Auftrag nennt „Meldung #…“. Der Status der Meldung bleibt.
Hat ein anderer Arbeitsplatz den Auftrag inzwischen mit einer anderen Meldung verknüpft, steht der
Grund unter „Nicht verknüpft“ im Dialog.

Eine so verknüpfte Meldung lässt sich mit „Vom Auftrag lösen“ wieder lösen, ohne Rückfrage: ein
Hinweis bietet sechs Sekunden lang „Rückgängig“. Der Auftrag selbst bleibt. Ein aus der Meldung
erteilter Auftrag bleibt mit ihr verbunden. Ist das Modul Aufträge im Einsatz nicht freigegeben,
stehen beide Punkte gesperrt mit „(Keine Berechtigung)“ da.

### Aus einer Meldung einen Patienten anlegen

Für Einsatzverwaltung und Führungspersonal:

1. An der Karte „Patient anlegen“ wählen, bei vielen Aktionen im Menü der Karte.
2. Die Maske „Betroffene erfassen“ nennt oben „Zu Meldung #…“. Ist die Meldung verortet, steht
   ihr Punkt schon im „Fundort“; kam sie von einer Einheit, steht diese unter „Weitere Angaben“
   als „Versorgende Einheit“.
3. Sichtung und Angaben wie im Kapitel [Betroffene und Sichtung](betroffene.md) ergänzen und
   „Erfassen“ wählen. Mehrere Patienten derselben Meldung („zwei Personen gestürzt“) erfasst
   „Speichern und nächste“ nacheinander; mit „Werte behalten“ bleiben Fundort und Einheit stehen.
4. Die Karte zeigt danach je Patient seine Registriernummer, etwa „› R-012“; ein Klick öffnet die
   Person. Im Kopf der Person steht umgekehrt „aus Meldung #…“.

Ist das Modul Betroffene im Einsatz nicht freigegeben, steht der Punkt gesperrt als „Patient
anlegen (keine Berechtigung)“ da, und die Karte nennt die Registriernummer ohne Verweis. Der Bezug
auf die Meldung entsteht nur beim Anlegen und lässt sich danach nicht ändern.

### Eine Meldung korrigieren

Für Einsatzverwaltung und Führungspersonal an jeder Meldung, für die Mitarbeit nur an einer
eigenen, die weder in der Lage steht noch eine Lagemeldung ist; sie kann die Art auch nicht auf
„Lagemeldung“ setzen:

1. An der Karte „Bearbeiten“ wählen, bei vielen Aktionen im Menü der Karte. Die Karte zeigt an
   Ort und Stelle „Meldungsart“, „Priorität“, „Richtung“, „Von Einheit / Abschnitt“,
   „Empfängerfunktion“ und „Empfänger / Adressat“.
2. Die falsche Angabe berichtigen.
3. „Speichern“ wählen. Die App meldet „Meldung #… korrigiert“. „Abbrechen“ oder Escape lässt alles,
   wie es war.

Wortlaut, Absender, Meldeweg und Ereigniszeit stehen nicht im Formular: sie bleiben, wie die
Meldung einging. Lehnt der Server ab, steht der Grund an der Karte, und das Formular bleibt offen.

### Den Wortlaut einer Meldung berichtigen

Für Einsatzverwaltung und Führungspersonal, für die Mitarbeit unter denselben Bedingungen wie beim
Korrigieren:

1. Im Einsatztagebuch den Eintrag der Meldung berichtigen, wie im Kapitel
   [Einsatztagebuch](einsatztagebuch.md) beschrieben. Der Eintrag trägt den Verweis „Meldung #… ›“.
2. In den Meldungen trägt die Karte danach die Marke „berichtigt“ und daneben „→ ETB Nr. …“. Der
   Wortlaut auf der Karte bleibt der ursprüngliche.

   ![Meldungskarte der Sanitätsgruppe UHS mit der Marke „berichtigt“ und dem Sprung „→ ETB Nr. …“ neben Priorität und Stufe, darunter der ursprüngliche Wortlaut](../bilder/meldungen/meldung-berichtigt.png)

3. „→ ETB Nr. …“ öffnet die jüngste Berichtigung im Einsatztagebuch.

### Eine Meldung aus der Lage nehmen

Für Einsatzverwaltung und Führungspersonal:

1. An einer Karte mit „In der Lage ✓“ „Aus der Lage nehmen“ wählen, bei vielen Aktionen im Menü
   der Karte.
2. Die Rückfrage „Meldung #… aus der Lage nehmen?“ mit „Aus der Lage nehmen“ beantworten.

Die App meldet „Aus der Lage genommen“. Die Meldung fehlt danach in den Lagemeldungen und auf der
Lagekarte; ihr Wortlaut bleibt. Eine Meldung der Art „Lagemeldung“ bietet den Punkt nicht an.

### Mit neuer Oberfläche

In Übungen und nur, wo sie eingeschaltet ist (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Für Einsatzverwaltung und
Führungspersonal; die Mitarbeit liest hier alles und berichtigt eigene Meldungen:

1. Unter „Kommunikation“ „Meldungen“ öffnen. Oben steht, was zuerst zu tun ist. Eine Meldung wählen:
   Sie öffnet sich neben der Liste, am Handy an deren Stelle, mit ganzem Wortlaut.
2. Unten den nächsten Schritt wählen, etwa „Gelesen“, „Ich übernehme das“, „Empfang bestätigen“ oder
   „Erledigt“. „Gelesen, nächste“ führt gleich zur nächsten ungelesenen.
3. „In die Lage“ aufklappen, den Text kürzen, bei Bedarf einen „Ort“ eintragen, suchen oder auf der
   Karte wählen, dann „In die Lage übernehmen“. Angefangenes bleibt stehen, auch wenn die Meldung
   zwischendurch geschlossen wird; „Verwerfen“ leert es.
4. Unter „Weitergeben an“ die Stelle wählen, die sich kümmern soll, etwa „S4 – Versorgung“. Das gilt
   sofort.
5. „Auftrag erteilen“ führt zum Formular „Neuer Auftrag“ bei den Aufträgen, mit Absender und Text der
   Meldung. „Schließen“, am Handy „zurück“, führt von dort und aus dem erteilten Auftrag wieder zur
   Meldung. Sie steht danach unter „In Arbeit“, eine Sofortmeldung weiter unter „Zuerst“, und nennt, an
   wen er ging. Ist er ausgeführt, dort „Erledigt“ wählen. Wird er aufgehoben, steht sie wieder unter
   „Gelesen, ohne Bearbeiter“. „Patient anlegen“ und „Mit Auftrag verknüpfen“ öffnen das Fenster der
   bisherigen Oberfläche, danach steht wieder die Meldung da.
6. „Erinnern“ aufklappen und „in 15 Minuten“, „in 30 Minuten“ oder „in 60 Minuten“ wählen.
7. „Berichtigen“ aufklappen und die falsche Angabe wählen. Eine Wahl gilt sofort, ein Text mit
   „Übernehmen“. „Auf Sofort hochstufen“ fragt vorher nach, denn es löst den Sofortalarm aus.
8. Unter „Nicht geprüft“ steht, was ein Fremdsystem geschickt hat. Einen Eingang öffnen, lesen und „Als
   Meldung übernehmen“ oder „Verwerfen“ wählen. Übernommen wird er ohne Formular; falsche Angaben danach
   an der Meldung unter „Berichtigen“ ändern.
9. Von mehr als drei Eingängen stehen die ältesten drei da; „… weitere zeigen“ öffnet den Rest. Kommen von
   einem Fremdsystem zu viele, darunter „Alle … von … verwerfen“ wählen und bestätigen. Verworfen
   wird nur, was beim Fragen dastand; was danach eintrifft, bleibt stehen.
10. Zum Erfassen „Meldung erfassen“ wählen, am Handy unten. Das bekannte Formular steht neben der Liste, am
    Handy an deren Stelle. Nach „Erfassen“ steht es leer für die nächste da; „zurück“ oder „Schließen“
    führt zur Liste. Angefangenes bleibt stehen, bis die Seite verlassen wird. Zeigt der Filter die
    neue Meldung nicht, geht der Teil des Filters weg, der sie verbirgt. Lehnt der Server eine Meldung ab,
    während das Formular schon zu ist, steht das auf jeder Seite des Einsatzes, etwa „Meldung von … nicht
    erfasst“ mit dem Grund. „Öffnen“ führt zum Formular mit allen Angaben, „Verwerfen“ darin leert es.
11. Trifft etwas ein, während sich der Zeiger auf der Liste bewegt, ein Finger aufliegt oder gerollt wird,
    bleibt die Liste stehen. Unten, am quer gehaltenen Handy oben neben „Meldungen“, steht dann etwa
    „3 neue Meldungen“: Ein Druck darauf zeigt sie, sonst kommen sie gleich danach von selbst, bei ruhender
    Maus nach 10 Sekunden. Nur „Zuerst“ und was man selbst erfasst hat, steht sofort da. Die Zahlen
    stimmen immer.
12. Mit Tastatur in der Liste oder der offenen Meldung: G gelesen, L in die Lage, A Auftrag erteilen,
    E erledigt, / Suche; der Tooltip der Taste nennt ihr Kürzel. Wartet eine Meldung auf „Empfang bestätigen“, führen die Kürzel nur dorthin.

Was ohne Netz erfasst wurde, steht über der Liste unter „Nicht gesendet“, bis es gesendet ist, gleich
welcher Filter oder welche Suche gilt; es zählt noch nicht als Meldung. Unter „erledigt“ holt „Ältere laden“ die nächsten 100. Mehr als 500 behält die Liste
nicht; „Zu den neuesten“ führt an ihren Anfang zurück.

Hat unten nicht jeder Schritt Platz, steht der Rest unter „Mehr“. Unter „Daraus wurde“ steht der Auftrag
oder Patient aus der Meldung mit dem Weg dorthin, dazu „Vom Auftrag lösen“. „In der Lage“ zeigt Text und
Ort für die Lage; dort stehen auch „Text und Ort ändern“ und „Aus der Lage nehmen“ (Kapitel
[Lagemeldungen](lagemeldungen.md)). Hat jemand anderes dieselbe Angabe inzwischen geändert oder die
Meldung schon in die Lage gebracht, nennt die Seite den fremden Stand und überschreibt ihn erst mit einem
zweiten Druck. Ohne Netz sind die Schritte gesperrt; getippter Text bleibt, und „Patient anlegen“ geht
weiter.

Hat jemand anderes einen geöffneten Eingang schon übernommen, nennt die Seite die Nummer der Meldung und
öffnet sie auf Wunsch. Findet sie keine Meldung dazu, etwa weil er verworfen wurde oder nach 12 Stunden
abgelaufen ist, bleibt der Text stehen und lässt sich mit „Als neue Meldung erfassen“ doch noch aufnehmen.

### Eine unangemeldet eingetroffene Einheit übernehmen

Für Einsatzverwaltung und Führungspersonal. Bucht ein Bereitstellungsraum eine Kraft, die der Einsatz
noch nicht kannte, kommt die Meldung „… unangemeldet im BR … eingetroffen“.

1. An ihrer Karte „Übernehmen“ wählen und wie im Kapitel [Einheiten](einheiten.md) beschrieben
   bestätigen.
2. Gehört die Kraft nicht in den Einsatz, stattdessen das rote „Abweisen“ wählen und die Rückfrage
   „Einheit abweisen?“ mit „Abweisen“ bestätigen.

Nach Übernahme oder Abweisung verschwinden die Knöpfe. „Abweisen“ fehlt, wenn das Modul Fahrzeuge
im Einsatz nicht freigegeben ist. Ohne Schreibrecht steht an der Karte statt der Knöpfe der
Verweis „› …“ zur Einheit; ist das Modul Einheiten nicht freigegeben, fehlt auch er.

## Hintergrund

### Bestätigungspflicht und Frist

Eine Meldung mit Meldungsart „Sofortmeldung“ oder Priorität „Sofort“ verlangt eine Bestätigung;
der Schalter „Bestätigung erforderlich (Sofortmeldung)“ lässt sich auch von Hand setzen. Die
Frist steht im Feld daneben in Minuten. Ohne Angabe gilt die Vorgabe aus den Einstellungen des
Einsatzes unter „Verhalten & Automatik“, Feld „Bestätigungsfrist Meldungen (Minuten)“, sonst fünf
Minuten.

Mit der Sofortmeldung legt die App eine automatische Erinnerung „Sofortmeldung #… unbestätigt“
an. Eine andere Meldung mit Bestätigungspflicht nennt dort ihre Art, etwa „Lagemeldung #…
unbestätigt“, eine der Art „Sonstige“ heißt „Meldung #… unbestätigt“. Läuft die Frist ab, ohne dass jemand bestätigt, wird die Meldung eskaliert: Sie rückt
innerhalb ihrer Priorität nach oben und zählt unter „Bestätigung überfällig“, und es erscheint der
Alarm „Bestätigung ausstehend“, wie beim Eingang mit Absender und Anfang des Wortlauts. Mit
der Bestätigung schließt die Erinnerung
(Kapitel [Erinnerungen](erinnerungen.md)).

Eine eigene Erinnerung zu einer Meldung legt „Erinnerung anlegen“ an der Meldung an, im ⋮ oder im
Kontextmenü (Kapitel [Erinnerungen](erinnerungen.md)). Sie bleibt, wenn die Meldung erledigt
ist.

Die Einträge „Sofortmeldung“, „Bestätigung überfällig“ und „dringend“ der Zeile „Handlungsbedarf“
öffnen die Meldungen auf die Betroffenen eingegrenzt, ebenso die Kennzahlen „Unbearbeitet“ und
„Bestätigung überfällig“ über der Liste; ist dort eine Richtung gewählt, bleibt sie stehen. Über
der Liste steht „Gefiltert“ mit „Sofortmeldungen“, „Bestätigung überfällig“, „dringend“ oder
„unbearbeitet“; eine einzige Meldung ist hervorgehoben. „dringend“ zählt nur dringende Meldungen,
die noch niemand gesichtet hat: „Sichten“ an der Meldung nimmt sie aus der Zeile. Unter
„Bestätigung überfällig“ stehen auch erledigte Meldungen, deren Bestätigung noch fehlt, in der
Gruppe „Erledigt, Bestätigung überfällig“; sind es mehr als 100, steht „100+“ in der Überschrift,
und „Ältere laden“ holt die nächsten. Wer eingegrenzt eine Meldung erfasst, die nicht dazugehört,
sieht danach wieder alle; die Richtung bleibt. „Filter zurücksetzen“ und der Wechsel auf
„Abgeschlossen“ zeigen wieder alle.

### Wer den Alarm bekommt

Den Alarm einer neuen Sofortmeldung bekommen alle, die das Modul Meldungen sehen, außer der
Person, die die Sofortmeldung erfasst hat; bei einer nachträglich heraufgestuften Meldung außer
der Person, die sie korrigiert hat. „Bestätigung ausstehend“ bekommen alle mit dem Modul,
auch die erfassende Person. Beide kommen mit Ton und lassen sich unter „Benachrichtigungen“ nicht
abschalten (Kapitel [Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Eine gewöhnliche
Meldung löst keinen Alarm aus.

### Hinweise auf neue Meldungen

Eine neue Meldung meldet sich in drei Stufen:

| Meldung | Was geschieht | Ohne Funktion | Mit Funktion |
|---|---|---|---|
| Sofortmeldung | Alarm mit Ton (siehe oben) | wie oben | wie oben |
| dringend, Lagemeldung oder von einem gekoppelten Gerät | Eingang **„Neue Meldung“** mit dezentem Ton | alle, die Meldungen bearbeiten dürfen | Funktion und Einsatzleitung |
| normal, von Hand erfasst | ebenfalls Eingang **„Neue Meldung“** | alle, die Meldungen bearbeiten dürfen | nur die Funktion |

Jeder Eingang zählt vorn im Tab-Titel, etwa „(3) Lagekarte · …“, und am Symbol der installierten
App, in der Desktop-App unter macOS im Dock. „Funktion“ ist die Empfängerfunktion der Meldung. Meldungen bearbeiten dürfen im Einsatz
Einsatzverwaltung und Führungspersonal; Beobachter und gekoppelte Geräte bekommen den Hinweis nie,
die Person, die die Meldung erfasst hat, ebenfalls nicht. Wählt man im Formular die Meldungsart
„Lagemeldung“, steht S2 als Empfängerfunktion schon da; sie lässt sich ändern oder leeren.

Wer eine Funktion trägt, steht in der Mitgliedschaft des Einsatzes; tragen mehrere Mitglieder
sie, bekommen alle den Hinweis. Für EL gilt zuerst der Einsatzleiter der Führungsstelle, wenn er
mit einem Konto verknüpft ist. Wer das Modul „Meldungen“ nicht sehen darf, bekommt keinen Hinweis.

Wird eine Meldung, die keine Lagemeldung ist, zum ersten Mal in die Lage übernommen, bekommen S2
und die Einsatzleitung den Hinweis **„In die Lage übernommen“** mit Sprung zur Zeile der Meldung
in den Lagemeldungen.

Alle Hinweise auf Meldungen stehen gebündelt im **Eingangsband** unten, etwa „3 neue Meldungen“,
mit Absender und Anfang des Wortlauts der jüngsten zwei; andere Eingänge stehen mit darin. Es
steht nie in der Alarmzone, und sein Ton kommt höchstens alle zwei Minuten.

- **„Sichten“** an einer Meldung im Hinweis setzt sie auf „Gesichtet“. Sobald jemand eine
  Meldung sichtet, bestätigt oder weiter bearbeitet, verschwindet ihr Hinweis bei allen. Eine
  als gesehen gekennzeichnete Lagemeldung nimmt „In die Lage übernommen“ ebenso weg.
- **„Öffnen“** bzw. **„Zu Meldungen“** springt zur Meldung bzw. in die Liste. ✕ blendet den
  Hinweis nur in diesem Tab aus, ohne ihn zu quittieren: Er bleibt unter „Eingänge“ bei „Neu“,
  und andere Tabs und Geräte zeigen ihn weiter.
- Wer gerade in ein Feld schreibt, sieht den Hinweis erst, wenn er das Feld verlässt.
- Auf der Seite „Meldungen“ selbst erscheint kein Hinweis; dort stehen die neuen
  Meldungen in der Liste.
- Ohne Empfängerfunktion entscheidet nie der freie Empfänger, auch wenn dort „S2“ steht.
- Eine Sofortmeldung löst nur ihren Alarm aus, keinen zweiten Hinweis.
- Jede Meldung meldet sich einmal; eine ohne Netz erfasste Meldung, die beim Wiederverbinden noch
  einmal gesendet wird, löst keinen zweiten Hinweis aus.
- Wird die Empfängerfunktion einer Meldung korrigiert, solange sie „Neu“ ist, bekommen die Personen
  der neuen Funktion den Hinweis, bei denen der alten verschwindet er. Wer ihn schon hatte, etwa die
  Einsatzleitung, bekommt keinen zweiten, und wer korrigiert, bekommt keinen. Eine schon gesichtete
  Meldung meldet sich nach der Korrektur nicht noch einmal.
- Die Hinweise lassen sich unter „Benachrichtigungen“ als „Neue Meldung und Lagemeldung“
  abschalten; der Ton folgt der Glocke in der Kopfleiste.

Als Empfängerfunktion stehen die Einsatzleitung und die Sachgebiete zur Wahl, S7 nur, wenn die
Organisation sie eingeschaltet hat. Führungshilfspersonal und Fachberater sind keine
Empfängerfunktion einer Meldung; für sie bleibt der freie Empfänger.

### Vorschläge aus dem Maschinen-Eingang

- **Unverifiziert:** Ein Fremdsystem legt nie selbst eine Meldung an. Was es liefert, bleibt ein
  Vorschlag, bis eine Person ihn übernimmt. Erst die Übernahme schreibt die Meldung und, nach der
  Einstellung „Automatische ETB-Einträge“, den Eintrag im Einsatztagebuch; für einen Vorschlag
  allein gibt es weder ETB-Eintrag noch Sofortalarm noch Benachrichtigung.
- **Rechte:** Übernehmen und Verwerfen verlangt das Schreibrecht für Meldungen. Die Rolle
  „Mitarbeit“ darf sie nicht, obwohl sie sonst manches erfassen darf; gekoppelte Geräte sehen keine
  Vorschläge (siehe [Rechte im Einsatz](rechte-im-einsatz.md)).
- **Zähler:** Offene Vorschläge zählen im Zähler des Moduls „Meldungen“ mit, damit ein
  unverifizierter Notruf nicht untergeht.
- **Frist:** Ein offener Vorschlag verfällt nach 12 Stunden, mit dem Ende des Einsatzes, wenn
  diese Instanz den Einsatz nicht mehr führt und sobald die Freigabe seiner Anbindung endet oder
  die Anbindung widerrufen wird oder abläuft. Er verschwindet dann aus dem Abschnitt und lässt sich
  nicht mehr übernehmen. Gelöscht wird er 7 Tage nach der Übernahme, dem Verwerfen oder dem Eingang.
  Bei der Übernahme geht der Text des Vorschlags in die Meldung; der Vorschlag selbst behält ihn nicht.
- **Zwei Personen:** Übernimmt eine zweite Person einen Vorschlag, den schon jemand übernommen oder
  verworfen hat, lehnt der Server mit einem Hinweis ab; es entsteht keine zweite Meldung.
- **Herkunft bleibt sichtbar:** Eine übernommene Meldung trägt an der Karte und in den
  Lagemeldungen das Etikett „unverifiziert übernommen · Mesh · Nord-1 · nicht signiert“.
- **Freigabe:** Ein Fremdsystem reicht nur in den Einsatz ein, den die Einsatzverwaltung für seine
  Anbindung freigegeben hat (Kapitel [Anbindungen](anbindungen.md)). Ohne Freigabe oder an einer
  Instanz, die den Einsatz nur spiegelt, nimmt der Server nichts an.
- **Grenzen je Anbindung:** Eine Anbindung hält im Einsatz höchstens 200 offene Vorschläge und
  liefert in 24 Stunden höchstens 1 000 neue. Darüber nimmt der Server nichts an, bis
  Einsatzverwaltung oder Führungspersonal Vorschläge übernehmen oder verwerfen oder sie
  verfallen; das Fremdsystem bekommt eine Wartezeit genannt.

### Meldungen im Einsatztagebuch

Jede erfasste Meldung schreibt einen ETB-Eintrag mit Absender und Empfänger, eine Lagemeldung
vom Typ „Lage“, jede andere vom Typ „Meldung“, solange „Automatische ETB-Einträge“ nicht
ausgeschaltet ist (siehe [Einsatztagebuch](einsatztagebuch.md)). Der Eintrag trägt den Verweis „Meldung #12 ›“ zurück auf
die Meldung.

Umgekehrt legt ein im ETB erfasster Eintrag vom Typ „Meldung“ oder „Lage“ die Meldung selbst an,
als Art „Sonstige“ beziehungsweise „Lagemeldung“, mit „Von“ als Absender und „An“ als Empfänger.
Sie steht im Meldungseingang wie jede erfasste Meldung und bekommt keinen zweiten ETB-Eintrag. Ohne
das Häkchen „Auch in den Meldungseingang“ entsteht keine Meldung; es steht aus, wenn „Von“ und „An“
beide die eigene Stelle sind (Kapitel [Einsatztagebuch](einsatztagebuch.md)). Dasselbe gilt für
eine Chat-Nachricht, die als „Meldung“ oder „Lage“ ins ETB übernommen wird; Absender ist dann, wer
sie geschrieben hat (Kapitel [Chat](chat.md)).

Die erste Übernahme in die Lage schreibt immer den Systemeintrag „Meldung #12 in die Lage
übernommen“; eine erneute Übernahme schreibt keinen, eine Lagemeldung ebenfalls nicht. Einträge
aus der Zeit vor dieser Wortwahl lauten „… an die Lage übergeben“.

Der Wortlaut einer Meldung bleibt, wie er einging; die Korrektur über „Bearbeiten“ ändert ihn
nicht. Ist er falsch, wird im Einsatztagebuch der Eintrag der Meldung berichtigt (Ablauf „Den
Wortlaut einer Meldung berichtigen“). Die Marke „berichtigt“ der Karte steht auch in der Vorschau
der Meldung in der Sprungpalette. Auf einem gekoppelten Gerät fehlt die Marke,
weil es das Einsatztagebuch nicht zeigt.

### Was eine Korrektur bewirkt

- Jede gespeicherte Korrektur schreibt einen Systemeintrag ins Einsatztagebuch mit Verweis auf die
  Meldung, etwa „Meldung #12: Art Sonstige → Lagemeldung; in die Lage übernommen“ oder „Meldung
  #12: Priorität Normal → Dringend; Empfänger geändert“. Der Empfänger und der Lage-Text stehen
  darin ohne ihren Wert. Ein Speichern ohne Änderung schreibt nichts. Der ETB-Eintrag der Meldung
  selbst bleibt, wie er war.
- Wird die Art auf „Lagemeldung“ gesetzt, steht die Meldung ab dann in den Lagemeldungen, mit der
  Marke „Neu“. Wird die Art einer Lagemeldung geändert, bleibt sie in der Lage, bis jemand sie
  herausnimmt.
- Wird eine Meldung über „Priorität“ „Sofort“ oder über „Meldungsart“ „Sofortmeldung“ erst zur
  Sofortmeldung, steht vor dem Speichern „Speichern löst den Sofortalarm aus, wenn die Meldung noch
  keinen hatte.“ Nach dem Speichern geht der Alarm wie beim Erfassen an alle mit dem Modul
  Meldungen außer der Person, die korrigiert hat. Die Meldung verlangt ab dann eine Bestätigung,
  die Frist läuft ab dem Speichern, und die Erinnerung „Sofortmeldung #… unbestätigt“ entsteht.
  Der Systemeintrag beginnt mit „zur Sofortmeldung heraufgestuft, Sofortalarm ausgelöst“.
- Jede Meldung alarmiert höchstens einmal: wer eine Sofortmeldung herab- und wieder heraufstuft,
  löst keinen zweiten Alarm aus; der Systemeintrag nennt dann „Sofortalarm war schon ausgelöst“.
  Eine bestehende Bestätigungspflicht bleibt, auch wenn die Priorität sinkt.
- Ein nachgetragenes „Von Einheit / Abschnitt“ zählt als Rückmeldung dieser Einheit oder dieses
  Abschnitts; der Absender bleibt der Name aus dem Eingang.
- „Aus der Lage nehmen“ verwirft Lage-Text, Ort und Kenntnisnahme. Eine erneute Übernahme beginnt
  ohne sie.
- Eine andere „Empfängerfunktion“ steht im Systemeintrag mit altem und neuem Wert, etwa „Meldung
  #12: Empfängerfunktion S3 → S2“; geleert heißt sie dort „keine“. Ist die Meldung noch „Neu“,
  geht ihr Hinweis ab dann an die neue Funktion (siehe „Hinweise auf neue Meldungen“). Der
  freie Empfänger bleibt dabei, wie er ist.
- Speichern zwei Personen zugleich, gilt die zuletzt gespeicherte Korrektur; beide stehen im
  Einsatztagebuch.

### Ohne Netz

Meldungen lassen sich auch ohne Verbindung erfassen; sie gehen raus, sobald das Netz zurück ist.
Bis dahin stehen sie unter „Nicht gesendet“ über der Liste.

Vom Meldungseingang hält die App die offenen Meldungen je Richtung, die Zahlen und die erledigten
Meldungen mit überfälliger Bestätigung auf dem Gerät vor; sie bleiben auch nach einem Neuladen
oder einem Start ohne Netz lesbar. Die abgeschlossenen Meldungen und eine einzeln verlinkte
Meldung hält sie nicht vor: Bleibt die App offen, zeigt die Ansicht „Abgeschlossen“ weiter, was
zuletzt mit Netz geladen war; nach einem Neuladen oder einem Start ohne Netz steht dort statt der
Liste „Meldungen konnten nicht geladen werden“. Stufe, Bearbeiter, Bestätigung,
Korrektur und Übernahme in die Lage brauchen Netz. Die Lagemeldungen dagegen hält die App vor
(Kapitel [Lagemeldungen](lagemeldungen.md)), ebenso die letzte Rückmeldung je Einheit und
Abschnitt (siehe [Arbeiten ohne Netz](ohne-netz.md)).
