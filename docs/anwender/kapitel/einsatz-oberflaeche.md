---
titel: Einsatz auswählen und Oberfläche
gruppen: [alle]
reihenfolge: 50
quellen: [frontend/src/einsatz/EinsatzRahmenWahl.tsx, frontend/src/lebenslinie/rahmen/, frontend/src/pages/BenutzerPage.tsx, crates/lifeline-einsatz/src/uebernahme/, frontend/src/huelle/faehigkeiten.ts, crates/lifeline-fachmodule/src/alarmuebernahme/veranstaltung.rs, frontend/src/einsatzvorschlag/EinsatzvorschlagBand.tsx, frontend/src/einsatzvorschlag/EinsatzvorschlagAnsicht.tsx, frontend/src/einsatzvorschlag/einsatzvorschlagText.ts, src/routes/einsatzvorschlag.rs, crates/lifeline-einsatz/src/benachrichtigung/einsatzvorschlag.rs, frontend/src/components/Erfassung.tsx, frontend/src/components/VerlassenRueckfrage.tsx, frontend/src/routing/useAdressWert.ts, frontend/src/components/RollWiederherstellung.tsx, frontend/src/components/useKontextMenue.ts, frontend/src/components/KontextMenue.tsx, frontend/src/components/datensichtKontext.ts, frontend/src/components/useDatensatzKontextMenue.tsx, frontend/src/components/ZeilenMenueAusloeser.tsx, frontend/src/components/KatalogTabelle.tsx, frontend/src/components/kartenKontext.ts, frontend/src/components/useKartenKontext.tsx, frontend/src/chat/NachrichtenStrom.tsx, frontend/src/meldungen/MeldungKarte.tsx, frontend/src/nachforderungen/NachforderungKarte.tsx, frontend/src/auftraege/AuftragKarte.tsx, frontend/src/auftraege/AuftragTeile.tsx, frontend/src/abloesung/AbloesungKarte.tsx, frontend/src/verpflegung/StellenListe.tsx, frontend/src/verpflegung/ZeitfensterKarte.tsx, frontend/src/verpflegung/AusgabeAnsicht.tsx, frontend/src/betreuung/StellenBlock.tsx, frontend/src/betreuung/BezirkTabelle.tsx, frontend/src/pages/EinsaetzePage.tsx, frontend/src/pages/einsatzVorlageWahlKern.ts, frontend/src/pages/MitgliederKlappteil.tsx, frontend/src/anzeige/Ortsfeld.tsx, frontend/src/anzeige/Kartenausschnitt.tsx, frontend/src/einsatz/EinsatzLayout.tsx, frontend/src/einsatz/EinsatzSwitcher.tsx, frontend/src/einsatz/einsatzNebenzeile.ts, frontend/src/einsatz/DefaultModulRedirect.tsx, frontend/src/einsatz/IconRail.tsx, frontend/src/einsatz/ModulPanel.tsx, frontend/src/einsatz/modulRegistry.ts, frontend/src/einsatz/sprungmarken.ts, frontend/src/components/AppLayout.tsx, frontend/src/components/Kopfleiste.tsx, frontend/src/components/CommandPaletteTrigger.tsx, frontend/src/einsatz/AlarmZentrale.tsx, frontend/src/components/BenutzerMenu.tsx, frontend/src/einsatz/einsatzRueckweg.ts, frontend/src/components/ebene1Seite.ts, frontend/src/hilfe/HilfePage.tsx, frontend/src/components/AnzeigeLeisten.tsx, frontend/src/pages/einstellungen/EinsatzAnzeige.tsx, frontend/src/pages/ProfilPage.tsx, frontend/src/command-palette/, frontend/src/theme/darstellungOptionen.ts, frontend/src/theme/dichte.ts, frontend/src/theme/helligkeit.ts, frontend/src/einsatz/aktiveWarnung.ts, frontend/src/anzeige/koordinatenSystemStore.ts, frontend/src/anzeige/zeitDarstellungStore.ts, frontend/src/anzeige/zeitDarstellung.ts, frontend/src/anzeige/ZeitpunktEingabe.tsx, frontend/src/anzeige/zeitParser.ts, frontend/src/anzeige/zeitSchnellwahl.ts, frontend/src/live/LiveStatusBanner.tsx, frontend/src/live/liveVerbindung.ts, src/routes/einsatz.rs, crates/lifeline-einsatz/src/benachrichtigung/text.rs, frontend/src/alarm/, frontend/src/components/untereLeiste.ts, frontend/src/pages/BenachrichtigungenPage.tsx, crates/lifeline-einsatz/src/benachrichtigung/, src/routes/web_push.rs, src/routes/ios_push.rs, crates/lifeline-fachmodule/src/ios_push/, ios/App/AppModell.swift, ios/Benachrichtigungsdienst/Dienst.swift, ios/LifelineKern/Sources/LifelineKern/PushAnmeldungen.swift, crates/lifeline-einsatz/src/auth/session.rs, frontend/src/instanz/InstanzkopplungSeite.tsx, crates/lifeline-fuehrung/src/instanz/spiegel/hinweis.rs, frontend/src/etb/zeilenAktionen.ts, frontend/src/etb/berichtigen.ts, frontend/src/etb/EtbZeitachse.tsx, frontend/src/abloesung/schichtplan/SchichtplanRaster.tsx, frontend/src/components/instrument/Uebung.tsx, frontend/src/components/useDokumentTitel.ts, frontend/src/components/AdminPage.tsx, frontend/src/einsatz/kategorieModul.ts, frontend/src/components/EinsatzSeite.tsx, frontend/src/components/EinsatzSeite.css, frontend/src/einsatz/EinsatzRahmenKontext.tsx, frontend/src/components/SprungZumInhalt.tsx, frontend/src/components/Fehlergrenze.tsx, frontend/src/components/KachelGrenze.tsx, frontend/src/components/SeitenZustand.tsx, frontend/src/components/DeeplinkHinweis.tsx, frontend/src/api/clientFehler.ts, frontend/src/hilfe/HilfeSeitenleisteProvider.tsx, frontend/src/hilfe/HilfeSeitenleiste.tsx, frontend/src/hilfe/HilfeKnopf.tsx, frontend/src/hilfe/kontextKapitel.ts, frontend/src/hilfe/tastenkuerzel.ts, frontend/src/hilfe/WillkommenKarte.tsx, frontend/src/hilfe/rundgang/]
---

## Überblick

Nach der Anmeldung zeigt Lageline die **Einsatzliste**. Von dort öffnet jede Person die
Einsätze, in denen sie mitarbeitet. Im Einsatz gliedert sich die Oberfläche in die
**Kopfzeile** oben, die **Kategorien** am linken Rand, die **Module** der gewählten Kategorie
daneben und die Seite des Moduls. Die **Sprungpalette** erreicht jedes Modul, jeden Einsatz und
viele Datensätze über die Tastatur.

Wie die App aussieht, stellt jedes Gerät selbst ein, die **Umstände**: Licht (Tag oder Dämmerung),
Hand (Maus, Finger, Handschuh) und Helligkeit. Das Kapitel richtet sich an alle,
die Lageline bedienen.

## Abläufe

### Einen Einsatz öffnen

1. Die Einsatzliste öffnen: Sie erscheint nach der Anmeldung. Aus einem Einsatz führt „Alle
   Einsätze …“ im Menü am Einsatznamen dorthin, auf großen Monitoren auch „Lageline“ links
   oben in der Kopfzeile.
2. Die Kachel des Einsatzes wählen. Sie nennt Status, Einsatzart, die eigene Rolle („Eigene
   Rolle: …“), den Einsatzleiter („EL …“, sonst „EL nicht erfasst“) und, soweit erfasst, Ort,
   Einsatznummer, Beginn („seit …“) und Stichwort. Eine Übung trägt statt der grauen Einsatzart
   die violette Marke „ÜBUNG“.

   ![Einsatzliste unter der Kopfzeile: die Kachel „Neuer Einsatz“ und die Kachel eines laufenden Übungseinsatzes mit „Eigene Rolle: Einsatzverwaltung“, Ort und „EL Max Mustermann“](../bilder/einsatz-oberflaeche/einsatzliste.png)

„Eigene Rolle: Einsatzverwaltung“ nennt nur die eigenen Rechte im Einsatz. Wer den Einsatz führt,
steht unter „EL“; festgelegt wird er bei der Führungsstelle (siehe
[Einsatzdaten und Führungsstelle](einsatzdaten.md)).

Ab acht laufenden Einsätzen steht über den Kacheln das Suchfeld „Einsätze durchsuchen“; es
sucht in Bezeichnung, Ort und Stichwort. Abgeschlossene Einsätze stehen kleiner darunter unter
„Abgeschlossen“.

Legt jemand anderes einen Einsatz an, während der Zeiger über den Kacheln steht oder eine Kachel
den Fokus hat, rückt keine Kachel. Unter den Kacheln steht dann „1 neuer Einsatz“; „anzeigen“
holt ihn in die Liste. Sonst ordnet er sich ein, sobald Zeiger und Fokus die Kacheln verlassen.

### Einen Einsatz anlegen

Für System-Admins und Führungskräfte der Organisation:

1. In der Einsatzliste „Neuer Einsatz“ wählen.
2. Im Dialog „Neuen Einsatz anlegen“ steht oben die „Vorlage“, vorbelegt mit „Alle Module“.
   Darunter steht, wie viele Module der neue Einsatz zeigt. Nach Bedarf eine Einsatz-Vorlage
   wählen, etwa „MANV“. Ist das Stichwort mit einer Vorlage gekoppelt, stellt es sie selbst ein;
   die mitgelieferten Stichworte sind es (etwa „MANV15“ mit „MANV“, „B2“ mit „Kleinlage“). Gibt
   die Vorlage eine Einsatzart vor, steht sie unter „Einsatzart“, solange diese nicht von Hand
   geändert wurde.
3. Die „Bezeichnung“ eintragen, dazu „Stichwort“, „Einsatzart“ und „Alarmzeit“. Die
   Stichwort-Vorschläge erscheinen beim Tippen. Die Alarmzeit ist mit dem jetzigen Zeitpunkt
   vorbelegt.
4. Wenn bekannt, den „Einsatzort“ eintippen und mit Enter oder „Ort suchen“ suchen, dann einen
   der Treffer wählen. Ein kleiner Kartenausschnitt zeigt den gewählten Ort; die Nadel lässt sich
   ziehen. Darunter steht dann der Ortsname der neuen Stelle, und „Als Adresse übernehmen“ setzt
   ihn als Einsatzort. Kann der Browser keine Karte zeichnen, steht dort „Karte auf diesem Gerät nicht
   darstellbar“, und der Ort wird trotzdem übernommen. Freier Text ohne Suche geht auch; den Punkt
   dazu setzt „Auf Karte wählen“, oder er wird später in den Einsatzdaten nachgetragen. Eine
   getippte Koordinate gilt gleich als Punkt.
5. Sollen gleich weitere Personen mitarbeiten, „Mitglieder“ aufklappen und sie unter „Personen“
   wählen. Jede steht zuerst auf „Führungspersonal“; die Rolle lässt sich je Person ändern. Der
   Kopf zeigt die Wahl auch zugeklappt, etwa „Einsatzverwaltung + 2 Personen“.
6. „Anlegen“ wählen. Die App öffnet den neuen Einsatz.

Wer anlegt, ist immer Einsatzverwaltung. Die gewählten Personen sind gleich Mitglied und bekommen
die Benachrichtigung „Aufgenommen in …“. Kann eine Person nicht aufgenommen werden, etwa weil ihr
Zugang inzwischen deaktiviert ist, entsteht der Einsatz nicht; der Dialog nennt die Person, und
nach dem Entfernen aus der Wahl lässt er sich erneut anlegen. Später kommen Mitglieder unter
„Einstellungen“, „Zugriff“ dazu.

Eine Einsatz-Vorlage blendet die Module aus, die sie nicht zeigt; im neuen Einsatz fehlen sie in
der Navigation. Eine von Hand gewählte Vorlage bleibt stehen, auch wenn danach ein gekoppeltes
Stichwort gewählt wird. Ohne Vorlage der Organisation fehlt das Feld „Vorlage“. Die Vorlagen pflegt
die Verwaltung (Kapitel [Stammdaten](stammdaten.md)); im Einsatz lassen sich die Module unter
„Einstellungen“ wieder einschalten (Kapitel
[Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)).

### Einen Einsatzvorschlag übernehmen

Für System-Admins und Führungskräfte der Organisation, sobald die Leitstelle Alarme schickt
(Kapitel [Anbindungen](anbindungen.md)):

1. Über den Kacheln der Einsatzliste steht „Einsatzvorschläge“, je Alarm eine Zeile mit
   Alarmzeit, Quelle, Einsatznummer, Stichwort und Einsatzort. „Ansehen“ zeigt die ganze Meldung
   mit Meldebild, Meldendem, Einsatzmitteln und Verlauf.
2. „Einsatz anlegen“ wählen. Der Dialog „Neuen Einsatz anlegen“ öffnet vorbelegt: „Bezeichnung“
   aus Stichwort und Ort, „Stichwort“, „Alarmzeit“ des Absenders und „Einsatzort“ samt Punkt.
   Ein Stichwort mit Vorlage stellt sie ein. Oben steht „Aus Einsatzvorschlag“ mit der Quelle.
3. Die Angaben prüfen, nach Bedarf ändern und „Anlegen“ wählen. Die App öffnet den neuen Einsatz.

Sollen gleich Helfer kommen, statt „Anlegen“ „Anlegen und Helfer alarmieren“ wählen: Die App
öffnet den neuen Einsatz und darin den Dialog „Helfer alarmieren“; ausgelöst wird dort erst mit
„Alarm auslösen“ (Kapitel [Helfer alarmieren](helfer-alarmieren.md)). Bei einem Probealarm und
bei einer Veranstaltung fehlt dieser Knopf.

Gehört der Alarm zu einem laufenden Einsatz, statt „Einsatz anlegen“ „Verknüpfen …“ wählen, unter
„Laufender Einsatz“ den Einsatz wählen und „Verknüpfen“ wählen. Ein Fehlalarm oder eine doppelte
Zeile geht über „Verwerfen“ und die Rückfrage aus der Liste.

### Zwischen Einsätzen wechseln

1. In der Kopfzeile auf den Namen des Einsatzes tippen. Das Menü listet die laufenden Einsätze;
   unter jedem Namen stehen Einsatzart, Einsatznummer und Ort, soweit sie vorliegen. Bei einer
   Übung entfällt die Einsatzart, die Marke „ÜBUNG“ nennt sie schon. Hat ein Einsatz keine
   Nummer, steht an ihrer Stelle sein Beginn, etwa „seit 14nov26“.
2. Einen anderen Einsatz wählen, oder „Alle Einsätze …“ für die Einsatzliste. Der andere Einsatz
   öffnet in demselben Modul, auf dessen Startseite: wer in „Fahrzeuge“ wechselt, sieht dort die
   Fahrzeugliste des anderen Einsatzes. Ein geöffnetes Fahrzeug, eine Auswahl oder ein Filter
   bleiben im alten Einsatz zurück.

Ist das Modul im anderen Einsatz nicht freigegeben (ausgeblendet durch die Vorlage oder für die
eigene Rolle gesperrt), öffnet er ohne Hinweis sein Standardmodul. Der Einsatzwechsel in der
Sprungpalette führt ebenso in dasselbe Modul, auch mit **Strg+↵** im anderen Fenster. Die Ankunft
zählt nicht als Besuch: „Zuletzt besucht“ in der Palette bleibt dabei unverändert.

### Ein Modul öffnen

1. Links eine Kategorie wählen: „Führung“, „Kräfte“ (Kräfte & Mittel), „Betroffene“ (Betroffene &
   Schäden), „Lage“, „Kommunikation“ oder unten „Einstellungen“. Das ETB steht
   unter „Führung“, direkt hinter dem Überblick. Die App springt in das Modul der
   Kategorie, das in diesem Einsatz zuletzt offen war, beim ersten Mal in ihr erstes Modul, und
   zeigt daneben ihre Module. Unter jedem Modul steht in bis zu zwei Zeilen, was es enthält.

   ![Geöffneter Einsatz: Kopfzeile mit Einsatzname, Suchen, Alarmzentrale, Verbindungszeichen und Uhr; links die Kategorien, daneben die Module der Kategorie „Führung“, rechts der Überblick](../bilder/einsatz-oberflaeche/arbeitsflaeche.png)

2. In der Modulliste das Modul wählen. Die Zahl neben einem Modul zählt dessen Inhalt, etwa
   Einträge im Einsatztagebuch, offene Aufträge oder ungelesene Nachrichten im Chat.
3. Die Modulliste einklappen: unten in der Kategorienleiste „Menü“ wählen, oder ein zweites
   Mal auf die offene Kategorie tippen. „Menü“ klappt sie wieder aus. Eingeklappt bleibt sie
   auch beim Sprung in eine andere Kategorie.

Ein Modul lässt sich auch in einem neuen Tab öffnen, etwa für einen zweiten Bildschirm: mit
**Strg+Klick** (am Mac **⌘+Klick**) oder der mittleren Maustaste auf das Modul, oder über „In
neuem Tab öffnen“ im Menü der rechten Maustaste. Eine Kategorie öffnet so ihr erstes Modul.
Gesperrte Module öffnen sich auf keinem dieser Wege. Wie zwei Fenster derselben Anmeldung an
zwei Bildschirmen zusammenarbeiten, steht im Kapitel [Mehrere Bildschirme](mehrere-bildschirme.md).

Auf schmalen Schirmen (Tablet hochkant, Telefon) stehen Kategorien und Module hinter
„Navigation öffnen“ links oben.

### Mit der Sprungpalette springen

1. **Strg+K** drücken (am Mac **⌘K**) oder in der Kopfzeile „Suchen“ wählen. Auf dem Handy steht
   „Suchen“ im Einsatz oben in der Navigation („Navigation öffnen“ links oben).
2. Einige Buchstaben tippen, etwa den Namen eines Moduls, eines Fahrzeugs oder einer Person.

   ![Sprungpalette mit der Eingabe „betr“, oben die Treffer „Betreuung“ und „Betroffene“, unten die Tastenhinweise](../bilder/einsatz-oberflaeche/sprungpalette.png)

3. Mit den Pfeiltasten einen Treffer wählen und mit **↵** öffnen; **Strg+↵** (am Mac **⌘↵**)
   öffnet ihn im anderen Fenster derselben Anmeldung, gibt es keins, in einem neuen Fenster.
   **→** am Ende der Eingabe zeigt eine Vorschau, **Esc** schließt die Palette.

„Erinnerung anlegen“ in der Palette springt nicht, sondern öffnet „Neue Erinnerung“ über der
Seite; daneben steht sein Kürzel **Strg+Shift+E** (am Mac **⌘⇧E**).

Ein Zeichen am Anfang der Eingabe grenzt die Suche ein: **>** nur Aktionen, **#** nur das
Einsatztagebuch (`#42` findet Eintrag 42), **@** nur Personen und Kräfte. Auf einem Gerät mit
Touch stehen diese Filter als Knöpfe am unteren Rand der Palette.

### Hilfe zur Seite öffnen

1. In der Kopfzeile das Fragezeichen „Hilfe zu dieser Seite“ wählen oder **?** drücken (außerhalb
   eines Eingabefelds); **F1** geht auch aus einem Eingabefeld. Auf dem Handy steht „Hilfe zu
   dieser Seite“ im Einsatz unten in der Navigation. In der Sprungpalette heißt der Befehl
   ebenso.
2. Rechts öffnet sich eine Seitenleiste mit dem Kapitel zur Seite, auf der man gerade arbeitet.
   Die Seite bleibt daneben bedienbar. Wechselt man das Modul, wechselt das Kapitel mit.
3. „In der Hilfe öffnen“ zeigt das Kapitel in der vollen Hilfe, am breiten Bildschirm mit Maus in
   einem neuen Tab. „Alle Kapitel“ führt zur Übersicht. Ein Verweis im Text öffnet das genannte
   Kapitel in der vollen Hilfe.
4. Mit Tastatur zeigt der Reiter „Tastenkürzel“ die Tasten, die überall gelten, die der
   Sprungpalette und die des aktuellen Moduls zuerst. Der Palettenbefehl „Tastenkürzel“ öffnet
   ihn direkt. **Esc**, **?** oder das Kreuz schließen die Leiste.

Beim ersten Besuch steht über der Einsatzliste eine Willkommenskarte mit den wichtigsten
Handgriffen und dem Link „Einweisung lesen“. „Verstanden“ oder das Kreuz schließen sie für immer,
auf jedem Gerät derselben Person.

### Den Rundgang starten

Der Rundgang zeigt in Sprechblasen, wo was liegt. Es gibt ihn in zwei Teilen: auf der Einsatzliste
(Einsatzkachel, Suche, Hilfe, Benutzermenü) und im Einsatz (Kopfzeile, Kategorien, Module, Suche,
Hilfe).

1. Auf der Willkommenskarte „Rundgang starten“ wählen oder in der Sprungpalette „Rundgang“. Es
   startet der Teil zur Seite, die gerade offen ist.
2. „Weiter“ und „Zurück“ blättern, unten in der Sprechblase steht der Schritt („2/5“). „Fertig“, „Rundgang beenden“
   oder **Esc** beenden ihn.

Von selbst erscheint der Teil zur Einsatzliste einmal beim ersten Besuch, solange die
Willkommenskarte noch steht. Der Teil zum Einsatz erscheint von selbst nur beim ersten Öffnen einer
**Übung**, nie in einem Realeinsatz. Beides gilt je Person auf jedem Gerät; ein abgebrochener
Rundgang kommt nicht von selbst wieder. Auf dem Handy gibt es den Rundgang nicht. Ist die Liste der
Module zugeklappt, zeigt der Rundgang auf die Kategorien und klappt nichts auf.

### Aktionen einer Zeile über das Kontextmenü aufrufen

1. Mit der rechten Maustaste auf eine Zeile oder Karte einer Liste klicken, neben ihren Titel. Am
   Tablet lange auf die Zeile drücken, ohne den Finger zu bewegen. Steht der Fokus in der Zeile,
   öffnet auch die Kontextmenü-Taste oder **Umschalt+F10** das Menü.
2. Im Menü einen Eintrag wählen. Oben steht die sichtbare Aktion der Zeile (etwa „Entlassen“),
   darunter die Einträge des Menüs „⋮“, Unumkehrbares rot unter einem Strich. **Esc** schließt das
   Menü, ohne etwas auszulösen.

### Licht, Hand und Helligkeit einstellen

In der neuen Oberfläche stehen sie nur im Kopf unter „Umstände“ (siehe „Neue Oberfläche“). In der
bisherigen Oberfläche und außerhalb eines Einsatzes:

1. Oben rechts das „Benutzermenü“ öffnen (auf dem Handy im Einsatz: unten in der Navigation).
   Unter „Umstände“ stehen drei Leisten.
2. In der Leiste „Licht“ „Tag“, „Dämmerung“ oder „Gerät“ wählen.
3. In der Leiste „Hand“ „Maus“, „Finger“ oder „Handschuh“ wählen.
4. In der Leiste „Helligkeit“ eine Stufe von „100“ bis „20“ (in Prozent) wählen.

   ![Benutzermenü mit der Gruppe „Umstände“: drei Leisten für Licht, Hand und Helligkeit, die gewählte Stufe jeweils hervorgehoben](../bilder/einsatz-oberflaeche/darstellung.png)

Die gewählte Stufe ist in ihrer Leiste hervorgehoben. Jede Wahl gilt sofort, das Menü bleibt
dabei offen; **Esc** oder ein Klick daneben schließt es. Mit der Tastatur führt **Tab** vom Menü
in die Leisten und von Leiste zu Leiste, die **Pfeiltasten** wählen innerhalb einer Leiste.
Dieselben drei Leisten stehen in der bisherigen Oberfläche im Einsatz unter „Einstellungen“ im
Reiter „Umstände“ und im Profil im Bereich „Darstellung auf diesem Gerät“; dort gelten sie genauso
nur für dieses Gerät und brauchen kein Recht, auch nicht im abgeschlossenen Einsatz. Außerdem
stehen die Einstellungen in beiden Oberflächen in der Sprungpalette („Licht: …“, „Hand: …“,
„Helligkeit: …“).

Ist im Einsatz eine Warnung aktiv, lässt sich die Anzeige nicht unter eine Untergrenze dimmen: die
Leiste nennt sie („mindestens 80 % (Warnung aktiv)“), die dunkleren Stufen sind gesperrt, und eine Wahl
darunter steht als „Gewählt 40 %, wirkt 80 %“ unter der Leiste. Endet die Warnung, gilt wieder die
eigene Wahl.

### Die neue Oberfläche einschalten

Für System-Admins, je Person:

1. In der Verwaltung unter „Benutzer“ im Aktionsmenü der Zeile der Person „Bearbeiten“ wählen.
2. Im Dialog „Benutzer bearbeiten“ den Schalter „Neue Oberfläche in Übungen“ einschalten,
   zum Zurückkehren ausschalten. Er wird sofort gespeichert, ohne „Speichern“.
3. Den Dialog schließen. Hat die Person eine Übung offen, lädt sie die Seite neu.

### Mit neuer Oberfläche

1. Einen der fünf Bereiche „Führung“, „Kräfte“, „Betroffene“, „Lage“ oder „Kommunikation“ wählen,
   am Rechner oben, an Tablet und Handy unten, danach das Modul. Am Handy öffnet der Name der Seite
   oben ihre Module, dazu „Alle Bereiche“, „Suchen“ und „Umstände“. Mit Handschuh stehen am Handy
   unten nur „Überblick“, „Eintragen“ und „Bereiche“; „Bereiche“ öffnet die fünf.
2. Links oben den Namen des Einsatzes wählen, um den Einsatz zu wechseln oder „Zugang zum Einsatz“
   und „Einstellungen“ zu öffnen.
3. „Umstände“ wählen und einstellen, wie gerade gearbeitet wird: unter „Licht“ „Tag“, „Dämmerung“
   oder „Nacht“, unter „Hand“ „Maus“, „Finger“ oder „Handschuh“, dazu „Dunkler“ und „Heller“.

   ![Neue Oberfläche mit dem Blatt „Umstände“: Licht mit Tag, Dämmerung und Nacht, Hand mit Maus, Finger und Handschuh, darunter die Helligkeit; oben die fünf Bereiche, unten Zeitlinie und Schreibzeile](../bilder/einsatz-oberflaeche/neue-oberflaeche.png)

4. Kommt ein Alarm, steht er rot unter dem Kopf: „Öffnen“ führt zur Sache, „Gesehen“ nimmt die
   Zeile weg. Am Handy ist sie eine Zeile mit dem Anfang des Texts; ein Druck auf sie öffnet die
   Alarme, dort stehen der ganze Text, „Öffnen“ und „Gesehen“.
5. Wer sich kümmert, wählt oben die Glocke und beim Alarm „Ich übernehme das“. Das geht mit
   Schreibrecht im Modul der Sache. Dauert es länger, unter „Noch dran“ „15 min“, „30 min“ oder
   „60 min“ wählen; „Abgeben“ macht den Alarm wieder frei.
6. Unten in der Schreibzeile „Von“ und „Text“ ausfüllen und „Eintragen“ wählen: Der Eintrag steht im
   Einsatztagebuch, ohne die Seite zu verlassen. Am Handy öffnet „Eintragen“ die Felder. Gleich
   nach Enter ist die Zeile frei für den nächsten Eintrag, auch wenn der Server noch nicht
   geantwortet hat; dauert es länger, steht „Wird gespeichert“. Wird ein Eintrag abgelehnt, während
   schon der nächste dasteht, bleibt der neue Text, und daneben steht „Vorheriger Eintrag nicht
   eingetragen“ mit dem Grund; „Zeigen“ holt ihn, der neue wartet so lange. Steht dort „Aus diesem
   Entwurf steht schon ein Eintrag im ETB“, zuerst im Einsatztagebuch nachsehen: Er kam schon einmal
   an, mit anderem Text oder anderen Dateien. „Trotzdem eintragen“ legt einen zweiten an.
7. Kommt etwas dazwischen, „Neuer Eintrag“ wählen, am Rechner und am Handy im Querformat unter
   „Dazu“: Der begonnene liegt beiseite, „1 beiseite“ holt ihn zurück. Liegen mehrere da, stehen sie
   mit Uhrzeit und Anfang zur Wahl, und „Zurückholen“ öffnet den gewählten. „Verwerfen“ löscht einen
   begonnenen Eintrag nach einer Rückfrage.
8. Stimmt etwas am eben gesendeten Eintrag nicht, neben „Nr. … eingetragen“ „Berichtigen“ wählen; das
   steht dort zehn Sekunden. „Von“, „An“, „Meldeweg“ und der Text sind schon ausgefüllt. Ändern und
   „Eintragen“ wählen: Es entsteht eine Berichtigung, der alte Eintrag bleibt. „Abbrechen“ lässt alles,
   wie es war. Ein begonnener Eintrag wartet so lange und steht danach wieder da.
9. Seltenes steht unter „Dazu“: „Meldeweg“, „Veranlassung“ und bei Meldung und Lage das Häkchen
   „Meldungseingang“, ob daraus auch eine Meldung wird. Was gesetzt ist, bleibt auch zugeklappt zu
   sehen und lässt sich dort ändern. Nach dem Eintragen steht alles wieder auf der Vorgabe.
10. Mit „Datei wählen“ unter „Dazu“ Fotos oder Dokumente mitgeben, höchstens zehn je Eintrag und je
    25 MiB. „Entfernen“ nimmt eine wieder weg. Der Eintrag entsteht erst, wenn alle hochgeladen sind.
    Wird die Seite vorher neu geladen, steht „Nach dem Neuladen fehlt“ mit dem Namen da: die Datei neu
    wählen oder „Weglassen“. Bis dahin trägt „Eintragen“ nichts ein und nennt die fehlende Datei. Was
    schon hochgeladen war, ist noch da.
11. Mit „Textbaustein“ unter „Dazu“ oder „/“ im Text einen vorbereiteten Text einsetzen. Was noch
    fehlt, steht in eckigen Klammern, etwa „[Einheit]“, und ist gleich ausgewählt; die Tabulatortaste
    oder „Zeigen“ führt zur nächsten Lücke. Ist noch eine offen, fragt die Taste nach: „Trotzdem
    eintragen“. „@“ im Text wählt eine Einheit für „Von“ oder „An“.
12. „Eigene Stelle“ unter „Dazu“ nennt, von wo aus eingetragen wird, etwa „ELW 1“. Ist sie
    übernommen, muss nur noch die andere Seite des Gesprächs eingetragen werden.

### Eine Zeit eintragen

1. Ins Zeitfeld klicken. Der bisherige Wert ist markiert, Tippen ersetzt ihn.
2. Die Zeit tippen, etwa „1430“ für heute 14:30 oder „101430okt26“ für den 10. Oktober 2026,
   14:30. Neben dem Feld steht, wie die Eingabe gelesen wird („= 171430okt26“).
3. Mit Enter übernehmen. In einem Formular sendet derselbe Tastendruck das Formular ab.

Wer lieber wählt: „Kalender und Uhrzeit“ neben dem Feld öffnen, einen Tag wählen, unter
„Uhrzeit“ die Uhrzeit eintragen und „Übernehmen“. Dort stehen auch die Schnellwahlen, etwa
„jetzt“ und „−5 min“ oder „+30 min“. Escape verwirft eine angefangene Eingabe.

### Auf eine Benachrichtigung reagieren

1. Die Meldung lesen: Ein Alarm steht in der Alarmzone direkt unter der Kopfzeile, ein Eingang
   im Eingangsband unten. Vorn steht die Art, etwa „Auftrag überfällig“ oder „Neuer Auftrag“,
   dahinter, wo vorhanden, der Gegenstand: beim Auftrag Nummer und Anfang des Auftragstexts
   („#12 · Wasserentnahme an der Mühlbachbrücke …“), beim Befehl oder Lagebericht der Titel
   („Neuer Befehl: Räumung Nord“), bei einer Gefahr ihre Bezeichnung, bei einer Nachforderung
   Art und Bezeichnung, bei einer Erwähnung im Chat Absender und Textanfang. Antwortet die App
   damit nicht binnen anderthalb Sekunden, steht nur die Kennung, etwa „Auftrag #12“.
2. „Öffnen“ wählen, um zum Gegenstand zu springen, oder „Gelesen“, um auf der Seite zu bleiben.
   Stehen im Eingangsband mehrere Eingänge, führt der Knopf in das Modul, etwa „Zu Aufträgen“;
   kommen sie aus mehreren Modulen, öffnet „Ansehen“ die Liste der Eingänge.
3. Wer einen Alarm oder das Band nur aus dem Weg haben will, wählt ✕ („Ausblenden, ohne zu
   quittieren“).

„Öffnen“, „Gelesen“ und ein Sprung aus dem Band quittieren die Benachrichtigung: Sie verschwindet
auch in anderen Tabs und auf anderen Geräten derselben Person. ✕ quittiert nichts: Der Eintrag
bleibt unter „Eingänge“ bei „Neu“ und kommt in diesem Tab nicht wieder, bis der Tab geschlossen
wird; andere Tabs und Geräte zeigen ihn weiter. „Ansehen“ quittiert ebenfalls nichts.

### Eingänge nachlesen

1. In der Kopfzeile „Eingänge“ wählen (das Zeichen des Posteingangs; die Zahl darüber nennt die
   ungelesenen). Auf dem Handy und auf dem Tablet mit Finger trägt die Alarmzentrale die Zahl:
   sie öffnen und „Eingänge, … ungelesen“ wählen.
2. Unter „Neu“ stehen die ungelesenen Eingänge, unter „Früher“ die gelesenen, jeweils mit der
   Uhrzeit, der Art und der Kennung. Unter „Neu“ steht dazu der Gegenstand wie in Alarmzone und
   Eingangsband.
3. Einen Eintrag wählen: Die App springt zum Gegenstand, der Eintrag gilt als gelesen.
4. Oder „Alle gelesen“ wählen: Alle Eingänge des Einsatzes gelten als gelesen, auf allen Geräten
   der Person. Alarme bleiben, bis jemand sie selbst öffnet oder schließt.

Steht nach „Alle gelesen“ „Nicht gespeichert, bitte noch einmal.“, hat der Server die Änderung
nicht angenommen. Ohne Netz zeigt „Eingänge“ den Stand der letzten Verbindung („Stand HH:MM ·
offline“), auch nach einem Neuladen; „Alle gelesen“ merkt die App dann vor („Offline vorgemerkt“),
die Zahl verschwindet sofort, und die Markierung geht hinaus, sobald wieder Netz da ist. Was bis
dahin neu eingeht, bleibt ungelesen. Einen einzelnen Eintrag ohne Netz zu öffnen, markiert ihn
ebenso: Die Zahl sinkt sofort, die Markierung geht hinaus, sobald wieder Netz da ist.

### Eingänge auf diesem Gerät stumm schalten

1. In der Kopfzeile „Eingänge“ wählen.
2. Oben in der Liste „Stumm“ wählen. Unter „Stumm auf diesem Gerät“ steht je Eingang ein Schalter,
   etwa „Neuer Auftrag“.
3. Den Schalter eines Eingangs einschalten, der auf diesem Gerät leise bleiben soll, oder
   ausschalten, um ihn wieder zu hören. Die Änderung gilt sofort; der Knopf zeigt danach, wie
   viele stumm sind, etwa „Stumm · 2“.

### Benachrichtigungen einstellen

1. Oben rechts das „Benutzermenü“ öffnen und „Benachrichtigungen“ wählen. Im Einsatz führt auch
   „Benachrichtigungen einstellen →“ unten in den „Eingängen“ dorthin.
2. Unter „Hinweise“ den Schalter einer Art ausschalten, deren Hinweise nicht mehr erscheinen
   sollen, oder einschalten, um sie wieder zu bekommen. Die Änderung gilt sofort.

Unter „Alarme“ stehen die Arten, die sich nicht abschalten lassen, mit „immer an“. Steht an einer
Zeile „nicht gespeichert“, hat der Server die Änderung nicht angenommen; der Schalter steht wieder
wie vorher.

„Testbenachrichtigung“ unter „Test“ zeigt sofort eine Meldung des Betriebssystems und spielt den
kurzen Ton (nicht bei „Ton stumm“), auch wenn der Tab vorn ist; hat der Browser noch nicht nach der
Erlaubnis gefragt, fragt er zuerst. Daneben erscheint „gesendet“ oder, warum keine Meldung kam,
„blockiert“ (im Browser verweigert), „nicht verfügbar“ (das Gerät kann keine zeigen) oder „aus“
(die Frage blieb ohne Antwort).

### Benachrichtigungen bei geschlossener App

Damit Benachrichtigungen auch ankommen, wenn kein Tab der App offen ist, etwa auf dem Handy in
der Tasche:

1. Oben rechts das „Benutzermenü“ öffnen und „Benachrichtigungen“ wählen.
2. Unter „Dieses Gerät“ den Schalter „Auch bei geschlossener App“ einschalten.
3. Fragt der Browser, ob die Seite Benachrichtigungen zeigen darf, in der iOS-App das iPhone, ob
   „Lageline“ Mitteilungen senden darf, oder in der Android-App Android, ob Lageline
   Benachrichtigungen senden darf, „Erlauben“ wählen.

Der Schalter gilt für diesen Browser auf diesem Gerät, nicht für die Person; auf jedem Gerät, das
melden soll, einmal einschalten. Nach dem Abmelden kommen keine Meldungen mehr; meldet sich
dieselbe Person wieder an, gilt der Schalter wieder, ohne dass sie ihn neu setzt.

Ist der Schalter an, erscheint darunter „Mit Absender und Wortlaut“, zunächst aus. Aus heißt:
Eine Meldung bei geschlossener App sagt nur, dass eine Sofortmeldung oder neue Meldung kam, etwa
„Sofortmeldung eingegangen“, ohne Absender und Wortlaut. Das ist Absicht, denn die Meldung steht
auch auf dem gesperrten Bildschirm, wo Umstehende sie lesen können, und bleibt dort, bis sie
weggewischt wird. Wer ein Gerät nur selbst in der Hand hat, kann den Schalter einschalten; dann
nennt die Meldung wie in der App den Absender und den Anfang des Wortlauts. Auch dieser Schalter
gilt nur für dieses Gerät und bleibt nach einer neuen Anmeldung erhalten.

In der iOS-App gilt der Schalter für den Server, der gerade offen ist, auf diesem iPhone oder
iPad. Wer mehrere Server in der App hat, schaltet ihn auf jedem ein, von dem Meldungen kommen
sollen; die App fragt dabei einmal je Server „Mitteilungen senden?“ mit dem Namen des Servers, und
die Meldung nennt dann den Server. Ein Tipp auf die Meldung öffnet ihren Server und dort
die Meldung; war gerade ein anderer Server offen, wechselt die App dorthin. Anders als im Browser
wirkt der Schalter auch nach dem Ablauf der Anmeldung weiter. Die Meldungen enden mit dem
Ausschalten, dem Abmelden in der App, „Beenden“ dieser Anmeldung oder „Alle anderen beenden“ von
einem anderen Gerät aus (Profil → „Anmeldungen“; so auch für ein verlorenes iPhone, selbst wenn
seine Anmeldung dort nicht mehr steht), „Passwort ändern“ (Profil → „Sicherheit“), wenn die
Administration alle Anmeldungen der Person beendet, sie deaktiviert, ihren zweiten Faktor
zurücksetzt oder ein Einmalpasswort vergibt (siehe [Gerät verloren](geraet-verloren.md)), und dem
Entfernen des Servers aus der Serverliste der App;
ohne Netz holt die App die Abmeldung beim nächsten Start nach. Alarme kommen
auch durch einen Fokus, sofern das in den iOS-Einstellungen für „Lageline“ nicht abgeschaltet ist;
bei stummgeschaltetem iPhone bleiben sie leise.

In der Android-App gilt der Schalter wie in der iOS-App für den Server, der gerade offen ist, und
wirkt nach dem Ablauf der Anmeldung weiter; er endet in denselben Fällen. Solange er auf einem
Server an ist, steht in der Leiste von Android die ruhige Mitteilung „Lageline empfängt
Meldungen“: Die App hält dafür im Hintergrund eine Verbindung zu jedem dieser Server, auch nach
einem Neustart des Geräts. Alarme erscheinen unter „Lageline Alarme“, alles andere unter
„Lageline Meldungen“; beides lässt sich unter Einstellungen → Apps → Lageline →
Benachrichtigungen einzeln anpassen. Steht unter dem Schalter „Akku-Optimierung kann Meldungen
verzögern“, darf Android die App zum Stromsparen beenden; dann kommt bis zum nächsten Öffnen
nichts an. „Akku-Einstellungen“ führt in die Liste, dort „Lageline“ auf „Nicht optimiert“ (Samsung:
„Nicht eingeschränkt“) stellen. Einen Hub-Weg gibt es in der Android-App nicht: Jeder Server mit
eingeschaltetem Schalter meldet selbst. Wer am Hub und am ELW eingeschaltet hat, sieht eine
Meldung zu einem Einsatz des ELW deshalb unter Umständen zweimal.

Arbeitet die Instanz im Fahrzeug (ELW) mit einem Hub zusammen und stammt das eigene Konto vom
Hub, kommen die Meldungen bei geschlossener App vom Hub. Statt des Schalters steht dann „Push
läuft über ‹Name des Hubs›“ mit dem Link „Am Hub einschalten“: dort, an der Seite
„Benachrichtigungen“ des Hubs, den Schalter wie oben einschalten. In der iOS-App steht
stattdessen „Push läuft über ‹Name des Hubs›: Hub in der App hinzufügen und dort einschalten.“ mit der
Adresse des Hubs zum Kopieren: den Hub als weiteren Server in die Serverliste aufnehmen und dort
einschalten. Das Gerät erhält dann Meldungen
zu den Einsätzen des ELW, solange es dort angemeldet ist. Wer nur am ELW ein Konto hat, etwa als
Spontanhelfer, schaltet wie gewohnt am ELW ein.

Fehlt der Schalter, bietet ihn dieses Gerät nicht: Der Betrieb hat die Zustellung nicht
eingeschaltet, der Browser kann sie nicht, oder die App läuft als Desktop-App, die ohnehin selbst
meldet. Auf dem iPhone und iPad erscheint er in der iOS-App und in der installierten Web-App („Zum
Home-Bildschirm“ in Safari), nicht im Browser-Tab. Steht „Vom Browser blockiert“ daneben, hat der
Browser die Erlaubnis verweigert; sie lässt sich nur in den Einstellungen des Browsers für diese
Seite wieder geben. In der iOS-App steht dann „In den iOS-Einstellungen verweigert“; erlauben lässt
es sich wieder unter Einstellungen → Mitteilungen → „Lageline“. In der Android-App steht „In den
Android-Einstellungen verweigert“; erlauben unter Einstellungen → Apps → Lageline →
Benachrichtigungen. Steht statt des Schalters „Der
Push-Dienst nimmt diesen Server nicht an. Bitte den Betreiber informieren.“, stellt der Dienst für
die iOS-App von diesem Server nichts zu; die Verwaltung zeigt das auf der Seite „Instanzkopplung“.
Gibt der Betreiber des Dienstes den Server wieder frei, kommen die Meldungen spätestens nach einem
Tag wieder.

## Hintergrund

### Die Kopfzeile

Von links nach rechts:

- **Statuspunkt, Einsatznummer und Name** des offenen Einsatzes; über den Namen geht der Wechsel
  in einen anderen Einsatz. Der Name hat Vorrang: Wird es eng, schrumpft zuerst das Suchfeld bis
  auf die Lupe, erst dann kürzt der Name mit „…“. Ganz steht er im Tooltip.
- **Suchen** öffnet die Sprungpalette. Am Touch-Gerät steht dort kein Tastenkürzel.
- **Eingänge**: der Verlauf der eigenen Benachrichtigungen dieses Einsatzes; die Zahl darüber
  nennt die ungelesenen Eingänge (siehe „Eingänge nachlesen“). Über „Neu“ stehen die offenen
  Erinnerungen (Kapitel [Erinnerungen](erinnerungen.md)); sie zählen nicht mit.
- **Alarmzentrale**: Das erste Zeichen zeigt, ob der Browser Benachrichtigungen zeigen darf
  (Haken: erlaubt, Bildschirm: aus oder nicht verfügbar, Verbotsschild: blockiert), die Glocke, ob
  Alarmtöne zu hören sind. Ist alles in Ordnung, stehen beide nur als Zeichen; den
  Zustand nennt der Tooltip. „Ton stumm“, „Ton blockiert“ und „Benachrichtigung blockiert“ stehen
  als Wort und auffällig da: Eine Sofortmeldung oder eine fällige Erinnerung bliebe dann ohne Ton
  bzw. ohne Meldung. Stummschalten gilt für alle Töne auf diesem Gerät, in jedem Einsatz, auch für
  den Ton bei neuen Meldungen.
- **Verbindung**: Das grüne Funkzeichen heißt, die Live-Verbindung steht; gelb wird sie beim Start
  gerade aufgebaut. „VERBINDE“ (die Verbindung wird wiederhergestellt, auch wenn sie 45 Sekunden
  lang nichts mehr geliefert hat, etwa im Funkloch, oder steht beim Start nach acht Sekunden noch
  nicht), „GETRENNT“, „OFFLINE“,
  „NICHT GESENDET“ mit Zahl (vorgemerkte Einträge, auch nach einem Server-Fehler) und „PRÜFEN“
  (abgelehnte Einträge) melden eine Störung mit Wort; die beiden letzten öffnen auf Antippen die
  Liste der Einträge. Was dann gilt, steht in [Arbeiten ohne Netz](ohne-netz.md).
- **Uhr**: die Uhrzeit des Servers; geht das Gerät falsch, steht die Abweichung darunter
  (siehe „Zeitangaben“).
- **Hilfe zu dieser Seite** (Fragezeichen) öffnet die Seitenleiste mit dem Kapitel zur Seite
  (siehe „Hilfe zur Seite öffnen“).
- **Benutzermenü** mit Name, Funktion im Einsatz, Profil, den Umständen des Geräts (Licht, Hand,
  Helligkeit), den Benachrichtigungen, den Neuigkeiten, der Hilfe und zuletzt
  „Abmelden“ mit Rückfrage.
  Rückmeldung und Lizenzen stehen in der Hilfe.

Auf dem Handy und auf dem Tablet mit Finger stehen Alarmzentrale und Eingänge in einem
Knopf. Außerhalb eines Einsatzes führt „Verwaltung“ in die Verwaltung der Organisation. Wer dort
keine Rechte hat, sieht den Eintrag mit Schloss und „Keine Berechtigung“.

Die Kopfzeile bleibt beim Rollen oben stehen, auf jedem Gerät. Auf dem Handy trägt sie im Einsatz
eine Zeile: „Navigation öffnen“, Statuspunkt und Name, Alarmzentrale, Verbindung und Uhr; nur im
Handschuh-Betrieb bricht sie um, wenn die Alarmzentrale eine Störung im Wort nennt. „Suchen“
steht dort oben in der Navigation, „Hilfe zu dieser Seite“ und das Benutzermenü unten in der
Navigation. Über einer Seite
steht am Handy kein Ortspfad, den Einsatz nennt die Kopfzeile; auf einer Detailseite führt
„‹ Betroffene“ (oder die jeweilige Liste) zurück. Außerhalb eines Einsatzes führt am Handy das
Zeichen links oben zur Einsatzliste.

Über der Kopfzeile erscheint bei Bedarf die **Betriebszeile**: bei Störungen der Verbindung, bei
vorgemerkten oder abgelehnten Einträgen und mit „Neue Version verfügbar.“, wenn eine neue
Fassung der App bereitliegt. „Jetzt neu laden“ lädt sie. Auf dem Handy bleibt sie bei einer
Störung der Verbindung über der Kopfzeile stehen.

Mit der Tastatur ist auf jeder Seite mit Kopfzeile und in der Hilfe der erste Halt der Knopf
„Zum Inhalt springen“, noch vor der Betriebszeile; er erscheint erst mit dem Fokus, oben links über
der Kopfzeile. **↵** darauf führt an Kopfzeile, Kategorien und Modulen vorbei an den Anfang der
Seite, der nächste **Tab** steht auf ihrem ersten Bedienelement. In der Verwaltung führt er auch am
Menü vorbei, in der Hilfe an der Kapitelliste.

### Neue Oberfläche

Die neue Oberfläche wird erprobt. Es gibt sie nur in Übungen und nur für Personen, bei denen der
Schalter an ist; Vorgabe ist „aus“. In echten Einsätzen und an gekoppelten Geräten bleibt es bei der
bisherigen Oberfläche. Der Wert gehört dieser Instanz: An gekoppelte Instanzen wird er nicht
verteilt, und das Zugangsprotokoll führt ihn nicht.

Neu sind der Rahmen, die Seite „Kräfte“ mit der Akte jeder Einheit (Kapitel
[Einheiten](einheiten.md) und [Fahrzeuge und FMS](fahrzeuge.md)), die
[Meldungen](meldungen.md) mit den [Lagemeldungen](lagemeldungen.md), die
[Aufträge und Befehle](auftraege-befehle.md), das
[Einsatztagebuch](einsatztagebuch.md), die Liste der [Betroffenen](betroffene.md) und der
[Überblick](ueberblick.md). Alle anderen Seiten stehen mit
demselben Inhalt im neuen Rahmen, nur ruhiger gestaltet. Beide Oberflächen zeigen und ändern
dieselben Daten; wer die neue nutzt, arbeitet mit allen anderen zusammen.

- **Am Handy** beginnt die Liste weiter oben: Der Name der Seite steht nur in der Zeile unter dem
  Kopf, Zahlen stehen in einer Zeile, die sich zur Seite schieben lässt, und die meisten Tabellen sind
  Listen. Tabellen bleiben etwa der Funkplan und das Zugangsprotokoll. Die wichtigste Taste der Seite,
  etwa „Meldung erfassen“, steht unten beim Daumen; ohne das Recht dazu steht sie gesperrt oben. Im
  Überblick steht unten „Als Nächstes“ und „Eintrag“ oben. Filter und Sortierung liegen hinter
  „Filter“ neben der Suche. „Filter (2)“ heißt, dass zwei Filter die Liste einschränken; jeder steht
  darunter als Text und lässt sich dort aufheben. „Status: Offen (1 von 2)“ heißt, dass die Liste von
  sich aus nur die offenen zeigt; die übrigen stehen unter „Filter“ bei „Alle“.
- **Wechsel:** Welche Oberfläche gilt, entscheidet sich beim Laden der Seite. Ändert jemand den
  Schalter oder die Einsatzart, bleibt eine offene Seite, wie sie ist, bis sie neu geladen wird; so
  geht kein angefangener Text verloren.
- **Gesehen und übernommen:** „Gesehen“ gilt nur für die eigene Person, der Alarm bleibt offen. „Ich
  übernehme das“ sehen alle, mit Funktion und Uhrzeit, und das Zeichen der Glocke ist dann nur
  noch umrandet. Die Übernahme gilt 15 Minuten und verlängert sich, wenn an der Sache gearbeitet
  wird; läuft sie ab, ruft der Alarm wieder. Erledigt ist er erst mit der Sache selbst, etwa wenn die
  Meldung bestätigt ist.
- **Wer übernehmen darf:** Übernehmen lassen sich Alarme zu einer Meldung, einem Auftrag, einer
  Ablösung oder einer Person, und nur mit Schreibrecht im Modul „Meldungen“, „Aufträge“, „Ablösung“
  oder „Personen“. „Noch dran“ und „Abgeben“ stehen nur bei der eigenen Übernahme. Alle anderen
  Alarme, etwa Unwetterwarnung, Erinnerung oder Nachforderung, lassen sich nur öffnen und als gesehen
  markieren.
- **Ohne Netz** sind „Ich übernehme das“, „Noch dran“ und „Abgeben“ gesperrt. „Gesehen“, ein Eintrag
  und eine Berichtigung der Schreibzeile werden vorgemerkt und gesendet, sobald die Verbindung steht;
  was beiseiteliegt, bleibt auch nach einem Neuladen da. Eine Nummer gibt es erst mit der Verbindung,
  bis dahin fehlt „Berichtigen“. Mit Dateien geht das
  nicht: Die Schreibzeile hält an und sagt es, Text und Dateien bleiben stehen. Wer sofort eintragen
  will, entfernt die Dateien. Wird die Seite neu geladen, sind gewählte Dateien weg, der Text nicht.
- **Ein „?“ an der Glocke** heißt, dass gerade nicht feststeht, ob es weitere Alarme gibt. Was fehlt,
  steht im Blatt der Glocke, etwa „Unwetterwarnungen nicht abrufbar“. Läuft der Server bewusst
  ohne Internet, steht kein „?“; das Blatt sagt dann ruhig „Unwetterwarnungen: hier nicht
  verfügbar.“
- **Umstände** im Kopf (am Handy unter dem Namen der Seite) sind die einzige Stelle für Licht, Hand und
  Helligkeit; das Benutzermenü trägt sie hier nicht, und die Einsatz-Einstellungen haben keinen
  Reiter „Umstände“. Es sind dieselben Einstellungen wie in der bisherigen Oberfläche, sie gelten
  für das Gerät, auch wenn sich jemand anderes anmeldet. Zusätzlich gibt es das Licht „Nacht“; es
  gilt nur auf den neuen Seiten, auf den anderen Seiten und in der bisherigen Oberfläche
  steht so lange die Dämmerung. Folgt das Licht dem Gerät, steht das unter der Leiste; zurück zu
  „Gerät“ führt die Sprungpalette („Licht: Gerät“).
- **Zeitlinie:** Über der Schreibzeile stehen die letzten Stunden mit den Einträgen des
  Einsatztagebuchs und die nächsten Termine und Fristen. Am Handy steht dort nur der nächste. Reicht
  die Höhe des Fensters nicht, entfällt sie, mit Handschuh an Tablet und Handy immer.

### Übung oder Realeinsatz

Hat ein Einsatz die Einsatzart „Übung“, ist das überall zu sehen, ohne den Namen zu lesen:

- Unter der Kopfzeile steht ein violettes, schräg gestreiftes Band „ÜBUNG“ über die volle Breite,
  in jedem Modul. Es bleibt beim Rollen unter der Kopfzeile stehen.
- Ab Tabletbreite steht in der Kopfzeile vor dem Namen die Marke „ÜBUNG“.
- Der Titel des Browser-Tabs beginnt mit „ÜBUNG ·“.
- In der Einsatzliste, im Einsatzwechsel, in der Sprungpalette und auf „Zurück zu …“ in Profil
  und Verwaltung trägt eine Übung dieselbe Marke. Die Sprungpalette findet Übungen auch über das
  Wort „Übung“.
- Gedruckt steht „ÜBUNG“ im Druckkopf (siehe [Drucken und Export](drucken-export.md)), als
  Bild-Anlage im Kopf des Bilds.

Läuft in der Übung eine Übungszeit (siehe [Übungsregie](uebungsregie.md), „Die Übung starten,
anhalten und beenden“), steht sie auf dem Band hinter „ÜBUNG“ als „T+12:34“, ab einer Stunde als „T+1:02:03“.
Sie zählt die Zeit seit dem Start der Übung, ohne die Zeiten, in denen sie angehalten war, und
nach einem Sprung vom neuen Stand an. Angehalten steht „angehalten“ dahinter. Auch der
[Lagemonitor](lagemonitor.md) zeigt sie in seiner Statusleiste. Die Uhrzeit des Tages ändert die
Übung nicht: Zeiten im Einsatztagebuch und überall sonst bleiben echte Zeiten.

Entscheidend ist allein die Einsatzart, nicht der Name: Ein Einsatz „Übungsgelände Brand“ mit
der Einsatzart „Realeinsatz“ trägt keine Marke. Ändern lässt sich die Einsatzart in den
[Einsatzdaten](einsatzdaten.md). Erkennbar ist eine Übung immer am Wort „ÜBUNG“ auf dem
gestreiften Band oder der Marke; Violett allein heißt nichts, auch Entscheidungen im
Einsatztagebuch und Abschnitte auf der Lagekarte sind violett.

### Hinweise auf der Einsatzliste

Vier Hinweise erreichen eine Person auch dann, wenn sie keinen Einsatz geöffnet hat:

- **„Aufgenommen in …“** mit dem Namen des Einsatzes (unter „Benachrichtigungen“ die Art
  „Aufnahme in einen Einsatz“) geht an die Person, die die
  Einsatzverwaltung in einen Einsatz aufnimmt oder die schon beim Anlegen gewählt wird. Ein Wechsel der Rolle oder der Funktion bei einem
  bestehenden Mitglied ist keine Aufnahme und bleibt still; wer entfernt und wieder aufgenommen
  wird, erhält den Hinweis erneut.
- **„Neuer Einsatz“** mit dem Namen des Einsatzes geht beim Anlegen an die Führungskräfte und
  System-Admins der Organisation, die ihn lesen dürfen. Wer ihn nicht lesen darf, etwa ein
  Konto ohne Rolle in der Organisation, erfährt von ihm nichts.
- **„Weitere Einsatzverwaltung im Notweg bestimmt“** geht an die bisherige aktive
  Einsatzverwaltung, wenn ein System-Admin oder eine Führungskraft im Notweg eine weitere bestimmt
  (siehe [Rechte im Einsatz](rechte-im-einsatz.md)). Der Hinweis nennt, wer sie bestimmt hat; wen
  und warum, steht im Einsatztagebuch.
- **„Neuer Einsatzvorschlag“** mit Stichwort und Quelle geht an die Führungskräfte und
  System-Admins der Organisation, sobald ein Alarm einen Einsatzvorschlag anlegt. Ein Probealarm
  meldet sich nicht. Entscheidet jemand über den Vorschlag, gilt der Hinweis für alle als erledigt.

Die ersten drei Hinweise führen in den Einsatz, der vierte auf die Einsatzliste in die
Leseansicht des Vorschlags. Eigene Aktionen bleiben still: Wer den Einsatz anlegt,
bekommt keinen Hinweis dazu. Auch das Einspielen der Demo-Daten meldet nichts.

### Einsatzvorschläge

Ein Einsatzvorschlag entsteht aus einer Alarmmeldung der Leitstelle oder eines Alarmsystems; ein
Einsatz entsteht daraus nur durch einen Menschen. Das Band sieht nur, wer Einsätze anlegen darf:
System-Admins und Führungskräfte der Organisation.

- **Einsatz anlegen** übernimmt Einsatznummer der Leitstelle, Meldenden und Meldung in die
  Einsatzdaten des neuen Einsatzes. Die Felder des Dialogs kommen aus der Hand dessen, der anlegt,
  auch wenn sie vorbelegt waren. Bei einem Probealarm steht „Einsatzart“ auf „Übung“.
- **Verknüpfen** hängt den Alarm an einen laufenden Einsatz. Eine Einsatznummer übernimmt er nur,
  wenn der Einsatz noch keine hat. Führt eine andere Installation den Einsatz, etwa ein
  gekoppelter ELW, steht der Einsatz mit ihrem Namen zur Wahl, solange sein Abgleich läuft. Der
  Eintrag geht dann als Antrag dorthin („Eintrag ausstehend“), und die Einsatznummer bleibt.
- Beide schreiben ins Einsatztagebuch, woher der Alarm kam („Einsatz aus Alarmmeldung angelegt“
  bzw. „Alarmmeldung mit dem Einsatz verknüpft“, mit Quelle und Einsatznummer), nie den Text der
  Meldung.
- **Verwerfen** lässt sich nicht zurücknehmen; der Vorschlag lässt sich danach nicht mehr
  übernehmen.
- Ein angenommener oder verknüpfter Vorschlag, etwa über den Hinweis „Neuer Einsatzvorschlag“
  geöffnet, nennt unter „Einsatz“ den Einsatz als Link. Darf man dort Helfer alarmieren, steht
  oben „Helfer alarmieren“ und führt in den Einsatz mit dem Dialog.

Kommen zum selben Alarm weitere Meldungen, schreiben sie den Vorschlag fort; die Zeile zählt sie
(„3 Meldungen“). Beendet der Absender den Alarm, verschwindet die Zeile. Die Marken an der Zeile:
„Probe“ für einen Probealarm, „wie eine frühere Meldung“, wenn derselbe Inhalt schon einmal kam,
und „möglicherweise derselbe Alarm“, wenn ein anderer offener Vorschlag dieselbe Einsatznummer
oder denselben Inhalt trägt; zusammengeführt wird durch Verwerfen der doppelten Zeile. Hat
inzwischen jemand anderes entschieden, nennt die Zeile den Grund und die Liste lädt neu.

Ohne neue Meldung gilt ein Vorschlag nach zwölf Stunden als abgelaufen und verschwindet aus der
Liste. Wie ein Absender angebunden wird und was aus jeder Meldung wurde, steht im Kapitel
[Anbindungen](anbindungen.md).

**Am ELW im Verbund.** Ist der ELW an einen Hub gekoppelt, nimmt nur der Hub Alarme an. Das Band
zeigt dann „2 Einsatzvorschläge am Hub ‹Name›“ und „Am Hub öffnen“, das den Hub in einem neuen
Tab öffnet; entschieden wird dort. Die Zahl kommt etwa jede Minute mit der Meldung beim Hub.
Wie der Einsatz danach zum ELW kommt, steht im Kapitel [Anbindungen](anbindungen.md),
Abschnitt „Alarmübernahme im Verbund Hub und ELW“.

**Veranstaltungen.** Ruft ein Adapter geplante Veranstaltungen ab, wird jede zugesagte zu einem
Einsatzvorschlag, sobald sie zugesagt ist. Ihre Zeile zeigt Beginn und Ende statt der Alarmzeit,
dazu Art, Adapter und Ort; die Liste stellt sie hinter die Alarme, nach ihrem Beginn. „Einsatz
anlegen“ belegt den Dialog mit Name, Beginn als Alarmzeit und Ort vor, bei einem Sanitätsdienst
oder einer Übung auch die „Einsatzart“; liegt der Beginn noch in der Zukunft, fragt der Dialog
einmal nach. In die Einsatzdaten übernimmt er die Bemerkung als Sachverhalt und den Veranstalter
als meldende Stelle. Ändert sich die Veranstaltung, ändert sich die Zeile mit; wird sie abgesagt
oder aus der liefernden Anwendung entfernt, verschwindet sie. Eine Veranstaltung meldet sich nicht
als Hinweis, und sie läuft nicht nach zwölf Stunden ab, sondern mit ihrem Ende.

### Was ein Einsatz zeigt

Ein Einsatz öffnet mit dem „Überblick“, es sei denn, die Einsatzverwaltung hat in den Einstellungen
des Einsatzes ein anderes „Einstiegsmodul“ festgelegt. Welche Module erscheinen, legt der
Einsatz fest: Ein ausgeblendetes Modul fehlt in der Liste, ein gesperrtes steht mit „Keine
Berechtigung“ da. Was die eigene Rolle im Einsatz erlaubt, steht in
[Rechte im Einsatz](rechte-im-einsatz.md).

Unten in der Modulliste läuft die **Einsatzdauer** seit Beginn des Einsatzes.

Auf langen Seiten rollt nur der Inhalt. Die Kopfzeile bleibt oben stehen, ab Tabletbreite auch
der Kopf der Seite mit Titel und Knöpfen; auf breiten Bildschirmen auch die Kategorien und die
Modulliste daneben. Hat eine Kategorie mehr Module, als ins Fenster passen, rollt die Modulliste
für sich. In einem niedrigen Fenster rollt der Kopf der Seite mit, damit für den Inhalt Platz
bleibt. Dasselbe gilt in der Verwaltung.

Einige Einträge der Modulliste sind **Sprungmarken** in eine Ansicht eines Moduls. Sie stehen
eingerückt mit einer feinen Linie direkt unter diesem Modul: „Entscheidungen“ unter „ETB“
(Kategorie „Führung“, nur Entscheidungen), „Patienten“ und „Vermisste“ unter „Betroffene“,
„FMS-Tableau“ unter „Fahrzeuge“, „Ohne Schicht“ unter „Ablösung“ sowie „Fernmeldeskizze“ und
„Kommunikationsplan“ unter „Fernmeldewesen“ (Kategorie „Kommunikation“). Nach dem Sprung ist das
Modul darüber hervorgehoben. Das
„Informationstelefon“ ist keine Sprungmarke, sondern ein eigenes Modul der Kategorie
„Kommunikation“.
Eine Sprungmarke ist gesperrt oder fehlt, wenn ihr Zielmodul gesperrt ist oder fehlt; „Ohne
Schicht“ ist außerdem gesperrt, wenn das Modul Einheiten gesperrt ist. Den vollen Namen einer
gesperrten Marke zeigt der Hinweis beim Zeigen mit der Maus.

Wer aus einem Einsatz ins Profil, in die Benachrichtigungen, die Neuigkeiten, die Hilfe oder die
Verwaltung wechselt, findet dort „Zurück zu …“: Es führt an die zuletzt geöffnete Stelle des
Einsatzes zurück, solange er läuft; in der Hilfe an die Stelle, aus der sie geöffnet wurde, auch
wenn man im Einsatz inzwischen weitergearbeitet hat. Ist der Einsatz abgeschlossen, führt die
Hilfe stattdessen „Zu den Einsätzen“. Am breiten Schirm mit Maus öffnet die Hilfe aus einem
Einsatz in einem neuen Tab, in der Desktop-App in einem eigenen Fenster; der Einsatz bleibt im
ersten Tab offen. Am Handy und am Tablet öffnet sie im selben Tab.

### Wenn eine Seite nicht angezeigt werden kann

Scheitert eine Seite beim Anzeigen, etwa an einem unerwarteten Datensatz, steht an ihrer Stelle
„Diese Seite konnte nicht angezeigt werden“ mit dem Satz „Der Fehler wurde gemeldet. Die anderen
Module arbeiten weiter.“ Kopfzeile, Kategorien und Modulliste bleiben stehen und lassen sich
weiter bedienen. Zwei Auswege stehen darunter:

- „Neu laden“ lädt die App neu.
- „Zum Überblick“ führt in den Überblick des Einsatzes. Ist der Überblick gesperrt, führt der
  Knopf in das erste freie Modul.

Jedes andere Modul, über Kategorien, Modulliste oder Sprungpalette gewählt, zeigt wieder seine
normale Seite. Außerhalb eines Einsatzes, auf der Einsatzliste, im Profil und in der Verwaltung,
heißt der zweite Ausweg „Zur Einsatzliste“, auf einem gekoppelten Gerät „Zur Startseite“.
Scheitert der Rahmen selbst, steht dieselbe Meldung als ganze Seite, mit „Neu laden“ und „Zur
Einsatzliste“.

Auf dem Überblick und im Lagebild fällt bei einem solchen Fehler nur die betroffene Kachel aus. An
ihrer Stelle steht „Diese Kachel konnte nicht angezeigt werden“ mit „Der Fehler wurde gemeldet.“
und dem Knopf „Neu laden“. Alle anderen Kacheln bleiben stehen und lassen sich weiter bedienen.

Der Fehler geht von selbst als Bericht an den Server der Organisation. Der Bericht nennt die Art
der Seite ohne Kennungen aus der Adresse, die Version der App und die technische Meldung; der
Server schreibt ihn nur in sein Protokoll. Ohne Netz entfällt der Bericht ohne weiteren Hinweis.

### Wenn es ein Objekt nicht (mehr) gibt

Führt eine Adresse auf ein Objekt, das es im Einsatz nicht oder nicht mehr gibt, etwa auf eine
Person oder einen Befehl aus einem anderen Einsatz, bleibt die Seite im Einsatz und die Adresse in
der Leiste stehen. An Stelle des Objekts steht „Diese Person gibt es nicht (mehr)“ oder
entsprechend, mit einem Knopf zur Liste des Moduls, etwa „Zu den Betroffenen“. „Erneut abrufen“
fehlt dort, denn ein neuer Versuch fände das Objekt auch nicht. Scheitert der Abruf dagegen an der
Verbindung oder am Server, steht der Fehler mit „Erneut abrufen“. Eine solche Adresse merkt sich
der Einsatz nicht als letzten Ort: „Zurück zu …“ aus dem Profil führt nicht dorthin.

Zeigt ein Link aus einem anderen Modul auf einen Eintrag einer Liste, etwa auf eine Meldung, einen
Auftrag oder ein Fahrzeug, den es nicht (mehr) gibt, steht über der Liste ein Hinweis wie „Meldung
#123 gibt es nicht (mehr)“. Die Zahl ist die Kennung aus dem Link; sie kann von der laufenden
Nummer abweichen, die die Liste zeigt. Kein Eintrag ist dann gewählt oder hervorgehoben. Der
Hinweis verschwindet mit ✕, mit der Wahl eines Eintrags oder mit dem nächsten Link.

### Eingaben in Dialogen

Ein Dialog zum Erfassen, etwa „Vermisst melden“, „Schaden erfassen“ oder „Auftrag erteilen“,
schließt nicht durch einen Klick oder Tipp neben ihn. Escape, das Schließkreuz und „Abbrechen“
schließen ihn sofort, solange nichts eingetragen ist. Steht schon eine Eingabe darin, fragt die
App erst „Eingaben verwerfen?“: „Weiter bearbeiten“ (vorgewählt, Enter) führt zurück ins Feld,
„Verwerfen“ leert den Dialog und schließt ihn. Was die App selbst vorbelegt hat, zählt dabei nicht
als Eingabe.

Dasselbe gilt für die übrigen Dialoge, in die etwas eingetragen wird, etwa „Vollzug melden“, den
Grund beim Ablehnen oder Zurückziehen einer Nachforderung, den Namen einer Kartenansicht oder die
Postenliste einer Unterkunft. Ein Dialog, in dem nur etwas gewählt wird, etwa ein taktisches
Zeichen, schließt ebenfalls nicht durch einen Klick daneben; Escape und das Schließkreuz schließen
ihn ohne Rückfrage.

### Ansicht, Filter und Rollposition beim Zurück

Was über einer Liste gewählt ist, steht in der Adresse der Seite: die Ansicht (etwa „Offen“ oder
„Abgeschlossen“, „Sichtungsraster“ oder „FMS-Tableau“), Filter wie „Richtung: Extern“ und der
Suchbegriff. Wer eine Meldung öffnet, in ein anderes Modul wechselt und mit **Zurück** im Browser
wiederkommt, findet die Liste so vor, wie sie war, auch an derselben Stelle: Die App rollt dorthin
zurück, sobald die Liste geladen ist. Rollt oder tippt man in diesen ersten ein, zwei Sekunden
selbst, bleibt die Seite, wo man ist. Neuladen und ein weitergegebener Link zeigen dieselbe Ansicht
mit denselben Filtern.

Wer ein Modul über die Modulliste neu öffnet, beginnt mit der Vorgabe, etwa „Alle Richtungen“. So
versteckt ein vergessener Filter keine Meldungen. Sortierung, Spaltenfilter und Suche einer Tabelle
merkt sich die Sitzung dagegen auch für diesen Weg. Ein Link, der eine Ansicht nennt, etwa „Patienten“
oder „Vermisste“ im Modulpanel, zeigt genau diese Ansicht; was er nicht nennt, steht auf der
Vorgabe. Der Suchbegriff der Betroffenen steht nie in der Adresse, weil er einen Namen tragen kann.

### Wo das Kontextmenü gilt

Das Kontextmenü zeigt genau die Aktionen, die die Zeile auch als Knopf und im Menü „⋮“ anbietet;
fehlt das Schreibrecht, fehlen sie hier ebenso. Eine Zeile ohne Aktion, ein Link (etwa der Titel der
Zeile), ein Bild, ein Eingabefeld und markierter Text behalten das Menü des Browsers mit „In neuem
Tab öffnen“, „Bild speichern unter“, „Kopieren“ und „Einfügen“. Am Tablet lässt sich Text in einer
Zeile mit Kontextmenü nicht durch langes Drücken markieren, außer im Einsatztagebuch (siehe
unten).

Das Kontextmenü steht in den Listen Material, Fahrzeuge, Personen, Dokumente und Presse, in den
Tabellen der Betreuungsstellen und Evakuierungsbezirke, an den Blöcken im Raster des Schichtplans
(Kapitel [Ablösung](abloesung.md)), im Einsatztagebuch an den Einträgen, an den Karten von
Meldungen, Nachforderungen, Aufträgen, Ablösungen, Verpflegungsstellen und Zeitfenstern, an den Nachrichten im Chat, im Kommunikationsplan, in den Einstellungen des
Einsatzes bei Pegeln, Geräten und Lagemonitoren, bei den Personen einer Einheit und an den
Bild-Hintergründen der Lagekarte. Im Einsatztagebuch öffnen es nur Rechtsklick und Tasten; ein
langer Druck am Tablet markiert dort weiter Text. In der Verwaltung gilt es für die Stammdaten
(Fahrzeuge, Personal, Material, Schichtmodelle, Externe Stellen, Sprechgruppen, Verpflegungsplan)
und für die Benutzer; Stammdaten, die am Hub gepflegt werden, haben keines.

Wo eine Zeile ihre Aktionen als Knöpfe zeigt (etwa „Bearbeiten“ und „Deaktivieren“), stehen im
Kontextmenü dieselben. Trägt eine Karte mehrere Knöpfe, stehen alle Knöpfe ihrer Aktionszeile im
Menü, danach die Einträge des Menüs „⋮“; Sprünge wie „Ausgabe öffnen“, Auswahlfelder wie
„Bearbeiter zuweisen“ und Knöpfe einzelner Zeilen in der Karte, etwa „Quittieren“ an einem
Empfänger eines Auftrags, bleiben an der Karte. Ein Knopf, der vorher nachfragt, fragt aus dem
Kontextmenü in einem Dialog nach. Bei einem Bild-Hintergrund öffnet es nur auf dem Namen, nicht auf
Schalter, Deckkraft und Ansicht. Der Zählschirm der Verpflegungsausgabe hat kein Kontextmenü, damit
ein langer Druck auf eine Zähltaste nichts anderes auslöst. Lagekarte und Fernmeldeskizze haben ein
eigenes Kontextmenü an der Stelle, auf die gedrückt wurde.

### Was die Sprungpalette kennt

Ohne Eingabe stehen oben die zuletzt ausgeführten Befehle und die zuletzt geöffneten Module.
Mit Eingabe sucht die Palette in Modulen, Ansichten (den Sprungmarken der Modulliste, etwa
„Kommunikationsplan“ oder „Vermisste“), Schnellaktionen („Person erfassen“, „ETB-Eintrag schreiben“,
„Meldung erfassen“, „Auftrag erteilen“, „Nachforderung stellen“, „Fahrzeugstatus setzen“, „Anruf
erfassen“ …), laufenden Einsätzen, Einstellungen, der „Hilfe“ und, ab zwei Zeichen, in den
Datensätzen des Einsatzes: Personen, Fahrzeuge (auch über Fahrzeugtyp und Kennzeichen), Personal
(auch über die Funktion), Einheiten, Einträge des Einsatztagebuchs und weitere.
Module und Ansichten, die der Einsatz nicht freigibt, fehlen; Schnellaktionen stehen nur dort, wo die eigene
Rolle schreiben darf. Ausnahmen sind „ETB-Eintrag schreiben“ und „Meldung erfassen“: Sie stehen auch
für die Mitarbeit, die diese beiden selbst erfasst, und am Spiegel einer gekoppelten Instanz, wo sie
einen Antrag an die führende Instanz stellen.

Ein Treffer braucht für jedes getippte Wort einen Wortanfang oder, ab drei Zeichen, einen Teil
eines Wortes; „rtw“ findet also Fahrzeuge vom Typ RTW, aber nicht die Lagekarte. Umlaute und ihre
Umschrift gelten gleich („kraefte“ findet „Kräfte“). Module sind auch unter gängigen Abkürzungen
und früheren Namen zu finden, etwa „BHP“ für die Unfallhilfsstellen, „Tagebuch“ für das ETB und
„Kräfteübersicht“ und „Meldebild“ für die Seite „Kräfte“.

Die Schnellaktionen stehen nach eigener Nutzung geordnet: was eine Person am häufigsten
ausführt, steht oben, bei Gleichstand gilt die feste Folge (Person, ETB-Eintrag, Meldung,
Lagemeldung, Auftrag, Nachforderung, Fahrzeugstatus, dann die übrigen). Die Zählung gehört der
Person, nicht dem Gerät, und gilt deshalb an jedem Rechner. Solange die Palette offen ist, bleibt
die Folge stehen.

„Koordinaten: …“ in der Palette stellt das Koordinatenformat für dieses Gerät ein. Es gilt vor
der Vorgabe des Einsatzes und der Organisation, bis eine andere Wahl getroffen wird.
„Zeitdarstellung: …“ wählt ebenso für dieses Gerät, ob Zeiten taktisch („101430okt26“) oder als
Datum und Uhrzeit („10.10.26 14:30“) stehen; „Zeitdarstellung: Vorgabe des Einsatzes“ stellt
zurück. Ausdrucke folgen nie dieser Wahl (siehe [Drucken und Export](drucken-export.md)).

### Benachrichtigungen

Eine Benachrichtigung geht an die Personen, die sie betrifft, nicht an alle im Einsatz. Sie hat
eine von drei Stufen:

- **Alarm** („Sofortmeldung“, „Sofortmeldung unbestätigt“, „Auftrag überfällig“, „Ablösung
  fällig“, „Vermisstenmeldung“, „Unwetterwarnung“): Eintrag in der Alarmzone mit dem Wort „ALARM“
  und roter Kante, dazu der Alarmton.
  Alarme lassen sich nicht abschalten.
- **Eingang** (unter „Benachrichtigungen“ als „Hinweise“): Eingangsband unten und ein kurzer,
  tieferer Ton, höchstens alle zwei Minuten. Jede Art lässt sich unter „Benachrichtigungen“
  abschalten.
- **Still**: Was eine abgeschaltete Art meldet, steht nur unter „Eingänge“ bei „Früher“, ohne
  Band, Ton und Zahl. In den Zählern und Listen der Module bleibt es sichtbar. Ebenso still kommt
  ein Eingang, den die Einstellungen des Einsatzes für alle Funktionen der Person still stellen;
  „Neuer Lagebericht“ ist das ohne eigene Einstellung (Kapitel
  [Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)).

Die Schalter gehören zur **Person**, nicht zum Gerät: Sie gelten auf jedem Gerät, an dem sie sich
anmeldet. Stummschalten in der Alarmzentrale gehört dagegen zum Gerät und gilt für alle Töne.

In der iOS-App vibriert das iPhone bei jedem neu eingehenden Alarm zusätzlich einmal, sofern in der
App unter Serverliste → Einstellungen der Schalter „Haptik“ an ist (Vorgabe). Bei „Ton stumm“
bleibt auch die Vibration aus, ein vom Gerät blockierter Ton nimmt sie nicht. Nachgespielte Alarme
und Eingänge vibrieren nicht; das iPad, der Browser und die Desktop-App ebenfalls nicht.

Auch „Stumm auf diesem Gerät“ unter „Eingänge“ gehört zum **Gerät**, gilt aber je Art: Ein stummer
Eingang bringt auf diesem Gerät kein Band, keinen Ton und keine Meldung des Betriebssystems. Er
bleibt ungelesen, zählt über „Eingänge“, im Titel des Tabs und am Symbol der App und steht unter
„Neu“. Andere Geräte derselben Person melden ihn wie sonst; so bleibt etwa das Tablet leise, während
der Rechner in der Führungsstelle klingelt. Alarme lassen sich nicht stumm schalten. Die Einstellung bleibt beim
Abmelden auf dem Gerät, wie „Ton stumm“. Sie gilt auch, wenn „Auch bei geschlossener App“
eingeschaltet und die App zu ist: Für eine stumme Art erscheint dann keine Meldung des
Betriebssystems, ein Alarm schon. Wer ohne Netz umschaltet, hat bei geschlossener App bis zur
nächsten Anmeldung noch den alten Stand.

Die **Alarmzone** trägt nur Alarme (dazu, außerhalb eines Einsatzes, „Neuer Einsatz“ und
„Aufgenommen in …“ mit dem Wort „HINWEIS“ und blauer Kante). Sie steht direkt unter
der Kopfzeile, unter einem Übungsband, und schiebt die Seite um ihre Zeile nach unten, statt
etwas zu verdecken; beim Rollen bleibt sie unter der Kopfzeile stehen. Menüs, Dialoge und die
Navigation liegen über ihr. Ohne Alarm steht sie nicht. Ein Alarm bleibt, bis er geöffnet, als
gelesen markiert oder ausgeblendet wird. Ab zwei Alarmen steht der jüngste mit „+ n weitere“;
aufgeklappt nennt die Zone ihre Zahl („3 Alarme“) und je Art die Zahl, etwa „2 × Auftrag
überfällig · 1 × Sofortmeldung unbestätigt“, darunter jeden Alarm mit eigenem „Öffnen“, „Gelesen“
und ✕. Die Unwetterwarnung hat kein „Gelesen“; eine neuere ersetzt die ältere. Das Eingangsband
steht nie in der Zone und liegt nie über ihr.

Die Zählung und die Seite „Benachrichtigungen“ nennen die Art mit ihrem kurzen Namen, der einzelne
Eintrag seinen eigenen Titel mit dem Gegenstand; beides kann voneinander abweichen. So steht die
Art „Sofortmeldung unbestätigt“ als „Bestätigung ausstehend“ mit dem Absender da, die Art
„Aufnahme in einen Einsatz“ als „Aufgenommen in …“ mit dem Namen des Einsatzes.

Ist der Tab verdeckt und darf der Browser Benachrichtigungen zeigen (Tooltip „Benachrichtigung
erlaubt“ in der Kopfzeile), erscheint zusätzlich eine Meldung des Betriebssystems. Sie schließt,
sobald der Tab wieder vorn ist; dann trägt die Alarmzone.

Geht eine Benachrichtigung unterwegs verloren, etwa während einer Störung der Verbindung oder
eines Neustarts des Servers, holt die App sie nach, sobald die Verbindung wieder steht. Ebenso
beim Öffnen eines Einsatzes: Was in den letzten zwölf Stunden kam und noch nicht quittiert ist,
erscheint mit der Uhrzeit, zu der es kam, außer es wurde in diesem Tab ausgeblendet. Für alle nachgeholten zusammen klingt höchstens einmal
der kurze Ton. „Neuer Einsatz“ und „Aufgenommen in …“ erscheinen auch außerhalb eines
Einsatzes, in der Einsatzliste, im Profil und in der Verwaltung; „Öffnen“ führt in den Einsatz.

Ist „Auch bei geschlossener App“ eingeschaltet, kommt eine Benachrichtigung auch ohne offenen
Tab als Meldung des Betriebssystems, Alarme wie Hinweise; abgeschaltete Hinweis-Arten bleiben aus.
Ein Tipp auf die Meldung öffnet die App beim Gegenstand. Ist ein Tab der App gerade vorn, zeigt er
den Alarm in der Alarmzone, und die Meldung des Betriebssystems entfällt. Quittiert die Person an einem anderen
Gerät, geht die Meldung auf diesem Gerät nicht in jedem Fall von selbst weg; sie lässt sich dann
wegwischen. Ohne Verbindung zum Server, etwa ohne VPN, zeigt die Meldung nur „Alarm“ oder „Neue
Benachrichtigung“; den Inhalt zeigt die App nach dem Öffnen.

Alle Eingänge eines Einsatzes stehen im **Eingangsband** unten rechts. Hat die Seite unten eine feste Leiste, etwa die Erfassung im
Einsatztagebuch oder „Entwurf speichern“ und „Freigeben“ am Befehl, steht das Band darüber und
deckt keinen ihrer Knöpfe ab. Es bündelt sie: „3 neue Meldungen“ oder, sind andere Eingänge dabei, „3 neue
Eingänge“, mit den beiden jüngsten und darunter „+ n weitere“; eine Meldung nennt Absender und
Wortlautanfang, jeder andere Eingang seinen Gegenstand. Sein Ton klingt höchstens alle zwei Minuten, auch wenn in der Zeit zehn Eingänge
kommen. Wer gerade in ein Feld schreibt, behält den Fokus: Das Band erscheint erst, wenn das Feld
verlassen ist. Auf der Seite „Meldungen“ zeigt es keine Meldungen, denn dort stehen sie schon in
der Liste; eine Übernahme in die Lage bleibt ebenso auf „Lagemeldungen“ aus. Was eine Meldung
auslöst und wer sie bekommt, steht in [Meldungen](meldungen.md).

Auf dem **Handy** gibt es im Einsatz weder Alarmzone noch Eingangsband, sondern eine schmale
Leiste unten über die ganze Breite, etwa „1 Alarm · 3 Eingänge“. Sie steht über einer festen
Leiste wie der Erfassung im Einsatztagebuch. Ein Tipp öffnet von unten „Alarme und Eingänge“:
oben die Alarme mit „Öffnen“, „Gelesen“ und ✕, darunter die Eingänge wie unter „Eingänge“. Stehen
nur Eingänge an, blendet ✕ an der Leiste sie aus. Wer in ein Feld tippt, bekommt den Platz: Die
Leiste klappt ein. Steht ein Alarm an, bleibt sie dabei als eine Zeile mit diesem Alarm stehen.

Solange im Einsatz ungelesene Eingänge offen sind, steht ihre Zahl vorn im Titel des Tabs, etwa
„(3) Lagekarte · …“, dieselbe wie über „Eingänge“. Ist die App installiert, trägt auch ihr Symbol
die Zahl, wo das Betriebssystem das zeigt. Gelesen ist ein Eingang für die Person, nicht für das
Gerät: Was sie am Telefon liest, zählt am Laptop nicht mehr. „Eingänge“ zeigt höchstens die jüngsten
200 Benachrichtigungen; ein ungelesener Eintrag bleibt 24 Stunden, ein gelesener 24 Stunden ab dem
Lesen. Ein Alarm zu einer Meldung, einem Auftrag, einer Ablösung oder einer vermissten Person bleibt
länger: solange sein Grund besteht und der Einsatz läuft.

Gekoppelte Geräte bekommen keine Benachrichtigungen.

### Einstellungen des Geräts

Licht, Hand und Helligkeit, die **Umstände**, gehören zum **Gerät**, nicht zur Person: Sie
bleiben nach dem Abmelden stehen und gelten für jede Person, die sich an diesem Gerät anmeldet.

- **Licht**: Vorgabe ist „Dämmerung“ für den Nachtbetrieb, „Tag“ ist hell. „Gerät“ folgt der
  Einstellung des Betriebssystems. Kopfzeile und Kategorienleiste bleiben in jedem Licht dunkel.
- **Hand**: „Maus“ ist für Maus und Tastatur am Laptop gedacht, „Finger“ für die Bedienung mit dem
  Finger, „Handschuh“ für Handschuhe. Ohne eigene Wahl beginnt ein Gerät mit Touch als
  Hauptbedienung mit „Finger“, jedes andere mit „Maus“. „Handschuh“ gibt es nur auf Wahl.
- **Helligkeit** dunkelt die ganze Anzeige ab, für den abgedunkelten Führungsraum bei Nacht. Den
  Bildschirm selbst macht sie nicht heller als 100 %.

### Zeitangaben

Alle Zeiten stehen in der Schreibweise, die Einsatz und Organisation vorgeben; Vorgabe ist
taktisch. Am Gerät lässt sie sich mit „Zeitdarstellung: …“ übersteuern. Die Wahl gilt für Listen,
Zeitachsen, die Uhr, Zeitfelder und die Beschriftung „Zeitraum“ („seit 1345“ bzw. „seit 13:45“)
gleich.

- **Taktisch**: ein Zeitpunkt als Datum-Zeit-Gruppe („101430okt26“). In Listen, Zeitachsen und
  Kennzahlen steht heute nur die Uhrzeit („1430“), an anderen Tagen Tag und Uhrzeit („091430“).
  Ein Tag allein steht als „10okt26“.
- **Datum und Uhrzeit**: „10.10.26 14:30“, in Listen „14:30“ bzw. „09.10. 14:30“, ein Tag allein
  „10.10.26“.

Im Einsatztagebuch nennt der Kopf einer Stundengruppe den Beginn der Stunde („1400“, am Vortag
„091400“). Ausdrucke (Einsatztagebuch, Listen, Einsatzbericht) folgen immer Einsatz und
Organisation, nie der Wahl am Gerät; die Zeitspalte des gedruckten Einsatztagebuchs trägt die volle
Datum-Zeit-Gruppe. Die Platzhalter „{uhrzeit}“ und „{datum}“ in Textbausteinen setzen „1430“ und
„10okt26“ bzw. „14:30“ und „10.10.26“ ein.

Die Uhr in der Kopfzeile zeigt die Zeit des Servers in derselben Darstellung wie alle Zeiten („1430“
bzw. „14:30“), in der Zeitzone des Geräts. Es ist dieselbe Uhr, mit der „Jetzt“ und die
Schnellwahlen rechnen; auch der Datenstand („Stand 1430“) steht in dieser Zeit. Geht die Uhr des
Geräts eine Minute oder mehr falsch, steht unter der Uhrzeit „GERÄT +5 MIN“ (das Gerät geht 5
Minuten vor) bzw. „GERÄT −3 MIN“ (es geht 3 Minuten nach). Uhr und „Jetzt“ stimmen trotzdem;
stellen lässt sich die Uhr nur in den Einstellungen des Geräts (Datum und Uhrzeit, am besten
automatisch). Die Zeit des Servers kennt das Gerät aus jeder Antwort und behält sie einen Tag lang,
auch ohne Netz. War es noch nie verbunden, zeigt die Kopfzeile die Zeit des Geräts.

Dauern stehen in jeder Darstellung gleich: „45 min“, „8 h“, „5 h 01 min“, die Einsatzdauer ab einem
Tag „2 d 14 h“. Texte, die der Server selbst schreibt (etwa automatische Einträge im Einsatztagebuch
beim Eintreffen einer Einheit oder zu einer Verpflegung, die Zeile einer Benachrichtigung), werden in
der Schreibweise von Einsatz und Organisation gespeichert („300640sep26“ bzw. „30.09.26 06:40“). Am
Bildschirm stehen ihre Zeiten in der Wahl am Gerät wie jede Zeit daneben; Ausdrucke zeigen sie wie
gespeichert. Einträge von Hand und Einträge aus der Zeit vor dieser Umstellung bleiben, wie sie
geschrieben wurden.

### Wie Zeitfelder Zeiten lesen

Ein Zeitfeld zeigt seinen Wert in derselben Schreibweise wie die Zeiten daneben: taktisch als
Datum-Zeit-Gruppe („171430okt26“), sonst „17.10.26 14:30“. Ein Feld nur für einen Tag zeigt
„17okt26“ bzw. „17.10.26“. Gelesen werden in jeder Schreibweise:

- **Uhrzeit allein** („1430“, „14:30“, „630“): heute.
- **Tag und Uhrzeit** („171430“): im laufenden Monat.
- **Datum-Zeit-Gruppe** mit Monat, mit oder ohne Jahr („171430okt26“, „171430OKT2026“), Monat mit
  oder ohne Umlaut („mrz“, „mär“).
- **Datum mit Punkten** („17.10.26 1430“, „17.10.2026 14:30“) und ISO („2026-10-17 14:30“).
- **Relativ zu jetzt**: „j“ oder „jetzt“, „-5“ (vor fünf Minuten), „-1h“, „+30“, „+2h“.

Felder für **Ereignisse** (Eingang, Ereigniszeit, Alarmzeit) legen eine Uhrzeit, die heute noch
mehr als 60 Minuten bevorsteht, auf gestern: „2350“ kurz nach Mitternacht ist der Vorabend. Felder
für **Fristen** (Wiedervorlage, Termin, Frist) legen eine Uhrzeit, die heute vorbei ist, auf
morgen. Das Feld nennt dann „gestern“ oder „morgen“. Beim Ende eines Zeitraums gilt eine Uhrzeit
am Tag des Beginns, und liegt sie davor, am Folgetag („2200“ bis „0600“ geht über Mitternacht).

Eine Uhrzeit, die höchstens 60 Minuten voraus liegt, bleibt in einem Feld für Ereignisse **heute**:
„1830“ um 18:20 ist heute 18:30, nicht gestern. Das Feld nennt den Abstand in Gelb, beim Tippen
neben der Deutung („= 041830dez26 · in 10 min“), danach „in 10 min“. Dasselbe gilt für Tag und
Uhrzeit („041830“ am 4. um 18:20) und für jede andere Zeit in der Zukunft, etwa „+30“ oder ein Tag
aus dem Kalender. Bis zu fünf Minuten voraus gelten als Unterschied zwischen zwei Uhren und
bleiben ohne Hinweis. Wer wirklich gestern meint, tippt den Tag mit: „031830“. Speichern lässt
sich eine Zeit in der Zukunft trotzdem, aber jedes Formular mit einem Feld für Ereignisse fragt
vorher einmal nach, wenn die Zeit mehr als eine Minute voraus liegt: das erste „Erfassen“ oder
„Speichern“ sendet nicht, unter dem Feld steht der Grund („liegt 40 min in der Zukunft“), ein
eingeklappter Bereich wie „Weitere Angaben“ klappt auf, und der Cursor steht im Feld. Der Knopf
heißt dann „Trotzdem“ mit seinem Wort, etwa „Trotzdem erfassen“ oder „Trotzdem erteilen“; erst er
sendet. Wer die Zeit ändert,
wird für den neuen Wert wieder gefragt. Das gilt etwa für das Einsatztagebuch
([Einsatztagebuch](einsatztagebuch.md)), Meldungen, Aufträge, die Alarmzeit, Lagebesprechungen,
Verpflegung, Ablösungen, Anrufe am Informationstelefon und „gez. DTG“ in der Fernmeldeskizze; ein
Lagebericht fragt erst beim Freigeben ([Lageberichte](lageberichte.md)).

Umgekehrt bleibt in einem Feld für **Fristen** eine Uhrzeit, die eben erst vorbei ist, auf morgen:
„1750“ um 17:59 ist morgen 17:50, denn eine Frist in der Vergangenheit wäre sofort fällig. Liegt die
Uhrzeit höchstens 60 Minuten zurück, nennt das Feld den Sprung in Gelb, beim Tippen
„= 131750nov26 · morgen · in 23 h 51 min“, danach „morgen · in 23 h 51 min“. Wer heute gemeint
hat, sieht so, dass die Frist schon vorbei ist, und wählt eine spätere Zeit.

Einige Felder lassen keine Zukunft zu, weil sie den Stand von jetzt verfälschte: der Zeitpunkt
eines Statuswechsels in der Kräfte-Zeitachse, einer Übergabe, einer durchgeführten Maßnahme, in
der Betreuung und „vermisst seit“ einer Person. Sie übernehmen oder speichern eine Zeit, die mehr
als fünf Minuten voraus liegt, nicht und nennen „liegt in der Zukunft“.

In der Nacht, in der die Sommerzeit endet, gibt es 02:00 bis 02:59 zweimal. Ein Feld für
Ereignisse nimmt dann das letzte Mal, das schon vorbei ist: „0247“ um 02:50 Winterzeit ist drei
Minuten her. Ein Feld für Fristen nimmt das nächste Mal, das noch kommt. Andere Felder und der
Kalender nehmen das erste Mal (Sommerzeit). Wenn die Sommerzeit beginnt, gibt es 02:00 bis 02:59
nicht; eine solche Uhrzeit gilt eine Stunde später. Nur ein Feld für Ereignisse nimmt sie eine
Stunde früher, wenn sie sonst noch bevorstünde: „0230“ um 03:20 ist dann 01:30 Winterzeit.

Eine Eingabe, die sich nicht lesen lässt, wird nicht übernommen; das Feld nennt den Grund („Uhrzeit
gibt es nicht“). Wer das Feld trotzdem verlässt, behält den bisherigen Wert; der Grund steht so
lange am Feld, bis erneut getippt, gewählt, die Zeit anders gesetzt (im Einsatztagebuch etwa mit
„/zeit“) oder im Feld Enter bzw. Escape gedrückt wird. Das Einsatztagebuch sendet bis dahin nicht. „Jetzt“ und die
Schnellwahlen rechnen mit der Uhr des Servers, nicht mit der des Geräts. Zeiten gelten in der
Zeitzone des Einsatzes; weicht das Gerät davon ab, steht die Zone am Feld.

### Helligkeit bei einer Warnung

Solange im offenen Einsatz eine Warnung aktiv ist, wirkt die Helligkeit mit **mindestens
80 %**, damit Warnungen lesbar bleiben. Das Menü zeigt dann „Helligkeit · mindestens 80 %
(Warnung aktiv)“; die dunkleren Stufen sind gesperrt. Als Warnung zählen:

- ein Gefahrengebiet mit der Warnstufe „hoch“ oder „akut“,
- eine Meldung, deren Bestätigung überfällig ist,
- eine jetzt geltende Unwetterwarnung des Deutschen Wetterdienstes für den Einsatzort
  („Unwetterwarnung“ oder „Extremes Unwetter“).

Die eigene Wahl bleibt dabei erhalten: Endet die Warnung oder verlässt man den Einsatz, gilt sie
wieder.

## Grundlagen und Quellen

- FwDV/DV 810 „Sprech- und Datenfunkverkehr“ (Ausgabe 2018): Zeitangaben als Tag des Monats und
  Uhrzeitgruppe, bei Bedarf mit Monat und Jahr („271938jan19“). Nach dieser Schreibweise zeigen
  die Zeitfelder ihren Wert.
