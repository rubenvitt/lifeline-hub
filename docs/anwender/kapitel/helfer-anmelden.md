---
titel: Helfer anmelden
gruppen: [fuehrung, administration, geraete]
reihenfolge: 765
quellen: [frontend/src/pages/einstellungen/EinsatzHelfer.tsx, frontend/src/pages/einstellungen/HelferBestaetigenDialog.tsx, frontend/src/pages/einstellungen/helferKern.ts, frontend/src/pages/einstellungen/EinsatzDefaults.tsx, frontend/src/stammdaten/HelferGeraeteTab.tsx, frontend/src/einsatz/HelferWartenBand.tsx, frontend/src/geraet/HelferWeichePage.tsx, frontend/src/geraet/helferBezug.ts, frontend/src/kraefte/arbeitsplatz/helferAnzeige.tsx, website/src/pages/helfer-app.astro, frontend/src/pages/lagekarte/GeortetListe.tsx, frontend/src/pages/lagekarte/positionsAlter.ts, frontend/src/auftraege/helferZustellung.ts, crates/lifeline-fachmodule/src/helfer/, src/routes/helfer.rs, src/routes/helfer_geraet.rs, crates/lifeline-fachmodule/src/ios_push/helfer.rs, crates/lifeline-fachmodule/src/ortung/, ios/Helfer/, android/helfer/, android/helferkern/, src-tauri/faelle/helfer-einrichtung.json, .github/workflows/ios-helfer.yml, .github/workflows/android-helfer.yml, frontend/src/kraefte/meldebildRaster.ts]
---

## Überblick

Mit der App „Lifeline Helfer“ melden sich Helfende an einem laufenden Einsatz an, ohne ein Konto
in Lifeline Hub zu haben. Sie empfangen Aufträge und melden, wenn sie es wollen, ihre Position an
die Einsatzleitung. Der Regelfall ist das **eigene Handy**: Es wird einmal eingerichtet, mit dem
QR-Code der Organisation (Org-QR) und einem Profil aus Name, Qualifikationen und Telefon. Ein
System-Admin schaltet es einmal frei. Danach zeigt die App die laufenden Einsätze der
Organisation, und „Ich bin dabei“ meldet an. Die Einsatzverwaltung **bestätigt** jede Anmeldung und
nimmt die Person dabei mit einem Klick als Kraft auf. Ohne Freischaltung, an einem fremden Server
oder für Spontanhelfer bleibt der **Einsatz-QR**, den die Einsatzleitung zeigt.

Das Kapitel richtet sich an System-Admins (Freischalten), an die Einsatzverwaltung (Einladen,
Bestätigen, Aufträge), an das Führungspersonal (Aufträge) und an die Helfenden (Einrichten,
Anmelden, „Ich bin raus“). Die Ortung schaltet die Organisation getrennt davon ein (siehe
Hintergrund). Die Gerätekopplung für Tablets und Monitore ist ein anderer Weg ([Geräte koppeln](geraete-koppeln.md)).
Patienten sichten geht mit der App auch ohne Einrichtung und ohne Einsatz
([Sichtung mit der Helfer-App](sichtung-helfer-app.md)). Freigeschaltete Handys lassen sich
gruppenweise in einen Einsatz rufen ([Helfer alarmieren](helfer-alarmieren.md)).

## Abläufe

### Handy einrichten

Für Helfende, einmal je Handy:

1. Die App „Lifeline Helfer“ installieren. Die Seite „Helfer-App“ der Website
   (`lifeline-hub.de/helfer-app/`) zeigt die Wege mit QR-Code, auch als Blatt zum Drucken; die
   Organisation gibt die Adresse oder das Blatt weiter:
   - **iPhone:** „iPhone: App Store“ wählen und „Lifeline Helfer“ laden. Die App ist im App
     Store nicht über die Suche zu finden, nur über diesen Link. Steht dort „iPhone: TestFlight“
     (Test-Stände), erst die App „TestFlight“ aus dem App Store laden, dann den Link wählen (oder
     den TestFlight-Link der Organisation öffnen) und „Lifeline Helfer“ installieren; ein Stand
     läuft dort nach 90 Tagen ab.
   - **Android:** „Android: App laden“ wählen, die Datei öffnen und die Installation aus dieser
     Quelle zulassen. Neue Stände holt die App selbst. Während einer Anmeldung meldet sie nur
     „Neue Version bereit“; erst „Installieren“ spielt sie ein, weil die Ortung dabei stoppt.
2. Die App öffnen. Die Seite „Lifeline Helfer auf deinem Handy“ mit „Los geht's“ bestätigen. Wer
   das Gerät mit anderen teilt, wählt stattdessen „Das ist ein geteiltes Gerät“ (siehe
   „Geteiltes Gerät einrichten und nutzen“).
3. Auf der Seite „Org-QR scannen“ den QR-Code der Organisation mit der Kamera erfassen. Liegt der
   Org-QR als Bild vor, etwa als Bildschirmfoto oder aus einem Chat, „Bild wählen“ antippen und
   das Bild aussuchen; die App liest den Code auf dem Handy und lädt das Bild nirgends hoch. Aus
   Fotos oder der Vorschau eines Bildschirmfotos geht es auch über „Teilen“ und „Lifeline
   Helfer“ (siehe „Ein Bild an Lifeline Helfer teilen“). Ohne
   Kamera und Bild „Adresse eingeben“ wählen und „Adresse“ und „Org-Code · freiwillig“ eintragen,
   wie sie unter dem Org-QR stehen. Mit Org-Code geht es weiter wie nach dem Scan. Ohne Org-Code
   merkt sich die App nur den Server, und angemeldet wird mit dem Einsatz-QR.
   Wurde der Org-QR mit der Kamera des Handys statt in der App gescannt, öffnet sich im Browser die
   Seite „Zugang der Organisation“ mit „Adresse“ und „Org-Code“. Dort öffnet „In Lifeline Helfer
   öffnen“ die App mit dem Org-QR. Hat die App schon eine andere Heimat, fragt sie „Heimat
   ändern?“.
4. Auf der Seite „Wer bist du?“ den „Name“ eintragen, die „Qualifikationen“ wählen und das
   „Telefon · freiwillig“ angeben. Ist das Handy noch nicht freigeschaltet, stehen die
   Qualifikationen als Text da, mehrere durch Komma getrennt.

   ![Seite „Wer bist du?“ der Helfer-App: Name, Qualifikationen mit Suche und Häkchen, Telefon mit dem Satz „Nur für die Einsatzleitung, wenn die App nicht erreichbar ist.“, darunter der Hinweis zu den Daten und „Speichern“](../bilder/helfer-anmelden/profil.png)

5. „Speichern“ wählen. Mit Org-QR beantragt die App jetzt die Freischaltung. Die Startseite zeigt
   „Wartet auf Freischaltung durch deine Organisation“ mit dem Zeitpunkt des Antrags.
6. Warten, bis ein System-Admin freischaltet. Die App fragt bei geöffneter App selbst nach; danach
   steht ein Haken neben dem Server, und die Liste „Laufende Einsätze“ erscheint.

Profil, Server und Gerätenutzung lassen sich später über das „Menü“ ändern: „Profil“, „Heimat
ändern“ und „Gerätenutzung“.

### Helfergeräte freischalten

Für System-Admins:

1. In der Verwaltung unter „Stammdaten“ „Helfergeräte“ öffnen. Neben dem Eintrag steht die Zahl
   der beantragten Geräte.
2. Unter „Org-QR“ „Org-QR erstellen“ wählen. QR-Code, „Adresse“ und „Org-Code“ stehen nur jetzt
   auf der Seite; „Drucken …“ öffnet das Blatt „Helfergeräte anmelden“ mit denselben Angaben,
   „Drucken / als PDF“ druckt es. Das Blatt geht an die Helfenden, etwa als Aushang in der Wache.
3. Hat jemand den Org-QR gescannt, steht das Gerät unter „Beantragt“, mit dem Namen aus dem
   Profil, dem Gerät und „beantragt …“. Ein geteiltes Gerät trägt „geteilt“.

   ![Seite „Helfergeräte“: links der Org-QR mit „Adresse“ und „Org-Code“, „gültig seit …“, „Drucken …“, „Ersetzen …“ und „Widerrufen …“; darunter das Paneel „Gruppen“; rechts „Beantragt“ mit zwei Geräten, je „Freischalten …“ und „Ablehnen“, darunter „Freigeschaltet“ mit Name, Gerät, „Gruppen“ und „Zuletzt gesehen“](../bilder/helfer-anmelden/helfergeraete.png)

4. Ein bekanntes Gerät mit „Freischalten …“ zulassen, ein fremdes mit „Ablehnen“ verwerfen. Der
   Dialog zum Freischalten fragt die Gruppen für den Helfer-Alarm ab
   ([Helfer alarmieren](helfer-alarmieren.md)).
5. Unter „Freigeschaltet“ steht jedes Gerät mit „Zuletzt gesehen“. Im Aktionsmenü sperrt
   „Sperren …“ ein Gerät, „Entfernen …“ löscht es. Ein gesperrtes steht unter „Gesperrt“ und lässt
   sich mit „Wieder freischalten“ zurückholen.

„Ersetzen …“ legt einen neuen Org-QR an; gedruckte Blätter des alten gelten dann nicht mehr.
„Widerrufen …“ nimmt den Org-QR ganz zurück. Freigeschaltete Geräte bleiben in beiden Fällen.

Je Organisation stehen höchstens 100 Anträge unter „Beantragt“. Ist die Grenze erreicht, weist
Lifeline Hub neue Anträge ab, und über der Liste steht „100 offene Anträge: neue Anträge aus der
App werden abgewiesen.“ Freischalten oder Ablehnen gibt Platz frei. Stammen die Anträge nicht aus
der eigenen Organisation, ist der Org-QR in fremde Hände geraten: „Org-QR ersetzen …“ am Hinweis
legt einen neuen an, danach die fremden Anträge ablehnen.

### Helfer einladen und Blatt drucken

Für die Einsatzverwaltung, für den Einsatz-QR:

1. In den Einstellungen des Einsatzes „Geräte“ öffnen und im Bereich „Helfer“ „Helfer einladen“
   wählen.
2. Die „Gültigkeit“ wählen (Vorgabe 4 Stunden, bis zu 72 Stunden) und „Einladen“ wählen. Eine neue
   Einladung ersetzt die alte; bereits angemeldete Helfer bleiben.
3. Der Dialog „Helfer anmelden“ zeigt QR-Code, Code in Gruppen und die Adresse. Mit „Drucken / als PDF“
   entsteht das Blatt „Helfer anmelden“ mit denselben Angaben und drei Schritten für die Helfenden.

   ![Dialog „Helfer anmelden“ mit Gültigkeit, QR-Code, Code in Gruppen, Adresse und drei Schritten für die Helfenden, unten „Drucken / als PDF“ und „Fertig“](../bilder/helfer-anmelden/einladung.png)

4. „Fertig“ wählen. Der Code steht nur in diesem Dialog; danach zeigt der Bereich nur noch
   „Einladung gültig bis …“.

Eine gültige Einladung lässt sich mit „Einladung widerrufen“ zurückziehen. Sie gilt für beliebig
viele Helfende. Freigeschaltete Handys brauchen sie nicht: Mit „Selbstanmeldung aus der App“
(Vorgabe an) steht der Einsatz in ihrer Liste. Wer den Schalter ausschaltet, nimmt den Einsatz aus
der Liste; der Einsatz-QR gilt weiter.

### Am Einsatz anmelden

Für Helfende, auf dem freigeschalteten Handy:

1. Die App öffnen. Unter „Laufende Einsätze“ steht je Einsatz Stichwort, Ort, Beginn („seit …“)
   und „geführt von …“. Herunterziehen lädt die Liste neu.

   ![Startseite der Helfer-App mit „Laufende Einsätze“: drei Einsätze, einer mit „ELW gerade nicht erreichbar“, einer mit „Nur vor Ort per QR“, je mit „Ich bin dabei“, darunter die Karte „Alarmierung“ mit „Alarmierung empfangen“](../bilder/helfer-anmelden/zuhause.png)

2. Beim Einsatz „Ich bin dabei“ wählen. Das Blatt „Ich bin dabei“ zeigt das Profil (mit „Ändern“).
3. Unter „Ziel · freiwillig“ die Einheit oder das Fahrzeug wählen oder „Teilt mir die
   Einsatzleitung zu“ lassen.
4. Wo die Organisation Ortung erlaubt, „Mich orten lassen“ setzen und, wo sie es für Personen
   erlaubt, „… auch als Person“. Wer sich orten lässt, wählt ein Ziel.
5. Den Satz darüber lesen und „Anmelden“ wählen. Mit Ortung den Standortzugriff „Beim Verwenden
   der App“ (Android: „Nur während der Nutzung der App“) erlauben, dazu Mitteilungen.
6. Warten, bis die Einsatzleitung bestätigt („Wartet auf Bestätigung“). Danach zeigt die App
   „Ortung an“ oder ohne Ortung „Angemeldet“.
7. Mit „Pausieren“ endet das Senden der Position vorübergehend, mit „Fortsetzen“ geht es in der
   geöffneten App weiter.

Steht bei einem Einsatz „Nur vor Ort per QR“, nimmt die App dort keine Anmeldung aus der Liste
an; dann den Einsatz-QR der Einsatzleitung scannen.

### Ein Bild an Lifeline Helfer teilen

Ein Org-QR oder Einsatz-QR, der als Bildschirmfoto oder Foto vorliegt, geht ohne Umweg über die
App:

1. Das Bild in Fotos, im Chat oder in der Vorschau eines Bildschirmfotos öffnen und „Teilen“
   antippen.
2. „Lifeline Helfer“ wählen.
   - **Android:** Die App öffnet sich und macht weiter wie nach dem Scan.
   - **iPhone:** Ein Blatt zeigt „Zugang der Organisation“ oder „Einladung zum Einsatz“ mit dem
     Server. „In Lifeline Helfer öffnen“ öffnet die App, die weitermacht wie nach dem Scan. Meldet
     das Blatt „Lifeline Helfer konnte nicht geöffnet werden.“, „Schließen“ antippen und die App
     innerhalb von zehn Minuten selbst öffnen.
3. Ohne QR-Code im Bild meldet die App „Im Bild ist kein QR-Code.“, bei einem fremden QR-Code
   „Das ist kein QR-Code einer Helfer-Einladung.“

Die App liest den Code auf dem Handy; das Bild wird nirgends hochgeladen und nicht gespeichert.
Wie beim Scan fragt sie nach, wenn das Bild eine andere Heimat bringt oder schon eine Anmeldung
läuft.

### Mit dem Einsatz-QR anmelden

Für Helfende, ohne Freischaltung oder an einem fremden Server:

1. Den QR-Code der Einsatzleitung scannen: in der App mit „Einsatz-QR scannen“ oder mit der
   Kamera des Geräts; die Seite im Browser bietet „In Lifeline Helfer öffnen“ an. Liegt der
   QR-Code als Bild vor, im Scanner „Bild wählen“ antippen und das Bild aussuchen oder das Bild an
   „Lifeline Helfer“ teilen. Ohne QR-Code im
   „Menü“ „Code eingeben“ wählen und Server und Code eintragen. Wer den QR-Code ohne die App
   scannt, landet auf einer Seite mit den Wegen unter „Noch keine App?“ und dem Verweis
   „Installationsanleitung“.
2. Die Seite „Mit wem bist du unterwegs?“ zeigt das Profil; auf einem Handy ohne Profil stehen
   dort „Name“, „Qualifikationen“ und „Telefon“ zur Eingabe.
3. Unter „Ziel“ die Einheit oder das Fahrzeug wählen. Wo die Organisation es erlaubt, „Mich orten
   lassen“ und „… auch als Person“ setzen.

   ![Seite „Mit wem bist du unterwegs?“ der Helfer-App: Profil mit Name, Qualifikationen und Telefon, die Ziele mit Einheiten und Fahrzeug, „Mich orten lassen“, „… auch als Person“ und der Satz, was an wen geht](../bilder/helfer-anmelden/anmelden.png)

4. „Anmelden“ wählen und weiter wie unter „Am Einsatz anmelden“ ab Schritt 5.

Zeigt der QR-Code auf einen anderen Server als den eingerichteten, meldet sich die App für diesen
Einsatz dort an; der eingerichtete Server bleibt gespeichert.

### Wartende Helfer sehen

Für die Einsatzverwaltung:

1. Wartende Helfer erscheinen als Band „1 Helfer wartet auf Bestätigung“ unter der Kopfleiste. Ein
   Klick auf das Band führt in den Einstellungen des Einsatzes zum Bereich „Helfer“.
2. Unter „Wartende Helfer“ nennt die Zeile Name, Qualifikationen, das Wunschziel oder „ohne
   Wunschziel“, „möchte geortet werden“ und „seit …“; das Telefonzeichen ruft die angegebene
   Nummer an.

   ![Bereich „Helfer“ mit „Selbstanmeldung aus der App“, „Einladung gültig bis …“ und einem Helfer unter „Wartende Helfer“: Name mit Telefonzeichen, Qualifikationen, „Wunschziel Logistiktrupp“, „möchte geortet werden“ und „seit …“, daneben „Bestätigen …“ und „Ablehnen“](../bilder/helfer-anmelden/wartende-helfer.png)

### Helfer bestätigen und als Kraft aufnehmen

Für die Einsatzverwaltung:

1. Beim wartenden Helfer „Bestätigen …“ wählen. Der Dialog „Helfer bestätigen — …“ zeigt oben das
   Profil.
2. Unter „Kraft“ ist „Als Kraft aufnehmen“ vorgewählt: „Stärke“ (Vorgabe „Mannschaft“) und
   „Funktion“ (Vorgabe: die höchste Qualifikation des Profils nach dem Katalog) prüfen. Statt
   dessen „Vorhandene Kraft“ (eine Kraft des Einsatzes), „Aus Stammdaten“ (eine Person der
   Organisation) oder „Keine“ wählen. Heißt eine Kraft des Einsatzes schon so wie der Helfer, steht
   „Gleicher Name im Einsatz: …“ mit „Diese Kraft nehmen“ da.

   ![Dialog „Helfer bestätigen — Max M.“ mit Qualifikationen, Telefon und „möchte geortet werden“, unter „Kraft“ „Als Kraft aufnehmen“ mit Stärke „Mannschaft“ und Funktion „Sanitäter“, unter „Einsatz“ das Ziel „Einheit Logistiktrupp“ und „Ortungsgerät für Logistiktrupp“](../bilder/helfer-anmelden/bestaetigen.png)

3. Unter „Einsatz“ das „Ziel“ (Einheit oder Fahrzeug) prüfen; es ist mit der Wahl des Helfers
   vorbelegt. Das Häkchen „Ortungsgerät für …“ lassen oder abwählen: Nur das Ortungsgerät eines
   Ziels meldet dessen Position. Mit Ortungsgerät ist das Ziel Pflicht.
4. „Bestätigen“ wählen. Meldet der Dialog, das Ziel habe schon ein Ortungsgerät, „Ersetzen“ oder
   „Nur Person orten“ wählen. Hat der Helfer sein Ziel geändert, während der Dialog offen war,
   bestätigt er nicht: Er zeigt das neue Ziel („hat das Ziel geändert: jetzt …“), und erst ein
   erneutes „Bestätigen“ gilt.
5. Statt zu bestätigen „Ablehnen“ wählen: der Helfer ist abgelehnt und verliert die Anmeldung.

Warten zwei oder mehr, bestätigt „Alle bestätigen“ alle mit den Vorgaben: als Kraft aufgenommen,
mit dem Wunschziel und, wo der Helfer geortet werden möchte, als Ortungsgerät. Wer so heißt wie
eine Kraft des Einsatzes, bleibt wartend und geht durch den Dialog; der Bereich nennt dann „…
nicht bestätigt“.

### Helfer ändern, verlängern und entfernen

Für die Einsatzverwaltung:

1. Beim angemeldeten Helfer das Aktionsmenü öffnen. Es bietet „Ändern …“ (Kraft, Ziel,
   Ortungsgerät), „Verlängern …“ und „Entfernen …“.
2. „Verlängern …“: unter „Neues Ende“ den Zeitpunkt eintragen und „Verlängern“ wählen.
3. „Entfernen …“: die Rückfrage mit „Entfernen“ bestätigen. Das Gerät meldet sich sofort ab; eine
   geortete Person verliert ihre Position. Eine aufgenommene Kraft bleibt im Einsatz.
4. Sollen alle gehen, „Alle Helfer abmelden …“ wählen und mit „Alle abmelden“ bestätigen. Die
   Einladung bleibt.

Die Liste zeigt je Helfer das Ziel, ob er Ortungsgerät ist, die zugeordnete Person („Kraft“),
„pausiert“ oder das Alter der Position („Position vor 3 min“) und das Ende der Anmeldung
(„bis …“).

### Ich bin raus

Für Helfende:

1. In der App unter „Ortung an“ bzw. „Angemeldet“ „Ich bin raus“ wählen.
2. Die Rückfrage „Ich bin raus?“ mit „Ich bin raus“ bestätigen, oder mit „Weiter dabei“
   zurückgehen.

   ![Rückfrage „Ich bin raus?“ über der Seite „Ortung an“: „Die Ortung endet, und die Einsatzleitung entlässt dich aus dem Einsatz. Dein Profil bleibt auf diesem Handy.“, darunter „Ich bin raus“ und „Weiter dabei“](../bilder/helfer-anmelden/raus.png)

3. Die App zeigt „Ortung aus“ mit dem Grund; „Weiter“ führt zurück zur Liste der laufenden
   Einsätze.

Die Anmeldung endet, die Position der Person wird gelöscht, und eine aufgenommene Kraft wird
entlassen. Im Einsatztagebuch steht „Helfer „…“ hat sich abgemeldet und wurde entlassen.“ Das
Profil bleibt auf dem Handy; eine neue Anmeldung ist wieder „Ich bin dabei“.

### Geteiltes Gerät einrichten und nutzen

Für Helfende an einem Gerät, das mehrere nutzen (etwa ein Bereitschaftsgerät):

1. Beim ersten Start „Das ist ein geteiltes Gerät“ wählen, dann den Org-QR scannen wie unter
   „Handy einrichten“. Das Gerät beantragt die Freischaltung als „Geteiltes Gerät“; eine Seite
   „Wer bist du?“ gibt es nicht.
2. Nach der Freischaltung beim Einsatz „Ich bin dabei“ wählen. Das Blatt fragt „Name“,
   „Qualifikationen“ und „Telefon“ jedes Mal neu ab.

   ![Blatt „Ich bin dabei“ auf einem geteilten Gerät: leere Felder Name, Qualifikationen und Telefon, „Ziel · freiwillig“ mit „Teilt mir die Einsatzleitung zu“, „Mich orten lassen“, „… auch als Person“ und der Satz, was an wen geht, unten „Anmelden“](../bilder/helfer-anmelden/dabei-geteilt.png)

3. Ziel und Ortung wählen und „Anmelden“ wie unter „Am Einsatz anmelden“.
4. Zum Wechsel der Person „Ich bin raus“ wählen; die nächste Person meldet sich mit „Ich bin
   dabei“ und ihrem Namen neu an. Die Einsatzleitung bestätigt jede Person einzeln.

Dient das Gerät als Ortungsgerät einer Einheit, mit der Einheit oder dem Fahrzeug als Ziel und
ohne „… auch als Person“ anmelden. Im „Menü“ wechselt „Gerätenutzung“ zwischen „Mein Handy“ und
„Geteiltes Gerät“; der Wechsel zu „Geteiltes Gerät“ löscht das Profil vom Handy.

### Positionen auf der Lagekarte lesen

1. Die Lagekarte des Einsatzes öffnen.
2. Über der Objektliste steht die Liste „Geortet“: je Ziel mit automatischer Position Name, Quelle
   und Alter, etwa „Helfer-App · vor 6 min“.
3. Ein Klick auf einen Eintrag springt zum Marker. Ist die Position älter als fünf Minuten, steht
   „veraltet“ dabei, und der Marker ist blass gezeichnet.

Von Hand gesetzte Positionen tragen keine Quelle und stehen nicht in dieser Liste.

### Aufträge an Helfer geben

Für die Einsatzverwaltung und das Führungspersonal:

1. Einen Auftrag wie gewohnt erteilen und als Empfänger die Einheit, das Fahrzeug oder die Person
   wählen, an die der Helfer gebunden ist (siehe [Aufträge und Befehle](auftraege-befehle.md)).
2. Im Auftrag steht an der Empfängerzeile „an 2 Helfer-Apps gesendet“: so viele bestätigte Helfer
   haben den Auftrag bekommen.
3. Nimmt ein Helfer den Auftrag an, steht dort „quittiert von Max M. (Helfer-App)“ und am
   Empfänger „angenommen“ mit Uhrzeit; der Auftrag steht auf „in Bearbeitung“, und der Status der
   Kraft folgt: ein Fahrzeug steht etwa auf „S3 · Auf Anfahrt“, eine Person auf „im Einsatz“ (siehe
   unten, „Status folgt dem Auftrag“).
4. Lehnt ein Helfer ab, steht am Empfänger „abgelehnt“ und darunter der Grund, wenn er einen
   angegeben hat. Der Ersteller des Auftrags bekommt den Hinweis „Auftrag abgelehnt“, und im
   Einsatztagebuch steht eine Meldung. Den Auftrag dann neu vergeben oder aufheben.
5. Meldet ein Helfer erledigt, steht am Empfänger „erledigt“ und darunter seine Rückmeldung. Ist
   kein Empfänger mehr offen, ist der Auftrag erledigt wie nach „Vollzug melden“.
6. Bleibt die Antwort aus, über Funk nachfassen. Ist die App nicht erreichbar, steht das Telefon
   des Helfers im Arbeitsplatz seiner Einheit, Reiter „Besatzung“, an seiner Zeile.

### Aufträge empfangen, annehmen und erledigt melden

Für Helfende:

1. Ein neuer Auftrag kommt als Mitteilung mit eigenem Pagerton, auch bei gesperrtem Bildschirm.
   Unter Android klingelt der Ton weiter, bis die Mitteilung angetippt wird, und über dem
   Sperrbildschirm steht groß „Neuer Auftrag“ mit „Ansehen“; den Inhalt zeigt die App erst nach
   dem Entsperren.
2. Die Mitteilung antippen. Der Auftrag öffnet sich mit allen Angaben, die die Einsatzleitung
   gemacht hat: Auftrag, Lage, Absicht, Ort, Weg, Zeit, Mittel, Verbindung, Sicherheit, Frist und
   Priorität. Hat die Einsatzleitung das Ziel verortet, steht der Ort mit Kartenzeichen da: Ein
   Tipp darauf öffnet die Karten-App an diesem Punkt (unter iOS Apple-Karten), die Route bietet sie
   selbst an.

   ![Offener Auftrag in der Helfer-App mit Empfänger, „Annehmen“ und „Ablehnen“, darunter Lage, Absicht, Ort mit Kartenzeichen, Weg und Zeit](../bilder/helfer-anmelden/auftrag-offen.png)

3. „Annehmen“ wählen. Das quittiert den Auftrag zugleich. Wer nicht kann, wählt „Ablehnen“ und
   gibt auf Wunsch einen Grund an.
4. Ist der Auftrag erledigt, „Erledigt“ wählen und auf Wunsch eine Rückmeldung schreiben. Damit
   ist die Kraft für die Einsatzleitung wieder frei.
5. Alle Aufträge stehen in der App im Bereich „Aufträge“, neue zuerst, dann angenommene. Ein
   aufgehobener oder von der Einsatzleitung erledigter Auftrag zeigt keinen Knopf mehr.
6. Scheitert ein Schritt, steht „Bitte über Funk bestätigen“ da: dann über Funk melden. Einen
   Fehlgriff korrigiert die Einsatzleitung; in der App gibt es kein „Rückgängig“.

### Frei melden ohne Auftrag

Für Helfende, die einen Einsatz über Funk bekommen haben und danach wieder frei sind:

1. Auf „Angemeldet“ „Frei“ wählen. Ein Tipp genügt, es gibt keine Rückfrage.
2. Unter dem Knopf steht „Frei gemeldet“ mit Uhrzeit. Das Fahrzeug oder die Einheit, an der die
   Anmeldung hängt, und die zugeordnete Person stehen in Lifeline Hub wieder auf frei.
3. Ist ein eigener Auftrag angenommen, steht „Frei“ nicht da: dann den Auftrag mit „Erledigt“
   abschließen.
4. Steht „Bitte über Funk melden“ da, hat die Meldung den Server nicht erreicht: dann über Funk
   melden.

![„Angemeldet“ in der Helfer-App mit „Frei“ und darunter „Frei gemeldet“ mit Uhrzeit](../bilder/helfer-anmelden/frei-gemeldet.png)

## Hintergrund

### Wer das darf und was vorher nötig ist

Helfergeräte freischalten, sperren und entfernen und den Org-QR anlegen dürfen System-Admins.
Einladen, Bestätigen, Ändern und Entfernen darf die Einsatzverwaltung eines laufenden Einsatzes;
sie schaltet auch „Selbstanmeldung aus der App“. Der Bereich „Helfer“ und das Band mit den
wartenden Helfern sind nur für sie da; die Liste und das Ereignis „helfer“ gehen nur an die
Einsatzverwaltung. Das Zeichen „Helfer-App“ und das Telefon im Arbeitsplatz einer Einheit sieht
ebenfalls nur sie.

Anmelden geht ohne Ortung: dann für Aufträge und für die Stärke. Orten lässt sich nur, wer „Mich
orten lassen“ setzt, und nur, wenn die Organisation es erlaubt. Dazu schaltet sie in der
Verwaltung unter „Einsatz-Vorgaben“, Bereich „Ortung“, „Ortung im Einsatz“ ein. Beim Einschalten
bestätigt sie, dass eine Einwilligung der Helfenden bzw. eine Betriebsvereinbarung vorliegt; der
Server hält fest, wer es wann bestätigt hat. „Auch Personen orten“ ist ein zweiter, eigener
Schalter. Jedes Ein- und Ausschalten beider Schalter steht mit Person und Zeitpunkt im
[Zugangsprotokoll](zugangsprotokoll.md). Ohne die Schalter fehlen in der App „Mich orten lassen“
bzw. „… auch als Person“. Eine Vorlage für die Datenschutz-Folgenabschätzung liegt im Repository
unter `docs/datenschutz/dsfa-vorlage-ortung.md`.

### Freischaltung, Org-QR und Liste

Der Org-QR gilt ohne Ablauf, bis er ersetzt oder widerrufen wird; je Organisation gilt nur einer.
Wer ihn scannt, beantragt die Freischaltung mit dem Namen aus dem Profil und dem Gerätenamen
(Hersteller und Modell). Die App erhält dabei einen Geräteschlüssel, der nur die Liste und die
Anmeldung öffnet; er ist kein Zugang zu Lifeline Hub. Ein abgelehnter Antrag wird gelöscht. Ein
gesperrtes Gerät sieht keine Liste mehr und meldet sich nicht mehr selbst an; eine laufende
Anmeldung bleibt, bis sie endet oder die Einsatzverwaltung sie entfernt. Die App zeigt dann „Dieses
Gerät ist nicht mehr freigeschaltet.“, und angemeldet wird mit dem Einsatz-QR. Ein entferntes
Gerät beantragt neu. In einem Helfer-Alarm, den es schon bekam, bleibt es mit Name und Antwort
stehen und trägt „entfernt“.

Ein Gerät meldet sich höchstens zehnmal in der Stunde neu an. Danach antwortet Lifeline Hub mit
„Zu viele Anmeldungen von diesem Gerät. Bitte später erneut versuchen.“; eine laufende Anmeldung
bleibt davon unberührt.

Die Liste zeigt nur laufende Einsätze der eigenen Organisation mit „Selbstanmeldung aus der App“,
und nur Stichwort, Ort, Beginn und führende Stelle; keine Lage, keine Kräfte, keine Karte. Bei
geöffneter App lädt sie alle 30 Sekunden neu.

### Bestätigung und Kraft

Jede Anmeldung, ob aus der Liste, per Einsatz-QR oder über den Hub, wartet auf die Bestätigung
der Einsatzverwaltung. Die aufgenommene Kraft steht mit Stärke und Funktion auf der Seite „Kräfte“,
an der Einheit des Ziels bzw. als Besatzung auf dem Fahrzeug des Ziels und an dessen Einheit; ohne
Ziel ohne Einheit. Im Einsatztagebuch steht „Helfer „…“ bestätigt von …, als Kraft aufgenommen
(…)“. Eine zugeordnete Kraft ist nötig, damit „Ich bin raus“ sie entlässt und Aufträge an die
Person die App erreichen. Zuordnen ist nicht Orten: Die Position geht nur an die Person, wenn der
Helfer „… auch als Person“ gewählt hat und die Organisation „Auch Personen orten“ erlaubt. Eine
Person des Einsatzes zeigt im Arbeitsplatz ihrer Einheit, Reiter „Besatzung“, das Zeichen
„Helfer-App“ und das Telefon aus dem Profil, solange ihr Helfer angemeldet ist.

„Ich bin raus“ entlässt die Kraft. Entfernt die Einsatzverwaltung den Helfer, läuft die Anmeldung
ab oder meldet sich die App still ab (etwa „Abbrechen“ beim Warten), bleibt die Kraft im Einsatz.

### Einsatz am ELW, Handy am Hub

![Skizze: Das Handy meldet sich mit „Ich bin dabei“ an seiner Heimat, dem Hub, an. Der Hub spiegelt den Einsatz, nimmt die Anmeldung an und reicht sie im Abgleich an das ELW weiter, das den Einsatz führt; das ELW fragt alle 5 Sekunden. Zurück kommen Bestätigung und Aufträge, die das Handy über den Hub erhält. Die Position hält der Hub nur im Speicher.](../bilder/helfer-anmelden/skizze-vermittlung.png)

Das Handy kennt nur seine Heimat, meist den Hub. Führt ein ELW den Einsatz und hält der Hub nur
den Spiegel ([Instanzkopplung](instanzkopplung.md)), steht der Einsatz trotzdem in der Liste,
mit „geführt von …“ und dem Namen des ELW. „Ich bin dabei“ meldet am Hub an; der Hub reicht die
Anmeldung im Abgleich an das ELW weiter. Dort erscheint der Helfer unter „Wartende Helfer“ mit
„über … (Hub)“, und die Einsatzverwaltung am ELW bestätigt, nimmt auf, ändert und entfernt wie bei
jedem Helfer. Am Hub steht bei einem Wartenden „wartet am ELW“, im Kopf des Bereichs
„entscheidet …“; das Band unter der Kopfleiste erscheint dort nicht. Bestätigung, Aufträge und Position gehen denselben Weg; eine Quittung aus der App
erreicht das ELW mit dem nächsten Abgleich.

- Hat sich das ELW länger als 3 Minuten nicht gemeldet, steht in der Liste „ELW gerade nicht
  erreichbar“, und die App zeigt beim Warten „ELW gerade nicht erreichbar, Anmeldung wird
  zugestellt, sobald es sich meldet.“ Die Frist von 2 Stunden für eine unbestätigte Anmeldung
  gilt trotzdem.
- „Nur vor Ort per QR“ steht, wenn der Hub nicht vermitteln kann: das ELW kennt die Vermittlung
  noch nicht (ältere Fassung), oder der Einsatz kommt über eine Direktkopplung. Am Spiegel gibt es
  keinen Einsatz-QR; die Einladung legt die Einsatzverwaltung am ELW an.
- Stauen sich am Hub zu viele Meldungen für das ELW, nimmt er für diesen Einsatz keine neue
  Anmeldung an; die App meldet „Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal
  versuchen.“
- Wechselt die Führung des Einsatzes, enden alle Helfer-Anmeldungen des Einsatzes, am Hub wie am
  ELW. Die App zeigt dann „Führung gewechselt“ statt „Abgemeldet durch die Einsatzleitung“. Der
  Einsatz steht danach wieder in der Liste; „Ich bin dabei“ meldet neu an, mit dem gespeicherten
  Profil. Wer per Einsatz-QR angemeldet war, sieht weiter das allgemeine Ende.

### Fristen

- Eine **Einladung** gilt standardmäßig 4 Stunden, höchstens 72 Stunden, und endet mit dem
  Abschluss des Einsatzes. Wird er wieder geöffnet, bleibt sie beendet; der alte QR-Code nimmt
  nichts mehr an, die Einsatzverwaltung legt eine neue Einladung an.
- Ausnahme ist der **Review-Zugang** eines Testservers, ein Schalter des Betriebs für die
  App-Prüfung der Stores: Dort hält der Server am Einsatz „App-Review (Testzugang)“ eine Einladung
  ohne Ablauf und bestätigt Anmeldungen darüber selbst. Das Paneel „Helfer“ zeigt dann den Hinweis
  „Review-Zugang“ statt der Gültigkeit; neu einladen und widerrufen kann dort nur der Betrieb. Auf
  einem Server im Einsatzbetrieb gibt es das nicht.
- Der **Org-QR** und ein **Helfergerät** gelten ohne Frist, bis ein System-Admin sie ersetzt,
  widerruft, sperrt oder entfernt.
- Eine Anmeldung, die niemand bestätigt, verfällt nach **2 Stunden**.
- Eine bestätigte Anmeldung gilt bis zum Einsatzende, höchstens **72 Stunden** ab der
  Bestätigung; 30 Minuten vor dem Ablauf warnt die App.
- Die App sendet höchstens alle 30 Sekunden und nur nach über 25 Metern Bewegung, im Stand alle
  5 Minuten ein Lebenszeichen. Ab 5 Minuten Alter gilt eine Position als „veraltet“.

### Was gespeichert wird

Auf dem Handy liegen die Heimat (Adresse des Servers), die Gerätenutzung, der Geräteschlüssel und,
nur auf dem eigenen Handy, das Profil. Geräteschlüssel und Sitzung liegen verschlüsselt im
Schlüsselspeicher des Geräts, Profil und Schlüssel gehen nicht in die Gerätesicherung. „Ich bin
raus“ lässt Heimat, Schlüssel und Profil stehen. Ein geteiltes Gerät speichert kein Profil.

Am Server der Heimat steht zum Helfergerät der Name beim Antrag, der Gerätename, ob es geteilt
ist, sein Zustand und die Zeitpunkte von Antrag, Freischaltung und letztem Kontakt, kein Profil.
Ein Gerät ohne Kontakt seit 12 Monaten löscht Lifeline Hub selbst, außer es ist gerade an einem
Einsatz angemeldet; das [Zugangsprotokoll](zugangsprotokoll.md) zeigt es als „Helfergerät
entfernt“. Die App beantragt danach neu.
Name, Qualifikationen und Telefon gehen erst mit einer Anmeldung an einen Einsatz und stehen dort
an der Anmeldung, mit dem Einsatz. Vermittelt der Hub an ein ELW, hält er die Meldungen nur, bis
das ELW sie quittiert, und die Position nur im Speicher.

Von der Position wird nur die **letzte** gespeichert, auf dem Server und im Speicher des Geräts;
einen Verlauf gibt es nicht. Beim Pausieren, bei „Ich bin raus“, beim Entfernen und mit dem Ende
der Anmeldung löscht der Server die Position der Person. Die Position an Einheit oder Fahrzeug
bleibt als Lagestand stehen, bis eine neuere oder eine Handposition sie ersetzt. Anmelden,
Bestätigen und Beenden stehen im Einsatztagebuch. Meldet sich ein Helfer ab, bevor die
Einsatzverwaltung ihn bestätigt hat, steht das nicht im Einsatztagebuch, nur in der Übersicht der
Helfer.

### Ein Ortungsgerät je Ziel

Je Einheit oder Fahrzeug meldet nur ein Gerät die Position. Ein zweites Gerät am selben Ziel wird
nur Ortungsgerät, wenn die Einsatzverwaltung das bisherige ersetzt; sonst ortet es höchstens die
Person.

### Ohne Netz und Grenzen

Ohne Netz hält die App nur die letzte Position und sendet sie nach der Rückkehr, wenn sie jünger
als 10 Minuten ist; ältere verwirft sie. Wird die App beendet oder das Gerät neu gestartet, endet
die Ortung und beginnt erst wieder, wenn die Person sie in der App startet. Die Ortung läuft nur,
solange eine Anmeldung besteht und „Mich orten lassen“ gesetzt ist, und ist für die Person
sichtbar: unter iOS durch die Standortanzeige und die Live-Aktivität, unter Android durch die
Benachrichtigung des Dienstes. Ohne Ortung hält Android die Verbindung für Aufträge mit derselben
Benachrichtigung, aber ohne Standort. Die App ortet nur bei erlaubtem Standort „Beim Verwenden der
App“, nie dauerhaft im Hintergrund ohne diese Anzeige.

### Aufträge an die Helfer-App

- **Wer empfängt:** jeder bestätigte Helfer, dessen Einheit oder Fahrzeug Empfänger ist, und der
  Helfer, dem die Einsatzverwaltung die Person zugeordnet hat. Ein pausierter Helfer empfängt
  ebenfalls. Vor der Bestätigung, nach dem Ende der Anmeldung und nach dem Einsatzende kommt
  nichts mehr an. Aufträge an Abschnitte, Funktionen und externe Stellen gehen nicht an Helfer.
- **Quittung:** „Annehmen“ und „Ablehnen“ quittieren die Empfängerzeile, wie die Quittung in
  Lifeline Hub. Die erste zählt; der Ersteller des Auftrags erfährt sie wie gewohnt.
- **Je Empfänger:** Annehmen, Ablehnen und Erledigt gelten für die eigene Empfängerzeile. Die erste
  Annahme setzt den Auftrag auf „in Bearbeitung“. Erledigt ist der ganze Auftrag erst, wenn kein
  Empfänger mehr offen ist und mindestens einer erledigt gemeldet hat; vorher steht im
  Einsatztagebuch „Teil erledigt“. Abgelehnte Empfänger zählen dafür nicht. Lehnen alle ab, bleibt
  der Auftrag offen.
- **Status folgt dem Auftrag:** Mit „Annehmen“ geht ein Fahrzeug auf den Status mit der FMS-Ziffer
  3 im Statuskatalog der Organisation (im mitgelieferten Katalog „S3 · Auf Anfahrt“), eine Einheit
  ohne Fahrzeug ebenso (Handstatus), eine Einheit mit Fahrzeugen über alle ihre Fahrzeuge, eine
  Person auf „im Einsatz“ (fehlt der Eintrag, auf den letzten gebundenen Status des
  Personal-Katalogs). Mit „Erledigt“ geht es zurück auf die FMS-Ziffer 1 („S1 · Frei auf Funk“)
  bzw. den ersten verfügbaren Personalstatus, im mitgelieferten Katalog „verfügbar“. Fehlt der
  passende Eintrag im Statuskatalog der Organisation, bleibt der Status, wie er ist.
- **„Frei“ ohne Auftrag:** Der Knopf setzt dieselben Status wie „Erledigt“, aber nur dort, wo
  der Status gerade gebunden ist (etwa „S3 · Auf Anfahrt“ oder „im Einsatz“). Ein Status wie
  „S6 · Nicht einsatzbereit“ oder ein schon freier Status bleibt stehen. Ein angenommener Auftrag
  bleibt dabei unberührt; deshalb gibt es „Frei“ nur ohne einen. Am ELW gekoppelt über den Hub
  geht die Meldung wie Annehmen und Erledigt an den ELW weiter.
- **Zustellung:** Unter iOS kommt der Auftrag als Mitteilung über den Apple-Dienst, auch bei
  beendeter App; der Inhalt ist verschlüsselt und nur auf dem Gerät lesbar. Unter Android hält die
  App die Verbindung zum Server, solange die Anmeldung gilt; die Benachrichtigung „empfängt
  Aufträge“ zeigt das. Beendet Android die App, kommt nichts an.
- **Erinnerung:** Ist der Auftrag 2 und 5 Minuten nach dem Erteilen noch nicht angenommen oder
  abgelehnt, kommt er noch einmal als „Erinnerung · …“, danach nicht mehr. Antwortet jemand
  derselben Einheit, hört die Erinnerung für alle auf.
- **Lautstärke:** Unter Android klingelt der Pagerton über die Weckerlautstärke, also auch, wenn
  das Handy lautlos ist. Unter iOS gilt der Stummschalter: stumm vibriert das iPhone nur; im Fokus
  kommt der Auftrag trotzdem durch (zeitkritische Mitteilung). Fragt das iPhone nach „Kritische
  Hinweise“ und werden sie erlaubt, klingelt der Pagerton auch stumm und in voller Lautstärke.
  Abschalten lassen sie sich jederzeit in den Einstellungen unter Mitteilungen.
- **Mitteilungen aus:** Wer Mitteilungen ablehnt, sieht in der App „Mitteilungen aus — du bekommst
  Aufträge nur bei offener App“.
- **Ohne Netz:** Es gibt keine Warteschlange. Ein Auftrag, der nicht ankommt, bleibt ohne Quittung;
  die Einsatzleitung sieht das am Auftrag und greift zum Funk.
- Die App legt Aufträge nicht in Dateien ab.

## Grundlagen und Quellen

- Architekturentscheidung zur Ortung der Helfer-App: ADR-0101 (`docs/architektur/entscheidungen/`).
- Architekturentscheidung zu Aufträgen an die Helfer-App: ADR-0176.
- Architekturentscheidung zum freigeschalteten Helfergerät und zur Vermittlung über den Hub:
  ADR-0153.
- Datenschutz: `docs/datenschutz/dsfa-vorlage-ortung.md`.
