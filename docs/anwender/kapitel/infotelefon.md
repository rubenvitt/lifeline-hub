---
titel: Informationstelefon
gruppen: [fuehrung]
reihenfolge: 540
quellen: [frontend/src/pages/InfotelefonPage.tsx, frontend/src/components/useFunkprotokollLauf.ts, frontend/src/infotelefon/, frontend/src/einsatz/modulRegistry.ts, frontend/src/einsatz/useModulFreigabe.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/einsatz/AltpfadWeiterleitung.tsx, frontend/src/api/queryKeys.ts, frontend/src/command-palette/, src/routes/infotelefon.rs, crates/lifeline-fachmodule/src/infotelefon/, crates/lifeline-fachmodule/src/einsatz/modul.rs, crates/lifeline-fachmodule/src/einsatz/schwaerzung_registry.rs, migrations/0302_infotelefon_modul.sql, migrations/0468_infotelefon_anruf_fassung.sql, frontend/src/api/client.ts, frontend/src/offline/schreiben.ts, frontend/src/offline/useOfflineSync.ts, crates/lifeline-fachmodule/src/instanz/spiegel/antrag.rs, frontend/src/components/SeitenAnfang.tsx]
---

## Überblick

Das **Informationstelefon** ist ein eigenes Modul in der Kategorie „Kommunikation“. Es
protokolliert Anrufe aus der Bevölkerung und hält offene Rückrufe nach. Lesen können alle
Mitglieder des Einsatzes, erfassen dürfen Einsatzverwaltung und Führungspersonal.

## Abläufe

### Einen Anruf am Informationstelefon erfassen

1. In der Sprungpalette „Anruf erfassen“ wählen: das Informationstelefon öffnet sich, der Cursor
   steht im „Anliegen“. Ohne Palette: in der Modulliste unter „Kommunikation“ „Informationstelefon“
   wählen. Ist noch kein Anruf erfasst, steht dort „Noch keine Anrufe“; „Ersten Anruf erfassen“
   setzt den Cursor ins „Anliegen“.
2. In der Leiste unten das „Anliegen“ wählen und eine „Notiz zum Anruf“ eintragen.

   ![Informationstelefon mit Kennzahlen, Aufgliederung nach Anliegen, Anrufprotokoll und Erfassungsleiste](../bilder/infotelefon/infotelefon.png)

3. Muss zurückgerufen werden, „Rückruf nötig“ anhaken und die „Rückrufnummer“ eintragen. Unter
   „Anrufer und Uhrzeit“ stehen „Name“, „Rückrufnummer“ und „Uhrzeit“ (leer gilt jetzt).
4. „Erfassen“ wählen oder Enter drücken.

### Einen Rückruf erledigen

1. Im Informationstelefon mit „offene Rückrufe“ nur die offenen zeigen. Dorthin führt auch die
   Kennzahl „offene Rückrufe“, sobald sie einen zählt.
2. Beim Anruf die Statusanzeige „Rückruf offen“ auf „erledigt“ setzen.

### Einen Anruf berichtigen

1. Am Anruf im Anrufprotokoll ⋮ und „Bearbeiten“ wählen (oder Rechtsklick auf den Anruf).
2. Im Dialog „Anruf bearbeiten“ „Anliegen“, „Notiz zum Anruf“, „Name“, „Rückrufnummer“ oder
   „Uhrzeit“ ändern.

   ![Dialog „Anruf bearbeiten“ mit den Angaben des Anrufs](../bilder/infotelefon/anruf-bearbeiten.png)

3. „Speichern“ wählen. Der Anruf trägt danach die Marke „bearbeitet“.

### Frühere Fassungen eines Anrufs ansehen

1. Am Anruf die Marke „bearbeitet“ wählen.
2. „Frühere Fassungen“ zeigt je Änderung Zeitpunkt und Person, darunter die geänderten Angaben mit
   ihrem Wert davor.

   ![Frühere Fassungen eines bearbeiteten Anrufs](../bilder/infotelefon/fruehere-fassungen.png)

## Hintergrund

### Wer was darf

Anrufe erfassen, bearbeiten und Rückrufe erledigen Einsatzverwaltung und Führungspersonal,
solange der Einsatz läuft. Bearbeiten lässt sich jeder Anruf, nicht nur der selbst erfasste. Einzelheiten stehen in [Rechte im Einsatz](rechte-im-einsatz.md). Das Informationstelefon
folgt allein der Freigabe des eigenen Moduls „Informationstelefon“: Wer es ausblendet oder auf eine
Rolle beschränkt, tut das unter „Module“ in den Einstellungen des Einsatzes. Neue Anrufe anderer
Plätze erreichen nur, wer das Informationstelefon öffnen darf.

Lesezeichen auf frühere Adressen führen weiter zum Informationstelefon, auch mit einem Link auf
einen einzelnen Anruf.

### Einsatztagebuch

Anrufe schreiben nichts ins Einsatztagebuch; das Anrufprotokoll ist selbst der Nachweis.

### Frühere Fassungen

Wer einen Anruf bearbeitet, ersetzt nichts still: Die vorherige Fassung bleibt erhalten und steht
unter der Marke „bearbeitet“. Lesen können sie alle, die das Informationstelefon lesen.

Den Status ändert der Dialog nicht, das bleibt bei der Statusanzeige. Solange ein Rückruf offen
ist, braucht der Anruf seine „Rückrufnummer“. Hat jemand anderes den Anruf inzwischen gespeichert,
steht im Dialog „Inzwischen von … geändert“; „Neuen Stand übernehmen“ lädt die neue Fassung, erst
danach lässt sich speichern. Bei der Schwärzung fallen auch die Angaben der früheren Fassungen.

### Viele Anrufe

Das Anrufprotokoll liest sich wie das Einsatztagebuch: der älteste geladene Anruf steht oben, der
jüngste unten direkt über der Erfassung, und die Seite öffnet am Ende. Geladen sind zuerst die
jüngsten 100 Anrufe; „Ältere laden“ über der Liste holt die nächsten. Die Liste hält höchstens
500 Anrufe: wer weiter zurückblättert, verliert unten die jüngsten aus der Ansicht, und unter der
Liste steht „Neuere laden“, das Stück für Stück zurück nach unten führt. Wer in dieser Lage einen
Anruf erfasst, springt direkt ans Ende zu seinem Anruf. Die Zahlen „Anrufe“ und
„offene Rückrufe“ und die Aufgliederung „Nach Anliegen“ zählen immer alle Anrufe des Einsatzes,
auch die noch nicht geladenen. Ein Link auf einen älteren Anruf zeigt ihn hervorgehoben am Anfang
der Liste. Neue Anrufe anderer Plätze erscheinen am Ende unten; wer hochgerollt hat, sieht dort
„1 neuer Anruf“ mit „anzeigen“. Was „Ältere laden“ oder „Neuere laden“ holt, steht dagegen sofort
da, auch neue Anrufe anderer Plätze: das hat man selbst angefordert.

### Personenbezug

Anrufer, Rückrufnummer und Notizen sind personenbezogen. Die App schwärzt sie, wenn die
Aufbewahrungsfrist des Einsatzes abläuft.

### Anliegen

Zur Wahl stehen „Vermisstensuche“, „Auskunft zur Lage“, „Hinweis zur Lage“, „Hilfeangebot“,
„Beschwerde“, „Presseanfrage“ und „Sonstiges“, in dieser Reihenfolge. Die Aufgliederung „Nach
Anliegen“ zählt die Anrufe je Anliegen. Eine „Presseanfrage“ bleibt ein Anliegen am
Informationstelefon, auch ohne Modul Presse.

### Vermisstensuche

Ein Anruf mit dem Anliegen „Vermisstensuche“ trägt im Protokoll den Verweis „Vermisste ›“, wenn
das Modul Betroffene freigegeben ist. Er führt zur Liste der Vermissten; der Anruf selbst legt dort
niemanden an. Die Meldung legt man dort mit „Vermisst melden“ oder in der Kurzeingabe mit „>verm“
an, etwa „Kowalski, Anna w 34 >verm“ ([Betroffene](betroffene.md)).

### Ohne Netz

Ohne Verbindung lässt sich ein Anruf weiter erfassen (siehe [Arbeiten ohne Netz](ohne-netz.md)).
„Erfassen“ leert die Leiste, meldet „Offline vorgemerkt: Anruf (…)“ mit dem Anliegen und zählt
den Anruf als „nicht gesendet“. Er steht unter „Nicht gesendet“ über dem Protokoll, mit Anliegen
und Notiz, aber noch nicht im Protokoll und nicht in den Zahlen. Als Uhrzeit gilt der Moment des
Erfassens oder die unter „Anrufer und Uhrzeit“ eingetragene, nicht der Moment des Sendens. Kommt
das Netz zurück, geht der Anruf von selbst hinaus, erscheint im Protokoll und zählt nicht mehr
als „nicht gesendet“. Lehnt der Server
ihn ab, etwa weil der Einsatz inzwischen abgeschlossen ist, steht er mit Grund unter „abgelehnt –
prüfen“; die Karte heißt „Abgelehnter Anruf: …“ mit dem Anliegen.

Name und Rückrufnummer des Anrufers liegen bis zum Senden in der Warteschlange des Geräts. Das
Protokoll selbst bleibt ohne Netz nicht auf dem Gerät: nach einem Neuladen ohne Netz steht dort
„Anrufe konnten nicht geladen werden“, die Zahlen „Anrufe“ und „offene Rückrufe“ zeigen den
letzten Stand, und die Leiste zum Erfassen ist da. Einen Rückruf als erledigt setzen und einen
Anruf bearbeiten geht nur mit Netz.
