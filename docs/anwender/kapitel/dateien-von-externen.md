---
titel: Dateien von Externen annehmen
gruppen: [fuehrung]
reihenfolge: 165
quellen: [frontend/src/dokumente/eingang/QrAnzeige.tsx, frontend/src/dokumente/eingang/useQrTakt.ts, frontend/src/extern/DokumentEingangPage.tsx, frontend/src/pages/DokumentePage.tsx, crates/lifeline-fachmodule/src/dokument/eingang/, src/routes/dokument_eingang.rs, src/routes/dokument_eingang_extern.rs, crates/lifeline-fachmodule/src/auth/rate_limit.rs]
---

## Überblick

Externe ohne Konto, etwa Polizei oder Bauhof, schicken Fotos und Dateien mit dem Handy in den
Eingang der Dokumente. Einsatzverwaltung oder Führungspersonal zeigt dazu einen QR-Code auf einem
Bildschirm, den die Externen sehen. Was ankommt, liegt im Eingang, bis jemand es übernimmt oder
verwirft (siehe [Dokumente](dokumente.md)).

## Abläufe

### Den QR-Code zeigen

Für Einsatzverwaltung und Führungspersonal:

1. In „Dokumente“ „QR-Code für Externe“ wählen. Die Anzeige füllt den Bildschirm: der Code, der
   Name des Einsatzes und „neuer Code in“ mit der Zeit bis zum nächsten Code.

   ![QR-Anzeige mit dem Code, dem Einsatznamen, der Zeit bis zum nächsten Code und einer eingegangenen Datei vom Bauhof](../bilder/dateien-von-externen/qr-anzeige.png)

2. Rechts steht unter „Eingegangen“ jede Datei, die seit dem Öffnen von Externen kam, mit Stelle,
   Zeit und Dateiname.
3. „Schließen“ wählen, wenn keine Dateien mehr erwartet werden. Der zuletzt gezeigte Code nimmt
   noch bis zu seinem Ablauf an.
4. Soll sofort nichts mehr ankommen, etwa weil ein Code weitergegeben wurde, „Sperren“ wählen.

### Was Externe tun

1. Mit der Handy-Kamera den Code erfassen und die Adresse öffnen. Es öffnet sich „Fotos und
   Dateien senden“, ohne Anmeldung.
2. „Name“ und „Stelle“ eintragen, bei Bedarf einen „Hinweis“.
3. „Foto aufnehmen“ oder „Datei wählen“; mehrere Dateien gehen.

   ![Seite „Fotos und Dateien senden“ am Handy mit Name, Stelle, Hinweis und einem gewählten Foto](../bilder/dateien-von-externen/extern-senden.png)

4. „Senden“ wählen. Jede Datei zeigt ihren Fortschritt, danach steht „Danke, angekommen.“ Mit
   „Weitere Datei senden?“ geht es mit denselben Angaben weiter.

## Hintergrund

### Der Code

- Der Code wechselt alle 10 Minuten, solange die Anzeige offen ist. Ein Code nimmt nach seinem
  Nachfolger noch 5 Minuten an; ein Upload, der vor dem Ablauf begonnen hat, wird fertig
  angenommen.
- Ein Code öffnet nichts außer dem Eingang: die Seite der Externen zeigt keinen Einsatz, keine
  Daten und keine anderen Dateien.
- Ein abgelaufener, gesperrter oder fremder Code nimmt nichts an; die Seite zeigt dann „Dieser
  Code gilt nicht mehr. Den aktuellen Code am Bildschirm zeigen lassen.“
- Je Code nimmt der Eingang höchstens 20 Dateien an, je Code höchstens zwei gleichzeitig. Falsche
  Codes von einer Adresse bremst der Server wie falsche Anmeldungen.
- Schläft der Rechner der Anzeige, bekommt sie keinen neuen Code und zeigt „Anzeige beendet“ mit
  „Neu öffnen“. Mit dem Abschluss des Einsatzes enden alle Anzeigen.

### HTTPS

Der Code nimmt nur über HTTPS an. Ist der Server nicht über HTTPS erreichbar, ist „QR-Code für
Externe“ gesperrt und nennt den Grund. Für einen Betrieb im abgeschlossenen Netz kann der
Betrieb die Sperre am Server aufheben (siehe Betriebsdoku, `--dokument-eingang-allow-http`).

### Die Adresse im Code

Der Code trägt die Adresse, unter der die Anzeige geöffnet ist. Ist das eine Adresse im Netz des
Einsatzleitwagens, muss das Handy in dieses Netz.

### Angaben der Externen

Name, Stelle und Hinweis trägt der Externe selbst ein; die App prüft sie nicht. Im Eingang stehen
sie als „Extern: Name, Stelle“. Sie stehen nie im Einsatztagebuch und werden mit dem Einsatz
geschwärzt. Die Seite der Externen merkt sich die Angaben nur bis zum Neuladen.

### Ohne Netz

Ohne Netz zeigt die Anzeige keinen neuen Code; der letzte gilt bis zu seinem Ablauf weiter, und
die Anzeige versucht es erneut. An einem Spiegel einer gekoppelten Instanz gibt es keine
QR-Anzeige.
