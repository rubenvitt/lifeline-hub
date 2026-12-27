---
titel: Dokumente
gruppen: [fuehrung]
reihenfolge: 160
quellen: [frontend/src/pages/DokumentePage.tsx, frontend/src/dokumente/DokumentAblegenModal.tsx, frontend/src/dokumente/eingang/, crates/lifeline-fachmodule/src/dokument/eingang/, src/routes/dokument_eingang.rs, frontend/src/dokumente/DokumentBearbeitenModal.tsx, frontend/src/dokumente/bezug.ts, frontend/src/dokumente/kategorien.ts, frontend/src/api/dokumente.ts, frontend/src/components/DownloadAnker.tsx, frontend/src/einsatz/schreibrecht.ts, src/routes/dokument.rs, crates/lifeline-fachmodule/src/dokument/, crates/lifeline-fachmodule/src/anhang/mod.rs, frontend/src/components/SeitenAnfang.tsx]
---

## Überblick

„Dokumente“ ist die Ablage des Einsatzes für Lagepläne, Befehle, Formulare, Fotos und andere
Dateien. Jedes Dokument hat einen Titel, eine Kategorie und auf Wunsch einen Bezug auf einen
Abschnitt, eine Einheit oder einen Eintrag im Einsatztagebuch. Lesen und herunterladen können alle
Mitglieder des Einsatzes, ablegen, ändern und entfernen dürfen Einsatzverwaltung und
Führungspersonal. Die Mitarbeit und Externe ohne Konto legen Dateien in den Eingang; erst wer
dort übernimmt, macht daraus ein Dokument.

## Abläufe

### Das erste Dokument ablegen

1. „Dokumente“ öffnen. Solange noch nichts abgelegt ist, steht statt der Liste „Noch keine
   Dokumente abgelegt“ mit den Wegen, auf denen Dokumente hineinkommen.
2. Einen Weg wählen:
   - **„Datei ablegen“** öffnet „Dokument ablegen“ (Ablauf „Ein Dokument ablegen“).
   - **„QR-Eingang öffnen“** zeigt den QR-Code, über den Externe Dateien in den Eingang legen
     (Kapitel [Dateien von Externen annehmen](dateien-von-externen.md)). Der Weg steht nur, wenn
     der Server über HTTPS erreichbar ist.
3. Ohne Schreibrecht steht „Datei ablegen“ gesperrt, der Grund darunter. Wer nur in den Eingang
   legt, sieht statt der Wege „Noch keine Dokumente abgelegt“.

### Ein Dokument finden und öffnen

1. „Dokumente“ öffnen. Die Liste zeigt Titel, Kategorie, Bezug, Datei und wer es wann abgelegt
   hat; Bilder mit einem Vorschaubild.

   ![Liste der Dokumente mit einem Foto, einem Befehl und einem Lageplan mit Bezug auf einen Abschnitt](../bilder/dokumente/dokumente.png)

2. Mit dem Suchfeld (Titel, Dateiname, Verfasser), „Kategorie“ und „Bezug“ die Liste eingrenzen.
3. Den Titel wählen, um die Datei herunterzuladen.

### Ein Dokument ablegen

1. In „Dokumente“ „Dokument ablegen“ wählen.
2. „Datei wählen“ und die Datei aussuchen. Der „Titel“ wird aus dem Dateinamen vorbelegt.
3. Die „Kategorie“ wählen: Lagekarte/Plan, Befehl, Formular, Foto oder Sonstiges. Den Titel bei
   Bedarf ändern.

   ![Dialog „Dokument ablegen“ mit gewählter Datei, Kategorie „Formular“ und Titel](../bilder/dokumente/dokument-ablegen.png)

4. Soll das Dokument zu einem Abschnitt, einer Einheit oder einem Eintrag im Einsatztagebuch
   gehören, unter „Bezug (optional)“ den „Bezug“ wählen.
5. „Ablegen“ wählen. Die App zeigt den Fortschritt der Übertragung, danach „Datei wird geprüft“.

### Eine Datei in den Eingang legen

Für die Mitarbeit:

1. In „Dokumente“ „In den Eingang legen“ wählen.
2. „Datei wählen“ und die Datei aussuchen, bei Bedarf einen „Hinweis“ dazuschreiben.
3. „In den Eingang legen“ wählen. Unter „Meine Eingänge“ steht die Datei mit dem Stand „offen“,
   nach der Sichtung „übernommen“ oder „verworfen“.

### Den Eingang sichten

Für Einsatzverwaltung und Führungspersonal:

1. In „Dokumente“ steht über der Liste „Eingang“ mit der Zahl der offenen Eingänge, solange
   welche da sind. Jede Zeile nennt Zeit, Herkunft („Extern: Name, Stelle“ bei Externen), Datei
   und Hinweis; Bilder mit einem Vorschaubild.

   ![Eingang mit einem Foto von extern, Herkunft, Hinweis und den Knöpfen Übernehmen und Verwerfen](../bilder/dokumente/eingang.png)

2. „Übernehmen“ wählen. Es öffnet sich „Dokument ablegen“ mit dem Dateinamen als „Titel“; die
   Herkunft und der Hinweis stehen darüber.
3. „Kategorie“ wählen, Titel und Bezug bei Bedarf anpassen und „Ablegen“ wählen. Das Dokument
   steht danach in der Liste, der Eingang verschwindet.
4. Gehört die Datei nicht in die Ablage, „Verwerfen“ wählen und die Rückfrage „Eingang
   verwerfen?“ mit „Verwerfen“ bestätigen.

### Ein Dokument ändern oder entfernen

1. In der Liste beim Dokument den Stift wählen.
2. Im Dialog „Dokument bearbeiten“ „Titel“, „Kategorie“ oder „Bezug“ ändern und „Speichern“
   wählen. Die Datei selbst bleibt.
3. Zum Entfernen beim Dokument den Papierkorb wählen und die Rückfrage „Dokument entfernen?“
   mit „Entfernen“ bestätigen.

## Hintergrund

### Wer was darf

Ablegen, Ändern und Entfernen dürfen Einsatzverwaltung und Führungspersonal, solange der Einsatz
läuft. Bei Bildern bietet die Liste der Einsatzverwaltung und der Administration zusätzlich
„Original (mit Standort)“ an; die übliche Fassung ist um Standort- und Gerätedaten bereinigt. Jeder
Abruf eines Originals wird im Einsatztagebuch vermerkt. Einzelheiten stehen in
[Rechte im Einsatz](rechte-im-einsatz.md).

In den Eingang legen dürfen alle, die im laufenden Einsatz erfassen (Einsatzverwaltung,
Führungspersonal, Mitarbeit). Die Mitarbeit sieht nur ihre eigenen Eingänge, Einsatzverwaltung
und Führungspersonal sehen alle und übernehmen oder verwerfen. Externe ohne Konto schicken über
einen QR-Code (siehe [Dateien von Externen annehmen](dateien-von-externen.md)). An einem Spiegel
einer gekoppelten Instanz nimmt der Eingang nichts an.

### Der Eingang

- Ein Eingang ist noch kein Dokument: Titel, Kategorie und Bezug bekommt er erst bei der
  Übernahme, und nur Einsatzverwaltung, Führungspersonal und wer ihn gelegt hat sehen ihn.
- Die Liste zeigt die offenen Eingänge, „Meine Eingänge“ dazu die erledigten der letzten
  24 Stunden.
- Ein verworfener Eingang lässt sich nicht mehr übernehmen. Die Datei bleibt gespeichert, bis der
  Einsatz geschwärzt wird.

### Was ins Einsatztagebuch geht

- Ablegen: „Dokument abgelegt (Kategorie)“. Der Titel steht bewusst nicht darin.
- Ändern: „Dokument geändert: Ablage ETB … (Kategorie)“ mit dem, was sich geändert hat; ein
  geänderter Titel nur als „Titel geändert“.
- Entfernen: „Dokument entfernt: Ablage ETB … (Kategorie)“. Das Dokument verschwindet aus der
  Liste, der Nachweis im Einsatztagebuch bleibt.
- In den Eingang legen: „Dokument in den Eingang gelegt“, von Externen „Dokument von extern in
  den Eingang gelegt“ mit Verweis auf die QR-Anzeige.
- Übernehmen: „Dokument abgelegt (Kategorie)“ mit dem Zusatz, dass es aus dem Eingang kommt.
- Verwerfen: „Eingang verworfen“.
- Dateiname, Hinweis sowie Name und Stelle eines Externen stehen nie im Einsatztagebuch.

### Dateien

- Erlaubt sind PDF, Bilder (JPG, PNG, GIF, WebP, HEIC, TIFF), Text und CSV sowie Word-, Excel-
  und PowerPoint-Dateien.
- Eine Datei darf höchstens 25 MiB groß sein und nicht leer.
- Ist am Server eine Virenprüfung eingerichtet, prüft sie jede Datei vor der Ablage; eine Datei
  mit Fund legt die App nicht ab.

### Ohne Netz

Ohne Netz lässt sich kein Dokument ablegen und nichts in den Eingang legen; die App merkt nichts
vor. Der Dialog bleibt mit Datei
und Angaben stehen, „Ablegen“ versucht es erneut. Die Liste der Dokumente wird ohne Netz nicht
vorgehalten (siehe [Arbeiten ohne Netz](ohne-netz.md)).
