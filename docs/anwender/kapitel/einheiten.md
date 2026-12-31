---
titel: Einheiten
gruppen: [fuehrung]
reihenfolge: 210
quellen: [frontend/src/pages/KraefteWeiche.tsx, frontend/src/lebenslinie/kraefte/, frontend/src/pages/einheit/ZuordnenAuswahl.tsx, frontend/src/components/anlegenInAuswahl.tsx, frontend/src/components/useHoldGeloest.ts, frontend/src/components/useFeldKonflikt.tsx, frontend/src/components/FeldVermerkAnzeige.tsx, crates/lifeline-einsatz/src/einsatz/feld_vermerk.rs, frontend/src/pages/EinheitenWeiterleitung.tsx, frontend/src/kraefte/EinheitBildenDialog.tsx, frontend/src/kraefte/arbeitsplatz/, frontend/src/pages/einsatzabschnitte/AbschnittWahl.tsx, frontend/src/pages/EinheitAusVorlagePage.tsx, frontend/src/einheit/ausVorlageKern.ts, frontend/src/pages/KraefteuebersichtPage.tsx, frontend/src/kraefte/kraeftebaumKern.ts, frontend/src/pages/EinheitDetailPage.tsx, frontend/src/pages/einheit/, frontend/src/kraefte/MaterialAmOrt.tsx, frontend/src/kraefte/MaterialHierherModal.tsx, frontend/src/kraefte/EntlassenBlock.tsx, frontend/src/kraefte/ErwartetBlock.tsx, frontend/src/kraefte/KraftZeitachse.tsx, frontend/src/einsatz/schreibrecht.ts, src/routes/einsatz_einheit.rs, crates/lifeline-fachmodule/src/einheit/mod.rs, crates/lifeline-fachmodule/src/einheit/repo.rs, crates/lifeline-fachmodule/src/einheit/mitglied_repo.rs, crates/lifeline-fachmodule/src/einheit/aus_vorlage.rs, crates/lifeline-fachmodule/src/kraefte_disposition.rs, src/routes/einsatz_fahrzeug.rs, src/routes/einsatz_fahrzeug_sammelstatus.rs, crates/lifeline-kern/src/katalog.rs, frontend/src/kraefte/NichtUebernommenMarke.tsx, frontend/src/pages/MeldungenPage.tsx, frontend/src/components/Datensicht.tsx, frontend/src/pages/einheit/EinheitZeichenPaneel.tsx, frontend/src/kraefte/useStatusQuittung.ts, frontend/src/kraefte/useFahrzeugStatusWechsel.ts, crates/lifeline-fuehrung/src/status_ruecknahme.rs, frontend/src/auftraege/AuftraegeDesEmpfaengers.tsx, frontend/src/pages/lagekarte/taktischesZeichen.ts, frontend/src/kraefte/fmsTableauKern.ts, crates/lifeline-fachmodule/src/einheit/handstatus.rs, crates/lifeline-fachmodule/src/fahrzeug/mod.rs, frontend/src/components/SeitenAnfang.tsx, frontend/src/kraefte/useAnfangsWege.ts]
---

## Überblick

Eine **Einheit** fasst Personal, Fahrzeuge und Material unter einem Namen zusammen, etwa einen Zug,
eine Staffel oder einen Trupp. Einheiten lassen sich einander unterstellen und einem
Einsatzabschnitt zuordnen. Ihre Ist-Stärke ergibt sich aus dem zugeordneten Personal, die
Soll-Stärke trägt die Führung ein.

Die Gliederung aller Einheiten steht auf der Tafel der Seite „Kräfte“ (Kapitel
[Kräfte und Kräfte-Zeitachse](meldebild.md)); dort steht auch „Einheit bilden“, und der Eintrag „Einheiten“
der Navigation führt dorthin. Jede Einheit hat einen **Arbeitsplatz**: links die Gliederung aller
Einheiten nach Abschnitten, in der Mitte die Einheit, rechts die Personen des Einsatzes. Die Mitte
zeigt oben „Abschnitt“, „Unterstellt“, „Stärke Ist / Soll“ und „Dienst“, darunter die Reiter
„Besatzung“, „Angaben“, „Material“ und „Zeitachse“ und unten „Untereinheit bilden“, „Ablösen“,
„Entlassen“, „Auflösen“ und „Zur Tafel“. „Besatzung“ zeigt im Paneel „Fahrzeuge und Besatzung“ je Fahrzeug,
wer darauf sitzt, und darunter, wer ohne Fahrzeug zur Einheit gehört. „Angaben“ trägt die Paneele
„Kopfdaten“, „Aufträge“, „Funk“, „Telefon und weitere Verbindungen“ und „Taktisches Zeichen“, für
die Einsatzverwaltung „Gerät“ mit „Gerät koppeln“ für das Handy der Einheit (siehe [Einheit am
Gerät](geraet-einheit.md)), zuletzt „Einheit auflösen oder stornieren“. Jede Angabe wird an ihrem
Wert geändert. Eine stehende Einheit wie ein Sanitätszug lässt sich in einem Zug aus ihrer
Einheiten-Vorlage bilden, samt Untereinheiten, Fahrzeugen und Besatzung. Bilden, ändern und
zuordnen dürfen Einsatzverwaltung und Führungspersonal.

## Abläufe

### Die ersten Kräfte in den Einsatz bringen

1. Unter „Kräfte & Mittel“ „Kräfte“ öffnen. Solange keine Einheit und keine Kraft im Einsatz ist,
   steht statt der Tafel „Keine Einheiten und keine Kräfte im Einsatz“ mit den Wegen, auf denen
   sie hineinkommen, je mit der Zahl dessen, was dafür bereitsteht.
2. Einen Weg wählen:
   - **„Einheit aus Vorlage bilden“** steht mit der Zahl der Einheiten-Vorlagen, wenn es welche
     gibt, und öffnet „Einheit bilden“ (Ablauf „Eine Einheit aus einer Vorlage bilden“). Gibt es
     keine, steht an seiner Stelle **„Einheit ohne Vorlage bilden“**.
   - **„Personal disponieren“** mit der Zahl der verfügbaren Kräfte im Personalstamm öffnet
     „Personal disponieren“.
   - **„Fahrzeuge disponieren“** mit der Zahl der verfügbaren Fahrzeuge im Stamm öffnet
     „Fahrzeuge disponieren“.
3. Ein Weg in ein Modul ohne Freigabe fehlt. Fehlt das Schreibrecht in einem Modul, steht sein
   Weg gesperrt, der Grund darunter.

### Den Arbeitsplatz einer Einheit öffnen

1. Unter „Kräfte & Mittel“ „Kräfte“ öffnen (oder „Einheiten“, das zur selben Tafel führt) und auf
   der Tafel den Namen der Einheit wählen (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)).
2. Links in der „Gliederung“ stehen alle Einheiten nach Abschnitten, je Abschnitt mit seiner
   Stärke; unterstellte Einheiten stehen eingerückt unter ihrer Über-Einheit, die geöffnete ist
   hervorgehoben. Einen anderen Namen wählen, um zu dessen Arbeitsplatz zu wechseln. Darunter
   steht „Erwartet“ mit den zugesagten Kräften und ihrem erwarteten Eintreffen.
3. In der Mitte oben „Abschnitt“, „Unterstellt“, „Stärke Ist / Soll“, „Dienst“ und
   „Rückmeldung“ lesen, bei einer Einheit ohne Fahrzeug auch „Status“; den Abschnitt und die
   Über-Einheit wählt ein Menü am Wert. Darunter stehen die „Hinweise“ der Einheit, jeder mit
   seinem Ausweg (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)). Am Namen einer Person im
   Reiter „Besatzung“ zeigt das Zeichen „Helfer-App“ einen angemeldeten Helfer, rechts sein
   Telefon (Kapitel [Helfer anmelden](helfer-anmelden.md)).
4. Über die Reiter „Besatzung“, „Angaben“, „Material“ und „Zeitachse“ den Bereich wechseln. Die
   Adresse merkt sich den Reiter; „Besatzung“ ist die Vorgabe.

   ![Arbeitsplatz der Rettungsstaffel: links die Gliederung nach Abschnitten, in der Mitte Abschnitt, Unterstellung, Stärke und Dienst über dem Reiter „Besatzung“ mit den Fahrzeugen, rechts die Personen mit Suche, Filtern und freien Kräften, unten „Untereinheit bilden“, „Ablösen“, „Auflösen“ und „Zur Tafel“](../bilder/einheiten/arbeitsplatz.png)

5. Rechts unter „Personen“ suchen („Name, Qualifikation“) und filtern: „Frei“, „Alle“, die
   häufigsten Qualifikationen und „Pause“, je mit ihrer Zahl. Unter den freien Personen steht
   „Nicht frei“ mit den Personen anderer Einheiten.
6. „Zur Tafel“ unten führt zurück auf die Seite „Kräfte“, ebenso „Kräfte“ im Pfad über dem Titel.

### Den Arbeitsplatz am Tablet bedienen

Mit der Hand „Finger“ oder „Handschuh“ (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)) steht nur die Einheit im Bild:

1. „Gliederung“ über der Einheit wählen: die Gliederung öffnet sich als Blatt von links. Eine
   Einheit darin wählen; der Arbeitsplatz wechselt zu ihr, und das Blatt schließt sich.
2. „Personen · n frei“ über der Einheit wählen: die Personen öffnen sich als Blatt von rechts.
3. An einer Person „→ ‹Einheit›“ wählen. Das Blatt bleibt offen und nennt oben, wer zuletzt
   zugeordnet wurde, etwa „Zugeordnet: Svenja Vorlage → Trupp Logistik“.

   ![Arbeitsplatz mit der Hand „Handschuh“ mit offenem Blatt „Personen“ rechts, oben „Zugeordnet: … → …“, darunter die freien Personen mit „→ ‹Einheit›“](../bilder/einheiten/arbeitsplatz-tablet.png)

### Eine Einheit bilden

Für Einsatzverwaltung und Führungspersonal:

1. Auf der Seite „Kräfte“ oben „Einheit bilden“ wählen; im Arbeitsplatz einer Einheit leistet
   „Einheit“ über der Gliederung dasselbe.
2. Die „Vorlage“ leer lassen, einen „Name“ eingeben und bei Bedarf einen „Typ“ und einen
   „Abschnitt“ wählen. Das Feld „Vorlage“ steht nur, wenn die Organisation aktive
   Einheiten-Vorlagen hat. Fehlt der Abschnitt, seinen Namen tippen und „„…“ als Abschnitt
   anlegen“ wählen.

   ![Dialog „Einheit bilden“ mit leerem Feld „Vorlage“, Name „2. Zug“, Typ „Zug“ und Abschnitt „Sanitätsdienst“](../bilder/einheiten/einheit-bilden.png)

3. „Bilden“ wählen. Die App öffnet den Arbeitsplatz der neuen Einheit.

Eine Untereinheit bildet „Untereinheit bilden“ unten im Arbeitsplatz der Über-Einheit: derselbe
Dialog ohne „Vorlage“, mit dem Abschnitt der Über-Einheit vorbelegt.

### Eine Einheit aus einer Vorlage bilden

Für Einsatzverwaltung und Führungspersonal:

1. Auf der Seite „Kräfte“ „Einheit bilden“ wählen.
2. Unter „Vorlage“ die Vorlage wählen, bei Bedarf einen „Abschnitt“, und „Weiter“ wählen.
   Untereinheiten einer Vorlage stehen mit ihrem Pfad, etwa „Sanitätszug Musterstadt ›
   Rettungsstaffel“.
3. Auf der Seite „Einheit aus Vorlage bilden“ den „Name“ der obersten Einheit prüfen. Der im
   Dialog gewählte „Abschnitt“ steht schon da; er lässt sich hier ändern oder, wie im Dialog,
   neu anlegen.
4. Im Baum der Vorlage anhaken, was mitkommt. Fahrzeuge, die neu oder im Einsatz frei sind, sind
   angehakt, Personen nicht, Material ist angehakt; jede Zeile nennt rechts ihren Zustand im
   Einsatz.

   ![Seite „Einheit aus Vorlage bilden“ mit Name und Abschnitt, darunter Sanitätszug und Rettungsstaffel mit ihren Fahrzeugen, der Besatzung und dem Zustand je Zeile](../bilder/einheiten/vorlage-bilden.png)

5. „Einheit bilden“ wählen. Neben dem Knopf steht, was entsteht, etwa „1 Zug, 1 Staffel,
   3 Fahrzeuge, 2 Kräfte“, mit Material der Vorlage auch „2 Material“. Die App öffnet den Arbeitsplatz der neuen
   Einheit.

### Mit neuer Oberfläche

In Übungen und nur, wo sie eingeschaltet ist (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Die Tafel und der Arbeitsplatz der
Einheit stehen dann auf einer Seite. Für Einsatzverwaltung und Führungspersonal; eine Rückmeldung
trägt auch die Mitarbeit ein:

1. Unter „Kräfte“ steht oben, was offen ist, mit der Taste, die es erledigt, etwa „Rückmeldung
   eintragen“ oder „Ansehen“. Darunter heben die Fragen, etwa „ohne Auftrag“, die passenden
   Einheiten hervor; „Suche“ rahmt den Treffer, **↓** und **↑** springen zum nächsten, **↵** öffnet
   ihn. Am Handy stehen die Abschnitte als Klappen, die Fragen hinter „Alle Fragen“; eine Frage klappt
   auf, was passt, „Alle zeigen“ stellt die Klappen wieder wie vorher.
2. Eine Einheit wählen. Ihre Akte öffnet sich neben der Tafel, am Handy an deren Stelle. Hier stehen
   Rückmeldung, Auftrag, Hinweise, Fahrzeuge und Besatzung, in Klappen darunter „Material“, „Funk und
   Telefon“, „Zeitachse“, „Angaben“ und „Weiteres“.

   ![Neue Seite „Kräfte“: links die Tafel mit den Abschnitten, die Rettungsstaffel ist gewählt, rechts ihre Akte mit Rückmeldung, Fahrzeugen, Besatzung und den Tasten „Rückmeldung eintragen“ und „Verschieben“](../bilder/einheiten/neue-oberflaeche.png)

3. „Rückmeldung eintragen“ wählen. Im Wortlaut steht schon „Lage unverändert“; hat sich etwas geändert,
   den Text ersetzen. „Weg“ und „Zeit“ prüfen. Mit „Rückmeldung eintragen“ abschließen.
4. „Verschieben“ wählen und den Abschnitt oder die Einheit antippen, zu der sie gehören soll, in der
   Liste oder auf der Tafel. Mit der Maus lässt sich der Name auch ziehen.
5. Oben „Einheit bilden“ wählen. Unter „Vorlage“ eine Vorlage wählen oder nur einen „Name“
   eintragen, bei Bedarf „Abschnitt“ setzen und mit der Taste unten bilden. Sie nennt, was entsteht,
   etwa „Zug mit 1 Untereinheit bilden“.
6. Nach einem Schritt, der sich zurücknehmen lässt, steht unten und in der Akte „Zurücknehmen“.
   „Schließen“, am Handy „‹ zurück“, führt an dieselbe Stelle der Tafel.

### Status mehrerer Fahrzeuge setzen

Mit neuer Oberfläche, für Einheiten mit mindestens zwei Fahrzeugen. Den Status eines einzelnen
Fahrzeugs unter „Fahrzeuge und Besatzung“ antippen und den neuen wählen. Für alle zugleich:

1. In der Akte der Einheit unter „Fahrzeuge und Besatzung“ „Alle setzen“ wählen.
2. Unter „Status für alle Fahrzeuge“ den Status wählen. Darunter steht je Fahrzeug, was sich
   ändert, etwa „S2 → S3“. Ein Fahrzeug mit einem Status „nicht verfügbar“, etwa S6, ist abgewählt;
   eines außer Dienst oder schon mit diesem Status lässt sich nicht wählen.

   ![Teil „Fahrzeuge und Besatzung“ der Rettungsstaffel nach „Alle setzen“: Status S3 gewählt, Musterstadt 83-1 mit Haken und „S4 → S3“, Musterstadt 83-2 gesperrt mit „S3 steht“, darunter die Taste „1 Fahrzeug auf S3 setzen“ und die Fahrzeuge mit Besatzung](../bilder/einheiten/alle-setzen.png)

3. Abwählen, was bleiben soll, und mit der Taste setzen, die nennt, wie viele es sind, etwa
   „2 Fahrzeuge auf S3 setzen“. „Behalten“ schließt, ohne etwas zu setzen.
4. Hat jemand ein Fahrzeug inzwischen anders gesetzt, bleibt es so und steht mit Namen darunter,
   etwa „Musterstadt 83-2 nicht gesetzt: inzwischen S4“. Ins Einsatztagebuch kommt ein Eintrag für
   alle. „Zurücknehmen“ nimmt alle Fahrzeuge auf einmal zurück.

### Angaben einer Einheit ändern

Für Einsatzverwaltung und Führungspersonal:

1. Den Arbeitsplatz der Einheit öffnen und den Reiter „Angaben“ wählen.
2. Im Paneel „Kopfdaten“ den Wert der Angabe wählen, etwa „Name“. Eine leere Angabe steht als
   Aufforderung da, etwa „Funkrufname eintragen“.

   ![Paneel „Kopfdaten“ der Rettungsstaffel mit großem taktischem Zeichen, Name, Typ, Über-Einheit „Sanitätszug Musterstadt“, Einheitsführerin Anna Probe, Soll- und Ist-Stärke und Status](../bilder/einheiten/kopf.png)

3. Den neuen Wert eingeben oder wählen und mit „Speichern“ oder Enter übernehmen. „Abbrechen“
   oder Escape lässt den alten Wert stehen. In „Bemerkung“ bricht Enter die Zeile um; übernommen
   wird mit Strg+Enter oder „Speichern“. Name und Funkrufname dürfen höchstens 200 Zeichen lang
   sein, die Bemerkung höchstens 2 000; eine längere Bemerkung nennt das Feld „zu lang“ und
   speichert sie nicht.
   Fehlt unter „Abschnitt“ der passende Abschnitt, seinen Namen tippen und „„…“ als Abschnitt
   anlegen“ wählen: er entsteht auf oberster Ebene und ist gleich gewählt. Das geht nur mit der
   Freigabe des Moduls Einsatzabschnitte.
4. Unter „Soll-Stärke (F/UF/M//Σ)“ Führer, Unterführer und Mannschaft zusammen eintragen. Unter „Ist
   (F/UF/M//Σ)“ steht die Ist-Stärke, mit unterstellten Einheiten auch die kumulierte, und
   daneben „unterbesetzt“ oder „Soll erfüllt“.
5. Unter „Qualifikationssoll“ mit „Qualifikation fordern“ festlegen, welche Qualifikationen die
   Einheit mindestens braucht. Ohne eigenes gilt das des Einheitstyps und trägt „(Vorgabe)“;
   alle Zeilen entfernt heißt zurück zum Einheitstyp. Darunter steht je Forderung „gedeckt“
   oder, wie viele fehlen, etwa „Notfallsanitäter 1 fehlt“. Im Reiter „Besatzung“ zeigt die
   Zeile „Qualifikation“ dasselbe als Zahl, gedeckt gegen Soll („Sanitäter 2/2“); ein
   ungedecktes Soll trägt „fehlt“. Eine höhere Qualifikation deckt eine geforderte niedrigere,
   etwa ein Notfallsanitäter einen Sanitäter, jede Person aber nur eine Forderung. Mit
   unterstellten Einheiten zählt deren Personal mit, wie bei der Stärke, und es steht
   „kumuliert“ dabei.
6. Hat die Einheit kein Fahrzeug, steht „Status“ oben bei den Feldern des Arbeitsplatzes, in
   jedem Reiter: dort den Status wählen; „kein Status“ nimmt ihn zurück. Unten erscheint kurz „Rettungsstaffel: S2 → S3 · Rückgängig“, auch auf der Seite
   „Kräfte“. „Rückgängig“ stellt den Status mit seiner alten „seit“-Zeit her, auch nach
   „kein Status“; es geht nur direkt danach (höchstens zehn Minuten), nur für die Person, die
   gewechselt hat, und nicht mehr, wenn die Einheit inzwischen ein Fahrzeug führt.
7. Im Paneel „Funk“ ebenso die „Sprechgruppen“ ändern; den Funkrufnamen trägt der Kopf. Jede
   hinzugefügte oder entfernte Sprechgruppe steht danach im Einsatztagebuch. Was ein anderer
   Arbeitsplatz währenddessen an den Sprechgruppen ändert, bleibt erhalten.
8. Im Paneel „Telefon und weitere Verbindungen“ „Bearbeiten“ neben der Liste wählen, bei leerer
   Liste „Telefon und weitere Verbindungen eintragen“. „Verbindung hinzufügen“ legt eine Zeile
   an: das Mittel wählen (Festnetz, Mobil, Fax, E-Mail, Messenger, Melder oder Sonstiges),
   Nummer oder Adresse eintragen und bei Bedarf einen Hinweis wie „nur tagsüber“.
   „Verbindung … entfernen“ nimmt eine Zeile heraus; „Speichern“ übernimmt die ganze Liste.
   Höchstens zehn Verbindungen, Nummer und Hinweis je höchstens 200 Zeichen. Festnetz- und
   Mobilnummern lassen sich danach antippen und wählen, E-Mail-Adressen öffnen das Mailprogramm.

Eine Einheit, die aus einer Nachforderung übernommen ist, trägt in den Kopfdaten das Feld
„Herkunft“ mit „aus Nachforderung #4 ›“; es führt ins Board der
[Nachforderungen](nachforderung.md) und hebt die Karte hervor. Ändern lässt sich die Herkunft
nicht. Ohne Freigabe des Moduls Nachforderungen steht sie ohne Sprung.

### Das taktische Zeichen setzen

Für Einsatzverwaltung und Führungspersonal:

1. Den Arbeitsplatz der Einheit öffnen und den Reiter „Angaben“ wählen.
2. Im Paneel „Taktisches Zeichen“ „Fachaufgabe eintragen“ oder „Organisation eintragen“ wählen
   (bei gesetztem Wert den Wert).
3. Einen Eintrag wählen. Das kleine Zeichen neben der Auswahl zeigt das Zeichen mit der Wahl.

   ![Paneel „Taktisches Zeichen“ mit geöffneter Zeile „Organisation“, gewähltem Eintrag und dem Zeichen daneben](../bilder/einheiten/zeichen.png)

4. „Speichern“ wählen. Das große Zeichen im Kopf, die Tafel der Seite „Kräfte“ und die Lagekarte zeigen das
   neue Zeichen.

### Personal und Fahrzeuge zuordnen

Für Einsatzverwaltung und Führungspersonal:

1. Den Arbeitsplatz der Einheit öffnen. Eine freie Person rechts unter „Personen“ kommt mit
   „→ ‹Einheit›“ an ihrer Zeile in die Einheit, ohne dass die Seite wechselt; „Andere Einheit“
   daneben ordnet sie einer anderen Einheit zu. Ziehen auf die Besatzung geht ebenso.
   „Disponieren“ über der Liste holt Kräfte aus dem Stamm in den Einsatz.
2. Im Reiter „Besatzung“, Paneel „Fahrzeuge und Besatzung“, unter „Fahrzeug zuordnen …“ ein Fahrzeug wählen. Unter
   „Im Einsatz frei“ stehen Fahrzeuge im Einsatz ohne Einheit, unter „Aus dem Stamm“ Fahrzeuge
   der Organisation, die noch nicht im Einsatz sind; Demo-Fahrzeuge stehen zuletzt unter
   „Demo-Daten“. Ein Stamm-Fahrzeug wird mit der Wahl in den Einsatz geholt. Zu speichern ist
   nichts. Gibt es das Fahrzeug weder im Einsatz noch im Stamm, den Funkrufnamen tippen und
   „„‹Funkrufname›“ als Fahrzeug anlegen“ wählen: Es wird ad hoc disponiert und der Einheit
   zugeordnet.
3. Ebenso unter „Person zuordnen …“ eine Person wählen, oder eine neue über „„‹Name›“ als Person
   anlegen“ ad hoc disponieren. Hat die Einheit Fahrzeuge, steht die Person zunächst unter „Ohne
   Fahrzeug“.
4. Im Menü „Aktionen zu Person …“ (drei Punkte) einer Person „Auf …“ mit dem Funkrufnamen wählen.
   Die Person steht dann unter dem Fahrzeug. Neben dem Fahrzeug steht die Besatzung als Ist und
   Soll, mit „unterbesetzt“ oder „Soll erfüllt“, und wer davon aus einer anderen Einheit oder
   ohne Einheit mitfährt.

   ![Paneel „Fahrzeuge und Besatzung“ der Rettungsstaffel mit zwei RTW, je mit FMS-Status, Besatzung Ist und Soll, „Personal der Einheit übernehmen“ und den Personen darauf, Anna Probe als Einheitsführerin, einer Kraft unter „Ohne Fahrzeug“ und den Auswahlfeldern „Person zuordnen …“ und „Fahrzeug zuordnen …“](../bilder/einheiten/besatzung.png)

5. Im selben Menü setzt „Als Einheitsführer“ die Person als Einheitsführer, „Vom Fahrzeug
   lösen“ nimmt sie vom Fahrzeug und lässt sie in der Einheit, „Aus Einheit lösen“ löst sie aus
   der Einheit. Der Hinweis unten bietet danach einige Sekunden lang „Rückgängig“; beim
   Einheitsführer kommt auch die Führung zurück.
6. Mehrere Personen auf einmal setzt „Personal der Einheit übernehmen“ in der Zeile des
   Fahrzeugs: derselbe Dialog wie in der [Fahrzeugliste](fahrzeuge.md), mit den Kräften der
   Einheit, die auf keinem Fahrzeug sitzen, angehakt bis zur Soll-Stärke, ohne Soll alle.
   „Übernehmen“ setzt alle gewählten in einem Schritt auf das Fahrzeug. Ist der Knopf gesperrt,
   steht daneben „keine freien Kräfte der Einheit“; wer unter „Ohne Fahrzeug“ mit „fährt auf …“
   steht, sitzt schon auf einem Fahrzeug einer anderen Einheit.
7. Den FMS-Status eines Fahrzeugs am Status in seiner Zeile wählen. Hat ihn inzwischen jemand anderes
   geändert, fragt die App „Zwischenzeitlich geändert“ wie in der Fahrzeugliste. „Aus Einheit lösen“ steht im
   Menü „Aktionen zu Fahrzeug …“ (drei Punkte) am Ende der Zeile und löst das Fahrzeug aus der
   Einheit. Seine Zeile bleibt als „Gelöst“ mit „Rückgängig“ an ihrer Stelle stehen, die Besatzung
   gedämpft darunter, bis Zeiger und Fokus das Paneel verlassen haben; so rückt kein anderes
   Fahrzeug unter den Finger. „Rückgängig“ in der Zeile oder im Hinweis holt es zurück. Gelöste
   Kräfte bleiben im Einsatz, nur ohne Einheit.

### Material zuordnen, lösen und ausgeben

Für Einsatzverwaltung und Führungspersonal, wenn das Modul Material freigegeben ist:

1. Den Arbeitsplatz der Einheit öffnen und den Reiter „Material“ wählen. Das Paneel „Material“ zeigt jeden Posten mit Menge und Status; die
   Kopfzeile zählt die Posten und, falls vorhanden, den Ausfall.
2. Unter „Material zuordnen …“ einen Posten wählen: unter „Ohne Ort“ die freien Posten, unter „An
   anderem Ort“ Posten, die schon an einem anderen Ort liegen, mit diesem Ort im Eintrag. Die Wahl
   holt den Posten an die Einheit. Bei einem Verbrauchsgut mit Menge ab 2 und Rest fragt ein Dialog
   zuerst die „Menge hierher“, vorbelegt mit der ganzen Menge: „Hierher“ holt den ganzen Posten,
   eine kleinere Menge holt nur diesen Teil, und der Rest bleibt am bisherigen Ort. Der Dialog nennt
   das Ergebnis, etwa „Danach hier 20, UHS Turnhalle 30“.
3. Bei einem Verbrauchsgut mit Rest „Ausgeben“ wählen, im Dialog die „Menge ausgeben“ eingeben und
   mit „Ausgeben“ bestätigen. Die Zeile nennt danach den Rest, etwa „15 von 20 übrig“.
4. Mit „Aus Einheit lösen“ einen Posten wieder lösen. Er bleibt ohne Ort im Einsatz. Die Zeile
   bleibt als „Gelöst“ an ihrer Stelle, bis Zeiger und Fokus den Bereich verlassen haben, damit kein
   anderer Knopf unter den Finger rückt. „Rückgängig“ in der Zeile oder im Hinweis oben holt den Posten zurück.

### Ein Rettungshundeteam führen

Für Einsatzverwaltung und Führungspersonal. Ein Rettungshundeteam ist ein Hundeführer mit seinem
Hund. Es steht als eigener Trupp in der Gliederung, darüber bei Bedarf eine Gruppe oder Staffel.

1. Auf der Seite „Kräfte“ „Einheit bilden“ wählen, als „Name“ die Sparte mit einer Nummer eintragen, etwa
   „RH-Trupp Fläche 1“, als „Typ“ „Trupp“ wählen und „Bilden“ wählen.
2. Im Arbeitsplatz unter „Unterstellt“ bei Bedarf die Rettungshundegruppe oder -staffel wählen.
3. Im Reiter „Angaben“, Paneel „Taktisches Zeichen“, „Fachaufgabe eintragen“ wählen, „Rettungshunde“ wählen und
   „Speichern“ wählen.
4. Rechts unter „Personen“ den Hundeführer mit „→ ‹Trupp›“ in den Trupp holen, bei Bedarf auch
   einen Helfer.
5. Im Reiter „Angaben“, Paneel „Kopfdaten“, unter „Qualifikationssoll“ mit „Qualifikation fordern“ die Sparte
   fordern, etwa 1 „Rettungshundeführer Fläche“. In einer neuen Organisation bringt der Typ „Trupp“
   die Soll-Stärke 0/0/2//2 mit; sucht der Hundeführer allein, unter „Soll-Stärke (F/UF/M//Σ)“ 0/0/1//1 eintragen, sonst
   steht der Trupp als „unterbesetzt“ da.
6. Unter „Status“ festhalten, was der Hund tut, solange der Trupp kein Fahrzeug führt: „Suche“,
   wenn er sucht, „Pause“, wenn er ruht. Neben dem Status steht „seit“ mit der Uhrzeit des
   Wechsels. Fällt der Hund aus, etwa verletzt oder erschöpft, „S6 · Nicht einsatzbereit“ wählen
   und unter „Bemerkung“ den Grund eintragen.
7. Das Suchgebiet als Auftrag an den Trupp geben: Empfänger ist der Trupp, das Gebiet steht unter
   „Ziel / Ort“ (Kapitel [Aufträge und Befehle](auftraege-befehle.md)).

### Eine Einheit auflösen

Für Einsatzverwaltung und Führungspersonal:

1. Den Arbeitsplatz der Einheit öffnen.
2. Unten „Auflösen“ wählen (oder im Reiter „Angaben“, Paneel „Einheit auflösen oder stornieren“,
   „Einheit auflösen“).
3. Die Rückfrage „Einheit auflösen?“ mit „Einheit auflösen“ bestätigen. Die Mitglieder werden frei,
   unterstellte Einheiten rücken eine Ebene hoch, und gekoppelte Geräte der Einheit enden.
4. Auf der Seite „Kräfte“ steht die aufgelöste Einheit unter der Tafel im Block „Aufgelöst“ mit
   dem Zeitpunkt.

   ![Aufgeklappter Block „Aufgelöst (1)“ unter der Tafel mit einer Einheit und dem Zeitpunkt der Auflösung](../bilder/einheiten/aufgeloest.png)

### Eine versehentlich angelegte Einheit stornieren

Für Einsatzverwaltung und Führungspersonal, solange die Einheit noch keine Spur im Einsatz hat:

1. Den Arbeitsplatz der Einheit öffnen und den Reiter „Angaben“ wählen.
2. Im letzten Paneel „Einheit auflösen oder stornieren“ „Einheit stornieren“ wählen.
3. Die Rückfrage „Einheit stornieren?“ mit „Einheit stornieren“ bestätigen. Die Einheit ist
   gelöscht, sie steht weder auf der Tafel noch im Block „Aufgelöst“. Unterstellte Einheiten
   rücken eine Ebene hoch, und gekoppelte Geräte der Einheit enden. Das Einsatztagebuch vermerkt
   „Einheit «…» storniert (Fehlanlage)“; der Eintrag vom Bilden bleibt stehen.
4. Hat die Einheit schon eine Spur, etwa Mitglieder, eine Zeitachse, einen Auftrag oder eine
   Meldung, steht im Paneel „Nicht storniert“ mit dem Grund, etwa „Der Einheit gehört Personal an;
   die Einheit lässt sich nur auflösen“. Dann bleibt nur „Einheit auflösen“. Die Einträge, die die
   App selbst ins Einsatztagebuch schreibt (Bilden, Zuordnen, Lösen, Sprechgruppen), zählen nicht
   als Spur.

### Eine aufgelöste Einheit nachlesen

Für alle, die das Modul Einheiten sehen:

1. Auf der Seite „Kräfte“ den Block „Aufgelöst“ unter der Tafel aufklappen und den Namen der
   Einheit wählen. Im Einsatztagebuch führt der Eintrag „Einheit «…» aufgelöst“ mit dem
   Verweis „Einheit «Name»“ ebenfalls dorthin.
2. Die Seite zeigt im Kopf „aufgelöst“ mit dem Zeitpunkt, darunter die Kopfdaten, im Paneel
   „Letzte Besatzung“ die Fahrzeuge mit den Personen, die darauf saßen, und wer ohne Fahrzeug dazu
   gehörte (der Einheitsführer mit „EF“), das Material mit seiner Menge beim Auflösen und die
   Zeitachse.
3. Die Seite lässt sich nur lesen: kein Feld, kein Menü, kein Knopf. Namen von Personen und
   Fahrzeugen führen zu deren Seiten, wenn ihr Modul freigegeben ist.

### Eine unangemeldete Einheit übernehmen oder abweisen

Für Einsatzverwaltung und Führungspersonal. Bucht ein Bereitstellungsraum eine Kraft, die der Einsatz
noch nicht kannte, entsteht eine Einheit mit „nicht übernommen“ (Kapitel
[Bereitstellungsräume](bereitstellungsraeume.md)). Die Meldung dazu steht unter „Meldungen“.

1. Den Arbeitsplatz der Einheit öffnen, etwa von ihrer Karte auf der Tafel. Über den Reitern
   steht das Paneel „Übernahme“ mit „eingetroffen …“.
2. „Übernehmen“ wählen, bei Bedarf „Abschnitt“ und „Über-Einheit“ wählen und mit „Übernehmen“
   bestätigen. Die Bestätigung lautet „… übernommen“; „nicht übernommen“ und das Paneel
   verschwinden, die Einheit bleibt im Raum.
3. Gehört die Kraft nicht in den Einsatz, stattdessen „Abweisen“ wählen und die Rückfrage „Einheit
   abweisen?“ mit „Abweisen“ bestätigen. Die Einheit verlässt den Raum und wird aufgelöst, ihre
   Fahrzeuge werden entlassen; die App kehrt zur Tafel zurück.

Dieselben Knöpfe stehen auch an der Meldung „… unangemeldet im BR … eingetroffen“ (Kapitel
[Meldungen](meldungen.md)).

## Hintergrund

### Wer zu einer Einheit gehört

Eine Person, ein Fahrzeug oder ein Materialposten gehört höchstens einer Einheit an. Die
Auswahlfelder bieten aus dem Einsatz nur an, was noch keiner Einheit zugeordnet ist. Eine Person
aus einer anderen Einheit wird dort zuerst mit „Aus Einheit lösen“ gelöst und dann hier
zugeordnet; das Einsatztagebuch hat dann zwei Einträge („… freigegeben“, „… zugeordnet“). In einem
Schritt wechselt sie über die Spalte „Einheit“ im Modul [Personal](personal.md): die neue Einheit
löst die bisherige ab, und das Einsatztagebuch nennt beide, etwa „Person «Anna Probe»: Einheit
«Zug 1» → «Zug 2»“. Aus dem Stamm stehen nur Kräfte im Dienst,
die weder im Einsatz stehen noch aus ihm entlassen wurden; eine entlassene Kraft kommt über
die Module [Personal](personal.md) und [Fahrzeuge und FMS](fahrzeuge.md) zurück. Eine Stamm-Kraft
wird mit der Wahl disponiert und zugeordnet, ganz oder gar nicht: ist sie inzwischen außer Dienst
oder schon im Einsatz, geschieht nichts, und der Grund steht unter dem Auswahlfeld. Material kommt
nur über das Modul [Material](material.md) in den Einsatz. Ein Materialposten liegt an höchstens
einem Ort: an einer Einheit, auf einem Fahrzeug, an einer UHS oder in einem Bereitstellungsraum.
„Material zuordnen …“ bietet Posten ohne Ort und Posten an anderen Orten an; ein Posten von einem
anderen Ort wird ohne Rückfrage umgehängt, und das Einsatztagebuch nennt den alten und den neuen
Ort. Material auf einem Fahrzeug der Einheit steht nicht im Paneel „Material“, sondern als
„Beladung“ am Fahrzeug in der Fahrzeugliste und auf der Seite „Kräfte“ (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)).
Die Einheit eines Fahrzeugs lässt sich auch in der Fahrzeugliste wählen; ein Wechsel hängt das
Fahrzeug dabei aus seiner bisherigen Einheit um. Seine Besatzung aus der bisherigen oder ohne
Einheit kommt mit, außer dem Einheitsführer der bisherigen Einheit. Ein Fahrzeug ohne Einheit lässt sich dort auch als
eigene Einheit führen; seine Besatzung ohne Einheit kommt dann mit (Kapitel
[Fahrzeuge und FMS](fahrzeuge.md)).

### Stärke

Die Ist-Stärke zählt das zugeordnete Personal nach seiner Stärke-Position (Führer, Unterführer,
Mannschaft), die im Modul Personal gesetzt wird. Eine Person ohne Stärke-Position zählt als
Mannschaft, hier wie auf der Seite „Kräfte“, an der UHS und im Einsatzbericht. Einheitsführer ist ein eigenes
Merkmal: eine Person mit der Position „Führer“ ist dadurch noch nicht Einheitsführer. Je Einheit
gibt es einen Einheitsführer, eine Person der Einheit; solange keiner gesetzt ist, steht im Kopf
„Einheitsführer eintragen“. Die kumulierte Ist-Stärke rechnet alle unterstellten Einheiten mit ein.

Auf der Tafel und unter „Stärke Ist / Soll“ steht die kumulierte Ist-Stärke: ein Zug zählt seine
Gruppen mit, jede Gruppe zeigt ihre eigene. Fehlt in einer Position (Führer, Unterführer oder Mannschaft) jemand
gegenüber dem Soll, steht darunter „unterbesetzt“, als Hinweis, nicht als Warnung; mehr Kräfte in
einer Position gleichen eine fehlende nicht aus. Eine erfüllte Stärke trägt kein Zeichen.

### Gliederung und Tafel

Die Gliederung im Arbeitsplatz zeigt dieselben Einheiten in derselben Ordnung wie die Tafel der
Seite „Kräfte“ (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)): nach der Reihenfolge der Einsatzabschnitte, darin in der
Reihenfolge, in der die Einheiten gebildet wurden; unterstellte Einheiten unter ihrer
Über-Einheit. Eine unterstellte Einheit ohne eigenen Abschnitt steht im Abschnitt ihrer
Über-Einheit. Fahrzeuge, Personal und Material einer Einheit stehen auf der Tafel und im
Arbeitsplatz der Einheit, nicht in der Gliederung. Was unter „Erwartet“ steht, zählt weder in die
Stärke noch in die Gliederung: es ist zugesagt, nicht da.

Eine eigene Seite „Einheiten“ mit einer Tabelle gibt es nicht mehr: der Eintrag „Einheiten“ der
Navigation, alte Lesezeichen und Verweise auf die Seite führen zur Tafel, ein Verweis auf eine
bestimmte Einheit in ihren Arbeitsplatz.

### Besatzung und Freigaben

Die Besatzung (wer auf welchem Fahrzeug sitzt) ist dieselbe wie auf der Tafel (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)); sie
wird auch in den Modulen Personal und Fahrzeuge gesetzt. Das Soll der Besatzung trägt das
Fahrzeug. Eine Person auf einem Fahrzeug einer anderen Einheit steht in ihrer Einheit unter „Ohne
Fahrzeug“ mit „fährt auf …“.

Die Besatzung zeigt die Seite nur, wenn die Module Personal und Fahrzeuge beide freigegeben
sind. Fehlt eine Freigabe, stehen Fahrzeuge und Personen ohne Besatzung untereinander, darüber
„Ohne Besatzung“ mit den gesperrten Modulen; „Auf …“, „Vom Fahrzeug lösen“, „Personal der
Einheit übernehmen“ und die FMS-Wahl fehlen dann, und Namen führen nicht ins gesperrte Modul.
Ohne Freigabe Personal stehen statt der Personen nur ihre Zahl und „keine Freigabe“; der
Einheitsführer bleibt mit Namen stehen, wählen lässt er sich dann nicht. Ohne Freigabe Personal bzw. Fahrzeuge bietet
„Person zuordnen …“ bzw. „Fahrzeug zuordnen …“ nichts an und nennt den Grund. Ohne Freigabe Material
stehen die Posten der Einheit weiter im Paneel „Material“, „Material zuordnen …“ steht gesperrt mit
„Modul Material gesperrt“, und „Aus Einheit lösen“ und „Ausgeben“ fehlen.

### Lösen und Rückgängig

„Aus Einheit lösen“ und „Vom Fahrzeug lösen“ fragen nicht nach, weil „Rückgängig“ den Stand davor
herstellt: das Fahrzeug mit seiner Besatzung wieder in der Einheit, die Person wieder in der Einheit
oder auf ihrem Fahrzeug, der Einheitsführer wieder als Führer. Steht das Fahrzeug oder die Person
inzwischen in einer anderen Einheit, nimmt „Rückgängig“ sie dieser nicht weg, sondern nennt sie;
ebenso, wenn die Einheit inzwischen einen anderen Einheitsführer hat. Der Grund steht an der Zeile
oder, ist die Zeile weg, über dem Paneel.

### Aufträge an die Einheit

Der Reiter „Angaben“ des Arbeitsplatzes zeigt nach den Kopfdaten unter „Aufträge“ die offenen Aufträge an diese
Einheit, überfällige zuerst. Die Kennung führt in den Auftrag, „Alle Aufträge dieser Einheit ›“ in
die Liste der Einzelaufträge mit der Einheit als Empfängerfilter (Kapitel
[Aufträge und Befehle](auftraege-befehle.md)). Gezählt werden Aufträge, die direkt an die Einheit
gehen. Ist das Modul Aufträge im Einsatz nicht freigegeben, steht dort „Aufträge · Keine
Berechtigung“.

### Status und Zeitachse

Der Status einer Einheit folgt ihren Fahrzeugen; ohne Fahrzeug wird er von Hand gesetzt, oben
im Arbeitsplatz der Einheit unter „Status“. Der Reiter „Zeitachse“ zeigt Einsatzdauer und Ereignisse der Einheit (Kapitel
[Kräfte und Kräfte-Zeitachse](meldebild.md)).

Wechselt der Status einer Einheit ohne Fahrzeug von Hand aus gebunden oder nicht verfügbar in
verfügbar, bekommen Einsatzleitung und S3 den Hinweis „Wieder verfügbar“ mit der Einheit, wie bei
einem Fahrzeug (Kapitel [Fahrzeuge und FMS](fahrzeuge.md)). Folgt der Status den Fahrzeugen,
meldet nur das Fahrzeug, die Einheit nicht noch einmal. Den eigenen Wechsel meldet die App nicht.

### Jede Angabe für sich

Jede Angabe wird für sich gespeichert. Was ein anderer Arbeitsplatz oder die Fernmeldeskizze
inzwischen an einer anderen Angabe derselben Einheit geändert hat, bleibt erhalten; nur die
geänderte Angabe wird überschrieben. Ein abgelehnter Wert bleibt in der offenen Zeile stehen,
der Grund steht darunter.

Hat ein anderer Arbeitsplatz **dieselbe** Angabe seit dem Öffnen geändert, steht das im offenen
Feld („Inzwischen geändert von …“), und „Speichern“ fragt „Zwischenzeitlich geändert“: „Meine
Änderung übernehmen“ speichert die eigene Eingabe, „Verwerfen und neu laden“ übernimmt den neuen
Stand. Soll-Stärke und Qualifikationssoll gelten dabei mit dem Wert, den die Zeile zeigt, auch
wenn er vom Typ kommt. Das taktische Zeichen fragt ebenso nach, im Paneel „Taktisches Zeichen“
wie auf der [Lagekarte](lagekarte.md); die Sprechgruppen fragen nicht nach.

Unter jeder geänderten Angabe steht leise, wer sie zuletzt geändert hat und wann, im Kopf der
Paneele „Kopfdaten“ und „Telefon und weitere Verbindungen“ die jüngste Änderung. Diese Vermerke
schreiben nichts ins Einsatztagebuch.

Hat ein anderer Arbeitsplatz eine Angabe der Kopfdaten gerade offen, steht an Stelle des Vermerks
„Wird gerade bearbeitet von …“, bis er speichert oder abbricht. Der Hinweis sperrt nichts.

### Unangemeldete Einheiten

„nicht übernommen“ steht an der Einheit auf der Tafel, in den Kopfdaten ihres Arbeitsplatzes und
in der Belegung des Bereitstellungsraums, bis sie übernommen oder abgewiesen ist. Bis dahin lässt
sich die Einheit wie jede andere bearbeiten. Übernehmen bestätigt die Meldung des Eintreffens und
schreibt einen Eintrag ins Einsatztagebuch, mit Abschnitt und Über-Einheit, falls gewählt. Abweisen ist endgültig: wie beim Auflösen bleibt die Einheit mit Zeitachse
und Einsatztagebuch im Nachweis, ihre Fahrzeuge stehen als entlassen in der Fahrzeugliste. Im
Bereitstellungsraum trägt eine übernommene Einheit weiter das neutrale Kennzeichen
„unangemeldet“.

### Taktisches Zeichen

Das taktische Zeichen gehört zur Lage: es wird wie auf der Lagekarte gespeichert, ohne Eintrag im
Einsatztagebuch, und verschiebt die Einheit auf der Karte nicht. Ohne eigene Organisation zeichnet
die App die Vorgabe der Organisation; die Zeile „Organisation“ nennt sie dann („Vorgabe der
Organisation: …“).

### Auflösen

Eine aufgelöste Einheit verschwindet aus Gliederung, Stärke, Tafel, Lagemonitor, Karte und
Auswahllisten. Ihre Mitglieder bleiben im Einsatz, nur ohne Einheit; eine laufende Ablösung endet,
ein Bereitstellungsraum trägt ihren Austritt ein, ein gekoppeltes Handy der Einheit endet wie bei
einem Widerruf. Mit Zeitachse und Einsatztagebuch bleibt sie im
Nachweis: im Block „Aufgelöst“, in „insgesamt eingesetzt“ und in der Anlage „Einheiten mit
Einsatzzeiten“ des Einsatzberichts. Wer und was beim Auflösen zur Einheit gehörte, hält die App
fest; die Seite der aufgelösten Einheit zeigt es nur lesend („Eine aufgelöste Einheit nachlesen“).
Altbestand: Bei einer Einheit, die aufgelöst wurde, bevor die App die Besetzung festhielt, steht
dort statt Besatzung und Material „Letzte Besetzung nicht festgehalten“.
Eine Person, die danach als Fehldisposition storniert wird, fehlt dort. Eine Einheit ohne jede Spur (keine Mitglieder, keine
Ereignisse, kein Tagebucheintrag eines Auftrags an sie, keine Ablösung, kein Bereitstellungsraum, kein Auftrag, keine
Meldung, kein versorgter Patient, kein Dokument, kein Verteiler, keine Verpflegungsausgabe) wird beim Auflösen ganz
gelöscht. Eine Einheit, an die Verpflegung ausgegeben wurde, bleibt als aufgelöst stehen, auch wenn
die Ausgabe zurückgenommen ist; die Ausgabe nennt sie weiter. An einer aufgelösten Einheit lässt
sich nichts mehr ändern.

Stornieren nimmt eine versehentlich angelegte Einheit zurück. Es gelingt nur, solange sie keine
dieser Spuren hat, und löscht sie dann; sonst nennt die App den ersten Grund. Anders als ein
Auflösen ohne Spur steht im Einsatztagebuch „storniert“ statt „aufgelöst“.

### Einsatztagebuch

Ins Einsatztagebuch schreibt die App selbst: das Bilden, Auflösen und Stornieren einer Einheit (der Eintrag
der Auflösung verweist mit „Einheit «Name»“ auf ihre Seite, ebenso ein Auftrag auf jede Einheit,
an die er geht), eine neue
Abschnittszuordnung, einen Wechsel des Einheitsführers, einen Statuswechsel von Hand und jedes
Zuordnen und Lösen von Personal, Fahrzeugen und Material. Eine Kraft aus dem Stamm bekommt einen
Eintrag für Disposition und Einheit zusammen, wie im Modul Personal bzw. Fahrzeuge. Das Setzen
auf ein Fahrzeug und das Lösen davon stehen als Eintrag des Fahrzeugs im Einsatztagebuch, ebenso
jede Sprechgruppe, die einer Einheit zugeordnet oder entfernt wird. Änderungen an Name, Typ,
Unterstellung, Soll-Stärke, Funkrufname, Telefon und weiteren Verbindungen und taktischem Zeichen
stehen nicht im Einsatztagebuch.

### Aus einer Vorlage bilden

Die Einheiten-Vorlagen pflegt die Verwaltung unter „Stammdaten“ (Kapitel
[Stammdaten](stammdaten.md)). Beim Bilden entsteht der ganze Baum der Vorlage mit Typ,
Funkrufname, taktischen Zeichen und eigener Soll-Stärke; die oberste Einheit trägt den Namen von
der Seite und den gewählten Abschnitt, die Untereinheiten die Namen ihrer Vorlagen und den
Abschnitt ihrer Über-Einheit. Steht schon eine aktive Einheit gleichen Namens im Einsatz, zeigt das
Feld „Name schon vergeben“, sperrt aber nicht: zwei Züge derselben Vorlage sind erlaubt.

Der Zustand je Zeile:

- „neu“: noch nicht im Einsatz; die Kraft wird beim Bilden in den Einsatz geholt.
- „im Einsatz“: im Einsatz, ohne Einheit; sie kommt in die neue Einheit.
- „in «2. Zug»“ bzw. „auf «RTW 3»“: gehört schon einer Einheit an oder sitzt auf einem anderen
  Fahrzeug. Wählbar nur als „umhängen aus «2. Zug»“ bzw. „umhängen von «RTW 3»“; sie verlässt dann
  ihre Einheit oder ihr Fahrzeug. Ein umgehängtes Fahrzeug nimmt seine Besatzung mit, auch wer
  nicht in der Vorlage steht; das Einsatztagebuch zählt sie zu den Kräften. Führt eine Person ihre
  Einheit, steht an ihr die Marke „Einheitsführer“: umgehängt ist ihre Einheit danach ohne Führer,
  und das Einsatztagebuch sagt es dazu, etwa „Anna Probe aus «2. Zug» (Einheitsführer von «2. Zug»
  endet)“.
- „außer Dienst“: nicht wählbar.
- „entlassen, wird wieder aufgenommen“: aus dem Einsatz entlassen; die Kraft wird beim Bilden
  erneut in den Einsatz geholt. Ein entlassenes Fahrzeug ist vorab gewählt, eine Person nicht.

Eine gewählte Person, deren Fahrzeug nicht mitkommt, steht mit „ohne Fahrzeug“ und kommt ohne
Fahrzeug in die Einheit. Sitzt eine Person ohne Einheit schon auf ihrem Fahrzeug aus der Vorlage und wird dieses
abgewählt, steht an ihr „verlässt «…»“: sie steigt beim Bilden aus.

Material der Vorlage steht je Einheit unter „Material“, mit Menge und Bezeichnung. Beim Bilden
kommt es in den Einsatz: ein Gerät als ein Posten je Stück, ein Verbrauchsgut als ein Posten mit
seiner Menge. Es liegt auf seinem Fahrzeug, wenn das mitkommt, sonst an der Einheit; eine angehakte
Zeile nennt den Ort („auf «RTW 1»“ bzw. „an der Einheit“). Gesperrt ist Material, das „außer Dienst“
steht, und ein Gerät mit Bestandsnummer, das „schon im Einsatz“ steht. Verbrauchsgut und Geräte
ohne Bestandsnummer lassen sich mehrfach in den Einsatz holen und stehen immer als „neu“.

Das Bilden gelingt ganz oder gar nicht. Hat sich seit dem Öffnen der Seite etwas geändert, etwa
ein Fahrzeug ist inzwischen einem anderen Zug zugeordnet, entsteht nichts; der Grund steht an der
Zeile, und die Zeilen zeigen den neuen Stand. Ein gesetztes Häkchen bleibt dabei stehen, die Kraft
wird nicht still umgehängt; unter ihr steht „umhängen aus «2. Zug»“ bzw. „umhängen von «RTW 3»“, und
ein Klick darauf übernimmt sie beim nächsten Bilden. Je Bildung sind höchstens 50 Fahrzeuge,
50 Personen und 50 Zeilen Material möglich; darüber bleibt „Einheit bilden“ gesperrt und nennt die Grenze. Eine Vorlage
mit mehr als 20 Einheiten lässt sich nicht bilden.

Ohne Freigabe des Moduls Fahrzeuge, Personal oder Material fehlen dessen Zeilen; über dem Baum
steht „Fahrzeuge gesperrt“, „Personal gesperrt“ bzw. „Material gesperrt“, und gebildet werden nur
die Einheiten mit dem, was freigegeben ist. Ohne Freigabe der Seite „Kräfte“ öffnet die App nach dem Bilden den Arbeitsplatz der neuen
Einheit. Ins Einsatztagebuch schreibt die App einen Eintrag für die ganze Bildung, mit Untereinheiten,
Fahrzeugen, Kräften, Material und wer woher umgehängt wurde.

### Aus einer Nachforderung

Eingetroffene Kräfte einer Nachforderung lassen sich an deren Karte als Einheiten übernehmen
(Kapitel [Nachforderungen](nachforderung.md)). Jede neue Einheit heißt wie der Rufname der Zusage,
trägt ihn auch als Funkrufname und den gewählten Typ; alles Weitere wird wie bei einer gebildeten
Einheit nachgetragen. Eine schon geführte Einheit mit demselben Namen bekommt nur den Verweis. Das
Einsatztagebuch hält die Übernahme in einem Eintrag der Nachforderung fest, nicht als „gebildet“
je Einheit. Solange eine Einheit auf die Nachforderung verweist, lässt sich deren Stufe
„Eingetroffen“ nicht zurücknehmen. Eine versehentlich übernommene Einheit nimmt der Abschnitt
„Übernahme stornieren“ in ihrer Ansicht zurück, auch wenn sie schon in einem Bereitstellungsraum
steht: der Verweis entfällt, eine bei der Übernahme angelegte Einheit verlässt den Raum und wird
aufgelöst, eine verknüpfte bleibt. Danach lässt sich die Rücknahme wieder wählen (Kapitel
[Nachforderungen](nachforderung.md)).

### Rettungshundeteams

Ein Rettungshundeteam ist in der App eine Einheit mit Personal, kein eigener Datensatz für den
Hund. Der Hundeführer ist Personal; seine Qualifikation nennt die Sparte („Rettungshundeführer
Fläche“, „Rettungshundeführer Trümmer“ …). Die Qualifikationen pflegt die Organisation im
Personalstamm, die Kette auf „Rettungshundeführer“ unter „Stammdaten“ (Kapitel
[Stammdaten](stammdaten.md)). Auf der Seite „Kräfte“ steht beim Hundeführer diese Qualifikation,
solange er keine Einsatzfunktion hat (Kapitel [Personal](personal.md)).

- **Zählen:** Hunde zählen nicht in die Stärke; sie zählt nur das Personal. Wie viele Teams im
  Einsatz sind, zeigt die Zahl der Trupps mit der Fachaufgabe „Rettungshunde“ in der Gliederung,
  ihre Sparte steht im Namen. Das Qualifikationssoll des Trupps nennt die geforderte Sparte; ob
  sie gedeckt ist, steht in den Kopfdaten unter dem Soll („Rettungshundeführer Fläche
  gedeckt“) und im Reiter „Besatzung“ in der Zeile „Qualifikation“ („1/1“, sonst mit „fehlt“),
  ebenso an einem Block im Schichtplan, der das Qualifikationssoll übernimmt (Kapitel
  [Ablösung](abloesung.md)). Fordert eine Rettungshundegruppe mit unterstellten Trupps etwa
  3 „Rettungshundeführer Fläche“, zählen die Hundeführer aller Trupps mit, und dort steht
  „3/3“ für drei Flächenteams.
- **Zeichen:** Die Fachaufgabe „Rettungshunde“ zeichnet das Zeichen der biologischen Ortung,
  im Kopf der Einheit, auf der Tafel und auf der Lagekarte. Die Größe „Trupp“ zeichnet
  die App nur, wenn der Typ genau „Trupp“ heißt; ein Typ „Rettungshundetrupp“ zeichnete keine
  Größe. Die Sparte steht nicht im Zeichen.
- **Such- und Ruhephasen:** Die kurzen Suchgänge und Pausen eines Hundes sind keine
  Einsatzperioden der Kräfte-Zeitachse; die Zeitachse gilt für Hundeführer und Hund gemeinsam.
  Sie stehen als Status des Trupps mit „seit“ da. Eine Grenze für die Suchzeit eines Hundes kennt
  die App nicht; über die Pausen entscheiden der Hundeführer und seine Führung.
- **Status:** Ein Trupp ohne Fahrzeug nimmt seinen Status aus dem Katalog „Fahrzeug-Status“.
  „Suche“ und „Pause“ bringt eine neue Organisation dort nicht mit; die Verwaltung legt sie unter
  „Stammdaten“ an (Kapitel [Stammdaten](stammdaten.md)). Mit der Kategorie „gebunden“ zählt das
  Team währenddessen als gebunden; mit „nicht verfügbar“ zählte jede Pause auf der
  Seite „Kräfte“ als Ausfall. „S6 · Nicht einsatzbereit“ ist „nicht verfügbar“: der Trupp zählt
  als Ausfall, und der Wechsel zurück in einen verfügbaren Status meldet „Wieder verfügbar“.
  Jeder Wechsel steht im Einsatztagebuch.
- **Suchgebiete:** Sektoren und ihre Abdeckung führt die App nicht. Das Gebiet steht im Auftrag
  an den Trupp; eine freie Skizze auf der [Lagekarte](lagekarte.md) kann es zeigen.

### Neue Oberfläche

- **Zurücknehmen** kann nur, wer den Schritt gemacht hat, zehn Minuten lang und nur, bis die Seite neu
  geladen oder der Einsatz verlassen wird. Hat jemand anderes inzwischen dasselbe geändert, entfällt es.
- **Was sich nicht zurücknehmen lässt,** steht vorher an der Taste: „Lässt sich nicht zurücknehmen.“
  Dazu gehören Rückmeldung, Eintreffen und „Einheit bilden“.
- **Eine Zeit, die nicht heute liegt,** nennt die Taste mit dem Tag: „gestern 0600“, sonst mit Datum, Monat
  und Jahr. Wer am frühen Morgen „28.12. 0600“ tippt, meint für die App das Vorjahr, denn heute war es noch
  nicht 0600. Liegt die Zeit in einem anderen Jahr, sendet erst ein zweiter Druck, etwa auf „Trotzdem
  eintragen“.
- **Was in „Rückmeldung“, „Eintreffen“ oder „Einheit bilden“ steht, bleibt stehen,** auch nach dem Weg zu
  einer anderen Seite des Einsatzes und zurück. Oben steht dann etwa „Angefangen 1420“; „Verwerfen“
  beginnt leer. Lehnt die App das Eintragen erst ab, wenn schon eine andere Seite offen ist, führt „Öffnen“ zum
  Text mit dem Grund. Nach dem Neuladen, einem Einsatzwechsel oder dem Abmelden ist es weg.
- **Änderungen anderer** erscheinen von selbst. Solange der Zeiger oder der Fokus auf der Tafel steht
  oder ein Formular offen ist, warten sie, damit unter dem Finger nichts wegrückt. Oben steht dann etwa
  „3 Änderungen übernehmen“. Eine Einheit, die man selbst bildet oder als eingetroffen einträgt, steht
  sofort da, und die Tafel blättert zu ihr.
- **Ohne Netz** bleibt der zuletzt geladene Stand lesbar. Eine Rückmeldung wird vorgemerkt und
  gesendet, sobald die Verbindung steht. Alles andere ist gesperrt, mit dem Grund „Ohne Verbindung
  nicht änderbar“.
- „Personal“, „Verlauf der Kräfte“, „Aufträge der Einheit“, „Ablösung planen“ und Weiteres öffnen aus
  „Weiteres“ die bisherigen Seiten.

### Rechte und ohne Netz

Lesen darf, wer das Modul Einheiten sieht. Bilden, ändern, zuordnen, auflösen und stornieren dürfen
Einsatzverwaltung und Führungspersonal, solange der Einsatz läuft (Kapitel [Rechte im
Einsatz](rechte-im-einsatz.md)); das gilt auch für Übernehmen. Abweisen verlangt zusätzlich das
Recht auf Fahrzeuge, weil es die Fahrzeuge entlässt. An der Meldung führt ohne Recht auf Einheiten
nur ein Verweis zur Einheit. Ohne dieses Recht zeigt der Arbeitsplatz einer Einheit nur die
Werte, leere als „—“, ohne Statuswahl, ohne Menü an den Personen, ohne Auswahlfelder, ohne Lösen,
ohne „→ ‹Einheit›“ an den Personen, ohne „Untereinheit bilden“ und „Auflösen“ und ohne das Paneel
„Einheit auflösen oder stornieren“; auf der Seite „Kräfte“ fehlt „Einheit bilden“. Material zuordnen, lösen und ausgeben verlangt nicht das Recht
auf Einheiten, sondern Schreibrecht im Einsatz und die Freigabe des Moduls Material: der Ort gehört
zum Material (Kapitel [Material](material.md)). Eine aufgelöste Einheit nimmt kein Material mehr
an; „Material zuordnen …“ steht dort gesperrt mit „Einheit aufgelöst“, Lösen bleibt. Ohne Netz
bleiben Tafel und Arbeitsplätze mit dem zuletzt geladenen Stand lesbar; ändern lässt sich nichts,
und eine Vorlage lässt sich weder ansehen noch bilden (Kapitel [Ohne Netz](ohne-netz.md)). Anders in der
neuen Oberfläche: Dort lässt sich eine Rückmeldung vormerken (siehe oben).
