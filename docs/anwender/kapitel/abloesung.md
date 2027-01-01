---
titel: Ablösung
gruppen: [fuehrung]
reihenfolge: 280
quellen: [crates/lifeline-fuehrung/src/abloesung/schichtplan/plan_repo.rs, frontend/src/pages/AbloesungPage.tsx, frontend/src/abloesung/AbloesungKarte.tsx, frontend/src/abloesung/OhneSchichtKarte.tsx, frontend/src/abloesung/ohneSchicht.ts, frontend/src/abloesung/zufluss.ts, frontend/src/abloesung/AbloesungDialoge.tsx, frontend/src/abloesung/einstufung.ts, frontend/src/kommunikation/rueckgaengig.tsx, frontend/src/einsatz/AlarmZentrale.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/queryKeys.ts, src/routes/abloesung.rs, crates/lifeline-fuehrung/src/abloesung/repo.rs, crates/lifeline-fuehrung/src/abloesung/kopplung.rs, crates/lifeline-fuehrung/src/zeitachse/repo.rs, crates/lifeline-fuehrung/src/abloesung/hinweis.rs, crates/lifeline-fuehrung/src/erinnerung/benachrichtigung.rs, crates/lifeline-einsatz/src/benachrichtigung/text.rs, crates/lifeline-fachmodule/src/bereitstellungsraum/eintreffen.rs, crates/lifeline-fuehrung/src/schichtmodell/mod.rs, frontend/src/abloesung/dauer.ts, frontend/src/abloesung/planungWarnung.ts, frontend/src/abloesung/abloeser.ts, frontend/src/abloesung/abloeserStand.ts, frontend/src/abloesung/besatzung.ts, frontend/src/alarm/benachrichtigungKatalog.ts, frontend/src/routing/deeplinks.ts, frontend/src/abloesung/schichtmodellText.ts, frontend/src/components/vorgabeText.ts, frontend/src/abloesung/beginnText.ts, frontend/src/pages/fuehrung/OffeneVorgaengePaneel.tsx, frontend/src/einsatz/sprungmarken.ts, openspec/specs/kraefte-abloesung/spec.md, crates/lifeline-fuehrung/src/schichtmodell/repo.rs, frontend/src/pages/EinsaetzePage.tsx, frontend/src/abloesung/schichtplan/SchichtplanAnsicht.tsx, frontend/src/abloesung/schichtplan/SchichtplanEditor.tsx, frontend/src/abloesung/schichtplan/SchichtplanRaster.tsx, frontend/src/abloesung/schichtplan/SchichtplanListe.tsx, frontend/src/abloesung/schichtplan/SchichtplanSchleuse.tsx, frontend/src/abloesung/schichtplan/zeilenSchleuse.ts, frontend/src/abloesung/schichtplan/SchichtplanPersonen.tsx, frontend/src/abloesung/schichtplan/SchichtplanBlockDialog.tsx, frontend/src/abloesung/schichtplan/blockMenue.ts, frontend/src/abloesung/schichtplan/raster.ts, frontend/src/abloesung/schichtplan/blockZeit.ts, frontend/src/abloesung/schichtplan/schichtplanZeilen.ts, frontend/src/api/schichtplan.ts, crates/lifeline-fuehrung/src/abloesung/schichtplan/pruefung.rs, frontend/src/abloesung/lautPlan.ts, crates/lifeline-fuehrung/src/abloesung/schichtplan/kopplung.rs, frontend/src/abloesung/schichtplan/SchichtenErzeugenDialog.tsx, crates/lifeline-fuehrung/src/abloesung/schichtplan/repo.rs, crates/lifeline-fuehrung/src/abloesung/schichtplan/zerlegung.rs, frontend/src/abloesung/schichtplan/SchichtplanEinlesen.tsx, crates/lifeline-fuehrung/src/abloesung/schichtplan/uebernahme/datei.rs, crates/lifeline-fuehrung/src/abloesung/schichtplan/uebernahme/abgleich.rs, crates/lifeline-fuehrung/src/abloesung/schichtplan/uebernahme/repo.rs, frontend/public/beispiele/schichtplan-stadtfest.csv, frontend/src/pages/SchichtplanDruckPage.tsx, frontend/src/abloesung/schichtplan/ausgabe/, frontend/src/abloesung/schichtplan/SchichtplanWechselDialog.tsx, crates/lifeline-fuehrung/src/abloesung/schichtplan/vollzug.rs, crates/lifeline-fuehrung/src/abloesung/schichtplan/ausgabe/, src/routes/abloesung_schichtplan.rs, frontend/src/abloesung/grenzwerte.ts, frontend/src/abloesung/taktgeber.ts, frontend/src/pages/einstellungen/EinsatzSchichtlaengen.tsx, frontend/src/abloesung/schichtplan/SchichtplanWechselLeiste.tsx, crates/lifeline-einsatz/src/abloesung/schichtplan/wechselpunkte.rs, frontend/src/abloesung/schichtplan/HelferListe.tsx, crates/lifeline-fuehrung/src/abloesung/repo/lesen.rs, crates/lifeline-fuehrung/src/abloesung/repo/beginn.rs, crates/lifeline-fuehrung/src/abloesung/repo/planung.rs, crates/lifeline-fuehrung/src/abloesung/repo/fristen.rs, crates/lifeline-fuehrung/src/abloesung/repo/vorgabe.rs, crates/lifeline-fuehrung/src/abloesung/repo/vollzug.rs, crates/lifeline-fuehrung/src/abloesung/repo/ruecknahme.rs, crates/lifeline-fuehrung/src/abloesung/schichtplan/hinweis.rs, crates/lifeline-fuehrung/src/zeitachse/einstufung.rs, frontend/src/abloesung/DienstzeitPaneel.tsx, frontend/src/abloesung/dienstzeitKern.ts, frontend/src/kraefte/zeitachse.ts, frontend/src/components/SeitenAnfang.tsx, frontend/src/kraefte/useAnfangsWege.ts]
---

## Überblick

Das Modul **Ablösung** führt je Einheit eine **Schicht**: seit wann sie im Einsatz ist, nach welcher
**Schichtlänge** sie abgelöst werden soll und wann die Ablösung damit fällig ist. Die Seite zeigt die
laufenden Schichten nach Fälligkeit, warnt vorher (ohne anderes Schichtmodell 30 Minuten) und
meldet, wenn eine Ablösung überfällig ist.

Die Führung sieht hier auch, welche Einheiten im Einsatz noch keine Schicht haben, plant, welche
Einheit welche ablöst, und hält den Vollzug fest. Wer das Modul sieht, erfährt ohne Blick auf die
Seite, wenn die geplante ablösende Einheit alarmiert ist, eintrifft oder abgerufen wird und wenn
kurz vor der Fälligkeit noch keine geplant ist. Schichten beginnen, ändern und vollziehen dürfen
Einsatzverwaltung und Führungspersonal.

Unter „Schichtplan“ plant die Führung im Voraus, wer wann an welchem Posten steht: je Einheit,
Unfallhilfsstelle und Pause eine Zeile, die Zeit läuft nach rechts. Die Zeilen stehen unter ihrem
Abschnitt; die Pause gehört zu keinem und steht zuletzt wie eine Kopfzeile. Ein Einsatz der Art
Sanitätsdienst oder einer, der schon einen Schichtplan hat, öffnet die Ablösung gleich auf dieser
Ansicht.

## Abläufe

### Die ersten Schichten beginnen

1. Unter „Kräfte & Mittel“ „Ablösung“ öffnen. Solange keine Schicht läuft, steht unter „Laufend“
   „Keine laufenden Schichten“ mit den Wegen, auf denen Schichten entstehen.
2. Einen Weg wählen:
   - **„Schicht beginnen“** mit der Zahl der Einheiten ohne Schicht öffnet „Schicht beginnen“
     (Ablauf „Eine Schicht beginnen“). Ist noch keine Einheit im Einsatz, fehlt dieser Weg.
   - **„Schichtplan einlesen“** öffnet den Dialog „Schichtplan einlesen“ (Ablauf „Einen
     Schichtplan einlesen“).
3. Ohne Freigabe des Moduls Einheiten fehlt „Schicht beginnen“, ohne Freigabe des Moduls Personal
   das Einlesen. Ohne Schreibrecht stehen die Wege gesperrt, der Grund darunter; fehlt nur das
   Schreibrecht in Personal, steht „Schichtplan einlesen“ gesperrt.

### Fällige Ablösungen im Blick behalten

1. Unter „Kräfte & Mittel“ „Ablösung“ öffnen. Unter „Laufend“ stehen die Schichten, die nächste
   Fälligkeit oben.
2. Je Karte links die Uhrzeit der Fälligkeit lesen. Steht die Ablösung an, nennt die Karte rechts
   oben die Einstufung mit „in …“ bzw. „seit …“: „Ablösung bald fällig“ (ab der Vorwarnzeit, ohne
   anderes Schichtmodell 30 Minuten vorher) oder „überfällig“; eine planmäßige Schicht trägt keine
   Marke. Darunter stehen Abschnitt und Beginn der Schicht („im Einsatz seit“, „seit Eintreffen“
   oder „Folgeschicht seit“) und genau eine Zeile, die sagt, wonach die Schicht wechselt: eine
   geplante Ablösung („Ablösung geplant durch …“ oder „Besatzungswechsel geplant · neu: …“), sonst
   der Schichtplan („Laut Plan · danach …“), sonst die Schichtlänge mit ihrer Herkunft in Klammern,
   etwa „Schichtlänge 8 h (eigen)“, „Schichtlänge 6 h (Sanitätsdienst)“ für die Vorgabe des
   Abschnitts oder „Schichtlänge 12 h (Einsatz)“. Gibt der Einsatz feste Wechselzeiten vor, steht
   dort die Uhrzeit des Wechsels, etwa „Wechselzeit 1800 (Einsatz)“. Unter „gilt auch für:“ stehen
   die Untereinheiten, die in dieser Schicht mitlaufen. Ist eine geplante ablösende Einheit
   alarmiert oder
   eingetroffen, steht dort ihr Stand, etwa „Ablösung: 2. Rettungsstaffel · alarmiert 1340 ·
   eingetroffen 1412 (Parkplatz Stadion Nord)“. Wurde sie aus dem Bereitstellungsraum abgerufen,
   kommt „· abgerufen 1425“ hinzu, bis sie ausrückt. Ist ein Verband geplant, zählen seine
   Untereinheiten mit: die Zeile nennt den Verband mit der jeweils frühesten Zeit, etwa die
   Alarmierung seiner ersten Staffel. Ist eine geplante Einheit schon für eine andere Schicht
   geplant oder steht sie selbst im Einsatz, nennt die Zeile darunter das, etwa „Sanitätsgruppe UHS
   steht selbst im Einsatz seit 0820“.

   ![Vier Schichtkarten: Sanitätszug Musterstadt überfällig, seine ablösende 2. Rettungsstaffel eingetroffen im Bereitstellungsraum Parkplatz Stadion Nord; Sanitätsgruppe UHS „Ablösung bald fällig“ mit „Schichtlänge 4 h (eigen)“; Rettungsstaffel ohne Marke mit „Ablösung geplant durch Sanitätsgruppe 2“; Erkundungstrupp Mühlbach ohne Marke mit „Folgeschicht seit“ und „Schichtlänge 8 h (eigen)“](../bilder/abloesung/schichten.png)

3. Unter „Vergangen“ mit „Abgelöst“ die vollzogenen Ablösungen nachlesen: „Abgelöst durch …“
   nennt alle ablösenden Einheiten, eine übernommene Schicht mit „(Schicht übernommen)“, und
   „Abschnitt … übergeben“ den Abschnitt, der mitging. Mit „Beendet“ stehen dort die
   Schichten, die ohne Ablösung endeten: „beendet · entlassen“ mit der Uhrzeit der Entlassung oder
   „beendet · aufgelöst“.

### Sehen, wer als Nächstes raus muss

1. Unter „Laufend“ unter den Schichten das Paneel „Dienstzeit“ lesen. Je Einheit im Dienst steht
   dort ein Balken: wie lange sie ohne ausreichende Ruhe im Dienst ist, die längste oben. Die
   gestrichelte Linie ist der Höchstdienst des Einsatzes; die Werte nennt der Kopf des Paneels,
   etwa „Höchstdienst 12 h · Mindestruhe 8 h“.
2. Rechts neben dem Balken stehen die Dauer und, wenn eine Grenze gerissen ist, das Wort: „zu
   lang“ über dem Höchstdienst, „Ruhe zu kurz“, wenn die Pause davor kürzer als die Mindestruhe
   war. Eine Pause unter der Mindestruhe beendet den Dienst nicht, sie zählt mit.
3. Auf einen Balken zeigen oder tippen (oder das Bild mit der Tabulatortaste wählen und mit den
   Pfeiltasten wandern): Die Ablesung nennt, seit wann die Kraft im Dienst ist und wie viel bis
   zum Höchstdienst bleibt, etwa „noch 1 h 20 min“ oder „1 h 10 min drüber“.
4. Mit „Personen“ statt „Einheiten“ zeigt das Paneel jede Person im Dienst. Ohne das Modul
   Personal bzw. Einheiten steht das Segment gesperrt mit Grund. Bei vielen Kräften stehen
   zuerst die zehn längsten; „alle … zeigen“ zeigt den Rest.

   ![Paneel „Dienstzeit“: Sanitätszug Musterstadt mit einem Balken über die gestrichelte Linie „Höchstdienst 12 h“ und dem Wort „zu lang“, darunter Erkundungstrupp Mühlbach und weitere Einheiten mit kürzeren Balken](../bilder/abloesung/dienstzeit.png)

### Einheiten ohne Schicht finden

1. „Ohne Schicht“ wählen. Die Zahl am Segment nennt die Einheiten im Einsatz, die keine Schicht
   haben; auf dem Handy steht sie im Kopf der Seite („… ohne Schicht“). Direkt hierher führen im
   „Überblick“ unter „Ablösungen“ der Sprung „… ohne Schicht ›“ und in der Sprungpalette „Ohne
   Schicht“.
2. Je Zeile links lesen, seit wann die Einheit eingetroffen ist („eingetroffen“) oder, solange sie
   unterwegs ist, seit wann sie alarmiert ist („alarmiert“); daneben Name und Abschnitt. Eine
   Einheit, die schon als ablösende Einheit geplant ist, nennt „als Ablöser geplant für …“.

   ![Ansicht „Ohne Schicht“: Betreuungsgruppe alarmiert mit „Schicht beginnen“, 2. Rettungsstaffel eingetroffen und als Ablöser für den Sanitätszug Musterstadt geplant](../bilder/abloesung/ohne-schicht.png)

3. Einsatzverwaltung und Führungspersonal wählen an der Zeile „Schicht beginnen“. Der Dialog öffnet mit
   der Einheit schon gewählt; weiter wie unter „Eine Schicht beginnen“ ab Schritt 3. Danach
   verschwindet die Zeile.

### Eine Schicht beginnen

Für Einsatzverwaltung und Führungspersonal:

1. „Schicht beginnen“ wählen.
2. Unter „Einheit“ eine Einheit ohne laufende Schicht wählen.
3. „Im Einsatz seit“ leer lassen oder einen Zeitpunkt wählen. Leer gilt das Eintreffen aus der
   Kräfte-Zeitachse, sonst jetzt; das Feld zeigt, was gilt.
4. Unter „Schichtlänge“ die Dauer eintragen, etwa „8 h“, „7:30“ oder „90 min“. Hat der
   Abschnitt der Einheit oder der Einsatz eine Vorgabe, steht sie im Feld, etwa „12 h (Vorgabe
   Einsatz)“, und das Feld darf leer bleiben.

   ![Dialog „Schicht beginnen“ mit Einheit „Betreuungsgruppe“, „Im Einsatz seit“ jetzt und Schichtlänge „8 h“](../bilder/abloesung/schicht-beginnen.png)

5. „Schicht beginnen“ wählen.

### Eine Ablösung vollziehen

Für Einsatzverwaltung und Führungspersonal:

1. Auf der Karte „Ablösung vollziehen“ wählen. Der Knopf steht auf der Karte, sobald die Ablösung
   ansteht (Vorwarnzeit erreicht oder eine ablösende Einheit eingetroffen); vorher liegt
   „Ablösung vollziehen“ im Menü „Aktionen zu …“ (drei Punkte). Unter „Art“ steht „Ganze
   Einheit“; für einen Wechsel nur der Mannschaft siehe den nächsten Ablauf.
2. Unter „Ablösende Einheiten“ die Einheiten wählen, die übernehmen, höchstens acht; die geplanten
   stehen schon dort. Ohne ablösende Einheit bleibt das Feld leer. Eine Einheit mit „· Schicht
   läuft“ hat schon eine eigene Schicht; der Vollzug übernimmt sie.
3. „Zeitpunkt“ leer lassen für jetzt oder den Zeitpunkt der Übergabe wählen.
4. „Abschnitt übergeben (…)“ angehakt lassen, wenn die ablösenden Einheiten den Abschnitt der
   abgelösten übernehmen; sonst den Haken entfernen. Die Option steht nur da, wenn die abgelöste
   Einheit einen Abschnitt hat.
5. Unter „Danach“ wählen, wohin die abgelöste Einheit geht: „In Ruhe“ steht schon dort,
   „Bereitstellungsraum «…»“ schickt sie in einen aktiven Raum, „Entlassen“ entlässt sie aus dem
   Einsatz.

   ![Dialog „Ablösung Sanitätszug Musterstadt vollziehen“ mit ablösender Einheit „2. Rettungsstaffel“, Zeitpunkt jetzt, angehaktem „Abschnitt übergeben (Sanitätsdienst)“ und „Danach: Bereitstellungsraum «Parkplatz Stadion Nord»“](../bilder/abloesung/vollziehen.png)

6. „Vollziehen“ wählen. Die abgelöste Schicht wandert nach „Vergangen“, „Abgelöst“, ihre Karte
   nennt den Verbleib („danach Bereitstellungsraum …“, „danach entlassen“). Jede neue Folgeschicht
   beginnt mit derselben Schichtlänge; hat eine ablösende Einheit schon eine eigene laufende Schicht,
   übernimmt der Vollzug sie mit Beginn, Fälligkeit und Erinnerungen (siehe unten).
7. War es die falsche Karte, in der Meldung „Rückgängig“ wählen. Später geht das unter „Vergangen“,
   „Abgelöst“ mit „Vollzug zurücknehmen“, solange jede Folgeschicht unberührt ist.

### Die Besatzung wechseln

Für Einsatzverwaltung und Führungspersonal, wenn das Fahrzeug vor Ort bleibt und nur die Mannschaft
getauscht wird:

1. Auf der Karte „Ablösung vollziehen“ wählen (vor der Vorwarnzeit im Menü „Aktionen zu …“).
2. Unter „Art“ „Besatzungswechsel“ wählen. Statt der ablösenden Einheiten steht „Bisherige
   Besatzung“ mit den Personen der Einheit und ihrer Untereinheiten, die in ihrer Schicht
   mitlaufen.
3. Unter „Neue Besatzung“ die Personen wählen, die übernehmen. Wer schon zur bisherigen Besatzung
   gehört, fehlt in der Liste; wer eine andere Einheit führt, steht dort gesperrt mit „· führt …“.
   Ist der Wechsel geplant, stehen Art, Personen und ihre Verteilung schon da.

   ![Dialog „Ablösung Sanitätszug Musterstadt vollziehen“ mit Art „Besatzungswechsel“, der bisherigen Besatzung und den neuen Personen „Lena Brandt“ und „Tom Weber“ sowie dem eingeklappten „Verteilen · alle in Sanitätszug Musterstadt“](../bilder/abloesung/besatzungswechsel.png)

4. Sollen Personen in eine Untereinheit oder auf ein Fahrzeug, „Verteilen“ aufklappen und je
   Person Einheit und Fahrzeug wählen. Der Kopf zeigt „alle in …“, solange alle in die Einheit
   selbst kommen, sonst wie viele verteilt sind. Ohne Untereinheiten und Fahrzeuge fehlt
   „Verteilen“.
5. „Zeitpunkt“ leer lassen für jetzt oder den Zeitpunkt des Wechsels wählen.
6. „Vollziehen“ wählen. Die Einheit behält ihr Fahrzeug, ihren Abschnitt und eine Folgeschicht mit
   derselben Schichtlänge; die Karte der Folgeschicht zeigt „nach Besatzungswechsel · Besatzung: …“.
   Die abgelöste Schicht steht unter „Vergangen“, „Abgelöst“ mit „Besatzungswechsel · neu: …“.
7. „Rückgängig“ in der Meldung oder später „Vollzug zurücknehmen“ stellt die alte Besatzung wieder
   her.

### Ablösung planen und Schichtlänge ändern

Für Einsatzverwaltung und Führungspersonal:

1. Auf der Karte das Menü „Aktionen zu …“ (drei Punkte) öffnen.
2. „Ablösung planen“ wählen. Mit „Ganze Einheit“ unter „Ablösende Einheiten“ eine oder mehrere
   Einheiten wählen (höchstens acht) und „Speichern“ wählen. Ist eine Einheit
   schon für eine andere Schicht geplant oder steht sie selbst im Einsatz, nennt eine Meldung das,
   etwa „2. Rettungsstaffel schon für Schicht Florian 1 geplant“ oder „… steht selbst im Einsatz
   seit 1340“. Die Planung gilt trotzdem.

   Mit „Besatzungswechsel“ stattdessen die neue Besatzung wählen und bei Bedarf verteilen, wie
   beim Vollzug. Die Karte zeigt dann „Besatzungswechsel geplant · neu: …“, und beim Vollzug ist
   alles vorbelegt. Geplant ist entweder das eine oder das andere; wer zur anderen Art wechselt
   und speichert, hebt die bisherige Planung auf. Leer gespeichert hebt die Planung auf.

3. Für eine andere Schichtlänge „Schichtlänge ändern“ wählen, den Wert als Dauer eintragen und
   „Speichern“ wählen. Hat der Abschnitt oder der Einsatz eine Vorgabe, lässt ein leeres Feld die
   Schicht wieder ihr folgen. Folgt die Schicht dem Schichtplan, fehlt der Eintrag: dann gibt der
   Block die Zeit vor.

Steht eine Ablösung geplant und sieht der Schichtplan für die Einheit danach trotzdem Personen vor,
gilt die Planung. Die Karte nennt den Plan darunter in der Farbe für Achtung, etwa „Plan sieht ab
1100 2 Personen vor“, mit dem Knopf „Planung aufheben“: er leert die geplante Ablösung, und die
Schicht folgt wieder dem Plan.

### Schichtlänge und Schichtmodell vorgeben

Die Vorgaben der Ablösung stehen an einem Ort: in den Einstellungen des Einsatzes, Reiter
„Ablösung“. Von der Seite Ablösung führt „Vorgaben“ im Kopf der Seite dorthin (auf schmalen
Bildschirmen unter „Weitere“). Für Einsatzverwaltung und Führungspersonal:

1. Im Paneel „Schichtlänge je Abschnitt“ beim Abschnitt den Stift wählen.

   ![Paneel „Schichtlänge je Abschnitt“ mit Sanitätsdienst „6 h · 2 laufend“ und drei Abschnitten ohne Vorgabe](../bilder/abloesung/vorgaben.png)

2. Die Schichtlänge als Dauer eintragen, leer für keine Vorgabe.
3. „Speichern“ wählen. Alle laufenden Schichten des Abschnitts, die der Vorgabe folgen, bekommen die
   neue Schichtlänge und eine neue Fälligkeit; Schichten mit eigener Schichtlänge bleiben.

Im selben Reiter stehen das Schichtmodell des Einsatzes sowie Höchstdienst und Mindestruhe für den
Schichtplan (Kapitel [Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)).

### Den Schichtplan führen

Für Einsatzverwaltung und Führungspersonal:

1. In der Ablösung die Ansicht „Schichtplan“ wählen (auf dem Handy „Plan“). Über „6 h“, „12 h“
   oder „Einsatz“ die gezeigte Zeitspanne wählen; die senkrechte Linie steht auf jetzt. Daneben
   stehen „Block anlegen“ und „Mehr“ mit „Blöcke erzeugen“ und „Schichtplan einlesen“. Schichten
   nach Schichtlänge beginnt man unter „Laufend“.
2. Einen Block anlegen: in der Zeile des Postens mit der Maus von Beginn bis Ende ziehen. Die Zeit
   rastet auf 5 Minuten ein, ein Block dauert mindestens 10 Minuten. Während des Ziehens steht
   die Zeit am Schatten; „Esc“ bricht ab. Dauert ein Block mehr als 24 Stunden, fragt die App
   einmal nach (siehe „Ein Block über 24 Stunden“ weiter unten).
3. Einen Block verschieben: ihn in der Mitte fassen und an eine andere Zeit oder in die Zeile
   eines anderen Postens ziehen. Seine Dauer bleibt. Die Länge ändern: an der linken oder rechten
   Kante ziehen.
4. Einen Block kopieren: beim Verschieben „Strg“ oder „Alt“ (am Mac „⌥“) halten. Am Schatten steht
   dann „Kopie“, und das Original bleibt stehen. Es zählt die Taste beim Loslassen, sie darf also
   auch erst unterwegs dazukommen. Die Kopie übernimmt Soll, Qualifikationssoll und Personen, die
   Notiz nicht. In die Pause kopiert, hat sie kein Soll; aus der Pause an einen Posten kopiert,
   gilt dessen Vorgabe.
5. Personen einteilen: aus der Leiste „Personen“ rechts einen Namen auf den Block ziehen. Die
   Leiste ordnet nach „Verfügbar“ (im Einsatz, ohne Einheit und UHS), „Im Einsatz“, „Stamm“ (im
   Dienst, noch nicht im Einsatz) und „Helfer“; „Name“ sucht. Auf dem Tablet und in schmalen
   Fenstern steht die Leiste zugeklappt unter dem Raster, damit das Raster die Breite bekommt; „Personen“ klappt sie auf.
   Ohne Ziehen geht es über das Feld „Personen“ im Dialog des Blocks.
6. Einen Block wählen, um ihn zu bearbeiten: „Posten“, „Beginn“ und „Ende“, „Personen“, „Soll“,
   unter „Qualifikationssoll“ die geforderten Qualifikationen und unter „Notiz“ eine Notiz. Der
   Kopf von „Qualifikationssoll“ nennt den Wert, etwa „mindestens 1 Rettungssanitäter“; „Qualifikation
   fordern“ fügt eine Zeile hinzu, ohne Zeile hat der Block keins. Darüber stehen offene Plätze und
   Befunde in Worten. Steht dort „nicht am Posten“, trägt der Befund den Ausweg: an einer UHS
   oder in der Pause „Wechsel vollziehen“, an einer Einheit mit offener Ablösung „Ablösung
   vollziehen“.
   „Speichern“ übernimmt, „Block löschen“ entfernt den Block.
7. Die nächste Schicht am selben Posten: im Dialog „Als nächsten Block kopieren“. Der neue Block
   beginnt am Ende des gewählten, dauert gleich lang und übernimmt Soll und Qualifikationssoll, aber
   keine Personen, denn er ist die Ablösung. Der Dialog zeigt danach den neuen Block. Mit
   ungespeicherten Änderungen im Dialog ist der Knopf gesperrt.
8. Schneller über das Kontextmenü: mit der rechten Maustaste auf einen Block klicken (am Tablet
   lange auf ihn drücken, mit Fokus auf dem Block die Kontextmenü-Taste oder **Umschalt+F10**).
   Es bietet „Bearbeiten“ (öffnet den Dialog), „Als nächsten Block kopieren“, wo möglich „Wechsel
   vollziehen …“ und rot unter einem Strich „Block löschen …“. Aus dem Menü kopiert, erscheint der
   neue Block im Raster, ohne dass ein Dialog öffnet; „Block löschen …“ fragt vorher nach.
9. Viele Blöcke auf einmal: unter „Mehr“ „Blöcke erzeugen“ öffnet einen Dialog mit „Posten“, „Beginn“ und
   „Ende“ und „Länge je Schicht“, etwa „4 h“ oder „90 min“. Ohne Länge teilt das Schichtmodell des
   Einsatzes den Zeitraum, im Feld steht es als Vorgabe, etwa „4 h (Vorgabe Einsatz)“; hat der
   Einsatz keins, ist die Länge Pflicht. Die Blöcke bekommen das Soll des Postens und keine
   Personen. Überschneidet sich auch nur ein erzeugter Block mit einem vorhandenen, entsteht keiner,
   und der Dialog nennt jeden Block, mit dem sich ein erzeugter überschneidet, einmal,
   etwa „überschneidet sich mit 1000–1400“.
10. Ohne Maus: „Block anlegen“ öffnet denselben Dialog leer; „Anlegen“ legt den Block an. Ein
    Block im Raster ist ein Knopf und öffnet mit der Eingabetaste seinen Dialog.

Ein kurzer Block, in dem der Platz nicht reicht, zeigt nur Beginn und Zahl der Personen, etwa
„1600 · 1“; Zeitraum, Namen und Stand stehen beim Darüberfahren und im Dialog.

Ein neuer Block ohne eigenes Soll übernimmt das des Postens: die Soll-Stärke der Einheit oder ihres
Typs bzw. die Soll-Anzahl der UHS, ebenso das Qualifikationssoll. Im Dialog steht dieser Wert mit
„(Vorgabe)“. Ändert sich später das Soll des Postens, bleibt das der vorhandenen Blöcke.

**Ein Block über 24 Stunden** ist möglich, etwa eine Bereitschaft über ein Wochenende. Weil er
meist ein Versehen ist, fragt die App einmal nach:

- Im Dialog des Blocks steht unter „Beginn“ und „Ende“ die Dauer, etwa „dauert 30 h“. Der erste
  Druck auf „Anlegen“ oder „Speichern“ sendet nicht; der Knopf heißt danach „Trotzdem anlegen“
  bzw. „Trotzdem speichern“, und der zweite Druck übernimmt. Ändert man die Zeit, fragt die App
  erneut.
- Nach dem Ziehen im Raster steht über dem Raster eine Rückfrage, etwa „Block „RTW 1“
  (0600–051200) dauert 30 h.“ „Trotzdem ändern“ bzw. „Trotzdem anlegen“ übernimmt, „Verwerfen“
  lässt alles, wie es war. Bis dahin bleibt der Block an seinem Platz.
- Unter „Blöcke erzeugen“ fragt die App ebenso, wenn die eingetragene „Länge je Schicht“ über
  24 Stunden liegt. Möglich sind 10 Minuten bis 168 Stunden (7 Tage).

Wer einen schon langen Block nur verschiebt oder nur Personen, Soll oder Notiz ändert, wird nicht
erneut gefragt. Ab 24 Stunden nennt ein Block im Raster, in der Liste und im Druck beim Ende auch
den Tag, etwa „0600–051200“ für 06:00 Uhr bis 12:00 Uhr am 5.; so liest sich ein Block von
30 Stunden nicht wie einer von sechs. Wer in einem Block über 24 Stunden eingeteilt ist, trägt
den Befund „zu lange im Dienst“: der Höchstdienst des Einsatzes reicht höchstens bis 24 Stunden.

Auf dem Handy steht statt des Rasters je Posten, was „jetzt“ läuft und was „als Nächstes“ beginnt.
Ein Eintrag öffnet den Dialog des Blocks; angelegt wird über „Block anlegen“ und unter „Mehr“
„Blöcke erzeugen“.

### Den Wechsel laut Plan vollziehen

Hat die Einheit Blöcke im Schichtplan, steht auf ihrer Karte statt der Schichtlänge „Laut Plan · danach
1600–1800 · 3 Personen“: der nächste Block und wie viele darin eingeteilt sind. Ohne nächsten Block
steht dort „Laut Plan · Posten endet“. Ist für die Schicht ausdrücklich eine Ablösung geplant,
führt diese Planung (Ablauf „Ablösung planen und Schichtlänge ändern“).

Für Einsatzverwaltung und Führungspersonal:

1. Auf der Karte „Ablösung vollziehen“ wählen (vor der Vorwarnzeit im Menü „Aktionen zu …“). Unter
   „Art“ steht „Laut Plan“; darunter, wann der
   Plan wechselt und wer „Kommt“, „Bleibt“ und „Geht“. „Fehlt“ nennt Eingeteilte, die nicht kommen
   können, etwa außer Dienst.
2. „Zeitpunkt“ leer lassen für jetzt oder den Zeitpunkt der Übergabe wählen. Ein früherer Wechsel
   gehört schon zum nächsten Block.
3. „Vollziehen“ wählen. Wer kommt, gehört danach zur Einheit; wer nur im Plan stand (Stamm oder
   Helfer), ist damit im Einsatz. Wer bleibt, behält Einheit und Fahrzeug.

Soll es anders laufen, unter „Art“ „Besatzungswechsel“ oder „Ganze Einheit“ wählen. Endet der
Posten, steht „Ganze Einheit“ ohne ablösende Einheit bereit, und der Knopf heißt „Abziehen“.

### An der UHS wechseln

Blöcke an einer Unfallhilfsstelle wechseln im Schichtplan selbst. Für Einsatzverwaltung und
Führungspersonal mit den Modulen Personal und Unfallhilfsstellen:

1. Im Schichtplan den Block öffnen und „Wechsel vollziehen“ wählen.
2. Unter „Kommt“, „Geht“ und „Bleibt“ stehen die Kräfte, vorbelegt aus dem Block und der UHS. Wer
   nicht wechseln soll, abwählen. „neu im Einsatz“ kommt erst mit dem Wechsel in den Einsatz,
   „von …“ wechselt von einer anderen UHS.
3. „Wechsel vollziehen“ wählen.

Unter „Vollzogen“ steht jeder Wechsel des Blocks mit „Zurücknehmen“.

### In der Pause wechseln

Blöcke in der Zeile „Pause“ wechseln ebenfalls im Schichtplan. Für Einsatzverwaltung und
Führungspersonal mit dem Modul Personal:

1. Im Schichtplan den Pausenblock öffnen und „Wechsel vollziehen“ wählen.
2. „Pause beginnen“ wählen. Wer im Block steht und im Einsatz ist, bekommt den Status „Pause“;
   „Nicht im Einsatz“ nennt, wer übersprungen wird. Wer schon „Pause“ trägt, steht unter „Schon in
   Pause“ und kommt mit, etwa „Cora → im Einsatz“: Zum Ende bekommt er den Status zurück, den er
   vor seiner eigenen Pause trug.
3. Zum Ende der Pause den Block wieder öffnen, „Wechsel vollziehen“ und dann „Pause beenden“
   wählen. Unter „Zurück“ steht, wer seinen vorigen Status wiederbekommt, unter „Von Hand prüfen“,
   wer in Pause bleibt, weil sein Status davor nicht bekannt ist.

Unter „Vollzogen“ steht jeder Wechsel des Blocks mit „Zurücknehmen“.

### Die Wechsel eines Zeitpunkts abarbeiten

Über dem Schichtplan steht in einer Zeile hinter „Wechsel“ je Zeitpunkt der nächsten 24 Stunden ein
Knopf, etwa „1400 · 3 Wechsel“. Ein Zeitpunkt, an dem noch etwas offen ist, obwohl er vorbei ist,
trägt „überfällig“. Für Einsatzverwaltung und Führungspersonal:

1. Den Knopf des Zeitpunkts wählen. Darunter steht jeder Wechsel mit Posten, Art („Schichtwechsel“,
   „Posten beginnt“, „Posten endet“, „Wechsel an der UHS“, „Pause beginnt“, „Pause endet“) und
   Stand („offen“, „vollzogen“, „keine Schicht“). Liegt der Zeitpunkt nicht heute, nennt der Knopf
   auch das Datum.
2. An einer Einheit „Ablösung vollziehen“ wählen: Es öffnet sich derselbe Dialog wie auf der Karte
   der Schicht (Ablauf „Den Wechsel laut Plan vollziehen“).
3. An einer UHS oder in der Pause „Wechsel vollziehen“ wählen: Es öffnet sich der Wechsel des
   Blocks (Abläufe „An der UHS wechseln“ und „In der Pause wechseln“). Ein vollzogener Wechsel
   steht dort mit „Wechsel ansehen“ und lässt sich zurücknehmen.

Der Hinweis „Ablösung steht an“, der Alarm „Ablösung fällig“ und der Hinweis „Wechsel fällig“
eines Zeitpunkts führen mit „Öffnen“ direkt zu diesem Knopf.

### Einen Schichtplan einlesen

Für Einsatzverwaltung und Führungspersonal mit Freigabe des Moduls Personal, wenn der Plan schon in
einer Tabelle steht, etwa aus der Helferplanung der Gliederung:

1. In der Ansicht „Schichtplan“ unter „Mehr“ „Schichtplan einlesen“ wählen.
2. „Datei wählen“ und die Tabelle als Excel (`.xlsx`) oder CSV wählen. Wie sie aufgebaut ist,
   zeigt die „Beispieldatei“ (CSV oder Excel) und der Abschnitt „Format der Schichtplan-Datei“
   weiter unten.
3. Die Vorschau prüfen. Oben steht, was sich ändert, etwa „10 Schichten neu“ und „7 Helfer neu“.
   Unter „Posten“ steht je Posten der Datei, wohin er geht: „Gefunden“ ist eine bestehende
   Einheit oder UHS, „Neu“ legt sie an, „Unsicher“ heißt, dass mehrere passen. Die Auswahl daneben
   ändert das Ziel; eine neue Einheit kann aus einer Einheitenvorlage kommen. Unter „Personen“
   steht ebenso, wer gefunden ist; „Neu als Helfer“ legt die Person als Helfer des Plans an.
4. Fehler und Hinweise stehen mit ihrer Zeile in der Datei. Solange es Fehler gibt, ist
   „Übernehmen“ gesperrt; dann die Datei berichtigen und über „Andere Datei“ neu wählen. Eine
   Schicht über 24 Stunden ist ein Hinweis, etwa „Die Schicht dauert 30 h“: bitte prüfen, ob
   Beginn und Ende stimmen.
5. „Übernehmen“ schreibt den Plan. Danach stehen die Blöcke im Raster und die neuen Helfer in der
   Leiste „Personen“ unter „Helfer“.

Dieselbe Datei kann später noch einmal eingelesen werden, etwa mit nachgemeldeten Helfern: Was
schon im Plan steht, bleibt, nur Neues kommt dazu. Ist nichts neu, steht „Keine Änderungen“.

### Helfer des Plans führen

Für Einsatzverwaltung und Führungspersonal mit Freigabe des Moduls Personal. Helfer sind Personen ohne
Stammdatensatz, die nur in diesem Plan stehen, etwa von einer anderen Organisation:

1. In der Ansicht „Schichtplan“ „Helfer“ wählen. Statt des Rasters steht die Liste der Helfer des
   Plans; die Zahl am Knopf nennt, wie viele es sind.

   ![Helferliste des Schichtplans mit Mia Beispiel (DRK OV Nord) und Jonas Keller (DLRG Musterstadt)](../bilder/abloesung/helfer.png)

2. „Helfer anlegen“ wählen, „Name“ eintragen, optional „Organisation“, „Telefon“ und
   „Qualifikationen“, und „Anlegen“ wählen.
3. „Bearbeiten“ und „Löschen“ stehen in der Zeile des Helfers. Ein gelöschter Helfer verschwindet
   aus allen Blöcken; die Rückfrage nennt, aus wie vielen.
4. Erneut „Helfer“ wählen, um zum Raster zurückzukehren. Ein neuer Helfer steht sofort in der
   Leiste „Personen“ unter „Helfer“ und lässt sich auf einen Block ziehen.

Ein eingelesener oder aus einer Planung übernommener Helfer zeigt „Kennung“ und „Herkunft“; beide
lassen sich nicht ändern. Ohne Freigabe des Moduls Personal steht statt der Liste „Modul Personal
gesperrt“, ohne Schreibrecht am Einsatz lässt sie sich nur lesen.

### Den Schichtplan drucken

Für Einsatzverwaltung und Führungspersonal:

1. In der Ansicht „Schichtplan“ im Kopf der Seite „Druckansicht“ wählen; auf schmalen Bildschirmen
   steht der Punkt unter „Weitere“. Die „Schichtplan – Druckansicht“ öffnet sich.
2. Unter „Blätter“ wählen, was gedruckt wird: „Je Posten“ gibt einen Aushang je Einheit oder UHS
   mit den Schichten in Zeitfolge und den eingeteilten Personen, „Je Person“ einen Schichtzettel
   je Person mit ihren Schichten, dem Posten und wer dort mit ihr eingeteilt ist.
3. Unter „Blatt“ einen einzelnen Posten oder eine einzelne Person wählen, oder alle Blätter
   lassen („Alle Posten“, „Alle Personen“).
4. „Drucken / als PDF“ wählen. Jedes Blatt beginnt auf einer neuen Seite und trägt einen eigenen
   Druckkopf, damit es einzeln aushängen oder ausgegeben werden kann.

Die Druckansicht ist ein fester Stand: Änderungen am Plan holt „Neu laden“. „Zurück zum
Schichtplan“ führt zur Ansicht zurück.

### Den Schichtplan als Excel ausgeben

Für alle, die die Ablösung sehen und das Modul Personal freigegeben haben, auch im
abgeschlossenen Einsatz:

1. In der Ansicht „Schichtplan“ im Kopf der Seite „Excel“ wählen (auf schmalen Bildschirmen unter
   „Weitere“). Die Zeiten stehen dann in der Schreibweise des Einsatzes; der Pfeil neben „Excel“
   bietet „Taktisch“ und „Datum und Uhrzeit“, unter „Weitere“ stehen beide als eigene Einträge.
2. Die Mappe wird als Datei gespeichert, etwa `schichtplan-stadtfest-2027-06-26.xlsx`. Der Name
   folgt dem Einsatz und dem Tag des Abrufs.

Scheitert der Abruf, steht der Grund unter den Knöpfen; der nächste Versuch nimmt ihn weg. Ohne das
Modul Personal ist „Excel“ gesperrt und nennt den Grund in Klammern. Was in der Mappe steht, beschreibt
der Abschnitt „Die Excel-Mappe“ weiter unten.

## Hintergrund

### Fälligkeit und Hinweise

Fällig ist eine Schicht bei Beginn plus Schichtlänge. Die Schichtlänge liegt zwischen einer halben
Stunde und 168 Stunden und erscheint als Dauer, etwa „8 h“ oder „7 h 30 min“. Vor der Fälligkeit erscheint der Hinweis „Ablösung steht an“, 30 Minuten vorher,
wenn das Schichtmodell des Einsatzes nichts anderes vorgibt, bei
Fälligkeit der Alarm „Ablösung fällig“, jeweils mit Einheit und Uhrzeit der Fälligkeit, etwa
„Florian 1, 1530“ (bei „Datum und Uhrzeit“ „Florian 1, 15:30“), und „Öffnen“ zu dieser Schicht auf der Seite Ablösung. Die Zahl am Modul in der Seitenleiste zählt
die Schichten, die bald fällig oder überfällig sind; solange sie etwas zählt, öffnet das Modul
dort die Ansicht „Laufend“, auch im Sanitätsdienst. Der Überblick führt die Fälligkeiten als
Marken.

Ist zwei Stunden vor der Fälligkeit noch keine ablösende Einheit geplant, kommt der Hinweis
„Keine ablösende Einheit geplant“, ebenfalls mit Einheit und Uhrzeit der Fälligkeit. Wie lange
vorher, legt der Planungsvorlauf des Schichtmodells fest. Er kommt einmal; ändert sich die
Fälligkeit, kommt er zur neuen Zeit. Ist eine Einheit oder ein Besatzungswechsel geplant oder
steht im nächsten Block laut Plan jemand, kommt er nicht; endet der Posten laut Plan, auch nicht.
Wird die Planung
aufgehoben oder entfällt sie, steht er wieder an, solange seine Zeit noch nicht vorbei ist. Er
ändert die Einstufung der Karte nicht.

Alle drei bekommen alle, die das Modul Ablösung sehen, je Fälligkeit einmal; „Ablösung steht an“
laut Plan je Zeitpunkt einmal (Abschnitt „Ein Hinweis je Zeitpunkt“). Die Hinweise kann
jede Person unter „Benachrichtigungen“ abschalten, den Alarm „Ablösung fällig“ nicht (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). In den Erinnerungen steht die
Ablösung zwar, meldet sich aber nicht noch einmal als „Erinnerung fällig“.

### Fälligkeit laut Plan

Hat die Einheit einer Schicht Blöcke im Schichtplan, ist sie fällig, wenn ihr Block endet oder der
nächste beginnt, sobald die Schicht in einem Block läuft oder der Plan früher wechselt als die
Schichtlänge. Später als die Schichtlänge schiebt der Plan eine Schicht nie. Wer einen Block
verschiebt, verlängert oder löscht, verschiebt damit Fälligkeit, Vorwarnung und Planungshinweis;
die Fälligkeit einer solchen Schicht ändert nur der Block. Fällt der letzte Block weg, gilt wieder
die Schichtlänge.

Wer laut Plan wechselt, gehört bis zu 15 Minuten vor dem nächsten Block schon zu ihm: Die
Folgeschicht ist dann zum Ende dieses Blocks fällig. Die Rücknahme legt die Besatzung zurück; wer
erst mit dem Wechsel in den Einsatz kam, bleibt im Einsatz, ohne Einheit.

### Ein Hinweis je Zeitpunkt

Schichten, die laut Plan zum selben Zeitpunkt fällig sind, melden sich gemeinsam: je Zeitpunkt
einmal „Ablösung steht an“, etwa mit „15 Wechsel um 1400“, statt je Schicht. Zum Zeitpunkt selbst
kommt kein zweiter Hinweis; offen bleibt der Wechsel in der Leiste über dem Schichtplan. Nur eine
Schicht, die erst nach ihrer Vorwarnzeit dazukam, meldet „Ablösung fällig“ für den Zeitpunkt. Wechselt um diese Zeit nur eine Einheit, nennt der Hinweis sie wie gewohnt („Florian 1,
1400“). Gezählt werden die Einheiten, deren Block zu diesem Zeitpunkt beginnt oder endet; die Zahl
steht beim Lesen fest, ein später verschobener Block ändert sie. Wechselt zum selben Zeitpunkt
auch eine UHS oder beginnt oder endet eine Pause, zählt die Zeile sie mit, etwa „RTW 1, 1 UHS,
1 Pause, 1400“ oder „2 Einheiten, 2 Pausen, 1400“; einen eigenen Hinweis „Wechsel fällig“ bekommt
der Zeitpunkt dann nicht (Abschnitt „Wechsel an der UHS und in der Pause“). Schichten nach
Schichtlänge melden sich weiter einzeln.

Kommt eine Schicht später zu einem Zeitpunkt hinzu, etwa weil ein Block verschoben wurde, zählt der
noch offene Hinweis sie mit. Ist er schon quittiert, kommt er für sie noch einmal. Beginnt der
nächste Block bis zu 15 Minuten nach dem Ende des vorigen, gehört der Wechsel zum Ende des vorigen
Blocks, auch wenn die Schicht selbst erst zum Beginn des nächsten fällig ist.

Die Leiste zeigt die Zeitpunkte der nächsten 24 Stunden und die der letzten 12 Stunden, an denen
noch etwas offen ist. „keine Schicht“ heißt: Die Einheit hat zu diesem Zeitpunkt keine laufende
Schicht laut Plan, in der Ablösung ist nichts zu vollziehen. „vollzogen“ steht auch dort, wo der
Posten endet und die Einheit abgezogen ist.

### Änderungen anderer im Schichtplan

Was andere am Schichtplan ändern, erscheint ohne Neuladen. Neue und geänderte Blöcke stehen sofort
in ihrer Zeile, sofern die Zeile schon zu sehen ist. Neue Posten, entfallene Posten und eine geänderte Reihenfolge warten dagegen,
solange die Maus über dem Schichtplan bewegt wurde und ihn nicht verlassen hat, der Fokus darin liegt, ein Block oder eine Person
gezogen wird oder ein Dialog oder das Kontextmenü eines Blocks offen ist (nach dem Schließen noch bis zur nächsten
Bewegung, zum nächsten Klick oder zur nächsten Taste); sonst rückten die Zeilen unter dem Zeiger
weg. Ein Hinweis über dem Raster nennt, was wartet, etwa „1 neuer Posten · Reihenfolge geändert“,
und „anzeigen“ übernimmt es. Ein entfallener Posten steht bis dahin als leere Zeile mit
„(entfallen)“; in ihr lässt sich nichts anlegen. Auf dem Handy steht der Hinweis kurz, etwa
„1 neu“.

### Wechsel an der UHS und in der Pause

An der UHS bekommt, wer kommt, die UHS, und wer geht, verliert sie; die Einheit einer Kraft bleibt
dabei, wie sie ist. Wer ohne Einheit kommt, bekommt in der Kräfte-Zeitachse ein Eintreffen, wer
ohne Einheit geht, eine Ablösung; wer zu einer Einheit gehört, folgt deren Zeitachse.

Welcher Status „Pause“ ist, legen die Stammdaten fest (Schalter „Pause im Schichtplan“ am
Personal-Status). Trägt ihn keiner, lässt sich keine Pause beginnen; eine begonnene Pause lässt
sich trotzdem beenden. Das Ende gibt nur
zurück, wer dann noch „Pause“ trägt; wer zwischendurch einen anderen Status bekam, behält ihn.
Wer beim Beginn schon „Pause“ trug, bekommt den Status vor seiner eigenen Pause zurück. Ist der
nicht bekannt, etwa weil die Kraft schon mit „Pause“ in den Einsatz kam, bleibt sie in Pause; das
Ende nennt sie unter „Von Hand prüfen“ und im Einsatztagebuch. Hält ein anderer Pausenblock, der
noch nicht beendet ist, ihre Pause, kommt sie nicht mit: Unter „Schon in Pause“ steht dann „Pause
bis …“, und ihre Pause endet mit jenem Block. Die Rücknahme eines Beginns lässt, wer schon vorher
„Pause“ trug, in Pause. Ein
Block mit begonnener Pause lässt sich erst löschen oder in eine andere Zeile schieben, wenn die
Pause beendet oder ihr Beginn zurückgenommen ist.

Jeder Block wechselt einmal je Art: an der UHS einmal, in der Pause einmal zum Beginn und einmal
zum Ende. Ist ein Wechsel zurückgenommen, lässt sich dieselbe Art erneut vollziehen. Die Rücknahme legt nur zurück, was noch so steht, wie der Wechsel es hinterließ; den
Beginn einer Pause erst, wenn ihr Ende zurückgenommen ist. Ist der Pausenblock gelöscht oder in
eine andere Zeile geschoben, lassen sich seine Wechsel nicht mehr zurücknehmen. Wer seither an einer UHS erneut gewechselt hat, bleibt bei der Rücknahme, wo er ist. Wer erst mit dem Wechsel in den
Einsatz kam, bleibt im Einsatz. Jeder Wechsel und jede Rücknahme steht im Einsatztagebuch, etwa
„Wechsel UHS «Markt»: Geht «Anna». Kommt «Ben». Bleibt «Dana».“

Zur geplanten Zeit eines Wechsels an einer UHS und eines Beginns oder Endes einer Pause bekommen
alle, die das Modul Ablösung sehen, den Hinweis „Wechsel fällig“, je Zeitpunkt einmal für alles,
was dort wechselt, etwa „1 UHS, 1 Pause, 1400“. „Öffnen“ führt zum Knopf des Zeitpunkts unter
„Wechsel laut Plan“. Eine Vorwarnung gibt es dafür nicht. Wechselt zum selben Zeitpunkt laut Plan
auch eine Einheit, meldet sich der Zeitpunkt nur über „Ablösung steht an“ oder „Ablösung fällig“
(Abschnitt „Ein Hinweis je Zeitpunkt“). Liegt ein Zeitpunkt schon länger als eine Stunde zurück,
etwa nach einem Neustart des Servers oder bei einem nachträglich geplanten Block, meldet er sich
nicht mehr; die Leiste zeigt ihn weiter als „überfällig“. Sind alle Wechsel an UHS und Pause des
Zeitpunkts vollzogen, ist der Hinweis für alle erledigt.

### Hinweise zur ablösenden Einheit

Ist für eine Schicht eine ablösende Einheit geplant, bekommen alle, die das Modul Ablösung sehen,
einen Hinweis mit dezentem Ton, wenn diese Einheit

- alarmiert wird („Ablösende Einheit alarmiert“),
- eintrifft („Ablösende Einheit eingetroffen“),
- am Bereitstellungsraum eingebucht wird („Ablösende Einheit im Bereitstellungsraum
  eingetroffen“),
- dort abgerufen wird („Ablösende Einheit abgerufen“) oder
- ihre Alarmierung oder ihr Eintreffen in der Kräfte-Zeitachse gestrichen wird („Alarmierung der
  ablösenden Einheit gestrichen“, „Eintreffen der ablösenden Einheit gestrichen“); der frühere
  Hinweis gilt dann nicht mehr.

Die Zeile darunter nennt beide Einheiten, etwa „Ablösung für Rettungsstaffel: 2. Rettungsstaffel“;
„Öffnen“ führt zur Schicht. Sie nennt die Einheit, um die es beim Hinweis ging, auch nach einem
Umplanen oder einer entfallenen Planung. Ist diese Einheit inzwischen gelöscht, nennt die Zeile nur
die abzulösende Einheit. Hinweise aus älteren Versionen nennen die gerade geplante Einheit, und
ist keine mehr geplant, nur die abzulösende. Wer das Ereignis selbst ausgelöst hat, bekommt keinen Hinweis.
Alarmiert und eingetroffen zählen nur am Anfang ihres Einsatzabschnitts in der
Kräfte-Zeitachse, auch als Nachtrag; ein Nachtrag in einen abgeschlossenen Abschnitt und seine
Streichung melden nichts.

Ist ein Verband geplant, zählen auch seine Untereinheiten. Wird etwa seine erste Staffel
alarmiert, kommt der Hinweis „Ablösende Einheit alarmiert“ mit der Zeile „Ablösung für
Rettungsstaffel: Verband Nord (durch 1. Staffel)“. Jede weitere Staffel, die danach alarmiert wird,
meldet nichts mehr; das gilt genauso für das Eintreffen, den Bereitstellungsraum und den Abruf.
Einheiten, die beim Abruf mitgehen, melden nie eigens. „… gestrichen“ kommt erst, wenn im Verband
keine Einheit mehr alarmiert bzw. eingetroffen ist.

Wird die geplante Einheit aufgelöst oder entlassen, entfällt die Planung: die Karte zeigt keine
geplante Ablösung mehr, das Einsatztagebuch hält „Planung der ablösenden Einheit entfallen“ fest,
und die Leser bekommen den Hinweis „Planung der ablösenden Einheit entfallen“. Danach steht der
Hinweis „Keine ablösende Einheit geplant“ wieder an. Bleibt kein Ablöser geplant, nennt die Karte
den Grund, etwa „Planung entfallen · 2. Rettungsstaffel aufgelöst“, bis wieder eine Einheit
geplant ist.

Wird die Entlassung, mit der die Planung entfiel, in der Kräfte-Zeitachse gestrichen, ist die
Einheit wieder geplant: sie reiht sich hinter einem noch geplanten Ablöser ein, der Vermerk an der
Karte verschwindet, das Einsatztagebuch hält „Planung der ablösenden Einheit wiederhergestellt“
fest, und die Leser bekommen den gleichnamigen Hinweis. Das gilt nur, solange niemand die Planung
der Schicht inzwischen von Hand geändert hat, die Schicht noch läuft und die Einheit nicht schon
an einer anderen Schicht geplant ist. Wird nur die Zeit der Entlassung berichtigt, bleibt die
Planung entfallen, und es kommt kein weiterer Hinweis.

### Sprung zur Schicht

„Öffnen“ in einem Hinweis der Ablösung (Vorwarnung, Fälligkeit, „Keine ablösende Einheit
geplant“ und die Hinweise zur ablösenden Einheit) öffnet die Seite Ablösung in der Ansicht, in der
die Schicht steht: „Laufend“, sonst „Vergangen“ mit „Abgelöst“ oder „Beendet“. Die Karte rückt ins
Bild und ist acht Sekunden lang hervorgehoben, ohne zu blinken; eine überfällige Karte behält
dabei ihre rote Fläche. Warten neue Schichten noch hinter dem Hinweis über der Liste, reiht der
Sprung sie ein. Fasst ein Hinweis mehrere zusammen, führt er nur zur Seite.

### Stand der ablösenden Einheit an der Karte

Der Stand an der Karte kommt aus der Kräfte-Zeitachse der geplanten Einheit, aus ihrem offenen
Einsatzabschnitt: „alarmiert“ mit der Alarmierung, „eingetroffen“ mit dem Eintreffen, in Klammern
der Bereitstellungsraum, solange sie dort steht. Mehrere geplante Einheiten stehen in derselben
Zeile, mit „;“ getrennt; reicht der Platz nicht, endet die Zeile mit „…“, und der ganze Text steht
im Tooltip. Ändert sich der Stand, während die Seite offen ist, zieht die Zeile nach, ohne dass die
Karte wächst.

Den Stand sieht nur, wer das Modul Einheiten sieht; den Namen des Bereitstellungsraums nur, wer
auch das Modul Bereitstellungsräume sieht. Die Warnungen zur Planung stehen in der Farbe für
Achtung, nicht in Rot; sie ändern die Einstufung der Karte nicht, und die Planung gilt trotzdem.

### Vorgabe des Einsatzes und Schichtmodelle

Woher die Schichtlänge einer Schicht kommt, folgt einer festen Reihenfolge: ein eigener Wert der
Schicht, sonst die Vorgabe des Abschnitts, sonst die Vorgabe des Einsatzes. Die Vorgabe des
Einsatzes ist die Kopie eines Schichtmodells. Ein neuer Einsatz bekommt das Schichtmodell seiner
Einsatz-Vorlage, wenn sie eines vorgibt, sonst das Schichtmodell, das die Organisation als Vorgabe
führt; hat keine von beiden eines, hat auch der Einsatz keine Vorgabe. Der Dialog „Neuen Einsatz
anlegen“ nennt es unter den Feldern, etwa „Schichtmodell: 12-h-Schicht (Vorgabe Vorlage)“ oder
„Schichtmodell: Sanitätsdienst 6 h (Vorgabe)“.

Ein Schichtmodell gibt eine feste Schichtlänge vor oder feste Wechselzeiten, etwa 06:00 und 18:00
mit vier Stunden Mindestdauer. Bei Wechselzeiten ist die Schicht zum ersten Wechsel fällig, zu dem
die Einheit mindestens die Mindestdauer im Einsatz ist, gerechnet in der Zeitzone des Einsatzes,
sonst der Organisation: wer um 13:42 beginnt, ist um 18:00 fällig, wer um 15:00 beginnt, um 06:00
am Folgetag. Die Karte nennt dann die Uhrzeit, etwa „Wechselzeit 1800 (Einsatz)“, nie eine
Dauer. Das Schichtmodell legt auch fest, wie lange vorher der Hinweis kommt.

Gesetzt wird die Vorgabe des Einsatzes in den Einstellungen des Einsatzes, Reiter „Ablösung“; die
Schichtmodelle der Organisation und das Schichtmodell einer Einsatz-Vorlage pflegt die Verwaltung
(Kapitel [Stammdaten](stammdaten.md)).
Ändert sich die Vorgabe des Einsatzes, rechnen die Schichten neu, die ihr folgen; Schichten mit
eigener Schichtlänge oder nach der Vorgabe ihres Abschnitts bleiben. Ändert jemand das Schichtmodell in
den Stammdaten oder löscht es, bleibt der laufende Einsatz unberührt.

Auf schmalen Bildschirmen im Handschuh-Betrieb kürzt die Karte die Herkunft in Klammern mit „…“,
wenn der Platz nicht reicht; der Wert der Schichtlänge bleibt ganz stehen.

### Eine Schicht je Einheit

Je Einheit läuft höchstens eine Schicht. „Schicht beginnen“ bietet deshalb nur Einheiten ohne
laufende Schicht an.

### Vollzug mit mehreren Ablösern

Eine Schicht kann von bis zu acht Einheiten abgelöst werden, etwa wenn zwei Staffeln eine Gruppe
ersetzen. Jede bekommt mit dem Vollzug ihre eigene Folgeschicht. Löst ein Verband ab, bekommt nur
seine oberste Einheit eine Folgeschicht; steht eine seiner Untereinheiten ebenfalls in der Liste,
läuft sie in dieser Schicht mit („gilt auch für:“).

Hat eine ablösende Einheit schon eine eigene laufende Schicht, übernimmt der Vollzug diese
Schicht als Folgeschicht, ob die Einheit geplant war oder nicht. So kommt es, wenn sie ungeplant
eingetroffen ist und ihre Schicht mit dem Eintreffen begann, oder wenn jemand ihre Schicht von
Hand begonnen hat. „Im Einsatz seit“, Fälligkeit und Erinnerungen bleiben, das Einsatztagebuch
nennt „Laufende Schicht übernommen“. Die Rücknahme lässt diese Schicht weiterlaufen und löst sie
nur von der abgelösten. Scheitern lässt den Vollzug nur eine Einheit, die schon die Folgeschicht
einer anderen Ablösung führt; dann ändert sich nichts. „Ablösende Einheiten“ bietet eine solche
Einheit nicht an.

Eine als Ablöser geplante Einheit beginnt mit ihrem Eintreffen keine eigene Schicht, ebenso wenig
die Untereinheiten eines geplanten Verbands.

### Besatzungswechsel

Beim Besatzungswechsel bleiben die Einheit, ihr Fahrzeug und ihr Abschnitt; die Folgeschicht
läuft an derselben Einheit weiter, ihre Untereinheiten laufen wie vorher darin mit. Die bisherige
Besatzung sind alle Personen, die beim Vollzug der Einheit oder einer dieser Untereinheiten
zugeordnet sind. Sie verlassen ihre Einheit, ein Fahrzeug dieser Einheiten und eine Führung dort
und bleiben im Einsatz, ohne Einheit. Die neue Besatzung kommt in die Einheit selbst oder, mit
„Verteilen“, in eine dieser Untereinheiten und auf ein Fahrzeug dieser Einheiten; ohne
gewähltes Fahrzeug behält eine Person ihres. Das Einsatztagebuch nennt die Verteilung, wo sie
abweicht, etwa „Neue Besatzung: «Cora Neu» (Gruppe 1, Florian 1-44), «Dirk Neu».“ Eine Person,
die eine andere Einheit führt, lässt sich nicht wählen, bis sie die Führung dort abgibt.

Ein geplanter Besatzungswechsel prüft die Personen schon beim Planen. Wer bis zum Vollzug
entlassen ist oder nicht mehr wählbar, fehlt in der Vorbelegung.

Die Rücknahme legt jede Person zurück, solange sie noch so steht, wie der Wechsel sie hinterlassen
hat, auch aus der Untereinheit und vom Fahrzeug, auf die sie verteilt wurde; wer danach von Hand
umgehängt wurde, bleibt dort. Der Besatzungswechsel braucht die Module
Einheiten und Personal; fehlt eines, steht „Besatzungswechsel“ gesperrt mit „Modul Einheiten
gesperrt“ bzw. „Modul Personal gesperrt“. Einsatzdauer und Ruhezeit je Person rechnet die Ablösung
nicht; sie stehen in der Kräfte-Zeitachse.

### Abschnitt übergeben

Mit „Abschnitt übergeben“ werden die ablösenden Einheiten dem Abschnitt der abgelösten Einheit
unterstellt, bei einem Verband nur seine oberste Einheit; die abgelöste Einheit steht danach ohne
Abschnitt, bis sie neu eingeteilt wird. Das Einsatztagebuch nennt „Abschnitt … an … übergeben“.
Die Rücknahme gibt jeder Einheit ihren alten Abschnitt zurück, sofern sie inzwischen nicht von
Hand anders eingeteilt wurde. Die Option braucht das Modul Einheiten; fehlt es der Person, steht
sie gesperrt mit „Modul Einheiten gesperrt“, und der Vollzug ohne sie geht weiter.

### Verbleib nach dem Vollzug

„Danach“ legt fest, was mit der abgelösten Einheit geschieht; mit ihr gehen die Untereinheiten,
die in ihrer Schicht mitlaufen.

- **In Ruhe:** Ihr Einsatzabschnitt endet mit der Ablösung, sie bleibt im Einsatz.
- **Bereitstellungsraum:** Wie „In Ruhe“, dazu tritt sie in den gewählten Raum ein und steht dort
  bereit, bis sie abgerufen wird. Zur Wahl stehen nur aktive Räume. Ist der Raum inzwischen
  aufgelöst oder steht die Einheit schon in einem Raum, scheitert der Vollzug mit dem Grund, und
  nichts ändert sich. Die Wahl braucht das Modul Bereitstellungsräume; fehlt es der Person, steht
  unter dem Feld „Modul Bereitstellungsräume gesperrt“, und nur „In Ruhe“ und „Entlassen“ sind
  wählbar.
- **Entlassen:** Ihr Einsatzabschnitt endet mit der Entlassung statt der Ablösung. Die Schicht
  zählt als abgelöst, nicht als beendet.

Steht eine ablösende Einheit beim Vollzug in einem Bereitstellungsraum, ruft der Vollzug sie
dort ab und lässt sie ausrücken; war sie schon abgerufen, tritt sie nur aus. Dafür braucht es das
Modul Bereitstellungsräume nicht.

Nach der Rücknahme gilt wieder die Planung von vor dem Vollzug: die geplanten ablösenden
Einheiten, auch wenn der Vollzug andere oder keine nannte, bzw. der geplante Besatzungswechsel.

Die Rücknahme legt auch das zurück, solange es noch so steht, wie der Vollzug es hinterlassen
hat: Die abgelöste Einheit verlässt den Raum wieder, die Entlassung wird gestrichen, und eine
abgerufene ablösende Einheit tritt wieder in ihren Raum ein, sofern der Raum noch aktiv ist.
Wurde die abgelöste Einheit inzwischen aus dem Raum abgerufen, bleibt der Raum, wie er ist.

### Schicht beginnt mit dem Eintreffen

Hat der Einsatz oder der Abschnitt einer Einheit eine Vorgabe, beginnt ihre Schicht von selbst,
sobald die Einheit eintrifft: über einen Status mit der Marke „Eintreffen“, ein nachgetragenes
Eintreffen in der Kräfte-Zeitachse oder das Eintreffen am Bereitstellungsraum. „Im Einsatz seit“
ist dann der Zeitpunkt des Eintreffens, die Schichtlänge kommt aus der Vorgabe (die des Abschnitts vor
der des Einsatzes). Das Einsatztagebuch nennt das mit „mit dem Eintreffen begonnen“. Ohne Vorgabe
beginnt keine Schicht von selbst; dann bleibt „Schicht beginnen“ von Hand. Ist die Einheit schon
als ablösende Einheit geplant, auch als Teil eines geplanten Verbands, beginnt ihre Schicht erst
mit dem Vollzug der Ablösung.

Gehört eine Einheit zu einem Verband, dessen Einheit schon eine laufende Schicht hat, bekommt sie
mit ihrem Eintreffen keine eigene: sie läuft in der Schicht des Verbands mit. Die Karte des
Verbands nennt sie unter „gilt auch für:“, unter „Ohne Schicht“ steht sie nicht. Wer für sie
trotzdem eine eigene Schicht braucht, beginnt sie von Hand.

Wie eine Schicht begann, steht an der Karte vor der Uhrzeit: „im Einsatz seit“ heißt von Hand
begonnen, „seit Eintreffen“ mit dem Eintreffen, „Folgeschicht seit“ mit dem Vollzug der Ablösung
ihres Vorgängers. Wird der Beginn einer mit dem Eintreffen begonnenen Schicht geändert, heißt es
danach „im Einsatz seit“; eine Folgeschicht bleibt Folgeschicht. Schichten aus der Zeit vor dieser
Kennzeichnung zeigen „im Einsatz seit“, außer Folgeschichten.

Wird das Eintreffen, mit dem eine Schicht von selbst begann, in der Kräfte-Zeitachse gestrichen,
verschwindet die Schicht samt ihren Erinnerungen; das Einsatztagebuch hält „mit dem Eintreffen
gestrichen“ fest. Ein neu erfasstes Eintreffen beginnt dann eine neue Schicht zur richtigen Zeit.
War an der Schicht schon eine ablösende Einheit oder ein Besatzungswechsel geplant, entfällt die
Planung mit, und die Führung bekommt „Planung der ablösenden Einheit entfallen“, ohne Zeile mit
den Einheiten, weil es die Schicht nicht mehr gibt; die Namen stehen im Einsatztagebuch. Wird die Zeit des
Eintreffens nur berichtigt, bleibt die Schicht samt Planung und wandert mit: „Im Einsatz seit“,
Fälligkeit und Erinnerungen folgen der neuen Zeit. Die Schicht bleibt in beiden Fällen stehen, wie
sie ist, wenn ihr Beginn oder eine eigene Schichtlänge von Hand gesetzt wurde oder ein Vollzug sie
übernommen hat.

### Schicht endet mit der Entlassung

Wird eine Einheit entlassen (Status mit der Marke „Entlassung“ oder nachgetragen), endet ihre
laufende Schicht ohne Ablösung, und ihre Erinnerungen fallen weg: eine entlassene Einheit meldet
nie „Ablösung fällig“. Die Schicht steht danach unter „Vergangen“, „Beendet“ mit „beendet ·
entlassen“ und der Uhrzeit. Wird diese Entlassung in der Kräfte-Zeitachse wieder gestrichen, läuft
die Schicht weiter wie zuvor. Wird ihre Zeit berichtigt, endet die Schicht zur neuen Zeit; das
Einsatztagebuch hält dazu „läuft wieder“ und „mit der Entlassung beendet“ fest. Wird eine Einheit
aufgelöst, endet ihre Schicht ebenso („beendet · aufgelöst“); sie bleibt als Nachweis erhalten.
Nur wer eine ganze Einheit über „Entlassen“ aus dem Einsatz nimmt und das zurücknimmt, bekommt
auch ihre Schicht zurück.

Endet die Schicht eines Verbands mit seiner Entlassung, laufen seine Untereinheiten nicht mehr in
ihr mit. Sind sie selbst noch im Einsatz, stehen sie danach unter „Ohne Schicht“.

### Wer unter „Ohne Schicht“ steht

Im Einsatz ist eine Einheit, deren letzter Einsatzabschnitt in der Kräfte-Zeitachse offen ist: sie
ist alarmiert oder eingetroffen und weder entlassen noch abgelöst. Unter „Ohne Schicht“ steht sie,
solange sie weder eine eigene laufende Schicht hat noch in der Schicht ihres Verbands mitläuft.
Aufgelöste Einheiten fehlen. Ein geplanter Ablöser steht dort ohne „Schicht beginnen“: seine
Schicht beginnt mit dem Vollzug der Ablösung. Beginnt jemand trotzdem über „Schicht beginnen“ im
Seitenkopf eine eigene, übernimmt der Vollzug sie als Folgeschicht, wie unter „Vollzug mit mehreren
Ablösern“ beschrieben.

Die Ansicht braucht Einheiten und Kräfte-Zeitachse und damit das Modul Einheiten. Fehlt es der
Person, steht „Ohne Schicht“ gesperrt mit „Modul Einheiten gesperrt“, ein Sprung dorthin zeigt
„Laufend“, und der Überblick nennt keine Zahl ohne Schicht. Der Grund steht auch sichtbar unter der
Ansichtsleiste. „Schicht beginnen“ ist dann gesperrt: ohne die Einheiten gibt es keine zur Wahl.
Beim Vollziehen und unter „Ablösung planen“ bietet „Ablösende Einheiten“ dann nur die schon
geplanten, darunter steht „Modul Einheiten gesperrt“; eine Planung lässt sich so noch aufheben. Die
gewählte Ansicht steht in der Adresse der Seite; ein Lesezeichen und der Weg zurück im Browser
treffen sie wieder.

Kommt eine Einheit ohne Schicht hinzu, während die Ansicht offen ist, zählt die Zahl sie sofort mit;
die gezeigten Zeilen bleiben, wo sie sind, und ein Hinweis über der Liste nennt die neue, bis
„anzeigen“ sie einreiht (auf dem Handy der Knopf „1 neu“). Bekommt eine Einheit eine Schicht, fällt
ihre Zeile sofort weg. Dasselbe gilt für neue Schichten unter „Laufend“.

### Zusammenhang mit der Kräfte-Zeitachse

Der Vollzug schreibt an der abgelösten Einheit das Ereignis „Ablösung“ in die Kräfte-Zeitachse, mit
dem ihr Einsatzabschnitt endet, ebenso an jeder Untereinheit, die in ihrer Schicht mitläuft, und
an deren Personen; die Rücknahme streicht alle wieder. Ein Besatzungswechsel schreibt stattdessen
nur an Personen: die bisherige Besatzung bekommt „Ablösung“, die neue „Eintreffen“; die Einheit
behält ihren Einsatzabschnitt. Mit „Danach: Entlassen“ steht an der abgelösten Einheit, den
mitlaufenden Untereinheiten und deren Personen „Entlassung“ statt „Ablösung“. Beides steht nur
an Einheiten, die gerade im Einsatz sind; ohne offenen Einsatzabschnitt bleibt ihre Zeitachse, wie sie
ist. Diese Ereignisse
lassen sich nicht
von Hand streichen (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)). Umgekehrt beginnt das
Eintreffen einer Einheit ihre Schicht, und ihre Entlassung beendet sie (siehe oben). Wird die Zeit
des Eintreffens berichtigt, wandert eine mit ihm begonnene Schicht mit; wurde ihr Beginn von Hand
geändert, bleibt er, wo er war.

### Einsatztagebuch

Das Einsatztagebuch hält den Beginn einer Schicht (auch mit dem Eintreffen), Änderungen an
Schichtlänge und Planung, eine entfallene Planung, jeden Vollzug mit Einheit, ablösenden Einheiten,
übernommener Schicht, übergebenem Abschnitt, Verbleib, Abruf aus dem Bereitstellungsraum und
Zeitpunkt, beim Besatzungswechsel mit alter und neuer Besatzung, jede Rücknahme, das Ende mit der Entlassung und eine mit dem Eintreffen gestrichene Schicht fest. Eine Änderung der Vorgabe eines Abschnitts oder des Einsatzes steht
dort als Entscheidung.

### Aushang und Schichtzettel

Der Aushang nennt je Schicht Zeit, eingeteilte Personen (bei Helfern mit Organisation) und offene
Plätze, dazu die Qualifikationen der Personen; hat am Posten niemand eine, entfällt die Spalte.
Ist das Soll an allen Schichten eines Postens gleich, steht es im Druckkopf, sonst je Schicht in
der Spalte „Soll“. Pausen und Befunde stehen nicht auf dem Aushang.

Der Schichtzettel führt auch die Pausen als Zeile; der „Umfang“ im Druckkopf zählt Schichten und
Stunden ohne Pausen. Organisation und Telefon stehen nur bei Helfern des Plans. Läuft der Plan über
mehrere Tage, kommt auf beiden Blättern eine Spalte „Tag“ hinzu. Die Zeiten folgen der Darstellung
der Organisation, nicht der Wahl des Geräts.

Ohne das Modul Personal stehen auf dem Aushang keine Namen, nur die Besetzung, etwa „3 von 4
besetzt“; „Je Person“ ist dann gesperrt.

### Die Excel-Mappe

Die Mappe hat fünf Blätter:

| Blatt | Inhalt |
|---|---|
| Austausch | der Plan im Format der Schichtplan-Datei, eine Zeile je Person und Schicht, eine Schicht ohne Person als Zeile ohne Namen |
| Übersicht | Einsatz, Ort, Zeitraum, Besetzung (etwa „18 von 22 Plätzen“), Zahl der Befunde, Stand |
| Je Posten | Abschnitt, Posten, Tag, Von, Bis, Soll, Soll-Qualifikationen, Ist, Offen, Eingeteilt |
| Je Person | Name, Organisation und Telefon (bei Helfern), Posten, Abschnitt, Tag, Von, Bis, Stunden |
| Befunde | Art wie in der Ampel, Posten, Zeit, Person, Beschreibung |

„Austausch“ ist das erste Blatt, damit die Mappe sich wieder einlesen lässt, in denselben oder
einen anderen Einsatz. Dort stehen die Zeiten mit Versatz, etwa `2027-06-26T14:00+02:00`. Die
übrigen Blätter nennen Tag, Von und Bis als Text in der Zone des Einsatzes und in der gewählten
Schreibweise (Kapitel [Zeiten und Kürzel](zeiten-und-kuerzel.md)), damit Excel sie nicht
in die Zone des öffnenden Rechners umrechnet; die Stunden sind eine Zahl, die Pause zählt nicht.
Ein Name steht ungeteilt in der Spalte „Nachname“.

Die Mappe ist ein Stand zum Zeitpunkt des Abrufs. Der Abruf schreibt nichts ins Einsatztagebuch.

### Ampel im Schichtplan

Jeder Block nennt seinen Stand als Wort und Farbe: „besetzt“, wenn das Soll erreicht ist, „1
offen“ (oder mehr), solange Plätze oder Qualifikationen fehlen, und bei einem Befund dessen Wort:
„doppelt verplant“, „Qualifikation fehlt“, „zu lange im Dienst“, „nicht verfügbar“ oder „nicht am
Posten“. Ein Befund geht der Lücke vor. Ohne Soll steht „ohne Soll“ oder „unbesetzt“, in der Pause
„Pause“. Die Befunde rechnet der Server; der Plan prüft sie neu, sobald eine Grenze erreicht ist.
„zu lange im Dienst“ prüft gegen Höchstdienst und Mindestruhe des Einsatzes, ohne eigenen Wert 12 h
und 8 h. Welche Werte gelten, steht in den Einstellungen des Einsatzes, Reiter „Ablösung“, unter
„Dienst und Ruhe“; dort werden sie auch geändert (Kapitel
[Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)). Mit denselben Werten stuft die Seite „Kräfte“ die Kräfte ein,
die tatsächlich im Einsatz sind („zu lang“, „Ruhe zu kurz“, Kapitel
[Kräfte und Kräfte-Zeitachse](meldebild.md)).

In der Zeile eines Postens liegen Blöcke nicht übereinander; ein Zug, der einen anderen Block
überdecken würde, wird nicht übernommen. In der Pause dürfen Blöcke gleichzeitig laufen. Ein
aufgelöster Posten steht noch mit „(aufgelöst)“ im Raster, solange er Blöcke trägt.

Ohne Freigabe des Moduls Personal zeigen Blöcke nur die Zahl der eingeteilten Personen, und statt
der Leiste „Personen“ steht „Modul Personal gesperrt“. Auf Touch-Geräten wird im Raster nicht
gezogen; Blöcke entstehen dort über „Block anlegen“.

### Dienst zu lang

Ist die laufende Dienststrecke einer Einheit länger als der Höchstdienst des Einsatzes (ohne
eigenen Wert 12 h), bekommen alle, die das Modul Ablösung sehen, den Hinweis „Dienst zu lang“ mit
der Einheit. „Öffnen“ führt zur laufenden Schicht der Einheit oder des Verbands, der sie trägt;
läuft keine, in den Arbeitsplatz der Einheit. Ist die Einheit inzwischen
aufgelöst, öffnet er ihre lesende Ansicht (Kapitel [Einheiten](einheiten.md)). Gezählt wird wie bei „zu
lang“ auf der Seite „Kräfte“:
Eine Lücke, die kürzer als die Mindestruhe ist, unterbricht die Strecke nicht (Kapitel
[Kräfte und Kräfte-Zeitachse](meldebild.md)). Je Strecke kommt der Hinweis einmal; erst
eine neue Strecke nach ausreichender Ruhe meldet wieder. Aufgelöste Einheiten melden nichts.
„Ablösung fällig“ bleibt daneben, wie es ist: Es folgt der Schichtlänge oder dem Plan, „Dienst zu lang“
der Obergrenze. „Ruhe zu kurz“ bringt keinen Hinweis. Beides steht in Gelb in der Zeile „Was
brennt“ (Kapitel [Überblick](ueberblick.md)).

### Format der Schichtplan-Datei

Die Datei ist eine Tabelle mit einer Kopfzeile, höchstens 2 MB und 5.000 Zeilen. Aus einer
Excel-Datei gilt das Blatt „Austausch“, sonst das erste. Eine CSV darf `;`, `,` oder Tabulator
trennen; Umlaute gehen in UTF-8 und im Format des deutschen Excel. Jede Zeile steht für eine
Person in einer Schicht. Zeilen mit gleichem Posten, Beginn und Ende bilden einen Block.

| Spalte | Pflicht | Inhalt |
|---|---|---|
| Posten | ja, außer bei der Pause | Name der Einheit oder Bezeichnung der UHS |
| Abschnitt | nein | Name oder Kurzbezeichnung des Einsatzabschnitts, etwa „Festmeile“ oder „EA 3“ |
| Posten-Art | nein | „Einheit“ (Vorgabe), „Fahrzeug“, „UHS“ oder „Pause“ |
| Beginn, Ende | ja | etwa `2027-06-26T14:00+02:00`, `2027-06-26 14:00` oder `26.06.2027 14:00` |
| Soll-Anzahl | nein | 1 bis 200; ohne gilt das Soll des Postens |
| Soll-Qualifikationen | nein | etwa „1 Notfallsanitäter, 2 Sanitäter“ |
| Nachname, Vorname | nein | ohne Namen ein Block ohne Person |
| Telefon, Organisation, Qualifikationen | nein | für neue Helfer; Qualifikationen durch Komma getrennt |
| Kennung, Herkunft | nein | Kennung der Person und der Name ihrer Quelle, etwa „Helferplanung“; in einer Mappe aus Lageline der eigene Bezug (siehe unten) |

Eine Zeit mit Versatz (`+02:00`) gilt, wie sie ist. Eine Zeit ohne Versatz und eine Datumszelle
aus Excel gelten als Ortszeit in der Zone des Einsatzes; die Vorschau nennt das als Hinweis. In
der Nacht der Zeitumstellung gilt eine doppelte Stunde als die frühere, eine ausgefallene ist ein
Fehler. Beginn und Ende liegen auf 5 Minuten, ein Block dauert mindestens 10 Minuten; über
24 Stunden nennt die Vorschau die Dauer als Hinweis.
Unbekannte Spalten und Qualifikationen, die der Katalog der Organisation nicht kennt, sind
Hinweise und fallen weg.

**Wer wer ist.** Eine Person der Datei wird in dieser Reihenfolge gesucht: der eigene Bezug
(Herkunft „Lageline“, siehe unten); Kennung und Herkunft gleich einem Helfer des Plans; Kennung gleich der Personalnummer einer Person im Dienst (mit
passendem Namen gefunden, sonst unsicher); Name und Telefon; der Name allein (unsicher). Sonst
wird sie Helfer des Plans mit Kennung und Herkunft und steht damit nicht in den Stammdaten der
Organisation. Ein Posten wird über den Namen gefunden, im genannten Abschnitt zuerst, ein
Fahrzeug auch über den Funkrufnamen.

**Eigene Bezüge.** Eine Mappe aus Lageline nennt in „Kennung“ und „Herkunft“, wer die Person
hier ist. Hat sie eine Kennung aus einer eingelesenen Datei, bleibt diese mit ihrer Herkunft.
Sonst steht die Herkunft „Lageline“ mit `personal-17` (Stamm-Personal), `einsatzkraft-9`
(Einsatzkraft ohne Stammdaten) oder `helfer-4` (Helfer des Plans); ein Helfer einer Planung trägt
seine Nummer und die Herkunft `vorplanung`. Beim Einlesen trifft ein solcher Bezug sicher, wenn
die Person dieser Organisation bzw. dieses Einsatzes so heißt; trägt schon ein Helfer des Plans
genau diese Kennung mit der Herkunft „Lageline“, bleibt es bei ihm. Sonst, etwa in einem anderen
Einsatz, wird die Person wie jede andere gesucht und, wenn nötig, Helfer mit Kennung und
Herkunft; ein zweiter Lauf trifft sie dann wieder. Mappen aus der Zeit vor der Umbenennung tragen
die Herkunft „Lifeline Hub“; sie gilt wie „Lageline“.

**Was das Einlesen ändert.** Es legt Blöcke, Helfer und fehlende Einheiten oder UHS an und
trägt Personen in bestehende Blöcke nach. Es löscht nichts, ändert kein Soll und keine Notiz,
alarmiert niemanden und disponiert nichts: Der Plan bleibt Soll. Überschneidet sich ein Block mit
einem anderen am selben Posten, ist das ein Fehler, und nichts wird übernommen. Eine neue Einheit
verlangt die Freigabe des Moduls Einheiten, eine neue UHS die des Moduls Unfallhilfsstellen. Das
Einsatztagebuch hält das Einlesen fest, etwa „Schichtplan eingelesen: 10 Schichten neu, 7 Helfer
neu, 1 Einheit neu.“, eine neue Einheit dazu mit „Einheit … gebildet“.

### Rechte und ohne Netz

Lesen darf, wer das Modul Ablösung sieht. Schichten beginnen, ändern, vollziehen und zurücknehmen
und Vorgaben setzen dürfen Einsatzverwaltung und Führungspersonal, solange der Einsatz läuft (Kapitel
[Rechte im Einsatz](rechte-im-einsatz.md)). Ohne Schreibrecht ist „Schicht beginnen“ gesperrt, und
die Karten zeigen keine Aktionen. Schichten und Schichtplan hält die App für die Arbeit ohne Netz
vor, die Druckansicht des Schichtplans und die Telefonnummern der Helfer nicht: in der Spalte
„Telefon“ steht dann „nicht geladen“. Ohne Netz lässt sich nichts beginnen, vollziehen oder
zurücknehmen: ein Vollzug verschiebt Kräfte (Kapitel [Ohne Netz](ohne-netz.md)).
