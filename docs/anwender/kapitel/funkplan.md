---
titel: Fernmeldewesen mit Kommunikationsplan, Funkplan und Fernmeldeskizze
gruppen: [fuehrung]
reihenfolge: 530
quellen: [frontend/src/pages/FunkplanPage.tsx, frontend/src/fernmeldewesen/FunkplanTabelleAnsicht.tsx, frontend/src/fernmeldewesen/funkplanTabelle.ts, frontend/src/fernmeldewesen/funkplan.ts, frontend/src/fernmeldewesen/luecken.ts, frontend/src/fernmeldewesen/sprechgruppenplan.ts, frontend/src/fernmeldewesen/FernmeldeskizzeBild.tsx, frontend/src/fernmeldewesen/skizze/, frontend/src/fernmeldewesen/fernmeldeskizze.ts, frontend/src/pages/KommunikationsplanPage.tsx, frontend/src/fernmeldewesen/KommunikationsplanDialoge.tsx, frontend/src/fernmeldewesen/kommunikationsplan.ts, frontend/src/einsatz/fuehrungsstelle.ts, frontend/src/einsatz/einsatzleiter.ts, frontend/src/entwurf/DokumentAnlagen.tsx, frontend/src/components/SprechgruppenPicker.tsx, frontend/src/api/queryKeys.ts, src/routes/fernmeldewesen.rs, crates/lifeline-fachmodule/src/fernmeldewesen/kommunikation.rs, crates/lifeline-fachmodule/src/fernmeldewesen/fernmeldeskizze.rs, frontend/src/einsatz/sprungmarken.ts, frontend/src/command-palette/, frontend/src/einsatz/modulRegistry.ts, frontend/src/fernmeldewesen/FernmeldewesenReiter.tsx, frontend/src/einsatz/AltpfadWeiterleitung.tsx, frontend/src/fernmeldewesen/useNetzQuellen.ts, migrations/0186_fernmeldewesen_modul.sql, frontend/src/stammdaten/externeStellenVorschlaege.ts, frontend/src/fuehrung/besetzungAusMitgliedern.ts, frontend/src/fernmeldewesen/skizze/schriftfeld.ts, frontend/src/fernmeldewesen/useSkizzenAktionen.ts, frontend/src/components/useFeldKonflikt.tsx, frontend/src/fernmeldewesen/SprechgruppeZuordnenDialog.tsx, frontend/src/fernmeldewesen/sprechgruppeZuordnen.ts, frontend/src/fernmeldewesen/kanalBedienung.tsx, frontend/src/fernmeldewesen/SprechgruppeBearbeitenDialog.tsx, frontend/src/fernmeldewesen/SprechgruppeEntfernenDialog.tsx, frontend/src/fernmeldewesen/sprechgruppeEntfernen.ts, src/routes/sprechgruppe.rs, crates/lifeline-fachmodule/src/sprechgruppe/repo.rs, frontend/src/routing/useFeldmarke.ts, frontend/src/offline/lagebildKuerzung.ts, frontend/src/fernmeldewesen/eingabeAmOrt/, frontend/src/fernmeldewesen/PlanKopf.tsx, frontend/src/fernmeldewesen/ausschnitt.ts, frontend/src/fernmeldewesen/lueckenFolge.ts, frontend/src/fernmeldewesen/useLueckenFolge.ts, frontend/src/fernmeldewesen/usePlanSicht.ts, frontend/src/fernmeldewesen/organigramm.ts, frontend/src/fernmeldewesen/OrganigrammAnsicht.tsx, frontend/src/fernmeldewesen/EinheitAnlegenModal.tsx, frontend/src/fernmeldewesen/useFassungAmPlan.tsx, frontend/src/fernmeldewesen/FassungAusgebenDialog.tsx, frontend/src/fernmeldewesen/Fassungen.tsx, frontend/src/fernmeldewesen/fassungStand.ts, frontend/src/fernmeldewesen/fassungVergleich.ts, frontend/src/fernmeldewesen/useFassungen.ts, frontend/src/offline/fassungenVorhalt.ts, crates/lifeline-fachmodule/src/fernmeldewesen/fassung.rs, frontend/src/components/SeitenAnfang.tsx, frontend/src/kraefte/useAnfangsWege.ts]
---

## Überblick

Die Werkzeuge des Sachgebiets S6 stehen im Modul **Fernmeldewesen** in der Kategorie
„Kommunikation“, mit den Reitern „Kommunikationsplan“, „Funkplan“ und „Fernmeldeskizze“; das
Modul öffnet mit dem Kommunikationsplan. Die drei Pläne zeigen dieselben Angaben in drei Formen:

- Der **Kommunikationsplan** zeigt alle Wege als Organigramm nach dem Muster der FwDV 800: oben
  die Einsatzleitung, rechts die externen Stellen wie Leitstelle oder Behörden, darunter je
  Abschnitt ein Kasten mit Leitung, Telefon, Einheiten und Sprechgruppe.
- Der **Funkplan** zeigt je Sprechgruppe, wer auf ihr arbeitet, mit Rufname und Telefon, wie das
  Muster der DV 810.3.
- Die taktische **Fernmeldeskizze** zeigt dasselbe Netz als Bild nach BBK TZ J.5.

Jeder Plan zeigt eine fehlende Angabe dort, wo sie fehlt, und nimmt sie dort auch auf; gespeichert
wird sie im Datensatz der Stelle. Was gelten soll, wird als nummerierte Fassung ausgegeben. Das
Modul braucht keine besetzten Sachgebiete: Auch ein ELW 1 ohne sie funkt und plant damit. Lesen
können alle Mitglieder des Einsatzes, pflegen dürfen Einsatzverwaltung und Führungspersonal.

## Abläufe

### Den Funkplan in einem leeren Einsatz füllen

1. Im Reiter „Funkplan“ steht, solange der Einsatz weder Abschnitte noch Einheiten hat, „Weder
   Abschnitte noch Einheiten im Einsatz“ mit den Wegen, aus denen der Plan entsteht.
2. Einen Weg wählen:
   - **„Ersten Abschnitt anlegen“** öffnet die Einsatzabschnitte mit dem Dialog „Abschnitt
     anlegen“.
   - **„Einheit aus Vorlage bilden“** steht mit der Zahl der Einheiten-Vorlagen und öffnet
     „Einheit bilden“. Gibt es keine Vorlage, steht an seiner Stelle **„Einheit ohne Vorlage
     bilden“**.
3. Ohne Freigabe der Einsatzabschnitte oder der Einheiten fehlt deren Weg. Fehlt das
   Schreibrecht dort, steht der Weg gesperrt, der Grund darunter.

### Den Kommunikationsplan lesen und Lücken schließen

1. In der Modulliste unter „Kommunikation“ „Fernmeldewesen“ wählen. Der Kommunikationsplan steht
   als erster Reiter.

   ![Kommunikationsplan als Organigramm: Einsatzleitung mit Sprechgruppe, externe Stellen rechts, darunter die Abschnitte mit Einheiten](../bilder/funkplan/kommunikationsplan.png)

2. Oben stehen die Einsatzleitung mit Leiter, Fahrzeug, Rufname, Festnetz, Mobil, E-Mail und dem
   Stab, darunter ihre Sprechgruppe als Langsechseck. Rechts, gestrichelt, stehen die externen
   Stellen. Darunter hat jeder Abschnitt einen Kasten mit Rufname, Leitung, Telefon und seinen
   Einheiten; Unterabschnitte stehen darin eingerückt, die Sprechgruppen des Abschnitts darunter.
   Einheiten ohne Abschnitt stehen im Kasten „Ohne Abschnitt“ am Ende der Reihe.
3. Was fehlt, steht als gestricheltes Feld am Ort, etwa „+ Rufname“, „+ Telefon“, „Sprechgruppe
   fehlt“ oder „+ Leitstelle“. Ein Klick öffnet die Eingabe genau dort (Ablauf „Lücken am Ort
   schließen“). Der Zähler „Lücken“ im
   Kopf zählt diese Felder; ‹ und › springen von Lücke zu Lücke, „Nur Lücken“ blendet Vollständiges
   aus, „Ausschnitt“ zeigt einen einzelnen Abschnitt.
4. Ein Name führt zum Datensatz, etwa zum Abschnitt oder zur Einheit.

Ein ruhiges „+ Mobil“ oder „+ E-Mail“ in Blau ist keine Lücke, nur ein schneller Weg zur Eingabe;
es zählt nicht mit und steht nur mit Schreibrecht da.

### Den Kommunikationsplan am Handy lesen

1. Am Handy stehen die Kästen untereinander, die Einsatzleitung zuerst. Abschnitte, „Ohne
   Abschnitt“ und die externen Stellen sind zugeklappt und nennen ihre Zahl der Lücken.
2. Ein Tipp auf die Zeile klappt den Kasten auf.

   ![Kommunikationsplan am Handy mit aufgeklapptem Abschnitt Logistik](../bilder/funkplan/kommunikationsplan-handy.png)

### Eine Stelle in den Kommunikationsplan aufnehmen

1. „Stelle hinzufügen“ wählen und „Abschnitt“, „Einheit“ oder „Externe Stelle“. „+ Einheit“ unter
   einem Abschnitt legt die Einheit gleich dort an.
2. Bei „Externe Stelle“ unter „Art“ „Führungsfunktion“, „Leitstelle“, „Behörde“,
   „Verbindungsperson“ oder „Sonstige Stelle“ wählen, bei einer Führungsfunktion die „Funktion“,
   sonst die „Bezeichnung“.
3. Bei einer externen Stelle bietet „Bezeichnung“ die passenden Stellen aus den
   [Stammdaten](stammdaten.md) an. Eine davon wählen oder einen eigenen Text eintragen. Die Wahl
   trägt die „Rufnummer“ der Stelle ein, sofern dort noch nichts von Hand steht.
4. „Anlegen“ wählen. Eine eingetragene „Rufnummer“ steht danach als Festnetz-Verbindung an der
   Stelle.

Eine Führungsfunktion steht danach im Kasten der Einsatzleitung unter „Stab“, eine Leitstelle,
Behörde oder sonstige Stelle bei den externen Stellen.

Fehlt dem Plan jede Leitstelle, steht bei den externen Stellen „+ Leitstelle“. Es öffnet „Stelle
hinzufügen“ mit Art, Bezeichnung und Rufnummer der zuständigen Leitstelle aus den Stammdaten
vorbelegt.

Eine Einheit gliedert man über ihr Menü ⋮ und „In Abschnitt …“ um. Ziehen gibt es nicht.

### Eine Verbindung erfassen

1. Im Kommunikationsplan bei der Stelle „+ Verbindung“ wählen.
2. Unter „Mittel“ Festnetz, Mobil, Fax, E-Mail, Messenger, Melder oder Sonstiges wählen,
   „Nummer/Adresse“ und bei Bedarf einen „Hinweis“ eintragen.

   ![Dialog „Verbindung hinzufügen · Ordnungsamt Musterstadt“ mit Mittel, Nummer und Hinweis](../bilder/funkplan/verbindung.png)

3. „Anlegen“ wählen; „Speichern und nächste“ hält den Dialog für die nächste Verbindung offen.

Über das Menü ⋮ einer externen Stelle oder Führungsfunktion lassen sich Verbindungen bearbeiten
oder entfernen, die Bezeichnung ändern und die Stelle entfernen. Telefon, Rufname und Sprechgruppe
eines Abschnitts, einer Einheit oder der Einsatzleitung ändert ein Klick auf den Wert.

### Den Funkplan lesen

1. In der Modulliste unter „Kommunikation“ „Fernmeldewesen“ wählen, oder in der Sprungpalette
   „Funk“ tippen.
2. Den Reiter „Funkplan“ wählen. Je Sprechgruppe steht ein Block mit laufender Nummer,
   Langsechseck, Zweck und Bedingung, darunter die Stellen auf dieser Sprechgruppe mit „Lfd“ a,
   b, c …, „Rufname“, „Rolle“, „Telefon“ und „Bemerkung“. Am Ende steht der Block „ohne
   Sprechgruppe“.

   ![Funkplan als Tabelle je Sprechgruppe mit der Führungsstelle als erster Zeile](../bilder/funkplan/tabelle.png)

3. In der Spalte „Rolle“ steht „leitet“ bei der Stelle, die die Sprechgruppe führt: die eigene
   Führungsstelle, sonst der oberste Abschnitt. Die „Bemerkung“ nennt „auch in 2“, wenn die Stelle
   noch in Block 2 steht, „geplant“ bei einer geplanten externen Stelle und „über EA 2“, wenn eine
   Einheit ohne eigenes Telefon über ihren Abschnitt erreichbar ist.
4. Eine fehlende Angabe steht gestrichelt dort, wo sie fehlt, etwa „+ Telefon“ oder
   „+ Sprechgruppe“; ausfüllen lässt sie sich direkt dort (Ablauf „Lücken am Ort schließen“). Ein
   Name im Plan führt zum Datensatz.
5. Beim Abschnitt steht in der Spalte „Rufname“ sein „Rufname“. Die Spalte „Telefon“ zeigt die
   Festnetz- und Mobilnummern des Datensatzes.

### Lücken am Ort schließen

1. Im Kommunikationsplan ein gestricheltes Feld wie „+ Rufname“ oder einen Wert wählen, im Reiter
   „Funkplan“ den Rufnamen, das Telefon oder eine gestrichelte Lücke wie „+ Sprechgruppe“ oder
   „+ Funkrufname“, im Reiter „Fernmeldeskizze“ ein gestricheltes Feld wie „kein Telefon“ am
   Element; „‹“ und „›“ im Kopf springen von Lücke zu Lücke. Bei der Führungsstelle, einem
   Abschnitt oder einer Einheit öffnet sich die Eingabe direkt dort, mit dem Namen der Stelle im Kopf: „Funkrufname“ mit Vorschlägen aus den
   Fahrzeugen, „Sprechgruppe“, „Festnetz“, „Mobil“ und „E-Mail“. Am Handy öffnet sie sich als
   Blatt von unten.

   ![Eingabe am Ort an einer Einheit mit Funkrufname, Sprechgruppe und Telefon](../bilder/funkplan/eingabe-am-ort.png)

2. Die Angaben eintragen. Eine Einheit übernimmt mit „wie EA 3“ die Sprechgruppen ihres
   Abschnitts. Ein neuer Name in „Sprechgruppe“ wird mit „… als TMO anlegen“ oder „… als DMO
   anlegen“ beim Speichern zur einsatzlokalen Sprechgruppe. Festnetz, Mobil und E-Mail ändern je
   die erste Angabe ihrer Art; weitere Nummern stehen am Datensatz.
3. „Speichern“ wählen. Der Funkplan, die Skizze und die Kräfte zeigen die Änderung sofort;
   gespeichert wird sie im Datensatz der Stelle. Ein Klick daneben schließt nur eine unveränderte
   Eingabe, „Abbrechen“ verwirft.
4. Ohne Schreibrecht oder ohne Verbindung bleibt die Lücke stehen, ohne eine Eingabe zu öffnen;
   der Kopf nennt den Grund. Ist die eigene Führungsstelle nicht erfasst, steht über den Blöcken
   „Eigene Gegenstelle (Führungsstelle)“ mit „auf Einsatzdaten erfassen“; der Link führt zu ihrem
   Paneel.

### Eine Sprechgruppe aus ihrer Lücke zuordnen

Für Einsatzverwaltung und Führungspersonal:

1. Im Reiter „Funkplan“ unter dem Block einer einsatzlokalen Sprechgruppe ohne Teilnehmer oder
   einer Sprechgruppe mit nur einem Teilnehmer die Lücke „+ Teilnehmer“ wählen, in der Skizze an
   der Schiene „ohne Zuordnung“ oder „nur ein Teilnehmer“. Es öffnet sich ein Dialog mit ihrem
   Namen, etwa „DMO 505 zuordnen“.
2. Unter „Teilnehmer“ steht, wer die Sprechgruppe heute trägt. Ein Name führt an die Stelle, an
   der sich die Zuordnung lösen lässt.
3. Im Feld „Stellen“ eine oder mehrere Stellen wählen. Zur Wahl stehen Führungsstelle, Abschnitte,
   Einheiten, externe Stellen und Komponenten der Skizze, die die Sprechgruppe noch nicht tragen.

   ![Dialog „DMO 505 zuordnen“ mit einem Teilnehmer und einer gewählten Stelle](../bilder/funkplan/zuordnen.png)

4. „Zuordnen“ wählen. Die Lücke schließt, sobald die Sprechgruppe zwei Teilnehmer hat.

### Teilnehmer einer Sprechgruppe hinzufügen und lösen

Für Einsatzverwaltung und Führungspersonal:

1. Im Reiter „Funkplan“ im Kopf des Blocks das Menü ⋮ öffnen und „Teilnehmer hinzufügen …“
   wählen. Es öffnet sich derselbe Dialog wie an der Lücke, etwa „DMO 505
   zuordnen“; dort „Zuordnen“.
2. Zum Lösen in der Zeile der Stelle das Menü ⋮ öffnen und „Aus DMO 505 lösen“ wählen. Die Stelle
   bleibt an ihrem Platz stehen; „Rückgängig“ daneben ordnet sie wieder zu.

Eine Stelle, an deren Datensatz das Schreibrecht fehlt, steht gesperrt da, der Grund steht im
Eintrag. Eine einsatzlokale Sprechgruppe ohne Teilnehmer und eine mit nur einem Teilnehmer tragen
unter ihrem Block die Lücke „+ Teilnehmer“; sie öffnet denselben Dialog.

### Eine Sprechgruppe bearbeiten oder entfernen

Für Einsatzverwaltung und Führungspersonal, nur bei einsatzlokalen Sprechgruppen:

1. Im Reiter „Funkplan“ im Kopf des Blocks das Menü ⋮ öffnen.
2. „Bearbeiten …“ öffnet einen Dialog mit Bezeichnung, Betriebsart, Netz, Sicherheit und Hinweis;
   „Speichern“ übernimmt die Änderung.
3. „Entfernen“ fragt „DMO 505 entfernen?“. Sind noch Stellen zugeordnet, nennt die Frage sie:
   „DMO 505 ist 2 Stellen zugeordnet: … Die Zuordnungen werden gelöst.“ „Lösen und entfernen“
   löst die Zuordnungen und entfernt die Sprechgruppe, sonst heißt der Knopf „Entfernen“.

Ordnet ein anderer Arbeitsplatz währenddessen eine Stelle zu, bleibt die Rückfrage offen und zeigt
den neuen Stand; die Sprechgruppe wird dann nicht entfernt.

### Die Fernmeldeskizze bearbeiten

1. Im Fernmeldewesen den Reiter „Fernmeldeskizze“ wählen, oder in der Modulliste unter
   „Fernmeldewesen“ gleich „Fernmeldeskizze“.

   ![Fernmeldeskizze mit Einsatzleitung, Sprechgruppen als Schienen, Abschnitten, Einheiten und externen Stellen](../bilder/funkplan/skizze.png)

2. Ein Element wählen. Rechts unter „Eigenschaften“ stehen seine Angaben; über das Menü des
   Elements stehen „Verbinden mit …“, „zum Datensatz ›“, „Lösen“ und „Entfernen“ bereit.
3. Über „Palette“ eine „Externe Stelle“, eine „Komponente“ oder einen „Bereich“ anlegen oder eine
   Sprechgruppe auf die Fläche ziehen; „Anlegen › Sprechgruppe“ legt eine neue einsatzlokale
   Sprechgruppe mit Bezeichnung und Betriebsart an.
4. Mit „Ebenen“ nur Sprechfunk, leitergebundene Wege oder Daten zeigen, mit „Nur Lücken“ im
   Kopf über der Skizze nur die Stellen mit Lücke; „Einpassen“ holt die ganze Skizze ins Bild.
5. Mit „Rückgängig“ (Strg+Z) und „Wiederholen“ (Strg+Y) Schritte zurücknehmen; „Neu anordnen“
   verwirft alle verschobenen Lagen.
6. Zum Drucken „Papierformat“ wählen („A3 quer“ oder „A4 quer“) und „Drucken / als PDF“.

### In der Skizze einer Stelle eine Sprechgruppe zuordnen

Für Einsatzverwaltung und Führungspersonal:

1. In der Fernmeldeskizze die Stelle wählen, etwa einen Abschnitt oder eine Einheit.
2. Rechts unter „Eigenschaften“ oder im Menü des Elements „Verbinden mit …“ wählen (Taste V).
3. Im Dialog „Verbinden mit …“ unter „Sprechgruppe oder Stelle suchen“ die Sprechgruppe eintippen.
   Vor einer Sprechgruppe steht „Zuordnen“, vor einer anderen Stelle „Verbindung“.
4. Die Sprechgruppe anklicken oder mit den Pfeiltasten wählen und Enter drücken. Der Dialog
   schließt, unter „Eigenschaften“ steht die Sprechgruppe bei „Kanäle“.

Ist die Sprechgruppe noch nicht angelegt, bietet dieselbe Suche nach dem getippten Text
„„‹Text›“ als Sprechgruppe anlegen“ an. Danach fragt eine Liste nach „TMO“ oder „DMO“; die neue
Sprechgruppe wird angelegt und der Stelle zugeordnet. „Rückgängig“ nimmt dann nur die Zuordnung
zurück.

Steht vor dem Treffer „Verbindung“, fragt der Dialog danach nach der „Art der Verbindung“, etwa
„Telefon“, „Melder“ oder „Richtfunk“. Auch hier filtert Tippen die Liste („mel“ findet „Melder“),
die Pfeiltasten wählen, Enter legt die Verbindung an; Esc führt zurück zur Suche. Am Tablet steht
die Art als Kreis zum Antippen. Alle Tasten der Skizze nennt die Hilfe im Reiter „Tastenkürzel“.

Mit dem Zeiger geht es auch so: die Stelle oder ihren Anschlusspunkt auf die Schiene der
Sprechgruppe ziehen. Gelöst wird eine Zuordnung unter „Eigenschaften“ bei „Kanäle“ mit „Lösen“, im
Menü der Linie zwischen Stelle und Schiene mit „Lösen“ (Taste Entf) oder indem man diese Linie von
der Schiene wegzieht.

### In der Skizze eine Sprechgruppe bearbeiten

Für Einsatzverwaltung und Führungspersonal:

1. In der Fernmeldeskizze die Schiene der Sprechgruppe wählen. Rechts unter „Eigenschaften“ stehen
   „Betriebsart“, „Bezeichnung“, „Netz“, „Sicherheit“ und „Hinweis“.
2. Bei einer einsatzlokalen Sprechgruppe lassen sich die Angaben dort ändern; „Rückgängig“
   (Strg+Z) nimmt die Änderung zurück.
3. „Teilnehmer hinzufügen …“ öffnet den Dialog zum Zuordnen weiterer Stellen.
4. „Entfernen“ fragt wie im Funkplan zurück und löst die Zuordnungen mit.

Eine Sprechgruppe aus dem Katalog der Stammdaten zeigt die Skizze nur; sie lässt sich dort nicht
ändern oder entfernen.

### Eine Fassung ausgeben

Für Einsatzverwaltung und Führungspersonal:

1. Im Kommunikationsplan, im Funkplan oder in der Skizze im Kopf der Seite „Ausgeben …“ wählen
   (am Handy unter „Weitere“).
   Der Titel nennt die Nummer, die die Fassung bekommt.

   ![Dialog „Ausgeben · wird Fassung 1“ mit den Plänen, dem Ausschnitt „Gesamt“, „Gültig ab“, „Erste Fassung“ und der Zahl offener Lücken](../bilder/funkplan/ausgeben.png)

2. Unter „Pläne“ wählen, was ausgegeben wird: „Kommunikationsplan“, „Funkplan“,
   „Fernmeldeskizze“. Der Plan der Seite ist vorgewählt.
3. Unter „Ausschnitt“ „Gesamt“ oder „Abschnitt“ wählen; ein Abschnitt nimmt seine
   Führungsstelle und seine Sprechgruppen mit.
4. „Gültig ab“ prüfen; vorgegeben ist jetzt.
5. Unter „Seit Fassung …“ stehen die Änderungen seit der letzten Fassung, bei der ersten
   „Erste Fassung“. Unter „Lücken“ steht, wie viele offen sind; sie halten das Ausgeben nicht auf.
6. „Ausgeben und drucken“ oder „Als PDF“ wählen. Die neue Fassung steht auf der Seite, der
   Druckdialog öffnet sich.

### Eine Fassung ansehen

1. Im Kopf der Seite „Fassungen“ wählen (am Handy „Fassungen …“ unter „Weitere“). Die Liste
   nennt je Fassung Nummer, „gültig ab“, Ausschnitt und Pläne, die geltende mit „gilt“, eine
   spätere mit „ab …“.
2. Bei der Fassung „Ansehen“ wählen. Der Plan zeigt die Fassung, im Kopf stehen ihre Nummer,
   „gültig ab“ und ihr Stand.
3. „Arbeitsstand“ im Kopf führt zum heutigen Stand zurück.

### Den Funkplan weitergeben

1. Im Funkplan im Kopf der Seite „Drucken / als PDF“ wählen, um ihn zu drucken; auf schmalen
   Bildschirmen steht der Punkt unter „Weitere“.
2. „In Lagebericht übernehmen“ legt einen Lagebericht „Funkplan …“ mit dem heutigen Stand an.
3. „In Befehl übernehmen“ legt einen Befehl an, in dem der Funkplan unter „Führung und
   Kommunikation“ steht.

## Hintergrund

### Ein Datensatz, drei Pläne

Keiner der drei Pläne wird eigens gepflegt. Alle drei entstehen aus denselben Datensätzen: der
eigenen Führungsstelle (siehe [Einsatzdaten und Führungsstelle](einsatzdaten.md)), den
Abschnitten, Einheiten und Sprechgruppen, den externen Stellen des Kommunikationsplans und den
Komponenten der Skizze. Die Eingabe am Ort, die Zuordnung einer Sprechgruppe und „Verbinden mit …“
schreiben in den Datensatz der Stelle; die anderen Pläne und die Kräfte zeigen die Änderung
sofort. Eine Fassung hält den Stand aller drei Pläne fest, wie er beim Ausgeben war.

![Skizze: Führungsstelle, Abschnitt, Einheit, externe Stelle und Sprechgruppe als Datensätze; Kommunikationsplan, Funkplan und Fernmeldeskizze lesen aus ihnen, die Eingabe am Ort schreibt in sie zurück; „Ausgeben …“ hält den Stand als Fassung fest](../bilder/funkplan/skizze-ein-datensatz.png)

Fahrzeuge tragen keine Sprechgruppe und stehen deshalb nicht im Funkplan. Die Skizze speichert selbst nur Lage, Komponenten, Verbindungen, Bereiche und das
Schriftfeld. Externe Stellen der Skizze sind die des Kommunikationsplans. Bei einer Übung beginnt
der Titel im Schriftfeld mit „ÜBUNG ·“, auf dem Schirm, im Druck und im Bild als Anlage.

Trägt die eigene Führungsstelle eine Bezeichnung, etwa „ELW 2 Musterstadt“, steht sie im Funkplan
neben „Führungsstelle“ und in der Skizze als eigene Zeile unter „Einsatzleitung“.

Auch den Rufnamen eines Abschnitts, einer Einheit oder der Führungsstelle schreibt die Skizze in
deren Datensatz. Hat ein anderer Arbeitsplatz ihn seit dem Öffnen der Eingabe geändert, fragt die
App „Zwischenzeitlich geändert“: „Meine Änderung übernehmen“ speichert die eigene Eingabe,
„Verwerfen und neu laden“ übernimmt den neuen Stand, Escape lässt die Eingabe offen. Was nicht
gespeichert wurde, kommt nicht unter „Rückgängig“. „Rückgängig“ und „Wiederholen“ fragen ebenso,
wenn der Rufname inzwischen ein anderer ist; verworfen geschieht der Schritt nicht. Zeigt ein
Abschnitt ohne eigenen Rufnamen seine Kurzbezeichnung, gilt sie dabei nicht als Rufname.

Auch im Kommunikationsplan stehen Abschnitte, Einheiten und die eigene Führungsstelle nur
abgeleitet, mit allen ihren Verbindungen; was man am Ort einträgt, landet in ihrem Datensatz, bei
der Führungsstelle in „Einsatzdaten“
(siehe [Einsatzdaten und Führungsstelle](einsatzdaten.md)). Die Führungsstelle trägt den Kasten
„Einsatzleitung“, sobald sie erfasst ist, mit ihrem Rufnamen und dem Einsatzleiter; ist keiner
festgelegt, steht „nicht erfasst“. Eigene Datensätze hat der Kommunikationsplan nur für die
externen Stellen und Führungsfunktionen. Jede Führungsfunktion kommt je Einsatz einmal vor.

### Wer was darf

Das Fernmeldewesen hat eine eigene Freigabe. Die Sachgebiete im Kasten „Einsatzleitung“ von
Kommunikationsplan und Skizze kommen aus den
Führungsfunktionen der Mitglieder (Reiter „Zugriff“ der Einstellungen, siehe
[Rechte im Einsatz](rechte-im-einsatz.md)); dafür braucht es kein weiteres Modul. Tragen mehrere
Mitglieder dieselbe Funktion, steht das Sachgebiet einmal. Lassen sich die Mitglieder nicht
laden, nennt die Seite „Mitglieder: nicht geladen“.

Gepflegt wird, solange der Einsatz läuft. Die Eingabe am Ort braucht das Schreibrecht im
Fernmeldewesen und das Recht am Datensatz der Stelle: bei der Führungsstelle das der Einsatzdaten,
bei einem Abschnitt das Modul Einsatzabschnitte, bei einer Einheit das Modul Einheiten, bei einer
externen Stelle das Fernmeldewesen selbst. Fehlt eines, bleibt die Angabe lesbar stehen, etwa mit
„Einheiten: kein Schreibrecht“. „In Lagebericht übernehmen“ braucht zusätzlich das Modul
Lageberichte, „In Befehl übernehmen“ das Modul Aufträge. Auf schmalen Bildschirmen und ohne Netz lässt sich die Skizze nicht
bearbeiten; was sie ohne Netz zeigt, steht unter „Ohne Netz“. Einzelheiten stehen in
[Rechte im Einsatz](rechte-im-einsatz.md).

### Lücken

Eine Lücke steht dort, wo die Angabe fehlt: im Funkplan gestrichelt in der Zeile oder unter dem
Block, in der Skizze als gestricheltes Feld am Element. Lücken sind Abschnitte und Einheiten ohne
Sprechgruppe, Einheiten ohne Funkrufname, Einheiten ohne Telefon, Verbindungen ohne gemeinsame
Sprechgruppe, einsatzlokale Sprechgruppen ohne Zuordnung, Sprechgruppen mit nur einem Teilnehmer
und eine fehlende Verbindung zur Leitstelle. In der Skizze trägt eine Einheit ohne Funkrufname
„kein Rufname“, eine ohne Telefon „kein Telefon“; fehlt jede Leitstelle, steht „keine Leitstelle“
am Kasten „Einsatzleitung“. Im Funkplan stehen Leitstelle und eine nicht erfasste eigene
Führungsstelle über den Blöcken; „+ Leitstelle“ öffnet „Externe Stelle anlegen“ mit der Art
„Leitstelle“.

Kommunikationsplan, Funkplan und Skizze tragen denselben Kopf mit dem Zähler „Lücken“. Er zählt
alle Lücken zusammen; eine Einheit ohne Sprechgruppe und ohne Telefon zählt dabei zweimal, die
fehlende eigene Führungsstelle nicht. Fehlt eine Quelle, steht „—“ mit Grund statt einer Zahl.
„‹“ und „›“ wählen die vorige und die nächste Lücke, am Ende geht es vorn weiter; in der Skizze
steht der Fokus dann im Feld der Lücke, und die Eingabetaste öffnet sie. „Nur Lücken“ und
„Ausschnitt“ blenden im Kommunikationsplan und im Funkplan alles andere aus, in der Skizze tritt es
zurück. „Ausschnitt“ beschränkt Plan und Zähler auf einen Abschnitt mit seinen Unterabschnitten,
Einheiten, der Einsatzleitung und den externen Stellen; die fehlende Leitstelle zählt in jedem
Ausschnitt. Beides bleibt in der Adresse, ein Link zeigt dieselbe Sicht.

Jede Lücke öffnet ihren Ausweg: Rufname, Sprechgruppe und Telefon die Eingabe am Ort, die
Sprechgruppen-Lücken den Dialog „zuordnen“. In der Skizze nennt auch das Eigenschaftspaneel des
gewählten Elements unter „Lücken“ jede Lücke; ein Eintrag öffnet dieselbe Eingabe. Ohne
Schreibrecht oder ohne Verbindung bleibt die Lücke lesbar stehen, und der Kopf nennt den Grund
einmal.

Eine einsatzlokale Sprechgruppe ohne Zuordnung braucht zwei Teilnehmer: nach einer einzigen
Zuordnung trägt sie die Lücke „nur ein Teilnehmer“, und die Zahl im Kopf bleibt gleich. Der Dialog
nimmt deshalb mehrere Stellen in einem Zug. Eine Stelle, an deren Datensatz das Schreibrecht fehlt,
steht in der Auswahl gesperrt mit ihrem Grund, etwa „Einheiten: kein Schreibrecht“. Lehnt der Server
eine Stelle ab, bleibt der Dialog offen: der Grund steht darin, was schon zugeordnet ist, steht
unter „Teilnehmer“, der Rest bleibt gewählt. Eine externe Stelle wird als „bestehend“ zugeordnet;
„geplant“ setzt man im Kommunikationsplan oder in der Skizze. Solange der Dialog zuordnet, ist
„Abbrechen“ gesperrt. Fällt die Verbindung weg, während der Dialog offen ist, bleibt er mit der
Auswahl stehen; „Zuordnen“ ist gesperrt, bis die Verbindung wieder steht.

### Ordnung der Pläne

Der Funkplan lässt sich nicht sortieren und nur über „Nur Lücken“ und „Ausschnitt“ einschränken;
seine Folge ist die des Ausdrucks, die Nummern bleiben die des ganzen Plans. Die Blöcke
stehen TMO vor DMO, in jedem Block zuerst, wer leitet, dann Führungsstelle, Abschnitte und Einheiten
in der Folge der Führungsorganisation, externe Stellen und Komponenten. Der Kommunikationsplan steht
als Organigramm der Führungsebenen; diese Folge ist die Aussage. Welche Stellen ohne Sprechgruppe
sind, zeigt der Block „ohne Sprechgruppe“. Eine fehlende Angabe steht im Funkplan nur beim ersten
Vorkommen der Stelle gestrichelt, damit jede Lücke einmal zählt.

### Sprechgruppen ändern und entfernen

Bearbeiten und Entfernen gibt es nur für einsatzlokale Sprechgruppen dieses Einsatzes; die
Sprechgruppen des Katalogs pflegt die Administration in den Stammdaten. Wer einen Namen vergibt, den
es im Einsatz oder im Katalog schon gibt, bekommt eine Meldung statt einer stillen
Zusammenlegung. „Entfernen“ ist gesperrt, solange nicht alle Teilnehmer bekannt sind (etwa weil
eine Quelle fehlt: „Teilnehmer nicht vollständig bekannt“) oder an einer zugeordneten Stelle das
Schreibrecht fehlt. Ohne Netz sind alle diese Wege gesperrt. Ändert oder entfernt ein anderer
Arbeitsplatz eine Sprechgruppe, ziehen Liste und Skizze nach.

### Stellen aus den Stammdaten

Vorgeschlagen werden nur aktive externe Stellen der eigenen Organisation. Der Kommunikationsplan
kennt weniger Arten als die Stammdaten: eine Polizeidienststelle kommt als „Behörde“ hinein, eine
Hilfsorganisation als „Sonstige Stelle“. Übernommen werden Bezeichnung und Rufnummer als Text,
nicht der Funkrufname, denn der Plan sammelt Verbindungen außerhalb des Funks. Wird die Stelle
später in den Stammdaten umbenannt, geändert oder deaktiviert, bleibt der Kommunikationsplan, wie
er ist. Die Rufnummer wird als „Festnetz“ übernommen; ist sie eine Mobilnummer, lässt sich das
Mittel an der Verbindung ändern. Lässt sich die Rufnummer nicht speichern, steht die Stelle
trotzdem im Plan, und über dem Plan steht „Rufnummer nicht übernommen“ mit Grund.

### Fassungen

Eine Fassung hält Kommunikationsplan, Funkplan und Skizze so fest, wie sie beim Ausgeben
waren, und ändert sich danach nie; zurückziehen oder löschen lässt sie sich nicht, eine
Berichtigung ist die nächste Fassung. Die Nummern zählen je Einsatz. Festgehalten wird immer
der ganze Einsatz; der Ausschnitt bestimmt nur, was die Fassung zeigt. Das Ausgeben steht mit
Plänen, Ausschnitt, „gültig ab“, den Änderungen und der Zahl offener Lücken im
Einsatztagebuch.

Ausgeben darf, wer das Fernmeldewesen bearbeiten und alle Module lesen darf, aus denen die Pläne
entstehen; sonst nennt die Meldung das fehlende Modul. Ansehen darf jede Fassung, wer das
Fernmeldewesen lesen darf.

Je Ausschnitt gilt die Fassung mit der höchsten Nummer, deren „gültig ab“ erreicht ist; für einen
Abschnitt zählt auch eine Gesamtfassung. Im heutigen Stand nennt der Kopf die geltende Fassung
und die Änderungen seitdem. Ein Ausdruck des heutigen Stands trägt „Arbeitsstand, keine Fassung“.
Der Kommunikationsplan druckt quer; ob auf A4 oder A3, entscheidet der Druckdialog.

### Skizze als Anlage

Lagebericht und Befehl können die Fernmeldeskizze mit „Fernmeldeskizze anfügen“ als Bild
mitnehmen, wenn das Fernmeldewesen freigegeben ist. Gedruckt wird die Skizze mit dem Funkplan als Anlage.

### Was nicht vorkommt

- Die Spalte „Telefon“ zeigt die Tabelle am Bildschirm erst bei großer Fensterbreite, im Druck
  immer, im Lagebericht nie. Auf schmalen Bildschirmen stehen Rufname und Bemerkung unter der
  Stelle.
- Kontaktangaben und Namen des Personals stehen nie im Kommunikationsplan; die Besetzung steht
  dort nur als Sachgebiete unter „Stab“.
- Die Skizze zeigt keine Rufnummern und keine Personennamen; im Eigenschaftspaneel einer Stelle
  steht nur der Rufname, Telefon und weitere Verbindungen pflegt man am Datensatz.
- Weder Funkplan noch Skizze noch Kommunikationsplan schreiben ins Einsatztagebuch. Ausnahme:
  Ordnet die Skizze oder der Dialog „zuordnen“ einer Einheit eine Sprechgruppe zu oder löst die
  Skizze oder die Kanalbelegung sie, steht das im Einsatztagebuch, wie bei derselben Änderung auf
  der Seite der Einheit. Das Anlegen, Ändern und Entfernen der Sprechgruppe selbst steht dort nicht.
  Der Kommunikationsplan geht nicht in den Lagebericht; er wird gedruckt.

### Alte Adressen

Lesezeichen auf frühere Adressen führen weiter zum Fernmeldewesen, auch mit der
gewählten Darstellung. Die frühere Darstellung „Sprechgruppen“ führt auf den Funkplan.

### Ohne Netz

Der Kommunikationsplan bleibt ohne Netz lesbar, mit Besetzung; seine Bedienung ist dann gesperrt.
„Ausgeben …“ ist ohne Netz gesperrt.
Die eigene Führungsstelle hält die App ohne ihre Verbindungen vor: Nach einem Neuladen ohne Netz
steht ihre Zeile mit Rufname da, ihre Verbindungen im Kommunikationsplan und ihr Telefon in der
Funkplan-Tabelle als „nicht geladen“.

Die Fernmeldeskizze lässt sich ohne Netz nicht bearbeiten: sie wird gemeinsam und mit
Versionsprüfung bearbeitet. Ihre eigenen Daten (Lage der Elemente, Komponenten, Verbindungen,
Bereiche und Schriftfeld, auch der Name im Schriftfeld) hält die App vor, ebenso die
Sprechgruppen und die Mitglieder; nach einem Neuladen ohne Netz steht die Skizze mit Besetzung,
wie sie zuletzt mit Netz geladen war. Die Funkplan-Tabelle bleibt lesbar (siehe
[Arbeiten ohne Netz](ohne-netz.md)).

Die geltenden und die kommenden Fassungen lassen sich ohne Netz ansehen und drucken, wenn eine
Seite des Fernmeldewesens vorher mit Netz offen war. In einer solchen Fassung steht das Telefon der
eigenen Führungsstelle, wie es ausgegeben wurde. Eine abgelöste Fassung trägt in der Liste statt
„Ansehen“ „ohne Netz nicht geladen“.

## Grundlagen und Quellen

- FwDV 800, Anlage 1: Kommunikationsplan.
- FwDV 100, Anlage 5: Funkplan.
- DV 810.3, Anlage 7: Funkplan je Sprechgruppe.
- BBK, „Taktische Zeichen im Bevölkerungsschutz“, Anhang J.5: Fernmeldeskizze.
- DV 800, Nr. 1.5.1.1: Kommunikationsunterlagen im Befehl.
