---
titel: Helfer alarmieren
gruppen: [fuehrung, administration, geraete]
reihenfolge: 766
quellen: [frontend/src/stammdaten/HelferGruppenPaneel.tsx, frontend/src/stammdaten/HelferGeraeteTab.tsx, frontend/src/einsatz/HelferAlarmKopfKnopf.tsx, frontend/src/einsatz/HelferAlarmLinkAuftrag.tsx, frontend/src/pages/einstellungen/HelferAlarmDialog.tsx, frontend/src/pages/einstellungen/HelferAlarmPaneel.tsx, frontend/src/pages/einstellungen/helferAlarmKern.ts, crates/lifeline-fachmodule/src/helfer/alarm.rs, crates/lifeline-fachmodule/src/helfer/gruppe.rs, src/routes/helfer_alarm.rs, src/routes/helfer_geraet.rs, crates/lifeline-fachmodule/src/helfer/pager.rs, android/helferkern/src/main/kotlin/dev/rubeen/lifeline/helferkern/Alarme.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/seiten/AlarmSeite.kt, android/helfer/src/main/kotlin/dev/rubeen/lifeline/helfer/dienste/Alarmmitteilungen.kt, ios/HelferKern/Sources/HelferKern/Alarme.swift, ios/Helfer/App/Seiten/AlarmSeite.swift, ios/Helfer/Dienst/Dienst.swift, ios/Helfer/Dienst/Zustellmeldung.swift, src-tauri/faelle/helfer-alarm.json]
---

## Überblick

Mit dem Helfer-Alarm ruft die Einsatzverwaltung Helfende über ihr eigenes Handy **in** einen
laufenden Einsatz. Er ist ein eigener Alarmkanal neben Divera oder aPager: Die Handys klingeln wie
ein Pager, die Helfenden antworten mit „Komme“, „Komme in …“ oder „Komme nicht“, und die
Einsatzverwaltung sieht je Gerät, ob der Alarm angekommen ist und wer wann da ist. Wer kommt, ist
mit der Antwort am Einsatz angemeldet und wartet dort auf die Bestätigung wie nach „Ich bin dabei“.

Alarmiert wird je **Gruppe**. Gruppen legen System-Admins an, dort, wo sie Helfergeräte
freischalten, und ordnen ihnen die freigeschalteten Handys zu. Die Helfenden schalten den Empfang
in der App „Lifeline Helfer“ selbst ein. Wie ein Handy eingerichtet, freigeschaltet und am Einsatz
bestätigt wird, steht in [Helfer anmelden](helfer-anmelden.md).

Das Kapitel richtet sich an System-Admins (Gruppen), an die Einsatzverwaltung (Alarmieren,
Rückmeldungen, Beenden) und an die Helfenden (Empfang einschalten, Probealarm, Antworten).

## Abläufe

### Gruppen anlegen

Für System-Admins:

1. In der Verwaltung unter „Stammdaten“ „Helfergeräte“ öffnen. Unter dem Org-QR steht das Paneel
   „Gruppen“ mit jeder Gruppe und der Zahl ihrer Geräte.
2. Unter „Neue Gruppe, z. B. Sanität“ den Namen eingeben und „Anlegen“ wählen. Ein Name kommt je
   Organisation nur einmal vor.

   ![Paneel „Gruppen“ mit zwei Gruppen, je mit Zahl der Geräte und dem Aktionsmenü ⋮, darunter das Feld für eine neue Gruppe und „Anlegen“](../bilder/helfer-alarmieren/gruppen.png)

3. Im Aktionsmenü ⋮ einer Gruppe ändert „Umbenennen …“ den Namen. „Löschen …“ entfernt die Gruppe
   nach einer Rückfrage; die Geräte bleiben freigeschaltet, nur ohne diese Gruppe.

### Geräte Gruppen zuordnen

Für System-Admins:

1. „Freischalten …“ an einem beantragten Gerät öffnet den Dialog „… freischalten“ mit den
   Gruppen der Organisation. Die passenden ankreuzen und „Freischalten“ wählen.
2. Später ändert „Gruppen …“ im Aktionsmenü eines freigeschalteten Geräts die Zuordnung; der Dialog
   heißt dann „Gruppen von …“ und speichert mit „Speichern“.
3. Die Spalte „Gruppen“ der Liste „Freigeschaltet“ nennt die Gruppen des Geräts. Steht dort „keine,
   wird nie alarmiert“, erreicht kein Helfer-Alarm das Gerät.

### Alarmierung in der App einschalten

Für die Helfenden, am eigenen Handy, das freigeschaltet und mit Profil eingerichtet ist:

1. Auf der Startseite der App steht die Karte „Alarmierung“. „Alarmierung empfangen“ einschalten.
2. Fragt das Handy nach dem Recht für Mitteilungen, es erlauben.
3. Unter dem Schalter stehen Hinweise, solange etwas den Empfang stört, etwa „Mitteilungen sind
   aus. So kommt kein Alarm an.“ oder „Die Akku-Optimierung kann den Empfang beenden. Nimm die App
   davon aus.“ mit „Einstellungen öffnen“. Jeder Hinweis verschwindet, sobald die Ursache behoben
   ist.

   ![Startseite der Helfer-App mit einem laufenden Einsatz, darunter die Karte „Alarmierung“: „Alarmierung empfangen“ eingeschaltet, der Satz „Die Einsatzleitung kann dich über dieses Handy in einen Einsatz rufen.“ und „Probealarm an mich“](../bilder/helfer-alarmieren/alarmierung.png)

4. Ausschalten meldet das Handy für Alarme wieder ab.

### Probealarm an mich

Für die Helfenden:

1. Bei eingeschalteter Alarmierung und stehender Verbindung „Probealarm an mich“ in der Karte
   „Alarmierung“ wählen. Die App zeigt „Probealarm ist unterwegs.“
2. Das Handy klingelt wie bei einem echten Alarm, mit dem Titel „Probealarm“ und „So klingt ein
   Alarm. Antworten musst du nicht.“
3. Klingelt nichts, stimmt am Handy etwas nicht (Mitteilungen, Akku-Optimierung, Lautstärke); die
   Hinweise der Karte nennen die Ursache. Einen weiteren Probealarm gibt es nach einer Minute.

### Helfer alarmieren

Für die Einsatzverwaltung, an einem laufenden Einsatz, den die eigene Instanz führt:

1. Im Einsatzkopf das Zeichen „Helfer alarmieren“ wählen (auf schmalen Bildschirmen fehlt es).
   Gleichwertig: in den Einstellungen des Einsatzes „Geräte“ öffnen und im Paneel „Helfer-Alarm“
   „Helfer alarmieren …“ wählen.
   Aus einer Alarmmeldung: am Einsatzvorschlag „Einsatz anlegen“ und im Dialog „Anlegen und
   Helfer alarmieren“ wählen (Kapitel [Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)).
   Der neue Einsatz öffnet mit diesem Dialog.
2. Im Dialog „Helfer alarmieren“ die Gruppen ankreuzen. Jede Gruppe nennt „n von m erreichbar“:
   m Geräte träfe der Alarm, n davon erreichen ihn gerade.

   ![Dialog „Helfer alarmieren“ mit zwei Gruppen, je mit „… von … erreichbar“, einer davon angekreuzt, darunter das Feld „Text zum Alarm“ und unten „Abbrechen“ und „Alarm auslösen“](../bilder/helfer-alarmieren/alarmieren.png)

3. Im Feld „Text zum Alarm“ bei Bedarf einen kurzen Text ergänzen, etwa den Treffpunkt.
   Stichwort, Ort und Beginn nimmt der Alarm aus dem Einsatz.
4. „Alarm auslösen“ wählen. Die Meldung „Alarm an n Geräte, davon m erreichbar“ bestätigt es.
   Steht vorher „Kein Gerät erreichbar“, wird der Alarm trotzdem angelegt, klingelt aber nirgends.

Nachalarmiert wird mit einem weiteren Alarm, etwa an eine zweite Gruppe.

### Auf einen Alarm antworten

Für die Helfenden:

1. Ein Alarm klingelt als Mitteilung mit dem Stichwort als Titel, Ort und Text darunter. Antippen
   öffnet die Alarmseite; solange ein Alarm offen ist, führt auch das Band „Offener Alarm“ auf der
   Startseite dorthin.
2. Die Alarmseite zeigt Stichwort, „Ort“, „Text“ und „Alarmiert“ mit der Uhrzeit.
3. Eine Antwort wählen: „Komme“, „Komme in …“ mit 5, 10, 15 oder 30 Minuten, oder „Komme nicht“.

   ![Alarmseite der Helfer-App mit Stichwort, Ort, Text und Uhrzeit, darunter „Komme“, „Komme in …“ und „Komme nicht“](../bilder/helfer-alarmieren/alarm.png)

4. Nach dem Senden steht die Antwort oben unter „Deine Antwort“, dazu, was mit der Anmeldung
   geschah, etwa „Antwort gesendet. Du bist am Einsatz angemeldet.“ Ging das Anmelden schief,
   meldet es „Erneut anmelden“ noch einmal an.
5. Solange der Alarm offen ist, lässt sich die Antwort ändern; es zählt die letzte. Ist er
   beendet, steht dort „Der Alarm ist beendet.“

### Rückmeldungen lesen

Für die Einsatzverwaltung:

1. In den Einstellungen des Einsatzes „Geräte“ öffnen. Das Paneel „Helfer-Alarm“ steht über dem
   Bereich „Helfer“ und nennt im Kopf die offenen Alarme.
2. Jeder Alarm trägt „Alarm läuft“ oder „Alarm beendet“, Uhrzeit, wer ihn ausgelöst hat, die
   Gruppen und den Text. Die Zeile darunter zählt „kommen“, „kommen nicht“, „ohne Antwort“ und
   „nicht erreichbar“.
3. Darunter steht je Gerät der Name und sein Stand: zuerst, wer kommt, mit „da gegen …“ bei „Komme
   in …“, dann die ohne Antwort, dann die nicht erreichbaren, zuletzt, wer nicht kommt.

   ![Paneel „Helfer-Alarm“ mit „Alarm läuft“, Uhrzeit, Auslöser, Gruppe und Text, der Zählzeile und der Liste der Geräte mit „Komme“, „Komme in …“ samt „da gegen …“ und „angemeldet“, „ohne Antwort“ mit Zustellstand, „nicht erreichbar“ und „Komme nicht“](../bilder/helfer-alarmieren/rueckmeldungen.png)

4. Ohne Antwort zeigt die Zeile, wie weit der Alarm ist: „wird gesendet“, „übergeben“,
   „zugestellt“, „gesehen“ oder „nicht erreichbar“. Wer kommt und schon angemeldet ist, trägt
   „angemeldet“; die Anmeldung bestätigt die Einsatzverwaltung im Bereich „Helfer“ wie gewohnt.
5. Wer „ohne Antwort“ oder „nicht erreichbar“ ist, wird auf anderem Weg nachgefasst.

### Alarm beenden

Für die Einsatzverwaltung:

1. Im Paneel „Helfer-Alarm“ am laufenden Alarm „Beenden …“ wählen.
2. Die Rückfrage „Alarm beenden?“ mit „Beenden“ bestätigen. Die Geräte hören auf zu klingeln,
   weitere Antworten gehen nicht mehr ein.
3. Der Alarm bleibt als „Alarm beendet“ mit seinen Zählungen stehen; „Empfänger zeigen“ klappt die
   Geräte wieder auf.

## Hintergrund

### Wer das darf

Gruppen anlegen, umbenennen und löschen und Geräte zuordnen dürfen System-Admins, wie das
Freischalten selbst. Alarmieren und Beenden darf, wer am Einsatz Helfer verwaltet, also wer auch
Helfer-Anmeldungen bestätigt (Recht „Helfer einladen und bestätigen“, siehe
[Einsatzrollen](einsatzrollen.md)). Nur
diese Einsatzverwaltung sieht das Zeichen im Einsatzkopf und das Paneel „Helfer-Alarm“.

Alarmiert wird nur aus einem laufenden Einsatz, den die eigene Instanz führt. Ist der Einsatz ein
Spiegel oder führt ihn eine andere Instanz, steht im Paneel „alarmiert die führende Instanz“; dort
wird ausgelöst. Einen Alarm löst immer ein Mensch aus. Eine Alarmmeldung von Divera, BOSWatch oder
FE2 löst keinen Helfer-Alarm aus; der Weg geht über den Einsatz und dort über „Helfer alarmieren“.
„Anlegen und Helfer alarmieren“ am Einsatzvorschlag öffnet nur den Dialog, nichts ist darin
angekreuzt.

### Wer den Alarm bekommt

Ein Alarm geht nur an freigeschaltete Helfergeräte der eigenen Organisation, die in einer der
gewählten Gruppen sind. Nicht alarmiert wird ein Gerät

- ohne Gruppe, gesperrt oder nur beantragt,
- das schon an diesem Einsatz angemeldet ist,
- das schon einen offenen Alarm dieses Einsatzes hat.

Ein Gerät in zwei gewählten Gruppen bekommt den Alarm einmal; die Zahl „erreichbar“ im Dialog
zählt es dann doppelt. Die Empfänger stehen beim Auslösen fest. Wer danach einer Gruppe zugeordnet
wird, bekommt diesen Alarm nicht. Eine Auswahl nach Qualifikation gibt es nicht: der Server kennt
das Profil eines Handys erst mit der Anmeldung an einem Einsatz.

### Erreichbar und Zustellstand

„Erreichbar“ heißt beim Auslösen: Ein iPhone hat sich für Alarme angemeldet, ein Android-Handy
hatte in den letzten 3 Minuten Verbindung zum Server. Ein Gerät, das das nicht erfüllt, heißt „nicht
erreichbar“, nie „alarmiert“. Bekommt es den Alarm später doch, etwa beim Öffnen der App, gilt der
spätere Stand.

Der Zustellstand je Gerät:

- „wird gesendet“: erreichbar, aber noch nicht übergeben.
- „übergeben“: der Apple-Dienst hat den Alarm angenommen bzw. der Server hat ihn auf die offene
  Verbindung des Android-Handys geschrieben.
- „zugestellt“: das Handy selbst meldet, dass der Alarm angekommen ist.
- „gesehen“: die App hat den Alarm geöffnet oder abgerufen.

### Antwort und Anmeldung

„Komme“ und „Komme in …“ melden das Handy gleich am Einsatz an, mit dem Profil vom Handy und
**unbestätigt**, wie „Ich bin dabei“. Die Einsatzverwaltung bestätigt wie in
[Helfer anmelden](helfer-anmelden.md) und nimmt die Person dabei als Kraft auf. Ist die
Selbstanmeldung am Einsatz gerade aus, zählt die Antwort trotzdem, angemeldet wird nicht; die App
meldet „Antwort gesendet. Anmelden geht an diesem Einsatz gerade nicht.“ Ist das Handy noch an einem
anderen Einsatz angemeldet, bleibt es dort, und die Antwort geht trotzdem ein.

Wechselt jemand auf „Komme nicht“, endet eine noch unbestätigte Anmeldung aus diesem Alarm. Eine
bestätigte bleibt stehen; die Zeile trägt dann „Widerspruch: noch angemeldet“, und die
Einsatzverwaltung klärt das direkt. Eine weitere Antwort gibt es nicht: „Komme später“ ist
„Komme in …“, wer Bedingungen hat, ruft an.

### Erinnerung und Ende

Ohne Antwort klingelt ein Alarm 2 und 5 Minuten nach dem Auslösen noch einmal, als
„Erinnerung · …“, danach nicht mehr. Unter iOS schickt der Server die Erinnerung, unter Android
die App selbst.

Ein Alarm endet mit „Beenden …“, mit dem Ende des Einsatzes und wenn eine andere Instanz die
Führung des Einsatzes übernimmt. Danach verschwindet er von den Handys, Erinnerungen hören auf, und
weitere Antworten lehnt der Server ab. Die bisherigen Antworten bleiben im Paneel lesbar, auch nach
dem Einsatzende.

### Einsatztagebuch

Das Auslösen steht im Einsatztagebuch als „Helfer alarmiert: Gruppen …, n Geräte, davon m
erreichbar“, das Beenden mit den Zählungen („Helfer-Alarm beendet: … kommen, … kommen nicht, …
ohne Antwort“); das gilt auch, wenn der Alarm mit dem Einsatzende endet. Einzelne Antworten stehen
nicht im Einsatztagebuch. Übernimmt eine andere Instanz die Führung, gibt es keinen Eintrag zum
Ende. Der Probealarm steht nirgends.

### Grenzen am Handy

- **Android:** Die App empfängt nur über eine dauernde Verbindung zum Server, ohne Google-Dienst.
  Solange die Alarmierung eingeschaltet ist, hält sie ein Dienst mit der ruhigen Mitteilung
  „Alarmierung empfangsbereit“. Nach einem Neustart oder Update startet er von selbst wieder, nur
  wenn der Schalter an ist, und erst, wenn das Handy einmal entsperrt wurde. Die Akku-Optimierung
  kann ihn beenden; dann kommt kein Alarm an. Ein Alarm klingelt über die Weckerlautstärke, also
  auch lautlos, im Dauerton und als Vollbild über dem Sperrbildschirm, wenn das Handy Vollbild
  erlaubt; sonst steht „Alarme dürfen nicht als Vollbild erscheinen. Du siehst sie nur als
  Mitteilung.“ in der Karte.
- **iOS:** Der Alarm kommt über den Apple-Dienst, auch bei beendeter App; der Inhalt ist
  verschlüsselt und nur auf dem Handy lesbar. Beim Anzeigen meldet das Handy einmal die Zustellung
  an den Server. Ohne erlaubte „Kritische Hinweise“ zeigt die Karte „Bei Stumm oder Fokus klingelt
  der Alarm noch nicht. Dafür fehlt eine Freigabe von Apple.“: stumm vibriert das iPhone dann nur.
- **Kein Ersatz für den Rückfallkanal:** Es gibt keine SMS, keinen Anruf und keine Warteschlange.
  Ein Handy ohne Netz, mit ausgeschalteter Alarmierung oder beendetem Dienst bekommt den Alarm erst
  beim nächsten Öffnen der App, solange er offen ist. Wer zuverlässig erreicht werden muss, wird
  zusätzlich über Divera, aPager oder Telefon alarmiert.
- Alarmiert wird nur in Einsätze der Heimat, an der das Handy freigeschaltet ist.

### Was gespeichert wird

Am Server stehen zum Alarm Einsatz, Text, wer ihn wann ausgelöst und beendet hat, die Gruppen und
je Gerät die Zeitpunkte der Zustellung, die Antwort und eine daraus entstandene Anmeldung. Der
Alarmtext steht in keinem Protokoll. Gruppen und ihre Zuordnung bleiben an der Instanz und gehen
nicht an andere. Die App legt Alarme nicht in Dateien ab.
