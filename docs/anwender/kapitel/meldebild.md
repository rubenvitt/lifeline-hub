---
titel: Kräfteübersicht und Kräfte-Zeitachse
gruppen: [fuehrung]
reihenfolge: 200
quellen: [frontend/src/pages/KraefteuebersichtPage.tsx, frontend/src/kraefte/kraeftebaumKern.ts, frontend/src/kraefte/KraeftebaumZelle.tsx, frontend/src/kraefte/meldebildRaster.ts, frontend/src/kraefte/NichtUebernommenMarke.tsx, frontend/src/kraefte/meldebild/, frontend/src/kraefte/verlauf/, frontend/src/kraefte/useFahrzeugStatusWechsel.ts, frontend/src/kraefte/kraeftebild.ts, frontend/src/kraefte/materialPosten.ts, frontend/src/kraefte/MaterialAmOrt.tsx, frontend/src/kraefte/KraftZeitachse.tsx, frontend/src/kraefte/zeitachse.ts, frontend/src/kraefte/DauerMitEinstufung.tsx, frontend/src/meldungen/rueckmeldung.ts, frontend/src/pages/einstellungen/EinsatzVerhalten.tsx, frontend/src/pages/einstellungen/EinsatzDefaults.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/queryKeys.ts, src/zeitachse/, src/routes/zeitachse.rs, src/meldung/mod.rs, src/einsatz/effektiv.rs, src/auth/bootstrap.rs, frontend/src/kraefte/entlassene.ts, frontend/src/kraefte/EntlassenBlock.tsx, frontend/src/kraefte/materialVerdichtungKern.ts, src/personal/mod.rs, src/fahrzeug/mod.rs, frontend/src/kraefte/zulauf.ts, frontend/src/kraefte/erwartet.ts, frontend/src/kraefte/ErwartetBlock.tsx, src/meldung/rueckmeldung.rs, src/abloesung/kopplung.rs, src/benachrichtigung/text.rs]
---

## Überblick

Die **Kräfteübersicht** zeigt auf einer Seite, was an Kräften im Einsatz ist: oben die Zahlen,
darunter, was gerade Aufmerksamkeit braucht, dann jede Einheit in einer Zeile. Was zu einer
Einheit gehört (Fahrzeuge mit Besatzung, Personal, Material, Untereinheiten), steht in ihrem
Seitenblick. Sie ist die Seite für den Lagevortrag und für die Frage, wo etwas fehlt. Gedruckt
zeigt sie den ganzen Kräftebaum.

Die **Kräfte-Zeitachse** hält je Einheit und Person fest, wann sie alarmiert wurde, eingetroffen
ist, abgelöst oder entlassen wurde. Aus ihr rechnet die App Einsatzdauer und Ruhezeit.

Beides liest, wer die Module Einheiten und Personal sieht; Einsatzverwaltung und Führungspersonal
setzen Status, tragen nach und streichen.

## Abläufe

### Die Kräfteübersicht lesen

1. Unter „Kräfte & Mittel“ die „Kräfteübersicht“ öffnen.
2. Oben in der Zeile der Kennzahlen lesen:
   - **Einheiten**: ihre Zahl, darunter etwa „3 frei · 2 ohne Auftrag“. Gibt es Einheiten ohne
     Auftrag, stellt ein Klick auf die Kennzahl die Liste auf die Sicht „Ohne Auftrag“.
   - **Kräfte**: die Stärke als Summe, darunter „F/UF/M//Σ“ (Führer/Unterführer/Mannschaft//Summe,
     Kapitel [Zeiten und Kürzel](zeiten-und-kuerzel.md)).
   - **Fahrzeuge**: ihre Zahl, darunter etwa „4 gebunden · 2 frei · 1 nicht einsatzbereit“; ein
     roter Punkt steht daneben, solange ein Fahrzeug nicht einsatzbereit ist. Ein Klick auf die
     Kennzahl öffnet dann die Fahrzeugliste, eingegrenzt auf den Status „nicht verfügbar“ und auf
     Abschnitt und Trägerorganisation, wie sie in der Kräfteübersicht gewählt sind.
   - **Zulauf**: erscheint, solange eine Nachforderung angefordert, zugesagt oder unterwegs ist.
     Die Zahl nennt, was zugesagt oder unterwegs ist, darunter steht je Art, wann es eintreffen
     soll, etwa „+2 RTW, Eintreffen 15:30 · 1 NEF angefordert“. Ein Klick darauf rollt zum Block
     „Erwartet“ unter der Liste; steht nur Angefordertes an, öffnet er die Nachforderungen.
3. Unter „Braucht Aufmerksamkeit“ lesen, was an welcher Einheit hakt, je betroffenem Mittel ein
   Eintrag, Einheit für Einheit in der Folge der Liste. Je Einheit stehen zuerst Ausfälle („KTW
   85-2 nicht einsatzbereit“, „Name ausgefallen“), dann die
   Rückmeldung („Rückmeldung überfällig, 40 min“, „Keine Rückmeldung“), dann die Dienstzeit in
   Gelb („Dienst zu lang, 13 h 20 min“, „Ruhe zu kurz, 5 h“, siehe „Einsatzdauer und Ruhezeit“),
   zuletzt Material („Material: Sanitätsrucksack, Desinfektion nötig“). Ein Klick auf einen Eintrag öffnet den
   Seitenblick der Einheit und hebt dort das betroffene Mittel hervor. Bei mehr als sechs Einträgen
   zeigt „alle n zeigen“ die Liste auf „Aufmerksamkeit“ eingegrenzt. Hakt nichts, fehlt das Paneel.
   Solange der Mauszeiger auf der Einheitenliste steht, behält das Paneel seine Höhe, damit die
   Liste nicht wegrutscht: ein neuer Eintrag wartet und steht als „1 neu“ neben der Zahl, ein
   erledigter lässt seine Zeile leer. Sobald der Zeiger die Liste verlässt, steht alles da.

   ![Kräfteübersicht mit Kennzahlen, „Braucht Aufmerksamkeit“, Werkzeugzeile und Einheitenliste: Sanitätszug mit Rettungsstaffel eingerückt darunter, dann Sanitätsgruppe UHS „aus Sanitätszug Musterstadt“](../bilder/meldebild/meldebild.png)

4. In der Liste je Einheit lesen: „Einheit“ mit Zeichen und Abschnitt, Untereinheiten eingerückt
   unter ihrer Einheit; „Lage“ in Worten, etwa „Am Einsatzort“, bei verschiedenen Fahrzeugen mit
   Zusatz wie „1 Fz auf Anfahrt“, darunter der laufende Auftrag; „Fahrzeuge“ mit FMS-Status und
   Kurzname je Fahrzeug; „Kräfte“ als Stärke; „Rückmeldung“, etwa „vor 12 min“, „überfällig
   40 min“ oder „Keine Rückmeldung“. Eine Einheit mit Hinweis trägt links einen roten oder gelben
   Rand. „nicht übernommen“ hinter dem Namen kennzeichnet eine Einheit, die ein
   Bereitstellungsraum unangemeldet gebucht hat und die noch niemand übernommen oder abgewiesen hat
   (Kapitel [Einheiten](einheiten.md)). Auf dem Handy steht jede Einheit als Karte mit „Ansehen“.
5. Zum Eingrenzen in der Werkzeugzeile eine Sicht wählen, jede mit ihrer Zahl:
   - **Alle**: jede Einheit.
   - **Aufmerksamkeit**: Einheiten mit mindestens einem Eintrag unter „Braucht Aufmerksamkeit“.
     Eine Einheit kommt von selbst dazu, sobald ihre Rückmeldefrist verstreicht oder ihr Dienst
     zu lang wird.
   - **Ohne Auftrag**: Einheiten, an die kein offener oder laufender Auftrag gerichtet ist.
   - **Frei**: Einheiten, die selbst oder mit einem ihrer Fahrzeuge verfügbar sind.

   Kann die App die Aufträge gerade nicht lesen (keine Freigabe, Laden, Fehler), ist „Ohne
   Auftrag“ grau und nennt den Grund; ebenso „Aufmerksamkeit“ ohne lesbare Meldungen, weil dann
   die Rückmeldungen fehlen, und ohne lesbare Dienstzeiten („Dienstzeiten nicht abrufbar“).
6. Daneben in „Suche...“ einen Namen eingeben oder unter „Abschnitt“ oder „Trägerorganisation“
   wählen. Die Suche findet Einheiten und Funkrufnamen, auch Fahrzeuge, Personen und Material;
   die Liste zeigt nur Einheiten mit Treffer (dazu ihre Obereinheit), und der Seitenblick hebt den
   Treffer hervor. Jeder gesetzte Filter steht als Marke
   darunter und lässt sich einzeln entfernen; „Filter zurücksetzen“ hebt alle auf. Abschnitt und
   Trägerorganisation grenzen auch Kennzahlen und „Braucht Aufmerksamkeit“ ein; Sicht und Suche
   nur Liste, Lagebericht und Druck. Mit einer Sicht entfällt „Ohne Einheit“.

Die Zeile „Ohne Einheit“ sammelt Fahrzeuge und Personal, die keiner Einheit zugeordnet sind, und
Material ohne Ort; ein Fahrzeug ohne Einheit bringt seine Beladung mit. Material an einer UHS oder
in einem Bereitstellungsraum steht nicht in der Kräfteübersicht; es zählt im Modul
[Material](material.md). Ohne Suche und Filter stehen unter der Liste offen „Erwartet“ (siehe
„Erwartete Kräfte sehen und ihr Eintreffen buchen“), dann zugeklappt „Entlassen“ mit den
entlassenen Personen und Fahrzeugen und „Aus dem Einsatz genommen“ mit dem herausgenommenen
Material, je mit ihrer Zahl.

### Die Einheiten nach Abschnitten ansehen

1. In der Werkzeugzeile vorn „Abschnitte“ statt „Liste“ wählen. Die App merkt sich die Wahl auf
   diesem Gerät; „Liste“ führt zurück.
2. Je Einsatzabschnitt steht ein Feld mit seinem Namen, seinem Lagezustand und „n Einheiten · n
   Kräfte · n Fahrzeuge“, in der Reihenfolge der Abschnitte. Darin steht je Einheit eine Karte mit
   denselben Angaben wie in der Liste. Eine Untereinheit steht als eigene Karte mit „unter …“ und
   dem Namen ihrer Obereinheit; ist sie in einen anderen Abschnitt abgestellt, steht sie dort.
   Einheiten ohne Abschnitt und „Ohne Einheit“ stehen am Ende unter „Ohne Abschnitt“.

   ![Kräfteübersicht nach Abschnitten mit je einem Feld pro Einsatzabschnitt und den Einheiten als Karten](../bilder/meldebild/meldebild-abschnitte.png)

3. Sicht, Suche und Filter wirken wie in der Liste; ein Abschnitt ohne Treffer entfällt dann.
   Ohne Filter steht ein Abschnitt ohne Einheit mit „keine Einheit“ da.
4. Eine Karte oder den Namen der Einheit anklicken, um ihren Seitenblick zu öffnen.

### Erwartete Kräfte sehen und ihr Eintreffen buchen

1. In der Kräfteübersicht unter der Liste den Block „Erwartet“ lesen, oder auf die Kennzahl
   „Zulauf“ klicken, die dorthin rollt. Je zugesagter oder unterwegs gemeldeter Nachforderung
   steht eine Zeile: was noch kommt, etwa „2× RTW“, unter „Wer:“ die Rufnamen der Zusage, die
   noch keine Einheit sind, die Stufe „Zugesagt“ oder „Unterwegs“, „Eintreffen“ mit der
   erwarteten Zeit, „überfällig“, wenn sie verstrichen ist, und das Ziel, etwa „→ BR Nord“.
   Zuerst steht, was am frühesten eintreffen soll.

   ![Block „Erwartet“ mit der Zeile „1× Betreuungsgruppe“, darunter „Wer: Rotkreuz Kreisverband 2/20-1“, Stufe „Zugesagt“, Eintreffen und dem Knopf „Eintreffen buchen“](../bilder/meldebild/meldebild-erwartet.png)

2. Den Titel der Zeile anklicken, um die Nachforderung im Modul Nachforderungen zu öffnen.
3. Sind die Kräfte da, „Eintreffen buchen“ an ihrer Zeile wählen und im Dialog das Eintreffen
   bestätigen (Kapitel [Nachforderungen](nachforderung.md)). Danach verlässt die Zeile den Block,
   und die Einheit steht in der Liste.

Dieselben Zeilen stehen unter den Seiten „Einheiten“ und „Fahrzeuge“, dort je Rufname der
Zusage (Kapitel [Einheiten](einheiten.md) und [Fahrzeuge](fahrzeuge.md)). Ist nichts zugesagt
oder unterwegs, fehlt der Block.

### Die Personen ansehen

1. In der Werkzeugzeile „Personen“ wählen: die Liste aller Kräfte im Einsatz, gruppiert nach
   Einheit (Kapitel [Personal](personal.md)). Ohne Freigabe des Moduls Personal ist die Wahl
   gesperrt und nennt den Grund.

### Den Kräfteverlauf ansehen

1. In der Werkzeugzeile vorn „Verlauf“ wählen. Die Adresse trägt die Wahl (`?ansicht=verlauf`),
   ein Link führt also direkt hierher; „Liste“ oder „Abschnitte“ führt zurück. Sicht, Suche und
   Filter stehen im Verlauf nicht: Sie meinen den Stand jetzt, der Verlauf zeigt den ganzen
   Einsatz.
2. Oben stehen „Stärke jetzt“ mit „davon vor Ort“, der „Höchststand“ mit Uhrzeit und „Einheiten im
   Einsatz“ mit der Zahl der Einheiten, die bisher im Einsatz waren.
3. Im Feld „Kräfteverlauf“ zeigt die Linie oben die Stärke vom ersten Beginn bis jetzt, hell
   hinterlegt der Teil vor Ort. Darunter steht je Einheit eine Zeile: hell „alarmiert“ bis zum
   Eintreffen, dunkel „vor Ort“, gestrichelt, solange sie im Einsatz ist; rechts „abgelöst …“,
   „entlassen …“ oder „im Einsatz“. Mit dem Zeiger, einem Tippen oder den Pfeiltasten liest man
   je volle Stunde, am Beginn und jetzt die Stärke, vor Ort, alarmiert und die Zahl der
   Einheiten ab.

   ![Feld „Kräfteverlauf“: oben die Stärkelinie mit hell hinterlegtem Teil vor Ort, darunter je Einheit eine Zeile, hell alarmiert und gestrichelt noch im Einsatz, rechts „im Einsatz“](../bilder/meldebild/kraefteverlauf.png)

4. Unter „Ereignisse der Einheiten“ stehen Alarmierung, Eintreffen, Ablösung und Entlassung jeder
   Einheit, das jüngste oben, mit dem Sprung der Stärke („+12“) und der Stärke danach. Den Namen
   anklicken, um den Seitenblick der Einheit zu öffnen. Drucken druckt in dieser Ansicht den
   Verlauf statt des Meldeblatts.

Die Zahlen kommen aus der Zeitachse der Kräfte (unten „Wie die Zeitachse entsteht“): die Stärke aus
den Perioden der Personen, die Zeilen aus denen der Einheiten. Ohne Freigabe des Moduls Personal
stehen die Einheiten trotzdem da, die Stärke heißt dann „Personal nicht freigegeben“.

### Eine Einheit im Seitenblick ansehen

1. In der Liste die Zeile oder den Namen der Einheit anklicken, auf dem Handy „Ansehen“ auf ihrer
   Karte; nach Abschnitten ihre Karte. Mit der Tastatur auf den Namen gehen und Enter drücken. Der
   Seitenblick öffnet sich rechts, auf dem Handy über die ganze Breite. Ein Eintrag unter „Braucht
   Aufmerksamkeit“ öffnet ihn ebenso.
2. Oben „Lage“, „Auftrag“, „Kräfte“, „Rückmeldung“ mit Zeit und Meldeweg der letzten und „Im
   Einsatz“ lesen, darunter die „Hinweise“ der Einheit.
3. Darunter lesen, was zu ihr gehört: „Fahrzeuge“ mit Besatzung („Ist … · Soll …“), den Personen
   darauf und der Beladung; „Ohne Fahrzeug“ mit ihrem Personal, das auf keinem ihrer Fahrzeuge
   sitzt; „Material“; „Untereinheiten“. Vor jeder Person steht ihre Stärkeposition („F“, „UF“,
   „M“, ohne Position „–“), vor dem Einheitsführer zusätzlich „EF“.

   ![Seitenblick des Sanitätszugs mit Lage, Auftrag, Kräften, Rückmeldung, Einsatzdauer und seinen Fahrzeugen mit Besatzung](../bilder/meldebild/meldebild-seitenblick.png)

4. Auf eine Untereinheit klicken, um zu ihrem Seitenblick zu wechseln; auf den Funkrufnamen eines
   Fahrzeugs oder den Namen einer Person, um ihn hervorgehoben in seiner Liste zu öffnen; auf „In
   Einheiten öffnen“, um die Einheit in ihrem Modul zu öffnen.

### Die Rückmeldung einer Einheit erfassen

Für Einsatzverwaltung, Führungspersonal und Mitarbeit, solange der Einsatz läuft:

1. In der Liste auf „Keine Rückmeldung“ oder „überfällig …“ in der Spalte „Rückmeldung“ klicken.
   Im Seitenblick steht „Rückmeldung erfassen“ am Hinweis der Einheit, ohne Hinweis am Feld
   „Rückmeldung“.
2. Der Dialog „Rückmeldung Sanitätszug“ ist vorbelegt: die Einheit als Absender mit ihrem
   Funkrufnamen, Art „Rückmeldung“, über Funk, Inhalt „Lage unverändert“. Hat sich etwas
   geändert, den Inhalt überschreiben.
3. „Erfassen“ wählen. Die Meldung steht im Modul Meldungen, die Spalte zeigt „gerade eben“, und
   der Hinweis verschwindet. Lehnt der Server ab, bleibt der Dialog offen und nennt den Grund.

Ohne Recht ist „Rückmeldung erfassen“ gesperrt und nennt den Grund, etwa „Einsatz abgeschlossen“.

### Den Status eines Fahrzeugs im Seitenblick setzen

Für Einsatzverwaltung und Führungspersonal:

1. Den Seitenblick der Einheit öffnen.
2. Unter „Fahrzeuge“ auf den Status des Fahrzeugs rechts in seiner Zeile klicken. Das Menü nennt
   oben den Funkrufnamen.
3. Den neuen Status wählen, etwa „S4 · Am Einsatzort“. Die Zeile zeigt ihn sofort, „Lage“ der
   Einheit folgt.
4. Unten erscheint kurz „85-1: S2 → S4 · Rückgängig“. „Rückgängig“ stellt den Status davor wieder
   her, wie in der Fahrzeugliste (Kapitel [Fahrzeuge](fahrzeuge.md)). Lehnt der Server den Wechsel
   ab, springt der Status zurück, und der Grund steht unter dem Fahrzeug.

### Den Status von Material im Seitenblick setzen

Für Einsatzverwaltung und Führungspersonal:

1. Den Seitenblick der Einheit öffnen.
2. Unter „Material“ oder in der Beladung eines Fahrzeugs auf den Status des Postens rechts in
   seiner Zeile klicken und den neuen wählen, etwa „defekt“.
3. Steht bei den „Hinweisen“ der Einheit „Desinfektion nötig“ an einem Posten, „Desinfektion
   erfassen“ wählen, sobald er desinfiziert ist. Der Posten steht wieder auf „einsatzbereit“,
   und der Hinweis verschwindet.
4. Unten erscheint kurz die Quittung, etwa „Sanitätsrucksack: Desinfektion nötig → einsatzbereit ·
   Rückgängig“. „Rückgängig“ stellt den Status davor wieder her, wie in der Materialliste (Kapitel
   [Material](material.md)). Lehnt der Server den Wechsel ab, springt der Status zurück, und der
   Grund steht unter dem Posten, nach „Desinfektion erfassen“ auch beim Hinweis.

Ohne Recht steht der Status als Wort da, und „Desinfektion erfassen“ ist gesperrt und nennt den
Grund, etwa „Einsatz abgeschlossen“.

### Die Besatzung eines Fahrzeugs aus dem Seitenblick erfassen

Für Einsatzverwaltung und Führungspersonal:

1. Den Seitenblick der Einheit öffnen. Ein Fahrzeug ohne erfasste Besatzung trägt unter seinem
   Namen „Besatzung erfassen ›“.
2. „Besatzung erfassen ›“ wählen. Die Fahrzeugliste öffnet sich, beim Fahrzeug ist „Details“
   aufgeklappt, und die Auswahl „Kraft zur Besatzung …“ wartet auf die Eingabe (Kapitel
   [Fahrzeuge](fahrzeuge.md)).

### Die Kräfteübersicht in den Lagebericht übernehmen oder drucken

1. Die Kräfteübersicht wie gewünscht eingrenzen.
2. Im Kopf der Seite „In Lagebericht übernehmen“ wählen; auf dem Handy und in der Bediendichte
   „Komfortabel“ oder „Handschuh“ steht der Punkt im Menü „⋮“ (Weitere Aktionen zur
   Kräfteübersicht). Die App legt aus der Auswahl einen Lagebericht
   „Kräfteübersicht“ mit Datum-Zeit-Gruppe an und öffnet ihn. Er ist nach Abschnitten gegliedert,
   darin wie die Kräfteübersicht: Einheit, Fahrzeuge mit Besatzung und „Beladung“, „Ohne Fahrzeug“,
   „Material“ mit Posten und Ausfall, Untereinheiten. Ohne Eingrenzung folgen darunter
   „Entlassen“ mit den entlassenen Personen und Fahrzeugen und „Aus dem Einsatz genommen“ mit dem
   herausgenommenen Material, jeder Eintrag mit Datum-Zeit-Gruppe.
3. Für Papier „Drucken / als PDF“ wählen, an derselben Stelle. Gedruckt wird der ganze Kräftebaum
   mit Fahrzeugen, Besatzung, Personal und Material, je Einheit mit Status, Seit, Rückmeldung,
   Auftrag, Stärke, Abschnitt und Einsatzdauer. Der Kopf heißt „Kräfteübersicht“ und nennt Stand,
   Umfang und die gewählte Auswahl. In der Spalte „Status“ steht bei einer hervorgehobenen Einheit
   der Grund als rotes Etikett, etwa „1 Ausfall“, „1 Ausfall Material“ oder „keine
   Rückmeldung“
   (Hintergrund, „Ausfall“).

„In Lagebericht übernehmen“ erscheint nur mit dem Schreibrecht in „Lageberichte“.

### Die Zeitachse einer Kraft ansehen

1. Unter „Einheiten“ eine Einheit öffnen und zum Paneel „Zeitachse“ gehen. Für eine Person in der
   Ansicht „Personen“ ihren Namen wählen; ihre Ansicht trägt dasselbe Paneel.
2. Die Dauerzeile lesen, etwa „Im Einsatz 4 h 47 min · seit Alarmierung 07:24 · gesamt 4 h 47 min“. Nach
   einer Entlassung oder Ablösung steht dort die Ruhezeit.

   ![Paneel „Zeitachse“ einer Einheit mit Dauerzeile, Alarmierung, Eintreffen und einem gestrichenen Eintreffen mit Grund](../bilder/meldebild/zeitachse.png)

3. Darunter die Ereignisse nach Zeit lesen, jedes mit seiner Herkunft: „aus Status“, „über Einheit
   «…»“, „aus Ablösung“ oder „nachgetragen“. Gestrichene bleiben durchgestrichen mit Grund stehen.

### Ein Ereignis nachtragen

Für Einsatzverwaltung und Führungspersonal:

1. Im Paneel „Zeitachse“ „Nachtragen“ wählen.
2. Unter „Ereignis“ Alarmierung, Eintreffen oder Entlassung wählen.
3. Den „Zeitpunkt“ prüfen; er steht auf jetzt und darf nicht in der Zukunft liegen. Bei Bedarf eine
   „Notiz (optional)“ eingeben.

   ![Dialog „Zeitachse nachtragen: Betreuungsgruppe“ mit Ereignis „Eintreffen“, Zeitpunkt und Notiz](../bilder/meldebild/zeitachse-nachtragen.png)

4. „Nachtragen“ wählen.

### Eine ganze Einsatzperiode nachtragen

Für Einsatzverwaltung und Führungspersonal:

1. Im Paneel „Zeitachse“ „Periode nachtragen“ wählen.
2. Im Dialog „Periode nachtragen: …“ „Alarmierung“ oder „Eintreffen“ eintragen, oder beides, und
   die „Entlassung“. Die Felder stehen leer; keine Zeit darf in der Zukunft liegen. Bei Bedarf
   eine „Notiz (optional)“ eingeben.
3. „Nachtragen“ wählen. Lehnt die App ab, steht der Grund im Dialog.

### Einen Zeitpunkt berichtigen

Für Einsatzverwaltung und Führungspersonal:

1. Am Ereignis mit der falschen Zeit „Zeit berichtigen“ wählen.
2. Im Dialog „Zeit berichtigen: …“ den „Zeitpunkt“ ändern; er steht auf der bisherigen Zeit und
   darf nicht in der Zukunft liegen. Einen „Grund“ eingeben; ohne Grund lässt sich nicht
   berichtigen.

   ![Dialog „Zeit berichtigen: Rettungsstaffel“ mit dem bisherigen Eintreffen, Zeitpunkt und Grund](../bilder/meldebild/zeitachse-berichtigen.png)

3. „Berichtigen“ wählen. Das alte Ereignis bleibt durchgestrichen mit Grund stehen, das neue steht
   mit „nachgetragen“ an seiner Zeit. Lehnt die App ab, steht der Grund im Dialog.

### Ein Ereignis streichen

Für Einsatzverwaltung und Führungspersonal:

1. Am falschen Ereignis „Streichen“ wählen.
2. Im Dialog „Ereignis streichen“ einen „Grund“ eingeben; ohne Grund lässt sich nicht streichen.
3. „Streichen“ wählen. Das Ereignis bleibt durchgestrichen mit Grund sichtbar.

## Hintergrund

### Woher der Status einer Einheit kommt

Hat eine Einheit Fahrzeuge, folgt ihr Status deren FMS-Status. Stehen die Fahrzeuge verschieden,
nennt „Lage“ den häufigsten und zählt die übrigen dazu, etwa „Am Einsatzort, 1 Fz auf Anfahrt“.
Ein nicht einsatzbereites Fahrzeug zählt dort nicht mit; es steht als Ausfall unter „Braucht
Aufmerksamkeit“. Im Druck steht „gemischt“ mit der Verteilung, etwa „1× S3 · 1× S4“. Nur eine Einheit ohne
Fahrzeug bekommt einen Status von Hand: Einsatzverwaltung und Führungspersonal wählen ihn im
Seitenblick unter „Status“ aus dem FMS-Katalog, „kein Status“ entfernt ihn. Den Status eines
Fahrzeugs setzen sie im Seitenblick an seiner Zeile, in der Fahrzeugliste oder im FMS-Tableau; alle
drei gehen denselben Weg. Solange ein Wechsel läuft, nimmt der Seitenblick keinen zweiten an.
Jeder Wechsel steht im Einsatztagebuch, und „Seit“ im Druck zeigt, seit wann er gilt.

### Stärke und Besatzung

Die Stärke einer Einheit zählt ihr eigenes Personal und das aller Untereinheiten, die unter ihr
stehen; jede Untereinheit nennt ihre eigene. Steht eine Untereinheit selbst in einem anderen
Abschnitt als ihre Einheit, etwa eine Gruppe des Zugs an einer UHS, steht sie als eigene Zeile mit
dem Namen des Zugs, etwa „aus Sanitätszug“, und zählt dort, nicht beim Zug. Die obersten Zeilen
ergeben zusammen die Stärke im Kopf. Jede Kraft zählt
einmal, bei ihrer Einheit, auch wenn sie auf dem Fahrzeug einer anderen Einheit sitzt: dann steht
sie unter „Ohne Fahrzeug“ ihrer Einheit mit dem Zusatz „fährt auf …“. Die Besatzung „Ist“ eines
Fahrzeugs zählt dagegen jede Kraft darauf, auch die anderer Einheiten, und nennt sie, etwa „davon 1
aus Rettungsstaffel“. Das „Soll“ kommt aus dem Fahrzeugstamm (Kapitel [Fahrzeuge](fahrzeuge.md)).

Status, Mittelverteilung und Hinweise bleiben bei der eigenen Zeile: ein Ausfall in einer
Untereinheit steht nur bei ihr. Material, das defekt, verbraucht, „Desinfektion nötig“ oder
aufgebraucht ist, steht als Hinweis bei der Einheit, an der es liegt; ein Ausfall in der Beladung
bei der Einheit des Fahrzeugs. Der Hinweis verschwindet, sobald der Posten im Seitenblick oder in
der Materialliste wieder auf „einsatzbereit“ steht; eine eigene Buchung für die Desinfektion gibt
es nicht, „Desinfektion erfassen“ ist dieser Statuswechsel. Die Gruppen „Material“ und „Beladung“
zählen nur ihre eigenen Posten. Der
Filter „Abschnitt“ richtet sich nach dem Abschnitt, in dem eine Einheit steht: ihrem eigenen, sonst
dem ihrer Einheit. Eine Untereinheit ohne eigenen Abschnitt bleibt so unter ihrer Einheit, eine mit
anderem Abschnitt erscheint nur bei diesem. Ein gewählter Abschnitt gilt samt seinen
Unterabschnitten, wie die Zeile des Abschnitts im [Überblick](ueberblick.md) zählt; ein
Unterabschnitt lässt sich einzeln wählen. Beladung
zählt beim Abschnitt der Einheit ihres Fahrzeugs; Material an einer UHS oder in einem
Bereitstellungsraum fällt bei einem gewählten Abschnitt heraus.

### Ausfall

Als Ausfall zählen die Personen und Fahrzeuge einer Einheit, deren Status in der Kategorie „nicht
verfügbar“ steht; mit dem mitgelieferten Katalog Personen in „Pause“ oder „abgemeldet“ und
Fahrzeuge in „6 – Nicht einsatzbereit“. Welcher Status welche Kategorie hat, legt die Organisation
in den Stammdaten fest (Kapitel [Stammdaten](stammdaten.md)). Entlassene zählen nicht. Unter
„Braucht Aufmerksamkeit“ steht jeder Ausfall einzeln mit seinem Namen. Das rote Etikett „n Ausfall“
im Druck und im Überblick zählt sie zusammen; es entfällt, wenn die Einheit selbst auf „nicht
verfügbar“ steht, denn das nennt schon ihr Status. „n Ausfall Material“ zählt die Materialposten
(nicht die Mengen) an der Einheit und in der Beladung ihrer Fahrzeuge, die defekt, verbraucht,
„Desinfektion nötig“ oder aufgebraucht sind.

### Zulauf aus Nachforderungen

Der Zulauf zählt nicht in die Stärke, die Einheiten oder das Personal: zugesagte Kräfte sind
angekündigt, nicht da. Angeforderte stehen nur im Text, nicht in der Zahl. Eingetroffene,
abgelehnte und zurückgezogene Nachforderungen fallen heraus; eingetroffene Kräfte erscheinen in
der Liste, sobald sie als Einheit übernommen sind (Kapitel [Nachforderungen](nachforderung.md)).
Ohne Anzahl zählt eine Nachforderung als 1. Ist das erwartete Eintreffen verstrichen, steht
„überfällig“ dahinter, und die Kennzahl ist hervorgehoben; den Eingang „Nachforderung
überfällig“ dazu beschreibt das Kapitel [Nachforderungen](nachforderung.md). Bei einem
gesetzten Filter entfällt der Zulauf, weil er zu keiner Auswahl gehört.

Der Block „Erwartet“ rechnet mit denselben Regeln wie der Zulauf, zeigt aber nur Zugesagtes und
Unterwegs Gemeldetes, je Nachforderung eine Zeile mit dem, was noch kommt: Die Anzahl abzüglich
der schon als Einheit übernommenen. Auch er geht in keine Zahl der Seite ein, weder in die
Stärke noch in Kennzahlen, Sichten oder „Braucht Aufmerksamkeit“, und steht nicht im Druck. Bei
einem gesetzten Filter entfällt er wie der Zulauf.

### Rückmeldung und Frist

Als Rückmeldung zählt jede Meldung, die an die Einheit gebunden ist, gleich welcher Art. Ist die
letzte älter als die Frist, steht in der Spalte „Rückmeldung“ in Rot „überfällig“ mit der Zeit seit
Ablauf der Frist, und die Einheit steht unter „Braucht Aufmerksamkeit“. Hat sich eine Einheit noch
nie zurückgemeldet, läuft die Frist ab ihrem Eintreffen im laufenden Einsatzabschnitt der
Kräfte-Zeitachse: bis zum Ablauf steht „Keine Rückmeldung“, danach „überfällig“ wie nach einer
Rückmeldung. Ohne Eintreffen, etwa nur alarmiert, bleibt es bei „Keine Rückmeldung“. Die Frist beträgt
60 Minuten, solange nichts anderes eingestellt ist. Einsatzverwaltung und Führungspersonal ändern sie
in den Einstellungen des Einsatzes unter „Verhalten & Automatik“, Feld „Rückmeldefrist Einheiten
(Minuten)“. In der Verwaltung unter „Einsatz-Vorgaben“ steht dasselbe Feld als Vorgabe der
Organisation; sie gilt für jeden Einsatz ohne eigene Frist. Wird die letzte Rückmeldung einer
Einheit überfällig, bekommen alle, die Meldungen bearbeiten, einmal den Eingang „Rückmeldung
überfällig“ mit der Einheit; erst eine neue Rückmeldung, die wieder überfällig wird, meldet erneut.
Der Eingang öffnet den Seitenblick der Einheit, wo „Rückmeldung erfassen“ bereitsteht; ist die
Kräfteübersicht im Einsatz ausgeblendet oder die Einheit inzwischen aufgelöst, öffnet er die
Einheit im Modul Einheiten. Ebenso meldet
sich eine Einheit ohne jede Rückmeldung einmal, sobald die Frist ab ihrem Eintreffen abläuft; ein
neues Eintreffen, etwa nach Ablösung oder Entlassung, meldet wieder. Aufgelöste Einheiten melden
nichts.

### Wie die Zeitachse entsteht

- **Aus dem Status:** ein Statuswert im Fahrzeug- oder Personal-Status der Stammdaten kann über
  sein „Zeitachsen-Ereignis“ ein Ereignis auslösen. Eine neue Organisation bringt das für Personal
  mit: „alarmiert“ (Alarmierung), „im Einsatz“ (Eintreffen) und „abgemeldet“ (Entlassung); die
  mitgelieferten Fahrzeug-Status tragen keines. Bei einer Einheit zählt das erste Fahrzeug, das
  einen solchen Status meldet; die Entlassung erst, wenn alle ihre laufenden Fahrzeuge einen Status
  mit dem Ereignis Entlassung tragen.
- **Über die Einheit:** ein Ereignis der Einheit gilt auch für die Personen, die ihr in diesem
  Augenblick zugeordnet sind. Eine Streichung an der Einheit streicht diese Einträge mit, außer
  bei einer Person, die inzwischen entlassen ist: ihre Zeitachse bleibt, wie sie ist, und wird bei
  Bedarf an der Person selbst berichtigt.
- **Aus der Ablösung:** der Vollzug einer Ablösung beendet den Einsatzabschnitt der abgelösten
  Einheit. Dieses Ereignis lässt sich nicht streichen, nur mit der Rücknahme des Vollzugs aufheben
  (Kapitel [Ablösung](abloesung.md)).
- **Am Bereitstellungsraum:** „Eintreffen buchen“ trägt bei einer Einheit das Eintreffen ein,
  wenn sie in ihrem laufenden Einsatzabschnitt noch nicht eingetroffen ist, auch bei einer dort
  unangemeldet erfassten Einheit (Kapitel
  [Bereitstellungsräume](bereitstellungsraeume.md)). „zuweisen“ trägt nichts ein.
- **Nachgetragen:** von Hand, mit Eintrag im Einsatztagebuch. Ein Nachtrag an einer Einheit gilt
  ebenfalls für ihre jetzt zugeordneten Personen.

Ereignisse werden nie geändert oder gelöscht, nur gestrichen. Die Streichung ist endgültig.

### Berichtigen statt streichen und nachtragen

„Zeit berichtigen“ streicht das alte Ereignis und trägt eines derselben Art zur neuen Zeit nach, in
einem Schritt und mit einem Eintrag im Einsatztagebuch, etwa „Zeitachse: Einheit
«Rettungsstaffel» eingetroffen berichtigt von … auf … — Grund: …“. Betrifft die Berichtigung eine
Schicht der Ablösung, kommen deren Einträge dazu. Die Notiz des alten Ereignisses
geht mit. Geprüft wird nur das Ergebnis: Ein Eintreffen, mit dem ein Einsatzabschnitt beginnt,
lässt sich so verschieben, obwohl es sich allein weder streichen noch davor nachtragen ließe. Passt
das Ergebnis nicht in die Reihenfolge, etwa eine Alarmierung nach dem Eintreffen, lehnt die App ab
und ändert nichts.

An einer Einheit ändern sich die Einträge der Personen mit, die das alte Ereignis über die Einheit
tragen; wer erst später zur Einheit kam, bekommt keins, und bei einer inzwischen entlassenen
Person bleibt der Eintrag wie bei der Streichung stehen. Passt das Ergebnis bei einer dieser
Personen nicht, nennt die App sie und ändert nichts. Ereignisse aus der Ablösung lassen sich nicht
berichtigen. Zur Schicht der Ablösung wirkt die Berichtigung wie eine Streichung mit anschließendem
Nachtrag (Kapitel [Ablösung](abloesung.md)).

### Eine Periode in einem Schritt

„Periode nachtragen“ trägt Alarmierung und Eintreffen (oder eines davon) und die Entlassung in einem
Schritt nach, mit einem Eintrag im Einsatztagebuch, etwa „Zeitachse: Einheit «Rettungsstaffel»
Einsatzperiode nachgetragen: alarmiert …, eingetroffen …, entlassen …“. Die Notiz steht am ersten
Ereignis. Geprüft wird nur das Ergebnis: Eine abgeschlossene Periode lässt sich so auch vor eine
laufende setzen, wo eine einzelne Alarmierung als zweite der laufenden Periode gälte. Die neue
Periode muss für sich stehen; liegt ein bestehendes Ereignis darin oder schlösse ihre Entlassung
eine andere Periode, lehnt die App ab und ändert nichts. Ebenso, wenn die Alarmierung nach dem
Eintreffen oder die Entlassung nicht nach dem Beginn liegt.

An einer Einheit gilt die Periode wie ein Nachtrag auch für die jetzt zugeordneten Personen. Eine
Person, zu deren Zeitachse sie nicht passt, bekommt keinen ihrer Einträge, auch nicht einen Teil.
Eine Schicht der Ablösung beginnt dadurch nicht. Die Entlassung beendet eine laufende Schicht nur,
wenn danach keine Periode mehr offen ist.

### Einsatzdauer und Ruhezeit

Die Einsatzdauer zählt ab der Alarmierung, fehlt sie, ab dem Eintreffen. „gesamt“ addiert alle
Einsatzabschnitte der Kraft, „Ruhe“ zählt seit dem Ende des letzten. Ohne Ereignis steht keine Zahl,
sondern „—“. Die Dauer erscheint im Seitenblick der Kräfteübersicht und im Druck unter
„Im Einsatz“, bei Einheiten und Personen im
Paneel „Zeitachse“ ihrer Ansicht und in der Ansicht „Personen“ in den Spalten „Im Einsatz“ und „Ruhe“
(diese unter „Spalten“).

Unter „Im Einsatz“, auch in der Ansicht „Personen“, steht neben der Zahl
ein Wort, wenn eine Kraft die Grenzwerte des Schichtplans reißt (Kapitel [Ablösung](abloesung.md)):
Höchstdienst und Mindestruhe des Einsatzes, ohne eigenen Wert 12 h und 8 h. Der Plan prüft mit
denselben Werten. Einsatzverwaltung und Führungspersonal legen sie in den Einstellungen des Einsatzes
fest, Reiter „Ablösung“, unter „Dienst und Ruhe“ (Kapitel
[Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)). Eine Änderung stuft die
Kräfte sofort neu ein, ohne Neuladen.

- **„zu lang“:** Die Kraft ist länger als der Höchstdienst im Dienst. Gezählt wird ab dem Beginn
  des Einsatzabschnitts, mit dem ihr Dienst begann: Eine Pause, die kürzer als die Mindestruhe war,
  zählt mit. Die Zahl daneben bleibt die Dauer des laufenden Abschnitts.
- **„Ruhe zu kurz“:** Die Kraft ist wieder im Einsatz, obwohl ihre Ruhe davor kürzer als die
  Mindestruhe war.

Wer mit der Maus auf die Zelle zeigt, liest die Begründung, etwa „Im Dienst seit 08:00: 14 h 30 min,
Höchstwert 12 h · Ruhe davor 2 h, Mindestruhe 8 h“. Die Spalte „Ruhe“ bleibt ohne Wort, denn
wer ruht, braucht nichts. Ohne Ereignis, nach der Entlassung und solange die Grenzwerte nicht
geladen sind, steht kein Wort.

Bei Einheiten steht die Einstufung zusätzlich in der Zeile „Handlungsbedarf“ als „zu lang: …“ und „Ruhe
zu kurz: …“ in Gelb (Kapitel [Überblick](ueberblick.md)); aufgelöste Einheiten nicht. Wird die
laufende Dienststrecke einer Einheit länger als der Höchstdienst, bekommen alle, die das Modul
Ablösung sehen, einmal je Strecke den Eingang „Dienst zu lang“ mit der Einheit; erst eine neue
Strecke nach ausreichender Ruhe meldet wieder (Kapitel [Ablösung](abloesung.md)). „Öffnen“ führt
zur laufenden Schicht; läuft keine, in den Seitenblick der Einheit in dieser Übersicht. „Ruhe zu kurz“
bringt keinen Eingang, nur den Eintrag in „Handlungsbedarf“.

In der Kräfteübersicht steht die Einstufung einer Einheit außerdem als gelber Hinweis unter
„Braucht Aufmerksamkeit“, in der Spalte „Lage“ und im Seitenblick, etwa „Dienst zu lang, 13 h
20 min“; die Sicht „Aufmerksamkeit“ zeigt genau die Einheiten, die „Handlungsbedarf“ unter „zu lang“
und „Ruhe zu kurz“ nennt. Wie jeder gelbe Hinweis gibt sie der Zeile links einen gelben Rand;
Zahlen und Meldeblatt bleiben davon unberührt. Im Seitenblick
trägt der Hinweis „Ablösung planen“: es führt zur laufenden Schicht der Einheit, auch zu der, die
eine Untereinheit von ihrer Einheit erbt; läuft keine, zu „Ohne Schicht“ in der Ablösung. Ohne
Freigabe der Ablösung ist der Knopf gesperrt und nennt den Grund.

### Rechte

Die Kräfteübersicht zeigt die Daten aus den Modulen Einheiten und Personal, soweit diese freigegeben sind.
Fehlt die Freigabe für Einheiten, Personal oder Fahrzeuge, steht deren Kennzahl als „—“ mit „Modul
… gesperrt“ darunter; ohne Personal ist so auch die Stärke unbekannt. Fehlen Personal, Fahrzeuge,
Material oder Einsatzabschnitte, nennt die Werkzeugzeile sie, etwa „Module Fahrzeuge und Material
gesperrt“. Ohne Einheiten steht der Grund in der Liste, statt eines leeren Einsatzes. Fehlt eines
dieser Module, ist „In Lagebericht übernehmen“ gesperrt, weil der Bericht sonst falsche Zahlen
trüge oder Abschnitte verlöre. Ohne das Modul Aufträge steht statt des Auftrags „Modul Aufträge gesperrt“. Den Zulauf sieht nur, wer auch das Modul
Nachforderungen lesen darf; sonst fehlt die Kennzahl ganz, ebenso der Block „Erwartet“.
„Eintreffen buchen“ ist ohne Schreibrecht im Einsatz gesperrt und nennt den Grund, etwa
„Einsatz abgeschlossen“. Status setzen, nachtragen, eine Periode
nachtragen, Zeit berichtigen, streichen und in den Lagebericht übernehmen dürfen Einsatzverwaltung und Führungspersonal, solange der Einsatz läuft
(Kapitel [Rechte im Einsatz](rechte-im-einsatz.md)). Eine Rückmeldung erfasst auch die Mitarbeit;
ohne das Modul Meldungen gibt es weder den Hinweis noch „Rückmeldung erfassen“.

### Ohne Netz

Kräfteübersicht und Zeitachse bleiben mit dem zuletzt geladenen Stand lesbar. Status setzen, Nachtragen,
Periode nachtragen, Zeit berichtigen und Streichen brauchen das Netz (Kapitel [Ohne Netz](ohne-netz.md)).
Eine Rückmeldung lässt sich auch ohne Netz erfassen; sie geht raus, sobald das Netz zurück ist, und
steht bis dahin im Modul Meldungen unter „Nicht gesendet“.
