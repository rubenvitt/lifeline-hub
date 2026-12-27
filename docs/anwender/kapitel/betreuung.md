---
titel: Betreuung
gruppen: [alle, fuehrung]
reihenfolge: 330
quellen: [crates/lifeline-fachmodule/src/public_api/rechner.rs, frontend/src/pages/BetreuungPage.tsx, frontend/src/pages/BetreuungsstelleDetailPage.tsx, frontend/src/betreuung/StellenBlock.tsx, frontend/src/betreuung/UnterbringungKennzahlen.tsx, frontend/src/betreuung/unterbringungKennzahl.ts, frontend/src/betreuung/StelleBelegung.tsx, frontend/src/betreuung/StelleBetroffene.tsx, frontend/src/betreuung/StelleBedarf.tsx, frontend/src/betreuung/stelleStatus.ts, frontend/src/betreuung/BetreuungDialoge.tsx, frontend/src/betreuung/MeldeVerlauf.tsx, frontend/src/betreuung/StelleBelegungslinie.tsx, frontend/src/betreuung/betreuungText.ts, frontend/src/theme/statusFarben.ts, src/routes/betreuung.rs, crates/lifeline-fachmodule/src/betreuung/repo.rs, frontend/src/pages/UnterkunftPlanenPage.tsx, frontend/src/betreuung/StelleUnterkunft.tsx, frontend/src/betreuung/unterkunft/, crates/lifeline-fachmodule/src/unterkunft/, frontend/src/betreuung/registrierung/, crates/lifeline-fachmodule/src/betreuung/registrierung.rs, src/routes/betreuung_registrierung.rs, frontend/src/pages/RegistrierlisteDruckPage.tsx, frontend/src/components/aktionsSpalte.tsx, frontend/src/components/StornoBanner.tsx, frontend/src/components/useFeldKonflikt.tsx, frontend/src/components/instrument/KlappBand.tsx, src/routes/einsatz_person.rs, frontend/src/components/SeitenAnfang.tsx]
---

## Überblick

Das Modul „Betreuung“ führt die **Betreuungsstellen**: wie viele Personen dort untergebracht sind
und wie viel Platz noch frei ist. Eine Stelle wird entweder gezählt (Meldungen nennen nur
Zahlen) oder namentlich geführt: Dann nimmt die **Registrierung** jeden Haushalt mit Namen und
Kostform auf, und die Belegung ergibt sich daraus. Die
Räumungsbezirke und den Stand „evakuiert“ führt das Modul „Evakuierung“
([Evakuierung](evakuierung.md)).

Die Seite beantwortet auf einen Blick: Wie viele Personen sind untergebracht, wo ist noch Platz,
welche Stelle ist voll? Der Kopf zählt die Stellen, die Stellen in Betrieb und die vollen Stellen.
Darunter steht „Unterbringung in Zahlen“, darunter die Tabelle der Stellen. Jede Stelle hat eine
eigene Seite mit ihrer Belegung, ihren Angaben, dem Meldeverlauf und den namentlich dort
untergebrachten Betroffenen.

## Abläufe

### Die Unterbringung ablesen

1. Im Modulpanel „Betreuung“ öffnen.

   ![Seite „Betreuung“ mit „Unterbringung in Zahlen“ und einer Tabelle von zwei Betreuungsstellen](../bilder/betreuung/uebersicht.png)

2. Unter „Unterbringung in Zahlen“ die Summen über alle Stellen ablesen: „In Betreuung“, die
   „Kapazität“, die freien Plätze („Frei“), die „Stellen in Betrieb“ und wie viele Stellen
   „Voll/überbelegt“ sind; mit Zugriff auf „Betroffene“ auch „Davon namentlich“. Steht „Frei“ auf
   0, ist kein gemeldeter Platz mehr frei. Ein Tipp auf „Unterbringung in Zahlen“ klappt das Band
   ein; dann steht nur eine Zeile da, etwa „12 in Betreuung · 18 frei · 1 voll“, und die Tabelle
   rückt nach oben. Das Gerät merkt sich die Wahl; gedruckt wird das Band immer.
3. Ist eine Stelle voll oder überbelegt, auf „Voll/überbelegt“ tippen; steht „Frei“ auf 0, führt
   auch „Frei“ dorthin. Die Tabelle zeigt dann nur die vollen und überbelegten Stellen, darüber
   steht „Gefiltert · voll oder überbelegt“. „Filter zurücksetzen“ zeigt wieder alle Stellen. Bei
   0 vollen Stellen und bei freiem Platz führen die beiden Zahlen nirgendwohin.
4. Die Tabelle nennt je Stelle die Belegung, die freien Plätze, den Status („vorbereitet“, „in
   Betrieb“, „geschlossen“), die Kapazität, die Art und die Zeit der letzten Meldung. Die Filter
   „Status“ und „Art“ engen die Tabelle ein.
5. „Verlauf“ an einer Stelle klappt alle Meldungen dazu auf.
6. Die Bezeichnung einer Stelle oder ein Klick in ihre Zeile öffnet ihre Seite.

Gibt es noch keine Stelle, steht dort „Keine Betreuungsstellen“ mit dem Weg „Erste
Betreuungsstelle anlegen“; ohne Schreibrecht steht er gesperrt, der Grund darunter.

### Die Seite einer Betreuungsstelle

1. In der Tabelle die Stelle wählen, auf der Lagekarte „Im Fachmodul öffnen“.
2. Oben unter „Belegung in Zahlen“ belegt, Kapazität und frei ablesen, mit Zugriff auf
   „Betroffene“ auch „Davon namentlich“. Unter „Belegt“ steht „fast voll“, „voll“ oder
   „überbelegt“.

   ![Seite der Betreuungsstelle „Sporthalle Nord“ mit Belegung in Zahlen, Angaben der Stelle und Meldeverlauf](../bilder/betreuung/stelle.png)

3. Unter „Stelle“ stehen Bezeichnung, Art, Kapazität, Einsatzabschnitt, Standort, Koordinate,
   Leitung, Kontakt und Notiz, unter „Meldeverlauf“ alle Belegungsmeldungen der Stelle. Ab zwei
   Meldungen steht darüber eine Linie der Belegung über die Zeit, die Kapazität gestrichelt.
4. Unter „Betroffene hier“ stehen die Betroffenen, deren Verbleib „Notunterkunft“ auf diese
   Stelle zeigt; ein Klick öffnet die Person. Ohne Zugriff auf „Betroffene“ steht dort „Keine
   Berechtigung“.
5. Unter „Verpflegung“ steht, wie viele der Personen „in Betreuung“ in dieser Stelle
   untergebracht sind; „Zur Verpflegung“ öffnet das Modul.

### Einen Haushalt registrieren

1. Auf der Seite der Stelle unter „Registrierung“ „Registrieren“ wählen.
2. Unter „Haushalt“ einmal „Herkunft / Adresse“ und „Kontakt“ eintragen; beides gilt für jede
   Person des Haushalts.
3. Unter „Personen“ je Person „Nachname“ eintragen, dazu „Vorname“, „Geburtsdatum“,
   „Geschlecht“ und „Unverträglichkeiten“, soweit bekannt. Unter „Kostform“ ist „Normal“
   vorgewählt; „Vegetarisch“, „Vegan“, „Ohne Schwein“, „Diät“ oder „Kleinkind“ wählen, wo es zutrifft.
4. „Person hinzufügen“ für jedes weitere Mitglied wählen; der Nachname steht schon da.
   „Entfernen“ nimmt eine Zeile wieder heraus.

   ![Maske „Registrieren · Turnhalle Ost“ mit Adresse des Haushalts und zwei Personen, eine vegetarisch, eine Kleinkind](../bilder/betreuung/registrieren.png)

5. „Registrieren“ wählen. Die Maske steht danach leer für den nächsten Haushalt bereit;
   „Speichern und nächste“ hält sie offen.

Alle Personen sind danach Betroffene mit dem Verbleib „Notunterkunft“ an dieser Stelle und
stehen auch unter [Betroffene und Sichtung](betroffene.md).

### Registrierte ablesen und abmelden

1. Unter „Registrierung“ zeigt das Band „Kostformen“, wie viele der hier Registrierten welche
   Kostform haben, mit „ohne Angabe“.

   ![Paneel „Registrierung“ mit dem Band Kostformen und dem aufgeklappten Haushalt H-1 mit zwei Personen](../bilder/betreuung/registrierung.png)

2. Einen Haushalt („H-1 · Name der Bezugsperson · Zahl der Personen“) aufklappen, um seine
   Personen zu sehen; ein Klick auf die Registriernummer öffnet die Person.
3. „Person hinzufügen“ im Haushalt registriert ein weiteres Mitglied zu diesem Haushalt.
4. „Abmelden“ am Haushalt meldet alle Personen ab, die noch hier sind, „Abmelden“ an einer
   Person nur sie. Die Rückfrage nimmt ein „Ziel“ auf (etwa „zu Verwandten“); bestätigen.

Abgemeldete Personen tragen den Verbleib „entlassen“ und stehen nicht mehr in der Liste. Ihr
Status im Modul „Betroffene“ ändert sich dabei nicht; den Status „abgemeldet“ setzt nur das Modul
„Betroffene“ selbst ([Betroffene und Sichtung](betroffene.md)).

### Haushalt einer Person ändern

1. Den Haushalt aufklappen. Die Bezugsperson trägt das Wort „Bezugsperson“.
2. An der Person das Menü „⋮“ öffnen.
3. „Zur Bezugsperson machen“ wählen, um sie zur Bezugsperson ihres Haushalts zu machen.
4. Oder „Haushalt ändern …“ wählen, einen anderen Haushalt der Stelle oder „Neuer Haushalt“
   wählen und „Haushalt ändern“ bestätigen. In einem neuen Haushalt ist die Person Bezugsperson.

Personen „Ohne Haushalt“ lassen sich so einem Haushalt zuordnen. Dieselben Aktionen stehen auf der
Seite der Person neben „Haushalt H-n“, ohne Haushalt dort nur „Haushalt ändern“.

### Die Registrierliste drucken

Für Stromausfall, Schichtübergabe und Essensausgabe gibt es die Registrierliste auf Papier.

1. Im Kopf von „Registrierung“ „Registrierliste – Druckansicht“ wählen (auf schmalen Bildschirmen
   unter „Weitere“). Das geht auch ohne Schreibrecht und an
   einer geschlossenen Stelle.
2. Die Druckansicht zeigt oben die Summen je Kostform mit „ohne Angabe“ und „gesamt“, darunter
   je Haushalt („H-1 · Bezugsperson · Zahl der Personen“) die hier registrierten Personen mit
   Registriernummer, Name, Geburtsdatum oder geschätztem Alter, Kostform und einer leeren Spalte
   zum Abhaken. Personen ohne Haushalt stehen am Ende in einem eigenen Block.
3. Unverträglichkeiten kommen nur auf das Blatt, wenn „Unverträglichkeiten mitdrucken“
   eingeschaltet ist. Der Kopf des Blatts nennt dann „Gesundheitsangaben“.
4. „Drucken / als PDF“ wählen. Ein Haushalt bricht nicht über zwei Seiten.

Das Blatt ist ein Stand zum Zeitpunkt des Öffnens; was danach registriert oder abgemeldet wird,
kommt erst mit „Neu laden“ dazu. Jedes Öffnen, jedes „Neu laden“ und jedes Umschalten steht im
Zugriffsprotokoll der Betroffenen, im „Zugriffs-Audit“ jeder Person auf dem Blatt als
„Registrierliste gedruckt“. Ist niemand registriert, gibt es nichts
zu drucken.

### Bedarf einer Stelle anfordern

Was eine Stelle braucht (Feldbetten, Decken, Hygieneartikel, Personal), wird als
[Nachforderung](nachforderung.md) für diese Stelle angefordert:

1. Auf der Seite der Stelle unter „Bedarf“ „Bedarf anfordern“ wählen.
2. Das Formular „Neue Nachforderung“ öffnet sich mit „Für Betreuungsstelle …“ und der
   vorbelegten Begründung. Art, Anzahl und Bezeichnung eintragen und „Erfassen“ wählen.
3. Zurück auf der Seite der Stelle steht die Nachforderung unter „Bedarf“ mit ihrem Stand; ein
   Klick öffnet sie. „Alle Nachforderungen der Stelle“ zeigt auch die eingetroffenen und die
   abgelehnten.

Ohne Zugriff auf „Nachforderungen“ steht dort „Bedarf · Keine Berechtigung“.

### Eine Unterkunft planen

Der Rechner „Unterkunft planen“ schätzt aus dem, was bekannt ist, wie viele Personen eine Stelle
aufnehmen kann und was sie dafür braucht:

1. Auf der Seite der Stelle unter „Unterkunft“ „Unterkunft planen“ wählen.
2. Unter „Grundlage“ den Weg wählen: „Personen“ (wie viele kommen), „Räume“ (Länge und Breite je
   Raum, mit „Abzug hinzufügen“ für Bühne, Geräteraum oder Gänge), „Fläche“ (Nutzfläche in m²)
   oder „Zelte“ (Anzahl je Zelttyp). Mit „Raum hinzufügen“ kommen weitere Räume dazu.
3. Sollen Männer und Frauen getrennt schlafen, „Nach Männern und Frauen trennen“ einschalten und
   die Werte je Gruppe eintragen; bei Räumen und Zelten bekommt jeder Eintrag seine „Belegung“.
4. Rechts stehen Plätze bzw. Personen, Schlaffläche, Toiletten und Wasser, darunter die Paneele
   „Schlafen“, „Sanitär“, „Gesundheit“, „Ver- und Entsorgung“ und „Verpflegung“. Ein Wert mit
   „Annahme“ ruht auf einem Richtwert ohne belastbare Quelle.
5. „Kapazität übernehmen · … Plätze“ setzt die errechneten Plätze als Kapazität der Stelle. Beim
   Weg „Personen“ gibt es keine Plätze zu übernehmen.
6. „Nachforderungen anlegen“ öffnet die Posten des Bedarfs mit Anzahl. Vorausgewählt sind
   Feldbetten, Decken, mobile Toiletten und Waschplätze. Posten wählen, Anzahl, „Adressat“ und
   „Priorität“ anpassen und „… Nachforderungen anlegen“ wählen. Jeder Posten wird eine eigene
   [Nachforderung](nachforderung.md) für diese Stelle; sie steht danach unter „Bedarf“.
7. Der Reiter „Richtwerte“ zeigt jeden Wert, mit dem gerechnet wird, mit seiner Herkunft und
   Quelle.

### Eine Betreuungsstelle anlegen und ihre Belegung melden

1. „Betreuungsstelle anlegen“ wählen, „Bezeichnung“ und „Art“ angeben („Anlaufstelle“,
   „Betreuungsstelle“, „Betreuungsplatz“, „Notunterkunft“), dazu „Kapazität (Personen)“ und
   unter „Weitere Angaben“ „Standort“, „Leitung“, „Kontakt“ und „Notiz“. Den Standort
   mit Enter oder „Ort suchen“ suchen und einen Treffer wählen: die Stelle ist damit verortet und
   erscheint auf der Lagekarte. Ohne Treffer bleibt der Standort freier Text; eine Koordinate
   lässt sich gleich ins Feld tippen, „Auf Karte wählen“ setzt den Punkt auf einer großen Karte.
   „Anlegen“ wählen. Die Stelle steht auf „vorbereitet“.
2. Öffnet die Stelle, ihre Bezeichnung wählen und auf ihrer Seite „In Betrieb nehmen“ wählen.
3. An der Stelle in der Tabelle oder auf ihrer Seite „Belegung melden“ wählen. In der Tabelle
   steht es am rechten Rand, am Handy unter dem Namen der Stelle.
4. Unter „Belegt gesamt (Personen)“ die Gesamtzahl der Untergebrachten eintragen.

   ![Dialog „Belegung melden: Gesamtschule“ mit bisheriger Belegung, Kapazität und neuer Anzahl](../bilder/betreuung/belegung-melden.png)

5. „Melden“ wählen.

Eine Stelle ohne Koordinate lässt sich auch über „Auf Karte verorten“ im Menü auf der Lagekarte
setzen; „Zurück zu …“ führt danach auf die Seite der Stelle.

### Die Angaben einer Stelle ändern

1. Auf der Seite der Stelle am Abschnitt „Stelle“ „Bearbeiten“ wählen.
2. Die Felder ändern. Ein ungültiger Wert wird am Feld genannt, etwa eine leere Bezeichnung oder
   eine Leitung mit mehr als 200 Zeichen.
3. „Speichern“ wählen, oder „Abbrechen“, um nichts zu ändern.

Unter „Belegungsart“ steht, ob die Stelle „gezählt“ oder „namentlich geführt“ wird; das lässt
sich hier umstellen.

Der „Standort“ zeigt beim Bearbeiten den gespeicherten Punkt als Kartenausschnitt. Eine Korrektur
am Text behält den Punkt; ein neuer Treffer der Ortssuche ersetzt ihn, die gezogene Nadel
berichtigt ihn, ein geleertes Feld nimmt Standort und Koordinate weg. Wie die Ortssuche
arbeitet, steht unter [Einsatzdaten](einsatzdaten.md). Gespeichert werden nur die geänderten
Felder; eine Änderung, die jemand anderes inzwischen an einem anderen Feld gespeichert hat,
bleibt erhalten. Wer die Seite mit ungespeicherten Änderungen verlassen will, wird gefragt.

Hat jemand anderes **dasselbe** Feld seit dem Öffnen geändert, fragt die App beim Speichern
„Zwischenzeitlich geändert“ und nennt den neuen Wert: „Meine Änderung übernehmen“ speichert die
eigene Eingabe, „Verwerfen und neu laden“ übernimmt den neuen Stand, Escape lässt das Formular
offen. Die Koordinate zählt dabei als ein Feld aus Breite und Länge. Der Status („In Betrieb
nehmen“, „Schließen“) und „Kapazität übernehmen“ fragen nicht nach.

### Eine Meldung zurücknehmen

1. An der Stelle „Verlauf“ aufklappen.
2. An der falschen Meldung „Zurücknehmen“ wählen und die Rückfrage „Meldung zurücknehmen?“
   bestätigen.

Die Meldung bleibt im Verlauf stehen, gekennzeichnet als zurückgenommen; es gilt wieder die
Meldung davor. Das lässt sich nicht umkehren.

## Hintergrund

### Namentlich geführte Stellen

- An einer namentlich geführten Stelle meldet das Programm die Belegung selbst: Sie ist die Zahl
  der dort registrierten Personen. „Belegung melden“ ist dort gesperrt („Belegung kommt aus der
  Registrierung“), im Meldeverlauf steht „Herkunft Registrierung“, und diese Meldungen lassen
  sich nicht zurücknehmen.
- Jede Änderung zählt mit: Registrieren und Abmelden, aber auch ein anderer Verbleib auf der
  Seite einer Person (etwa ein Transport ins Krankenhaus), ihr Storno oder der Status
  „abgemeldet“ oder „verstorben“ (siehe „Status im Modul Betroffene“).
- Wird eine gezählte Stelle auf „namentlich geführt“ umgestellt, gilt ab dann die Zahl der
  Registrierten; zurück auf „gezählt“ bleibt die letzte Belegung stehen und wird wieder von Hand
  gemeldet.
- Schließen lässt sich eine namentlich geführte Stelle erst, wenn alle Personen abgemeldet sind.

### Status im Modul Betroffene

Wird eine registrierte Person im Modul „Betroffene“ auf „abgemeldet“ oder „verstorben“ gesetzt,
auch über einen bestätigten Vermisstenabgleich, endet ihre Registrierung im selben Zug: Sie
bekommt den Verbleib „entlassen“ bzw. „Verbleib des Leichnams“ ohne Ziel und fehlt danach in der
Registrierliste, im Band „Kostformen“ und in der Belegung. Das Einsatztagebuch hält das ohne
Namen fest. War sie Bezugsperson und ist vom Haushalt noch jemand registriert, rückt die nächste
Person nach. Wird der Status zurückgenommen, bleibt die Person abgemeldet; der Verbleib
„Notunterkunft“ an dieser Stelle auf der Seite der Person nimmt sie in ihrem Haushalt wieder auf.

### Registrierung und Kostform

- Pflicht ist nur der Nachname; die Kostform ist „Normal“, bis eine andere gewählt wird.
- Die Kostform (Normalkost, vegetarisch, vegan, ohne Schweinefleisch, Diät/allergenarm,
  Säugling/Kleinkind) und die Unverträglichkeiten lassen sich danach auf der Seite der Person
  ändern. Aus den Kostformen aller Registrierten schlägt die [Verpflegung](verpflegung.md) die
  Sonderkost eines neuen Zeitfensters vor.
- Unverträglichkeiten gelten als Gesundheitsangabe: Sie stehen nie im Einsatztagebuch und werden
  beim Schwärzen geleert. Das Lagebild hält sie ohne Netz nicht auf dem Gerät; eine ohne Netz
  vorgemerkte Registrierung trägt sie aber bis zum Senden mit.
- Ins Einsatztagebuch kommt je Registrierung, Abmeldung, neuer Bezugsperson und Haushaltswechsel
  ein Eintrag mit Stelle, Haushaltsnummer und Registriernummern, ohne Namen.
- Verlässt die Bezugsperson ihren Haushalt oder wird sie storniert, wird die nächste Person des
  Haushalts Bezugsperson, zuerst wer noch in einer Notunterkunft ist, dann nach Registriernummer.
  Beim Abmelden bleibt sie Bezugsperson.
- Ein anderer Haushalt steht nur zur Wahl, wenn jemand aus ihm an derselben Stelle registriert
  ist. Ohne Verbindung lassen sich Haushalte nicht ändern.
- Die Registrierung braucht Zugriff auf „Betroffene“; ohne ihn fehlt „Registrieren“, und statt
  der Liste steht der Grund.

### Wie gezählt wird

- Gemeldet wird immer die **Gesamtzahl**. Sie darf die Kapazität übersteigen; die Stelle ist dann
  „überbelegt“.
- Ab 90 % der Kapazität steht eine Stelle auf „fast voll“, bei genau 100 % auf „voll“. Ohne
  Kapazität zeigt sie keine freien Plätze.
- Eine Stelle ohne Meldung zählt nicht als null: sie steht auf „keine Meldung“. Hat noch keine
  Stelle gemeldet, steht auch bei „In Betreuung“ „keine Meldung“. Als „ohne Meldung“ zählen dort
  nur Stellen in Betrieb.
- „Kapazität“ und „Frei“ in „Unterbringung in Zahlen“ zählen nur Stellen, die nicht geschlossen
  sind. „Kapazität“ summiert nur Stellen mit Kapazität, die übrigen stehen als „ohne Kapazität“
  darunter. „Frei“ zählt je Stelle die freien Plätze, nie weniger als 0: eine überbelegte Stelle
  nimmt einer anderen keinen Platz weg. Eine Stelle mit Kapazität, aber ohne Meldung zählt nicht
  in „Frei“; sie steht als „ohne Meldung“ darunter.
- Ein Zeitpunkt in der Zukunft wird abgelehnt. Eine Meldung mit einem älteren Zeitpunkt als die
  aktuelle wird als nachgetragen geführt („nachgetragen um …“), die aktuelle bleibt stehen.
- „davon namentlich“ an einer Stelle zählt die Betroffenen, deren Verbleib „Notunterkunft“ auf
  diese Stelle zeigt ([Betroffene und Sichtung](betroffene.md)). An einer gezählten Stelle ist
  die Zahl ein Hinweis und kein Teil der Belegung; an einer namentlich geführten ist sie die
  Belegung.

### Schließen und Stornieren

Eine Stelle wird auf ihrer Seite mit „Schließen“ geschlossen. Ist sie leer, bietet der Hinweis
danach einige Sekunden lang „Rückgängig“, das sie wieder in Betrieb setzt. Ist sie noch belegt,
verlangt der Dialog zuerst die Leermeldung („Alle haben die Stelle verlassen — Belegung 0
melden“); dann gibt es kein Rückgängig, weil die Meldung 0 stehen bleibt. An einer
geschlossenen Stelle lassen sich keine Belegungen melden und keine Meldungen zurücknehmen; „Wieder
öffnen“ setzt sie zurück in Betrieb.

„Stornieren“ steht im Menü der Stelle, in der Tabelle wie auf ihrer Seite. Es ist nur für
Fehlanlagen gedacht und nicht umkehrbar. Der Dialog bietet stattdessen das Schließen an. Der
Nachweis im Einsatztagebuch bleibt. Nachforderungen für eine stornierte Stelle bleiben bestehen, verweisen aber auf
keine Stelle mehr. Wer die Seite der Stelle gerade offen hat, behält ihren letzten Stand mit dem
Hinweis „Storniert von … um …“ und ohne Knöpfe zum Ändern; wer sie später aufruft, findet sie
nicht mehr.

### Einsatztagebuch

Jede Anlage, jede Belegungsmeldung und jeder Statuswechsel einer Stelle steht im
Einsatztagebuch, eine Rücknahme als Berichtigung. Eine geänderte Leitung oder ein geänderter
Kontakt steht dort nur als „weitere Angaben“, ohne Namen und Nummer. Beim Schwärzen des Einsatzes
werden Leitung und Kontakt geleert.

### Unterkunftsrechner

Gerechnet wird im Browser, also auch ohne Netz. Die Eingaben gehören nur der Seite; verlassen ist
die Rechnung weg. Belegung, „in Betreuung“ und Verpflegungsbedarf ändert der Rechner nicht, nur
„Kapazität übernehmen“ ändert die Stelle, und „Nachforderungen anlegen“ legt Nachforderungen an.
Beides geht nur mit Netz, mit dem Recht zum Schreiben im Einsatz und, für Nachforderungen, mit
Zugriff auf das Modul „Nachforderungen“. Scheitert ein Posten, bleibt der Dialog offen: angelegte
Posten stehen als „angelegt“, der gescheiterte bleibt mit seinem Grund angehakt.

Bedarf wird aufgerundet, Plätze werden abgerundet, je Raum und je Zelt einzeln. Bei getrennter
Unterbringung zählt jede Gruppe für sich: Toiletten je Gruppe, Urinale nur für Männer. Ohne
Trennung rechnet der Rechner für die Urinale mit einem Männeranteil (Richtwert, Vorgabe 50 %).
Ab 201 Personen kommt eine Isolierstation dazu, ab 301 Personen eine zweite Ausgabestelle.

Die Richtwerte bringt das Programm mit („Vorgabe“). Die Organisation kann jeden Wert in
[Stammdaten](stammdaten.md) unter „Unterkunft“ ändern, ein Einsatz noch einmal in seinen
[Einstellungen](einsatz-einstellungen.md) unter „Unterkunft“. Es gilt der Wert des Einsatzes vor
dem der Organisation vor der Vorgabe; die Vorgabe bleibt in jeder Zeile sichtbar. Ohne geladene
Werte des Einsatzes rechnet die Seite mit den Vorgaben und zeigt „Basiswerte“ im Kopf.

Ein Fremdsystem mit dem Recht „Rechner nutzen“ ([Anbindungen](anbindungen.md)) rechnet nach
denselben Regeln, aber auf dem Server: mit den Werten der Organisation und, wenn es welche
mitschickt, eigenen Werten für diese eine Rechnung. Die Werte eines Einsatzes gelten dort nur für
den Einsatz, den die Einsatzverwaltung für das Fremdsystem freigegeben hat, und nur, wenn es nach
ihnen fragt. Was es rechnet, steht in keinem Einsatz.

### Verpflegung

Die Belegung der Betreuungsstellen ergibt die Zahl „in Betreuung“, mit der das Modul
„Verpflegung“ den Bedarf der Betreuten rechnet ([Verpflegung](verpflegung.md)). Unterkünfte für
Einsatzkräfte gehören deshalb nicht als Betreuungsstelle hierher.

### Rechte

Anlegen und melden dürfen Einsatzverwaltung und Führungspersonal eines laufenden Einsatzes
([Rechte im Einsatz](rechte-im-einsatz.md)); ohne dieses Recht steht ein Hinweis über der Seite,
und die Knöpfe sind gesperrt. „Betreuung“ und „Evakuierung“ sind getrennte Module mit eigenen
Einstellungen ([Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)). Die Bedienung am gekoppelten Gerät einer Betreuungsstelle beschreibt
[Betreuungsstelle am Gerät](geraet-betreuungsstelle.md).

### Ohne Netz

Die Betreuung bleibt ohne Netz lesbar. Belegungsmeldungen, Registrierungen und Abmeldungen
lassen sich vormerken; ein vorgemerkter Haushalt steht als „vorgemerkt“ in der Liste und zählt
noch nicht im Band „Kostformen“. Vormerkungen tragen den
Zeitpunkt der Erfassung und gehen hinaus, sobald Netz da ist. Anlegen und Status gehen nur mit Netz.
Mehr in [Arbeiten ohne Netz](ohne-netz.md).

## Grundlagen und Quellen

Die Vorgaben des Unterkunftsrechners stützen sich auf:

- **DRK-Landesverband Rheinland-Pfalz**, Taschenkarte Betreuungsdienst 2024 und Unterlagen der
  Fachdienstausbildung Betreuungsdienst 2025.
- **Österreichisches Rotes Kreuz**, Notunterkünfte – Informationen und Checklisten 2018
  (Mindeststandards: Bett und Decken je Person, Toiletten, Urinale, Waschplätze, Duschen,
  Sitzplätze).
- **Sphere Handbook** 2018 und UNHCR 2016 (Wasser, Trinkwasser, Abfall, Sanitär).
- **THW**, Taschenkarten Logistikdaten und Flächenbedarf Zelt, sowie Herstellerdatenblätter der
  SG-Zelte.
- **VwV Unterbringung Sachsen** 2015 und Mindestbedingungen Brandenburg 2016 (Duschen).

Wo keine Quelle gefunden wurde, steht der Wert als „Annahme“ im Reiter „Richtwerte“.
