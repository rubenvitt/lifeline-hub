---
titel: Betroffene und Sichtung
gruppen: [alle, fuehrung]
reihenfolge: 300
quellen: [frontend/src/anzeige/vorBeginnGrund.ts, frontend/src/personen/usePersonenSicht.ts, frontend/src/pages/PersonenPage.tsx, frontend/src/personen/VerbleibText.tsx, frontend/src/components/Datensicht.tsx, frontend/src/components/listenGedaechtnis.ts, frontend/src/pages/PersonenDetailPage.tsx, frontend/src/personen/Personendaten.tsx, frontend/src/components/offeneBearbeitung.tsx, frontend/src/anzeige/kalenderdatum.ts, frontend/src/pages/lagekarte/verortungsauftrag.ts, frontend/src/personen/PersonErfassungModal.tsx, frontend/src/personen/AufnahmeFelder.tsx, frontend/src/personen/BetroffeneZeile.tsx, frontend/src/personen/personBefehl.ts, frontend/src/personen/BetroffenenSeitenleiste.tsx, frontend/src/personen/personenBilanz.ts, frontend/src/personen/personenSpalten.tsx, frontend/src/personen/ZeilenSichtung.tsx, frontend/src/personen/personenFilter.ts, frontend/src/personen/BetroffeneKarte.tsx, frontend/src/personen/SichtungDialog.tsx, frontend/src/personen/SichtungsWahl.tsx, frontend/src/personen/Patientenkopf.tsx, frontend/src/personen/PatientenkopfPaneele.tsx, frontend/src/personen/PatKennzeichen.tsx, frontend/src/personen/ohneAngabe.tsx, frontend/src/personen/koerperschema/Koerperschema.tsx, frontend/src/personen/PersonVerlauf.tsx, frontend/src/personen/personEintragSpeichern.ts, frontend/src/pages/PersonDruckPage.tsx, frontend/src/personen/PersonBezuege.tsx, frontend/src/personen/ZuweisungsDialoge.tsx, frontend/src/personen/uhsAufnahmeKern.ts, frontend/src/personen/useUhsAustragen.ts, frontend/src/personen/VerbleibErfassung.tsx, frontend/src/personen/RettungsmittelFeld.tsx, frontend/src/personen/UebergabeQuittieren.tsx, frontend/src/personen/Sichtungsboard.tsx, frontend/src/personen/AbgleichVorschlagModal.tsx, frontend/src/personen/personMeta.ts, frontend/src/offline/lagebildKuerzung.ts, src/routes/einsatz_person.rs, crates/lifeline-fuehrung/src/person/mod.rs, crates/lifeline-fuehrung/src/person/abgleich_repo.rs, crates/lifeline-einsatz/src/person/audit_repo.rs, crates/lifeline-einsatz/src/person/sichtung_repo.rs, src/routes/person_transport.rs, crates/lifeline-einsatz/src/person/transport_repo.rs, frontend/src/personen/pzc.ts, frontend/src/personen/PzcAnzeige.tsx, frontend/src/personen/PersonDruckBlatt.tsx, src/routes/person_massnahme.rs, src/routes/person_verletzung.rs, frontend/src/personen/AnlassWahl.tsx, frontend/src/personen/LeichterFallModal.tsx, frontend/src/personen/FlaechenWahl.tsx, src/routes/person_anlass.rs, crates/lifeline-einsatz/src/person/anlass_repo.rs, frontend/src/personen/VersorgtVon.tsx, frontend/src/anzeige/Ortsfeld.tsx, crates/lifeline-einsatz/src/person/repo.rs, frontend/src/components/StornoBanner.tsx, frontend/src/components/useFeldKonflikt.tsx, frontend/src/components/FilterKnopf.tsx, frontend/src/personen/ListenzugriffeDrawer.tsx, frontend/src/personen/zugriffArt.ts, frontend/src/components/EinsatzSeite.tsx, crates/lifeline-einsatz/src/benachrichtigung/aufloesung.rs, crates/lifeline-einsatz/src/einsatz/schwaerzung_registry.rs, crates/lifeline-fuehrung/src/betreuung/registrierung.rs, crates/lifeline-fuehrung/src/helfer/sichtung.rs, frontend/src/stammdaten/vorschlagsquellen.ts, crates/lifeline-fachmodule/src/externe_stelle/repo.rs, frontend/src/personen/AnmeldeAnsicht.tsx, frontend/src/personen/anmeldeliste.ts, frontend/src/pages/AnmeldelisteDruckPage.tsx, frontend/src/personen/verbleibErfassungKern.ts, frontend/src/components/SeitenAnfang.tsx, frontend/src/lebenslinie/betroffene/BetroffeneSeite.tsx, frontend/src/lebenslinie/betroffene/Sichtungsleiste.tsx, frontend/src/lebenslinie/betroffene/fragen.ts, frontend/src/lebenslinie/betroffene/gruppen.ts, frontend/src/lebenslinie/betroffene/zeilenText.ts, frontend/src/lebenslinie/betroffene/PersonZeile.tsx, frontend/src/lebenslinie/betroffene/Seitenblick.tsx, frontend/src/lebenslinie/betroffene/Sichten.tsx, frontend/src/lebenslinie/betroffene/SichtungFlaechen.tsx, frontend/src/lebenslinie/betroffene/BlickAngabe.tsx, frontend/src/lebenslinie/betroffene/BlickVerbleib.tsx, frontend/src/lebenslinie/betroffene/BlickHilfsstelle.tsx, frontend/src/lebenslinie/betroffene/BlickAbgleich.tsx, frontend/src/lebenslinie/betroffene/blickHandlung.ts, frontend/src/lebenslinie/betroffene/usePersonSchritte.ts, frontend/src/lebenslinie/betroffene/Vorgemerkte.tsx, frontend/src/lebenslinie/betroffene/PersonErfassen.tsx, frontend/src/lebenslinie/betroffene/useBetroffeneAdresse.ts, frontend/src/personen/betroffeneWeiche.ts]
---

## Überblick

Das Modul „Betroffene“ führt jede Person, um die sich der Einsatz kümmert: Verletzte, Unverletzte,
Verstorbene und Vermisste. Jede Person bekommt eine Registriernummer (R-001, R-002 …), eine
Sichtungskategorie und, sobald sie die Einsatzstelle verlässt, einen Verbleib. Für Patienten führt
das Modul dazu den Transport, die Maßnahmen, die Verletzungen am Körperschema, die Nummer der
Patientenanhängetasche (PAT-Nummer) und eine Kontamination. Pflichtfelder gibt
es nicht; Name und Alter dürfen fehlen.

Die Liste zeigt neben den Personen das Sichtungsbild, den Verbleib und die offenen Felder.
Abgeschlossene Patienten (übergeben, vor Ort entlassen, in einer Notunterkunft oder mit Verbleib
des Leichnams) stehen nur auf Wunsch darin. Im Modulpanel führen „Patienten“ direkt ins
Sichtungsraster und „Vermisste“ in die Liste der Vermissten.

## Abläufe

### Die erste Person erfassen

1. Im Modulpanel „Betroffene“ öffnen. Solange noch keine Person erfasst ist, steht in der Ansicht
   „Zeilen“ statt der Liste „Noch keine Person erfasst“ mit zwei Wegen.
2. Einen Weg wählen:
   - **„Betroffene Person erfassen“** öffnet die Maske „Betroffene erfassen“ (Ablauf „Eine
     Person mit der Maske erfassen“).
   - **„Vermisste Person melden“** öffnet die Maske „Vermisst melden“.
3. Ohne Schreibrecht stehen beide Wege gesperrt, der Grund darunter.

### Die Lage der Betroffenen ablesen

1. Im Modulpanel „Betroffene“ öffnen. Unter „Alle“ und „Betroffen“ zeigt die Liste je Person
   Registriernummer, Name, Sichtung, „Zustand / Verdacht“, Verbleib und Zeit; unter „Erfasst“,
   „Vermisst“ und „Verstorben“ steht statt Zustand und Verbleib der Fundort, wo er zählt. Ein
   Status außer „betroffen“ steht als Marke am Namen („erfasst“, „vermisst“, „verstorben“), eine
   kontaminierte Person trägt dort „kontaminiert“. Fehlt der Verbleib, steht in seiner Spalte
   „offen“ und unter dem Namen „Verbleib offen“. Ein langer Zustand endet mit „…“, ganz steht er
   auf der Seite der Person. Ein Klick auf die Zeile öffnet die Person.

   ![Liste der Betroffenen mit Statusfilter, Suche und der Seitenleiste mit Sichtungsbild, Verbleib und offenen Feldern](../bilder/betroffene/liste.png)

2. Rechts zählt das „Sichtungsbild“ die Personen in Versorgung je Sichtungskategorie, „Verbleib“
   zählt alle angetroffenen Personen je Verbleib („Unterwegs“, „Transport“, „Notunterkunft“ …)
   und Unfallhilfsstelle, „Offene Felder“ nennt, wem Verbleib oder Fundort fehlt. Sobald eine
   Person eine versorgende Einheit hat, zählt „Versorgt von“ die Patienten je Einheit, etwa
   „Streife 2 · Bühne 3“.
3. Mit „Nur Lücken zeigen“ bleiben nur die Personen mit offenen Feldern in der Liste.
4. Über die Leiste oben wechselt die Ansicht zwischen „Zeilen“, „Sichtungsraster“, „Karte“
   (Fundorte mit Koordinate) und „Anmeldung“ (Patienten, die auf den Transport warten).
5. Der Statusfilter („Alle“, „Erfasst“, „Vermisst“, „Betroffen“, „Verstorben“, je mit der Zahl
   der Personen) und die Suche nach R-Nr., PAT-Nr., Name oder Fundort engen die Liste ein; in den
   Zeilen stehen beide mit „Spalten“ in einer Zeile über der Tabelle. „Spalten“ blendet weitere
   Spalten ein, etwa „Status“, „Fundort“, „Transport“ oder „Abschnitt“; die Wahl gilt je
   Statusfilter und bleibt stehen. Auf dem Handy stehen Ansicht, Statusfilter,
   „Abgeschlossene zeigen“ und „Sortieren“ hinter dem Knopf „Filter“ im Kopf der Seite; er nennt
   die Zahl gewählter Filter, etwa „Filter (1)“. Feiner geht es im Kopf der Spalten
   „Sichtung“, „Status“, „Verbleib“ und „Abschnitt“: das Trichterzeichen öffnet die Werte zum
   Ankreuzen, etwa „SK I“ oder „Offen“, „OK“ übernimmt sie. Ein Klick auf einen Spaltenkopf
   sortiert nach dieser Spalte, die Sichtung in der Folge SK I bis unverletzt, ein zweiter kehrt
   die Folge um. Ist die Liste eingeschränkt, steht darüber „Gefiltert“ mit der Zahl der Treffer
   und je Wert ein Knopf, etwa „Sichtung: SK I“, der genau diesen Filter entfernt; „Filter
   zurücksetzen“ leert Suche und Filter. Der Abschnitt ist der der Unfallhilfsstelle, in der die
   Person gerade ist.
6. „Abgeschlossene zeigen“ neben den Sichtungszahlen nimmt die abgeschlossenen Patienten wieder in
   Zeilen, Sichtungsraster und Karte auf; die Zahl dahinter sagt, wie viele es sind. Ohne
   abgeschlossene Patienten steht der Schalter nicht da.

### Das Sichtungsraster ablesen

1. In der Leiste oben „Sichtungsraster“ wählen. Je Kategorie steht eine Bahn, von SK I bis „ohne
   Sichtung“: links das Kürzel mit Wort und Zahl, rechts je Person eine Karte mit Kennung, Name,
   Alter, „Zustand / Verdacht“, Zeit seit der Sichtung, Aufenthalt und Transportpriorität; die
   älteste Sichtung steht vorn. Eine leere Kategorie bleibt als schmale Zeile stehen. Am Handy
   steht das Kürzel über den Karten.

   ![Sichtungsraster mit einer Bahn je Kategorie, links Kürzel und Zahl, rechts die Karten der Personen](../bilder/betroffene/raster.png)

2. Ein Tipp auf Kennung oder Name öffnet die Person, ein Tipp auf die Sichtung rechts oben öffnet
   die Sichtungswahl.

### Eine Person mit der Maske erfassen

1. „Betroffene erfassen“ wählen.
2. Unter „Sichtungskategorie“ die Fläche der Kategorie antippen, dazu „Geschlecht“, „Geschätztes
   Alter (Jahre)“ und „Fundort“, soweit bekannt. Ein zweiter Tipp auf die gewählte Fläche nimmt
   die Wahl zurück; die Person wird dann ohne Sichtung erfasst. Im „Fundort“ mit Enter oder „Ort
   suchen“ suchen und einen Treffer wählen, eine Koordinate eintippen (etwa „52.2691/9.1342“) oder
   den Punkt über „Auf Karte wählen“ setzen; am Handy übernimmt „Eigene Position“ den Standort
   des Geräts als Punkt. Dann ist der Fundort gleich verortet, der Kartenausschnitt unter dem Feld
   zeigt ihn. Enter im Fundort erfasst die Person nicht. Ohne
   Treffer bleibt der Fundort freier Text.

   ![Maske „Betroffene erfassen“ mit gewählter Sichtungskategorie SK II, Geschlecht, Alter und Fundort](../bilder/betroffene/erfassen.png)

3. Name, Vorname, Zustand, „Anlass“, Notiz und „Versorgende Einheit“ stehen unter „Weitere Angaben“.
4. „Erfassen“ wählen. Die Quittung nennt die neue Registriernummer („Erfasst als R-…“).

Kommen mehrere Personen nacheinander, speichert „Speichern und nächste“ (Strg + Enter) und hält
die Maske offen. Mit „Werte behalten“ bleibt der Fundort für die nächste Person stehen; die
Sichtung wird nie übernommen.

### Einen leichten Fall in einem Schritt erfassen

Für kleine Hilfeleistungen, die vor Ort enden (Pflaster, Kühlpack, Gespräch):

1. „Versorgt und entlassen“ wählen. Er steht im Menü „Weitere Aktionen zu den Betroffenen“ (drei
   Punkte) im Kopf der Seite, neben Druckansicht, CSV-Export, PASS-Liste und Listenzugriffen.
2. Unter „Anlass“ die Fläche antippen, etwa „Hitze / Kälte“. Der Anlass ist Pflicht.
3. Unter „Maßnahmen“ bis zu drei Flächen antippen, etwa „Kühlung“ oder „Wundversorgung“; ein
   zweiter Tipp nimmt eine Maßnahme zurück.
4. „Versorgt von“ nennt die Unfallhilfsstelle oder Einheit, die geholfen hat. Sie füllt den
   „Fundort“ vor: bei einer Unfallhilfsstelle ihre Bezeichnung, bei einer Einheit ihr Abschnitt.
   Die Wahl bleibt für den nächsten Fall stehen. Name und Alter sind freiwillig.
5. „Entlassen“ wählen. Die Quittung nennt die Registriernummer („Entlassen als R-…“).

Die Person steht danach mit Status „betroffen“, ohne Sichtung, mit den Maßnahmen und dem Verbleib
„entlassen“ in der Liste und zählt in Bilanz und Lagebericht wie jeder andere Kontakt. War eine
Unfallhilfsstelle gewählt, ist die Person dort zur Erfassungszeit aufgenommen und wieder
ausgetreten. Ohne Netz wird der Fall vorgemerkt und geht mit seiner Erfassungszeit hinaus.

### Eine Person mit der Kurzeingabe erfassen

Die Kurzeingabe ist der schnelle Weg am Arbeitsplatz mit Tastatur: Sie steht als erste Zeile im
Rahmen der Liste, im Sichtungsraster und in der Karte darüber, mit der Hand „Maus“ ab
Tablet-Breite. Am Handy und mit den Händen „Finger“ und „Handschuh“ gibt es nur die Maske.

1. In das Feld „Kurzeingabe Person“ (Zeile „/person“) schreiben, etwa
   „Kowalski, Anna w 34 sk3 @Turnhalle“.

   ![Kurzeingabe mit erkanntem Namen, Geschlecht, Alter, Sichtung SK III und Unfallhilfsstelle](../bilder/betroffene/kurzeingabe.png)

2. Unter dem Feld steht, was erkannt wurde („erkannt: …“). Der Name ist nur die erste
   zusammenhängende Gruppe freier Wörter; jedes weitere Wort, das kein Kürzel ist, steht dort
   wellig unterstrichen mit „?“ (etwa „verwirrt ?“ in „Mann ca 40 rot verwirrt“). Ein so
   markiertes Wort hält das Speichern auf wie jede andere Unstimmigkeit (ein unbekanntes Kürzel,
   eine doppelte Angabe): Enter nennt sie unter „Nicht erfasst: …“ (etwa „„verwirrt“ nicht
   verstanden“), legt nichts an und lässt den Text im Feld stehen. Erst ohne Markierung wird
   gespeichert.
3. Enter speichert. Das Feld leert sich, rechts steht „Zuletzt: …“ mit der Registriernummer, und
   die Person steht gleich in der Liste. Enter auf dem leeren Feld sagt „Noch nichts
   eingegeben“. Escape leert das Feld, ohne zu speichern.
4. Wird es mehr als eine Zeile, öffnet „Maske“ neben „Erfassen“ die Maske „Betroffene erfassen“
   mit dem, was schon erkannt ist (Name, Geschlecht, Alter, Sichtung, Anlass, Koordinate), mit
   „>verm“ die Maske „Vermisst melden“.

Die Kürzel stehen, solange das leere Feld den Fokus hat, als Tafel unter der Zeile: „Nachname, Vorname“; „m“, „w“ oder „d“ mit dem Alter (geschätzt als „~50“
oder „ca 50“); die Sichtung als Farbe „rot“, „gelb“, „grün“, „blau“ (SK I bis SK IV) oder als
„sk1“ bis „sk4“, dazu „skt“ für tot und „sku“ für unverletzt. Eine Farbe direkt am Komma gehört
zum Namen („Grün, Anna“); „schwarz“ und „weiß“ sind keine Sichtung, weil sie häufige Nachnamen
sind; „#Breite/Länge“ für die Koordinate des
Fundorts; „@Name“ für die Unfallhilfsstelle, in die die Person aufgenommen wird; „!“ mit einem
Kürzel für den Anlass der Hilfeleistung: „!verl“, „!intern“, „!neuro“, „!intox“, „!hitze“ (auch
„!kaelte“), „!allergie“ (auch „!stich“), „!psych“ und „!sonst“.

Für einen leichten Fall kommen Maßnahmen mit „+“ dazu, etwa „+kuehl“, „+wunde“, „+lager“, „+betr“
(Betreuung / Gespräch), „+waerme“ oder „+o2“, und „>entl“ für „versorgt und entlassen“. So legt
„!hitze +kuehl >entl“ die Person wie der Dialog „Versorgt und entlassen“ an. Zu „>entl“ gehört ein
Anlass.

„>verm“ (auch „>vermisst“) meldet die Person als vermisst, wie „Vermisst melden“: „Kowalski, Anna
w 34 >verm“ legt sie mit dem Status „vermisst“ an, mit demselben Alarm „Vermisstenmeldung“. Dazu
passen Name, Geschlecht, Alter und „#Breite/Länge“ für den letzten bekannten Ort. Eine Sichtung,
ein Anlass, Maßnahmen, „>entl“ und „@“ gehören zu einer angetroffenen Person; mit „>verm“ nennt
die Zeile sie unter „Nicht erfasst: …“ („„sk3“ geht nicht mit vermisst“) und legt nichts an.
„>verm“ allein reicht nicht: Wie in der Maske braucht die Meldung mindestens eine Angabe zur
Person. „vermisst seit“ gilt ab der Meldung, „Melder / Kontakt“ steht danach in den
Personendaten. Mit „>verm“ öffnet „Maske“ die Maske „Vermisst melden“.

### In der Liste nachsichten und Lücken schließen

1. In der Liste auf die Sichtung der Person tippen; bei einer ungesichteten Person steht dort
   „Sichten“. Die Sichtungswahl öffnet sich über der Zeile.
2. Die Fläche der Kategorie antippen und „Übernehmen“ wählen. Die Zeile zeigt die neue Kategorie,
   die Liste bleibt offen. „Abbrechen“ schließt die Wahl, ohne zu speichern.
3. Fehlt einer Person der Verbleib, steht in ihrer Spalte „Verbleib“ der Knopf „offen“. Ihn
   wählen, „Art“ und „Ziel“ angeben (beim Transport das „Rettungsmittel“) und „Erfassen“ wählen.
   Ebenso öffnet „+ Zustand / Verdacht“ in einer leeren Zustandszelle das Feld dafür.
4. Das Menü am Ende der Zeile (am Handy in der Karte der Person) bietet „Sichten“, „Verbleib
   erfassen“ und „Auf Lagekarte verorten“, bei einem Patienten im Eigentransport zusätzlich
   „Übergabe quittieren“.

Mit „Nur Lücken zeigen“ lässt sich die Liste so Zeile für Zeile abarbeiten: eine Zeile, deren
Lücke gerade geschlossen wurde, bleibt mit dem neuen Wert stehen, bis die Ansicht, der Filter oder
„Nur Lücken zeigen“ wechselt; die Zahl unter „Offene Felder“ sinkt sofort.

### Sichten und den Verbleib erfassen

1. In der Liste die Person öffnen. Oben auf der Seite steht ihr Name („Name, Vorname“) mit der
   Registriernummer, ohne Namen „Person R-…“; darunter der Patientenkopf:
   PAT-Nummer und „kontaminiert“, falls angegeben, darunter links Sichtung mit Zeit („gesichtet …
   · vor 42 min“), „Anlass“, „Zustand / Verdacht“, „Versorgt von“ und „Transport“, rechts
   Aufenthalt oder Verbleib, „Maßnahmen“, „Verletzungen“ und „Letzte Notiz“. Sichtung, Zustand und
   Aufenthalt stehen immer; was sonst noch fehlt, steht am Fuß des Kopfs in der Zeile „Ohne
   Angabe“ als „+ Anlass“, „+ Versorgt von“, „+ Transport“, „+ Maßnahme“, „+ Verletzung“, „+
   PAT-Nummer“ und „+ Kontamination“. Ein Tipp darauf öffnet die Angabe; ist sie gesetzt, steht
   sie an ihrem Platz.
2. Auf die Sichtung tippen. Darunter klappt die Sichtungswahl auf: die Fläche der Kategorie
   antippen, bei Bedarf eine „Kurzbegründung (optional)“, und „Übernehmen“ wählen.
3. Verlässt die Person die Einsatzstelle, im Kopf „Verbleib erfassen“ wählen und die „Art“
   wählen: „Transport“, „Notunterkunft“, „Entlassung vor Ort“, „verbleibt vor Ort“ oder
   „Verbleib des Leichnams“. Dazu das „Ziel“: beim Transport schlägt es die Krankenhäuser aus den
   [Stammdaten](stammdaten.md) vor, die zur Fachrichtung des Transports passenden zuerst; ein
   eigener Text geht ebenso. Hat die Leitstelle schon eine Zielklinik genannt, steht sie beim
   Transport bereits im „Ziel“. Beim Transport außerdem das „Rettungsmittel“: ein
   Fahrzeug unter „Im Einsatz“ wählen, wenn ein Fahrzeug des Einsatzes fährt (die Marke am Feld
   zeigt „Eigentransport“), sonst das fremde Rettungsmittel eintippen oder unter „Bisher
   verwendet“ bzw. „Fahrzeugstamm“ wählen (Marke „fremdes Rettungsmittel“). Bei „Entlassung vor
   Ort“ sagt „Entlassen an“, wer die Person übernimmt: „selbst“, „Angehörige / Begleitung“,
   „Sorgeberechtigte“ oder „Polizei“.

   ![Patientenkopf mit aufgeklapptem Paneel „Verbleib erfassen“: Art Transport, Ziel und Rettungsmittel](../bilder/betroffene/verbleib.png)

4. Unter „Weitere Angaben“ stehen beim fremden Transport die „Einsatznummer Leitstelle“ und bei
   Entlassung und Transport „Gegen Rat“: „Behandlung abgelehnt“ oder „Transport abgelehnt“.
   Ist das gewählt, hält „Unterschrift“ fest, ob die Unterschrift auf Papier vorliegt oder
   verweigert wurde. Die Unterschrift selbst bleibt auf dem Papier.
5. „Erfassen“ im Paneel wählen. Danach zeigt der Kopf den Verbleib, etwa „entlassen an
   Polizei · gegen Rat: Transport abgelehnt, Unterschrift liegt vor“.

Bei „Notunterkunft“ bietet das Paneel die Betreuungsstellen des Einsatzes an; die gewählte Stelle
wird zum Ziel. Mit Zugriff auf das Modul Betreuung öffnet ein Klick auf den Verbleib die Seite der
Stelle. Eine Notiz entsteht über die Zeile „Notiz“ im Kopf mit „Erfassen“.

### Die Übergabe eines Eigentransports quittieren

1. Die Person im Eigentransport öffnen. Im Kopf steht beim Verbleib „Übergabe quittieren“; in der
   Liste bietet ihn das Menü der Zeile, im Grundriss der Unfallhilfsstelle die Spalte „Unterwegs“.
2. Bei Bedarf „Übergeben um“ (leer heißt jetzt) und das „Ziel“ anpassen.
3. „Übergabe quittieren“ wählen. Der Kopf zeigt „übergeben → Ziel“, der Patient ist abgeschlossen.

### Den Anlass festlegen

1. Im Patientenkopf in der Zeile „Ohne Angabe“ „+ Anlass“ wählen; steht schon ein Anlass da, auf
   ihn tippen (Stift).
2. Die Fläche des Anlasses antippen: „Verletzung“, „Internistisch“, „Neurologisch“,
   „Intoxikation“, „Hitze / Kälte“, „Allergie / Insektenstich“, „Psychisch“ oder „Sonstiges“.
3. „Anlass festlegen“ im Paneel wählen. Der Kopf zeigt den Anlass.

Das Paneel öffnet mit dem bisherigen Anlass. Ein zweiter Tipp auf die gewählte Fläche nimmt die
Wahl zurück; gespeichert heißt das: ohne Anlass. Eine Person hat höchstens einen Anlass, jeder
Wechsel steht im Verlauf.

### Den Transport festlegen

1. Im Patientenkopf in der Zeile „Ohne Angabe“ „+ Transport“ wählen; steht schon ein Transport
   da, auf ihn tippen (Stift).
2. Unter „Priorität“ „sofort“, „dringlich“ oder „normal“ wählen, unter „Art“ „liegend“,
   „sitzend“ oder „mit Notarzt“, bei Bedarf die „Fachrichtung“, etwa „Unfallchirurgie“. „ohne“
   lässt Priorität oder Art leer.
3. Für den Patientenzuweisungscode (PZC) unter „Indikation“ die Rückmeldeindikation suchen, nach
   Nummer oder Klartext („332“ oder „STEMI“); über der Auswahl stehen Bereich und Fassung der
   PZC-Liste. Unter „Dringlichkeit“ „1 Notfall“, „2 stationär“ oder „3 ambulant“ wählen; steht dort
   „aus Sichtung“, ist der Vorschlag aus der Sichtung gewählt.
4. „Transport festlegen“ im Paneel wählen. Der Kopf zeigt den Stand, etwa „dringlich · liegend ·
   Unfallchirurgie“, mit der Zeit, darüber den Code zum Vorlesen, etwa „PZC 332 67 1“ mit
   „STEMI / „OMI“ · 67 J · Notfall“. Fehlt das Alter, steht dort „Alter fehlt“ und „+ Alter“
   öffnet das Alter in den Personendaten.

   ![Patientenkopf mit PZC und Transport, darunter das Paneel „Transport festlegen“ mit Priorität, Art, Fachrichtung, Indikation und Dringlichkeit](../bilder/betroffene/transport-pzc.png)

Das Paneel öffnet mit dem bisherigen Stand; eine eingetragene Zielklinik bleibt dabei stehen. Sind
Priorität, Art, Fachrichtung, Indikation, Dringlichkeit und Zielklinik alle leer, ist der Transport
aufgehoben.

Arbeiten zwei zugleich am Transport, etwa die Akte und die Anmeldung, bleibt jede Angabe stehen,
die der andere nicht angefasst hat: eine eingetragene Zielklinik verschwindet nicht, wenn jemand
danach die Priorität festlegt, und umgekehrt. Haben beide dieselbe Angabe geändert, fragt die App
„Zwischenzeitlich geändert“ und nennt den neuen Wert. „Meine Änderung übernehmen“ speichert die
eigene Eingabe, „Verwerfen und neu laden“ übernimmt den neuen Stand, Escape lässt die Eingabe
offen. Ohne Netz Vorgemerktes fragt nicht: es übernimmt die Angaben der anderen ebenso, bei
derselben Angabe gilt die eigene, spätere Erfassung.

### Patienten bei der Leitstelle anmelden

1. In „Betroffene“ oben die Ansicht „Anmeldung“ wählen. Die Liste zeigt jeden Patienten mit
   Transport, der noch keinen Verbleib hat, in der Reihenfolge zum Vorlesen: „Nr.“, „PZC“,
   „Klartext“, „Geschl.“, „Rettungsmittel“ und „Zielklinik“. Fehlt ein Teil des Codes, steht er
   als Strich, und der Klartext nennt die Lücke, etwa „Dringlichkeit fehlt“.

   ![Ansicht „Anmeldung“ mit drei Patienten, ihrem PZC, Klartext, Geschlecht, Rettungsmittel und Zielklinik](../bilder/betroffene/anmeldung.png)

2. Die Zeilen der Leitstelle von oben nach unten durchgeben.
3. Nennt die Leitstelle das Krankenhaus, in der Zeile „Ziel eintragen“ wählen, unter
   „Zielklinik“ ein Krankenhaus aus den Vorschlägen wählen oder den Namen eintippen und
   „Eintragen“ wählen. Die Zeile zeigt danach die Zielklinik und „Ziel ändern“.
4. Für den Funktisch im Menü ⋮ „Druckansicht“ wählen: Sie druckt die „Anmeldeliste“ mit Einsatz,
   Stand und PZC-Liste im Kopf.

Erfasst jemand später den Verbleib „Transport“, ist die Zielklinik dort als „Ziel“ vorbelegt; mit
dem Verbleib verschwindet die Zeile aus der Anmeldung. Ein leeres Feld unter „Ziel ändern“ nimmt
die Zielklinik wieder heraus.

### Eine Maßnahme erfassen

1. Im Patientenkopf „+ Maßnahme“ wählen: in der Zeile „Ohne Angabe“, oder unter den Maßnahmen,
   wenn schon eine erfasst ist.
2. Unter „Maßnahme“ die Fläche wählen, etwa „Zugang“, „Sauerstoff“ oder „Immobilisation“.
3. Liegt die Durchführung zurück, unter „Durchgeführt (optional)“ die Uhrzeit eintragen, auch
   eine vor dem Erfassen der Person; ohne Angabe gilt der Zeitpunkt der Erfassung.
4. „Erfassen“ im Paneel wählen. Der Kopf nennt die Maßnahme mit Uhrzeit.
5. Liegt die Uhrzeit vor der Alarmzeit des Einsatzes, steht unter dem Feld etwa „liegt 20 min vor
   der Alarmzeit (13:30)“. Das erste „Erfassen“ speichert dann nicht, setzt den Cursor ins Feld
   „Durchgeführt (optional)“, und der Knopf heißt „Trotzdem erfassen“. Stimmt die Uhrzeit,
   speichert „Trotzdem erfassen“ sie unverändert; sonst die Uhrzeit berichtigen.

Eine versehentlich erfasste Maßnahme hebt „Aufheben“ unter „Erfasst“ im selben Paneel auf, nach
der Rückfrage mit „Maßnahme aufheben“; sie bleibt im Verlauf als aufgehoben stehen.

### Eine Verletzung am Körperschema markieren

1. Im Patientenkopf „+ Verletzung“ wählen (in der Zeile „Ohne Angabe“ oder unter den
   Verletzungen). Die Seite rollt zum
   Paneel; es zeigt das Körperschema mit vorn und hinten, jede Stelle gestrichelt umrandet,
   daneben die nummerierte Liste. Ist der Platz zu schmal für
   beide Ansichten samt Wahl daneben (etwa in der Dichte „Handschuh“ am Tablet), steht eine Ansicht;
   „vorn“ und „hinten“ darüber schalten um.
2. Auf die verletzte Stelle der Figur tippen, etwa den linken Unterarm. Daneben erscheint der
   Name der Stelle („Unterarm links, vorn“) mit der Wahl der Art.

   ![Patientenkopf mit PAT-Nummer, „kontaminiert“, Transport und Maßnahmen, darunter das Paneel „Verletzung markieren“: Körperschema vorn und hinten mit zwei Sternchen, gewählt „Unterarm links, vorn“ mit Schwere und den Flächen der Art, daneben die nummerierte Liste](../bilder/betroffene/koerperschema.png)

3. Bei Bedarf unter „Schwere (optional)“ „leicht“, „mittel“ oder „schwer“ wählen; vorgewählt ist
   „keine Angabe“. Die Schwere gilt nur für die gewählte Stelle.
4. Die Fläche der Art antippen, etwa „Fraktur-Verdacht“. Damit ist die Verletzung gespeichert:
   an der Stelle steht ein Sternchen mit der nächsten Nummer, die Liste nennt dieselbe Nummer.
5. Zum Aufheben auf das Sternchen tippen und „Aufheben“ wählen. Das Sternchen verschwindet, die
   übrigen behalten ihre Nummern.
6. „Schließen“ wählen.

Die Figur folgt dem Geschlecht der Person: männlich, weiblich oder, bei divers, unbekannt oder
ohne Angabe, neutral. Ein später eingetragenes Geschlecht verschiebt keine Markierung. Auf
schmalen Bildschirmen wechselt die Leiste „Ansicht“ zwischen vorn und hinten. Die Stellen lassen
sich auch mit der Tastatur erreichen: die Pfeiltasten wandern von Stelle zu Stelle, Enter wählt.

### PAT-Nummer und Kontamination eintragen

1. Im Patientenkopf in der Zeile „Ohne Angabe“ „+ PAT-Nummer“ wählen, die Nummer der
   Patientenanhängetasche schreiben und „Speichern“ wählen. Der Kopf zeigt sie oben als „PAT …“.
2. „+ Kontamination“ wählen, „kontaminiert“ oder „nicht kontaminiert“ wählen und „Speichern“
   wählen.

Ein Klick auf einen eingetragenen Wert öffnet ihn wieder zum Bearbeiten. Nur „kontaminiert“ trägt
eine Marke, in Kopf und Liste. Hat jemand anderes PAT-Nummer, Kontamination oder „Zustand /
Verdacht“ seit dem Öffnen geändert, fragt die App wie bei den Personendaten „Zwischenzeitlich
geändert“.

### Die versorgende Einheit eintragen

1. Im Patientenkopf in der Zeile „Ohne Angabe“ „+ Versorgt von“ wählen.
2. Die Einheit wählen (die Liste nennt sie mit Abschnitt, etwa „Streife 2 · Bühne“) und
   „Speichern“ wählen. Der Kopf zeigt sie in derselben Form.

Ein Klick auf die eingetragene Einheit öffnet sie wieder; das Kreuz im Feld leert sie. Ist die
Person aus einer Meldung angelegt, steht dahinter „aus Meldung #…“, ein Klick öffnet die Meldung.

### Ein Rettungsmittel anfordern

1. Im Patientenkopf unter „Rettungsmittel“ „Rettungsmittel anfordern“ wählen. Die Seite
   „Nachforderungen“ öffnet das Formular mit „Für R-…“, der Art „RTW“, der Unfallhilfsstelle als
   Ziel und der Priorität aus der Transportpriorität. Die Begründung nennt nur die
   Registriernummer, keine medizinischen Angaben.
2. Art und Adressat prüfen und „Erfassen“ wählen.

Danach steht unter „Rettungsmittel“ der Stand, etwa „RTW · Zugesagt · RTW 1/83-1 · erwartet … ·
Einsatznr. …“; ein Klick auf die Art öffnet die Karte der Nachforderung. Erst nach einer Absage
lässt sich wieder anfordern. Ist das Rettungsmittel eingetroffen, belegt „Verbleib erfassen“ den
Transport mit ihm und der Einsatznummer der Leitstelle vor; gespeichert wird erst mit
„Erfassen“ im Paneel. Am gekoppelten Gerät steht nur der Stand.

### Das Blatt einer Person drucken

1. Die Person öffnen und im Kopf der Seite „Druckansicht“ wählen; auf schmalen Bildschirmen
   steht der Punkt unter dem Menü im Kopf.
2. Die Druckansicht zeigt Personendaten, Sichtung, Zustand / Verdacht, PZC, Transport, den jüngsten
   Verbleib mit seinen Angaben, PAT-Nummer, Kontamination, Maßnahmen und das Körperschema mit der
   nummerierten Liste.
3. „Drucken / als PDF“ wählen ([Drucken und Export](drucken-export.md)).

Die Druckansicht ist ein fester Stand: Neues holt „Neu laden“. Gibt es die Person im Einsatz
nicht, sagt die Seite „Person nicht gefunden“.

### Aufenthalt und Bezüge pflegen

1. Steht die Person in keiner Unfallhilfsstelle, im Kopf „In UHS aufnehmen“ wählen und die UHS
   wählen. Steht sie schon in einer, verlegen „Verlegen“ und „Austragen“ sie. In der Liste stehen
   dieselben Einträge im Menü der Zeile, dazu der Stift „UHS zu R-… bearbeiten“ neben dem
   Verbleib. Nach „Austragen“ holt „Rückgängig“ im Hinweis sie mit Platz und bisheriger
   Wartezeit zurück, solange sie nicht weiter gebucht ist und höchstens zehn Minuten vergangen
   sind.
2. Unter „Platz“ den Wartebereich oder einen freien Platz wählen. Nicht wählbare Plätze stehen
   mit ihrem Grund darin („belegt“, „in Aufbereitung“, „derzeit hier“); ein für die Person
   reservierter Platz ist vorgewählt. Eine geplante UHS steht mit „· geplant“ in der Auswahl,
   „Aktivieren und aufnehmen“ nimmt sie in Betrieb.
3. Gibt es die UHS noch nicht, ihren Namen tippen und „„…“ als UHS anlegen“ wählen. Die Seite
   „Unfallhilfsstellen“ öffnet die Erfassung mit dem Namen; nach „Anlegen“ geht es zurück zur
   Person oder zur Liste, je nachdem, wo die Aufnahme begann, und die neue UHS ist vorgewählt.
   „Abbrechen“ führt ohne neue UHS zurück.
4. Gehört der Person ein Tier oder ist sie bei einem Schaden geschädigt, „Bezüge“ aufklappen und
   „Bezug hinzufügen“ wählen.
5. Im Feld „Tier oder Schaden“ nach Kennung, Art, Name oder Ort suchen, den Treffer wählen und
   „Zuordnen“ wählen. Die Liste nennt den Bezug dann etwa „Halter von T-003 · Hund „Bello““.
6. „Bezug lösen“ an der Zeile hebt einen Bezug wieder auf.

### Personendaten ergänzen und berichtigen

1. Die Person öffnen. Unter „Personendaten“ steht jede Angabe mit ihrem Wert; was noch fehlt,
   steht in der Zeile „Ohne Angabe“ als „+ Name“, „+ Geburtsdatum“ und so weiter.
   ![Personendaten mit der Zeile „Ohne Angabe“ und den Knöpfen „+ Geburtsdatum“, „+ Herkunft / Adresse“ und weiteren](../bilder/betroffene/personendaten.png)
2. Den Wert oder „+ …“ wählen. Das Feld öffnet sich an seiner Stelle.
3. Die Angabe schreiben und „Speichern“ wählen; die App meldet etwa „Name gespeichert“.
   „Abbrechen“ verwirft die Eingabe. Das Geburtsdatum steht als „TT.MM.JJJJ“, „1.2.1980“ und
   „01.02.80“ gehen ebenso.
4. Hat jemand anderes dieselbe Angabe seit dem Öffnen geändert, fragt die App
   „Zwischenzeitlich geändert“ und nennt den neuen Wert. „Meine Änderung übernehmen“ speichert die
   eigene Eingabe, „Verwerfen und neu laden“ übernimmt den neuen Stand. Wer die Rückfrage mit Escape
   schließt, entscheidet nichts: die Eingabe bleibt offen.

„Kostform“ und „Unverträglichkeiten“ stehen ebenfalls unter „Personendaten“; an einer
Betreuungsstelle registrierte Personen tragen dazu die Zeile „Haushalt H-…“
([Betreuung](betreuung.md)).

### Den Fundort auf der Lagekarte verorten

1. Die Person öffnen und bei „Koordinate“ „Auf Lagekarte verorten“ wählen, oder in der Liste im
   Menü der Zeile „Auf Lagekarte verorten“. Die Lagekarte öffnet sich zum Platzieren dieser Person.
2. Auf die Stelle der Karte tippen, an der die Person gefunden wurde. Der Marker erscheint, auch
   wenn die Ebene „Betroffene“ ausgeschaltet ist, und die Karte meldet „R-… verortet“.
3. „Zurück zu R-…“ wählen. Die Seite der Person zeigt die neue Koordinate. „Auf der Karte
   bleiben“ lässt die Karte offen.

Ein erneutes Verorten setzt den Fundort neu und läuft genauso
([Lagekarte, Zeichnen und Messen](lagekarte.md)). Ist die Koordinate bekannt, lässt sie sich auch
eintippen: in den Personendaten bei „Koordinate“ den Wert oder „Koordinate eintragen“ wählen,
Breite und Länge wie „52.2691/9.1342“ eingeben (ein Komma als Dezimalzeichen geht ebenso) und
„Speichern“ wählen. Ein leeres Feld nimmt die Koordinate weg.

### Eine vermisste Person melden und abgleichen

1. „Vermisst melden“ wählen. Oben stehen „Name“, „Vorname“, „Geschlecht“ und „Fundort“, unter
   „Weitere Angaben“ das geschätzte Alter, „vermisst seit“ und „Melder / Kontakt“; ohne Angabe
   gilt „vermisst seit“ ab der Meldung. Schneller geht es mit der Kurzeingabe und „>verm“, etwa
   „Kowalski, Anna w 34 >verm“ (siehe „Eine Person mit der Kurzeingabe erfassen“).
2. „Erfassen“ wählen. Die Person steht mit dem Status „vermisst“ in der Liste. Eine Meldung ganz
   ohne Angabe zur Person wird nicht angelegt: der Dialog nennt am Namen „Mindestens eine Angabe
   zur vermissten Person“.
3. Wird jemand gefunden, der die vermisste Person sein könnte: den Statusfilter „Vermisst“
   wählen und in der Spalte „Abgleich vorschlagen“ die gefundene Person wählen.
4. Wer das Recht „Personendaten-Protokolle und Exporte“ hat (mitgeliefert: die Einsatzverwaltung),
   öffnet die vermisste Person und entscheidet unter „Vermisstenabgleich“ mit „Bestätigen“ oder
   „Verwerfen“. Dort steht die Registriernummer der gefundenen Person; ein Tipp darauf öffnet sie.
   Bei der gefundenen Person steht umgekehrt die Nummer der vermissten.

Nach dem Bestätigen steht die Vermisstmeldung auf dem Status „abgemeldet“, und das
Einsatztagebuch vermerkt „Vermisstmeldung R-… aufgeklärt — identisch mit R-…“.
Bestätigen geht nur, solange die vermisste Person auf „vermisst“ und die gefundene auf „betroffen“
oder „verstorben“ steht und keine von beiden storniert ist. Hat sich das seit dem Vorschlag
geändert, nennt der Vorschlag den Grund und bleibt offen; „Verwerfen“ räumt ihn ab.

### Nachsehen, wer auf Betroffene zugegriffen hat

Mit dem Recht „Personendaten-Protokolle und Exporte“ (mitgeliefert: die Einsatzverwaltung):

1. Für die ganze Liste: in „Betroffene“ im Kopf der Seite „Listenzugriffe“ wählen; auf schmalen
   Bildschirmen und mit der Hand „Finger“ oder „Handschuh“ steht der Punkt unter
   „Weitere“. Die Tafel nennt je Zugriff „Wann“, „Wer“ und „Art“, etwa „Liste exportiert“ oder
   „PASS-Liste gedruckt“, die neuesten zuerst.
2. Für eine Person: die Person öffnen und unten den Abschnitt „Zugriffs-Audit“ aufklappen. Er
   nennt dieselben Spalten, etwa „Detail geöffnet“ oder „Blatt gedruckt“, und dazu die
   Listenzugriffe aus der Zeit, in der die Person erfasst war.

### Mit neuer Oberfläche

In Übungen und nur, wo sie eingeschaltet ist (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Neu ist die Liste; die Seite einer Person
heißt hier „Akte“ und ist dieselbe wie bisher. Wer nur lesen darf, sieht dasselbe ohne die Schritte.

1. „Betroffene“ öffnen. Oben stehen die, die noch niemand gesichtet hat, danach SK I bis SK IV, „Tot“ und
   „Unverletzt“, in jeder Gruppe zuerst, wer am längsten wartet. Die Tasten über der Liste zählen je Kategorie;
   ein Druck zeigt nur diese, ein zweiter wieder alle. Am Handy stehen dort „nicht gesichtet“, SK I und
   SK II, die übrigen hinter „Filter“. Gezählt wird, wer angetroffen ist, Vermisste also nicht.
2. Eine Person antippen. Ihre Angaben öffnen sich neben der Liste, am Handy an deren Stelle. Das wird nicht
   protokolliert. Die Akte öffnet sich erst mit „Akte öffnen“, „Maßnahme“, „Verletzung“ oder „Transport“;
   das wird protokolliert und steht dort.
3. Zum Sichten die Kategorie wählen und unten bestätigen, etwa „R-012 auf SK II sichten“. Eine
   Begründung ist freiwillig. Ein Zurücknehmen gibt es nicht, nur eine neue Sichtung. Bei „tot“ setzt das
   Häkchen „Status auch auf verstorben setzen“ zugleich den Status; liegt die Person in einer
   Unfallhilfsstelle oder Betreuungsstelle, trägt das sie dort aus, und das steht unter der Taste.
4. Für den Verbleib „Verbleib erfassen“ wählen, dann die Art und was sie braucht: bei „Transport“ das
   Rettungsmittel, bei „Notunterkunft“ auf Wunsch die Betreuungsstelle. Wer deren Ziel danach von Hand
   ändert, wählt die Stelle ab. „Einsatznummer der Leitstelle“, „Gegen Rat“, „Unterschrift“ und „Bemerkung“ stehen,
   wo sie passen, unter „Weitere Angaben“. Die Taste unten sagt, was gilt, etwa „R-012 auf Transport setzen“. Einen
   Transport mit einem Fahrzeug aus dem Einsatz schließt „Übergabe quittieren“ ab.
5. „In Hilfsstelle aufnehmen“, „Verlegen“ und „Austragen“ stehen daneben. Nach „Austragen“ nimmt
   „Zurücknehmen“ es zurück, mit dem alten Platz, wenn er noch frei ist.
6. Den Zustand ändern: das Wort selbst wählen, berichtigen und „Übernehmen“. Eine Notiz steht im Feld
   „Notiz“ und gilt mit „Notiz eintragen“. Beides kommt nicht ins Einsatztagebuch.
7. Zum Erfassen „Person erfassen“ wählen, am Handy unten; die Maske ist die bekannte.
   „Vermisst melden“ steht unter „Mehr“, ebenso die Gliederung der Liste („Nach Sichtung gliedern“,
   „Nach Ort gliedern“, „Nicht gliedern“), „Karte“, „Vermisste abgleichen“, „Transport anmelden“ und
   „Drucken und exportieren“. Die letzten vier führen auf die bekannten Seiten.
8. Bei einer Person steht „Auf Lagekarte verorten“ neben den Tasten zum Verbleib, bei Vermissten unter
   „Mehr“ dazu „Abgleich vorschlagen“. Nach dem Verorten führt „Zurück zu R-…“ wieder neben die Liste, nicht in die Akte.

Mit der Tastatur wählen 1 bis 4, T und U die Kategorie, die Pfeile führen zur vorigen oder nächsten Person,
und ↵ öffnet die Akte. Solange ein Verbleib, eine Übergabe oder eine Aufnahme offen ist, tun sie nichts.

Gesucht wird nach Name, Nummer, PAT-Nummer und Fundort. Was jemand sucht, steht weder in der Adresse noch
auf dem Gerät. Angefangenes bleibt an seiner Person und steht an ihrer Zeile, etwa „Verbleib angefangen“,
bis der Einsatz gewechselt oder die Seite neu geladen wird; eine nur gewählte Kategorie gilt nach dem
Schließen nicht mehr. Hat inzwischen jemand anders gesichtet, steht über der Wahl etwa „inzwischen SK II, 1907“.

Ohne Netz lassen sich Sichtung, Verbleib, Übergabe und Notiz vormerken; an der Zeile steht dann etwa
„SK I vorgemerkt“, in den Zahlen noch nicht. Zustand, Hilfsstelle, Karte und Abgleich sind gesperrt und sagen
warum. Führt eine andere Instanz den Einsatz, heißt es statt „vorgemerkt“ „beantragt“, und gesperrt ist dasselbe.

## Hintergrund

### Registriernummer

Die Registriernummer zählt je Einsatz ab R-001, in der Reihenfolge der Erfassung, gleich auf
welchem Weg die Person hinzukommt: Maske, Kurzeingabe, „Vermisst melden“, Registrierung in einer
Betreuungsstelle oder Helfer-App. Eine stornierte Person behält ihre Nummer, sie wird nicht neu
vergeben; darum kann die Liste Lücken zeigen. Quittung, Liste, die Seite der Person, der
Vermisstenabgleich, das Einsatztagebuch und die Alarme nennen dieselbe Nummer.

Die PAT-Nummer ist die Nummer der Patientenanhängetasche und kommt von außen. Die Zahl in der
Adresse einer Person (`…/personen/…`) ist eine interne Kennung, die über alle Einsätze zählt, und
keine Registriernummer. Tiere (T-…) und Schäden (S-…) zählen je Einsatz für sich.

### Status und Sichtung

Status und Sichtung sind zwei getrennte Angaben. Der Status sagt, wo die Person im Einsatz steht:

- **erfasst**: angelegt, noch nicht gesichtet,
- **betroffen**: gesichtet; die erste Sichtung hebt „erfasst“ von selbst auf „betroffen“,
- **vermisst**: gemeldet, aber nicht angetroffen,
- **verstorben** und **abgemeldet**.

Den Status ändert das Aktionsmenü der Seite mit „Auf „…“ setzen“; „verstorben“ fragt vorher nach.
Eine Sichtung „tot“ und ein „Verbleib des Leichnams“ ändern den Status nicht. Die Seite der Person
weist dann auf den Widerspruch hin und bietet „Auf „verstorben“ setzen“ an. Vermisste und abgemeldete Personen lassen sich nicht
sichten.

Den Status „abgemeldet“ setzt nur „Auf „abgemeldet“ setzen“ oder ein bestätigter
Vermisstenabgleich. „Abmelden“ in einer Betreuungsstelle ist etwas anderes: es schreibt den
Verbleib „entlassen“, der Status bleibt, wie er war ([Betreuung](betreuung.md)). Umgekehrt
beendet der Status „abgemeldet“ oder „verstorben“ eine Registrierung in einer Betreuungsstelle:
Die Person bekommt dort den Verbleib „entlassen“ bzw. „Verbleib des Leichnams“ ohne Ziel.

Die Sichtungskategorien und ihre Farben: SK I akut (rot), SK II schwer (gelb), SK III leicht
(grün), SK IV abwartend (blau), tot (schwarz), unverletzt (ohne Farbe). Bei der Wahl ist jede
Kategorie eine eigene Farbfläche mit Kürzel und Bedeutungswort. „tot“ ist zusätzlich schraffiert,
„unverletzt“ hat keine Fläche, nur einen Rahmen; so sind beide auch nachts ohne Lesen zu
unterscheiden. Die gewählte Kategorie trägt ein Häkchen und einen kräftigen Rahmen. Die übrigen
treten zurück, behalten aber ihre Farbe als Rahmen innen und als leichte Tönung: Wer sich vertippt
hat, findet die richtige Kategorie an der Farbe wieder. Beim Öffnen der Maske liegt der Fokus auf
der ganzen Reihe, nicht auf „SK I“; mit einer Pfeiltaste geht es in die Reihe. Jede Fläche ist
mindestens 72 px hoch, auch in der kompakten Darstellung.

Wird eine Person mit SK I erfasst oder auf SK I hochgestuft, auch bei ihrer ersten Sichtung,
bekommen alle im Einsatz, die das Modul „Betroffene“ lesen, den Hinweis „Sichtung I“ mit der
Registriernummer und dem Sprung zur Person; Name und Befund stehen nicht darin. Wer sichtet,
bekommt keinen Hinweis, gekoppelte Geräte ebenso wenig. Eine erneute Sichtung mit SK I, eine
Herabstufung, eine nachgereichte ältere Sichtung und das Bearbeiten der Angaben bleiben still.

Wird eine Person als vermisst erfasst oder auf „vermisst“ gesetzt, bekommen dieselben Leser den
Alarm „Vermisstenmeldung“ mit der Registriernummer und dem Sprung zur Person, mit Alarmton und
nicht abschaltbar. Wer die Person als vermisst meldet, bekommt ihn nicht, gekoppelte Geräte
ebenso wenig. Je Wechsel kommt er einmal; wird die Person gefunden und später erneut vermisst,
kommt er wieder.

„Stornieren“ nimmt eine Fehlerfassung aus den Arbeitssichten; der Datensatz bleibt erhalten.
Wer die Seite der Person gerade offen hat, sieht den Storno sofort: oben steht „Storniert von …
um …“, und alle Knöpfe zum Ändern verschwinden. Eine Notiz, die gerade geschrieben wurde, bleibt
lesbar stehen, damit sich ihr Text noch kopieren lässt; anlegen lässt sie sich nicht mehr.

### Erfassungszeit und Verlauf

Jeder Eintrag einer Person (Sichtung, Anlass, Verbleib, Notiz, Transport, Maßnahme, Verletzung)
trägt den Zeitpunkt seiner Erfassung, auch wenn er ohne Netz vorgemerkt war und später ankommt.
Der Verlauf der Person steht nach diesen Zeitpunkten. Ein Eintrag, der deutlich nach seiner
Erfassung ankam, trägt dort „nachgetragen …“ mit der Zeit der Ankunft. Eine Sichtung, die aus der Helfer-App
gesendet wurde, trägt dort „über Helfer-App“ und, wenn bekannt, den Namen dessen, der gesichtet
hat.

Was im Kopf gilt, entscheidet der jüngste Zeitpunkt, nicht die Ankunft: Kommt eine Sichtung von
vor 20 Minuten an, nachdem schon eine neuere gespeichert ist, steht sie im Verlauf, die aktuelle
Sichtung bleibt. Dasselbe gilt für Anlass, Verbleib und Transport. Ein Zeitpunkt mehr als eine
Minute in der Zukunft wird abgelehnt; einer vor dem Erfassen der Person zählt als Zeitpunkt der Erfassung
der Person. Ausgenommen ist die Uhrzeit, zu der eine Maßnahme durchgeführt wurde: Sie darf vor dem
Erfassen der Person liegen, etwa bei einem Tourniquet am Fundort, und auch vor der Alarmzeit des
Einsatzes, weil ein Einsatz oft später angelegt wird, als er begann. Vor der Alarmzeit fragt das
Paneel einmal nach und speichert nach „Trotzdem erfassen“ die eingetragene Uhrzeit; ohne Netz
wird die Maßnahme nach derselben Rückfrage vorgemerkt. Kennt das Gerät die Alarmzeit gerade nicht,
entfällt die Rückfrage. Ist die Alarmzeit selbst falsch, lässt sie sich in den Einsatzdaten unter
„Alarmzeit“ berichtigen ([Einsatzdaten](einsatzdaten.md)).

### Anlass der Hilfeleistung

Der Anlass sagt, warum eine Person Hilfe brauchte, aus einem festen Katalog von acht Werten. Er
gehört zur Behandlung: Am Ende der Aufbewahrung wird er geschwärzt, anders als die Maßnahmen und
Körperregion, Art und Schwere einer Verletzung, die als Werte aus festen Listen bleiben
([Aufbewahrung](aufbewahrung.md)). Nur wer sichten darf, legt ihn fest; an der Betreuungsstelle
fehlt er. Eine
vermisste Person hat keinen Anlass. Verbleib, Liste und Sichtung bleiben vom Anlass unberührt.

### Transport

Das „Ziel“ eines Transports bleibt Text: gewählt wird die Bezeichnung des Krankenhauses, eine
spätere Umbenennung oder Deaktivierung im Katalog ändert einen erfassten Verbleib nicht. Die
Vorschläge liest auch das UHS-Gerät und hält sie für die Arbeit ohne Netz vor.

Die Priorität des Transports ordnet innerhalb der Sichtungskategorie, nie über ihr: In der Liste
der Unfallhilfsstelle steht unter SK I zuerst „sofort“, dann „dringlich“, „normal“ und ohne
Priorität ([Unfallhilfsstellen](unfallhilfsstellen.md)). Sie steht als Wort ohne eigene Farbe;
die einzige Farbe an der Person bleibt die Sichtung. Die Spalte „Transport“ der Liste lässt sich
nach der Priorität sortieren.

### Patientenzuweisungscode (PZC)

Der PZC besteht aus drei Ziffern Rückmeldeindikation, zwei Ziffern Alter und einer Ziffer
Behandlungsdringlichkeit. Gespeichert werden Indikation und Dringlichkeit am Transportstand,
zusammen mit der PZC-Liste, aus der die Indikation stammt; jeder Stand steht im Verlauf. Welche
Liste gilt, legen Organisation und Einsatz fest ([Einstellungen des
Einsatzes](einsatz-einstellungen.md)); ein gespeicherter Code behält den Wortlaut seiner Liste. Sieht
die Liste für eine Indikation nur bestimmte Dringlichkeiten vor (etwa 332 und 421 in der Liste
Berlin, Brandenburg, Sachsen, Sachsen-Anhalt nur „1 Notfall“), sind die übrigen gesperrt.

Das Alter wird nicht gespeichert, sondern beim Anzeigen aus der Person gerechnet: aus dem
Geburtsdatum in vollendeten Jahren, sonst aus dem geschätzten Alter; ein Säugling unter einem Jahr
hat „00“, ab 99 Jahren steht „99“. Wer das Alter in den Personendaten berichtigt, ändert damit den
Code.

Die Dringlichkeit wird aus der Sichtung vorgeschlagen: SK I „1 Notfall“, SK II „2 stationär“,
SK III „3 ambulant“; SK IV, tot und unverletzt schlagen nichts vor. Der Vorschlag ist keine
Gleichsetzung, denn die Behandlungsdringlichkeit ist nicht die Sichtungskategorie; die Marke „aus
Sichtung“ zeigt ihn, bis jemand selbst wählt.

Indikation und Dringlichkeit sind Angaben zur Behandlung: Sie stehen nie im Einsatztagebuch und
werden am Ende der Aufbewahrung geschwärzt. Die Spalte „PZC“ der Liste ist in jedem Reiter
zunächst ausgeblendet und lässt sich über „Spalten“ einschalten; ohne Netz zeigt sie „nicht
geladen“.

### Anmeldung bei der Leitstelle

Die Ansicht „Anmeldung“ ordnet nach der Dringlichkeit des PZC („1 Notfall“ zuerst, ohne
Dringlichkeit zuletzt), dann nach der Priorität des Transports und dann nach der ältesten
Sichtung; sie gilt für dieselbe Auswahl wie die übrigen Ansichten (Statusfilter, „Nur Lücken
zeigen“, „Abgeschlossene zeigen“). Ein eigenes Feld „angemeldet“ gibt es nicht: Eine Zeile mit
Zielklinik ist angemeldet.

Die Zielklinik ist eine Zuweisung, noch kein Verbleib. Sie gehört zum Transportstand, steht mit
ihm im Verlauf und nie im Einsatztagebuch. Die Einsatznummer der Leitstelle steht beim
angeforderten Rettungsmittel und erscheint in der Spalte „Rettungsmittel“. Die Druckansicht
„Anmeldeliste“ zeigt alle wartenden Patienten ohne die Filter der Seite und steht im
Zugriffsprotokoll als „Liste gedruckt“.

### Maßnahmen und Verletzungen

Maßnahmen und Verletzungen werden nur angehängt. Korrigiert wird durch „Aufheben“, genau einmal;
der Eintrag bleibt im Verlauf mit der Zeit des Aufhebens. Der Kopf zeigt höchstens drei
Maßnahmen und drei Verletzungen, die jüngsten zuerst und mit Uhrzeit, und nennt den Rest als
„+ n weitere“; vollständig stehen sie im
Paneel und im Verlauf. Die Nummern der Verletzungen folgen fest der Reihenfolge der Erfassung;
nach einem Aufheben bleibt eine Lücke.

### Personendaten

Jede Angabe wird einzeln gespeichert; eine Sichtung, ein Statuswechsel oder eine Änderung an einer
anderen Angabe lösen dabei keine Rückfrage aus, nur eine Änderung derselben Angabe. Solange eine
Angabe geändert und nicht gespeichert ist, stehen die übrigen gesperrt („Erst „Name“ speichern oder
abbrechen“), und wer die Seite verlässt, wird gefragt („Bleiben“ oder „Verwerfen“). Ein
zweistelliges Jahr im Geburtsdatum gilt als das jüngste, das nicht in der Zukunft liegt; ein Datum
nach heute und ein geschätztes Alter über 120 lehnt das Feld ab. Ein Geburtsdatum aus früheren
Fassungen, das kein Datum ist, steht unverändert da. Name und Vorname fassen höchstens 200
Zeichen, Herkunft, Fundort und Melder 500, die Notiz 2.000; der Zähler erscheint kurz vor der
Grenze. „Zustand / Verdacht“, PAT-Nummer und Kontamination stehen nur im Patientenkopf.

### Offene Felder

Als Lücke zählt nur, wer angetroffen wurde (erfasst, betroffen, verstorben). Ohne Verbleib heißt:
weder ein Verbleib noch eine Unfallhilfsstelle. Ohne Fundort heißt: weder eine Ortsangabe noch
eine Koordinate. Solche Zeilen sind in der Liste markiert.

### Versorgende Einheit und Meldung

Die versorgende Einheit sagt, welche Streife, welcher Trupp oder welches Rettungsmittel den
Patienten versorgt hat. Zur Wahl stehen die nicht aufgelösten Einheiten des Einsatzes. Der
Abschnitt gehört nicht zur Person, er folgt der Einheit: wechselt sie den Abschnitt, steht der
Patient mit dem neuen da. Ändern zwei gleichzeitig die Einheit, gilt die erste Änderung; die
zweite wird abgelehnt und der Kopf zeigt den neuen Stand.

Eine Einheit, die einen Patienten versorgt hat, bleibt beim Auflösen als aufgelöst stehen
([Einheiten](einheiten.md)); so bleiben die Kontakte je Einheit für Lage und Bericht erhalten, und
der Patient nennt sie weiter.
Gezählt werden alle nicht stornierten Patienten, auch abgeschlossene.

Eine Meldung kann mehrere Patienten haben, ein Patient höchstens eine Meldung. Der Bezug entsteht
nur über „Patient anlegen“ an der Meldung ([Meldungen](meldungen.md)) und bleibt danach fest.

„Eigene Position“ fragt den Standort einmal ab, verfolgt ihn nicht weiter und speichert ihn nur als
Fundort. Bis dahin wirkt er wie ein Punkt aus der Karte: die App sucht die Adresse dazu und zeigt
den Kartenausschnitt. Ohne sichere Verbindung (https) oder ohne Standort am Gerät steht der Knopf gesperrt, ein
Tipp nennt den Grund.

### Arbeiten in der Liste

Solange die Sichtungswahl, das Menü einer Zeile oder ein Dialog aus der Zeile offen ist, rücken
neu eintreffende Personen nicht in die Liste, und die Reihenfolge bleibt; ein Band über der Liste
nennt sie („1 neuer Eintrag — anzeigen“). So springt keine Zeile unter dem Finger weg. Wird eine
Sichtung aus der Liste abgelehnt, steht der Grund an der Zeile; ist die Zeile gerade nicht zu
sehen, über der Liste.

„Zustand / Verdacht“ in der Liste schließt nach der Eingabe sofort und zeigt den getippten Wert.
Hat jemand anderes den Zustand seit dem Öffnen der Zelle geändert, fragt die App
„Zwischenzeitlich geändert“: „Meine Änderung übernehmen“ speichert die eigene Eingabe;
„Verwerfen und neu laden“ oder Escape lassen sie verfallen, die Zelle zeigt den neuen Stand.

### Filter und Sortierung bleiben stehen

Ansicht („Zeilen“, „Sichtungsraster“, „Karte“), Statusfilter, „Nur Lücken zeigen“ und
„Abgeschlossene zeigen“ stehen in der Adresse der Seite, ebenso Sortierung und Filter der Liste.
Zurück aus der Ansicht einer Person, Neuladen und ein weitergegebener Link zeigen dieselbe Liste an
derselben Stelle. „Patienten“ und „Vermisste“ im Modulpanel zeigen genau ihre Sicht: Wer im
Sichtungsraster steht und „Vermisste“ wählt, sieht danach die Zeilen der Vermissten. Der Suchbegriff steht nicht
in der Adresse, weil er einen Namen tragen kann: er bleibt beim Zurück und beim Wiederöffnen über
das Modulpanel stehen, bis zur Abmeldung, und fällt beim Wechsel des Statusfilters weg. Auf dem
Handy stehen Sichtung, Status und Verbleib nicht als eigene Auswahlfelder über der Liste; ein
Filter aus einem Link wirkt dort trotzdem und steht als Knopf darüber.

### Unterwegs und abgeschlossen

Wer einen Patienten transportiert, entscheidet, ob er noch in der Verantwortung des Einsatzes ist.
Fährt ein fremdes Rettungsmittel, ist der Patient mit dem Speichern übergeben und abgeschlossen.
Fährt ein Fahrzeug, das im Einsatz disponiert ist (Eigentransport), ist der Patient „unterwegs“,
bis die Übergabe am Ziel quittiert ist; erst dann ist er abgeschlossen. Ohne Fahrzeug aus dem
Einsatz lässt sich kein Eigentransport speichern. Ein vorgemerkter Eigentransport oder eine
vorgemerkte Übergabe geht auch dann durch, wenn das Fahrzeug inzwischen entlassen wurde, solange
es zur Erfassungszeit disponiert war.

Abgeschlossen sind außerdem „Entlassung vor Ort“, „Notunterkunft“ und „Verbleib des Leichnams“.
„verbleibt vor Ort“ und ein nur angemeldeter Transport schließen nicht ab. Abgeschlossene fehlen
in Zeilen, Sichtungsraster und Karte, bis „Abgeschlossene zeigen“ an ist, und immer auf der
Lagekarte und in den Patientenzahlen der Lage; Detailseite, Suche, Druck und Export finden sie
weiter. In einer Notunterkunft bleibt die Person im Modul Betreuung sichtbar.

Die Vorschläge zum Rettungsmittel kommen aus den Fahrzeugen im Einsatz, den bisher im Einsatz
eingetragenen fremden Rettungsmitteln und dem Fahrzeugstamm der Organisation. Im
Einsatztagebuch steht „Person R-…: im Eigentransport“ bzw. „Person R-…: übergeben“, ohne Ziel und
ohne Fahrzeug.

### Unfallhilfsstelle und Verbleib

Wer mit „@…“ oder über „Patient aufnehmen“ einer Unfallhilfsstelle zugeordnet wird, steht dort im
Wartebereich ([Unfallhilfsstellen](unfallhilfsstellen.md)). Ein Verbleib „Transport“,
„Notunterkunft“, „Entlassung vor Ort“ oder „Verbleib des Leichnams“ beendet den Aufenthalt in der
Unfallhilfsstelle, ebenso der Status „verstorben“ oder „abgemeldet“ und das Stornieren. Ein
nachgereichter Verbleib, der älter ist als die letzte Aufnahme in eine Unfallhilfsstelle oder der
letzte Wechsel dort, beendet den Aufenthalt nicht. „Verbleib des Leichnams“ ändert den Status nicht.

Eine Person mit Verbleib „Notunterkunft“ in einer Betreuungsstelle zählt dort unter „davon
namentlich“ ([Betreuung](betreuung.md)). Zur Wahl unter „Bezug hinzufügen“ stehen nur freie
Tiere (ohne Halter) und Schäden ohne Geschädigte, die nicht abgeschlossen sind; ein fremder Bezug
wird nie still überschrieben.

### Einsatztagebuch und Zugriffsprotokoll

Das Einsatztagebuch führt Betroffene nur mit Registriernummer, ohne Namen: „Person R-… erfasst“
(ein leichter Fall steht dort als ein Eintrag „Person R-… versorgt und entlassen“, an einer
Unfallhilfsstelle „Person R-…: in … versorgt und entlassen“),
„Person R-…: Sichtung SK …“, „Person R-…: Transportpriorität dringlich“, Statuswechsel und
Stornierungen. Sichtungen aus der Helfer-App stehen dort nicht je Person, sondern als
ein Eintrag je Sendung, etwa „Helfer-App (J. Muster): 8 Sichtungen übernommen, 6 neu (R-012 bis
R-017), 2 ergänzt“; kommt eine PAT-Nummer im Einsatz mehrfach vor, nennt er die
Registriernummern, und die Einsatzleitung ordnet zu
([Sichtung mit der Helfer-App](sichtung-helfer-app.md)). Ein nachgereichter älterer Eintrag steht dort zu seiner Erfassungszeit mit
„nachgetragen“, bei Sichtung und Transportpriorität mit dem Wert, der weiter gilt. Art,
Fachrichtung und PZC des Transports, Anlass, Maßnahmen, Verletzungen, PAT-Nummer und Kontamination stehen
nicht im Einsatztagebuch, ebenso wenig die Einsatznummer der Leitstelle, „Entlassen an“ und „Gegen
Rat“: dort steht nur „entlassen“ oder „abtransportiert“. Auch an einer Nachforderung für eine
Person steht dort nur „Einsatznummer der Leitstelle nachgetragen“. Die Notiz im Patientenkopf ist nicht
änderbar und erscheint nicht im
Einsatztagebuch.

Das Zugriffsprotokoll der Betroffenen hält fest, wer Personendaten gelesen oder hinausgegeben
hat: jedes Öffnen der Seite einer Person („Detail geöffnet“) und ihrer Druckansicht („Blatt
gedruckt“), das Laden einer Datei der Person („Datei geladen“), den Druck einer Registrierliste
der Betreuung („Registrierliste gedruckt“), dazu für die ganze Liste den CSV-Export („Liste
exportiert“), den Druck der Liste („Liste gedruckt“) und jeden Abruf der PASS-Liste („PASS-Liste
exportiert“, „PASS-Liste gedruckt“). Es hat zwei Ansichten: „Listenzugriffe“ zeigt die Zugriffe
auf die ganze Liste, „Zugriffs-Audit“ die auf eine Person samt den Listenzugriffen aus der Zeit,
in der sie erfasst war. Das Nachsehen selbst wird nicht protokolliert. Lesen darf das Protokoll
nur, wer das Recht „Personendaten-Protokolle und Exporte“ hat.

Das „Zugangsprotokoll“ der Verwaltung ist etwas anderes: Es führt Konten und Anmeldungen und ist
nur für System-Admins ([Zugangsprotokoll](zugangsprotokoll.md)).

Die PASS-Liste für die Personenauskunftsstelle, ihre Spalten und ihr Abruf stehen in
[Drucken und Export](drucken-export.md).

### Rechte

Erfassen und ändern darf, wer in „Betroffene“ das Schreibrecht hat, solange der Einsatz läuft;
mitgeliefert tragen es Einsatzverwaltung und Führungspersonal
([Rechte im Einsatz](rechte-im-einsatz.md)). Einen Vermisstenabgleich bestätigen oder verwerfen
darf nur, wer das Recht „Personendaten-Protokolle und Exporte“ hat. Wer nicht schreiben darf,
sieht über der Liste „Nur Ansicht“ mit dem Grund („ohne Schreibrecht in Betroffene“ bzw. „Einsatz
abgeschlossen“); Sichtungswahl,
„Verbleib erfassen“ und das Menü der Zeilen fehlen dann, ebenso „Anlass festlegen“, „Transport
festlegen“, „Ziel eintragen“, „Maßnahme erfassen“, „Verletzung markieren“ und das Eintragen von PAT-Nummer und
Kontamination; die Angaben stehen lesend da, leere Personendaten als Satz „Ohne Angabe: …“. Am Gerät (UHS,
Betreuungsstelle) lassen sich die Personendaten ebenso schreiben; die versorgende Einheit steht
dort nur lesend, und die Maske fragt sie nicht ab. Am UHS-Gerät lässt sich aus der
Liste sichten, aber nicht verorten,
und eine Druckansicht gibt es dort nicht ([UHS-Tablet und UHS-Laptop](geraet-uhs.md)).

### Ohne Netz

Personen lassen sich ohne Netz erfassen, über die Maske, die Kurzeingabe, „Versorgt und
entlassen“ und die Aufnahme; bis
zur Verbindung tragen sie „R-…“ statt der Nummer. An einer schon geöffneten Person lassen sich
Sichtung, Anlass, Verbleib, Notiz, Transport, Maßnahme und Verletzung vormerken, aus der Liste Sichtung
und Verbleib, in der Anmeldung die Zielklinik; am Ort
steht dann „Offline vorgemerkt“, und der Eintrag geht mit seiner Erfassungszeit hinaus, sobald
Netz da ist. Aufheben, PAT-Nummer, Kontamination, „Zustand / Verdacht“ (im Kopf und in der Liste)
und die Personendaten brauchen Netz und stehen bis dahin mit Grund gesperrt („Ohne Verbindung
nicht änderbar“), die versorgende Einheit ebenso („ohne Netz nicht änderbar“); eine Änderung der Personendaten wird nicht vorgemerkt. Ein schon getippter
Zustand bleibt im Feld stehen und lässt sich mit Netz speichern.

Lesbar bleiben in der Liste Sichtung, Verbleib, Unfallhilfsstelle, Kontamination, PAT-Nummer
sowie Priorität, Art und Zielklinik des Transports; auch nach einem Neustart ohne Netz findet die Suche eine
Person über die PAT-Nummer. Adresse, Melder, Notiz, Zustand und Fundort liegen nicht auf dem Gerät
und erscheinen als „nicht geladen“; die Fachrichtung liegt ebenfalls nicht dort. Weil auch der PZC nicht auf dem Gerät liegt, fehlt
„Ziel eintragen“ nach einem Neustart ohne Netz. Mehr in [Arbeiten ohne Netz](ohne-netz.md).

## Grundlagen und Quellen

Die Sichtungskategorien SK I bis SK IV und ihre Farben folgen der Einteilung des Bundesamts für
Bevölkerungsschutz und Katastrophenhilfe (BBK).
