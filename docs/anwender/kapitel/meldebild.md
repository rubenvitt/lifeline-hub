---
titel: Kräfte und Kräfte-Zeitachse
gruppen: [fuehrung]
reihenfolge: 200
quellen: [frontend/src/pages/KraefteuebersichtPage.tsx, frontend/src/kraefte/tafel/, frontend/src/kraefte/kraeftebaumKern.ts, frontend/src/kraefte/KraeftebaumZelle.tsx, frontend/src/kraefte/meldebildRaster.ts, frontend/src/kraefte/NichtUebernommenMarke.tsx, frontend/src/kraefte/meldebild/, frontend/src/kraefte/verlauf/, frontend/src/kraefte/useFahrzeugStatusWechsel.ts, frontend/src/kraefte/kraeftebild.ts, frontend/src/kraefte/materialPosten.ts, frontend/src/kraefte/MaterialAmOrt.tsx, frontend/src/kraefte/KraftZeitachse.tsx, frontend/src/kraefte/zeitachse.ts, frontend/src/kraefte/DauerMitEinstufung.tsx, frontend/src/meldungen/rueckmeldung.ts, frontend/src/pages/einstellungen/EinsatzVerhalten.tsx, frontend/src/pages/einstellungen/EinsatzDefaults.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/queryKeys.ts, src/zeitachse/, src/routes/zeitachse.rs, src/meldung/mod.rs, src/einsatz/effektiv.rs, src/auth/bootstrap.rs, frontend/src/kraefte/entlassene.ts, frontend/src/kraefte/EntlassenBlock.tsx, frontend/src/kraefte/materialVerdichtungKern.ts, src/personal/mod.rs, src/fahrzeug/mod.rs, frontend/src/kraefte/zulauf.ts, frontend/src/kraefte/erwartet.ts, frontend/src/kraefte/ErwartetBlock.tsx, src/meldung/rueckmeldung.rs, src/abloesung/kopplung.rs, src/benachrichtigung/text.rs]
---

## Überblick

Die Seite **Kräfte** zeigt auf einen Blick, was an Kräften im Einsatz ist. Oben stehen die Stärke
und sechs Fragen der Führung mit ihrer Zahl, darunter die Tafel: je Einsatzabschnitt eine Spalte,
je Einheit eine Karte mit Lage, Auftrag, Hinweisen, Fahrzeugen und Besatzung. Im Kopf wechselt die
Seite zwischen den Ansichten „Tafel“, „Personen“ (alle Kräfte als Liste, Kapitel
[Personal](personal.md)) und „Verlauf“. Ein Klick auf eine Einheit öffnet ihren Arbeitsplatz
(Kapitel [Einheiten](einheiten.md)); einen kurzen Blick auf sie gibt der Seitenblick am rechten
Rand. Die Seite dient dem Lagevortrag und der Frage, wo etwas fehlt. Gedruckt zeigt sie die ganze
Gliederung mit Fahrzeugen, Besatzung und Material.

Die **Kräfte-Zeitachse** hält je Einheit und Person fest, wann sie alarmiert wurde, eingetroffen
ist, abgelöst oder entlassen wurde. Aus ihr rechnet die App Einsatzdauer und Ruhezeit.

Beides liest, wer die Module Einheiten und Personal sieht; Einsatzverwaltung und Führungspersonal
setzen Status, tragen nach und streichen.

## Abläufe

### Die Tafel lesen

1. Unter „Kräfte & Mittel“ die Seite „Kräfte“ öffnen.
2. Im Kopf lesen: die Stärke als „F/UF/M//Σ“ (Führer/Unterführer/Mannschaft//Summe, Kapitel
   [Zeiten und Kürzel](zeiten-und-kuerzel.md)) und die Zahl der Einheiten und Fahrzeuge, etwa
   „6 Einheiten · 9 Fahrzeuge“. Daneben wechselt „Tafel · Personen · Verlauf“ die Ansicht.
3. Darunter stehen die Fragen, je mit Zahl und einem kurzen Zusatz:
   - **Wer ist da**: Einheiten und Personen im Einsatz.
   - **Wer ist frei**: Einheiten, die selbst oder mit einem ihrer Fahrzeuge verfügbar sind, und
     Personen ohne Einheit.
   - **Ohne Rückmeldung**: Einheiten mit „Keine Rückmeldung“ oder überfälliger Rückmeldung.
   - **Ablösung fällig**: Einheiten mit „Dienst zu lang“ oder „Ruhe zu kurz“ (siehe
     „Einsatzdauer und Ruhezeit“).
   - **Ausfall**: Einheiten mit einem ausgefallenen Fahrzeug, einer ausgefallenen Person oder
     Material mit Ausfall.
   - **Erwartet**: was aus Nachforderungen zugesagt oder unterwegs ist, etwa „+2“.

   Kann die App eine Quelle nicht lesen (keine Freigabe, Laden, Fehler), steht statt der Zahl
   „—“ mit dem Grund, etwa „Meldungen nicht freigegeben“. Eine unbekannte Zahl ist nie 0.

4. In der Tafel steht je Einsatzabschnitt eine Spalte mit Namen, Lagezustand und Stärke, in der
   Reihenfolge der Abschnitte. Unterabschnitte stehen als Zwischenkopf in der Spalte ihres
   Abschnitts; ein Abschnitt ohne Einheit zeigt „keine Einheit“. Vorn steht „Ohne Abschnitt“,
   aber nur, wenn darin etwas steht: Einheiten ohne Abschnitt, „Nicht übernommen“, „Nicht
   eingeteilt“ (Fahrzeuge, Personal und Material ohne Einheit) und „Erwartet“. Bei vielen
   Abschnitten rollt die Tafel quer, die Spaltenköpfe bleiben beim Rollen stehen.

   ![Seite „Kräfte“ mit Stärke im Kopf, den sechs Fragen und der Tafel mit je einer Spalte pro Einsatzabschnitt](../bilder/meldebild/meldebild.png)

5. Je Karte lesen: Zeichen, Name und Stärke; „Lage“ in Worten, etwa „Am Einsatzort“, bei
   verschiedenen Fahrzeugen mit Zusatz wie „1 Fz auf Anfahrt“, darunter der laufende Auftrag;
   die Hinweise in Wort und Farbe, je mit ihrem Ausweg, etwa „Keine Rückmeldung“ mit
   „Rückmeldung erfassen“ oder „Dienst zu lang“ mit „Ablösung planen“; je Fahrzeug Kennung,
   FMS-Status und Besatzung mit Kurznamen, der Einheitsführer mit „EF“; „ohne Fz“ für Personal
   ohne Fahrzeug. Im Fuß steht die Rückmeldung, etwa „vor 12 min“, und das Menü „⋮“.
   Untereinheiten im selben Abschnitt stehen eingerückt in der Karte ihrer Einheit; ist eine in
   einen anderen Abschnitt abgestellt, steht sie dort als eigene Karte. „nicht übernommen“
   kennzeichnet eine Einheit, die ein Bereitstellungsraum unangemeldet gebucht hat und die noch
   niemand übernommen oder abgewiesen hat (Kapitel [Einheiten](einheiten.md)).
6. Den Namen einer Einheit anklicken, um ihren Arbeitsplatz zu öffnen (Kapitel
   [Einheiten](einheiten.md)); „Ansehen“ im Menü „⋮“ öffnet ihren Seitenblick.
7. „Einheit bilden“ oben im Kopf öffnet den Dialog „Einheit bilden“ (Kapitel
   [Einheiten](einheiten.md)); danach öffnet der Arbeitsplatz der neuen Einheit.

Material an einer UHS oder in einem Bereitstellungsraum steht nicht auf der Tafel; es zählt im
Modul [Material](material.md). Unter der Tafel stehen zugeklappt „Entlassen“ mit den entlassenen
Personen und Fahrzeugen, „Aufgelöst“ mit den aufgelösten Einheiten (der Name öffnet ihre lesende
Ansicht) und „Aus dem Einsatz genommen“ mit dem herausgenommenen Material, je mit ihrer Zahl.

Solange der Mauszeiger auf der Tafel steht oder ein Feld darin den Fokus hat, rückt keine Karte von
selbst: Neue Einheiten und Wechsel des Abschnitts, die andere eintragen, warten, und über den
Spaltenköpfen steht etwa „1 neuer Eintrag — anzeigen“. Ein Klick darauf zeigt sie; sobald der
Zeiger die Tafel verlässt, steht alles da.

### Eine Frage stellen

1. Eine Frage anklicken, etwa „Wer ist frei“. Die Frage ist gewählt, die Treffer auf der Tafel
   behalten ihre Farbe, alle übrigen Karten und Personen stehen gedämpft. Nichts verschwindet und
   nichts verschiebt sich.

   ![Tafel mit gewählter Frage „Wer ist frei“: freie Einheiten hervorgehoben, die übrigen gedämpft](../bilder/meldebild/meldebild-frage.png)

2. Eine andere Frage anklicken, um zu wechseln, oder dieselbe noch einmal, um die Wahl
   aufzuheben.

Die gewählte Frage steht in der Adresse der Seite; ein Lesezeichen oder ein Sprung aus einem Eingang,
etwa „Rückmeldung überfällig“, öffnet die Tafel mit dieser Frage. Beim Wechsel zu „Personen“ oder „Verlauf“
bleibt sie gewählt; in der Ansicht „Personen“ filtert sie die Liste, statt hervorzuheben (Kapitel
[Personal](personal.md)).

### Die Tafel am Tablet bedienen

In der Bediendichte „Komfortabel“ oder „Handschuh“ (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)):

1. Die Tafel mit dem Finger quer rollen. Sie rastet spaltenweise ein, etwa zweieinhalb Spalten
   stehen im Bild.
2. Unter der Tafel steht je Spalte ein Strich; blau sind die Spalten im Bild. Ein Tipp auf einen
   Strich holt seine Spalte nach links.

   ![Tafel in der Bediendichte „Handschuh“: Fragezeile mit „Wer ist frei“, „Ohne Rückmeldung“ und „Weitere Fragen“, darunter die eingerasteten Spalten und unter der Tafel je Spalte ein Strich](../bilder/meldebild/meldebild-tablet.png)

3. In der Fragezeile stehen nur „Wer ist frei“ und „Ohne Rückmeldung“ als eigene Felder. Das
   dritte Feld „Weitere Fragen“ nennt die übrigen vier mit ihrer Zahl und öffnet sie zur Wahl;
   eine gewählte steht darin zuerst und unterstrichen.
4. Umgegliedert wird hier nur über die Menüs: am Namen einer Person „In Einheit …“, an der Karte
   „⋮“ › „Abschnitt“ oder „Unterstellen unter …“ (siehe „Kräfte auf der Tafel umgliedern“).
5. „In Lagebericht übernehmen“ und „Drucken / als PDF“ stehen im Menü „⋮“ im Kopf der Seite.

### Kräfte auf der Tafel umgliedern

1. Eine Person in eine andere Einheit setzen: ihren Namen auf der Karte anklicken (oder mit der
   Tastatur darauf gehen und Enter drücken), „In Einheit …“ wählen und das Ziel anklicken: eine
   Einheit oder eines ihrer Fahrzeuge. Die Liste ist nach Abschnitten gegliedert, „Suchen“ grenzt
   sie ein. „Aus Einheit lösen“ stellt die Person unter „Nicht eingeteilt“, „Ansehen“ öffnet den
   Seitenblick ihrer Karte.
2. Einer Einheit einen Abschnitt geben: an ihrer Karte „⋮“ › „Abschnitt“ und den Abschnitt wählen;
   der jetzige trägt einen Haken, „Ohne Abschnitt“ steht zuletzt. Die Karte wandert in die Spalte
   des Abschnitts.
3. Eine Einheit einer anderen unterstellen: „⋮“ › „Unterstellen unter …“ und die Obereinheit
   wählen; „Keiner Einheit unterstellen“ hebt die Unterstellung auf.
4. Mit der Maus geht dasselbe per Ziehen: den Namen einer Person auf eine Karte, ein Fahrzeug oder
   „Nicht eingeteilt“ ziehen, den Kopf einer Karte in die Spalte eines Abschnitts. Gültige Ziele
   sind während des Ziehens gestrichelt umrandet. In der Bediendichte „Komfortabel“ oder
   „Handschuh“ rollt der Finger die Tafel; umgegliedert wird dort über die Schritte 1 bis 3.
5. Am Fuß der Tafel steht danach, was geschehen ist, etwa „Tim Exempel → Betreuungsgruppe“, mit
   „Rückgängig“. Die Zeile bleibt zehn Minuten stehen; „Rückgängig“ stellt den Stand davor wieder
   her. Hat inzwischen jemand anderes dieselbe Kraft umgesetzt, steht dort „Zwischenzeitlich
   geändert“ und nichts wird überschrieben.
6. „⋮“ › „Auflösen …“ fragt vorher, was frei wird: Personen und Fahrzeuge der Einheit stehen danach
   ohne Einheit, Untereinheiten rücken eine Ebene hoch.

Jeder Schritt steht als eine Zeile im Einsatztagebuch. Verlässt eine Person die Einheit, die sie
führt, endet ihre Führung; „Rückgängig“ setzt sie nicht wieder als Einheitsführer ein, die Zeile am
Fuß der Tafel sagt es vorher. Wer eine Person von einem Fahrzeug nimmt oder auf eines setzt,
braucht das Schreibrecht für Fahrzeuge; ohne dieses Recht stehen solche Ziele gesperrt mit Grund
da.

### Eine Einheit entlassen

1. An der Karte „⋮“ › „Entlassen …“ wählen, im Arbeitsplatz der Einheit „Entlassen“.
2. Die Rückfrage nennt, wer geht, etwa „3 Personen, 19-1 und 2 Materialposten verlassen den
   Einsatz.“ Untereinheiten gehen mit und werden mit aufgelöst, auch wenn sie in einer anderen
   Spalte stehen; die Rückfrage nennt sie mit Namen.
3. „Entlassen“ bestätigen. Alle Kräfte stehen danach unter „Entlassen“, die Einheiten unter
   „Aufgelöst“.
4. Am Fuß der Tafel steht etwa „Betreuungsgruppe entlassen“ mit „Rückgängig“. Zehn Minuten
   lang holt „Rückgängig“ die Einheiten mit ihren Kräften, Fahrzeugen, Material, Führung und
   Sprechgruppen zurück; das kann nur, wer entlassen hat.

Nicht zurück kommen ein Platz im Bereitstellungsraum, eine laufende Schicht und gekoppelte Geräte;
die Zeile nennt sie, ebenso Kräfte, die inzwischen anders gebunden sind. Fehlt das Schreibrecht für
Personal, Fahrzeuge oder Material der Einheit, ist „Entlassen“ gesperrt und die Rückfrage nennt den
Grund.

### Erwartete Kräfte sehen und ihr Eintreffen buchen

1. In der Spalte „Ohne Abschnitt“ unter „Erwartet“ lesen, oder die Frage „Erwartet“ wählen. Je
   zugesagter oder unterwegs gemeldeter Nachforderung steht eine Karte: was noch kommt, etwa
   „2× RTW“, darunter der Status und die Rufnamen der Zusage, die noch keine Einheit sind,
   „Eintreffen“ mit der erwarteten Zeit, „überfällig“, wenn sie verstrichen ist, und das Ziel,
   etwa „→ BR Nord“.
   Zuerst steht, was am frühesten eintreffen soll.

   ![Spalte „Ohne Abschnitt“ mit „Erwartet“: Karte „1× Betreuungsgruppe“ mit Status, Rufname der Zusage, Eintreffen und dem Knopf „Eintreffen buchen“](../bilder/meldebild/meldebild-erwartet.png)

2. Den Titel der Karte anklicken, um die Nachforderung im Modul Nachforderungen zu öffnen.
3. Sind die Kräfte da, „Eintreffen buchen“ an ihrer Karte wählen und im Dialog das Eintreffen
   bestätigen (Kapitel [Nachforderungen](nachforderung.md)). Danach verlässt die Karte „Erwartet“,
   und die Einheit steht auf der Tafel.

Dieselben Zusagen stehen im Arbeitsplatz einer Einheit links unter „Erwartet“ und unter der Seite
„Fahrzeuge“, dort je Rufname der Zusage (Kapitel [Einheiten](einheiten.md) und
[Fahrzeuge](fahrzeuge.md)). Ist nichts zugesagt
oder unterwegs, fehlt „Erwartet“.

### Die Personen ansehen

1. Im Kopf „Personen“ wählen: die Liste aller Kräfte im Einsatz, gruppiert nach Einheit (Kapitel
   [Personal](personal.md)). „Tafel“ führt zurück. Ohne Freigabe des Moduls Personal ist die Wahl
   gesperrt und nennt den Grund.

### Den Kräfteverlauf ansehen

1. Im Kopf „Verlauf“ wählen. Die Adresse trägt die Wahl (`?ansicht=verlauf`), ein Link führt
   also direkt hierher; „Tafel“ führt zurück. Die Fragen stehen im Verlauf nicht: Sie meinen den
   Stand jetzt, der Verlauf zeigt den ganzen Einsatz.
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

1. Auf der Tafel im Menü „⋮“ der Karte „Ansehen“ wählen. Der Seitenblick öffnet sich rechts, auf
   dem Handy über die ganze Breite. „Ansehen“ an einem Hinweis zu Ausfall oder Material öffnet ihn
   ebenso und hebt das betroffene Mittel hervor.
2. Oben „Lage“, „Auftrag“, „Kräfte“, „Rückmeldung“ mit Zeit und Meldeweg der letzten und „Im
   Einsatz“ lesen, darunter die „Hinweise“ der Einheit.
3. Darunter lesen, was zu ihr gehört: „Fahrzeuge“ mit Besatzung („Ist … · Soll …“), den Personen
   darauf und der Beladung; „Ohne Fahrzeug“ mit ihrem Personal, das auf keinem ihrer Fahrzeuge
   sitzt; „Material“; „Untereinheiten“. Vor jeder Person steht ihre Stärkeposition („F“, „UF“,
   „M“, ohne Position „–“), vor dem Einheitsführer zusätzlich „EF“.

   ![Seitenblick des Sanitätszugs mit Lage, Auftrag, Kräften, Rückmeldung, Einsatzdauer und seinen Fahrzeugen mit Besatzung](../bilder/meldebild/meldebild-seitenblick.png)

4. Auf eine Untereinheit klicken, um zu ihrem Seitenblick zu wechseln; auf den Funkrufnamen eines
   Fahrzeugs oder den Namen einer Person, um ihn hervorgehoben in seiner Liste zu öffnen; auf „In
   Einheiten öffnen“, um den Arbeitsplatz der Einheit zu öffnen.

### Die Rückmeldung einer Einheit erfassen

Für Einsatzverwaltung, Führungspersonal und Mitarbeit, solange der Einsatz läuft:

1. Auf der Karte am Hinweis „Rückmeldung erfassen“ wählen, oder im Fuß der Karte auf „Keine
   Rückmeldung“ oder „überfällig …“ klicken.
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

### Die Kräfte in den Lagebericht übernehmen oder drucken

1. Im Kopf der Seite „In Lagebericht übernehmen“ wählen; auf dem Handy und in der Bediendichte
   „Komfortabel“ oder „Handschuh“ steht der Punkt im Menü „⋮“ (Weitere Aktionen zu
   den Kräften). Die App legt einen Lagebericht
   „Kräfteübersicht“ mit Datum-Zeit-Gruppe an und öffnet ihn. Er ist nach Abschnitten gegliedert,
   darin wie die Tafel: Einheit, Fahrzeuge mit Besatzung und „Beladung“, „Ohne Fahrzeug“,
   „Material“ mit Posten und Ausfall, Untereinheiten. Darunter folgen
   „Entlassen“ mit den entlassenen Personen und Fahrzeugen und „Aus dem Einsatz genommen“ mit dem
   herausgenommenen Material, jeder Eintrag mit Datum-Zeit-Gruppe.
2. Für Papier „Drucken / als PDF“ wählen, an derselben Stelle. Gedruckt wird die ganze Gliederung
   mit Fahrzeugen, Besatzung, Personal und Material, je Einheit mit Status, Seit, Rückmeldung,
   Auftrag, Stärke, Abschnitt und Einsatzdauer. Der Kopf heißt „Kräfte“ und nennt Stand und
   Umfang. In der Spalte „Status“ steht bei einer hervorgehobenen Einheit
   der Grund als rotes Etikett, etwa „1 Ausfall“, „1 Ausfall Material“ oder „keine
   Rückmeldung“
   (Hintergrund, „Ausfall“).

„In Lagebericht übernehmen“ erscheint nur mit dem Schreibrecht in „Lageberichte“.

### Die Zeitachse einer Kraft ansehen

1. Den Arbeitsplatz einer Einheit öffnen und den Reiter „Zeitachse“ wählen. Für eine Person in der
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
Ein nicht einsatzbereites Fahrzeug zählt dort nicht mit; es steht als Ausfall-Hinweis an
der Karte. Im Druck steht „gemischt“ mit der Verteilung, etwa „1× S3 · 1× S4“. Nur eine Einheit ohne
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
zählen nur ihre eigenen Posten. Die
Spalte der Tafel richtet sich nach dem Abschnitt, in dem eine Einheit steht: ihrem eigenen, sonst
dem ihrer Einheit. Eine Untereinheit ohne eigenen Abschnitt bleibt so in der Karte ihrer Einheit,
eine mit anderem Abschnitt steht in dessen Spalte. Beladung zählt beim Abschnitt der Einheit ihres
Fahrzeugs.

### Ausfall

Als Ausfall zählen die Personen und Fahrzeuge einer Einheit, deren Status in der Kategorie „nicht
verfügbar“ steht; mit dem mitgelieferten Katalog Personen in „Pause“ oder „abgemeldet“ und
Fahrzeuge in „6 – Nicht einsatzbereit“. Welcher Status welche Kategorie hat, legt die Organisation
in den Stammdaten fest (Kapitel [Stammdaten](stammdaten.md)). Entlassene zählen nicht. An der Karte
steht jeder Ausfall einzeln mit seinem Namen als Hinweis, die Frage „Ausfall“ zählt die Einheiten. Das rote Etikett „n Ausfall“
im Druck und im Überblick zählt sie zusammen; es entfällt, wenn die Einheit selbst auf „nicht
verfügbar“ steht, denn das nennt schon ihr Status. „n Ausfall Material“ zählt die Materialposten
(nicht die Mengen) an der Einheit und in der Beladung ihrer Fahrzeuge, die defekt, verbraucht,
„Desinfektion nötig“ oder aufgebraucht sind.

### Zulauf aus Nachforderungen

„Erwartet“ zählt nicht in die Stärke, die Einheiten oder das Personal: zugesagte Kräfte sind
angekündigt, nicht da. Gezählt wird nur Zugesagtes und unterwegs Gemeldetes, je Nachforderung, was
noch kommt: die Anzahl abzüglich der schon als Einheit übernommenen, ohne Anzahl 1. Eingetroffene,
abgelehnte und zurückgezogene Nachforderungen fallen heraus; eingetroffene Kräfte erscheinen auf
der Tafel, sobald sie als Einheit übernommen sind (Kapitel [Nachforderungen](nachforderung.md)).
Ist das erwartete Eintreffen verstrichen, steht „überfällig“ an der Karte; den Eingang
„Nachforderung überfällig“ dazu beschreibt das Kapitel [Nachforderungen](nachforderung.md).
„Erwartet“ steht nicht im Druck.

### Rückmeldung und Frist

Als Rückmeldung zählt jede Meldung, die an die Einheit gebunden ist, gleich welcher Art. Ist die
letzte älter als die Frist, steht im Fuß der Karte in Rot „überfällig“ mit der Zeit seit
Ablauf der Frist, und die Einheit zählt unter „Ohne Rückmeldung“. Hat sich eine Einheit noch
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
Seite „Kräfte“ im Einsatz ausgeblendet oder die Einheit inzwischen aufgelöst, öffnet er die
Einheit in ihrem Arbeitsplatz. Ebenso meldet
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
sondern „—“. Die Dauer erscheint im Seitenblick der Seite „Kräfte“ und im Druck unter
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
zur laufenden Schicht; läuft keine, in den Seitenblick der Einheit auf der Seite „Kräfte“. „Ruhe zu kurz“
bringt keinen Eingang, nur den Eintrag in „Handlungsbedarf“.

Auf der Tafel steht die Einstufung einer Einheit außerdem als gelber Hinweis an ihrer Karte und
im Seitenblick, etwa „Dienst zu lang, 13 h 20 min“; die Frage „Ablösung fällig“ hebt genau die
Einheiten hervor, die „Handlungsbedarf“ unter „zu lang“ und „Ruhe zu kurz“ nennt. Stärke und
Meldeblatt bleiben davon unberührt. An der Karte und im Seitenblick
trägt der Hinweis „Ablösung planen“: es führt zur laufenden Schicht der Einheit, auch zu der, die
eine Untereinheit von ihrer Einheit erbt; läuft keine, zu „Ohne Schicht“ in der Ablösung. Ohne
Freigabe der Ablösung ist der Knopf gesperrt und nennt den Grund.

### Rechte

Die Seite „Kräfte“ zeigt die Daten aus den Modulen Einheiten und Personal, soweit diese freigegeben
sind. Ohne Personal ist die Stärke unbekannt und steht als „—“, ebenso die Besatzung; Namen stehen
dann nirgends. Fehlen Personal, Fahrzeuge, Material oder Einsatzabschnitte, nennt die Seite sie,
etwa „Module Fahrzeuge und Material gesperrt“. Ohne Einheiten steht der Grund auf der Tafel, statt
eines leeren Einsatzes. Eine Frage, deren Quelle fehlt, nennt den Grund statt einer Zahl. Fehlt
eines dieser Module, ist „In Lagebericht übernehmen“ gesperrt, weil der Bericht sonst falsche
Zahlen trüge oder Abschnitte verlöre. Ohne das Modul Aufträge steht statt des Auftrags „Modul
Aufträge gesperrt“. „Erwartet“ sieht nur, wer auch das Modul Nachforderungen lesen darf.
„Eintreffen buchen“ ist ohne Schreibrecht im Einsatz gesperrt und nennt den Grund, etwa
„Einsatz abgeschlossen“. Status setzen, nachtragen, eine Periode nachtragen, Zeit berichtigen,
streichen und in den Lagebericht übernehmen dürfen Einsatzverwaltung und Führungspersonal, solange
der Einsatz läuft (Kapitel [Rechte im Einsatz](rechte-im-einsatz.md)). Eine Rückmeldung erfasst
auch die Mitarbeit; ohne das Modul Meldungen gibt es weder den Hinweis noch „Rückmeldung
erfassen“.

### Ohne Netz

Tafel und Zeitachse bleiben mit dem zuletzt geladenen Stand lesbar. Status setzen, Nachtragen,
Periode nachtragen, Zeit berichtigen und Streichen brauchen das Netz (Kapitel [Ohne Netz](ohne-netz.md)).
Eine Rückmeldung lässt sich auch ohne Netz erfassen; sie geht raus, sobald das Netz zurück ist, und
steht bis dahin im Modul Meldungen unter „Nicht gesendet“.
