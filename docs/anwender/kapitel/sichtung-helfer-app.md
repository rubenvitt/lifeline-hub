---
titel: Sichtung mit der Helfer-App
gruppen: [alle, geraete]
reihenfolge: 767
quellen: [ios/HelferKern/Sources/HelferKern/Sichtung.swift, ios/HelferKern/Sources/HelferKern/SichtungSenden.swift, ios/Helfer/App/Seiten/SichtungSeiten.swift, ios/Helfer/App/Modell/SichtungsModell.swift, ios/Helfer/App/Dienste/Sichtungsablage.swift, ios/Helfer/App/Dienste/Sichtungspdf.swift, ios/Helfer/App/Dienste/Fundortdienst.swift, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Sichtung.kt, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/SichtungSenden.kt, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Anzeige.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/seiten/SichtungSeiten.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Sichtungsablage.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Sichtungspdf.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Fundortmessung.kt, src-tauri/faelle/helfer-sichtung.json, src/helfer/sichtung.rs, src/routes/helfer_geraet.rs, src/routes/helfer.rs, frontend/src/personen/PersonVerlauf.tsx]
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
2. Den Einsatz antippen. Ein Einsatz, den eine andere Stelle führt, steht ausgegraut mit „Führt …“
   und „Senden geht nur dort.“ und lässt sich nicht wählen.

   ![Seite „An Hub senden“ mit einem Einsatz zum Antippen und einem ausgegrauten Einsatz mit „Führt …“ und „Senden geht nur dort.“](../bilder/sichtung-helfer-app/sichtung-senden.png)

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

## Hintergrund

### Wer senden darf und wohin

Senden darf jedes Handy, das ein System-Admin der Organisation freigeschaltet hat, und jedes
Handy mit einer bestätigten Anmeldung über den QR-Code eines Einsatzes; einen eigenen Schalter
am Einsatz gibt es nicht. Ziel ist nur ein laufender Einsatz der eigenen Organisation mit dem
Modul „Personen“, den der Server des Handys selbst führt. Führt ein ELW den Einsatz und hält der
Hub nur den Spiegel ([Instanzkopplung](instanzkopplung.md)), lässt er sich nicht wählen. Über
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
gibt. Je Sendung entsteht ein Eintrag im Einsatztagebuch, etwa „Helfer-App (J. Muster): 8
Sichtungen übernommen, 6 neu (R-012 bis R-017), 2 ergänzt“, und, wenn Personen neu in SK I
sind, ein Hinweis „Sichtung I“ für die ganze Sendung statt einer je Person. Erfasst hat die
Personen das Handy, nicht die Person, die es freigeschaltet hat.

### Uhrzeit des Handys

Die App sendet ihre Uhrzeit mit; der Hub rechnet jeden Zeitpunkt um den Unterschied zu seiner
Uhr um. Eine Sichtung behält so ihren echten Zeitpunkt, auch wenn er vor dem Beginn des Einsatzes
liegt; die Erfassung der Person zählt frühestens ab dem Einsatzbeginn.

### Nur eine Richtung

Was im Hub geschieht, kommt nicht aufs Handy zurück: Eine Nachsichtung, Berichtigung oder
Stornierung im Hub zeigt die App nicht. „Nicht mehr senden“ löst nur die Verbindung am Handy;
im Hub bleibt alles stehen.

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
