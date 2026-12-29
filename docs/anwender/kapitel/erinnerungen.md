---
titel: Erinnerungen
gruppen: [fuehrung]
reihenfolge: 510
quellen: [frontend/src/components/listenFenster.ts, frontend/src/components/ZumKopfKnopf.tsx, frontend/src/pages/ErinnerungenPage.tsx, frontend/src/erinnerung/ErinnerungFormular.tsx, frontend/src/erinnerung/ErinnerungAnlegen.tsx, frontend/src/erinnerung/ErinnerungenBlock.tsx, frontend/src/command-palette/befehle.ts, frontend/src/meldungen/MeldungKarte.tsx, frontend/src/auftraege/AuftragTeile.tsx, frontend/src/erinnerung/ErinnerungKarte.tsx, frontend/src/erinnerung/erinnerungZustand.ts, frontend/src/etb/WiedervorlageModal.tsx, frontend/src/kommunikation/gruppierung.ts, frontend/src/kommunikation/rueckgaengig.tsx, frontend/src/einsatz/AlarmZentrale.tsx, src/routes/erinnerung.rs, crates/lifeline-einsatz/src/erinnerung/repo.rs, crates/lifeline-fachmodule/src/erinnerung/scheduler.rs, crates/lifeline-einsatz/src/erinnerung/faelligkeit.rs, crates/lifeline-fachmodule/src/erinnerung/mod.rs, crates/lifeline-fuehrung/src/erinnerung/benachrichtigung.rs, frontend/src/alarm/erinnerungInhalt.ts, crates/lifeline-einsatz/src/benachrichtigung/aufloesung.rs, frontend/src/fuehrung/funktionsOptionenKern.ts, frontend/src/api/queryKeys.ts, frontend/src/api/client.ts, frontend/src/components/SeitenAnfang.tsx]
---

## Überblick

Erinnerungen halten Termine und Fristen im Einsatz fest: die nächste Lagemeldung, eine Ablösung,
eine Rückfrage bei der Leitstelle. Zur fälligen Zeit meldet sich die App. Eine Erinnerung kann
sich in einem festen Abstand wiederholen.

Neben den von Hand angelegten Erinnerungen entstehen automatische: aus Wiedervorlagen im
Einsatztagebuch, aus Sofortmeldungen, aus Fristen an Aufträgen und aus Ablösungen.

Lesen dürfen alle mit Zugang zum Einsatz. Anlegen und Abschließen dürfen Einsatzverwaltung und
Führungspersonal, solange der Einsatz läuft (siehe [Rechte im Einsatz](rechte-im-einsatz.md)).

## Abläufe

### Eine Erinnerung anlegen

Für Einsatzverwaltung und Führungspersonal:

1. Im Einsatz „Erinnerungen“ öffnen und „Erinnerung anlegen“ wählen. Gibt es noch keine, steht
   „Keine Erinnerungen“ mit „Erste Erinnerung anlegen“, das dasselbe öffnet.
2. Im Formular „Neue Erinnerung“ den „Titel / Anlass“ eintragen, bei Bedarf eine „Beschreibung
   (optional)“.

   ![Formular „Neue Erinnerung“ mit Titel, Beschreibung, Fälligkeit, Intervall 30 und leerem Empfängerfeld](../bilder/erinnerungen/erinnerung-anlegen.png)

3. Unter „Fällig“ den Zeitpunkt setzen; vorbelegt ist jetzt plus 30 Minuten. Liegt der Zeitpunkt
   morgen oder gestern, steht das am Feld. Eine unlesbare Eingabe bleibt stehen, und „Erfassen“
   legt erst an, wenn sie lesbar ist.
4. Für eine wiederkehrende Erinnerung unter „Intervall (Min, optional)“ den Abstand in Minuten
   eintragen, höchstens 10 080 (sieben Tage).
5. Bei Bedarf unter „Empfänger/Funktion (optional)“ eine Funktion wählen (zum Beispiel S2) oder
   einen Namen eintippen.
6. „Erfassen“ wählen.

„Speichern und nächste“ (Strg+Enter, am Mac ⌘+Enter) legt an und leert das Formular. Mit dem
Häkchen „Werte behalten“ bleiben Empfänger und Intervall stehen.

### Eine Erinnerung von jeder Seite aus anlegen

Für Einsatzverwaltung und Führungspersonal, auf jeder Seite des Einsatzes:

1. **Strg+Shift+E** drücken (am Mac **⌘⇧E**), auch mitten in einem Eingabefeld. Oder in der
   Sprungpalette „Erinnerung anlegen“ wählen, oder in den „Eingängen“ unter „Erinnerungen“
   „Erinnerung anlegen“.
2. Über der Seite öffnet sich „Neue Erinnerung“ mit denselben Feldern wie oben. Die Seite
   darunter bleibt, wie sie war.
3. „Erfassen“ wählen. Der Hinweis „Erinnerung angelegt“ führt mit „Anzeigen“ zu ihr.

Steht der Fokus auf einer Meldung oder einem Auftrag, bezieht sich die Erinnerung darauf: Über
den Feldern steht „› Meldung #12“ mit dem Wortlaut, und der Titel ist mit „Meldung #12: …“
vorbelegt. „Bezug entfernen“ (✕) legt sie ohne Bezug an.

### Eine Erinnerung an einer Meldung oder einem Auftrag anlegen

1. An der Meldung oder am Auftrag „Erinnerung anlegen“ wählen, im ⋮ oder im Kontextmenü.
2. In „Neue Erinnerung“ Fälligkeit und Titel anpassen und „Erfassen“ wählen.

Die Erinnerung trägt den Verweis „› Meldung #…“ bzw. „› Auftrag #…“ und führt zurück. Der
Eintrag steht auch an erledigten Meldungen und abgenommenen Aufträgen und auch für jemanden, der
dort nur lesen darf: Es zählt das Recht in den Erinnerungen.

### Erinnerungen abarbeiten

1. In den Erinnerungen die Ansicht „Offen“ wählen. Die Erinnerungen stehen in den Gruppen
   „Fällig“, „Heute fällig“ und „Später“. Unter „Fällig“ steht, was sich schon gemeldet hat.

   ![Offene Erinnerungen in der Gruppe „Heute fällig“, eine davon mit „alle 60 Min“ und „für: S2“, weitere mit „automatisch“ aus der Ablösung, je mit „Erübrigt (zur Kenntnis)“ und „Erledigt (durchgeführt)“](../bilder/erinnerungen/erinnerungen-liste.png)

2. Ist die Sache getan, „Erledigt (durchgeführt)“ wählen.
3. Hat sie sich auf anderem Weg erledigt, „Erübrigt (zur Kenntnis)“ wählen.

Beide Knöpfe wirken mit einem Klick; ein Hinweis bietet sechs Sekunden lang „Rückgängig“. Die
Ansicht „Abgeschlossen“ zeigt, wann eine Erinnerung erledigt oder erübrigt wurde.

Unter „Abgeschlossen“ holt „Ältere laden“ die nächsten Einträge. Die Liste behält höchstens
500 Einträge; wer weiter zurückblättert, dem fallen die neuesten oben heraus. Dann führt
„Zu den neuesten springen“ über der Liste zurück zum Anfang.

Aus dem Überblick (Kapitel [Überblick](ueberblick.md)) springt ein Klick auf eine
Erinnerung direkt zu ihr: Die Seite zeigt sie in ihrer Ansicht, rollt zu ihr und hebt sie mit einer
Linie oben und unten hervor.

### Offene Erinnerungen in den Eingängen sehen

1. In der Kopfzeile „Eingänge“ wählen (auf dem Handy die Alarmzentrale,
   dann „Eingänge, … ungelesen“).
2. Unter „Erinnerungen“ stehen alle fälligen mit „fällig“ in Gelb, darunter die nächsten drei.
   Ein Titel führt zur Erinnerung, „Alle Erinnerungen →“ zur Seite.
3. An einer fälligen „Erledigt (durchgeführt)“ oder „Erübrigt (zur Kenntnis)“ wählen, wie auf
   der Seite mit „Rückgängig“.

Ist nichts offen, steht dort „Keine offenen Erinnerungen.“. Die Zahl an „Eingänge“ zählt
Erinnerungen nicht mit. Automatische Fristen, die ihre Meldung oder ihr Auftrag schon zeigt,
fehlen hier wie im Zähler.

### Auf eine fällige Erinnerung reagieren

1. Zur fälligen Zeit erscheint im Eingangsband der Hinweis „Erinnerung fällig“ mit dem Titel der
   Erinnerung, etwa „Erinnerung fällig: Pegel prüfen“, und ein dezenter Ton. Unter „Eingänge“
   steht er ebenso. Ist der Titel nicht rasch zu holen, steht nur „Erinnerung fällig“.
2. „Öffnen“ führt zu den Erinnerungen und hebt die fällige Karte hervor. Sie trägt „fällig“ in
   Gelb, wie im Überblick: Eine Erinnerung ist ein Wecker und wird nie „überfällig“.
3. Die Erinnerung wie oben erledigen oder erübrigen.

## Hintergrund

### Wiederkehrende Erinnerungen

Eine Erinnerung mit Intervall trägt an der Karte „alle … Min“. Ist sie fällig, meldet sie sich
und rückt auf den nächsten Termin vor; sie bleibt offen, bis jemand sie erledigt oder erübrigt.
Verpasste Termine, etwa weil der Server aus war, holt die App nicht einzeln nach, sondern springt
auf den nächsten Termin nach jetzt.

### Automatische Erinnerungen

Einige Erinnerungen legt die App selbst an; sie tragen „automatisch“ und einen Verweis auf ihren
Anlass, etwa „› Auftrag #…“ oder „› Meldung #…“ mit der laufenden Nummer im Einsatz, bei einer
Ablösung nur „› Ablösung“:

- „Sofortmeldung #… unbestätigt“ zu einer Sofortmeldung, bei einer anderen Meldung mit
  Bestätigungspflicht mit ihrer Art, etwa „Rückmeldung #… unbestätigt“ (Kapitel
  [Meldungen](meldungen.md)),
- „Auftrag #… Quittierfrist“ zu einem Auftrag mit Frist (Kapitel
  [Aufträge und Befehle](auftraege-befehle.md)),
- Hinweise zu fälligen Ablösungen und zur noch fehlenden Planung einer ablösenden Einheit
  ([Ablösung](abloesung.md)).

Sie schließen sich selbst, wenn ihr Anlass erledigt ist, etwa wenn die Sofortmeldung bestätigt
ist oder alle Empfänger den Auftrag quittiert haben.

Im Modul Erinnerungen stehen alle automatischen Erinnerungen. Im [Überblick](ueberblick.md) und in
der Zahl „Erinnerungen“ fehlen die von Meldungen, Aufträgen und Ablösungen: Sie stehen und zählen an
ihrem Anlass, etwa als „Bestätigung überfällig“ an der Meldung. So erscheint dieselbe Frist nicht
doppelt. Der Hinweis auf eine fehlende ablösende Einheit bleibt eine Erinnerung, ebenso eine
Erinnerung, die jemand selbst zu einer Meldung oder einem Auftrag angelegt hat. Ist das Modul des
Anlasses für eine Person nicht freigegeben oder ausgeblendet, zählt die automatische Erinnerung für
sie weiter als Erinnerung. Dasselbe gilt, sobald der Anlass nicht mehr offen ist, die Frist aber
noch: etwa ein vollzogener Auftrag, dessen Quittung fehlt, oder eine erledigte, aber unbestätigte
Meldung.

Die automatischen Erinnerungen melden sich nicht als „Erinnerung fällig“, sondern mit dem Hinweis
ihres Anlasses: „Bestätigung ausstehend“, „Auftrag überfällig“, „Keine ablösende Einheit
geplant“, „Ablösung steht an“ oder „Ablösung fällig“. Wer ihn bekommt, steht im Kapitel des
Anlasses.

Der Eintrag „Erinnerungen fällig“ der Zeile „Handlungsbedarf“ öffnet die Erinnerungen auf genau diese
eingegrenzt: über der Liste steht „Gefiltert“ mit „fällig“, eine einzige Karte ist hervorgehoben.
Die automatischen Erinnerungen, die an ihrem Anlass zählen, fehlen dort wie in der Zahl.
Eine dort angelegte Erinnerung, die noch nicht fällig ist, hebt die Eingrenzung auf.
„Filter zurücksetzen“ und der Wechsel auf „Abgeschlossen“ zeigen wieder alle.

### Wer den Hinweis bekommt

„Erinnerung fällig“ geht an die Personen, die im Einsatz die unter „Empfänger/Funktion (optional)“
gewählte Funktion besetzen und schreiben dürfen (Einsatzverwaltung, Führungspersonal); für EL zuerst
an den Einsatzleiter der Führungsstelle (siehe [Rechte im Einsatz](rechte-im-einsatz.md)).
Besetzt niemand die Funktion, wenn die Erinnerung fällig wird, bekommt den Hinweis, wer die
Erinnerung angelegt hat; darf diese Person im Einsatz nicht mehr schreiben, bekommt ihn die
Einsatzleitung (EL wie oben). Bei S1 bis S6 zeigt die Karte das vorher: hinter der Funktion steht
dann „nicht vergeben“ statt eines Namens. Ist dort keine
Funktion gewählt, sondern ein Name eingetippt oder nichts, bekommt den Hinweis nur, wer die Erinnerung
angelegt hat. Der Hinweis lässt sich unter „Benachrichtigungen“ abschalten (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)); die Erinnerung selbst bleibt in der
Liste.

Eine Wiedervorlage aus dem Einsatztagebuch ist eine gewöhnliche Erinnerung mit Verweis auf den
ETB-Eintrag (siehe [Einsatztagebuch](einsatztagebuch.md)).

### Ohne Netz

Die offenen Erinnerungen und ihre Zahlen hält die App für die Arbeit ohne Netz vor, die
abgeschlossenen nicht: nach einem Neuladen ohne Netz steht unter „Abgeschlossen“ „Erinnerungen
konnten nicht geladen werden“.

„Erledigt (durchgeführt)“ und „Erübrigt (zur Kenntnis)“ gehen auf einer offenen Seite auch ohne
Netz: der Abschluss wird vorgemerkt und gesendet, sobald wieder Netz da ist, mit dem Zeitpunkt
des Klicks. Bis dahin bleibt die Karte unter „Offen“ und trägt „Erledigt vorgemerkt“ bzw.
„Erübrigt vorgemerkt“; ihre Knöpfe sind gesperrt, und „Rückgängig“ gibt es erst nach dem Senden.
Hat inzwischen jemand die Erinnerung genauso abgeschlossen, gilt das Vorgemerkte als erledigt.
Wurde sie anders abgeschlossen oder nach dem Klick wieder geöffnet, lehnt der Server das
Vorgemerkte mit Grund ab; es steht dann unter „Nicht gesendet“ im Kopf der App.

„Erfassen“ braucht Netz. Ohne Verbindung nennt das Formular „Keine Verbindung — die Aktion wurde
NICHT abgeschickt“, und die Eingaben bleiben stehen. Reißt die Verbindung erst nach dem Absenden
ab, steht dort „Erinnerung: Ausgang unklar“ mit „Keine Antwort — ob die Aktion angekommen ist,
ist unklar“: Die Erinnerung kann dann schon angelegt sein. Fällig wird eine Erinnerung auf dem Server,
auch wenn ein Gerät kein Netz hat; auf der Seite steht sie zur Zeit auch ohne Netz unter „Fällig“.
Ihr Hinweis steht danach unter „Eingänge“ (siehe
[Arbeiten ohne Netz](ohne-netz.md)).
