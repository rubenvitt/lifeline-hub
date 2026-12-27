---
titel: Chat
gruppen: [alle]
reihenfolge: 500
quellen: [frontend/src/pages/ChatPage.tsx, frontend/src/chat/KanalListe.tsx, frontend/src/chat/KanalAnlegenDialog.tsx, frontend/src/chat/NachrichtenStrom.tsx, frontend/src/chat/NachrichtEingabe.tsx, frontend/src/chat/erwaehnung.ts, frontend/src/chat/HeraufstufenModal.tsx, frontend/src/chat/HeraufstufenAuftragModal.tsx, frontend/src/chat/BezugDialog.tsx, frontend/src/chat/BearbeitenModal.tsx, frontend/src/chat/bezug.ts, frontend/src/einsatz/useModulZaehler.ts, frontend/src/components/nurAnsicht.ts, src/routes/chat.rs, src/routes/anhang.rs, crates/lifeline-fachmodule/src/chat/, crates/lifeline-fachmodule/src/benachrichtigung/, frontend/src/einsatz/schreibrecht.ts, frontend/src/components/SeitenAnfang.tsx]
---

## Überblick

Der **Chat** ist die schnelle, formlose Absprache im Einsatz: kurze Nachrichten in Kanälen, auf
Wunsch mit Anhang. Er steht im Einsatz unter „Kommunikation“. Was festgehalten werden muss,
übernimmt der Chat als Eintrag ins Einsatztagebuch (ETB) oder als Auftrag; die Nachricht selbst
ist kein Tagebuch.

Mit „@“ erwähnt eine Nachricht Mitglieder oder besetzte Funktionen; wer erwähnt ist, bekommt
einen Hinweis.

Lesen kann jedes Mitglied des Einsatzes. Nachrichten schreibt, wer im Chat erfassen darf,
solange der Einsatz läuft; Kanäle anlegen, Bezüge setzen und Nachrichten übernehmen nur, wer im
Chat schreiben darf. Welche Rolle welches Recht trägt, steht in
[Rechte im Einsatz](rechte-im-einsatz.md).

## Abläufe

### Eine Nachricht schreiben

1. Im Einsatz unter „Kommunikation“ den „Chat“ öffnen. Links stehen die Kanäle, rechts die
   Nachrichten des gewählten Kanals, ganz unten das Eingabefeld.
2. Links den Kanal wählen. Beim Öffnen ist der oberste Kanal mit ungelesenen Nachrichten
   gewählt, ohne Ungelesenes „Allgemein“.
3. In „Nachricht…“ den Text schreiben; Umschalt+Enter beginnt eine neue Zeile, die auch im
   Verlauf erhalten bleibt. Eine Datei hängt „Anhang“ an.
4. Mit Enter oder „Senden“ abschicken. Auf Touch-Geräten beginnt Enter eine neue Zeile; dort
   schickt nur „Senden“ ab.

   ![Chat mit der Kanalliste „Allgemein“ und „Abschnitt Nord“ (eine ungelesene Nachricht), dem Verlauf in „Allgemein“ und dem Eingabefeld mit „Senden“ und „Anhang“](../bilder/chat/chat.png)

### Jemanden erwähnen

1. In „Nachricht…“ „@“ tippen. Eine Auswahl zeigt die besetzten Funktionen, etwa „S4 –
   Versorgung“, und die Mitglieder des Einsatzes; weitere Buchstaben grenzen sie ein.
2. Den Eintrag anklicken oder mit Enter übernehmen. Im Text steht dann etwa „@S4“.
3. Die Nachricht wie gewohnt mit Enter oder „Senden“ abschicken.

### Einen Kanal anlegen

Für Einsatzverwaltung und Führungspersonal:

1. Über der Kanalliste „Kanal anlegen“ wählen. Auf schmalen Bildschirmen steht dafür „+ Kanal“
   neben der Kanalleiste. Gibt es noch keinen Kanal, steht „Noch keine Kanäle“ mit „Ersten Kanal
   anlegen“, das dasselbe öffnet.
2. Im Dialog „Neuer Kanal“ den „Name“ eingeben, etwa „Abschnitt Nord“, und bei Bedarf eine
   „Beschreibung (optional)“.
3. „Anlegen“ wählen. Der Kanal erscheint in der Liste.

### Eine Nachricht ins ETB übernehmen

Für Einsatzverwaltung und Führungspersonal:

1. Rechts an der Nachricht das Aktionsmenü öffnen und „Zu ETB“ wählen.
2. Im Dialog „Zu ETB heraufstufen“ den „ETB-Typ“ wählen: „Meldung“ (vorgewählt), „Anordnung“,
   „Lage“ oder „Entscheidung“.
3. Den „Text“ prüfen. Er ist mit der Nachricht vorbelegt und lässt sich für das Tagebuch
   umformulieren.

   ![Dialog „Zu ETB heraufstufen“ mit ETB-Typ „Meldung“ und dem aus der Nachricht übernommenen Text](../bilder/chat/zu-etb-heraufstufen.png)

4. Bei „Meldung“ und „Lage“ steht „Auch in den Meldungseingang“, vorgewählt. Soll die Nachricht
   nur ins Tagebuch, das Häkchen abwählen.
5. Trägt die Nachricht Anhänge, unter „Anhänge übernehmen“ die wählen, die ins ETB sollen.
6. „Heraufstufen“ wählen. Die Nachricht trägt danach „heraufgestuft zu ETB“.

### Eine Nachricht als Auftrag übernehmen

Für Einsatzverwaltung und Führungspersonal:

1. Im Aktionsmenü der Nachricht „Zu Auftrag“ wählen.
2. Im Dialog „Zu Auftrag heraufstufen“ steht die Nachricht als Zitat über dem Auftragsformular;
   der Auftragstext ist mit ihr vorbelegt. Das Formular wie bei jedem neuen Auftrag ausfüllen und
   anlegen.

Die Nachricht trägt danach „heraufgestuft zu Auftrag“.

### Einen Bezug setzen

Ein Bezug verknüpft eine Nachricht mit einem Objekt des Einsatzes, etwa einer UHS oder einer
Person. Für Einsatzverwaltung und Führungspersonal:

1. Im Aktionsmenü der Nachricht „Bezug“ wählen.
2. Im Dialog „Bezug setzen“ den „Typ“ wählen: Schaden, UHS, Person, Lagebericht, Meldung oder
   Auftrag.
3. Unter „Objekt“ das Objekt wählen und „Speichern“ wählen.

Der Bezug steht als Marke in der Kopfzeile der Nachricht; ein Klick darauf zeigt eine Kurzinfo
zum Objekt, das Kreuz an der Marke entfernt ihn. Ein vorhandener Bezug lässt sich über „Bezug
ändern“ ersetzen.

### Eine eigene Nachricht bearbeiten oder löschen

1. Im Aktionsmenü der eigenen Nachricht „Bearbeiten“ wählen, im Dialog „Nachricht bearbeiten“
   den Text ändern und „Speichern“ wählen. Die Nachricht trägt danach „bearbeitet“.
2. Zum Löschen „Löschen“ wählen und die Frage „Nachricht wirklich löschen?“ mit „Ja, löschen“
   bestätigen. Im Verlauf steht danach „Nachricht gelöscht“.

## Hintergrund

### Wer was darf

- **Lesen** kann jedes Mitglied des Einsatzes, auch als Beobachter. Fehlt das Erfassungsrecht,
  steht statt des Eingabefelds „Nur Ansicht“ mit dem Grund „ohne Erfassungsrecht in Chat“.
- **Nachrichten schreiben**, bearbeiten und löschen braucht das Erfassungsrecht im Chat; die
  mitgelieferten Rollen Einsatzverwaltung, Führungspersonal und Mitarbeit tragen es. **Kanäle
  anlegen, Bezüge setzen und Übernehmen** (auch Heraufstufen) braucht das Schreibrecht im Chat;
  die mitgelieferte Mitarbeit trägt es nicht. Nach dem Abschluss des Einsatzes ist der Chat nur
  noch lesbar („Einsatz abgeschlossen“).
- **Bearbeiten und Löschen** kann nur, wer die Nachricht geschrieben hat, auch in der Mitarbeit.
  Nachrichten anderer zeigen im Aktionsmenü diese beiden Punkte nicht.
- **„Zu ETB“** braucht zusätzlich die Freigabe des Moduls ETB, **„Zu Auftrag“** die des Moduls
  Aufträge. Fehlt sie, steht der Punkt mit „Keine Berechtigung“ gesperrt im Menü.
- **Ein Bezug** braucht die Freigabe des Moduls, dem das Objekt gehört, etwa Personen für eine
  Person oder Schäden für einen Schaden. Fehlt sie, lehnt der Server den Bezug ab, ob es das
  Objekt gibt oder nicht.
- **Anhänge des Chats** öffnet und löscht nur, wer den Chat sehen darf. Ist er jemandem
  ausgeblendet oder per Rolle gesperrt, sind ihm auch die Dateien darin gesperrt.

### Übernehmen ins ETB und in Aufträge

- Jede Nachricht lässt sich **einmal** ins ETB und **einmal** als Auftrag übernehmen; danach
  fehlt der jeweilige Punkt im Menü.
- Der ETB-Eintrag trägt als Zeitpunkt den der Nachricht, nicht den des Übernehmens.
- Ein ETB-Eintrag ist unveränderlich. Übernommene Anhänge sind eine Kopie im ETB; höchstens so
  viele, wie ein ETB-Eintrag tragen darf, sind vorgewählt.
- Ein Auftrag aus dem Chat legt wie jeder Auftrag seine Anordnung im ETB an.
- Mit „Auch in den Meldungseingang“ legt eine „Meldung“ oder „Lage“ aus dem Chat zugleich die
  Meldung an, als Art „Sonstige“ beziehungsweise „Lagemeldung“. Absender ist, wer die Nachricht
  geschrieben hat, Zeitpunkt der der Nachricht. Sie steht im Meldungseingang wie jede erfasste
  Meldung, eine Lagemeldung auch unter Lagemeldungen, und bekommt keinen zweiten ETB-Eintrag
  (Kapitel [Meldungen](meldungen.md)). Das braucht die Freigabe des Moduls Meldungen; ohne sie
  steht im Dialog „Nur ins ETB: Modul Meldungen gesperrt“.

### Kanäle und Ungelesenes

- Jeder Einsatz hat den Kanal **„Allgemein“**; weitere Kanäle legen Einsatzverwaltung und
  Führungspersonal an.
- Kanäle mit ungelesenen Nachrichten stehen oben und tragen ihre Zahl; danach ordnet die jüngste
  Nachricht. Wer einen Kanal öffnet, hat ihn gelesen. Gelesen wird je Person, nicht je Gerät. Wer
  weit zurückgeblättert hat, liest erst, wenn er wieder bei den neuesten Nachrichten ankommt.
- Die Summe der ungelesenen Nachrichten steht als Zähler am Modul „Chat“.
- Neue Nachrichten erscheinen ohne Neuladen. Wer gerade weiter oben liest, bleibt dort; unten
  erscheint „1 neue Nachricht“ oder „n neue Nachrichten“ und führt ans Ende.
- Lange Verläufe lädt „Ältere laden“ am oberen Ende nach. Der Chat hält dabei höchstens 500
  Nachrichten; wer weiter zurückblättert, verliert unten die neuesten aus der Ansicht. Dann steht
  über der Eingabe „Neuere laden“ und führt Stück für Stück zurück nach unten. Wer in dieser Lage
  eine Nachricht schickt, springt direkt ans Ende zu seiner Nachricht.

### Erwähnungen

- Eine erwähnte Person bekommt den Hinweis „Erwähnt im Chat“; er führt in den Kanal der
  Nachricht. Eine erwähnte Funktion erreicht jede Person, die sie in ihrer Mitgliedschaft trägt
  und im Einsatz schreiben darf, also nicht Mitarbeit und Beobachter; EL erreicht zuerst den
  Einsatzleiter der Führungsstelle, wenn er mit einem Konto verknüpft ist und schreiben darf.
  Trägt niemand die Funktion, erreicht der Hinweis niemanden.
- Den Hinweis bekommt nur, wer den Chat sehen darf. Wer sich selbst oder die eigene Funktion
  erwähnt, bekommt nichts.
- Eine Nachricht ohne Erwähnung bleibt still: sie zählt nur am Modul „Chat“. Erwähnt ist nur,
  wer aus der Auswahl übernommen wurde und beim Senden noch im Text steht; ein von Hand
  getipptes „@S4“ erwähnt niemanden.
- Bearbeiten benachrichtigt nicht, auch wenn danach ein neuer Name im Text steht.
- Vorgeschlagen werden die Funktionen EL und S1 bis S6 (S7, wenn die Organisation sie führt),
  soweit jemand sie trägt, und die übrigen Mitglieder des Einsatzes. Höchstens 20 Erwähnungen gehen mit einer Nachricht; darüber sperrt
  „Senden“, und unter dem Feld steht „zu viele“.

### Länge, Anhänge, ohne Netz

- Eine Nachricht darf so lang sein wie ein ETB-Eintrag (20 000 Zeichen); darüber sperrt „Senden“,
  und der Zähler unter dem Feld nennt die Überlänge.
- Eine Nachricht trägt höchstens so viele Anhänge wie ein ETB-Eintrag (10), damit sie sich ganz
  übernehmen lässt. Darüber sperrt „Senden“, unter dem Feld steht „Anhänge · zu viele“, und die
  gewählten Dateien bleiben stehen.
- Ein Kanalname hat höchstens 100 Zeichen, eine Beschreibung höchstens 2 000. Der Name lässt
  sich nicht länger tippen; eine zu lange Beschreibung zeigt ihren Zähler und verhindert
  „Anlegen“.
- Gelöschte Nachrichten bleiben als „Nachricht gelöscht“ im Verlauf stehen, ohne Inhalt.
- Ohne Netz wartet das Senden, der Text bleibt im Feld. Kommt die Verbindung zurück, während die
  Seite offen ist, geht die Nachricht hinaus. Der Chat gehört nicht zu dem, was die App ohne Netz
  vormerkt (siehe [Arbeiten ohne Netz](ohne-netz.md)): Ein Neuladen ohne Netz verwirft die noch
  nicht gesendete Nachricht.
