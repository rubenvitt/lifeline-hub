---
titel: Personal
gruppen: [fuehrung]
reihenfolge: 220
quellen: [frontend/src/components/anlegenInAuswahl.tsx, frontend/src/kraefte/personen/PersonenAnsicht.tsx, frontend/src/kraefte/tafel/Fragezeile.tsx, frontend/src/kraefte/tafel/fragen.ts, frontend/src/kraefte/tafel/useFrageAdresse.ts, frontend/src/kraefte/personen/personenGruppen.ts, frontend/src/components/Datensicht.tsx, frontend/src/components/listenGedaechtnis.ts, frontend/src/pages/EinsatzkraftPage.tsx, frontend/src/kraefte/EinheitAngabe.tsx, frontend/src/kraefte/FahrzeugAngabe.tsx, frontend/src/kraefte/PositionAngabe.tsx, frontend/src/kraefte/einteilungKern.ts, frontend/src/kraefte/useEinteilungSchreiben.ts, frontend/src/kraefte/EinsatzfunktionZelle.tsx, frontend/src/kraefte/einsatzfunktionKern.ts, frontend/src/pages/lagekarte/leistenDaten.ts, frontend/src/pages/lagekarte/marker.ts, frontend/src/geraet/BestaetigtVonFeld.tsx, frontend/src/kraefte/PersonalDisponierenModal.tsx, frontend/src/kraefte/SammelGruende.tsx, frontend/src/kraefte/EntlassenBlock.tsx, frontend/src/kraefte/AdhocPersonModal.tsx, frontend/src/kraefte/statusAchse.ts, frontend/src/kraefte/KraftZeitachse.tsx, frontend/src/kraefte/DauerMitEinstufung.tsx, frontend/src/components/Erfassung.tsx, frontend/src/einsatz/schreibrecht.ts, src/routes/einsatz_personal.rs, src/routes/zeitachse.rs, src/routes/einsatz_einheit.rs, crates/lifeline-fachmodule/src/personal/repo.rs, crates/lifeline-fachmodule/src/personal/disposition_repo.rs, crates/lifeline-fachmodule/src/personal/ruecknahme.rs, frontend/src/kraefte/ruecknahmeSatz.ts, crates/lifeline-fachmodule/src/kraefte_disposition.rs, crates/lifeline-fachmodule/src/entlassung.rs, crates/lifeline-fachmodule/src/auth/bootstrap.rs, frontend/src/components/useFeldKonflikt.tsx, frontend/src/components/BemerkungZelle.tsx, frontend/src/components/useBemerkungMitAltwert.ts, frontend/src/kraefte/useStatusQuittung.ts, crates/lifeline-fachmodule/src/status_ruecknahme.rs, frontend/src/components/SeitenAnfang.tsx, frontend/src/kraefte/useAnfangsWege.ts]
---

## Überblick

Das Modul **Personal** führt alle Einsatzkräfte, die im Einsatz disponiert sind: Personen aus dem
Personalstamm der Organisation und Ad-hoc-Kräfte, die nur in diesem Einsatz vorkommen. Ihre Liste
ist die Ansicht „Personen“ der Seite „Kräfte“; eine eigene Seite hat es nicht. Sie ist nach Einheit gruppiert und zeigt
je Person Qualifikation, Einsatzfunktion, Fahrzeug, Status und wie lange sie im Einsatz steht.
Jede Person hat eine eigene Ansicht mit allen Angaben, ihrer Zeitachse und dem Weg aus dem
Einsatz.

Die Führung liest hier, wer wo eingeteilt ist, wer verfügbar oder gebunden ist und wer wie lange
im Einsatz steht. Disponieren, einteilen, Status setzen und entlassen dürfen Einsatzverwaltung und
Führungspersonal.

## Abläufe

### Das erste Personal in den Einsatz bringen

1. Unter „Kräfte & Mittel“ „Kräfte“ öffnen und im Kopf „Personen“ wählen. Solange noch keine
   Kraft im Einsatz ist, steht statt der Liste „Noch kein Personal im Einsatz“ mit den Wegen, auf
   denen es hineinkommt, je mit der Zahl dessen, was dafür bereitsteht.
2. Einen Weg wählen:
   - **„Aus dem Stamm disponieren“** mit der Zahl der verfügbaren Kräfte im Personalstamm öffnet
     „Personal disponieren“ (Ablauf „Personal aus dem Stamm disponieren“).
   - **„Einheit aus Vorlage bilden“** steht, wenn es Einheiten-Vorlagen mit Personal gibt, und
     öffnet „Einheit bilden“. Die Vorlage bringt ihr Personal mit.
   - **„Ad-hoc erfassen“** öffnet „Ad-hoc-Person disponieren“.
3. Sind Nachforderungen zugesagt oder unterwegs, steht darunter ihre Zahl. „Eintreffen buchen“
   führt zu den Nachforderungen. Ohne Schreibrecht stehen die Wege gesperrt, der Grund darunter.

### Die Personalliste lesen

1. Unter „Kräfte & Mittel“ „Kräfte“ öffnen und im Kopf „Personen“ wählen; „Tafel“ und
   „Verlauf“ führen zurück. Im Kopf steht neben dem Titel die Stärke mit der Verteilung der
   Fahrzeuge. Ein alter Link oder Lesezeichen auf „Personal“ führt ebenfalls hierher.
2. Die Liste ist nach Einheit gruppiert. Zuerst steht „nicht eingeteilt“, danach die Einheiten in
   der Folge der Tafel; eine unterstellte Einheit trägt ihren Pfad, etwa „Zug 1 › Staffel A“.
   Unter „Gruppieren“ stattdessen „Abschnitt“ (zuerst „ohne Abschnitt“, dann die Abschnitte in
   ihrer Folge) oder „keine“ wählen. Über der Tabelle steht je Gruppe die Zahl der Personen, etwa
   „1 nicht eingeteilt · 4 Rettungsstaffel“; auf dem Handy trägt jede Gruppe einen Kopf über ihren
   Karten. In „Name, Qualifikation, Einheit“ suchen, oder im Kopf der Spalten „Qualifikation“,
   „Status“, „Position“, „Träger“ und „Abschnitt“ filtern: das Trichterzeichen öffnet die Werte
   zum Ankreuzen, „OK“ übernimmt sie. Ein Klick auf einen Spaltenkopf sortiert innerhalb der
   Gruppen nach dieser Spalte, ein zweiter kehrt die Folge um. Ist die Liste eingeschränkt, steht
   darüber „Gefiltert“ mit der Zahl der Treffer und je Wert ein Knopf, etwa „Position:
   Mannschaft“, der genau diesen Filter entfernt; „Filter zurücksetzen“ leert Suche und Filter.
   Auf dem Handy stehen Filter und „Sortieren“ als Auswahlfelder über der Liste; „Ad-hoc-Person“
   steht dort im Menü „Weitere Aktionen zu den Personen“.

   ![Personalliste mit der Gruppenzeile „1 nicht eingeteilt · 2 Sanitätszug Musterstadt · 4 Sanitätszug Musterstadt › Rettungsstaffel …“; je Person Name, Funktion, Einheit, Fahrzeug, Position als Kürzel, Status und Einsatzdauer, zuerst die nicht eingeteilte Ad-hoc-Kraft Tim Neu](../bilder/personal/personal.png)

3. Über der Liste stehen dieselben sechs Fragen wie auf der Tafel, je mit Zahl, etwa „Wer ist
   frei“ oder „Ohne Rückmeldung“ (Kapitel [Kräfte](meldebild.md)). Eine Frage anklicken: die Liste
   zeigt nur noch die Personen, die sie trifft, und darüber steht „Gefiltert“ mit der Zahl und der
   Frage. Fragen nach Einheiten („Wer ist frei“, „Ohne Rückmeldung“, „Ablösung fällig“) treffen
   alle Personen dieser Einheiten, „Wer ist frei“ dazu die einsatzbereiten Personen ohne Einheit;
   „Ausfall“ trifft nur ausgefallene Personen, „Erwartet“ niemanden, weil die erwarteten Kräfte
   noch nicht disponiert sind. Dieselbe Frage noch einmal oder „Filter zurücksetzen“ hebt die Wahl
   auf. Die Frage steht in der Adresse und bleibt beim Wechsel zu „Tafel“ oder „Verlauf“ gewählt.
4. Unter „Spalten“ die ausgeblendeten Spalten „Einheit“, „Abschnitt“, „Position“, „Träger“,
   „Ruhe“ und „Bemerkung“ einblenden; Einheit und Position sind dann in der Zeile änderbar wie
   bisher. Auf schmaleren Bildschirmen stehen „Einsatzfunktion“ und „Qualifikation“ ebenfalls
   unter „Spalten“. Gefiltert wird nur nach Spalten, die in der Liste stehen. Der Abschnitt ist
   der der Einheit, sonst der ihrer nächsten Über-Einheit mit Abschnitt.
5. „Drucken / als PDF“ unter „Weitere Aktionen zu den Personen“ druckt die Liste, wie sie steht,
   mit Druckkopf (Einsatz, Stand, Umfang); bei gewählter Frage nennt der Umfang sie, etwa „2 von
   12 Kräften · Wer ist frei“.
6. Ohne Freigabe des Moduls Personal steht statt der Liste „Modul Personal gesperrt“.

### Personal aus dem Stamm disponieren

Für Einsatzverwaltung und Führungspersonal, für eine Person oder eine ganze Gruppe:

1. „Personal disponieren“ wählen.
2. Unter „Personen“ eine oder mehrere Personen aus dem Personalstamm wählen. Die Suche findet
   Name, Personalnummer, Träger und Qualifikation.
3. Bei Bedarf unter „In Einheit“ die Einheit und unter „Auf Fahrzeug“ das Fahrzeug wählen. Mit
   gewählter Einheit stehen nur ihre Fahrzeuge zur Wahl.

   ![Dialog „Personal disponieren“ mit zwei gewählten Personen, der Einheit „Rettungsstaffel“, dem Fahrzeug „Musterstadt 83-1 (RTW)“ und den Knöpfen „Speichern und nächste“ und „Disponieren“](../bilder/personal/personal-disponieren.png)

4. „Disponieren“ wählen. Für die nächste Gruppe „Speichern und nächste“ (Strg + Enter) wählen; mit
   „Werte behalten“ bleibt die Einheit stehen, das Fahrzeug nicht.
5. Lässt sich eine Person nicht disponieren, nimmt die App keine der gewählten auf. Unter der
   Auswahl steht je Person der Grund, etwa „außer Dienst“ oder „schon disponiert“. „Abgelehnte
   abwählen“ nimmt diese Personen aus der Auswahl, danach erneut „Disponieren“ wählen.

### Eine Ad-hoc-Person disponieren

Für Einsatzverwaltung und Führungspersonal, wenn eine Kraft nicht im Personalstamm steht:

1. „Ad-hoc-Person“ wählen.
2. „Name“ eingeben, bei Bedarf „Qualifikation“, „Trägerorganisation“ und „Stärke-Position“.

   ![Dialog „Ad-hoc-Person disponieren“ mit Name, Qualifikation, Trägerorganisation, Stärke-Position und den Knöpfen „Speichern und nächste“ und „Disponieren“](../bilder/personal/adhoc-person.png)

3. „Disponieren“ wählen. Für eine ganze Gruppe „Speichern und nächste“ (Strg + Enter) wählen; mit
   „Werte behalten“ bleiben Trägerorganisation und Stärke-Position für die nächste Person stehen.

Ad-hoc-Kräfte tragen in der Liste die Marke „ad-hoc“.

### Eine Person einteilen

Für Einsatzverwaltung und Führungspersonal, in der Liste oder in der Ansicht der Person:

1. In der Spalte „Einheit“ der Person „Einheit eintragen“ wählen, bei einer schon gesetzten
   Einheit den Stift „Einheit bearbeiten“ neben ihrem Namen. Der Name selbst führt zur Einheit.
2. Die Einheit wählen und „Speichern“ wählen. Die Auswahl ist nach Abschnitt gruppiert, Einheiten
   ohne Abschnitt stehen zuletzt unter „ohne Abschnitt“. Erst „Speichern“ ändert etwas; Escape
   oder „Abbrechen“ verwirft die Wahl. Gibt es die Einheit noch nicht, ihren Namen tippen und
   „„‹Name›“ als Einheit anlegen“ wählen: Die Einheit entsteht mit diesem Namen und ist gewählt;
   Typ, Abschnitt und Führung ergänzt ihre eigene Seite.

   ![Personalliste; an der Zeile einer nicht eingeteilten Person schwebt die Einheitsauswahl, gewählt „Sanitätszug Musterstadt › Rettungsstaffel“, darunter „Speichern“ und „Abbrechen“](../bilder/personal/einteilen.png)

3. Ebenso in der Spalte „Fahrzeug“ das Fahrzeug wählen. Die Fahrzeuge der eigenen Einheit stehen
   oben unter „Einheit «…»“, die übrigen unter „Weitere Fahrzeuge“. Ein Fahrzeug, das es im
   Einsatz noch nicht gibt, entsteht über „„‹Funkrufname›“ als Fahrzeug anlegen“ als
   Ad-hoc-Fahrzeug.
4. In der Spalte „Position“ Führer, Unterführer oder Mannschaft wählen und speichern. Die Liste
   zeigt die Position als „F“, „UF“ oder „M“.
5. Zum Entfernen einer Angabe das Feld leeren und speichern; die Person steht dann wieder unter
   „nicht eingeteilt“ bzw. ohne Fahrzeug.
6. Lehnt die App ab, steht der Grund an der Angabe, die Auswahl bleibt mit dem gewählten Wert offen.

Führt die Person ihre Einheit, steht am Wert die Marke „Einheitsführer“: wechselt sie die Einheit,
ist die bisherige danach ohne Führer.

Wechselt eine Person die Einheit, während Maus oder Fokus in der Liste liegen, bleibt ihre Zeile
stehen und wandert erst in die neue Gruppe, wenn beide die Liste verlassen haben.

### Eine Einsatzfunktion vergeben

Für Einsatzverwaltung und Führungspersonal, wenn eine Person im Einsatz eine Aufgabe übernimmt:

1. In der Spalte „Einsatzfunktion“ der Person den Stift wählen, bei einer schon vergebenen
   Einsatzfunktion auf ihren Text klicken. Die Eingabe öffnet an der Zelle. In der Ansicht der Person steht die Angabe unter
   „Einsatzfunktion“.
2. Eine Funktion aus den Vorschlägen wählen oder einen eigenen Text eingeben, etwa „Sprechfunker“.
3. „Speichern“ wählen oder Enter drücken. Die Einsatzfunktion steht in ihrer Spalte, die
   Qualifikation daneben in der eigenen.
4. Zum Entfernen das Feld leeren und speichern.

### Status und Bemerkung ändern

Für Einsatzverwaltung und Führungspersonal:

1. In der Spalte „Status“ den Status der Person wählen. Er gilt sofort. Unten erscheint kurz
   „Anna Probe: alarmiert → im Einsatz · Rückgängig“. War es die falsche Person oder der falsche
   Status, „Rückgängig“ wählen: Die Person steht wieder auf dem Status davor, und ein Ereignis der
   Kräfte-Zeitachse aus dem Wechsel ist gestrichen. Das geht nur direkt danach (höchstens zehn
   Minuten), nur für die Person, die gewechselt hat, und nur, solange niemand den Status
   inzwischen wieder geändert hat; sonst meldet der Hinweis „Nicht mehr zurückzunehmen,
   inzwischen geändert“. Dasselbe gilt in der Ansicht der Person.
2. Eine Bemerkung in der Spalte „Bemerkung“ eintragen (unter „Spalten“ einblenden) oder in der
   Ansicht der Person unter „Bemerkung“.

### Die Ansicht einer Person öffnen

1. In der Liste auf den Namen der Person klicken. In der Sprungpalette führt ein Treffer unter
   „Personal“ ebenfalls dorthin.
2. Im Kopf stehen Name, Marken wie „ad-hoc“, die Funktion, der Träger und „im Einsatz …“ bzw.
   „Ruhe …“. Auf die Paneele „Einteilung“, „Person“ und „Zeitachse“ folgt zuletzt „Aus dem
   Einsatz“.

   ![Ansicht von Anna Probe: in der Brotkrume „Personen“, im Kopf die Marke „Demo“, „Sprechfunker“ und „im Einsatz 4 h 47 min“; darunter die Paneele „Einteilung“ (Status, Einsatzfunktion, Einheit, Fahrzeug, Unfallhilfsstelle, Position, Bemerkung), „Person“ mit „aus dem Stamm“ und „Zeitachse“](../bilder/personal/ansicht.png)

3. Unter „Einteilung“ stehen alle Angaben des Einsatzes, dazu die Unfallhilfsstelle; ändern wie in
   der Liste. Führt die Person ihre Einheit, steht neben der Einheit die Marke „Einheitsführer“.
   „Kräfte“ und „Einheit“ springen auf die Tafel und in den Arbeitsplatz der Einheit.
4. Über „Personen“ in der Brotkrume zurück zur Liste; die Zeile der Person ist dort hervorgehoben.

### Angaben einer Ad-hoc-Person berichtigen

Für Einsatzverwaltung und Führungspersonal:

1. Die Ansicht der Person öffnen.
2. Im Paneel „Person“ „Name“, „Qualifikation“ oder „Träger“ anklicken, berichtigen und
   „Speichern“ wählen. Ein leerer Name lässt sich nicht speichern.

Bei einer Person aus dem Personalstamm steht dort „aus dem Stamm“; ihre Angaben ändert die
Verwaltung im Personalstamm („im Stamm ändern“).

### Einsatzdauer und Zeitachse ablesen

1. In der Liste „Einsatzdauer“ lesen, die „Ruhe“ unter „Spalten“ einblenden. „zu lang“ oder „Ruhe
   zu kurz“ neben der Einsatzdauer heißt, dass die Person die Grenzwerte des Schichtplans reißt;
   die Begründung steht beim Zeigen auf die Zelle (Kapitel [Kräfte und
   Kräfte-Zeitachse](meldebild.md)).
2. Für die Einzelheiten die Ansicht der Person öffnen und zum Paneel „Zeitachse“ gehen.

   ![Paneel „Zeitachse“ von Lena Beispiel mit „Ruhe 40 min · gesamt 4 h“, Eintreffen und Entlassung](../bilder/personal/zeitachse-person.png)

3. Fehlt ein Ereignis, mit „Nachtragen“ ergänzen (Kapitel [Kräfte und
   Kräfte-Zeitachse](meldebild.md)).

### Eine Person entlassen oder stornieren

Für Einsatzverwaltung und Führungspersonal, in der Ansicht der Person:

1. Ist die Person schon früher gegangen, zuerst in ihrer „Zeitachse“ mit „Nachtragen“ die
   Entlassung mit der richtigen Zeit erfassen. Die App trägt dann keine zweite ein.
2. Im Paneel „Aus dem Einsatz“ „Entlassen“ wählen. Eine Rückfrage gibt es nicht; der Hinweis unten
   bietet einige Sekunden lang „Rückgängig“. Danach steht „Rückgängig“ zehn Minuten lang im Paneel
   „Aus dem Einsatz“ und im Block „Entlassen“ an der Person, daneben die Uhrzeit, bis zu der es
   geht. Es nimmt das Entlassen ganz zurück (siehe „Rückgängig nach dem Entlassen“).
3. Eine Fehldisposition stattdessen mit „Stornieren“ entfernen und die Rückfrage „… stornieren?“
   mit „Stornieren“ bestätigen. Danach steht wieder die Personalliste da. Nach 15 Minuten ist
   „Stornieren“ gesperrt, daneben steht „nur in den ersten 15 Minuten“. Lehnt die App ab, steht
   der Grund im Paneel.
4. Unter der Liste „Entlassen“ aufklappen. Dort stehen alle entlassenen Personen mit dem
   Zeitpunkt; ihr Name öffnet ihre Ansicht.

   ![Aufgeklappter Block „Entlassen (1)“ unter der Personalliste mit einer Person als Link, ihrer Funktion, dem Zeitpunkt und dem Knopf „Erneut disponieren“](../bilder/personal/entlassen.png)

5. Kommt die Person zurück, „Erneut disponieren“ wählen, im Block oder in ihrer Ansicht. Solange
   dort „Rückgängig“ steht, fehlt „Erneut disponieren“.

### Die Zeitachse einer entlassenen Person berichtigen

Für Einsatzverwaltung und Führungspersonal, solange der Einsatz läuft:

1. Unter der Personalliste „Entlassen“ aufklappen und den Namen der Person wählen.
2. Im Paneel „Zeitachse“ eine falsche Zeit mit „Zeit berichtigen“ und einem Grund berichtigen,
   ein falsches Ereignis mit „Streichen“ streichen, ein fehlendes mit „Nachtragen“ ergänzen, eine
   ganz fehlende Einsatzperiode mit „Periode nachtragen“. Alles andere in der Ansicht bleibt
   gesperrt.
3. Lehnt die App ab, weil sonst wieder eine offene Einsatzperiode entstünde, steht der Grund im
   Dialog. Die Entlassung, mit der die letzte Periode endet, lässt sich nicht streichen; daneben
   steht „erst erneut disponieren“. Ihre Zeit lässt sich mit „Zeit berichtigen“ verschieben.

## Hintergrund

### Wer zur Auswahl steht

„Personal disponieren“ bietet die Personen des Personalstamms an, die in Dienst stehen und noch
nicht im Einsatz sind. Eine entlassene Person fehlt dort; sie kommt über „Erneut disponieren“ im
Block „Entlassen“ zurück, mit ihrer Zeitachse. Ad-hoc-Kräfte gibt es nur im Einsatz; im
Personalstamm erscheinen sie nicht.

Ein Absenden nimmt höchstens 50 Personen auf und gilt ganz oder gar nicht: Steht eine Person
inzwischen außer Dienst, ist sie schon disponiert oder entlassen, legt die App niemanden an und
nennt den Grund je Person.

### Rückgängig nach dem Entlassen

„Rückgängig“ nach dem Entlassen, im Hinweis unten oder danach an der Person, nimmt es zurück, als
wäre nichts geschehen: derselbe Status,
dieselbe Einheit samt Führung, dasselbe Fahrzeug, dieselbe UHS, die Leitung ihrer Abschnitte und
die Einsatzleitung. Die Zeitachse bekommt keine neue Periode; die Entlassung steht dort gestrichen
mit dem Grund „Entlassung zurückgenommen“. Was inzwischen anders besetzt ist (die Einheit hat einen
anderen Führer, ein anderer Einsatzleiter ist eingetragen, die UHS ist aufgelöst) oder wofür das
Recht im Modul fehlt, bleibt aus; der Hinweis über der Seite und das Einsatztagebuch nennen es. Das
gelingt nur der Person, die entlassen hat, nur in den ersten zehn Minuten und nur, solange niemand
die Zeitachse der Person berichtigt hat; andere sehen an der Person nur „Erneut disponieren“. Die
App merkt sich dafür, was die Person trug, auch über ein Neuladen hinweg. Danach führt nur
„Erneut disponieren“ zurück, mit dem
Anfangsstatus und einer neuen Periode. Stornieren lässt sich die Person danach nicht mehr: Sie war
im Einsatz.

### Berichtigen nach dem Entlassen

Eine entlassene Person bleibt im Nachweis, deshalb lässt sich ihre Zeitachse weiter berichtigen.
Jeder Nachtrag, jede nachgetragene Periode und jede Streichung schreibt einen Eintrag ins
Einsatztagebuch mit dem Vermerk „berichtigt nach Entlassung“, die Berichtigung einer Zeit mit
„(nach Entlassung)“. Eine offene Einsatzperiode entsteht dabei nie: Die App lehnt einen Nachtrag
ab, der eine Periode beginnen würde, etwa ein Eintreffen nach der Entlassung, und ebenso die
Streichung der Entlassung, mit der die letzte Periode endet. Eine ganz fehlende Periode trägt
„Periode nachtragen“ mit Beginn und Entlassung in einem Schritt nach (Kapitel [Kräfte und
Kräfte-Zeitachse](meldebild.md)). Die Berichtigung einer Zeit lehnt sie ab, wenn danach eine
Periode offen stünde, etwa eine Entlassung vor dem Eintreffen. Eine Streichung oder Berichtigung an
ihrer früheren Einheit berührt die Zeitachse der entlassenen Person nicht. Altbestand: Steht eine
entlassene Person noch mit offener Periode da, verlangt die App zuerst den Nachtrag ihrer
Entlassung.
Eine stornierte Person und eine aufgelöste Einheit lassen sich nicht berichtigen.

### Einsatzfunktion und Qualifikation

Die Einsatzfunktion sagt, was eine Person in diesem Einsatz tut (Sprechfunker, Melder, Fahrer);
die Qualifikation, was sie kann. Die Qualifikation einer Stamm-Person kommt aus dem Personalstamm
und wird dort gepflegt; die einer Ad-hoc-Kraft ist der Text aus dem Dialog. Die Einsatzfunktion
gilt nur im Einsatz und wechselt, so oft es die Lage verlangt.

Vorgeschlagen werden zuerst die im Einsatz schon vergebenen Einsatzfunktionen, dann Funktionen
nach FwDV 3 und FwDV 100 (Einheitsführer, Gruppenführer, Truppführer, Maschinist, Melder,
Sprechfunker, Fahrer), dann die Qualifikationen der Organisation. Ein eigener Text darf bis zu 200
Zeichen lang sein, eine Bemerkung bis zu 2 000.

Wo eine Person mit nur einer Angabe steht, nennt die App die Einsatzfunktion, ohne sie die
Qualifikation: auf der Seite „Kräfte“ und in ihrer Übernahme in einen Lagebericht, im Block „Entlassen“, in
der Anlage „Personal je Kopf“ des Einsatzberichts, in den Personenauswahlen von Einsatzleitung,
Schäden und UHS, bei „Bestätigt von“ am UHS-Gerät, unter dem Namen einer auf der
Lagekarte gewählten Person und im Einsatztagebuch. Die Vorschau in der Sprungpalette und die Leiste
der Lagekarte zeigen beide. Das taktische Zeichen einer Person auf der Lagekarte folgt nur der
Qualifikation: eine Einsatzfunktion wie „Sprechfunker“ ändert es nicht. Entlassen und erneut
disponiert, behält die Person ihre Einsatzfunktion.

### Status

Die Statuswerte pflegt die Organisation selbst; jeder gehört zu einer Kategorie (verfügbar,
gebunden, nicht verfügbar). Eine neue Organisation beginnt mit „verfügbar“, „alarmiert“, „auf
Anfahrt“, „im Einsatz“, „Pause“ und „abgemeldet“. „alarmiert“, „im Einsatz“ und „abgemeldet“
schreiben dabei Alarmierung, Eintreffen und Entlassung in die Kräfte-Zeitachse. „Pause“ ist
der Status, den der Schichtplan zum Beginn einer Pause setzt.

### Einheit, Fahrzeug und Position

Beim Disponieren aus dem Stamm lassen sich Einheit und Fahrzeug gleich mitgeben; die Felder „In
Einheit“ und „Auf Fahrzeug“ stehen nur, wenn die Module Einheiten und Fahrzeuge im Einsatz
freigegeben sind. Gehört das Fahrzeug dort nicht zur gewählten Einheit, lehnt die App ab.

Später ändert die Liste oder die Ansicht der Person Einheit und Fahrzeug einzeln. Eine neue
Einheit löst die bisherige in einem Schritt ab, ohne vorheriges Lösen; ein Fahrzeug ebenso. Auf
der Seite einer Einheit bietet „Person zuordnen …“ dagegen nur Personen ohne Einheit an; dort wird
eine Person zuerst aus ihrer bisherigen Einheit gelöst (Kapitel [Einheiten](einheiten.md)). Einheit und Fahrzeug bleiben dabei
unabhängig: Wechselt eine Person die Einheit, bleibt sie auf ihrem Fahrzeug. Fährt sie auf dem
Fahrzeug einer anderen Einheit, steht daneben „andere Einheit“; die Seite „Kräfte“ zeigt sie unter
„Ohne Fahrzeug“ ihrer Einheit mit „fährt auf …“. Mitfahrer sind so sichtbar, aber erlaubt.

Wechselt eine Person die Einheit, nennt das Einsatztagebuch die alte und die neue Einheit, etwa
„Person «Anna Probe»: Einheit «Zug 1» → «Zug 2»“. Führt sie ihre Einheit, ist die Einheit danach
ohne Führer. Liste und Ansicht zeigen deshalb vor dem Wechsel die Marke „Einheitsführer“ am Wert,
und der Eintrag sagt es dazu: „…, Einheitsführer von «Zug 1» endet“. Dieselbe Einheit noch einmal
gewählt ändert nichts.

Die Stärke-Position bestimmt, ob die Person als Führer, Unterführer oder Mannschaft zählt;
Einheitsführer ist ein eigenes Merkmal der Einheit.

### Gleichzeitige Änderungen

Einsatzfunktion, Position und Bemerkung, in der Liste wie in der Ansicht der Person, und Name,
Qualifikation und Träger einer Ad-hoc-Person werden je für sich gespeichert. Hat ein anderer
Arbeitsplatz **dieselbe** Angabe seit dem Öffnen geändert, fragt die App beim Speichern
„Zwischenzeitlich geändert“ und nennt den neuen Wert: „Meine Änderung übernehmen“ speichert die
eigene Eingabe, „Verwerfen und neu laden“ übernimmt den neuen Stand, Escape lässt die Eingabe
offen. Die Position gilt dabei mit dem Wert, den die Zeile zeigt, auch wenn er aus dem Stamm
kommt. Eine Änderung an einer anderen Angabe derselben Person löst keine Frage aus. Status,
Einheit und Fahrzeug fragen nicht nach.

### Entlassen und Stornieren

Entlassen ist der Normalweg: Die Person verlässt Einheit, Fahrzeug, UHS und Führungsstelle. Eine
Führungsfunktion als Mitglied des Einsatzes bleibt (siehe [Rechte im Einsatz](rechte-im-einsatz.md)).
War sie Einheitsführer oder Leiter eines Einsatzabschnitts, ist diese Stelle danach leer. Ihre
Zeitachse bleibt, mit offener Periode endet sie mit einer „Entlassung“ (Herkunft „aus dem Einsatz
entlassen“). In Stärke, Fragen der Seite „Kräfte“, Lagemonitor und Auswahllisten zählt sie nicht mehr. Im Nachweis
bleibt sie: im Block „Entlassen“ unter der Personalliste und unter der Tafel, in der Übernahme der
Kräfte in einen Lagebericht, in „insgesamt eingesetzt“ und in der Anlage „Personal je Kopf“ des
Einsatzberichts. Erneut disponiert, steht sie wieder in der Liste; ihre Zeitachse läuft weiter,
ihre Bindungen kommen nicht zurück.

Stornieren korrigiert eine Fehldisposition und lässt keine Spur. Es geht nur in den ersten 15
Minuten nach der Disposition und nur, solange die Person noch nichts im Einsatz hat: keine Einheit,
kein Fahrzeug, keine Rolle, keine Ereignisse außer denen aus der Disposition. Wer einmal entlassen
war, lässt sich auch nach dem erneuten Disponieren nicht mehr stornieren. Eine stornierte Person
erscheint in keinem Nachweis; ihre Ereignisse sind gestrichen.

An einer entlassenen oder stornierten Person lässt sich nichts mehr ändern: Zuordnen, Status setzen
und Nachtragen lehnt die App ab.

### Einsatztagebuch

Disponieren, jeder Statuswechsel, das Entlassen, das erneute Disponieren und das Stornieren stehen
im Einsatztagebuch. Eine Gruppe aus einem Absenden steht dort als ein Eintrag mit Zahl, Einheit,
Fahrzeug und den Namen. Eine vergebene, geänderte oder entfernte Einsatzfunktion steht dort mit
altem und neuem Wert, etwa „Person «Anna Probe»: Funktion «—» → «Sprechfunker»“. Jede Zuordnung zu
einer Einheit, einem Fahrzeug oder einer UHS und ihre Freigabe stehen dort ebenfalls, ebenso
berichtigte Angaben einer Ad-hoc-Person mit altem und neuem Wert. Position und Bemerkung ändern es
nicht.

### Filter und Sortierung bleiben stehen

Suche, Filter und Sortierung stehen in der Adresse der Seite. Zurück aus der Ansicht einer Person, Neuladen und ein
weitergegebener Link zeigen dieselbe Liste. Wer die Liste später über das Modulpanel wieder öffnet,
findet die Einschränkung vom letzten Mal, bis zur Abmeldung. Welche Spalten ausgeblendet sind,
merkt sich das Gerät.

Ein Sprung auf eine bestimmte Person, etwa aus der Lagekarte, einem Schaden oder der
Tafel, öffnet die Liste ohne die Einschränkung vom letzten Mal, damit die Person sicher
dasteht; beim nächsten Öffnen über das Modulpanel gilt sie wieder. Verbirgt die Einschränkung der
gerade offenen Liste das Ziel, steht darüber „‹Name› ist vom Filter verborgen“; „‹Name› zeigen“
setzt Suche und Filter zurück und führt an die Zeile.

### Rechte und ohne Netz

Lesen darf, wer das Modul Personal sieht. Disponieren, ändern, entlassen und stornieren dürfen
Einsatzverwaltung und Führungspersonal, solange der Einsatz läuft (Kapitel [Rechte im
Einsatz](rechte-im-einsatz.md)). Einheit, Fahrzeug und Unfallhilfsstelle hängen zusätzlich an
ihrem Modul: Ist es im Einsatz nicht freigegeben, fehlt die Spalte in der Liste und die Angabe in
der Ansicht, statt eine Person als nicht eingeteilt zu zeigen. Ohne Freigabe der Einheiten
gruppiert die Liste nicht.

Die Ansicht einer entlassenen Person bleibt lesbar, mit der Marke „entlassen“ und dem Zeitpunkt;
ändern lässt sich dort nur die Zeitachse (Nachtragen, Periode nachtragen, Zeit berichtigen, Streichen), bis sie erneut disponiert ist.
Die Ansicht einer
stornierten Person meldet „Nicht (mehr) im Einsatz“.

Ohne Netz bleibt die Liste mit dem zuletzt geladenen Stand lesbar; ändern lässt sich nichts
(Kapitel [Ohne Netz](ohne-netz.md)).
