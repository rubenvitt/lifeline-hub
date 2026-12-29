---
titel: Stammdaten
gruppen: [administration]
reihenfolge: 620
quellen: [frontend/src/stammdaten/StammdatenEinlesen.tsx, frontend/src/stammdaten/StammdatenVorschauAnsicht.tsx, crates/lifeline-fachmodule/src/stammdaten_eingang/repo.rs, crates/lifeline-fachmodule/src/stammdaten_eingang/repo/planen.rs, src/routes/stammdaten_eingang.rs, frontend/src/admin/BereitschaftUebersicht.tsx, frontend/src/admin/bereitschaft.ts, src/routes/verwaltung.rs, frontend/src/stammdaten/PersonalStatusTab.tsx, frontend/src/admin/adminNav.tsx, frontend/src/stammdaten/UnterkunftRichtwerteTab.tsx, frontend/src/betreuung/unterkunft/RichtwerteListe.tsx, crates/lifeline-fachmodule/src/unterkunft/richtwerte_basis.json, frontend/src/components/KatalogTabelle.tsx, frontend/src/components/listenGedaechtnis.ts, frontend/src/stammdaten/EinsatzVorlagenTab.tsx, frontend/src/stammdaten/EinsatzVorlageFormModal.tsx, frontend/src/stammdaten/einsatzVorlageModule.ts, frontend/src/stammdaten/StichworteTab.tsx, crates/lifeline-einsatz/src/einsatz_vorlage/mod.rs, crates/lifeline-einsatz/src/einsatz_vorlage/repo.rs, crates/lifeline-einsatz/src/auth/bootstrap.rs, frontend/src/stammdaten/MaterialFormModal.tsx, frontend/src/stammdaten/MaterialTab.tsx, crates/lifeline-fachmodule/src/material/repo.rs, frontend/src/stammdaten/FahrzeugeTab.tsx, frontend/src/stammdaten/FahrzeugFormModal.tsx, frontend/src/stammdaten/dienststatus.tsx, frontend/src/stammdaten/KatalogVerwaltung.tsx, frontend/src/stammdaten/QualifikationenTab.tsx, frontend/src/kraefte/QualiSollFeld.tsx, crates/lifeline-fuehrung/src/personal/qualifikation_deckung.rs, frontend/src/stammdaten/OrganisationTab.tsx, frontend/src/stammdaten/FuehrungsfunktionenTab.tsx, frontend/src/stammdaten/ExterneStellenTab.tsx, frontend/src/stammdaten/ExterneStelleFormModal.tsx, frontend/src/stammdaten/EinheitVorlagenTab.tsx, frontend/src/stammdaten/EinheitVorlageFormModal.tsx, frontend/src/stammdaten/EinheitVorlageDetailPage.tsx, frontend/src/stammdaten/EinheitVorlageSections.tsx, frontend/src/stammdaten/VorlagenPaneel.tsx, frontend/src/stammdaten/vorlagenVerweise.ts, frontend/src/stammdaten/FahrzeugDetailPage.tsx, frontend/src/stammdaten/PersonalDetailPage.tsx, frontend/src/components/anlegenInAuswahl.tsx, frontend/src/stammdaten/rechteText.ts, frontend/src/components/InlineAngabe.tsx, frontend/src/components/druck/Druckkopf.tsx, frontend/src/pages/lagekarte/taktischesZeichen.ts, frontend/src/einsatz/schreibrecht.ts, frontend/src/stammdaten/SchichtmodelleTab.tsx, frontend/src/abloesung/SchichtmodellModal.tsx, frontend/src/api/schichtmodelle.ts, frontend/src/pages/EinsaetzePage.tsx, crates/lifeline-fuehrung/src/schichtmodell/repo.rs, crates/lifeline-einsatz/src/einsatz/repo.rs, src/routes/organisation.rs, crates/lifeline-fachmodule/src/externe_stelle/repo.rs, crates/lifeline-fachmodule/src/einheit_vorlage/repo.rs, frontend/src/stammdaten/VerpflegungsplanTab.tsx, frontend/src/stammdaten/MahlzeitDialog.tsx, frontend/src/anzeige/uhrzeit.ts, crates/lifeline-fuehrung/src/verpflegung/vorlage.rs, frontend/src/stammdaten/SprechgruppenTab.tsx, crates/lifeline-fuehrung/src/sprechgruppe/repo.rs, frontend/src/stammdaten/ExterneStelleKanaele.tsx, crates/lifeline-fachmodule/src/externe_stelle/kanal.rs, frontend/src/stammdaten/EtbBausteineTab.tsx, frontend/src/stammdaten/EtbBausteinFormModal.tsx, frontend/src/etb/bausteinEinsetzen.ts, src/routes/etb_baustein.rs, frontend/src/stammdaten/StatusKatalogTab.tsx, frontend/src/stammdaten/zeitachseMarke.tsx, frontend/src/theme/statusFarben.ts, crates/lifeline-kern/src/katalog.rs, crates/lifeline-einsatz/src/fahrzeug/status_repo.rs, crates/lifeline-fachmodule/src/fahrzeug/mod.rs, frontend/src/stammdaten/ZeichenBegriffeTab.tsx, frontend/src/stammdaten/ZeichenBegriffFormModal.tsx, src/routes/zeichen_begriff.rs, crates/lifeline-fuehrung/src/zeichen_begriff/mod.rs]
---

## Überblick

Stammdaten sind das, was eine Organisation über jeden Einsatz hinweg vorhält: Fahrzeuge,
Material und Personal, dazu die Kataloge, aus denen Einsätze schöpfen (Einsatz-Stichworte,
externe Stellen, Qualifikationen, Status, ETB-Schnellbausteine, Einheitstypen, Sprechgruppen,
Führungsfunktionen, Schichtmodelle, Zeichenbegriffe, Drehbücher), sowie Name, Logo und Zeichen der Organisation.
Einsatz-Vorlagen legen fest, welche Module ein neuer Einsatz zeigt. Einheiten-Vorlagen
beschreiben stehende Einheiten wie einen Sanitätszug mit seinen Untereinheiten, Fahrzeugen und
seiner Stammbesetzung. Der Verpflegungsplan nennt die Mahlzeiten eines Einsatztags. Im Einsatz
werden aus den Stammdaten Kräfte disponiert und Einträge vorbelegt. Unter „Helfergeräte“ stehen
der Org-QR und die Handys der Helfer-App, die sich damit angemeldet haben; das Freischalten
beschreibt [Helfer anmelden](helfer-anmelden.md). Unter „Einsatzrollen“ stehen die Rollen, die
Personen in einem Einsatz bekommen; sie beschreibt [Einsatzrollen](einsatzrollen.md).

Gepflegt werden die Stammdaten in der Verwaltung unter „Stammdaten“, und zwar nur von
System-Admins. Führungskräfte der Organisation sehen sie zum Nachschlagen. Die Verwaltung öffnet
mit der „Übersicht“: Sie zählt den Bestand und sagt, was für einen Einsatz noch fehlt.

## Abläufe

### Prüfen, was für einen Einsatz fehlt

1. Die Verwaltung öffnen. Sie beginnt mit der „Übersicht“.
2. Den Satz über der Tabelle lesen: „Für einen Einsatz fehlt: …“ nennt die offenen Pflichtpunkte,
   „Bereit für einen Einsatz.“ heißt, dass keiner offen ist.
3. In der Tabelle „Bereitschaft“ je Bestand die Zahl und den Zustand ablesen: „fehlt“,
   „empfohlen“ oder „vorhanden“.
4. Über den Verweis am Ende der Zeile, etwa „Fahrzeuge ›“, die passende Seite öffnen und dort
   anlegen, was fehlt.

### Ein Fahrzeug anlegen

1. Oben „Verwaltung“ öffnen und unter „Stammdaten“ „Fahrzeuge“ wählen.
2. „Fahrzeug anlegen“ wählen.
3. „Funkrufname“ eintragen, dazu nach Bedarf „Fahrzeugtyp“, „Trägerorganisation“ und
   „Kennzeichen“.

   ![Dialog „Fahrzeug anlegen“ mit Funkrufname, Fahrzeugtyp und Trägerorganisation](../bilder/stammdaten/fahrzeug-anlegen.png)

4. „Anlegen“ wählen, oder „Speichern und nächste“ (Strg+Enter), um gleich das nächste
   Fahrzeug zu erfassen. Ist „Werte behalten“ angehakt, bleibt dabei die Trägerorganisation
   stehen.

Personal („Person anlegen“) und Material („Material anlegen“) werden auf dieselbe Weise
angelegt. Material trägt dazu die „Art“: „Gerät“ (Vorgabe) oder „Verbrauchsgut“. Mit „Speichern
und nächste“ und „Werte behalten“ bleibt auch die Art für das nächste Material stehen. Die
Materialliste lässt sich nach „Art“ filtern.

### Fahrzeuge und Personal aus einer Datei einlesen

1. Oben „Verwaltung“ öffnen und unter „Stammdaten“ „Fahrzeuge“ oder „Personal“ wählen.
2. „Stammdaten einlesen“ wählen und mit „Datei wählen“ eine CSV- oder Excel-Datei hochladen. Wie
   die Datei aufgebaut ist, zeigen die Beispieldateien im Dialog („CSV“, „Excel“).
3. Trägt die Datei Kennungen ohne Herkunft, unter „Herkunft“ den Namen der liefernden Anwendung
   eintragen; vorgeschlagen ist die zuletzt genutzte.
4. Die Vorschau prüfen. Zeilen mit „Mehrdeutig“ brauchen eine Wahl (einen der Treffer, „Neu
   anlegen“ oder „Auslassen“). Weicht ein schon gefüllter Wert ab, bleibt er stehen („Bestand
   behalten“, mit Lücken „Lücken füllen, Bestand behalten“); „Datei übernehmen“ ersetzt ihn.
   Unbekannte Qualifikationen werden neu angelegt oder einer vorhandenen zugeordnet.
5. „Übernehmen“ wählen.

### Eine Liste sortieren und filtern

1. Unter „Stammdaten“ eine Liste öffnen, etwa „Fahrzeuge“.
2. Auf den Kopf einer Spalte klicken, um nach ihr zu sortieren. Ein zweiter Klick kehrt die
   Richtung um, ein dritter stellt die gewohnte Reihenfolge wieder her.
3. Im Kopf einer Spalte das Trichterzeichen wählen, Werte ankreuzen und mit „OK“ übernehmen.
   Hinter jedem Wert steht, wie viele Zeilen er träfe.
4. Über der Tabelle stehen dann die gewählten Werte. Ein Klick auf einen Wert nimmt ihn heraus,
   „Filter zurücksetzen“ nimmt alle Filter und die Suche zurück, die Sortierung bleibt.

Gefiltert werden etwa die Fahrzeuge nach Typ, Träger und Status, das Personal nach
Qualifikation, Stärke-Position und Träger, das Material nach Kategorie, Art und Träger, die
Sprechgruppen nach Betriebsart, Netz und Sicherheit und die Stichworte nach ihrer Vorlage.
Sortierung, Filter und Suche stehen in der Adresse der Seite: Neuladen und ein geteilter Link
zeigen dieselbe Liste, und wer die Seite in derselben Sitzung wieder öffnet, findet sie so vor.
Die Einheiten-Vorlagen stehen als Baum unter ihrer übergeordneten Vorlage und lassen sich nicht
sortieren.

### Ein Fahrzeug außer Dienst nehmen

1. Unter „Stammdaten“ „Fahrzeuge“ öffnen.
2. In der Zeile des Fahrzeugs „Außer Dienst nehmen“ wählen.

   ![Tabelle der Fahrzeuge mit Funkrufname, Typ, Träger, Status und den Aktionen je Zeile](../bilder/stammdaten/fahrzeuge.png)

3. Ist das Fahrzeug wieder einsatzbereit, an derselben Stelle „Wieder in Dienst nehmen“ wählen.

Auf schmalen Bildschirmen liegen „Bearbeiten“ und der Dienstwechsel in einem Aktionsmenü je
Zeile. Für Personal und Material gilt dasselbe.

### Einen Katalog pflegen

Am Beispiel der Qualifikationen; Fahrzeug-Status, Personal-Status und Einheitstypen arbeiten
gleich:

1. Unter „Stammdaten“ „Qualifikationen“ öffnen.
2. Unter „Neue Qualifikation“ die Bezeichnung eintippen und „Anlegen“ wählen.
3. Zum Ändern in der Zeile „Bearbeiten“ wählen.
4. Zum Entfernen „Deaktivieren“ wählen und die Rückfrage „Qualifikation deaktivieren?“ mit
   „Qualifikation deaktivieren“ bestätigen.

### Qualifikationen verketten

Eine Qualifikation kann eine andere einschließen: Wer Notfallsanitäter ist, zählt auch als
Rettungssanitäter und als Sanitäter. Die Ketten Notfallsanitäter → Rettungssanitäter → Sanitäter
und Zugführer → Gruppenführer → Truppführer sind voreingestellt. Für Rettungshundeführer legt die
Verwaltung je Sparte eine eigene Qualifikation an, etwa „Rettungshundeführer Fläche“, „Rettungshundeführer
Trümmer“ und „Rettungshundeführer Mantrailing“, jede mit „Schließt ein“ „Rettungshundeführer“:
Ein Qualifikationssoll „Rettungshundeführer“ deckt dann jeder Hundeführer, eines je Sparte nur
der passende (Kapitel [Einheiten](einheiten.md)).

1. Unter „Stammdaten“ „Qualifikationen“ öffnen.
2. In der Zeile „Bearbeiten“ wählen.
3. Unter „Schließt ein“ die nächstniedrigere Qualifikation wählen, zum Lösen das Feld leeren.
4. „Speichern“ wählen. Die Spalte „Schließt ein“ zeigt die Kette.

Zur Wahl stehen nur Qualifikationen, die keinen Kreis bilden.

### Einen Status einordnen

1. Unter „Stammdaten“ „Fahrzeug-Status“ oder „Personal-Status“ öffnen und in der Zeile
   „Bearbeiten“ wählen.
2. Unter „Kategorie“ „verfügbar“, „gebunden“ oder „nicht verfügbar“ wählen.
3. „Weitere Angaben“ aufklappen. Beim Fahrzeug-Status stehen dort „Farbe (Hex, optional)“,
   „FMS-Anker (0–9, optional)“, „Sortierung“ und „Zeitachsen-Ereignis“; beim Personal-Status
   „Zeitachsen-Ereignis“ und „Pause im Schichtplan“, Farbe und Sortierung stehen dort offen.
4. Unter „Zeitachsen-Ereignis“ „Alarmierung“, „Eintreffen“ oder „Entlassung“ wählen, wenn der
   Status dieses Ereignis bedeutet; leer bleibt es „keine“.
5. „Speichern“ wählen.

### Den Status „Pause“ für den Schichtplan festlegen

Der Schichtplan setzt zum Beginn einer Pause den Status, der dafür gekennzeichnet ist. In einer
neuen Organisation ist das „Pause“.

1. Unter „Stammdaten“ „Personal-Status“ öffnen und in der Zeile „Bearbeiten“ wählen.
2. „Weitere Angaben“ aufklappen und „Pause im Schichtplan“ einschalten.
3. „Speichern“ wählen. Die Spalte „Schichtplan“ zeigt „Pause“.

Das Kennzeichen trägt höchstens ein Status; wer es an einem anderen einschaltet, nimmt es dem
bisherigen.

### Qualifikationen fordern

Einheitstyp, Einheiten-Vorlage, Einheit und Unfallhilfsstelle können ein Qualifikationssoll
tragen, etwa „mindestens 1 Notfallsanitäter, 2 Rettungssanitäter“.

1. Beim Einheitstyp „Bearbeiten“ wählen, bei der Einheiten-Vorlage ihre Seite öffnen.
2. Unter „Qualifikationssoll“ „Qualifikation fordern“ wählen, die Qualifikation und die Anzahl
   eintragen. Eine weitere Zeile kommt mit demselben Knopf dazu, eine Zeile geht mit dem
   Papierkorb.
3. „Speichern“ wählen. Das Soll steht hinter der Soll-Stärke.

### Externe Stellen pflegen

Externe Stellen sind Leitstellen, Behörden, Polizei, Hilfsorganisationen und Krankenhäuser, mit
denen Einsätze zu tun haben. Sie erscheinen als Vorschlag bei der meldenden Stelle eines Einsatzes,
beim Adressaten einer Nachforderung und beim Hinzufügen einer Stelle zum
[Kommunikationsplan](funkplan.md); Krankenhäuser zusätzlich beim „Ziel“ eines Transports
([Betroffene](betroffene.md)).

1. Unter „Stammdaten“ „Externe Stellen“ öffnen.
2. „Externe Stelle anlegen“ wählen.
3. „Bezeichnung“ eintragen und die „Art“ wählen: Leitstelle, Polizei, Behörde,
   Hilfsorganisation, Krankenhaus oder Sonstige.
4. Bei der eigenen Leitstelle „Zuständige Leitstelle“ anhaken.
5. Bei einem Krankenhaus unter „Fachrichtungen“ wählen, was das Haus aufnimmt, und den „Ort“
   eintragen.
6. Nach Bedarf „Rufnummer und Funkrufname“ aufklappen und beides eintragen.
7. „Anlegen“ wählen.

Mailadressen, Faxnummern, Matrix-Räume und Threema-IDs einer bestehenden Stelle (für das Senden
von Lageberichten, Befehlen und Nachforderungen):

1. In der Zeile der Stelle „Bearbeiten“ wählen. Im Abschnitt „Erreichbar per“ unter „Kanal der
   neuen Adresse“ „E-Mail“, „Fax“, „Matrix“ oder „Threema“ wählen.
2. Die „Mailadresse“, die „Faxnummer“ bzw. den „Matrix-Raum“ eintragen, nach Bedarf eine
   Beschriftung („Lagedienst“). Ein Matrix-Raum ist eine Raum-ID (`!abc123:beispiel.de`) oder ein
   Alias (`#lageraum:beispiel.de`), wie ihn der Matrix-Client in den Raumeinstellungen zeigt.
   Eine „Threema-ID“ hat acht Zeichen (`ECHOECHO`); Leerzeichen und Kleinschreibung sind egal,
   gespeichert wird sie in Großbuchstaben.
3. „Adresse hinzufügen“ wählen. Die Adresse ist sofort gespeichert und steht mit „E-Mail“, „Fax“
   oder „Matrix“ davor in der Liste. Stimmt sie nicht, erscheint „Mailadresse ungültig“, „Keine
   gültige Faxnummer“, „Matrix-Raum ungültig“ bzw. „Eine Threema-ID hat acht Zeichen (Buchstaben
   und Ziffern)“; eine Nutzer-ID (`@name:server`) lehnt das Feld
   mit „Nutzer-IDs gehen noch nicht, bitte den Raum eintragen“ ab, einen `matrix.to`-Link mit
   „matrix.to-Links gehen nicht, bitte Raum-ID oder Alias eintragen“: dann die Raum-ID oder den
   Alias aus dem Link (hinter `#/`) eintragen.
4. Zum Entfernen an der Adresse „Entfernen“ wählen.

Zum Entfernen in der Zeile „Deaktivieren“ wählen und mit „Stelle deaktivieren“ bestätigen. Eine
deaktivierte Stelle lässt sich mit „Aktivieren“ zurückholen.

### ETB-Schnellbausteine pflegen

ETB-Schnellbausteine sind vorbereitete Einträge für das [Einsatztagebuch](einsatztagebuch.md),
etwa „Lage unverändert“. In der Erfassung stehen sie hinter dem Schrägstrich unter „Bausteine“.

1. Unter „Stammdaten“ „ETB-Schnellbausteine“ öffnen und „Baustein anlegen“ wählen.
2. Unter „Label“ den Namen eintragen, unter dem der Baustein in der Erfassung erscheint, und den
   „Typ“ wählen: Meldung, Anordnung, Lage oder Entscheidung.
3. Unter „Inhalt“ den Text eintragen. Platzhalter stehen in geschweiften Klammern, etwa
   „{einheit} an Einsatzstelle eingetroffen“; die automatischen nennt das Feld darunter.
4. Nach Bedarf „Weitere Angaben“ aufklappen und „Meldeweg (optional)“, „Veranlassung (optional)“
   und „Sortierung“ eintragen.
5. „Anlegen“ wählen.

Zum Ändern in der Zeile „Bearbeiten“ wählen, zum Entfernen „Deaktivieren“ und die Rückfrage
„Baustein deaktivieren?“ mit „Baustein deaktivieren“ bestätigen.

### Eigene Zeichenbegriffe pflegen

Zeichenbegriffe sind Wörter der eigenen Organisation für taktische Zeichen, etwa „GW-San“ für den
Gerätewagen Sanität. Die Schnellwahl der [Lagekarte](lagekarte.md) findet sie neben ihren festen
Begriffen und markiert sie mit „ORG“.

1. Unter „Stammdaten“ „Zeichenbegriffe“ öffnen und „Begriff anlegen“ wählen.
2. Unter „Kürzel“ das Kürzel eintragen, unter „Name“ den ausgeschriebenen Namen.
3. Unter „Zeichen“ eine „Vorlage aus dem Katalog“ wählen, etwa „RTW · Rettungswagen“; ein
   getipptes Wort sucht wie die Schnellwahl im ganzen Katalog. Oder über
   „Zeichen wählen …“ im Dialog „Eigenes Zeichen“ zusammensetzen und „Übernehmen“ wählen (wie
   auf der [Lagekarte](lagekarte.md)). Links steht das Zeichen,
   wie die Karte es zeigt.
4. Nach Bedarf „Weitere Angaben“ aufklappen und „Suchwörter (optional)“ und „Beschreibung
   (optional)“ eintragen. Ein Komma trennt zwei Suchwörter.
5. „Anlegen“ wählen.

   ![Liste „Zeichenbegriffe“ mit dem Begriff „GW-San“](../bilder/stammdaten/zeichenbegriffe.png)

Zum Ändern in der Zeile „Bearbeiten“ wählen, zum Entfernen „Löschen“ und die Rückfrage „Begriff
löschen?“ mit „Begriff löschen“ bestätigen.

Ein Zeichen, das schon auf der Karte steht, wird in seiner Auswahl mit „Als Begriff speichern …“
zum Begriff; der Dialog beginnt dann mit diesem Zeichen (siehe [Lagekarte](lagekarte.md)).

### Ein Drehbuch schreiben

Ein Drehbuch legt fest, was in einer Übung zu welcher Übungszeit hereinkommt: Einlagen mit Weg,
Absender, Empfänger und Wortlaut. Vorbereitet und eingespielt wird es auf der Seite „Regie“
(siehe [Einsatzdaten](einsatzdaten.md)).

1. Unter „Stammdaten“ „Drehbücher“ öffnen und „Neues Drehbuch“ wählen.
2. Unter „Titel“ den Titel eintragen, nach Bedarf „Startwert“ und „Beschreibung“.
3. Unter „Besetzung“ mit „Rolle hinzufügen“ die Rollen anlegen, etwa „UHS Festplatz“ oder
   „Streife 1“, je mit „Stellenart“ (UHS, Einheit oder Leitstelle). Unter „Vorschlag“ steht nach
   Bedarf der Name der Stelle, die beim Vorbereiten vorgewählt wird.
4. Unter „Einlagen“ mit „Einlage hinzufügen“ den Dialog öffnen: „Zeit (T+)“ als `mm:ss` oder
   `h:mm:ss`, „Weg“, „Absender“ (eine Rolle oder „Freier Absender“ mit Namen), „Empfänger“,
   „Wortlaut“, unter „Erwartet“ die erwarteten Reaktionen und nach Bedarf die „Regie-Notiz“.
   „Übernehmen“ wählen.
5. „Speichern“ wählen.

Zum Ändern in der Liste den Titel wählen. Benennt man eine Rolle um, ziehen die Einlagen mit ihr
als Absender mit.

Ein Drehbuch geht als Datei an eine andere Organisation: in der Liste „Auslesen“ wählen, dort
„Einlesen“ und die Datei wählen. Gibt es den Titel schon, fragt die App unter „Titel schon
vergeben“ nach einem neuen.

### Eine Einsatz-Vorlage anlegen

Eine Einsatz-Vorlage ist ein Satz sichtbarer Module, etwa für einen MANV oder einen
Sanitätsdienst. Wer einen Einsatz anlegt, wählt sie im Dialog „Neuen Einsatz anlegen“ (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)).

1. Unter „Stammdaten“ „Einsatz-Vorlagen“ öffnen. Je Vorlage stehen Bezeichnung, Einsatzart,
   Schichtmodell und wie viele Module sie zeigt, etwa „27 von 34 Modulen“.
2. „Einsatz-Vorlage anlegen“ wählen.
3. „Bezeichnung“ eintragen und nach Bedarf die „Einsatzart“ und das „Schichtmodell“ wählen. Die
   Auswahl „Schichtmodell“ steht nur da, wenn die Organisation Schichtmodelle führt; leer gilt die
   Vorgabe der Organisation.
4. Unter „Sichtbare Module“ die Häkchen der Module entfernen, die der Einsatz nicht zeigen soll.
   Die Module stehen nach den Kategorien der Navigation.

   ![Dialog „Einsatz-Vorlage anlegen“ mit Bezeichnung „Großbrand“, Einsatzart „Realeinsatz“, daneben Schichtmodell „keins“, und den sichtbaren Modulen nach Kategorien, „Informationstelefon“ und „Tiere“ ohne Häkchen](../bilder/stammdaten/einsatz-vorlage-anlegen.png)

5. „Anlegen“ wählen.

Zum Ändern in der Zeile „Bearbeiten“ wählen. „Löschen“ fragt mit „… löschen?“ nach und wird mit
„Vorlage löschen“ bestätigt.

### Ein Stichwort mit einer Einsatz-Vorlage koppeln

1. Unter „Stammdaten“ „Einsatz-Stichworte“ öffnen.
2. In der Zeile des Stichworts unter „Vorlage“ die Einsatz-Vorlage wählen. Die Wahl gilt sofort.
3. Um die Kopplung zu lösen, „keine“ wählen.

### Eine Einheiten-Vorlage anlegen

1. Unter „Stammdaten“ „Einheiten-Vorlagen“ öffnen.
2. „Vorlage anlegen“ wählen.
3. „Name“ eintragen und den „Typ“ wählen. Für eine Untereinheit unter „Unter“ die Vorlage
   wählen, zu der sie gehört.
4. „Anlegen“ wählen. Die Seite der neuen Vorlage öffnet sich.
5. Unter „Fahrzeuge“ ein Fahrzeug wählen und „Fahrzeug hinzufügen“ wählen. Gibt es das
   Fahrzeug noch nicht, seinen Funkrufnamen in die Auswahl tippen, „„…“ als Fahrzeug anlegen“
   wählen und dann „Fahrzeug hinzufügen“.
6. Unter „Stammbesetzung“ eine Person wählen und „Person hinzufügen“ wählen; eine neue Person
   entsteht wie ein neues Fahrzeug über „„…“ als Person anlegen“. In ihrer Zeile lassen sich
   Position und Fahrzeug wählen; das gewählte Fahrzeug steht als Link neben dem Namen.

   ![Paneel „Stammbesetzung“ der Vorlage „Rettungsstaffel“ mit vier Personen, je Zeile Position, Fahrzeug und „Entfernen“, darunter „Person wählen“ und „Person hinzufügen“](../bilder/stammdaten/vorlage-stammbesetzung.png)

7. Unter „Material“ ein Material wählen und „Material hinzufügen“ wählen. Neues Material entsteht
   über „„…“ als Gerät anlegen“ oder „„…“ als Verbrauchsgut anlegen“. In seiner Zeile lassen
   sich die Menge und der Ort wählen: leer heißt „an der Einheit“, sonst eines der Fahrzeuge der
   Vorlage. Die Menge gilt nach Enter oder beim Verlassen des Felds.
8. Nach Bedarf im Kopf „Funkrufname“, „Fachaufgabe“ und „Organisation“ des taktischen Zeichens,
   die „Soll-Stärke“ und eine „Bemerkung“ eintragen und „Speichern“ wählen.

Fahrzeuge, Stammbesetzung und Material gelten sofort; „Speichern“ betrifft nur die Felder des
Kopfes.
Eine weitere Untereinheit entsteht auf der Seite der Vorlage mit „Untereinheit anlegen“.

### Ein Schichtmodell anlegen

Ein Schichtmodell legt fest, wann eine Einheit abgelöst werden soll (Kapitel
[Ablösung](abloesung.md)).

1. Unter „Stammdaten“ „Schichtmodelle“ öffnen.
2. „Schichtmodell anlegen“ wählen.
3. „Bezeichnung“ eintragen und unter „Typ“ „Schichtlänge“ oder „Wechselzeiten“ wählen.
4. Bei „Schichtlänge“ die Dauer eintragen, etwa „12 h“ oder „7:30“. Bei Wechselzeiten die Uhrzeiten
   eintragen, etwa „0600 1800“, und die „Mindestdauer“, etwa „4 h“.

   ![Dialog „Schichtmodell anlegen“ mit Bezeichnung „Hochwasser 12 h“, Typ Wechselzeiten, Wechselzeiten 0600 1800 und Mindestdauer 4 h](../bilder/stammdaten/schichtmodell-anlegen.png)

5. Nach Bedarf „Vorwarnung … · Planungsvorlauf …“ aufklappen und beide Werte eintragen; leer
   gelten 30 Minuten und 2 Stunden.
6. „Speichern“ wählen.

Zum Ändern oder Löschen in der Zeile das Menü „Aktionen zu …“ öffnen und „Bearbeiten“ bzw.
„Löschen“ wählen; Löschen fragt mit „… löschen?“ nach und wird mit „Schichtmodell löschen“
bestätigt. Gibt eine Einsatz-Vorlage das Modell vor, nennt die Rückfrage sie.

### Die Vorgabe der Organisation festlegen

1. Unter „Stammdaten“ „Schichtmodelle“ öffnen.
2. In der Zeile des Modells das Menü „Aktionen zu …“ öffnen und „Als Vorgabe setzen“ wählen.

   ![Tabelle der Schichtmodelle: „Sanitätsdienst“ als Vorgabe der Organisation mit Schichtlänge 6 h, „12-h-Schicht Hochwasser“ mit Demo-Marke und Wechsel 0600/1800](../bilder/stammdaten/schichtmodelle.png)

3. Um keine Vorgabe mehr zu führen, beim bisherigen Modell „Vorgabe aufheben“ wählen.

### Den Verpflegungsplan pflegen

1. Unter „Stammdaten“ „Verpflegungsplan“ öffnen. Je Mahlzeit stehen Bezeichnung, Zeit, Art und
   ob sie aktiv ist.
2. „Mahlzeit anlegen“ wählen.
3. „Bezeichnung“ eintragen, etwa „Frühstück“, und unter „Beginn“ und „Ende“ die Uhrzeit, etwa
   „0630“ und „0800“. Endet die Mahlzeit nach Mitternacht, steht unter dem Ende „Ende am
   Folgetag“.

   ![Tabelle „Verpflegungsplan“ mit Frühstück, Mittag, der inaktiven Mahlzeit „Kaffee“, Abendessen und der Nachtverpflegung „2300–0100 +1 Tag“, je mit Art, Zustand und Aktionen](../bilder/stammdaten/verpflegungsplan.png)

4. Nach Bedarf unter „Art“ „warm“, „kalt“ oder „Getränke“ wählen.
5. „Anlegen“ wählen. Zum Ändern in der Zeile „Bearbeiten“ wählen.
6. Eine Mahlzeit, die nicht mehr gebraucht wird, mit „Deaktivieren“ stilllegen; „Aktivieren“
   holt sie zurück.

### Name, Logo und Zeichen der Organisation festlegen

1. Unter „Stammdaten“ „Organisation“ öffnen.
2. Unter „Name der Organisation“ den Namen eintragen.
3. Unter „Logo“ „Logo hochladen“ wählen und eine PNG- oder JPEG-Datei wählen; das Logo gilt
   sofort.
4. Unter „Taktische Zeichen“ die „DV-102-Organisation“ wählen.

   ![Seite „Organisation“ mit Name, Logo und DV-102-Organisation „Hilfsorganisation“](../bilder/stammdaten/organisation.png)

5. „Speichern“ wählen.

„Logo entfernen“ fragt mit „Logo entfernen?“ nach, weil die Datei danach gelöscht ist.

### Führungsfunktionen umbenennen

1. Unter „Stammdaten“ „Führungsfunktionen“ öffnen.
2. Auf die Bezeichnung einer Funktion klicken, den eigenen Namen eintragen und mit Enter oder
   „Speichern“ übernehmen.
3. Für die Psychosoziale Notfallversorgung den Schalter „S7 PSNV eingeschaltet“ umlegen.

Eine leer gespeicherte Bezeichnung stellt das Standardlabel wieder her. Eine geänderte
Bezeichnung zeigt das Standardlabel als „(Vorgabe: …)“ dahinter.

### Richtwerte für die Unterkunft festlegen

1. Unter „Stammdaten“ „Unterkunft“ öffnen.
2. Den Wert der Organisation ins Feld eintragen und das Feld verlassen oder Enter drücken. Ein
   leeres Feld zeigt die Vorgabe des Programms als Platzhalter.
3. Um zur Vorgabe zurückzukehren, das Feld leeren und verlassen.

Die Werte gelten für jeden Einsatz der Organisation, der für diesen Wert nichts Eigenes gesetzt
hat. Wie der Rechner sie nutzt, beschreibt [Betreuung](betreuung.md).

## Hintergrund

### Was die Übersicht zählt

- **Pflicht für einen Einsatz** sind mindestens ein Benutzer neben der eigenen Person sowie
  Fahrzeuge oder Personal; eines von beiden genügt.
- **Empfohlen** sind Einheiten-Vorlagen und Einsatz-Vorlagen. Ist nur Fahrzeuge oder nur Personal
  vorhanden, steht das andere ebenfalls auf „empfohlen“.
- Gezählt werden aktive Benutzerkonten ohne gekoppelte Geräte, Fahrzeuge und Personal im Dienst
  und aktive Einheiten-Vorlagen der eigenen Organisation.
- **Demo-Daten zählen nicht mit.** Was die Demo-Ausstattung angelegt hat, steht gedämpft als
  „+ N aus der Demo“ in der Zeile. Eine Organisation mit nur Demo-Daten ist also nicht bereit.
- Führungskräfte sehen die Übersicht mit allen Zahlen, aber ohne Verweis auf die Benutzer; die
  Benutzerverwaltung bleibt System-Admins vorbehalten.

### Stammdaten aus einer Datei

Das Einlesen schreibt alles oder nichts: Solange eine Zeile einen Fehler hat und nicht
ausgelassen ist, lässt sich nicht übernehmen, und der Bestand bleibt unverändert. Jeder übernommene Datensatz merkt sich seine Kennung in der liefernden Anwendung und
deren Herkunft. Ein zweites Einlesen findet ihn darüber wieder, legt ihn nicht doppelt an und
füllt nur leere Felder. Funkrufname, OPTA, ISSI, Name und Personalnummer lassen sich nur dann aus
der Datei ändern, wenn der Datensatz über seine Kennung gefunden wurde. Gelöscht oder außer Dienst
genommen wird beim Einlesen nichts; ein außer Dienst gestellter Datensatz bleibt unverändert.
Spalten, die der Vertrag nicht kennt (etwa Bankverbindung oder Geburtsdatum), werden nicht gelesen;
die Vorschau nennt nur ihre Überschriften. Meldet sich die Organisation bei einem Hub, werden die
Stammdaten dort eingelesen. Den Aufbau der Datei beschreibt `docs/schnittstellen/stammdaten-datei.md`.

### Wer was darf

Nur System-Admins legen an, ändern und deaktivieren. Führungskräfte der Organisation sehen jede
Stammdaten-Seite mit dem Hinweis „Nur Ansicht · nur System-Admin“. Andere Personen erreichen die
Verwaltung nicht.

### Was die Angaben eines Status bewirken

- **Kategorie:** Sie entscheidet, ob eine Kraft als verfügbar, gebunden oder nicht verfügbar zählt.
  Der Wechsel eines Fahrzeugs aus gebunden oder nicht verfügbar in verfügbar löst den Hinweis
  „Wieder verfügbar“ aus (Kapitel [Fahrzeuge und FMS](fahrzeuge.md)). Eine Person oder ein
  Fahrzeug in einem Status „nicht verfügbar“ zählt auf der Seite „Kräfte“ als Ausfall (Kapitel
  [Kräfte und Kräfte-Zeitachse](meldebild.md)).
- **FMS-Anker:** die Ziffer, die der Status im FMS-Tableau trägt und als Code zeigt, etwa „S3 ·
  Auf Anfahrt“. Ein Status mit 5 oder 0 ist als Sprechwunsch hervorgehoben, weil jemand antworten
  muss.
- **Zeitachsen-Ereignis:** Ein Wechsel in diesen Status schreibt das Ereignis in die
  Kräfte-Zeitachse. Eine neue Organisation bringt es nur für Personal mit („alarmiert“,
  „im Einsatz“, „abgemeldet“); die mitgelieferten Fahrzeug-Status tragen keines. Solange kein
  Fahrzeug-Status eines trägt, steht über der Tabelle „Zeitachse: kein Status trägt ein Ereignis“.
- **Farbe:** nur ein Punkt neben dem Status, nie die Fläche.
- **Sortierung:** die Reihenfolge in jeder Statusauswahl. Der erste Status der Kategorie
  „gebunden“ nach Sortierung ist der Anfangsstatus einer neuen Disposition. Ein Status aus
  „Anlegen“ bekommt „gebunden“ und eine Sortierung hinter allen bestehenden Status (die
  höchste plus 10), steht also hinten und ändert den Anfangsstatus nicht. Wer ihm von Hand
  eine kleinere Sortierung gibt als dem bisherigen Anfangsstatus, macht ihn zum neuen.

### Außer Dienst und deaktiviert

- **Außer Dienst nehmen** fragt nicht nach, weil es umkehrbar ist. Ein Fahrzeug außer Dienst
  lässt sich in keinem Einsatz neu disponieren. Wo es schon disponiert ist, bleibt es stehen und
  zeigt den Stand von damals; nach „Wieder in Dienst nehmen“ wieder die aktuellen Stammdaten.
- **Deaktivieren** nimmt einen Katalogeintrag aus der Auswahl. Bestehende Zuordnungen bleiben
  gültig.

### Gerät und Verbrauchsgut

Die Art eines Materials entscheidet, wie es im Einsatz steht: ein Gerät je Stück mit Menge 1 und
allen fünf Status, ein Verbrauchsgut mit Menge, Ausgabe und den Status einsatzbereit, im Einsatz
und defekt (Kapitel [Material](material.md)). Sie geht beim Disponieren auf den Posten über; eine
spätere Änderung am Stamm gilt nur für neue Dispositionen.

Ein Gerät mit Bestandsnummer ist ein bestimmtes Stück. Wird ein Material erst durch eine Änderung
am Stamm dazu (Art „Gerät“ oder eine neue Bestandsnummer), lehnt „Speichern“ das ab, solange es in
einem laufenden Einsatz zweimal oder mit Menge über 1 steht oder im Baum aktiver
Einheiten-Vorlagen zweimal oder mit Menge über 1. Die Meldung nennt den Einsatz bzw. die oberste
Vorlage des Baums, etwa „Das Gerät «Trage» steht im Einsatz «Lage» zweimal; erst eine Zeile aus
dem Einsatz nehmen“. Ist das Material schon vorher ein Gerät mit Bestandsnummer, bleibt jedes
Feld änderbar.

### Sprechgruppen im Katalog und im Einsatz

Innerhalb eines Einsatzes gibt es eine Sprechgruppe mit derselben Betriebsart und Bezeichnung nur
einmal: entweder aus dem Katalog unter „Stammdaten“ „Sprechgruppen“ oder als Sprechgruppe des
Einsatzes. Verschiedene Einsätze dürfen jeder eine eigene gleichnamige Sprechgruppe haben.

- Steht der Name im Katalog, legt ein Einsatz keine eigene Sprechgruppe mit ihm an. Ist die
  Katalog-Sprechgruppe deaktiviert und im Einsatz nicht zugeordnet, geht es doch; die
  deaktivierte lässt sich dann in diesem Einsatz nicht mehr zuordnen.
- Trägt ein laufender Einsatz eine eigene Sprechgruppe mit dem Namen, lehnt „Sprechgruppe
  anlegen“ ab und nennt den Einsatz; dasselbe gilt beim Umbenennen, auch für einen abgeschlossenen
  Einsatz, der die Katalog-Sprechgruppe nutzt.
- Nach dem Abschluss des Einsatzes lässt sich der Name in den Katalog übernehmen.

Gibt es aus der Zeit vor dieser Regel noch ein solches Paar, trägt die Sprechgruppe im Katalog die
Marke „auch lokal in …“ mit den Einsätzen. Umbenannt wird nichts selbsttätig; Hinweis, Netz und
Sicherheit bleiben pflegbar.

### Externe Stellen

- Eine Stelle lässt sich nicht löschen, nur deaktivieren. Eine deaktivierte Stelle erscheint
  nicht mehr als Vorschlag. Einsätze, die sie als meldende Stelle tragen, behalten den Text.
- Einsätze, Nachforderungen, der Kommunikationsplan, das Ziel eines Transports und die
  Zielklinik der [Anmeldung bei der Leitstelle](betroffene.md) speichern nur den Text der Stelle. Eine spätere Umbenennung im Katalog ändert ältere Einsätze nicht.
- Fachrichtungen und Ort hat nur ein Krankenhaus; es sind dieselben acht Fachrichtungen wie am
  Transport. Wechselt ein Krankenhaus die Art, entfallen beide.
- Je Organisation ist höchstens eine Stelle die „Zuständige Leitstelle“, und nur eine aktive
  Stelle der Art Leitstelle. Wer eine andere Leitstelle als zuständig markiert, nimmt der
  bisherigen die Markierung ab; Deaktivieren nimmt sie ebenfalls. Die zuständige Leitstelle steht
  in den Vorschlägen vorn und ist die Vorgabe für den Adressaten einer
  [Nachforderung](nachforderung.md).

Eine Stelle kann mehrere Mailadressen, Faxnummern und Matrix-Räume haben; bei einer Mailadresse
wird der Teil nach dem „@“ klein geschrieben gespeichert, eine Faxnummer international (aus
„0511 123456“ wird „+49511123456“), eine doppelte Adresse ist nicht möglich. Eine Stelle, die vom
Hub kommt, zeigt ihre Adressen nur an. Die Liste zählt die Adressen je Weg an der Bezeichnung,
etwa „2 Mail, 1 Matrix, 1 Fax“. Gesendet wird an die Adresse, wie sie beim Absenden stand;
spätere Änderungen betreffen nur neue Versände. In einen Matrix-Raum sendet das Matrix-Konto der
Organisation (Kapitel [Anbindungen](anbindungen.md)); es muss in den Raum eingeladen sein, wenn er
nicht öffentlich ist.

### ETB-Schnellbausteine

- Beim Einsetzen übernimmt die Erfassung Typ, Inhalt und, falls gesetzt, Meldeweg und
  Veranlassung des Bausteins. Den Eintrag sendet erst „Erfassen“; bis dahin lässt er sich ändern.
- „{datum}“, „{uhrzeit}“, „{einsatzort}“ und „{stichwort}“ füllt die App selbst, Datum und Uhrzeit
  nach der Uhr des Servers und in der Zeitdarstellung der Organisation. Jeden anderen Platzhalter,
  und einen automatischen, für den der Einsatz keinen Wert hat, fragt sie im Dialog „Baustein
  einsetzen“ ab. Ein Baustein ohne Platzhalter steht sofort im Feld.
- „Sortierung“ bestimmt die Folge unter „Bausteine“, kleinere Zahlen zuerst.
- Ein deaktivierter Baustein erscheint in keiner Erfassung mehr; Einträge, die mit ihm entstanden
  sind, bleiben, wie sie sind.
- Bezieht die Organisation ihre Stammdaten vom Hub, sind dessen Bausteine am ELW nur lesbar
  (siehe [Instanzkopplung](instanzkopplung.md)).

### Zeichenbegriffe

- Ein Kürzel gibt es in der Organisation nur einmal, gleich ob groß oder klein geschrieben. Eine
  Organisation hat höchstens 200 Begriffe, ein Begriff höchstens zehn Suchwörter.
- Die Schnellwahl sucht im Kürzel, im Namen, in den Suchwörtern und in der Beschreibung. Ein
  eigener Begriff steht vor einem festen, der gleich gut passt; ein festes Kürzel verdrängt er
  nicht. Die übrigen Zeichen des Katalogs stehen hinter beiden.
- Ein gesetztes Zeichen ohne Bezeichnung beschriftet die Karte mit dem Kürzel. Tragen mehrere
  Begriffe dasselbe Zeichen, nennt sie alle, die festen zuerst, etwa „RTW/GW-San“. Das
  [Lagebild für Externe](lagebild-extern.md) kennt nur die festen Begriffe.
- Gesetzte Zeichen behalten ihr Zeichen, wenn der Begriff sich ändert oder gelöscht wird; nur die
  Beschriftung ohne Bezeichnung folgt dem Begriff.
- Ein Begriff erscheint auf jedem Gerät der Organisation, sobald er angelegt ist. Bezieht die
  Organisation ihre Stammdaten vom Hub, sind dessen Begriffe am ELW nur lesbar; eigene Begriffe
  des ELW bleiben änderbar (siehe [Instanzkopplung](instanzkopplung.md)).
- Ein Begriff, dessen Zeichen nicht mehr zeichnet, trägt in der Liste „zeichnet nicht“ und fehlt
  in der Schnellwahl.

### Drehbücher

- Drehbücher lesen und pflegen System-Admins und Führungskräfte der Organisation; wer nur übt,
  sieht sie nicht. Wer eine Übung leitet, sieht beim Vorbereiten nur Titel, Beschreibung, Besetzung, Zahl und
  Dauer der Einlagen, nicht deren Wortlaut.
- Den Titel gibt es in der Organisation nur einmal, gleich ob groß oder klein geschrieben. Eine
  Organisation hat höchstens 200 Drehbücher, ein Drehbuch höchstens 30 Rollen und 500 Einlagen.
- Die Datei hat das Format `lifeline-hub/drehbuch` mit Versionsnummer. Eine ausgelesene Datei
  liest eine andere Organisation unverändert ein; was nicht passt, nennt die Meldung beim
  Einlesen.
- Die Übung bekommt beim Vorbereiten eine Abschrift. Ein späteres Ändern oder Löschen des
  Drehbuchs ändert eine vorbereitete oder laufende Übung nicht.
- Bezieht die Organisation ihre Stammdaten vom Hub, sind dessen Drehbücher am ELW nur lesbar
  (siehe [Instanzkopplung](instanzkopplung.md)).

### Einsatz-Vorlagen

- Jede Organisation bringt sechs Vorlagen mit: „Kleinlage“ (14 sichtbare Module),
  „Sanitätsdienst“ (24), „MANV“ (27), „Personensuche“ (25), „Evakuierung und Betreuung“ (30) und
  „Unwetter“ (28). „Sanitätsdienst“ belegt die Einsatzart „Sanitätsdienst“ vor, die übrigen
  „Realeinsatz“. „Informationstelefon“ zeigt keine von ihnen. Die Liste lässt sich ändern und
  löschen.
- „Sanitätsdienst“ zeigt „Fernmeldewesen“ und „Wetter & Pegel“, weil jeder Sanitätsdienst einen
  Funkplan hat und Veranstaltungen im Freien am Wetter hängen; „Lagemeldungen“ bleibt abgewählt.
  Eine Organisation, die es vor dieser Änderung schon gab, behält ihre Vorlage „Sanitätsdienst“
  ohne die beiden Module, also mit 22 statt 24 sichtbaren Modulen; dort lassen sich die Häkchen in
  der Vorlage setzen.
- Eine Vorlage merkt sich die Module ohne Häkchen. Ein Modul, das mit einer neuen Version
  hinzukommt, ist deshalb in jeder Vorlage sichtbar. „Einsatzdaten“ und „Einstellungen“ sind
  „immer sichtbar“ und lassen sich nicht abwählen.
- Beim Anlegen blendet die Vorlage ihre abgewählten Module in diesem Einsatz aus, als eigene
  Werte des Einsatzes; im Reiter „Module“ der Einstellungen lassen sie sich wieder einschalten
  (Kapitel [Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)). Eine Vorlage
  blendet nur aus, nie ein: was die Organisation für alle Einsätze ausblendet, bleibt ausgeblendet.
- Eine Vorlage kann ein Schichtmodell vorgeben, etwa „12-h-Schicht“ für „Unwetter“ und
  „Sanitätsdienst 6 h“ für „Sanitätsdienst“. Ein Einsatz mit dieser Vorlage bekommt dann dieses
  Modell statt der Vorgabe der Organisation (Kapitel [Ablösung](abloesung.md)). Die mitgelieferten
  Vorlagen geben keines vor. Wird das Schichtmodell gelöscht, verliert die Vorlage es und neue
  Einsätze bekommen wieder die Vorgabe der Organisation.
- Ein Einsatz merkt sich seine Vorlage nicht. Eine spätere Änderung der Vorlage wirkt nur auf neue
  Einsätze.
- Ein Stichwort zeigt auf höchstens eine Vorlage. Wird im Dialog „Neuen Einsatz anlegen“ ein
  gekoppeltes Stichwort gewählt, stellt sich seine Vorlage ein, solange niemand die Vorlage von
  Hand gewählt hat. Die mitgelieferten Stichworte kommen gekoppelt: „MANV“ bis „MANV50“ mit
  „MANV“, „B2“ bis „B3Y“ mit „Kleinlage“, „B4“ und „B4Y“ mit „Evakuierung und Betreuung“;
  „Sonderlage“ und „Übung“ ohne Vorlage. Wird eine Vorlage gelöscht, verlieren ihre
  Stichworte die Kopplung; die Stichworte bleiben.
- Jede Bezeichnung gibt es in der Organisation nur einmal, höchstens 100 Zeichen lang.

### Qualifikationen und Qualifikationssoll

- Eine Qualifikation schließt höchstens eine andere direkt ein; die Kette gilt durchgehend. Eine
  Person deckt eine geforderte Qualifikation, wenn sie sie hat oder eine, die sie einschließt.
  Jede Person zählt für höchstens eine Forderung.
- Ein Qualifikationssoll hat höchstens 10 Zeilen, je Zeile 1 bis 50 Personen, jede Qualifikation
  einmal.
- Eine deaktivierte Qualifikation bleibt in Ketten und in einem bestehenden Soll wirksam.
- Wer eine Einheit aus einer Vorlage bildet, bekommt deren eigenes Qualifikationssoll mit.
- Die Ketten der Startliste gelten für neue Organisationen. Bestehende Organisationen haben sie
  beim Update nur bekommen, wo beide Bezeichnungen genau so lauten und noch kein Einschluss gesetzt
  war; eine Qualifikation wie „Rettungssanitäter/in“ bleibt ohne Kette.

### Einheiten-Vorlagen

- Eine Vorlage hat einen Namen, einen Einheitstyp und nach Bedarf eine übergeordnete Vorlage.
  Untereinheiten lassen sich beliebig tief schachteln; eine Vorlage lässt sich nicht unter sich
  selbst oder unter eine ihrer eigenen Untereinheiten stellen.
- Ein Fahrzeug und eine Person stehen im ganzen Baum einer obersten Vorlage höchstens einmal:
  in der obersten Vorlage und allen Untereinheiten darunter zusammen, also auch nicht in zwei
  Untereinheiten nebeneinander. In einem anderen Baum dürfen sie zusätzlich stehen; die Seite der
  Vorlage nennt das am Eintrag als „auch in …“.
- Neu zuordnen lässt sich nur, was in Dienst ist. Wird ein Fahrzeug oder eine Person später
  außer Dienst genommen, bleibt der Eintrag in der Vorlage und trägt „außer Dienst“.
- Wird ein Fahrzeug aus der Vorlage entfernt, verlieren die Personen darauf ihre Fahrzeugbindung,
  und sein Material liegt danach an der Einheit.
- Material kommt aus den Stammdaten, je Zeile mit Menge und Ort. Dasselbe Material darf mehrfach
  stehen, etwa ein Rucksack auf jedem RTW. Ein Gerät steht mit höchstens 10 Stück in einer Zeile;
  ein Gerät mit Bestandsnummer ist ein bestimmtes Stück, steht mit Menge 1 und im ganzen Baum nur
  einmal. Neu hinzufügen lässt sich nur Material in Dienst; später außer Dienst genommenes bleibt
  und trägt „außer Dienst“. Höchstens 50 Zeilen je Vorlage.
- Ohne eigene Soll-Stärke gilt die des Einheitstyps. Sie steht als „Vorgabe des Einheitstyps“
  unter dem Feld und in der Liste mit „(Vorgabe)“. Für das Qualifikationssoll gilt dasselbe. Ohne Position einer Person gilt die Position
  aus ihren Stammdaten.
- Eine Vorlage lässt sich nicht löschen. Mit dem Schalter „Aktiv“ wird sie stillgelegt und
  wieder aktiviert. Eine stillgelegte Vorlage steht nicht mehr als Unterstellung zur Wahl (außer
  über „Untereinheit anlegen“ auf ihrer eigenen Seite), und ihr Name ist für eine neue Vorlage
  frei; unter den aktiven Vorlagen ist jeder Name nur einmal erlaubt.
- Was in der Auswahl angelegt wird, trägt nur den Namen (beim Material dazu die Art). Die übrigen
  Angaben kommen auf seiner eigenen Seite unter „Fahrzeuge“, „Personal“ oder „Material“ dazu.
- Die Seite eines Fahrzeugs und einer Person nennt unter „Einheiten-Vorlagen“ jede Vorlage, in der
  sie stehen, als Link, auch stillgelegte („Inaktiv“); bei einer Person mit ihrem Fahrzeug und
  ihrer Position in der Vorlage. Die Materialliste zeigt dasselbe in der Spalte „Vorlagen“, je
  Zeile mit Menge und Ort. Geändert wird an der Vorlage.
- Im Einsatz bildet die Führung aus einer aktiven Vorlage eine Einheit samt Untereinheiten,
  Fahrzeugen und Besatzung (Kapitel [Einheiten](einheiten.md)). Eine stillgelegte Vorlage steht
  dort nicht zur Wahl.

### Schichtmodelle

- Ein Modell hat entweder eine feste Schichtlänge oder feste Wechselzeiten mit Mindestdauer: fällig
  ist dann der erste Wechsel, zu dem die Einheit mindestens die Mindestdauer im Einsatz ist. Dazu
  kommen die Vorwarnung, wie lange vor der Fälligkeit der Hinweis „Ablösung steht an“ erscheint,
  und der Planungsvorlauf, wie lange vorher der Hinweis „Keine ablösende Einheit geplant“
  erscheint, solange keine geplant ist (Kapitel [Ablösung](abloesung.md)); beide höchstens einen
  Tag und mit dem Modell in den Einsatz übernommen.
- Dauern stehen als „8 h“, „7 h 30 min“ oder „45 min“. Wechselzeiten stehen in der Zeitdarstellung,
  taktisch wie „0600/1800“, bei „Datum und Uhrzeit“ wie „06:00/18:00“; im Feld „Wechselzeiten“
  stehen sie immer taktisch.
- Höchstens ein Modell ist die „Vorgabe der Organisation“. Wer ein anderes als Vorgabe setzt,
  nimmt dem bisherigen die Markierung ab. Ein neuer Einsatz bekommt eine Kopie des Modells seiner
  Einsatz-Vorlage, wenn sie eines vorgibt, sonst eine Kopie der Vorgabe; die Einsatzanlage nennt
  es als „Schichtmodell: … (Vorgabe Vorlage)“ oder „Schichtmodell: … (Vorgabe)“. Hat weder die
  Vorlage noch die Organisation eines, bekommt der Einsatz keins.
- Ändern und Löschen eines Modells berühren keinen Einsatz, der schon eine Kopie trägt. Im
  Einsatz wird die Vorgabe in den Einstellungen geändert (Kapitel
  [Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)).
- Jede Bezeichnung gibt es nur einmal, ohne Unterschied von Groß- und Kleinschreibung. Das
  Modell der Demo-Daten wird nie die Vorgabe der Organisation.

### Verpflegungsplan

- Uhrzeiten lassen sich als „0630“, „06:30“, „630“ oder „6:30“ eintragen; die Tabelle zeigt sie
  als „0630–0800“, bei „Datum und Uhrzeit“ als „06:30–08:00“. Ein Ende vor dem Beginn heißt: die
  Mahlzeit endet am nächsten Tag, die Tabelle zeigt dann „+1 Tag“. Ende und Beginn dürfen nicht gleich sein.
- Unter den aktiven Mahlzeiten ist jede Bezeichnung nur einmal erlaubt, ohne Unterschied von
  Groß- und Kleinschreibung. Eine Mahlzeit lässt sich nicht löschen, nur deaktivieren; das fragt
  nicht nach, weil es umkehrbar ist. Wer eine deaktivierte Mahlzeit aktiviert, deren Name inzwischen
  eine aktive trägt, bekommt den Grund über der Tabelle.
- Der Plan trägt keinen Bedarf und keine Daten. Im Einsatz legt die Verpflegung aus den aktiven
  Mahlzeiten die Zeitfenster eines Tages an (Kapitel [Verpflegung](verpflegung.md)); eine spätere
  Änderung am Plan ändert keine schon angelegten Zeitfenster.

### Demo-Stammdaten

Stammdaten, die mit den Demo-Daten kamen, tragen die Marke „Demo“. Das Kapitel
[Demo-Daten](demo-daten.md) beschreibt, was beim Entfernen mit ihnen geschieht.

### Logo und Zeichen

- Das Logo erscheint im Kopf jedes Ausdrucks. Es darf höchstens 1 MiB groß sein; der Server
  prüft es vor dem Speichern auf Schadsoftware.
- Die „DV-102-Organisation“ ist die Vorgabe für taktische Zeichen auf der Lagekarte, an denen
  keine eigene Organisation steht.

### Führungsfunktionen

Der Katalog ist fest: Einsatzleitung, die Sachgebiete S1 bis S6, auf Wunsch S7,
Führungshilfspersonal und Fachberater. Neue Funktionen lassen sich nicht anlegen, nur die
Bezeichnungen der vorhandenen an die eigene Organisation anpassen. Die Bezeichnungen erscheinen
überall, wo der Einsatz Führungsfunktionen nennt.

## Grundlagen und Quellen

- **FwDV 100**, Anlage 1 und 2: Katalog der Führungsfunktionen und Sachgebiete S1 bis S6.
- **DV 102**: taktische Zeichen; die „DV-102-Organisation“ wählt die Organisation des Zeichens.
