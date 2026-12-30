---
titel: Anbindungen
gruppen: [administration]
reihenfolge: 795
quellen: [crates/lifeline-einsatz/src/benachrichtigung/adapter.rs, frontend/src/pages/einstellungen/Anbindungen.tsx, frontend/src/pages/einstellungen/AnbindungAnsicht.tsx, frontend/src/api/anbindungen.ts, src/routes/anbindungen.rs, crates/lifeline-fachmodule/src/public_api/machine.rs, crates/lifeline-fachmodule/src/public_api/routen.rs, crates/lifeline-fachmodule/src/public_api/rechner.rs, crates/lifeline-fachmodule/src/public_api/zugang.rs, crates/lifeline-fachmodule/src/public_api/kommando.rs, crates/lifeline-fachmodule/src/public_api/freigabe.rs, crates/lifeline-fachmodule/src/public_api/meldung_vorschlag.rs, crates/lifeline-fachmodule/src/public_api/scope.rs, frontend/src/pages/einstellungen/EinwurfZugaenge.tsx, frontend/src/api/einwurfZugaenge.ts, src/routes/einwurf_zugaenge.rs, frontend/src/pages/einstellungen/EinwurfAlarmDialoge.tsx, crates/lifeline-fachmodule/src/alarmuebernahme/mod.rs, crates/lifeline-fachmodule/src/alarmuebernahme/profil.rs, crates/lifeline-fachmodule/src/alarmuebernahme/normalform.rs, crates/lifeline-fachmodule/src/alarmuebernahme/repo.rs, crates/lifeline-fachmodule/src/alarmuebernahme/veranstaltung.rs, crates/lifeline-fachmodule/src/public_api/einwurf/mod.rs, crates/lifeline-fachmodule/src/public_api/einwurf/routen.rs, crates/lifeline-fachmodule/src/public_api/einwurf/ablage.rs, crates/lifeline-fachmodule/src/public_api/drossel.rs, crates/lifeline-kern/src/extract.rs, crates/lifeline-fachmodule/src/public_api/einsaetze.rs, crates/lifeline-fachmodule/src/public_api/events.rs, frontend/src/pages/einstellungen/AnbindungWebhook.tsx, src/routes/anbindungen_webhook.rs, crates/lifeline-fachmodule/src/public_api/webhook/mod.rs, crates/lifeline-fachmodule/src/public_api/webhook/lauf.rs, crates/lifeline-fachmodule/src/public_api/webhook/ziel.rs, crates/lifeline-fachmodule/src/public_api/webhook/zustand.rs, crates/lifeline-fachmodule/src/public_api/webhook/repo.rs, crates/lifeline-fuehrung/src/instanz/zertifikat.rs, frontend/src/pages/einstellungen/AdapterPaneel.tsx, frontend/src/pages/einstellungen/AdapterAnsicht.tsx, frontend/src/pages/einstellungen/AdapterVeranstaltungen.tsx, frontend/src/pages/einstellungen/AdapterWebhook.tsx, crates/lifeline-fachmodule/src/adapter/ausloeser.rs, frontend/src/pages/einstellungen/AnbindungDialoge.tsx, frontend/src/pages/einstellungen/adapterAnzeige.ts, frontend/src/components/Geheimfeld.tsx, frontend/src/api/adapter.ts, src/routes/adapter.rs, crates/lifeline-fachmodule/src/adapter/lauf.rs, crates/lifeline-fachmodule/src/adapter/zustand.rs, crates/lifeline-fachmodule/src/adapter/geheimnis.rs, crates/lifeline-fachmodule/src/adapter/repo.rs, crates/lifeline-fachmodule/src/adapter/art.rs, crates/lifeline-fachmodule/src/veranstaltung_extern/art.rs, crates/lifeline-fachmodule/src/veranstaltung_extern/vertrag.rs, crates/lifeline-fachmodule/src/veranstaltung_extern/repo.rs, crates/lifeline-fachmodule/src/adapter/arten/stammdaten_abruf.rs, crates/lifeline-fachmodule/src/adapter/arten/hiorg_efs.rs, crates/lifeline-fachmodule/src/drohne/hls.rs, crates/lifeline-fachmodule/src/stammdaten_eingang/schnappschuss.rs, src/routes/stammdaten_schnappschuss.rs, frontend/src/stammdaten/SchnappschussHinweis.tsx, frontend/src/stammdaten/StammdatenEinlesen.tsx, frontend/src/kraefte/OrtungKoppelnDialog.tsx, crates/lifeline-einsatz/src/ortung/kopplung.rs, crates/lifeline-fuehrung/src/ortung/uebernahme.rs, src/routes/ortung.rs, crates/lifeline-fachmodule/src/adapter/smtp_art.rs, crates/lifeline-fachmodule/src/adapter/smtp.rs, crates/lifeline-fachmodule/src/adapter/matrix_art.rs, crates/lifeline-fachmodule/src/adapter/matrix.rs, crates/lifeline-fachmodule/src/drohne/art.rs, crates/lifeline-fachmodule/src/adapter/sipgate_fax_art.rs, crates/lifeline-fachmodule/src/adapter/sipgate.rs, src/routes/threema_callback.rs, crates/lifeline-fachmodule/src/adapter/threema/callback.rs, crates/lifeline-fuehrung/src/ortung/fern.rs, crates/lifeline-fuehrung/src/instanz/spiegel/fuehrung.rs, src/routes/einsatz_einheit.rs, src/routes/einsatz_anbindungen.rs, crates/lifeline-fachmodule/src/erinnerung/scheduler.rs, crates/lifeline-fachmodule/src/adapter/sprachmodell_art.rs, crates/lifeline-fachmodule/src/adapter/arten/divera.rs, crates/lifeline-fachmodule/src/adapter/arten/divera_fms.rs, crates/lifeline-fachmodule/src/fahrzeug/divera.rs, frontend/src/pages/einstellungen/AdapterDiveraFahrzeuge.tsx, crates/lifeline-fachmodule/src/alarmuebernahme/divera.rs, crates/lifeline-fachmodule/src/alarmuebernahme/adapter.rs, crates/lifeline-fachmodule/src/alarmuebernahme/divera/zaehlung.rs, frontend/src/einsatzvorschlag/DiveraZahlen.tsx]
---

## Überblick

Eine **Anbindung** ist der Zugang eines Fremdsystems zu Lifeline Hub: etwa ein Alarm-Adapter
der Leitstelle, ein Einsatzbuch oder eine Brücke für Positionen. Das Fremdsystem meldet sich mit
einem eigenen Schlüssel an und darf nur, was der Zugang an **Rechten** trägt.

Manche Absender können sich nicht mit einem eigenen Schlüssel anmelden, sondern nur eine Adresse
aufrufen: BOSWatch, FE2 mit „URL öffnen“ oder OsmAnd. Für sie gibt es
den **Einwurf-Zugang**. Seine Adresse enthält einen geheimen Schlüssel. Über sie lässt sich nur
einliefern, nichts lesen.

Ein **Adapter** geht den umgekehrten Weg: Lifeline Hub ruft selbst bei einem Fremdsystem ab, im
Hintergrund und in einem festen Takt. Seine Zugangsdaten (Geheimnisse) liegen verschlüsselt auf
dem Server und lassen sich nur setzen, nie wieder lesen. Das Paneel „Adapter“ erscheint, sobald
der Server eine Adapterart kennt.

Anbindungen, Einwurf-Zugänge und Adapter legt der System-Admin in der Verwaltung unter
„Einstellungen“, „Anbindungen“ an. Wie ein Fremdsystem den Zugang technisch nutzt, steht in der Anleitung für
Entwickler (`docs/api/maschinenzugang.md`, für den Einwurf `docs/api/einwurf.md`). Wie ein
Lagemonitor angebunden wird und seinen Einsatz bekommt, steht unter
[Externe Lagemonitore](externe-lagemonitore.md).

## Abläufe

### Anbindung anlegen

Für den System-Admin:

1. In der Verwaltung unter „Einstellungen“ „Anbindungen“ wählen.
2. „Anbindung anlegen“ wählen, einen „Name“ eintragen, etwa „Alarm-Adapter Wache 1“, und unter
   „Rechte“ ankreuzen, was das Fremdsystem darf. Optional „Gültig bis“ setzen.
3. „Anlegen und Code zeigen“ wählen. Der Dialog zeigt einen Code wie `ABCD-EFGH-JKMN-PQRS`, wie
   lange er gilt (15 Minuten) und das Kommando zum Einlösen.
4. Den Code an den Betreiber des Fremdsystems geben und „Fertig“ wählen. Der Code ist danach
   nicht mehr abrufbar; der Dialog schließt nur über „Fertig“, damit er nicht versehentlich
   verschwindet. Danach steht die Ansicht der neuen Anbindung.

Der Kopf zeigt „wartet auf Schlüssel“, bis das Fremdsystem den Code eingelöst hat. Danach steht
dort „aktiv“ und im Paneel „Schlüssel“ der Fingerabdruck seines Schlüssels. Das Kommando zum Einlösen nennt denselben
Fingerabdruck; stimmen beide überein, hat das richtige Gerät eingelöst.

### Rechte oder Name ändern

1. In der Liste den Namen der Anbindung wählen. Die Ansicht der Anbindung öffnet sich.
2. Im Paneel „Zugang“ „Bearbeiten“ wählen.
3. Name, „Gültig bis“ oder Rechte ändern und „Speichern“ wählen. Ein leeres „Gültig bis“ heißt:
   gilt bis zum Widerruf.

Hat ein anderer Admin die Anbindung inzwischen geändert, fragt die Seite „Zwischenzeitlich
geändert“: „Verwerfen und neu laden“ zeigt seinen Stand, „Meine Änderung übernehmen“ speichert
den eigenen.

### Schlüssel wechseln

Wenn das Fremdsystem neu aufgesetzt wird oder sein Schlüssel verloren ist:

1. Im Menü der Zeile „Neuer Code (Schlüssel wechseln)“ wählen, oder in der Ansicht der
   Anbindung „Neuer Code“.
2. Den neuen Code wie beim Anlegen weitergeben.

Bis das Fremdsystem mit dem neuen Schlüssel zum ersten Mal anfragt, zeigt die Anbindung beide
Fingerabdrücke, und der alte Schlüssel gilt weiter. Danach gilt nur noch der neue.

### Anbindung widerrufen

1. Im Menü der Zeile oder im Kopf der Ansicht „Widerrufen …“ wählen.
2. Die Rückfrage mit „Widerrufen“ bestätigen.

Ab sofort kommt das Fremdsystem nicht mehr herein. Die Anbindung bleibt mit „widerrufen“ stehen,
samt Zeitpunkt und wer widerrufen hat.

### Webhook einrichten

Für den System-Admin:

1. In der Ansicht der Anbindung im Paneel „Webhook“ „Webhook einrichten“ wählen.
2. Unter „Ziel-URL“ die Adresse eintragen, die das Fremdsystem nennt; sie beginnt mit
   `https://`.
3. Unter „Ereignisarten“ ankreuzen, was zugestellt werden soll. Arten, die die Rechte der
   Anbindung nicht öffnen, stehen ausgegraut mit dem fehlenden Recht.
4. Nur für ein Fremdsystem im lokalen Netz, etwa im ELW: „Ziel im lokalen Netz erlauben“
   ankreuzen.
5. „Einrichten“ wählen.

Danach stehen die Paneele „Webhook“, „Zustellung“ und „Zustellungen“. Ohne Verbindung zum
Server sind die Aktionen gesperrt. Die „Webhook-Kennung (aud)“
braucht der Betreiber des Fremdsystems, um die Zustellungen zu prüfen. Ziel, Arten und die
Ausnahme ändert „Bearbeiten“ im Paneel „Webhook“.

### Fingerabdruck des Ziels hinterlegen

Für den System-Admin, wenn das Ziel ein selbst ausgestelltes Zertifikat zeigt, etwa im ELW:

1. Im Dialog „Webhook einrichten“ oder nach „Bearbeiten“ im Paneel „Webhook“ die Ziel-URL
   eintragen und, für ein Ziel im lokalen Netz, „Ziel im lokalen Netz erlauben“ ankreuzen.
2. Neben „Zertifikat“ „Vom Ziel holen“ wählen.
3. Den Fingerabdruck im Dialog „Zertifikat des Ziels“ mit dem am Zielgerät vergleichen und nur
   bei Gleichheit „Übernehmen“ wählen.
4. „Einrichten“ bzw. „Speichern“ wählen.

Statt Schritt 2 und 3 lässt sich der Fingerabdruck auch einfügen, mit oder ohne Doppelpunkte.
Ein leeres Feld entfernt ihn beim Speichern.

### Testereignis senden

1. Im Paneel „Zustellung“ „Testereignis senden“ wählen; bei einem angehaltenen Webhook steht es
   im Menü „Weitere Aktionen zum Webhook“ neben „Wieder aufnehmen“.
2. Das Ergebnis steht sofort darunter, etwa „Testereignis: zugestellt (204)“ oder der Grund des
   Fehlschlags, und als „Test“ unter „Zustellungen“.

Ein Testereignis ändert nichts an der Zustellung: Ein angehaltener Webhook bleibt angehalten.

### Webhook wieder aufnehmen

1. Bei einem angehaltenen Webhook im Paneel „Zustellung“ „Wieder aufnehmen“ wählen.

Die Zustellung beginnt beim nächsten Durchgang wieder, mit dem Ereignis, an dem sie stehen blieb.

### Webhook entfernen

1. Im Paneel „Zustellung“ das Menü „Weitere Aktionen zum Webhook“ öffnen und „Webhook
   entfernen …“ wählen. Meldet sich die Instanz bei einem Hub oder ist die Anbindung widerrufen,
   steht „Webhook entfernen …“ allein als Knopf im Paneel.
2. Die Rückfrage mit „Entfernen“ bestätigen.

Webhook und Verlauf sind danach gelöscht. Ein neuer Webhook beginnt beim aktuellen Stand.

### Einwurf-Zugang anlegen

Für den System-Admin:

1. In der Verwaltung unter „Einstellungen“ „Anbindungen“ wählen. Unter den Anbindungen steht das
   Paneel „Einwurf-Zugänge“.
2. „Einwurf-Zugang anlegen“ wählen und einen „Name“ eintragen, etwa „BOSWatch Wache 1“.
3. Unter „Zweck“ wählen, was der Absender einliefert: „Alarmmeldungen einliefern“ oder
   „Positionen einliefern“. Optional „Gültig bis“ setzen.
4. „Anlegen und Adresse zeigen“ wählen. Der Dialog zeigt die Adresse, die der Absender aufruft,
   und darunter den Schlüssel allein.
5. Die Adresse beim Absender eintragen und „Fertig“ wählen. Adresse und Schlüssel sind danach
   nicht mehr abrufbar; der Dialog schließt nur über „Fertig“.

Die Zeile zeigt „aktiv“, den Zweck und „noch nie genutzt“. Nach dem ersten angenommenen Einwurf
steht dort „zuletzt genutzt“ mit der Uhrzeit.

### Schlüssel eines Einwurf-Zugangs wechseln

Wenn die Adresse in fremde Hände geraten sein kann:

1. Im Menü der Zeile „Schlüssel wechseln …“ wählen.
2. Die Rückfrage mit „Schlüssel wechseln“ bestätigen.
3. Die neue Adresse beim Absender eintragen und „Fertig“ wählen.

Der bisherige Schlüssel gilt ab der Bestätigung nicht mehr. Bis die neue Adresse beim Absender
eingetragen ist, werden seine Einwürfe abgelehnt; gesperrt wird dadurch niemand. Ein abgelaufener
Zugang bekommt keinen neuen Schlüssel: Sein Menü bietet nur „Widerrufen …“, danach wird er neu
angelegt.

### Alarmübernahme einrichten

Für den System-Admin, an einem Einwurf-Zugang mit dem Zweck „Alarmmeldungen einliefern“. Erst
mit der vermerkten Freigabe wird aus einer Alarmmeldung ein Einsatzvorschlag auf der
Einsatzliste (Hintergrund: „Vom Alarm zum Einsatzvorschlag“).

1. Im Menü der Zeile „Profil ändern …“ wählen, das Profil des Absenders wählen („Normalform“,
   „BOSWatch“, „Fireboard“ oder „FE2“) und „Profil übernehmen“ wählen. Ein neuer Zugang steht auf
   „Normalform“.
2. Im Menü der Zeile „Freigabe vermerken …“ wählen. Unter „Stelle“ eintragen, wer die Übernahme
   freigegeben hat, etwa „Leitstelle Musterkreis“, unter „Freigegeben am“ das Datum, und
   „Freigabe vermerken“ wählen. Die Zeile zeigt danach „Freigabe“ mit Stelle und Datum statt
   „ohne Freigabe“.
3. „Probealarm auslösen“ wählen. Auf der Einsatzliste erscheint ein Einsatzvorschlag mit der Marke
   „Probe“ (Kapitel [Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)).
4. Einen echten Alarm des Absenders abwarten oder dort einen Testalarm auslösen. Die Zeile zeigt
   „letzte Meldung“ mit der Uhrzeit und was aus ihr wurde, etwa „Vorschlag“.

Eine vermerkte Freigabe lässt sich über „Freigabe ändern …“ berichtigen und über „Freigabe
entfernen …“ mit Rückfrage zurücknehmen. Danach werden neue Alarmmeldungen nur noch abgelegt.

### Ortung für ein Fahrzeug einrichten

Für den System-Admin; das Koppeln selbst übernehmen Einsatzverwaltung und Führungspersonal. Die Ortung zeigt die Position des Geräts in einem
Fahrzeug auf der Lagekarte (Hintergrund: „Ortung von Fahrzeugen“).

1. In der Verwaltung unter „Einstellungen“ „Einsatz-Vorgaben“ im Bereich „Ortung“ den Schalter
   „Ortung im Einsatz“ einschalten (Kapitel [Helfer anmelden](helfer-anmelden.md)). Beim
   Einschalten bestätigt der System-Admin, dass eine Einwilligung bzw. eine Betriebs- oder
   Dienstvereinbarung vorliegt; der Server hält fest, wer es wann bestätigt hat. Der Schalter gilt
   für die ganze Organisation, für die Helfer-App wie für die Ortung über den Einwurf. Bei einer
   Direktkopplung zweier ELW gilt er je ELW und muss an beiden eingeschaltet sein.
2. Wie unter „Einwurf-Zugang anlegen“ einen Zugang mit dem Zweck „Positionen einliefern“
   anlegen und die Adresse im Gerät eintragen, etwa als Server-URL in OsmAnd oder im Traccar
   Client. Als Kennung („Device ID“) eine Bezeichnung wählen, die sich dem Fahrzeug zuordnen lässt.
3. Das Gerät sendet seine Position. Erst dann erscheint die Kennung in der Auswahl.
4. Im Einsatz bei „Fahrzeuge“ in der Zeile des Fahrzeugs „Weitere Aktionen“ und „Ortung koppeln …“
   wählen, die Kennung ankreuzen und „Koppeln“ wählen (Kapitel [Fahrzeuge und FMS](fahrzeuge.md)).
   Im Verbund Hub und ELW wird am ELW gekoppelt, der Zugang liegt am Hub. Bei einer
   Direktkopplung zweier ELW wird am ELW gekoppelt, das den Einsatz führt; der Zugang kann an
   jedem der beiden liegen (Abschnitt „Ortung von Fahrzeugen“).

### Einwurf-Zugang widerrufen

1. Im Menü der Zeile „Widerrufen …“ wählen.
2. Die Rückfrage mit „Widerrufen“ bestätigen.

Ab sofort werden Einwürfe mit diesem Schlüssel abgelehnt. Der Zugang bleibt mit „widerrufen“
stehen, samt Zeitpunkt und wer widerrufen hat. Name, Zweck und „Gültig bis“ eines Einwurf-Zugangs
lassen sich nicht nachträglich ändern: Dafür wird der Zugang widerrufen und neu angelegt.

### Adapter anlegen

Für den System-Admin:

1. In der Verwaltung unter „Einstellungen“ „Anbindungen“ wählen. Unter den Einwurf-Zugängen steht
   das Paneel „Adapter“.

   ![Paneel „Adapter“ mit einem gestörten, einem angehaltenen und einem ausgeschalteten Adapter](../bilder/anbindungen/adapter-liste.png)

2. „Adapter anlegen“ wählen, unter „Art“ die Art des Fremdsystems wählen und einen „Name“
   eintragen, etwa „Alarmquelle Leitstelle“.
3. Die Felder der Art ausfüllen, etwa die Adresse, und das „Intervall“ in Sekunden prüfen. Die Art
   schlägt ein Intervall vor und nennt das kleinste erlaubte. Eine Art für den Versand (E-Mail,
   Matrix, Fax) hat kein Feld „Intervall“: sie prüft ihre Verbindung in einem festen Takt.
4. Nur für einen Server im lokalen Netz: „Ziel im lokalen Netz erlauben“ ankreuzen.
5. „Anlegen“ wählen. Danach steht die Ansicht des neuen Adapters.

Ein neuer Adapter ruft sofort ab. Fehlt ihm ein Geheimnis, das seine Art verlangt, wartet er
still mit „Geheimnis fehlt“, bis alle gesetzt sind.

### Drohnenbild aus dem eigenen Medienserver

Sendet die Drohnen-App in einen eigenen Medienserver (etwa MediaMTX), zeigt die Lagekarte dessen
Livebild ohne Suchlage:

1. Einen Adapter der Art „Drohnenbild (HLS-Adresse)“ anlegen.
2. Unter „Adresse der Playlist“ die HLS-Adresse eintragen, etwa
   `http://10.0.0.5:8888/drohne/index.m3u8`. `http://` geht nur zu einer privaten IP-Adresse und
   nur mit „Ziel im lokalen Netz erlauben“; sonst `https://`.
3. Verlangt der Medienserver eine Anmeldung, „Benutzer“ eintragen und danach das Geheimnis
   „Passwort“ setzen.
4. Im Einsatz die Quelle zuschalten wie eine aus Suchlage.

Der Adapter zeigt nur das Bild, keine Position der Drohne. Sendet gerade niemand, bleibt er „ok“
und das Videofenster zeigt „Kein Livebild“.

### Mailserver für den Versand einrichten

Für den System-Admin; jede Organisation hat höchstens eine E-Mail-Anbindung:

1. Unter „Einstellungen“ „Anbindungen“ im Paneel „Adapter“ „Adapter anlegen“ wählen und die Art
   „E-Mail (SMTP)“ wählen.
2. „Server“ (Name oder Adresse des Mailservers), „Port“, „Verschlüsselung“ („starttls“ oder
   „tls“), „Benutzer“, „Absenderadresse“ und optional „Absendername“ ausfüllen.
3. „Anlegen“ wählen und in der Ansicht des Adapters das „Passwort“ als Geheimnis setzen.
4. „Verbindung prüfen“ wählen. Das Ergebnis steht im Verlauf; es wird keine Mail gesendet.

Ohne diese Anbindung meldet der Senden-Dialog „Kein Mailserver eingerichtet“; ist sie angehalten,
„Mailanbindung angehalten“.

### Sprachmodell für Lageberichte einrichten

Für den System-Admin; jede Organisation hat höchstens eine Anbindung „Sprachmodell“. Mit ihr
bietet der Lagevortrag zur Information „Vorformulieren“ an (Kapitel
[Lageberichte](lageberichte.md)). Die Inhalte der Übernahme gehen dabei an das Sprachmodell:
entweder ein Modell im eigenen Netz oder ein Anbieter, mit dem die Organisation einen Vertrag zur
Auftragsverarbeitung hat.

1. Unter „Einstellungen“ „Anbindungen“ im Paneel „Adapter“ „Adapter anlegen“ wählen und die Art
   „Sprachmodell“ wählen.
2. „Adresse (OpenAI-kompatibel, etwa …/v1)“ und „Modell“ ausfüllen. Ein Modell im eigenen Netz
   braucht dazu „Ziel im lokalen Netz erlauben“; mit `http` nur über seine IP-Adresse.
3. „Anlegen“ wählen und, wenn der Dienst einen verlangt, in der Ansicht des Adapters den
   „API-Schlüssel“ als Geheimnis setzen.
4. „Verbindung prüfen“ wählen. Die Prüfung fragt nur die Liste der Modelle ab; es geht kein
   Inhalt hinaus.

Dieselbe Anbindung formuliert in Übungen die Meldungen der gespielten Stellen (Kapitel
[Übungsregie](uebungsregie.md)); dorthin gehen
nur Vorlagen mit Platzhaltern, keine Namen.

Ist die Anbindung angehalten oder gelöscht, verschwindet „Vorformulieren“, und die gespielten
Stellen nutzen ihre Textbausteine.

### Matrix-Konto für den Versand einrichten

Für den System-Admin; jede Organisation hat höchstens ein Matrix-Konto:

1. Auf dem Homeserver ein eigenes Konto für den Versand anlegen (etwa `@lifeline:beispiel.de`)
   und es in die Räume der Stellen einladen, die nicht öffentlich sind.
2. Für dieses Konto ein Access-Token mit einer **eigenen, neuen Anmeldung** holen, etwa über die
   Anmeldung der Client-API des Homeservers (`POST /_matrix/client/v3/login`). Kein Token aus
   einer laufenden Sitzung von Element oder einem anderen Client kopieren: es gehört dem Gerät
   dieser Sitzung.
3. Unter „Einstellungen“ „Anbindungen“ im Paneel „Adapter“ „Adapter anlegen“ wählen und die Art
   „Matrix“ wählen.
4. Unter „Homeserver“ die Adresse der Client-API eintragen (`https://matrix.beispiel.de`), nicht
   nur den Servernamen; optional einen „Anzeigename“, unter dem der Versand im Raum erscheint.
5. „Anlegen“ wählen und in der Ansicht des Adapters das „Access-Token“ als Geheimnis setzen.
6. „Verbindung prüfen“ wählen. Es wird nichts gesendet. Im Paneel „Verifizierung“ steht, wie das
   Gerät des Versands bei den Empfängern erscheint.

Ohne dieses Konto sind im Senden-Dialog die Matrix-Räume nach dem Senden mit „Kein Matrix-Konto
eingerichtet“ gesperrt; ist es angehalten, mit „Das Matrix-Konto ist angehalten“.

### Threema Gateway für den Versand einrichten

Für den System-Admin; jede Organisation hat höchstens ein Threema-Gateway. Vorher bei Threema eine
**E2E-ID** für das Gateway beantragen (sie beginnt mit `*`, etwa `*LAGE123`) und dafür mit dem
Werkzeug von Threema ein Schlüsselpaar erzeugen; Threema nennt danach das API-Secret:

1. Unter „Einstellungen“ „Anbindungen“ im Paneel „Adapter“ „Adapter anlegen“ wählen und die Art
   „Threema Gateway“ wählen.
2. Unter „Gateway-ID (etwa *LAGE123)“ die ID in Großbuchstaben eintragen.
3. „Anlegen“ wählen und in der Ansicht des Adapters „API-Secret“ und „Privater Schlüssel“ als
   Geheimnisse setzen. Der private Schlüssel hat 64 Hex-Zeichen und darf mit `private:` beginnen,
   wie ihn das Werkzeug von Threema ausgibt.
4. „Verbindung prüfen“ wählen. Es wird nichts gesendet. Das Paneel „Guthaben“ zeigt die
   verbleibenden Credits; bei 0 steht dort „Kein Guthaben: jeder Versand scheitert, bis Credits
   nachgekauft sind.“
5. Für Empfangs- und Lesebestätigungen die Adresse aus dem Paneel „Callback-URL“ kopieren und im
   Adminbereich von Threema bei der Gateway-ID als Callback eintragen, dort auch eingehende
   Nachrichten einschalten. Die Adresse ist die, unter der Lifeline Hub gerade geöffnet ist;
   Threema erreicht sie nur über HTTPS mit einem öffentlichen Zertifikat. Ohne diesen Schritt
   bleiben Versände bei „übergeben“.

Passt der private Schlüssel nicht zur Gateway-ID, meldet die Prüfung „Schlüssel passen nicht zum
Zugang. Bei Matrix ein neues Access-Token anlegen, bei Threema den privaten Schlüssel der Gateway-ID
eintragen.“ Ohne Gateway sind im Senden-Dialog die Threema-IDs nach dem Senden mit „Kein
Threema-Gateway eingerichtet“ gesperrt.

### Faxzugang (sipgate) für den Versand einrichten

Für den System-Admin; jede Organisation hat höchstens eine Fax-Anbindung. Vorher in der
sipgate-App ein Personal Access Token mit den Rechten `sessions:fax:write` und `history:read`
anlegen und die Faxline nachsehen (sipgate-App → Routing → Fax, in der Adresse steht etwa `f0`):

1. Unter „Einstellungen“ „Anbindungen“ im Paneel „Adapter“ „Adapter anlegen“ wählen und die Art
   „Fax (sipgate)“ wählen.
2. „Token-ID“, „Faxline (etwa f0)“ und optional „Absender im Fax-Kopf“ (etwa „ELW 1 Kreis X“)
   ausfüllen.
3. „Anlegen“ wählen und in der Ansicht des Adapters das „Token (Personal Access Token)“ als
   Geheimnis setzen.
4. „Verbindung prüfen“ wählen. Geprüft werden Token und Faxline; es wird kein Fax gesendet.

Ohne diese Anbindung meldet der Senden-Dialog „Kein Faxzugang eingerichtet“.

### Geheimnis setzen oder ersetzen

1. In der Ansicht des Adapters im Paneel „Geheimnisse“ an der Zeile „Setzen“ wählen, bei einem
   schon gesetzten Geheimnis „Ersetzen“.
2. Den Wert in das Feld eintragen oder einfügen und „Speichern“ wählen; Escape oder „Abbrechen“
   verwirft ihn.

   ![Geheimnis „API-Schlüssel“ beim Ersetzen, darunter ein noch nicht gesetztes](../bilder/anbindungen/geheimnis-ersetzen.png)

Die Zeile zeigt danach nur „gesetzt“ mit Zeit und Person. Den Wert zeigt die Seite nie wieder,
auch nicht verdeckt. Ein Adapter, der wegen eines Fehlers angehalten war, ruft danach sofort neu
ab. „Entfernen …“ neben „Ersetzen“ löscht ein Geheimnis nach einer Rückfrage.

### Verbindung prüfen

1. In der Ansicht des Adapters „Verbindung prüfen“ wählen.
2. Das Ergebnis steht im Paneel „Zustand“, etwa „Verbindung prüfen: erreichbar · 4 Einträge“
   oder der Grund des Fehlschlags, und als „Prüfung“ unter „Letzte Versuche“.

   ![Paneel „Zustand“ eines gestörten Adapters mit dem Ergebnis der Prüfung](../bilder/anbindungen/adapter-pruefung.png)

Die Prüfung ruft einmal ab und übernimmt nichts. Sie ändert weder den Zustand noch den nächsten
Abruf.

### Adapter bearbeiten

1. In der Ansicht des Adapters im Paneel „Einstellungen“ „Bearbeiten“ wählen.
2. Name, Intervall oder die Felder der Art ändern und „Speichern“ wählen. Eine Art für den
   Versand hat kein „Intervall“.

Ändert sich dabei der Server einer Adresse, fragt die Seite „Neues Ziel: Geheimnisse werden
entfernt“ und nennt den bisherigen und den neuen Server. „Speichern und entfernen“ speichert;
danach sind alle Geheimnisse des Adapters entfernt und werden neu gesetzt. So geht ein Geheimnis
nie an einen anderen Server als den, für den es gesetzt wurde.

### Adapter anhalten und fortsetzen

1. In der Ansicht des Adapters „Anhalten“ wählen. Der Adapter ruft nichts mehr ab und steht auf
   „aus“.
2. „Fortsetzen“ wählen. Der Adapter ruft sofort wieder ab.

„Fortsetzen“ steht auch bei einem Adapter, der mit „braucht Eingriff“ angehalten ist, etwa nach
einer Korrektur am Fremdsystem.

### Ziel im lokalen Netz erlauben

1. In der Ansicht des Adapters im Paneel „Netz“ den Schalter „Ziel im lokalen Netz erlauben“
   einschalten.
2. Die Rückfrage mit „Erlauben“ bestätigen.

Ausschalten geht ohne Rückfrage. Steht dann noch eine Adresse mit einer IP-Adresse im lokalen Netz
in den Einstellungen, lehnt der Server das ab. Zeigt nur ein Name ins lokale Netz, scheitert der
nächste Abruf mit „Ziel liegt in einem gesperrten Netz“, und der Adapter steht auf „braucht
Eingriff“.

### Adapter löschen

1. In der Ansicht des Adapters „Löschen …“ wählen.
2. Die Rückfrage mit „Löschen“ bestätigen.

Der Adapter ist danach samt Geheimnissen und Verlauf gelöscht.

### Veranstaltungen abrufen

Geplante Sanitätsdienste, Betreuungen und Übungen kann Lifeline Hub aus einer anderen Anwendung
abrufen, die den Vertrag „Veranstaltungen-Abruf v1“ anbietet (`docs/schnittstellen/veranstaltungen-abruf.md`).
Für den System-Admin:

1. In der liefernden Anwendung einen Zugang für den Abruf anlegen und den Schlüssel kopieren.
2. Hier „Adapter anlegen“ wählen, unter „Art“ „Veranstaltungen (Schnittstelle v1)“ wählen und einen
   „Name“ eintragen.
3. Unter „Adresse der Schnittstelle“ die Adresse der liefernden Anwendung eintragen, unter der
   sie den Abruf anbietet, und „Anlegen“ wählen. Das „Intervall“ schlägt 300 Sekunden vor, kürzer
   als 60 geht nicht.
4. Im Paneel „Geheimnisse“ an der Zeile „Abruf-Schlüssel“ „Setzen“ wählen, den Schlüssel einfügen
   und „Speichern“ wählen.
5. „Verbindung prüfen“ wählen. Das Ergebnis nennt die Zahl der Veranstaltungen als Einträge.

### Alarme aus Divera 24/7 abrufen

Lifeline Hub kann die Alarme einer Einheit bei Divera 24/7 abrufen und daraus Einsatzvorschläge
machen, wie aus einer Alarmmeldung über einen Einwurf-Zugang (Hintergrund: „Vom Alarm zum
Einsatzvorschlag“). Für den System-Admin:

1. Bei Divera 24/7 ein eigenes Benutzerkonto nur für Lifeline Hub anlegen, das alle Alarme der
   Einheit empfängt. Der Abruf sieht genau die Alarme, die dieses Konto sieht.
2. In den Einstellungen dieses Kontos bei Divera den persönlichen API-Accesskey kopieren.
3. Hier „Adapter anlegen“ wählen, unter „Art“ „Divera 24/7“ wählen, einen „Name“ eintragen, etwa
   „Divera Wache 1“, und „Anlegen“ wählen. Das „Intervall“ schlägt 60 Sekunden vor, kürzer als 30
   geht nicht.
4. Im Paneel „Geheimnisse“ an der Zeile „Accesskey“ „Setzen“ wählen, den Accesskey einfügen und
   „Speichern“ wählen.
5. „Verbindung prüfen“ wählen. Das Ergebnis nennt die Zahl der Alarme, die Divera gerade
   führt, als Einträge; ein Vorschlag entsteht dabei nicht.
6. Im Paneel „Freigabe“ „Freigabe vermerken …“ wählen, unter „Stelle“ eintragen, wer die
   Übernahme freigegeben hat, etwa „Leitstelle Musterkreis“, unter „Freigegeben am“ das Datum,
   und „Freigabe vermerken“ wählen. Das Paneel zeigt danach Stelle, Datum und wer sie vermerkt
   hat statt „ohne Freigabe“.

Ohne Freigabe legt der Adapter jeden neuen oder geänderten Alarm nur ab. „Freigabe ändern …“
berichtigt sie, „Freigabe entfernen …“ nimmt sie mit Rückfrage zurück.

Ist der Accesskey ungültig, zeigt der Adapter „Zugang abgelehnt“ und hält nach mehreren
Versuchen mit „braucht Eingriff“ an (Abschnitt „Zustand eines Adapters“). Mit der kostenlosen Fassung von
Divera 24/7 speichert Divera nur das Stichwort; dann kommt auch hier nur das Stichwort an.

### Divera-Webhook einrichten

Ohne Webhook holt der Adapter neue Alarme im eingestellten Intervall, also bis zu einer Minute
später. Mit dem Webhook meldet Divera 24/7 jeden neuen oder geänderten Alarm sofort, und der
Adapter ruft binnen Sekunden ab. Für den System-Admin:

1. In der Ansicht des Divera-Adapters im Paneel „Webhook“ „Adresse erzeugen“ wählen.
2. Die Adresse im Dialog kopieren und „Fertig“ wählen. Sie ist nur jetzt sichtbar.

   ![Paneel „Webhook“ eines Divera-Adapters mit angelegter Adresse und letztem Aufruf](../bilder/anbindungen/adapter-webhook.png)

3. Bei Divera 24/7 unter „Verwaltung“, „Schnittstellen“, „Datenübergabe“, „Webhooks“ einen
   Webhook für die Ereignisse „Erstellung“ und „Aktualisierung“ anlegen und die Adresse
   eintragen.
4. Beim nächsten Alarm steht im Paneel „Webhook“ unter „Zuletzt aufgerufen“ die Uhrzeit, und
   „Zuletzt erfolgreich“ im Paneel „Zustand“ folgt wenige Sekunden später.

Der Webhook ändert nichts daran, was übernommen wird: Lifeline Hub liest seinen Inhalt nicht,
sondern ruft wie sonst bei Divera ab, und ohne Freigabe wird nur abgelegt. Bleibt der Webhook
aus, ruft der Adapter weiter im Intervall ab. „Neue Adresse …“ ersetzt die Adresse, die alte
gilt dann sofort nicht mehr; „Adresse entfernen …“ nimmt sie mit Rückfrage zurück. Beides steht
im Zugangsprotokoll.

### Rückmeldungen und Verfügbarkeit aus Divera 24/7 zählen

Der Divera-Adapter kann zusätzlich zählen, wie die Helfer auf einen Alarm geantwortet haben und
wie viele gerade verfügbar sind. Übernommen werden nur Zahlen, keine Namen (Hintergrund:
„Rückmeldungen und Verfügbarkeit aus Divera 24/7“). Für den System-Admin:

1. In der Ansicht des Divera-Adapters im Paneel „Einstellungen“ „Bearbeiten“ wählen.
2. Unter „Rückmeldungen und Verfügbarkeit“ „An“ wählen und „Speichern“ wählen.
3. „Verbindung prüfen“ wählen. Mit „An“ prüft sie auch den Abruf der Verfügbarkeit; ein Konto,
   das bei Divera die Verfügbarkeit nicht sehen darf, fällt hier auf.
4. Nach dem nächsten Abruf zeigt jeder Einsatzvorschlag aus Divera auf „Einsätze“ seine
   Rückmeldungen, etwa „12 von 40 Rückmeldungen · Komme 8 · Später 3 · Nicht 1“, mit „Stand“ und
   Uhrzeit.

   ![Einsatzvorschlag aus Divera mit seinen Rückmeldungen je Status](../bilder/anbindungen/divera-rueckmeldungen.png)

Ist der Vorschlag als Einsatz angelegt oder mit einem verknüpft, stehen dieselben Zahlen im Block
„Erwartet“ auf den Seiten „Kräfte“ und „Fahrzeuge“, auch wenn dort sonst nichts erwartet wird.

Die Zahlen folgen dem Intervall des Adapters, mit Webhook schneller. Beendet Divera den Alarm,
bleibt seine letzte Zählung stehen. „Aus“ nimmt das Paneel „Verfügbarkeit“ beim nächsten Abruf
weg; die Zahlen an den Vorschlägen bleiben auf ihrem letzten Stand.

### Verfügbarkeit aus Divera 24/7 ansehen

Ist bei einem Divera-Adapter „Rückmeldungen und Verfügbarkeit“ an, steht auf „Einsätze“ das
Paneel „Verfügbarkeit“. Für alle, die Einsätze anlegen dürfen:

1. „Einsätze“ öffnen. Das Paneel „Verfügbarkeit“ nennt je Status der Einheit, wie viele Helfer
   ihn in Divera gesetzt haben, darunter für den ersten Status die Zahl je Qualifikation und den
   „Stand“.

   ![Paneel „Verfügbarkeit“ auf „Einsätze“ mit drei Status und dem ersten nach Qualifikation](../bilder/anbindungen/divera-verfuegbarkeit.png)

Mit mehreren Divera-Adaptern steht jeder mit seinem Namen in einer eigenen Zeile.

### Fahrzeugstatus aus Divera 24/7 übernehmen

Lifeline Hub kann den FMS-Status der Fahrzeuge aus Divera 24/7 übernehmen. Wechselt ein Fahrzeug
in Divera den Status, setzt der Hub ihn bei diesem Fahrzeug in jedem laufenden Einsatz, in dem es
disponiert ist (Hintergrund: „Fahrzeugstatus aus Divera 24/7“). Für den System-Admin:

1. Bei Divera 24/7 unter „Verwaltung“, „Schnittstellen“, „API“ den Accesskey der Einheit
   (System-Accesskey) kopieren. Der persönliche Accesskey eines Benutzerkontos, wie ihn der
   Alarm-Adapter nutzt, reicht dafür nicht.
2. Hier „Adapter anlegen“ wählen, unter „Art“ „Divera 24/7 · Fahrzeugstatus“ wählen, einen
   „Name“ eintragen, etwa „Divera Fahrzeugstatus“, und „Anlegen“ wählen. Das „Intervall“ schlägt
   30 Sekunden vor, kürzer als 15 geht nicht.
3. Im Paneel „Geheimnisse“ an der Zeile „System-Accesskey“ „Setzen“ wählen, den Accesskey
   einfügen und „Speichern“ wählen.
4. „Verbindung prüfen“ wählen. Das Ergebnis nennt die Zahl der Fahrzeuge in Divera als Einträge.
5. Nach dem nächsten Abruf zeigt das Paneel „Fahrzeuge“ jedes Fahrzeug aus Divera mit
   Funkrufname, Typ und letztem Status. An jeder Zeile unter „Stammfahrzeug“ das passende
   Fahrzeug aus den Stammdaten wählen. Heißt ein Stammfahrzeug genauso wie das Fahrzeug in Divera
   (Leerzeichen und Groß- und Kleinschreibung zählen nicht), ist es schon gewählt und trägt die
   Marke „Vorschlag“.
6. „Speichern“ wählen. Erst dann gilt die Zuordnung; „Verwerfen“ nimmt die Auswahl zurück.

   ![Paneel „Fahrzeuge“ mit zugeordneten Fahrzeugen, einem Vorschlag, einem Status ohne Gegenstück im Katalog und einem Fahrzeug, das nicht mehr in Divera steht](../bilder/anbindungen/divera-fahrzeuge.png)

Ein Stammfahrzeug lässt sich nur einem Fahrzeug aus Divera zuordnen. Eine Zuordnung lösen: an der
Zeile die Auswahl leeren und „Speichern“ wählen. Ein Fahrzeug, das Divera nicht mehr liefert,
bleibt mit der Marke „nicht mehr in Divera“ stehen; sein Status wird nicht mehr übernommen.

### Alarmdepeschen aus einem Postfach abholen

Viele Leitstellen schicken die Einsatzdepesche zusätzlich per E-Mail. Lifeline Hub kann solche
Mails aus einem eigenen Postfach abholen und daraus Einsatzvorschläge machen, wie aus einer
Alarmmeldung über einen Einwurf-Zugang (Hintergrund: „Vom Alarm zum Einsatzvorschlag“). Für den
System-Admin:

1. Ein eigenes Postfach nur für die Depeschen einrichten, das über IMAP mit TLS erreichbar ist
   (Port 993), und die Leitstelle die Depesche dorthin schicken lassen.
2. Hier „Adapter anlegen“ wählen, unter „Art“ „Postfach (IMAP)“ wählen und einen „Name“
   eintragen, etwa „Depesche Leitstelle“.
3. Unter „Server“ den IMAP-Server eintragen, unter „Benutzer“ die Anmeldung des Postfachs und
   unter „Erlaubte Absender“ die Absender der Leitstelle, mehrere durch Komma getrennt: eine
   ganze Adresse oder eine Domain mit `@` davor wie `@leitstelle.example`. „Port“ und „Ordner“
   bleiben leer, dann gelten 993 und `INBOX`.
4. Unter „Profil“ wählen, wie die Depesche aufgebaut ist: „Freitext“ für Zeilen wie
   `Stichwort: TH Wasser`, sonst das Profil des Anhangs („Anhang Normalform (JSON)“, „Anhang
   Fireboard (XML/JSON)“ oder „Anhang FE2 (JSON)“). „Anlegen“ wählen. Das „Intervall“ schlägt 30
   Sekunden vor, kürzer als 15 geht nicht.
5. Im Paneel „Geheimnisse“ an der Zeile „Passwort“ „Setzen“ wählen, das Passwort des Postfachs
   einfügen und „Speichern“ wählen.
6. „Verbindung prüfen“ wählen. Das Ergebnis nennt die Zahl der Mails im Ordner als Einträge;
   gelesen oder verschoben wird dabei nichts.
7. Im Paneel „Beispielmail“ eine echte Depesche prüfen: den Quelltext der Mail einfügen und
   „Prüfen“ wählen, oder mit „Datei prüfen …“ eine gespeicherte Mail (`.eml`) wählen. Das Ergebnis
   zeigt Absender mit „freigegeben“ oder „nicht freigegeben“, Betreff, Profil und die erkannten
   Felder; ein Vorschlag entsteht dabei nicht.
8. Im Paneel „Freigabe“ die Freigabe des Aufgabenträgers vermerken, wie bei Divera 24/7.

Nennt die Leitstelle ein Feld im Freitext anders, steht die Bezeichnung unter „Einstellungen
bearbeiten“ bei „Bezeichnung …“ des Felds, mehrere durch Semikolon getrennt, etwa
`Stichwort;Alarmstichwort`. Leer gelten die üblichen Bezeichnungen. Die Felder erscheinen nur beim
Profil „Freitext“.

Mit einem „Ablageordner“ verschiebt der Adapter verarbeitete Mails dorthin; ohne ihn markiert er
sie nur als gelesen. Mails von anderen Absendern und zu große Mails bleiben ungelesen liegen; das
Paneel „Zustand“ zählt sie unter „Abgewiesen“ und nennt den letzten Absender.

### Stammdaten abrufen

Der Adapter der Art „Stammdaten-Abruf“ holt Personal mit Qualifikationen aus einer
Helferverwaltung, die ihre Helfer für Lifeline Hub bereitstellt. Adresse und Zugangsschlüssel
stellt die Helferverwaltung aus, dort unter ihrem Zugang für Lifeline Hub. Für den System-Admin:

1. In der Verwaltung unter „Einstellungen“ „Anbindungen“ im Paneel „Adapter“ „Adapter anlegen“
   wählen und unter „Art“ „Stammdaten-Abruf“ wählen.
2. Einen „Name“ eintragen, unter „Adresse“ die Adresse aus der Helferverwaltung und unter
   „Herkunft“ den Namen der Quelle, etwa „Helferverwaltung“. Die Kennungen der Personen gelten
   nur für diese Herkunft.
3. Das „Intervall“ prüfen (Vorschlag sechs Stunden, frühestens stündlich) und „Anlegen“ wählen.
4. In der Ansicht des Adapters im Paneel „Geheimnisse“ an „Zugangsschlüssel“ „Setzen“ wählen,
   den Schlüssel aus der Helferverwaltung einfügen und „Speichern“ wählen.
5. Hat ein Abruf etwas Neues gebracht, steht in der Verwaltung über „Personal“ und in der Ansicht
   des Adapters der Hinweis „Neue Personaldaten aus ‹Herkunft› vom ‹Zeit› zum Prüfen“. „Prüfen“
   wählen.
6. Im Dialog „Abgerufene Stammdaten prüfen“ steht gleich die Vorschau, wie beim Einlesen einer
   Datei: was neu ist, was sich ändert und wo eine Entscheidung fehlt. Die Entscheidungen treffen
   und „Übernehmen“ wählen.
7. Das Ergebnis lesen und „Schließen“ wählen. Der Hinweis ist danach weg.

Steht nach „Übernehmen“ „Inzwischen gibt es einen neueren Stand“, hat ein späterer Abruf den
Stand ersetzt, und übernommen ist nichts. Nach „Schließen“ steht der Hinweis auf den neueren Stand
da.

### HiOrg-Server anbinden

Der Adapter der Art „HiOrg-Server (EFS)“ holt aus dem HiOrg-Server der Organisation die Einsätze,
die dort zum Abruf freigegeben sind. Jeder wird ein Einsatzvorschlag auf der Einsatzliste, die dort
eingeteilten Helfer kommen als Personaldaten zum Prüfen. Für den System-Admin, zusammen mit einer
Person, die den HiOrg-Server verwaltet:

1. Im HiOrg-Server unter „System – Einstellungen – API-Keys verwalten“ einen neuen API-Key
   erstellen, etwa mit der Bemerkung „Lifeline Hub“, und ihn kopieren.
2. Hier „Adapter anlegen“ wählen, unter „Art“ „HiOrg-Server (EFS)“ wählen und einen „Name“
   eintragen, etwa „HiOrg-Server“. Das „Intervall“ schlägt 30 Minuten vor, kürzer als 10 geht
   nicht. „Anlegen“ wählen.
3. In der Ansicht des Adapters im Paneel „Geheimnisse“ an „API-Key“ „Setzen“ wählen, den Key
   einfügen und „Speichern“ wählen.
4. „Verbindung prüfen“ wählen. Ein falscher Key zeigt „Zugang abgelehnt“.
5. Im HiOrg-Server am jeweiligen Einsatz den Haken „zum Abruf durch verbundene EFS freigeben“
   setzen. Ohne diesen Haken liefert der HiOrg-Server den Einsatz nicht.

Mit dem nächsten Abruf steht der Einsatz unter „Abgerufene Veranstaltungen“ in der Ansicht des
Adapters und als Vorschlag auf der Einsatzliste. Die eingeteilten Helfer prüft der System-Admin wie
beim Stammdaten-Abruf über den Hinweis „Neue Personaldaten aus HiOrg-Server vom ‹Zeit› zum
Prüfen“.

### Suchlage anbinden

Suchlage führt die Drohnengruppe; angebunden zeigt Lifeline Hub deren Lage, Livebild und Fotos auf
der Lagekarte eines Einsatzes (Kapitel [Lagekarte, Zeichnen und Messen](lagekarte.md)). Für den
System-Admin, zusammen mit einer Person, die Suchlage verwaltet:

1. In Suchlage unter „Einstellungen“ „Großbild“ wählen, eine „Bezeichnung“ eintragen, etwa
   „Lifeline Hub“, „Fotos für Lifeline Hub“ ankreuzen und „Großbild-Zugang erzeugen“ wählen.
   Suchlage zeigt die Adresse des Zugangs nur dieses eine Mal. Der Teil nach „#“ ist der Zugang.
2. Hier „Adapter anlegen“ wählen, unter „Art“ „Suchlage (Drohne)“ wählen und einen „Name“
   eintragen, etwa „Drohnengruppe Suchlage“.
3. Unter „Adresse von Suchlage“ die Adresse ohne „/kiosk#…“ eintragen, etwa
   `https://suchlage.example`, und „Anlegen“ wählen. Das „Intervall“ steht auf 5 Sekunden.
4. In der Ansicht des Adapters im Paneel „Geheimnisse“ an „Großbild-Zugang“ „Setzen“ wählen, den
   Teil nach „#“ einfügen und „Speichern“ wählen.
5. „Verbindung prüfen“ wählen. „erreichbar“ zeigt, dass Adresse und Zugang stimmen.

Abgerufen wird erst, wenn die Einsatzverwaltung das Drohnenbild an einem laufenden Einsatz
zuschaltet. Ohne „Fotos für Lifeline Hub“ kommen Lage und Livebild, aber keine Fotos.

### Erneut vorlegen

1. In der Ansicht eines Adapters der Art „Stammdaten-Abruf“ oder „HiOrg-Server (EFS)“ „Erneut
   vorlegen“ wählen.
2. Beim nächsten Abruf steht der Hinweis „zum Prüfen“ wieder da, auch wenn sich an der Quelle
   nichts geändert hat.

So kommen Personen zurück, die beim Prüfen ausgelassen oder in Lifeline Hub gelöscht wurden.

## Hintergrund

### Abgerufene Stammdaten

Ein Abruf übernimmt nie selbst. Er legt den abgeholten Stand nur zum Prüfen ab; erst „Übernehmen“
schreibt Personen und Qualifikationen in die Stammdaten. Je Adapter wartet höchstens ein Stand,
ein neuerer ersetzt ihn. Bringt ein Abruf denselben Stand wie der wartende oder der zuletzt
übernommene, entsteht nichts Neues und kein Hinweis; die Reihenfolge der Personen spielt dabei
keine Rolle. Einen neuen Stand zeigt der Hinweis beim nächsten Laden der Seite.

Den Hinweis sieht und bedient nur der System-Admin. Eine Person, die Lifeline Hub unter derselben
Herkunft und Kennung schon kennt, wird ergänzt oder geändert, nicht doppelt angelegt. Vergibt die
Helferverwaltung einer Person eine neue Kennung, etwa nach einem Wechsel ihrer eigenen Quelle,
fragt die Vorschau einmal nach, zu wem sie gehört.

### Einsätze aus dem HiOrg-Server

Der HiOrg-Server liefert nur Einsätze, die dort zum Abruf freigegeben sind, und plant sie in
Schichten oder Abschnitten. Lifeline Hub fasst die Schichten eines Einsatzes zu einem Vorschlag
zusammen: Beginn ist der der ersten Schicht, Ende das der letzten. Die Bemerkung nennt die
Dienstnummer, jede Schicht mit ihren Zeiten und die Bemerkung aus dem HiOrg-Server. Den
Ansprechpartner vor Ort übernimmt Lifeline Hub nicht.

Nimmt jemand im HiOrg-Server die Freigabe zurück, steht der Einsatz unter „Abgerufene
Veranstaltungen“ als „entfernt“, und ein offener Vorschlag ist von der Quelle beendet. Ein schon
angelegter, verknüpfter oder verworfener Vorschlag bleibt, wie er entschieden wurde.

Von den eingeteilten Helfern liest Lifeline Hub Name, Mobilnummer und die Ausbildungen
(feuerwehrtechnisch, sanitätsdienstlich, Führung, besondere) als Qualifikationen; die Kennung gilt
für die Herkunft „HiOrg-Server“. Übernommen wird erst nach dem Prüfen, wie unter „Abgerufene
Stammdaten“ beschrieben. Wer nicht mehr eingeteilt ist, bleibt in den Stammdaten.

Sind mehr als 100 Schichten freigegeben, ruft der Adapter nichts ab und zeigt „Antwort zu groß“:
ein Teil der Einsätze würde sonst als entfernt gelten. Abhilfe ist, ältere Freigaben im
HiOrg-Server zurückzunehmen.

### Wer was darf

Anlegen, ändern, neuen Code ausstellen und widerrufen darf nur der System-Admin, und nur für die
eigene Organisation; ebenso einen Webhook einrichten, ändern, entfernen, wieder aufnehmen und
ein Testereignis senden. Eine Führungskraft sieht Liste und Ansicht samt Zustellungen ohne
Aktionen; vom Ziel eines Webhooks sieht sie nur den Server, nicht die ganze Adresse, weil diese
einen Schlüssel des Fremdsystems tragen kann. Dasselbe gilt für
Einwurf-Zugänge.

Bei Adaptern darf nur der System-Admin anlegen, ändern, Geheimnisse setzen und entfernen, prüfen,
anhalten, fortsetzen und löschen. Eine Führungskraft sieht Liste, Zustand, Geheimnisse (nur ob und
wann gesetzt) und Verlauf, aber keine Einstellungen: eine Adresse kann einen Hinweis auf den Zugang
tragen.

### Rechte

| Recht                       | Das Fremdsystem soll                               |
| --------------------------- | -------------------------------------------------- |
| Lage lesen                  | die Lage eines freigegebenen Einsatzes lesen       |
| Einsätze lesen              | die Köpfe freigegebener Einsätze lesen             |
| Ereignisse abrufen          | erfahren, dass sich etwas geändert hat             |
| Alarmmeldungen einliefern   | Alarme als Vorschlag einliefern, nie einen Einsatz |
| Positionen einliefern       | Positionen melden                                  |
| Rechner nutzen              | die Rechner verwenden                              |
| Meldungen einreichen        | Text als unverifizierte Vorschläge einreichen      |
| Laufende Einsätze auflisten | sehen, welche Einsätze der Organisation laufen     |

Die Rechte stehen fest, die Wege dahinter kommen nach und nach. Heute öffnen sechs Rechte etwas:

- „Rechner nutzen“: Damit rechnet ein Fremdsystem Unterkunft und Zelte durch, mit denselben
  Regeln wie der [Unterkunftsrechner](betreuung.md) und mit den Richtwerten der Organisation aus
  den [Stammdaten](stammdaten.md). Eigene Werte darf es je Rechnung mitschicken; gespeichert wird
  davon nichts. Die Werte eines Einsatzes nimmt es nur für den Einsatz, den die Einsatzverwaltung für
  die Anbindung freigegeben hat (unten).
- „Lage lesen“: das Lagebild eines Einsatzes, siehe unten.
- „Einsätze lesen“: der Kopf des freigegebenen Einsatzes, also Einsatznummer, Bezeichnung,
  Stichwort, Einsatzart, Nummer der Leitstelle, Einsatzort mit Koordinate und Beginn.
  Sachverhalt, meldende Stelle, Zahl der Betroffenen und Personen gehen nicht hinaus.
- „Ereignisse abrufen“: Das Fremdsystem erfährt, dass sich an seinem freigegebenen Einsatz etwas
  geändert hat, mit Zeitpunkt und Kennung des Einsatzes, ohne Inhalt. Allein öffnet dieses Recht
  nichts: Über den Einsatz erfährt nur etwas, wer auch „Einsätze lesen“ hat, über die Lage nur,
  wer auch „Lage lesen“ hat. Die Ereignisse bleiben sieben Tage abrufbar.
- „Meldungen einreichen“ (`meldungen:write`): Das Fremdsystem liefert Kurztext, etwa ein
  Funk-Gateway im Mesh-Netz. Er landet als unverifizierter Vorschlag im Meldungseingang des
  freigegebenen Einsatzes, nie als Meldung (siehe [Meldungen](meldungen.md)). Eine Anbindung mit
  diesem Recht steht im Paneel „Anbindungen“ und braucht die Freigabe wie die lesenden Rechte.
  Freigeben lässt sie sich nur für einen Einsatz, den die Instanz selbst führt; an einem Spiegel
  ist ihr Schalter gesperrt, denn Vorschläge nimmt die führende Instanz an.
  Ist das Modul „Meldungen“ im freigegebenen Einsatz ausgeblendet, nimmt der Server keinen
  Vorschlag an, denn niemand sähe ihn; das Fremdsystem behält ihn und versucht es später wieder.
- „Laufende Einsätze auflisten“ (`einsaetze:list`): Das Fremdsystem sieht, welche Einsätze der
  Organisation laufen, auch Übungen, etwa damit eine Personalplanung ihren Einsatz auswählt. Es
  bekommt nur Einsatznummer, Bezeichnung, Stichwort, Einsatzart und Beginn, keinen Ort und
  nichts aus dem Einsatz. Dafür braucht es keine Freigabe, und im Paneel „Anbindungen“ eines
  Einsatzes steht eine Anbindung nur mit diesem Recht nicht.

„Alarmmeldungen einliefern“ und „Positionen einliefern“ öffnen an einer Anbindung noch nichts:
Alarme und Positionen liefert ein Fremdsystem heute über einen Einwurf-Zugang (siehe unten).
„Anbindung anlegen“ zeigt die beiden Rechte deshalb gesperrt und nennt darunter den
Einwurf-Zugang. Eine Anbindung, die eines davon schon trägt, behält es und kann es beim
Bearbeiten abwählen, aber nicht neu wählen; ihre Rechte nennen es „(ohne Wirkung)“. Welche Daten
die beiden Rechte später öffnen, nennt dieses Kapitel, sobald es sie gibt. Neben jedem Recht steht der technische Name, etwa
`alarmmeldungen:write`; so lässt es sich mit der Doku des Fremdsystems vergleichen. Ein
Fremdsystem legt nie selbst einen Einsatz an.

### Webhooks

Ein Webhook stellt die Ereignisse einer Anbindung zu, statt dass das Fremdsystem sie abruft: je
Ereignis eine Anfrage an die Ziel-URL, der Reihe nach, signiert mit dem Schlüssel dieser Instanz.
Zugestellt wird nur, was die Anbindung auch abrufen dürfte, also mit „Ereignisse abrufen“ und
dem passenden Leserecht, und nur für den freigegebenen Einsatz. Je Anbindung gibt es höchstens
einen Webhook.

Der Zustand im Kopf des Paneels „Webhook“:

- **„Webhook stellt zu“**: Alles ist zugestellt oder wird gerade zugestellt.
- **„Webhook gestört“**: Der letzte Versuch scheiterte. Dasselbe Ereignis kommt erneut, zuerst
  nach einer Minute, dann nach jeweils doppelt so langer Pause, höchstens alle sechs Stunden. Die
  späteren Ereignisse warten, damit die Reihenfolge stimmt. „Letzter Fehler“ und „Nächster
  Versuch“ stehen unter „Zustellung“. Die Liste der Anbindungen zeigt die Störung an der Zeile.
- **„Webhook angehalten“**: 24 Stunden lang ging nichts durch. Es gibt keinen Versuch mehr, bis
  der Admin „Wieder aufnehmen“ wählt. Lag das wartende Ereignis dann schon länger als sieben Tage,
  ist es gelöscht: Die Zustellung beginnt beim aktuellen Stand, und „Ereignisse verloren“ sagt,
  dass das Fremdsystem den Stand neu lesen muss.
- **„Webhook ruht“**: Die Anbindung darf gerade nichts bekommen, mit Grund: „Code noch nicht
  eingelöst“, „Anbindung widerrufen“, „Anbindung abgelaufen“, das fehlende Recht oder „Instanz
  meldet sich bei einem Hub“. Ereignisse gehen dabei nicht verloren, solange sie nicht älter als
  sieben Tage werden. Meldet sich die Instanz bei einem Hub, lässt sich der Webhook nur noch
  entfernen; er liefert wieder, sobald die Kopplung endet. Das Ruhen beendet eine Störung: Danach
  beginnen die 24 Stunden bis „angehalten“ neu. Ein schon angehaltener Webhook bleibt angehalten;
  hat sich die Instanz bei einem Hub gemeldet, lässt er sich erst nach dem Ende der Kopplung
  wieder aufnehmen.

Als zugestellt gilt ein Ereignis, wenn das Fremdsystem es bestätigt. Antwortet es zu spät, kommt
dasselbe Ereignis noch einmal; das Fremdsystem erkennt das an der Nummer.

Die Ziel-URL muss mit `https://` beginnen und darf keinen Benutzernamen und kein Passwort
enthalten. Ein Ziel in einem internen Netz lehnt der Server ab, auch wenn ein Name dorthin zeigt.
„Ziel im lokalen Netz erlauben“ öffnet private Netze, etwa das Netz eines ELW; der Rechner selbst
und Adressen wie `169.254.169.254` bleiben gesperrt. Das Ziel braucht ein Zertifikat, dem der
Server vertraut, oder einen hinterlegten Fingerabdruck; sonst scheitert ein selbst ausgestelltes
mit „Zertifikat des Ziels nicht anerkannt“.

Mit Fingerabdruck zählt nur dieses eine Zertifikat, auch wenn eine vertraute Stelle ein anderes
ausgestellt hat. Wechselt das Ziel sein Zertifikat, scheitert die Zustellung mit „Zertifikat des
Ziels nicht anerkannt“, und unter „Letzter Fehler“ steht „Hat das Ziel sein Zertifikat
gewechselt? Fingerabdruck neu holen.“ Zeigt die Ziel-URL auf einen anderen Server, gilt der
alte Fingerabdruck nicht mehr: Das Feld sagt das, und beim Speichern fällt er weg, wenn kein
neuer eingetragen ist. Ändert sich nur der Pfad, bleibt er. „Vom Ziel holen“ baut nur die
verschlüsselte Verbindung auf und bricht sie ab, sobald das Zertifikat gelesen ist; das Ziel
bekommt keine Anfrage.

Unter „Zustellungen“ stehen die letzten 50 Versuche mit Zeit, Nummer des Ereignisses oder
„Test“, Ergebnis und Dauer. Was das Fremdsystem geantwortet hat, speichert der Server nicht.

### Lesen und Einreichen braucht die Freigabe der Einsatzverwaltung

Eine Anbindung mit „Lage lesen“, „Einsätze lesen“ oder „Meldungen einreichen“ sieht und
beschickt nur den Einsatz, den die Einsatzverwaltung auf der Seite „Geräte“ ihres Einsatzes im Paneel „Anbindungen“ für sie freigegeben
hat, und höchstens einen. Ohne Freigabe geht nichts hinaus, auch kein Ereignis.
Ihre Zeile nennt „liest“ mit der Bezeichnung des Einsatzes oder „kein Einsatz freigegeben“,
solange die Anbindung weder widerrufen noch abgelaufen ist. Die
Freigabe endet mit dem Abschluss des Einsatzes (auch wenn er danach wieder geöffnet wird), mit dem
Widerruf oder Ablauf der Anbindung und mit jeder Änderung an diesen drei Rechten, wenn eines
dazukommt wie wenn eines wegfällt. Die
Einsatzverwaltung hat Lage, Einsatzkopf oder Meldungseingang in einem bestimmten Umfang freigegeben
und entscheidet über einen anderen neu.
Auch ein verlängertes „Gültig bis“ braucht eine neue Freigabe. Das Ende durch Ablauf steht binnen
30 Sekunden mit dem Zeitpunkt des Ablaufs im Einsatztagebuch eines laufenden Einsatzes, ohne dass
jemand die Anbindung ändert; an einem Spiegel nur unter den Bedingungen aus
[Externe Lagemonitore](externe-lagemonitore.md).
Abläufe und Inhalt des Lagebilds: [Externe Lagemonitore](externe-lagemonitore.md).

Trägt die Anbindung zusätzlich „Rechner nutzen“, rechnet sie mit derselben Freigabe auch mit den
Richtwerten, die der freigegebene Einsatz in seinen
[Einstellungen](einsatz-einstellungen.md) unter „Unterkunft“ gesetzt hat. Einen eigenen Schalter
dafür gibt es nicht: wer einer solchen Anbindung den Einsatz freigibt, gibt ihr auch diese Werte.
Bekommt eine Anbindung, die einen Einsatz liest, „Rechner nutzen“ erst später dazu, bleibt die
Freigabe bestehen, und die Anbindung rechnet ab da mit den Werten des Einsatzes; das
Einsatztagebuch nennt das nicht.
Eine Anbindung nur mit „Rechner nutzen“ steht nicht im Paneel und rechnet immer mit den Werten der
Organisation. Ein Rechner-Fremdsystem, das die Werte des Einsatzes braucht, bekommt deshalb
„Einsätze lesen“ dazu.

### Warum ein Fremdsystem nicht hereinkommt

Die Zeile nennt unter „Letzte Ablehnung“, warum die letzte Anfrage scheiterte, mit Uhrzeit. Das
Fremdsystem selbst erfährt nur „Anmeldung fehlgeschlagen“. Die häufigsten Gründe:

- **„Uhr geht 7 min nach“** (oder „vor“): Die Uhr des Fremdsystems weicht um mehr als 5 Minuten
  ab. Zeitabgleich (NTP) am Fremdsystem einschalten.
- **„Code noch nicht eingelöst“**: Der Code wurde nie oder zu spät eingelöst. „Neuer Code“
  wählen.
- **„Body passt nicht zur Signatur“, „Pfad passt nicht …“, „Anfrage für eine andere Instanz“**:
  Das Fremdsystem signiert falsch oder spricht die falsche Instanz an. Das ist eine Frage an den
  Betreiber des Fremdsystems.
- **„Zugang abgelaufen“**: „Gültig bis“ ist verstrichen. In der Ansicht „Bearbeiten“ wählen und
  verlängern.

### Was ein Einwurf kann

Ein Einwurf-Zugang hat genau einen Zweck. Wer seine Adresse kennt, kann einliefern, aber nichts
lesen, keinen Einsatz anlegen und keinen ändern. Die Antwort an den Absender ist leer.

- **Alarmmeldungen** legt der Server so ab, wie sie ankommen, und deutet sie nach dem Profil des
  Zugangs. Mit vermerkter Freigabe wird daraus ein Einsatzvorschlag (Abschnitt „Vom Alarm zum
  Einsatzvorschlag“). Die abgelegte Meldung selbst wird sieben Tage nach dem Empfang gelöscht.
- **Positionen** hängen an der Kennung, die der Absender mitschickt (bei OsmAnd die „Device ID“).
  Je Zugang und Kennung hält der Server genau eine Position, ohne Verlauf. Eine Position mit
  älterer Uhrzeit als die gespeicherte wird nicht übernommen. Kommt 24 Stunden lang keine neue,
  wird sie gelöscht. Die Lagekarte zeigt eine Position nur, wenn ihre Kennung im laufenden
  Einsatz an ein Fahrzeug gekoppelt ist (Abschnitt „Ortung von Fahrzeugen“); sonst bleibt sie
  in der Ablage und ändert nichts.

Ruft ein Absender dieselbe Adresse mit demselben Inhalt mehrmals auf, entsteht kein zweiter
Eintrag: Der Server vermerkt am ersten, wie oft und wann er erneut kam. Ohne eigene Kennung des
Absenders gilt das zwei Minuten lang nach dem letzten Empfang; danach entsteht ein neuer Eintrag.

Je Zugang nimmt der Server höchstens 30 Einwürfe am Stück an, danach einen alle zwei Sekunden,
dazu höchstens 5 000 neue Alarmmeldungen am Tag und Positionen für 200 Kennungen. Ist die
Tagesgrenze erreicht, lehnt er jeden weiteren Einwurf des Zugangs ab, bis wieder Platz ist.

### Vom Alarm zum Einsatzvorschlag

Lifeline Hub legt nie selbst einen Einsatz an. Aus einer Alarmmeldung wird ein
**Einsatzvorschlag**, und ein Mensch, der Einsätze anlegen darf, legt daraus einen Einsatz an,
verknüpft ihn mit einem laufenden oder verwirft ihn. Das geschieht auf der Einsatzliste (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)).

Das **Profil** sagt, in welcher Form der Absender schickt:

- **Normalform**: die eigene Form von Lifeline Hub (Stichwort, Meldung, Einsatznummer, Ort,
  Koordinate, Meldender, Einsatzmittel). Sie gilt auch für den signierten Maschinenzugang.
- **BOSWatch**: Aufruf mit RIC, Subric und Text in der Adresse, etwa
  `…?ric={RIC}&subric={SRIC}&text={MSG}` als URL-Vorlage im Http-Plugin. Der Text wird die
  Meldung; ein Stichwort aus dem Katalog der Organisation am Anfang des Textes wird das Stichwort.
- **Fireboard**: die Alarmdatenübernahme von Fireboard als XML oder JSON, mit Einsatznummer,
  Stichwort, Ort samt Koordinate, Meldendem und Einsatzmitteln. Eine Testmeldung von Fireboard
  wird ein Probealarm.
- **FE2**: die externe Schnittstelle von FE2 in Version 2, etwa über „URL öffnen“. „ALARM“ legt
  einen Vorschlag an oder schreibt ihn fort, „CLOSE“ beendet ihn.

Ein **Adapter der Art „Divera 24/7“** braucht kein Profil: Er ruft die Alarme im eingestellten
Intervall selbst ab, mit Webhook auch binnen Sekunden nach einem neuen oder geänderten Alarm
(höchstens einmal je zehn Sekunden). Divera-Einsatznummer, Stichwort, Meldung, Ort samt Koordinate, Meldender,
Einheiten sowie Objekt, Bemerkung und Zusatzfelder übernimmt er. Ein neuer Alarm wird ein
Vorschlag, eine geänderte Fassung ein Nachtrag, ein geschlossener Alarm beendet den offenen
Vorschlag. Alarme, die beim ersten Abruf schon älter als zwölf Stunden oder geschlossen sind,
werden nur abgelegt. Rückmeldungen, Empfänger und den Patienten übernimmt er nicht.

Ein **Adapter der Art „Postfach (IMAP)“** holt neue Mails im eingestellten Intervall ab, höchstens
20 je Abruf. Beim ersten Abruf merkt er sich nur, welche Mails schon da sind; erst danach
eintreffende werden Meldungen. Das Profil „Freitext“ liest Zeilen der Form „Bezeichnung: Wert“;
nur Meldung und Meldebild dürfen über mehrere Zeilen gehen. Die Anhangprofile lesen den ersten
XML- oder JSON-Anhang wie die gleichnamigen Profile des Einwurf-Zugangs. Steht „Einsatzende“,
„Einsatzabschluss“ oder „Abschlussmeldung“ im Betreff, beendet die Mail den Vorschlag mit derselben Einsatznummer. Ohne
Einsatznummer gilt die Kennung der Mail; eine zweimal abgeholte Mail wird nicht zweimal ein
Vorschlag. Die Mail selbst speichert Lifeline Hub nicht, nur die Meldung wie bei jedem anderen
Absender; Mails größer als 2 MiB bleiben liegen.

Namen Betroffener (bei Fireboard der Name am Einsatzort, bei FE2 und Divera der Patient) übernimmt
Lifeline Hub nicht; das Kennwort, das FE2 mitschickt, wird vor dem Ablegen unkenntlich gemacht. Welche
Felder ein Absender genau schicken kann, steht in der Anleitung für Entwickler
(`docs/api/einwurf.md`).

Ohne vermerkte **Freigabe** des Aufgabenträgers wird eine Meldung nur abgelegt; die Zeile zeigt
dann „letzte Meldung …: nur abgelegt, ohne Freigabe“. Ein Probealarm geht immer. Vermerken,
berichtigen und entfernen darf nur der System-Admin; der Server hält fest, wer es wann getan hat.

Was aus der letzten Meldung wurde, steht an der Zeile:

- **Vorschlag**: ein neuer Einsatzvorschlag oder ein Nachtrag zu einem offenen.
- **Vorschlag beendet**: der Absender hat den Alarm beendet, der offene Vorschlag ist zu.
- **nur abgelegt, ohne Freigabe**: am Zugang ist keine Freigabe vermerkt.
- **nicht gedeutet**: das Profil fand weder Stichwort noch Meldung, meist ein falsch gewähltes
  Profil.
- **Ende ohne Vorschlag**: ein Ende zu einem Alarm, zu dem es keinen Vorschlag gibt.
- **veraltet**: eine ältere Fassung als die schon übernommene.
- **wie eine frühere Meldung**: derselbe Inhalt kam schon einmal.
- **nach der Entscheidung**: der Vorschlag ist schon angenommen, verknüpft, verworfen oder
  beendet; die Meldung steht nur in seinem Verlauf.

Ein offener Vorschlag gilt zwölf Stunden nach seiner letzten Meldung als abgelaufen und
verschwindet aus der Liste; ein Nachtrag öffnet ihn wieder. Sieben Tage nach der Entscheidung
oder der letzten Meldung wird der Vorschlag gelöscht.

### Alarmübernahme im Verbund Hub und ELW

Ist ein ELW an einen Hub gekoppelt, nimmt im Verbund nur der Hub Alarme an. Am ELW kommen weder
Einwurf noch signierte Route noch Adapter an, und „Probealarm auslösen“ gibt es dort nicht; die
Verwaltung unter „Anbindungen“ nennt den Grund. Einsatzvorschläge, die das ELW vor der Kopplung
bekommen hat, bleiben stehen, bis sie entschieden oder abgelaufen sind.

- **Am Hub entscheiden:** Ein Mensch am Hub nimmt den Vorschlag an. Der Einsatz entsteht am Hub,
  der Hub führt ihn, und das ELW bekommt ihn mit dem nächsten Abgleich als Spiegel. Bei Ankunft
  übernimmt das ELW über „Führung anfragen“ (Kapitel [Instanzkopplung](instanzkopplung.md)); der
  Eintrag zur Herkunft steht dann auch im Einsatztagebuch des ELW.
- **Verknüpfen mit einem Einsatz, den das ELW führt:** Am Hub steht der Einsatz als Spiegel zur
  Wahl, solange sein Abgleich läuft. Der Eintrag zur Herkunft geht als Antrag an das ELW und
  steht nach dem nächsten Abgleich im Einsatztagebuch. Die Einsatznummer setzt das Verknüpfen
  dort nicht. Wie jeden Antrag nimmt das ELW ihn nur von einem Konto vom Hub an, das im Einsatz
  mitarbeitet; sonst steht er am Hub als abgelehnt (Kapitel [Instanzkopplung](instanzkopplung.md),
  „Anträge“).
- **Am ELW nur die Zahl:** Der Hub nennt dem ELW bei jeder Meldung, etwa jede Minute, wie viele
  Einsatzvorschläge am Hub offen sind, ohne Probealarme. Inhalt, Ort und Quelle bleiben am Hub.
  Auf „Einsätze“ steht dann „2 Einsatzvorschläge am Hub ‹Name›“ mit „Am Hub öffnen“. Ohne
  Verbindung zum Hub bleibt die zuletzt genannte Zahl stehen.
- **Hinweise:** Den Hinweis auf einen neuen Einsatzvorschlag gibt der Hub, an Konten vom Hub.
  Wer ihn bei geschlossener App bekommen will, schaltet am Hub unter „Benachrichtigungen“ „Auch
  bei geschlossener App“ ein (Kapitel [Einsatz auswählen und
  Oberfläche](einsatz-oberflaeche.md)); am ELW eingeschaltet bringt er diesen Hinweis nicht.

Eine Kopplung vor Ort zweier ELW trägt keine Alarme; dort nimmt jedes ELW selbst an.

### Ortung von Fahrzeugen

Ein Einwurf bewegt nur dann ein Fahrzeug, wenn dessen Kennung im Einsatz gekoppelt wurde. Zur
Auswahl stehen die Kennungen, von denen in den letzten 24 Stunden eine Position kam und deren
Zugang nicht widerrufen und nicht abgelaufen ist, den Zweck „Positionen einliefern“ trägt und zur
eigenen Organisation gehört. Die Liste zeigt keine Koordinaten.

- **Freigabe der Organisation:** Ohne den Schalter „Ortung im Einsatz“ lässt sich nicht koppeln;
  der Dialog „Ortung koppeln“ nennt den Grund. Wird der Schalter ausgeschaltet, bleiben bestehende
  Kopplungen stehen, es kommt aber keine Position mehr am Fahrzeug an. Die App prüft die
  Einwilligung oder Vereinbarung nicht; sie verantwortet die Organisation.
- **Einsatzbezug:** Gekoppelt wird nur in einem laufenden, nicht gespiegelten Einsatz. Die Kopplung
  endet mit „Ortung trennen“, dem Entlassen, dem Stornieren, dem Abweisen einer unangemeldeten
  Einheit und dem Abschluss; jedes Ende und das
  Koppeln stehen im Einsatztagebuch. Wird der Zugang widerrufen, bleibt die Kopplung stehen, es
  kommt aber keine Position mehr an.
- **Marker:** Unter dem Namen steht „Ortung · vor 3 min“; liegt die Messung fünf Minuten oder
  länger zurück, wird der Marker blass und die Liste „Geortet“ nennt „veraltet“ (Kapitel
  [Lagekarte](lagekarte.md)). Eine von Hand gesetzte Position bleibt stehen, bis eine später
  gemessene Position kommt. Je Fahrzeug schreibt die Ortung höchstens alle 15 Sekunden.
- **Kein Verlauf:** Es gibt keine Spur und keine Liste früherer Orte. Je Kennung hält die Ablage
  die letzte Position 24 Stunden, am Fahrzeug steht die letzte Position bis zum Abschluss; der
  Abschluss löscht die Positionen aus der Ortung.
- **Spiegel-Instanzen:** Die Position am Fahrzeug geht wie jede Änderung an Spiegel-Instanzen des
  Einsatzes. Die Kopplung bleibt auf der Instanz.
- **Ortung im Verbund Hub und ELW:** Ein ELW, das an einen Hub gekoppelt ist, nimmt keinen
  Einwurf an; die Geräte melden an den Hub. Führt das ELW den Einsatz, nennt es dem Hub im
  Abgleich die Kennungen, die es gekoppelt hat, und bekommt deren letzte Position zurück. Der
  Hub liefert nur für Zugänge der abgebildeten Organisation mit dem Zweck „Positionen
  einliefern“, die weder widerrufen noch abgelaufen sind, und nur bei eingeschaltetem Schalter
  „Ortung im Einsatz“ (am Hub einzuschalten). Er merkt sich nicht, was ein ELW gekoppelt hat, und
  schickt für nicht gekoppelte Kennungen keine Koordinaten; die Kennungen zur Auswahl kommen ohne
  Koordinaten. Gibt das ELW die Führung ab, enden die Kopplungen.
- **Ortung über eine Direktkopplung zweier ELW:** Über eine Kopplung vor Ort nehmen beide ELW
  Einwurf an. Führt das eine den Einsatz und meldet das Gerät an das andere, fragt das führende
  ELW im Abgleich die Kennungen an, die es gekoppelt hat, und das andere liefert deren letzte
  Position, unter denselben Bedingungen wie der Hub. Der Schalter „Ortung im Einsatz“ wird über
  eine Direktkopplung nicht mitgenommen: Er muss am führenden wie am liefernden ELW eingeschaltet
  sein, jeweils in der Verwaltung unter „Einstellungen“, „Einsatz-Vorgaben“. Geliefert wird nur,
  was ein Gerät an das liefernde ELW selbst gemeldet hat, nie eine Position, die es seinerseits
  über eine Kopplung bekommen hat. Welche Kennungen das führende ELW angefragt hat, hält das
  liefernde nur kurz im Speicher, höchstens 30 Sekunden, nie dauerhaft.

#### Vorlage für die Datenschutz-Folgenabschätzung

Diese Vorlage ordnet, was die App bei der Ortung über den Einwurf tut; sie ersetzt keine rechtliche
Prüfung. Sie ergänzt die gemeinsame Vorlage für die Ortung im Einsatz (Helfer-App und Einwurf),
die im Repository unter `docs/datenschutz/dsfa-vorlage-ortung.md` liegt. Zu ergänzen ist, was nur
die Organisation weiß. Die Stellen in eckigen Klammern sind auszufüllen.

| Punkt | Inhalt |
| --- | --- |
| Zweck | Anzeige der Position von Einsatzfahrzeugen auf der Lagekarte während eines laufenden Einsatzes, zur Koordination der Kräfte. [Weitere Zwecke der Organisation oder „keine“] |
| Rechtsgrundlage | [Vom Verantwortlichen einzutragen: Einwilligung der Besatzung oder Betriebs- bzw. Dienstvereinbarung nach § 87 Abs. 1 Nr. 6 BetrVG bzw. dem Personalvertretungsrecht; daneben kommt Art. 6 DSGVO in Betracht, etwa Absatz 1 Buchstabe f. Das Vorliegen bestätigt der System-Admin beim Einschalten von „Ortung im Einsatz“. Einschätzung der Organisation oder ihrer Datenschutzbeauftragten.] |
| Betroffene | Besatzung des gekoppelten Fahrzeugs [ehrenamtlich / hauptamtlich] |
| Daten | Kennung des Geräts, Koordinaten, Zeitpunkt der Messung. Es gibt keine Zuordnung zu Personen außer über die Besatzung, die am Fahrzeug eingetragen ist. |
| Speicherdauer | Letzte Position je Kennung 24 Stunden nach dem Empfang in der Ablage. Am Fahrzeug bis zum Abschluss des Einsatzes; dann werden die Positionen aus der Ortung gelöscht. Eingefrorene Lagestände behalten die Position bis zur Löschung des Einsatzes. |
| Verlauf | Kein Positionsverlauf, keine Spur, kein Geofencing. |
| Empfänger | Personen mit Zugriff auf den Einsatz in der Organisation und, bei gespiegelten Einsätzen, die Spiegel-Instanzen. Im Verbund Hub und ELW zusätzlich das führende ELW, an das der Hub die Position einer dort gekoppelten Kennung übermittelt. Bei einer Direktkopplung zweier ELW zusätzlich das führende ELW, an das das ELW mit dem Einwurf-Zugang die Position einer dort gekoppelten Kennung übermittelt. [Weitere Empfänger der Organisation] |
| Technische und organisatorische Maßnahmen | Absender nur schreibend, Schlüssel im Pfad nur verschlüsselt angenommen und in keinem Protokoll; Kopplung nur durch Schreibberechtigte im Einsatz und mit Eintrag im Einsatztagebuch; Freigabe durch die Organisation über den Schalter „Ortung im Einsatz“ (vorgabemäßig aus; wer ihn wann eingeschaltet hat, hält der Server fest); Kandidatenliste ohne Koordinaten; Übermittlung an das führende ELW nur für dort gekoppelte Kennungen, nur im Abgleich der gekoppelten Instanzen, über eine Direktkopplung nur bei eingeschaltetem Schalter an beiden ELW und nur aus dem eigenen Einwurf; Löschung beim Abschluss. [Ergänzungen der Organisation: Zugriffsrechte, Schulung, Prüfintervall] |
| Risiken | Ortung von Kräften ohne Einwilligung oder Vereinbarung, wenn der Schalter ohne Grundlage eingeschaltet wird; Weitergabe der Adresse eines Zugangs. [Bewertung der Organisation] |

### Fahrzeugstatus aus Divera 24/7

Der Adapter „Divera 24/7 · Fahrzeugstatus“ liest bei jedem Abruf alle Fahrzeuge der Einheit mit
ihrem FMS-Status. Für jedes zugeordnete Fahrzeug gilt:

- **Wo:** in jedem laufenden Einsatz, in dem das Stammfahrzeug disponiert und nicht entlassen
  ist. Ein Fahrzeug ohne Zuordnung, ein Ad-hoc-Fahrzeug und ein Einsatz am Hub, der einen ELW
  spiegelt, bleiben unberührt.
- **Welcher Status:** der erste aktive Eintrag des Fahrzeug-Statuskatalogs mit derselben
  FMS-Ziffer. Gibt es keinen, ändert sich nichts, und die Zeile im Paneel „Fahrzeuge“ trägt die
  Marke „Status ohne Gegenstück im Katalog“.
- **Wann:** nur, wenn der Status in Divera jünger ist als „Status seit“ im Einsatz und sich vom
  dortigen Status unterscheidet. Wer den Status von Hand setzt, behält ihn, bis Divera einen
  neuen meldet. Auch ein frisch disponiertes Fahrzeug übernimmt erst den nächsten Wechsel aus
  Divera.
- **Wie:** wie ein Wechsel von Hand, mit Eintrag im ETB, auf der Zeitachse und als
  „wieder verfügbar“, wo das gilt. Als Erfasser steht der Name des Adapters. Lifeline Hub
  schreibt nichts zurück zu Divera.

Gespeichert werden nur Kennung, Funkrufname und Typ aus Divera, der letzte Status mit Zeitpunkt
und die Zuordnung. Besatzung, Notiz zum Status und Position liefert Divera mit; der Hub liest sie
nicht und legt sie nicht ab. Der Fahrzeugstatus ist dieselbe Angabe, die sonst von Hand oder über
die Helfer-App gesetzt wird; eine neue Art von Daten entsteht nicht. Der System-Accesskey liegt
verschlüsselt wie jedes Geheimnis eines Adapters (Abschnitt „Geheimnisse eines Adapters“).

### Rückmeldungen und Verfügbarkeit aus Divera 24/7

Mit „Rückmeldungen und Verfügbarkeit“ auf „An“ liest der Divera-Adapter bei jedem Abruf zwei
Angaben mehr, und von beiden nur Zahlen:

- **Rückmeldungen zum Alarm:** Divera nennt am Alarm, wer mit welchem Status geantwortet hat. Der
  Hub zählt daraus je Status, wie viele so geantwortet haben, dazu wie viele überhaupt geantwortet
  haben und wie viele alarmiert wurden. Wer geantwortet hat, wann und mit welcher Notiz, liest der
  Hub nur zum Zählen und legt es nicht ab. Gezählt wird, solange der Alarm in Divera offen ist.
- **Verfügbarkeit der Einheit:** Divera führt je Verfügbarkeitsstatus, wie viele Helfer ihn
  gesetzt haben. Der Hub übernimmt diese Zahlen und nur für den ersten Status der Einheit die
  Aufschlüsselung nach Qualifikation. Für die übrigen Status gibt es sie bewusst nicht: In einer
  kleinen Gruppe verriete „1 Notfallsanitäter nicht verfügbar“ eine Person. Die Listen mit Namen,
  die Divera Konten mit dem Recht „Namen und Statusdetails“ liefert, liest der Hub nie.

Gespeichert wird nur der letzte Stand: die Zahlen am Einsatzvorschlag und die Verfügbarkeit am
Adapter, jeweils mit dem Zeitpunkt der letzten Änderung, ohne Verlauf. Eine neue Zahl schreibt
nichts ins Einsatztagebuch und nichts auf die Zeitachse. Die Verfügbarkeit sieht nur, wer Einsätze
anlegen darf; die Rückmeldungen im Einsatz sieht, wer dort die Nachforderungen lesen darf.
Gespeichert und gezeigt wird keine Angabe, an der sich eine Person erkennen lässt. Lifeline Hub
schreibt nichts zurück zu Divera.

### Einwurf nur verschlüsselt

Der Schlüssel steht in der Adresse. Der Server nimmt einen Einwurf deshalb nur über eine
verschlüsselte Verbindung (https) an. Das Paneel „Einwurf-Zugänge“ warnt in zwei Fällen:

- **„Einwürfe ohne TLS erlaubt“**: Der Betreiber hat Einwürfe auch unverschlüsselt zugelassen.
  Schlüssel und Inhalt sind dann im Netz mitlesbar.
- **„Einwürfe werden abgelehnt“**: Der Server ist weder selbst über https erreichbar noch kennt
  er einen vertrauten Reverse-Proxy. Jeder Einwurf scheitert, bis der Betreiber das einrichtet
  (`docs/betrieb-tls.md`).

Die Adresse im Dialog beginnt mit dem Namen, unter dem die Seite gerade geöffnet ist. Erreicht
der Absender den Server unter einem anderen Namen, wird dieser Teil beim Eintragen ersetzt. Wo
der Absender es kann, sendet er per POST: Bei einem Aufruf per GET stehen auch die Alarmdaten in
der Adresse.

### Zustand eines Adapters

- **„ok“**: Der letzte Abruf war erfolgreich. Die Liste zeigt dann keinen Status, nur „zuletzt
  erfolgreich“.
- **„noch nie abgerufen“**: Der Adapter ist neu und hat noch nicht abgerufen. Eine Art für den
  Versand zeigt hier **„noch nicht geprüft“**.
- **„gestört“**: Der letzte Abruf scheiterte an etwas Vorübergehendem (keine Verbindung, keine
  Antwort in 20 s, Fehler des Servers). Der Adapter versucht es von selbst wieder, zuerst nach
  einer Minute, dann nach jeweils doppelt so langer Pause, bis die Pause 15 Minuten erreicht. Kürzer
  als sein Intervall wird die Pause nie. Eine Alarmquelle kommt so nach einer Störung von selbst wieder.
- **„braucht Eingriff“**: Der Abruf scheiterte an etwas, das nur ein Mensch beheben kann: Zugang
  abgelehnt, Geheimnis fehlt oder ist unlesbar, Einstellung ungültig, Ziel in einem gesperrten Netz
  oder Weiterleitung. Der Adapter hält an, statt es endlos zu wiederholen. Er läuft wieder, sobald
  ein Geheimnis oder eine Einstellung geändert ist oder der Admin „Fortsetzen“ wählt.
- **„aus“**: Der Admin hat den Adapter angehalten.
- **„Art unbekannt“**: Der Server kennt die Art dieses Adapters nicht mehr. Der Adapter ruft nicht
  ab; Einstellungen und „Verbindung prüfen“ sind gesperrt, löschen geht.

Unter „Letzte Versuche“ stehen die letzten 50 Abrufe und Prüfungen mit Zeit, Ergebnis und Dauer.
Was das Fremdsystem geantwortet hat, speichert der Server nicht.

### Anbindungen für den Versand

E-Mail (SMTP), Matrix und Fax (sipgate) rufen nichts ab. Ihr Lauf prüft stündlich nur die
Verbindung, damit etwa ein abgelaufenes Passwort auffällt, bevor eine Nachricht daran scheitert.
Ihre Ansicht spricht deshalb von Prüfung: „Zuletzt geprüft“ statt „Zuletzt erfolgreich“ und
ohne Anzahl der Einträge, „Nächste Prüfung“ statt „Nächster Versuch“, das Paneel heißt „Letzte
Prüfungen“, und eine gelungene Prüfung steht dort als „erreichbar“. Das Intervall ist fest und
lässt sich nicht ändern.

Im Paneel „Zustand“ steht dazu „Letzte Übergabe“: wann zuletzt ein Versand aus dem Ausgang über
die Anbindung ging und wie er ausging („übergeben“, „zugestellt“, „wird wiederholt“ oder
„fehlgeschlagen“ mit dem Grund aus der Versandliste). Empfänger und Inhalt stehen dort nicht.
Ging noch nichts hinaus, steht „noch keine“.

### Benachrichtigung bei einer Störung

Damit eine ausgefallene Quelle nicht erst im Einsatz auffällt, benachrichtigt der Server die
Admins der Organisation, auch wenn niemand diese Seite offen hat:

- **„Anbindung braucht Eingriff“**: sobald ein Adapter wegen eines Fehlers anhält, den nur ein
  Mensch beheben kann.
- **„Anbindung gestört“**: wenn ein Adapter 30 Minuten am Stück gestört ist. Kürzere Aussetzer
  melden sich nicht.
- **„Anbindung läuft wieder“**: wenn ein gemeldeter Adapter von selbst wieder abruft. Die offene
  Störungsmeldung ist dann für alle erledigt.

Jede Störung meldet sich einmal, nicht bei jedem Fehlversuch. Wird sie schlimmer (aus „gestört“
wird „braucht Eingriff“), kommt die zweite Meldung und ersetzt die erste. Greift ein Admin ein, ist
die Meldung erledigt, ohne Entwarnung: beim Fortsetzen, Anhalten und Löschen und bei einem
angehaltenen Adapter auch dann, wenn ein neues Geheimnis oder eine geänderte Einstellung ihn
wieder laufen lässt. Ein Adapter, der nur gestört ist, behält seine Meldung, bis er wieder abruft.

Die Meldung nennt den Namen des Adapters und den Fehler, nie ein Geheimnis oder eine Adresse.
Sie kommt als Eingang mit dezentem Ton, auf Wunsch auch bei geschlossener App. Ein Klick führt
zum Adapter. Jede Admin-Person kann die drei Meldungen unter „Benachrichtigungen“ einzeln
abschalten. Führungskräfte bekommen sie nicht, Admins anderer Organisationen auch nicht.

Läuft der Server ohne Schlüssel für Geheimnisse, halten alle Adapter mit Geheimnis an. Das meldet
der Server nicht: Beheben kann es nur, wer den Server betreibt.

### Mailversand

Die Art „E-Mail (SMTP)“ ruft nichts ab, sondern stellt Nachrichten zu, die Personen aus dem
Einsatz senden (Kapitel [Lageberichte](lageberichte.md), „Versand per E-Mail und Matrix“). Der Server prüft
das Ziel wie bei Webhooks (keine Weiterleitung, kein Ziel im internen Netz ohne „Ziel im eigenen
Netz erlauben“) und prüft das Zertifikat des Mailservers gegen die Vertrauensanker des Systems.
Das Passwort bleibt wie jedes Geheimnis verschlüsselt und wird nur beim Zustellen entschlüsselt;
Antworttexte des Mailservers werden nie gespeichert, die Versandliste nennt nur einen festen
Grund („Vom Mailserver abgelehnt“, „Mailanbindung fehlerhaft eingerichtet“). Eine Organisation, die
sich bei einem Hub meldet, hat keine eigene Mailanbindung.

### Versand in Matrix-Räume

Die Art „Matrix“ ruft ebenfalls nichts ab: ihr Lauf prüft nur die Verbindung (stündlich, fest)
und sendet nichts. Gesendet wird, was Personen aus dem
Einsatz senden (Kapitel [Lageberichte](lageberichte.md), „Versand per E-Mail und Matrix“). Alle
Anfragen gehen an den eingetragenen Homeserver, nur über `https://` und mit demselben Zielschutz
wie bei Webhooks; die Adresse wird nicht über den Servernamen nachgeschlagen. Eine Organisation,
die sich bei einem Hub meldet, hat kein eigenes Matrix-Konto.

- **Verschlüsselte Räume.** Der Versand ist ein eigenes Gerät des Kontos mit eigenen Schlüsseln.
  In einen verschlüsselten Raum geht jede Nachricht verschlüsselt, an alle Geräte aller Mitglieder,
  nie im Klartext. Die Empfänger sehen das Gerät als nicht verifiziert, bis jemand es in der
  Geräteliste des Kontos bestätigt; die Nachricht kommt trotzdem an. Die Prüfung legt, wo der
  Homeserver es erlaubt, die Schlüssel für die Gegenzeichnung an (Cross-Signing); verlangt er dafür
  eine erneute Anmeldung, bleibt das Gerät ohne, ohne Fehler.
- **Schlüsselspeicher.** Die Schlüssel des Geräts liegen auf dem Server in einem eigenen
  Verzeichnis je Anbindung, verschlüsselt, und **nie in einer Sicherung**. Nach einer
  Wiederherstellung auf einem anderen Rechner, nach einem Umzug oder mit einem Token, das zu einem
  anderen Gerät gehört (etwa aus Element kopiert), meldet die Prüfung „Schlüssel passen nicht zum
  Gerät des Tokens. Ein neues Access-Token anlegen.“: dann wie in Schritt 2 oben ein neues Token
  holen und als Geheimnis ersetzen. Die Empfänger sehen danach ein neues Gerät.
- **Token und Homeserver ändern.** Ein neues Access-Token, ein anderer Homeserver und das Löschen
  der Anbindung verwerfen den Schlüsselspeicher; ein anderer Homeserver entfernt auch das Token.
  Das alte Gerät bleibt beim Homeserver angemeldet: alte Sitzungen räumt man in der Geräteliste
  des Kontos auf, etwa in Element, angemeldet als dieses Konto.
- **Fehler.** Ein abgelehntes Token hält die Anbindung mit „Zugang abgelehnt“ an. Die Versandliste nennt
  nur feste Gründe („Kein Zutritt zum Raum“, „Verschlüsseln nicht möglich“, „Vom Matrix-Server
  abgelehnt“), das ETB höchstens den Fehlercode des Matrix-Servers, nie seinen Text.

### Versand an Threema-IDs

Die Art „Threema Gateway“ ruft nichts ab: ihr regelmäßiger Lauf prüft Zugang, Schlüssel und
Guthaben. Gesprochen wird nur mit `msgapi.threema.ch`, ohne Weiterleitung.

- **Ende-zu-Ende.** Lifeline Hub verschlüsselt jede Nachricht selbst, auch die Bilder der Anlagen;
  Threema transportiert sie nur und kann sie nicht lesen. Den Basis-Modus, in dem Threema
  verschlüsselt, nutzt Lifeline Hub nicht.
- **Schlüssel der Empfänger.** Beim ersten Versand an eine Threema-ID merkt sich Lifeline Hub
  ihren öffentlichen Schlüssel. Meldet Threema später einen anderen, geht an diese ID nichts mehr
  hinaus: die Versandliste zeigt „Verschlüsseln nicht möglich“, das ETB „Der Schlüssel der
  Threema-ID hat sich geändert“. Eine Threema-ID behält ihren Schlüssel sonst dauerhaft; im
  Zweifel bei der Stelle nachfragen und eine neue ID eintragen.
- **Kosten.** Jede Nachricht kostet Credits. Ein langer Lagebericht wird in mehrere Nachrichten
  geteilt („(1/2)“, „(2/2)“), jede Anlage ist eine weitere.
- **„Zugestellt“ nur mit Callback.** Beim Senden bestätigt Threema nur die Annahme; der Versand
  steht danach auf „übergeben“. Empfangs- und Lesebestätigungen der Telefone schickt Threema nur
  an die Callback-URL aus dem Paneel „Callback-URL“. Ist sie bei Threema eingetragen und der Hub
  über HTTPS mit einem öffentlichen Zertifikat erreichbar, wechselt der Versand auf „zugestellt“
  und, wenn der Empfänger Lesebestätigungen eingeschaltet hat, auf „zugestellt · gelesen“ mit
  Uhrzeit. Sonst bleibt er bei „übergeben“. Der Callback ist mit dem API-Secret signiert;
  Lifeline Hub prüft die Signatur und nimmt nur Bestätigungen für Nachrichten an, die er selbst
  an genau diese Threema-ID geschickt hat. Antworten der Empfänger werden angenommen und
  verworfen, nirgends gespeichert. Bricht die Verbindung mitten im Senden ab, steht der Versand
  auf „Zustellung unklar“ und wird nicht von selbst wiederholt.
- **Fehler.** Ein abgelehntes Secret oder fehlendes Guthaben lässt die Anbindung sich gleich neu
  prüfen; die Versandliste nennt nur feste Gründe, nie einen Text von Threema.

### Faxversand

Die Art „Fax (sipgate)“ ruft ebenfalls nichts ab: ihr regelmäßiger Lauf prüft nur Token und
Faxline. Gesendet wird ein PDF, das der Server aus dem freigegebenen Text und den Anlagen baut;
gesprochen wird nur mit `api.sipgate.com`, ohne Weiterleitung. Ein Fax gilt erst als
„zugestellt“, wenn sipgate es auf Nachfrage bestätigt (Kapitel [Lageberichte](lageberichte.md),
„Versand per Fax“). Ist das Guthaben bei sipgate aufgebraucht oder das Token abgelehnt, steht der
Versand als „fehlgeschlagen: Faxzugang fehlerhaft eingerichtet“ da, das ETB nennt den Grund
(„Guthaben bei sipgate aufgebraucht“), und der Adapter prüft sich gleich neu.

### Geheimnisse eines Adapters

Ein Geheimnis liegt verschlüsselt in der Datenbank, mit einem Schlüssel, den der Betrieb dem
Server beim Start mitgibt (`LIFELINE_GEHEIMNIS_SCHLUESSEL`). Entschlüsselt wird es nur im Abruf,
direkt vor der Anfrage. In keiner Antwort, keinem Protokoll und keiner Sicherung steht es im
Klartext. Der Hinweis „Geheimnisspeicher“ über den Adaptern nennt zwei Störungen:

- **„Schlüssel fehlt“**: Der Server hat keinen Schlüssel. Geheimnisse lassen sich nicht setzen,
  Adapter mit Geheimnis halten mit „Geheimnisspeicher ohne Schlüssel“ an.
- **„Schlüssel passt nicht“**: Mindestens ein Geheimnis wurde mit einem anderen Schlüssel gesetzt,
  etwa nach dem Einspielen einer Sicherung auf einem anderen Rechner. Seine Zeile nennt es
  „unlesbar“; „Neu setzen“ behebt es.

Tauscht der Betrieb den Schlüssel, etwa nach einem Leck, gibt er dem Server für einen Neustart
den alten zusätzlich mit (`LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT`). Der Server schlüsselt dabei alle
Geheimnisse auf den neuen um; die Adapter laufen weiter, und niemand muss etwas neu setzen.

Die Ziele eines Adapters prüft der Server wie die Ziele eines Webhooks: nur über https, keine
Weiterleitung, kein Ziel in einem internen Netz. „Ziel im lokalen Netz erlauben“ öffnet private
Netze; der Rechner selbst und Adressen wie `169.254.169.254` bleiben gesperrt.

### Abgerufene Veranstaltungen

Ein Adapter der Art „Veranstaltungen (Schnittstelle v1)“ legt jede Veranstaltung einmal ab, mit
Name, Art, Status, Ort, Veranstalter, Bemerkung, Beginn und Ende in ihrem letzten Stand. Ein Abruf
ohne Änderung schreibt nichts; eine Änderung oder Absage überschreibt den alten Stand. Fehlt eine
Veranstaltung, die noch nicht länger als 7 Tage vorbei ist, in der Lieferung, gilt sie als
entfernt. Die liefernde Anwendung gibt keine Personendaten heraus: „Veranstalter“ ist eine Stelle,
kein Mensch.

Enthält die Antwort auch nur eine ungültige Veranstaltung, verwirft der Adapter den ganzen Abruf
mit „Antwort nicht lesbar“, behält den letzten Stand und steht auf „gestört“. Spricht die
liefernde Anwendung eine neuere Fassung des Vertrags („Unbekannte Schnittstellenversion“) oder
lehnt sie den Schlüssel ab („Zugang abgelehnt“), steht der Adapter auf „braucht Eingriff“.

Eine Veranstaltung wird 14 Tage nach ihrem Ende gelöscht, und mit ihrem Adapter.

Die Ansicht eines solchen Adapters zeigt im Paneel „Abgerufene Veranstaltungen“ den letzten Stand
jeder Veranstaltung, nach Beginn geordnet: Zeitraum, Name, Art, Status, Ort und Veranstalter,
darunter die Bemerkung. Eine abgesagte oder entfernte Veranstaltung bleibt stehen, gedämpft und
mit ihrem Status; „entfernt“ heißt, dass die liefernde Anwendung sie nicht mehr nennt, ohne sie
abzusagen. Das Paneel sehen der System-Admin und die Führungskraft. Es dient zum Prüfen, ob der
Abruf ankommt.

Jede zugesagte Veranstaltung, deren Ende noch nicht vorbei ist, wird nach dem Abruf ein
Einsatzvorschlag auf „Einsätze“ (Kapitel [Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)).
Eine Änderung schreibt ihn fort; abgesagt, wieder angefragt oder entfernt beendet ihn, eine neue
Zusage öffnet ihn wieder. Hat ein Mensch schon entschieden (angelegt, verknüpft oder verworfen),
bleibt es dabei. Wird der Adapter gelöscht, enden seine offenen Vorschläge. Gelöscht wird ein
solcher Vorschlag 7 Tage nach seinem Schließen, frühestens aber 7 Tage nach dem Ende der
Veranstaltung.

### Am ELW

Meldet sich die Instanz für die Organisation bei einem Hub, nimmt sie keine Fremdsysteme an, mit
einer Ausnahme: eine Anbindung, die nur „Meldungen einreichen“ trägt, legt das ELW selbst an,
nimmt sie an und gibt sie frei, aber nur für einen Einsatz, den es selbst führt; so erreicht ein
Gateway am ELW den Meldungseingang. Mit einem weiteren Recht bleibt eine Anbindung dort
abgelehnt, auch eine vor der Kopplung angelegte. Die
Seite nennt dann den Hub; Anbindungen und Einwurf-Zugänge werden dort angelegt. „Anbindung
anlegen“ bietet am ELW nur das Recht „Meldungen einreichen“ an, die übrigen Rechte sind mit dem
Grund gesperrt; „Neuer Code“ gibt es dort nur für eine Anbindung, die allein dieses Recht trägt. Bestehende
Anbindungen bleiben stehen und gelten wieder, sobald die Kopplung mit dem Hub endet; solange nennt
ihre Zeile keinen Einsatz. Eine Freigabe aus der Zeit davor ruht (siehe
[Externe Lagemonitore](externe-lagemonitore.md)), ebenso ein Webhook: er stellt nichts zu und
lässt sich nur entfernen. Bestehende Einwurf-Zugänge lassen sich weiter
widerrufen, ihre Einwürfe werden abgelehnt. Adapter ruft eine solche Instanz nicht ab; die Seite
zeigt sie mit „Am Hub anbinden“, und alle Aktionen sind gesperrt. Ihre Geheimnisse gehen nicht an
den Hub: ein Adapter wird am Hub neu angelegt.

Eine Direktkopplung vor Ort mit einem zweiten ELW sperrt nichts davon: Ohne Hub nimmt jeder der
beiden ELW seine Fremdsysteme selbst an.

### Schlüssel und Code

Der Code gilt 15 Minuten und einmal. Gespeichert wird er nicht, nur abgeleitete Werte; der Code
selbst geht beim Einlösen nie über die Leitung. Den privaten Schlüssel kennt nur das Fremdsystem.

### Was protokolliert wird

Anlegen, neuer Code, Einlösen, Ändern und Widerruf stehen im
[Zugangsprotokoll](zugangsprotokoll.md), mit Rechten und Fingerabdruck. Ebenso Einrichten,
Ändern, Entfernen und Wiederaufnehmen eines Webhooks und, als eigener Eintrag, das Erlauben und
Zurücknehmen eines Ziels im lokalen Netz; genannt wird der Server des Ziels, nie die ganze
Adresse. Hinterlegen, Wechseln und Entfernen des Fingerabdrucks und jedes „Vom Ziel holen“
stehen ebenfalls darin, mit dem Fingerabdruck. Ein Testereignis steht nicht darin. Jede angenommene Anfrage
zählt je Anbindung, Route und Tag; „zuletzt genutzt“ nennt die letzte, auf die Minute genau. Die
Zählung wird nach 365 Tagen gelöscht.

Bei einem Einwurf-Zugang stehen Anlegen, Schlüsselwechsel und Widerruf im Zugangsprotokoll, mit
dem Zweck und nie mit dem Schlüssel. „Zuletzt genutzt“ nennt den letzten angenommenen Einwurf.
Der Server schreibt den Schlüssel in kein Protokoll.

Bei einem Adapter stehen Anlegen, Ändern, Löschen, Setzen und Entfernen eines Geheimnisses,
Anhalten, Fortsetzen, das Erlauben und Zurücknehmen eines Ziels im lokalen Netz sowie das
Vermerken und Entfernen der Freigabe des Aufgabenträgers im Zugangsprotokoll, mit Art, Platz und Server des Ziels, nie mit einem Wert. „Verbindung prüfen“
steht nicht darin.
