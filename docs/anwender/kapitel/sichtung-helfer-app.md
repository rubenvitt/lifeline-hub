---
titel: Sichtung mit der Helfer-App
gruppen: [alle, geraete]
reihenfolge: 767
quellen: [crates/lifeline-fachmodule/src/helfer/vermittlung/sichtung.rs, ios/HelferKern/Sources/HelferKern/Sichtung.swift, ios/HelferKern/Sources/HelferKern/SichtungSenden.swift, ios/Helfer/App/Seiten/SichtungSeiten.swift, ios/Helfer/App/Modell/SichtungsModell.swift, ios/Helfer/App/Dienste/Sichtungsablage.swift, ios/Helfer/App/Dienste/Sichtungspdf.swift, ios/Helfer/App/Dienste/Fundortdienst.swift, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Sichtung.kt, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/SichtungSenden.kt, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Anzeige.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/seiten/SichtungSeiten.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Sichtungsablage.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Sichtungspdf.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Fundortmessung.kt, src-tauri/faelle/helfer-sichtung.json, crates/lifeline-fachmodule/src/helfer/vorsichtung.json, ios/HelferKern/Sources/HelferKern/Vorsichtung.swift, ios/Helfer/App/Seiten/VorsichtungSeiten.swift, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Vorsichtung.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/seiten/VorsichtungSeiten.kt, frontend/src/personen/vorsichtung.ts, crates/lifeline-fachmodule/src/helfer/sichtung.rs, crates/lifeline-fachmodule/src/helfer/sichtung_stand.rs, ios/HelferKern/Sources/HelferKern/SichtungStand.swift, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/SichtungStand.kt, src/routes/helfer_geraet.rs, src/routes/helfer.rs, frontend/src/personen/PersonVerlauf.tsx]
---

## Überblick

Mit der App „Lifeline Helfer“ sichten Ersteintreffende Patienten am eigenen Handy: Nummer der
Patiententasche scannen, Kategorie antippen, fertig. Das geht ohne Einrichtung, ohne Server und
ohne Einsatz, vom ersten Start an, und alles bleibt zunächst nur auf diesem Handy. Läuft später
ein Einsatz in Lifeline Hub, sendet „An Hub senden“ die gesammelten Patienten dorthin; jeder wird
dort eine betroffene Person mit Registriernummer, und eine PAT-Nummer, die der Einsatz schon
kennt, ergänzt die vorhandene Person.

Das Kapitel richtet sich an Helfende, die sichten, und an die Einsatzleitung, die die Sichtungen
im Hub vorfindet. Wie das Handy eingerichtet und an einem Einsatz angemeldet wird, steht in
[Helfer anmelden](helfer-anmelden.md); was der Hub mit Betroffenen tut, in
[Betroffene und Sichtung](betroffene.md).

## Abläufe

### Patienten sichten

Für Ersteintreffende, auch gleich auf „Willkommen“:

1. „Patient sichten“ wählen. Die Kamera liest die PAT-Nummer der Patiententasche (Barcode oder
   QR-Code), oder sie wird unter „PAT-Nummer“ eingetippt. Ohne Tasche gibt „Ohne Tasche“ eine
   vorläufige Nummer wie `S7-001`.
2. Die Kategorie antippen: „SK I“ bis „SK IV“, „tot“, „unverletzt“ oder, nur bei der ersten
   Sichtung eines Patienten, „Betroffen, nicht gesichtet“. Die Sichtung ist damit gespeichert,
   mit Uhrzeit und, wenn der Standort freigegeben ist, dem Standort als Fundort.

   ![Seite „Patient sichten“ mit der Nummer oben und den Flächen „SK I“ bis „SK IV“, „tot“ und „unverletzt“, darunter „Betroffen, nicht gesichtet“](../bilder/sichtung-helfer-app/sichten-kategorie.png)

3. Unter „Gespeichert“ lässt sich eine Notiz anfügen, höchstens 200 Zeichen. Die Kamera ist
   sofort für den nächsten Patienten bereit; „Fertig“ führt zur Übersicht.

### Geführt sichten

Für Helfende, die sich durch ein Vorsichtungsverfahren führen lassen wollen: mSTaRT, PRIOR oder
tacSTART.

1. Nach der Nummer „Geführt“ wählen; der Knopf nennt das gewählte Verfahren, etwa „Geführt ·
   PRIOR“. Ist noch keins gewählt, steht beim ersten Mal die Liste der Verfahren da; nach der Wahl
   beginnen gleich die Fragen.
2. Vor dem ersten geführten Patienten einer Sichtung zeigt die App unter „Lage prüfen“ die
   Lagefragen des Verfahrens, etwa zum Eigenschutz. „Weiter“ wählen. Sie kommen je Sichtung und
   Verfahren nur einmal.
3. Jede Frage mit „Ja“ oder „Nein“ beantworten. Fragt das Verfahren nach einer
   lebensbedrohlichen Blutung, zeigt „Ja“ die Maßnahme; „Erledigt, weiter“ führt zur nächsten
   Frage. „‹“ geht eine Frage zurück, „Flächen“ springt ohne Vorschlag zu den Flächen.

4. Am Ende stehen die Flächen mit dem Vorschlag, etwa „Vorschlag nach PRIOR: B Atemstörung“. Die
   vorgeschlagene Fläche trägt eine starke Kante und „Vorschlag“; ein Tipp darauf speichert wie
   gewohnt. Jede andere Fläche bleibt wählbar und gilt dann, ohne Grund.

   ![Flächen mit „Vorschlag nach PRIOR: B Atemstörung“ und „Blutung gestoppt“, die Fläche „SK I“ mit starker Kante und „Vorschlag“](../bilder/sichtung-helfer-app/sichten-vorschlag.png)

Beim Nachsichten steht „Geführt“ ebenso über den Flächen, beginnt aber nie von selbst.

### Verfahren wählen und immer geführt sichten

1. In der Übersicht im Menü „Vorsichtung“ wählen.
2. Unter „Verfahren“ ein Verfahren oder „Ohne“ wählen. „Ohne“ nimmt „Geführt“ von der Seite.
3. „Immer geführt“ einschalten, damit jede erste Sichtung eines Patienten mit den Fragen beginnt.
   „‹“ in der ersten Frage führt dann zurück zur Nummer.

   ![Seite „Vorsichtung“ mit „Ohne“, „mSTaRT“, „PRIOR“ (gewählt) und „tacSTART“ samt Fassung, darunter „Immer geführt“](../bilder/sichtung-helfer-app/sichtung-vorsichtung.png)

Hat die Organisation ein Verfahren vorgegeben, steht es fest mit „Vorgabe der Organisation“;
„Immer geführt“ bleibt frei. Wie die Vorgabe gesetzt wird, steht in [Verwaltung](verwaltung.md).

### Übersicht, Nachsichten und Beenden

1. Die Karte „Sichtung“ auf „Zuhause“ öffnet die Übersicht: Zähler je Kategorie, die Zahl der
   Patienten mit „seit …“ und die Liste, zuletzt geänderte zuerst.

   ![Übersicht „Sichtung“ mit den Zählern je Kategorie, „nur auf diesem Handy“, „An Hub senden“, „Patient sichten“ und der Liste der Patienten](../bilder/sichtung-helfer-app/sichtung-uebersicht.png)

2. Ein Patient der Liste zeigt Verlauf, Notiz, Fundort und „gesichtet von“ mit dem Namen aus dem
   Profil. „Nachsichten“ setzt eine neue Kategorie; eine schon gesichtete Nummer zu scannen öffnet
   ebenfalls den Patienten.
3. Für die Übergabe auf Papier erzeugt im Menü „Als PDF teilen“ eine A4-Liste mit den Zählern und
   allen Patienten und öffnet das Teilen-Menü des Systems.
4. Ist die Lage vorbei, löscht im Menü „Sichtung beenden“ nach der Rückfrage „Sichtung beenden?“
   mit „Löschen“ alle Patienten und Sichtungen vom Handy. Ist noch etwas nicht beim Hub, nennt die
   Rückfrage die Zahl („Noch nicht beim Hub: 2 Patienten.“).

### An Hub senden

Für Helfende mit eingerichtetem Handy oder mit Anmeldung über den QR-Code eines Einsatzes:

1. In der Übersicht „An Hub senden“ wählen. Die Seite listet die Einsätze, an die gesendet werden
   darf, mit Stichwort und Ort; der Einsatz der eigenen Anmeldung trägt „Einsatz deiner
   Anmeldung“.
2. Den Einsatz antippen. Führt ein ELW den Einsatz, nennt die Zeile es mit „Führt …“; gesendet
   wird trotzdem an den Hub, der die Sichtungen an das ELW weiterreicht. „ELW gerade nicht
   erreichbar“ heißt: Die Sichtungen warten beim Hub, bis das ELW sich wieder meldet. Ein
   Einsatz, den eine andere Stelle ohne diesen Weg führt, steht ausgegraut mit „Führt …“ und
   „Senden geht nur dort.“ und lässt sich nicht wählen.

   ![Seite „An Hub senden“ mit dem eigenen Einsatz und zwei Einsätzen mit „Führt ELW …“, einer davon mit „ELW gerade nicht erreichbar“](../bilder/sichtung-helfer-app/sichtung-senden.png)

3. Die Rückfrage „An … senden?“ mit „Senden“ bestätigen. Danach steht in der Übersicht
   „Übermittelt“ mit den Zahlen, etwa „6 neu, 2 ergänzt“, und, wenn eine PAT-Nummer im Hub
   mehrfach vorkommt, „Im Hub mehrfach: … Die Einsatzleitung ordnet sie zu.“

Steht statt der Liste „Kein Einsatz zum Senden“, kennt die App weder einen Hub noch eine
Anmeldung; bis dahin bleibt alles auf dem Handy. „Gerade läuft kein Einsatz mit Personen.“ heißt:
Der Hub kennt keinen passenden Einsatz.

### Nach dem Senden

1. Die Übersicht trägt jetzt ein Band „An …“ mit dem Stand: „Alles übermittelt“, „2 offen, wird
   gesendet“ oder „Wird gesendet, sobald die Einsatzleitung deine Anmeldung bestätigt.“ Jede
   Zeile der Liste zeigt die Registriernummer aus dem Hub, „offen“ oder „nicht zugestellt“.

   ![Übersicht nach dem Senden mit dem Band „An …“, der Rückmeldung „Übermittelt“ und den Registriernummern in der Liste](../bilder/sichtung-helfer-app/sichtung-verbunden.png)

2. Weiter sichten wie gewohnt. Jede neue Sichtung und jede Nachsichtung geht von selbst an den
   Einsatz, solange die App geöffnet ist.
3. Soll nichts mehr an den Einsatz gehen, im Menü „Nicht mehr senden“ wählen und die Rückfrage
   bestätigen. Was schon übermittelt ist, bleibt im Hub; das Band zeigt „Senden beendet“.
4. Zeigt das Band „Nicht zustellbar“, ist die Verbindung von der Hub-Seite her gelöst, mit dem
   Grund darunter, etwa „Der Einsatz ist beendet oder nicht mehr erreichbar.“ „Erneut an Hub
   senden“ öffnet die Liste der Einsätze wieder.

### An einen Einsatz senden, den ein ELW führt

1. In „An Hub senden“ den Einsatz mit „Führt …“ antippen und die Rückfrage mit „Senden“
   bestätigen.
2. Das Band zeigt „… beim ELW, Antwort folgt“, jede Zeile der Liste „beim ELW“: Der Hub hat die
   Sichtungen angenommen und reicht sie an das ELW weiter.

   ![Übersicht mit dem Band „An Brand Lager“ und „8 beim ELW, Antwort folgt“, in der Liste „beim ELW“ statt der Registriernummern](../bilder/sichtung-helfer-app/sichtung-beim-elw.png)

3. Weiter sichten wie gewohnt. Sobald das ELW geantwortet hat, meist nach wenigen Sekunden,
   stehen „Übermittelt“ und die Registriernummern da wie beim eigenen Hub.

### Was der Hub zurückmeldet

Solange die App mit dem Einsatz verbunden und geöffnet ist, holt sie jede Minute ab, was der Hub
zu ihren übermittelten Patienten weiß. Rechts im Band steht, wann zuletzt: „Hub 14:32“. Ohne Netz
bleibt der letzte Stand mit dieser Uhrzeit stehen. Führt ein ELW den Einsatz, meldet der Hub, was
er zuletzt vom ELW übernommen hat; hat sich das ELW seit einer Minute nicht beim Hub gemeldet,
bleibt der letzte Stand ebenso stehen.

1. Hat der Hub einen Patienten später gesichtet als dieses Handy, zeigt die Zeile die Kategorie
   aus dem Hub mit der Marke „Hub“; die Zähler zählen ihn dort. Im Verlauf des Patienten steht die
   Sichtung des Hubs mit „im Hub“. Sichtet das Handy danach selbst nach, gilt wieder diese
   Sichtung.

   ![Übersicht mit einem Patienten in der Kategorie aus dem Hub, Marke „Hub“, einem abtransportierten und einem stornierten Patienten](../bilder/sichtung-helfer-app/sichtung-hubstand.png)

### Storno und Verbleib aus dem Hub

1. Ist ein Patient im Hub storniert, ist die Zeile durchgestrichen und trägt „storniert“; die
   Zähler und das PDF zählen ihn nicht mehr mit. Wird dieselbe PAT-Nummer danach wieder
   eingegeben, legt die App einen neuen Patienten an.
2. Ist ein Patient nicht mehr vor Ort, trägt die Zeile „abtransportiert“, „abgemeldet“ oder
   „vermisst“; er zählt weiter mit.
3. Bei einem stornierten oder nicht mehr anwesenden Patienten steht auf seiner Seite statt
   „Nachsichten“ der Hinweis „Der Hub nimmt für diesen Patienten keine Sichtung mehr an.“

   ![Seite eines im Hub stornierten Patienten mit dem Hinweis statt „Nachsichten“](../bilder/sichtung-helfer-app/sichtung-storniert.png)

## Hintergrund

### Wer senden darf und wohin

Senden darf jedes Handy, das ein System-Admin der Organisation freigeschaltet hat, und jedes
Handy mit einer bestätigten Anmeldung über den QR-Code eines Einsatzes; einen eigenen Schalter
am Einsatz gibt es nicht. Ziel ist nur ein laufender Einsatz der eigenen Organisation mit dem
Modul „Personen“, den der Server des Handys selbst führt oder den ein gekoppeltes ELW führt
([Instanzkopplung](instanzkopplung.md)). Im zweiten Fall nimmt der Hub die Sichtungen an und
reicht sie beim nächsten Abgleich an das ELW weiter; dort legt das ELW die Personen an und
vergibt die Registriernummern, der Hub bringt die Antwort an das Handy zurück. Das geht, sobald
beide Seiten auf einem Stand sind, der das Weiterreichen kennt; sonst steht der Einsatz
ausgegraut in der Liste. Was das ELW nach 24 Stunden nicht abgeholt hat, meldet die App als
„nicht zugestellt“. Über
eine Anmeldung, die die Einsatzleitung noch nicht bestätigt hat, merkt die App die Sichtungen
vor und sendet sie nach der Bestätigung.

### Abgleich am Hub

Der Hub erkennt einen Patienten zuerst daran, dass er ihn schon einmal von diesem Handy bekommen
hat; eine wiederholte Sendung legt nichts doppelt an. Sonst vergleicht er die PAT-Nummer, so
aufbereitet wie in der App: aus einer Adresse nur der letzte Teil, ohne Leerzeichen und
Bindestriche, in Großbuchstaben.

- Genau eine anwesende Person mit dieser Nummer: Die Sichtungen ergänzen sie. Notiz und Fundort
  übernimmt der Hub nur, wenn die Person noch keine hat.
- Keine: Der Hub legt eine neue Person an, Status „betroffen“, mit PAT-Nummer, Fundort und Notiz.
- Mehrere: Der Hub legt eine neue Person an und nennt alle Registriernummern im
  Einsatztagebuch; die App zeigt „Im Hub mehrfach: …“. Zuordnen tut die Einsatzleitung.
- Eine vorläufige Nummer (ohne Tasche) legt der Hub nie mit einer anderen Person zusammen, auch
  nicht bei gleicher Nummer von einem anderen Handy.
- Eine Person, die im Hub storniert ist, gilt für die App als übermittelt. Ist sie nicht mehr
  anwesend, übernimmt der Hub die neuen Sichtungen nicht und nennt sie im Einsatztagebuch; die
  App zählt sie als „nicht übernommen“.

Die Registriernummer vergibt erst der Hub; die PAT-Nummer bleibt an der Person.

### Was im Einsatz ankommt

Die übernommenen Personen stehen in Liste, Raster und Karte der Betroffenen wie alle anderen.
Im Verlauf trägt jede Sichtung „über Helfer-App“ und den Namen „gesichtet von“, wenn es einen
gibt; eine geführte Sichtung dazu Verfahren und Grund, etwa „PRIOR: Atemstörung · Blutung
gestoppt“. Je Sendung entsteht ein Eintrag im Einsatztagebuch, etwa „Helfer-App (J. Muster): 8
Sichtungen übernommen, 6 neu (R-012 bis R-017), 2 ergänzt“, und, wenn Personen neu in SK I
sind, ein Hinweis „Sichtung I“ für die ganze Sendung statt einer je Person. Erfasst hat die
Personen das Handy, nicht die Person, die es freigeschaltet hat.

Führt ein ELW den Einsatz, steht all das am ELW. Als erfasst gilt dort ein Konto „Helfergeräte
über …“ mit dem Namen des Hubs, ohne Rolle und ohne Anmeldung; kam die Sendung über eine
Anmeldung per QR-Code, die das ELW selbst bestätigt hat, steht der Name dieser Anmeldung. Eine
große Sendung teilt der Hub in mehrere Stücke; jedes ergibt einen eigenen Eintrag.

### Die Verfahren

Die App kennt drei Vorsichtungsverfahren, jedes in der Fassung, die die Liste nennt: mSTaRT
(Checkliste Vorsichtung MAN Bayern, Version 1.0 vom 30.04.2025), PRIOR (PRIOR erweitert 2018) und
tacSTART (Checkliste Vorsichtung nach Ladehof et al. 2018). Fragen und Gründe sind eigene
Kurzfassungen; die Karten der Verfahren zeigt die App nicht. Vorschläge sind SK I, SK II, SK III
oder tot; SK IV und unverletzt schlägt keines der Verfahren vor. Die Kategorie wählen immer die
Helfenden.

Gespeichert wird nur bei der Fläche des Vorschlags: das Verfahren, die Frage, die ihn ausgelöst
hat, und ob eine Blutung gestoppt wurde. Sie stehen im PDF unter „Grund“ und gehen mit „An Hub
senden“ an den Einsatz. Verfahren, „Immer geführt“ und die Vorgabe der Organisation bleiben auf
dem Handy, auch nach „Sichtung beenden“; die Vorgabe holt die App mit der Liste der Einsätze
von ihrem Hub.

### Uhrzeit des Handys

Die App sendet ihre Uhrzeit mit; der Hub rechnet jeden Zeitpunkt um den Unterschied zu seiner
Uhr um. Eine Sichtung behält so ihren echten Zeitpunkt, auch wenn er vor dem Beginn des Einsatzes
liegt; die Erfassung der Person zählt frühestens ab dem Einsatzbeginn.

### Was zurückkommt

Die App fragt nur nach den Patienten, die der Hub ihr schon quittiert hat, und nur mit den
Kennungen, die sie selbst vergeben hat. Zurück kommen Registriernummer, die aktuelle Kategorie im
Hub mit Uhrzeit, ob sie von diesem Handy stammt, Storno und Verbleib (vor Ort, abtransportiert,
abgemeldet, vermisst); keine Namen, keine Notizen anderer, kein Ziel eines Transports. Was der Hub
meldet, bleibt eine Anzeige: Die App sendet es nie zurück, und Abholen verlängert die Frist
nicht. Führt ein ELW den Einsatz, antwortet der Hub aus dem, was ihm das ELW beim Abgleich
schickt (alle paar Sekunden): Registriernummern, Nachsichtungen und Storno sind dann die des ELW.
Antwortet das ELW länger als eine Minute nicht, sagt der Hub nur „noch beim ELW“, damit die App
keinen alten Stand als neu zeigt.
„Nicht mehr senden“ löst nur die Verbindung am Handy; im Hub bleibt alles stehen.

### Fristen

Die App löscht eine Sichtung 72 Stunden nach der letzten Änderung von selbst. Solange sie mit
einem Einsatz verbunden oder dort vorgemerkt ist und noch Patienten offen sind, löscht die Frist
nichts. „Sichtung beenden“ löscht sofort.

### Was gespeichert wird

Eine Sichtung liegt nur auf dem Handy, verschlüsselt mit einem eigenen Schlüssel, der nur bei
entsperrtem Gerät lesbar ist und nicht in die Gerätesicherung geht: PAT-Nummern oder vorläufige
Nummern, Kategorien mit Uhrzeit, Notizen, je Patient ein Fundort und, am eigenen Handy, der Name
aus dem Profil. Namen von Patienten speichert die App nicht; auch in die Notiz gehören keine.
Für den Fundort misst die App einmal beim Erfassen, nur solange sie geöffnet ist. Das PDF liegt
nur, solange das Teilen-Menü es braucht; was die gewählte App damit tut, liegt außerhalb der
Helfer-App. Kann das Handy den Schlüssel einer vorhandenen Sichtung nicht lesen, überschreibt es
sie nicht; dann hilft nur „Sichtung beenden“.

Eine Vorlage für die Datenschutz-Folgenabschätzung liegt im Repository unter
`docs/datenschutz/dsfa-vorlage-sichtung.md`.

### Ohne Netz

Sichten braucht nie Netz. Nach dem Verbinden sendet die App jede Änderung gebündelt nach zwei
Sekunden und beim Öffnen; fehlt das Netz, bleiben die Patienten „offen“ und gehen beim nächsten
Versuch hin. Im Hintergrund sendet die App nichts.

## Grundlagen und Quellen

- Architekturentscheidung zum Senden von Sichtungen: ADR-0156 (`docs/architektur/entscheidungen/`).
- Datenschutz: `docs/datenschutz/dsfa-vorlage-sichtung.md`.
