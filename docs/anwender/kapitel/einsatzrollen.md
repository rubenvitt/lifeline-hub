---
titel: Einsatzrollen
gruppen: [administration]
reihenfolge: 625
quellen: [frontend/src/admin/einsatzrollen/EinsatzrollenTab.tsx, frontend/src/admin/einsatzrollen/RechteMatrix.tsx, frontend/src/admin/einsatzrollen/RechteBaum.tsx, frontend/src/admin/einsatzrollen/rechteMenge.ts, frontend/src/admin/adminNav.tsx, frontend/src/einsatz/rollenVokabular.ts, frontend/src/einsatz/rollenOption.tsx, frontend/src/pages/MitgliederAbschnitt.tsx, frontend/src/stammdaten/rechteText.ts, src/einsatz/recht.rs, src/einsatzrolle/mod.rs, src/einsatzrolle/repo.rs, src/routes/einsatzrolle.rs, src/einsatz/repo.rs, src/error.rs, src/instanz/fuehrung/dienst.rs, src/instanz/spiegel/liefern.rs]
---

## Überblick

Eine Einsatzrolle sagt, was eine Person in einem Einsatz darf. Vier Rollen sind mitgeliefert:
Einsatzverwaltung, Führungspersonal, Mitarbeit und Beobachter. Sie lassen sich nicht ändern, aber
kopieren. Eigene Rollen legen System-Admins der Organisation an, mit Name, Kurzbeschreibung und
den Rechten aus einer Matrix, etwa „S2 Lage“, die die Lagekarte schreibt und den Rest liest.
Zugewiesen wird eine Rolle im Einsatz, im Reiter „Zugriff“ (siehe
[Rechte im Einsatz](rechte-im-einsatz.md)).

## Abläufe

### Eine eigene Rolle anlegen

Für System-Admins:

1. In der Verwaltung unter „Stammdaten“ „Einsatzrollen“ öffnen.
2. „Neue Rolle“ wählen.
3. „Name“ und, wenn gewünscht, „Kurzbeschreibung“ eingeben.
4. In der Tabelle der Module je Modul „Erfassen“ oder „Schreiben“ ankreuzen. Die Module stehen
   nach den Kategorien der Navigation; ein Klick auf den Namen einer Kategorie klappt sie auf und
   zu. Das Kästchen in der Zeile einer Kategorie setzt die ganze Spalte ihrer Module; ein
   gefülltes Quadrat darin heißt, dass nur ein Teil gesetzt ist. Die Zeile „Darf:“ über der
   Tabelle fasst die Wahl zusammen.

   ![Tabelle der Module mit den Spalten „Lesen“, „Erfassen“ und „Schreiben“: „Führung“, „Kräfte & Mittel“ und „Betroffene & Schäden“ zugeklappt, unter „Lage“ die Lagekarte und unter „Kommunikation“ die Meldungen mit „Schreiben“ angekreuzt, in den Zeilen beider Kategorien ein gefülltes Quadrat](../bilder/einsatzrollen/rolle-anlegen.png)

5. Darunter die Rechte auf den Einsatz ankreuzen, einzeln oder als ganze Gruppe („Einsatz
   verwalten“, „Abschluss und Datenschutz“, „Führung“).
6. „Speichern“ wählen. Die Rolle steht danach in der Liste der Rollen und im Reiter „Zugriff“
   der Einsätze zur Wahl.

### Eine Rolle kopieren

Für System-Admins:

1. In der Liste eine Rolle wählen, auch eine mitgelieferte.
2. „Kopieren“ wählen. Der Editor zeigt eine neue Rolle mit denselben Rechten und dem Namen
   „… (Kopie)“.
3. Name und Rechte anpassen und „Speichern“ wählen.

### Eine Rolle ändern

Für System-Admins:

1. In der Liste eine eigene Rolle wählen.
2. Name, Kurzbeschreibung oder Rechte ändern und „Speichern“ wählen.

Die Änderung gilt sofort in jedem laufenden Einsatz, in dem die Rolle vergeben ist.

### Eine Rolle löschen

Für System-Admins:

1. In der Liste eine eigene Rolle wählen und „Löschen“ wählen.
2. Die Rückfrage „Rolle „…“ löschen?“ mit „Rolle löschen“ bestätigen.

Ist die Rolle in einem laufenden Einsatz vergeben, bleibt sie stehen; die Rückfrage zeigt „Nicht
gelöscht“ mit den Einsätzen, in denen sie vergeben ist.

### Eine eigene Rolle im Einsatz vergeben

Für alle, die im Einsatz „Zugriff verwalten“ dürfen:

1. Im Einsatz die „Einstellungen“ und dort den Reiter „Zugriff“ öffnen.
2. Beim Aufnehmen neben „Benutzer …“ oder bei einem Mitglied die Auswahl der Rolle aufklappen.
   Sie nennt die mitgelieferten und die eigenen Rollen, unter jedem Namen, was die Rolle darf.

   ![Aufgeklappte Rollenauswahl im Reiter „Zugriff“: Einsatzverwaltung, Führungspersonal, Mitarbeit, Beobachter und die eigene Rolle „S2 Lage“, je mit einer Zeile, was sie darf](../bilder/einsatzrollen/rolle-zuweisen.png)

3. Die Rolle wählen. Beim Aufnehmen danach „Hinzufügen“ wählen.

## Hintergrund

### Was eine Rolle tragen kann

Die Rechte stehen in einem festen Katalog. Eine Rolle ist eine Auswahl daraus.

- **Lesen** ist kein Recht: Jedes Mitglied liest jedes Modul, das im Einsatz freigegeben ist.
  Die Spalte „Lesen“ ist darum immer angekreuzt und nicht bedienbar.
- **Schreiben** in einem Modul heißt: dort alles ändern, wie Führungspersonal.
- **Erfassen** gibt es nur in Meldungen, Chat und ETB. Es heißt: neu erfassen und Eigenes
  berichtigen, wie die Mitarbeit (siehe [Rechte im Einsatz](rechte-im-einsatz.md)). Schreiben
  schließt Erfassen ein: Ein Kreuz bei „Schreiben“ setzt „Erfassen“ mit, ohne „Erfassen“ fällt
  auch „Schreiben“ weg.
- „Einsatzdaten“ und „Einstellungen“ stehen nicht in der Tabelle. Dort schreibt, wer
  „Kopfdaten und Einstellungen“ darf.

Die Rechte auf den Einsatz:

| Gruppe | Recht | Was es erlaubt |
| --- | --- | --- |
| Einsatz verwalten | Kopfdaten und Einstellungen | Einsatzdaten, Einstellungen und die eigene Führungsstelle ändern |
| Einsatz verwalten | Module ein- und ausblenden | Module des Einsatzes ein- und ausblenden und ihre Stufe festlegen |
| Einsatz verwalten | Zugriff verwalten | Mitglieder aufnehmen, Rollen vergeben, Mitglieder entfernen |
| Einsatz verwalten | Geräte koppeln | Geräte koppeln und trennen |
| Einsatz verwalten | Helfer einladen und bestätigen | Helfer der Helfer-App einladen und bestätigen |
| Einsatz verwalten | Freigaben nach außen | Lagebild für Externe, Zugänge für Fremdsysteme, Originaldateien freigeben |
| Abschluss und Datenschutz | Einsatz abschließen und wieder öffnen | Einsatz abschließen und binnen 24 Stunden wieder öffnen |
| Abschluss und Datenschutz | Fristen | Aufbewahrungsfrist und Nachbereitung ändern |
| Abschluss und Datenschutz | Nach Ablauf der Lesefrist lesen | den Einsatz nach der Lesefrist weiter lesen |
| Abschluss und Datenschutz | Personendaten-Protokolle und Exporte | Zugriffsprotokolle auf Personendaten und UHS-Dateien einsehen, einen Vermisstenabgleich bestätigen oder verwerfen |
| Führung | Zur Führung gehören | eine Führungsfunktion tragen, Hinweise an eine Funktion bekommen |
| Führung | Führung übergeben und übernehmen | die Führung über eine Instanzkopplung bedienen |

### Die mitgelieferten Rollen

| Rolle | Rechte |
| --- | --- |
| Einsatzverwaltung | alle |
| Führungspersonal | Schreiben in allen Modulen, „Kopfdaten und Einstellungen“, „Zur Führung gehören“ |
| Mitarbeit | Erfassen in Meldungen, Chat und ETB |
| Beobachter | keine, liest nur |

Kommt mit einer neuen Version ein Modul oder Recht hinzu, bekommen es die mitgelieferten Rollen
nach dieser Tabelle mit. Eine eigene Rolle bekommt es nicht von selbst, die neuen Rechte bleiben
leer:

- Die Liste zeigt bei ihr „Neue Rechte“, der Editor den Hinweis „Neue Rechte seit der letzten
  Bearbeitung“ mit ihrer Zahl.
- Jedes neue Recht trägt die Marke „neu“, ebenso seine Kategorie oder Gruppe. Ist eine ganze
  Spalte der Module neu, etwa eine neue Stufe, trägt nur ihr Kopf die Marke.
- Wer ein neues Recht will, hakt es an und wählt „Speichern“.
- „Bestätigen“ im Hinweis nimmt die neuen Rechte zur Kenntnis, ohne etwas an der Rolle zu
  ändern: Hinweis und Marken verschwinden, laufende Einsätze bleiben unberührt. Noch nicht
  gespeicherte Änderungen im Editor bleiben stehen. Das Zugangsprotokoll hält es fest („Neue
  Rechte der Einsatzrolle bestätigt“).
- Nach dem nächsten Speichern verschwindet der Hinweis ebenso.

### Ändern und Löschen

- Eine Änderung an Rechten oder Name gilt sofort in jedem laufenden Einsatz der Organisation, in
  dem die Rolle vergeben ist. Das Einsatztagebuch dort hält sie fest („Rolle S2 Lage geändert“,
  bei neuem Namen „…, heißt jetzt …“). Abgeschlossene Einsätze behalten den alten Stand.
- Jeder laufende Einsatz behält mindestens eine aktive Person, die „Zugriff verwalten“ darf.
  Nähme eine Änderung das Recht der letzten solchen Person, lehnt der Server sie ab („Danach
  verwaltet in laufenden Einsätzen niemand mehr den Zugriff“) und ändert nichts.
- Gelöscht wird eine Rolle nur, wenn sie in keinem laufenden Einsatz vergeben ist. Sonst nennt
  der Dialog „Nicht gelöscht: vergeben in laufenden Einsätzen“ mit der Liste dieser Einsätze;
  jeder führt zu seinem Reiter „Zugriff“, wo die Rolle ersetzt wird. Abgeschlossene Einsätze
  behalten Name und Rechte der gelöschten Rolle.
- Anlegen, Ändern, Bestätigen und Löschen stehen im [Zugangsprotokoll](zugangsprotokoll.md).
- Alle anderen sehen die Seite als „Nur Ansicht · nur System-Admin“.

### Gekoppelte Instanzen

Name und Rechte einer eigenen Rolle reisen mit der Mitgliedschaft zu einer gekoppelten Instanz
(siehe [Instanzkopplung](instanzkopplung.md)). Kennt die andere Installation eigene Rollen noch
nicht, bekommt die Person dort die höchste mitgelieferte Rolle, deren Rechte ganz in der eigenen
Rolle stecken, mindestens Beobachter; dort darf sie also nie mehr als hier. Solange in einem
Einsatz eine eigene Rolle vergeben ist, lässt sich die Führung an eine solche Installation weder
übergeben noch von ihr übernehmen („Eigene Rollen vergeben; die andere Installation kennt sie
nicht“).
