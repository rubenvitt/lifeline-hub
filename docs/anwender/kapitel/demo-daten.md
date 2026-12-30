---
titel: Demo-Daten
gruppen: [administration]
reihenfolge: 670
quellen: [frontend/src/admin/DemoDatenPage.tsx, frontend/src/admin/UebungskontenDialog.tsx, frontend/src/admin/adminNav.tsx, frontend/src/pages/EinsaetzePage.tsx, src/routes/demo_daten.rs, crates/lifeline-fachmodule/src/demo/, crates/lifeline-fachmodule/src/demo/szenario.rs, crates/lifeline-fachmodule/src/demo/szenario_stadtfest.rs, crates/lifeline-fachmodule/src/demo/uebungskonten.rs, crates/lifeline-fachmodule/src/einsatz/archiv.rs, crates/lifeline-fuehrung/src/instanz/spiegel/art.rs]
---

## Überblick

Demo-Daten sind fertig befüllte Übungslagen. Es gibt zwei, jede für sich wählbar:

- **Starkregen**: ein Einsatz „ÜBUNG – Starkregen Musterstadt“ mit Einsatzort am Mühlbachweg,
  Abschnitten, Einheiten samt Untereinheiten, Fahrzeugen mit Besatzung, Material, zwei
  Gefahrengebieten, einer Unfallhilfsstelle, einem Bereitstellungsraum, Betroffenen, einem
  Evakuierungsbezirk, einer Betreuungsstelle, Meldungen, einem Befehl, Aufträgen, Erinnerungen,
  Lagebericht und Einsatztagebuch. Dazu kommen drei Nachforderungen, die Verpflegungsstelle
  „Feldküche Gesamtschule“ mit einem abgeschlossenen und einem laufenden Zeitfenster, zwei Tiere,
  zwei Schäden, der „Erkundungstrupp Mühlbach“ ohne Fahrzeug und eine Ablösung mit laufenden
  Schichten. Außerdem die Fahrzeuge, das Personal und das Material, die der Einsatz braucht, eine
  Einheiten-Vorlage und ein Schichtmodell.
- **Stadtfest**: ein Sanitätsdienst „ÜBUNG – Sanitätsdienst Stadtfest Musterstadt“ mit den
  Abschnitten Bühne, Eingang und Festmeile, zwei Streifen, einer Unfallhilfsstelle mit Grundriss,
  einem KTW und rund zwanzig Patientenkontakten über den Abend, jeder mit Anlass und Verbleib. Das
  Lagebild zeigt die Reihe „Sanitätsdienst“, die Ablösung einen laufenden Schichtplan.

Sie eignen sich zum Kennenlernen, für Schulungen und für Vorführungen. Ein System-Admin spielt
jede Lage ein, entfernt sie wieder oder setzt sie auf den Anfangsstand zurück. Auf Wunsch legt der
Import je Lage zwei Übungskonten an, mit denen sich Rechte, Meldungseingang und Erwähnungen zu
zweit üben lassen.

Die Seite „Demo-Daten“ gibt es nur, wenn der Server mit eingeschalteten Demo-Daten gestartet
wurde, und nur für System-Admins.

## Abläufe

### Demo-Daten importieren

1. Oben „Verwaltung“ öffnen und „Demo-Daten“ wählen. Ist keine Lage importiert, zeigt auch die
   Einsatzliste den Hinweis „Demo-Daten nicht importiert“ mit „Zu den Demo-Daten“.
2. Für zwei Übungskonten im Paneel der Lage „Übungskonten anlegen“ anhaken. Ist die Anmeldung mit
   Passwort ausgeschaltet, steht dort statt des Häkchens „Übungskonten brauchen die Anmeldung mit
   Passwort.“
3. Im Paneel der Lage, „Starkregen“ oder „Stadtfest“, „Importieren“ wählen. Die App meldet etwa
   „Demo-Lage Stadtfest importiert“.
4. Mit Übungskonten öffnet sich danach der Dialog „Übungskonten Stadtfest“ mit Rolle,
   Benutzername und Einmalpasswort beider Konten. Die Passwörter notieren und „Schließen“ wählen.
   Danach zeigt die App sie nie wieder.
5. Im Paneel der Lage den Demo-Einsatz wählen, um ihn zu öffnen.

   ![Paneele „Starkregen“ (importiert, mit Verweis auf den Einsatz „ÜBUNG – Starkregen Musterstadt“) und „Stadtfest“ (nicht importiert, mit „Importieren“), beide mit dem Häkchen „Übungskonten anlegen“, darunter „Letzter Vorgang Starkregen“ mit den Zahlen je Art bis zu den Übungskonten](../bilder/demo-daten/stand.png)

### Die Übungslage zurücksetzen

1. Unter „Demo-Daten“ im Paneel der Lage „Neu importieren“ wählen. Mit „Übungskonten anlegen“
   bekommen die Übungskonten der Lage neue Einmalpasswörter. Ohne das Häkchen werden sie
   deaktiviert, und wer mit ihnen angemeldet ist, ist abgemeldet.
2. Die Rückfrage, etwa „Demo-Lage Starkregen neu importieren?“, mit „Ersetzen“ bestätigen.

Der Demo-Einsatz dieser Lage steht danach wieder auf dem Anfangsstand; alles, was in ihm
geändert wurde, ist weg. Die andere Lage bleibt, wie sie ist.

### Demo-Daten entfernen

1. Unter „Demo-Daten“ im Paneel der Lage „Entfernen“ wählen.
2. Die Rückfrage, etwa „Demo-Lage Starkregen entfernen?“, mit „Endgültig entfernen“ bestätigen.

   ![Rückfrage „Demo-Lage Starkregen entfernen?“ mit dem Knopf „Endgültig entfernen“](../bilder/demo-daten/entfernen.png)

Das Paneel „Letzter Vorgang“ der Lage zählt danach je Fahrzeuge, Personal, Material,
Einheiten-Vorlagen, Schichtmodelle und Planungen, was entfernt und was behalten wurde, und bei
Übungskonten, wie viele deaktiviert wurden. Die andere Lage bleibt, wie sie ist.

## Hintergrund

### Was der Import anlegt

- Je Lage genau einen Einsatz der Einsatzart Übung, mit fiktivem Ort und erkennbar erfundenen
  Namen. Der importierende System-Admin trägt darin die Rolle Einsatzverwaltung; außer ihm und den
  Übungskonten ist niemand Mitglied. Als Einsatzleiter der eigenen Führungsstelle steht der
  Zugführer der Übungslage, mit dem Eintrag „Einsatzleitung übernommen“ im Einsatztagebuch.
- Fahrzeuge, Personal und Material, je Lage mit eigenen Kennungen. Gibt es in der Organisation
  schon einen Datensatz im Dienst mit derselben Kennung (Funkrufname, Personalnummer,
  Bestandsnummer), benutzt der Import ihn mit und lässt ihn unverändert. „Letzter Vorgang“ zählt das als „mitbenutzt“.
- Nur beim Starkregen: die Einheiten-Vorlage „Sanitätszug Musterstadt“ mit der Untereinheit
  „Rettungsstaffel“, beide mit Demo-Fahrzeugen und Stammbesetzung. Gibt es schon eine aktive Vorlage mit demselben Namen,
  benutzt der Import sie unverändert mit. Ist der Sanitätszug mitbenutzt, steht eine neu
  angelegte Rettungsstaffel ohne Unterstellung.
- Nur beim Starkregen: die Einheiten-Vorlage „Rettungshundegruppe“ mit den Untereinheiten
  „RH-Trupp Fläche 1“, „RH-Trupp Fläche 2“ und „RH-Trupp Mantrailing“, alle mit der Fachaufgabe
  Rettungshunde und Stammbesetzung, jeder Trupp mit dem Qualifikationssoll seiner Sparte.
- Nur beim Starkregen: das Schichtmodell „12-h-Schicht Hochwasser“ mit Wechsel um 06:00 und
  18:00 und vier Stunden Mindestdauer. Es wird nie die Vorgabe der Organisation, prägt also keinen echten Einsatz; der
  Demo-Einsatz nimmt es als seine Vorgabe für die Ablösung, wenn die Organisation keine eigene
  hat. Gibt es schon ein Schichtmodell mit demselben Namen, benutzt der Import es unverändert mit.
- Nur beim Stadtfest: die Planung „Stadtfest Musterstadt“ für den Samstag nach dem Import, mit
  der Unfallhilfsstelle, beiden Streifen, einer Sanitätswache an der Bühne und dem KTW als Posten,
  dazu zwei Helfer, eine Einteilung, in der ein Mensch doppelt verplant ist, und der Ablauf mit
  Festbeginn, Einlass Bühne, Bühnenprogramm und Feuerwerk. Gibt es schon eine
  Planung mit demselben Namen, die nicht aus dem Import stammt, bleibt sie unverändert und wird
  mitbenutzt.
- Nur beim Starkregen: die Qualifikationen „Rettungshundeführer“ und, darauf verkettet,
  „Rettungshundeführer Fläche“, „… Trümmer“, „… Mantrailing“ und „… Wasser“, dazu die
  Fahrzeug-Status „Suche“ und „Pause“ ohne Funkmeldestatus. Fehlen sie der Organisation, legt der
  Import sie mit Demo-Marke an; gibt es sie schon, benutzt er sie unverändert mit. Ist einer davon
  deaktiviert, bricht der Import mit einer Meldung ab.
- Bei beiden Lagen: der Zeichenbegriff „GW-San“ (Gerätewagen Sanität) für die Schnellwahl der
  Lagekarte. Fehlt das Kürzel der Organisation, legt der Import ihn mit Demo-Marke an; gibt es
  es schon, bleibt der vorhandene Begriff unverändert.
- Bei beiden Lagen: ein Beispiel-Drehbuch für den Trainingsmodus (unten, „Die
  Beispiel-Drehbücher“). Gibt es den Titel schon, bleibt das vorhandene Drehbuch unverändert.
- Benutzerkonten nur mit „Übungskonten anlegen“ (unten). Alle übrigen Kataloge wie Status,
  Einheitstypen und Qualifikationen benutzt der Import nur mit; fehlt ein benötigter Eintrag,
  bricht er mit einer Meldung ab.

Der Import läuft ganz oder gar nicht: scheitert ein Schritt, bleibt alles wie vorher.

### Was im Starkregen läuft

- Nachforderungen: zwei RTW, bei der Leitstelle angefordert und noch offen; eine
  Betreuungsgruppe, zugesagt und in etwa 45 Minuten erwartet; drei Tauchpumpen, eingetroffen und
  noch nicht übernommen.
- Verpflegung: die „Feldküche Gesamtschule“ ist in Betrieb, das „Frühstück“ ist vorbei und voll
  ausgegeben, das „Mittagessen“ läuft seit einer halben Stunde, noch anderthalb Stunden, mit einer
  ersten Ausgabe. Einen Verpflegungsplan gibt es nicht.
- Tiere: eine Katze, aufgenommen, mit einer betroffenen Person als Halter; ein Hund, vermisst.
- Schäden: ein Keller unter Wasser mit aufgeschwommenem Heizöltank im Mühlbachweg, offen,
  verortet und mit Gefahr; eine unterspülte Fahrbahn zwischen Brücke und Wehr, an den Bauhof
  Musterstadt übergeben.
- Der „Erkundungstrupp Mühlbach“ aus zwei Kräften hat kein Fahrzeug; seinen Status setzt die
  Einsatzleitung von Hand.
- Personensuche: im Abschnitt „Personensuche“ sucht die „Rettungshundegruppe“ einen vermissten
  Anwohner. „RH-Trupp Fläche 1“ steht seit etwa 25 Minuten auf „Suche“ und hat einen Auftrag mit
  Ort am Mühlbach, „RH-Trupp Fläche 2“ ist in „Pause“, der Mantrailer meldet das Ende seiner Spur.
  Die Hunde zählen nicht in die Stärke; die Sparte steht im Namen des Trupps und an der
  Qualifikation seines Hundeführers.
- Ablösung: vor etwa einer Stunde hat der Erkundungstrupp den Logistiktrupp abgelöst und die
  Übernahme zurückgemeldet; zwei Schichten laufen. Die Schicht der Rettungsstaffel wird in etwa
  anderthalb Stunden fällig, als Ablöser ist die nachgeforderte, noch nicht eingetroffene
  „Sanitätsgruppe 2“ geplant; die andere Schicht wird erst in einigen Stunden fällig.
- „Wetter & Pegel“ zeigt das Wetter am Einsatzort, live wie im Betrieb.

### Was im Stadtfest läuft

- Die Patientenkontakte mit Anlass und versorgender Einheit. Die meisten sind entlassen, einer
  gegen Rat (Behandlung abgelehnt), einer an die Polizei; einer fährt im eigenen KTW, einer mit
  einem Rettungsmittel der Leitstelle samt Einsatznummer. Drei liegen zum Abend noch auf Plätzen
  der Unfallhilfsstelle, einer ist bei einer Streife in Versorgung.
- Ein Schichtplan mit je zwei Blöcken für „Streife 1“ und „Streife 2“: der erste läuft beim
  Import schon, der zweite schließt an. Jede Besatzung bleibt auf ihrer Streife; der Plan meldet
  keinen Befund. Weil der Einsatz einen Schichtplan hat, öffnet die Ablösung auf „Schichtplan“.
  Laufende Schichten in der Ablösung gibt es nicht.
- „Streife 1“ hat keinen Funkmeldestatus aus einem Fahrzeug, sondern einen Status von Hand.

### Die Beispiel-Drehbücher

Jede Lage bringt ein Drehbuch für den Trainingsmodus mit (siehe [Übungsregie](uebungsregie.md)).
Die Regie spielt darin Stellen und Anrufer, die Übenden führen die Einsatzleitung. Der Demo-Einsatz
hat die Einsatzart „Übung“; die Stellen der Lage tragen die Namen, die das Drehbuch unter
„Vorschlag“ nennt, und sind beim Vorbereiten vorgewählt.

- **Starkregen** („Starkregen Musterstadt – Abend der Pegelspitze“, etwa 75 Minuten): Rollen
  „Sanitätszug“, „Rettungsstaffel“ und „Betreuungsgruppe“ (je eine Einheit der Lage) und
  „Leitstelle“; 13 Einlagen bis T+1:12:00 über Telefon, Funk, Fax, Melder und digital, von
  Warnstufe 3 am Mühlbach bis zur Bitte um eine Lagemeldung.
- **Stadtfest** („Sanitätsdienst Stadtfest – Nachmittag auf der Festmeile“, etwa 60 Minuten):
  Rollen „UHS Festplatz“, „Streife 1“, „Streife 2“ und „Leitstelle“; 12 Einlagen bis T+58:00 über
  Telefon, Funk und Melder, darunter ein vermisstes Kind.

Das Drehbuch gehört zu den Demo-Stammdaten der Lage: „Entfernen“ und „Neu importieren“ löschen es
mit, ein schon vorher vorhandenes Drehbuch gleichen Titels nicht. Eine vorbereitete Übung behält
ihre Abschrift.

### Zeiten und Hinweise

Alle Zeiten hängen am Zeitpunkt des Imports: der Einsatz läuft seit einigen Stunden, der
jüngste Eintrag ist wenige Minuten alt. Fristen und Enden dürfen in der Zukunft liegen, etwa
die fällige Schicht oder das laufende Zeitfenster. Direkt nach dem Import entsteht keine
Benachrichtigung, und in den ersten 30 Minuten keine der Stufe Alarm. Hinweise wie eine
Vorwarnung oder eine überfällige Rückmeldung können danach kommen; die Übung soll sie erleben.

### Was bewusst fehlt

- **Pegel:** der Messwert käme immer live von einer echten Station, Musterstadt hat keine, und
  einen Leitpegel festzulegen ist selbst Übungsstoff.
- **Chat:** Ungelesenes zählt je Person; mit den Übungskonten lässt er sich zu zweit erleben.
- **Dokumente:** sie entstehen nur durch Hochladen, und das ist der Übungsstoff.
- **Informationstelefon:** einen Anruf aufzunehmen ist der Übungsstoff.

### Übungskonten

- Je Lage zwei Konten, „Übung Führung“ und „Übung Mitarbeit“, etwa „Übung Führung (Starkregen)“.
  Beide sind Mitglieder des Demo-Einsatzes: „Übung Führung“ als Führungspersonal mit der
  Führungsfunktion S2, „Übung Mitarbeit“ mit der Rolle Mitarbeit. Eine Rolle in der Organisation
  oder im System haben sie nicht, und mit Personal sind sie nicht verknüpft.
- Der Benutzername nennt Konto, Lage und Organisation und ist auf der ganzen Instanz eindeutig.
  Trägt schon ein Konto, das nicht aus dem Import stammt, denselben Namen, bricht der Import mit
  der Meldung „Benutzername „…“ ist vergeben und gehört nicht zur Übungslage“ ab.
- Jedes Konto bekommt ein Einmalpasswort; beim ersten Anmelden verlangt die App ein neues, wie
  beim Einmalpasswort aus der Benutzerverwaltung. Das Passwort steht nur im Dialog nach dem
  Import, nie im „Letzten Vorgang“ und nie im Protokoll der Administration.
- **Entfernen** deaktiviert die Übungskonten der Lage und beendet ihre Anmeldungen; gelöscht
  werden sie nicht, weil Zugangsprotokoll und Protokoll der Administration auf sie verweisen.
  Ein späterer Import mit „Übungskonten anlegen“ nimmt sie wieder, mit neuen Einmalpasswörtern,
  ohne die Passkeys der vorigen Übenden, und beendet deren Anmeldungen. Das gilt auch, wenn ein
  Admin ein Übungskonto zwischendurch von Hand wieder aktiviert hat.
- Übungskonten tragen die Marke „Demo“ auch in der Benutzerverwaltung. An gekoppelte Instanzen,
  etwa ein ELW, werden sie nicht verteilt.

### Marke „Demo“

Was der Import angelegt hat, trägt die Marke „Demo“, in den Stammdaten und in den Tabellen des
Einsatzes. So bleibt erkennbar, was zur Übungslage gehört.

Ein Demo-Einsatz bleibt auf dieser Instanz: abgeschlossen wandert er nach der Nachbereitung nicht
ins Archiv, und an eine gekoppelte Instanz wird er nicht gespiegelt.

### Was „Entfernen“ und „Neu importieren“ löschen

- **Entfernen** löscht den Demo-Einsatz der gewählten Lage mit allem, was an ihm hängt, unwiderruflich, und danach
  ihre Demo-Stammdaten. Die Übungskonten der Lage werden nur deaktiviert (oben). Die andere Lage bleibt unberührt. Ein Demo-Datensatz, den inzwischen etwas anderes nutzt, etwa ein
  echter Einsatz, bleibt stehen und verliert seine Marke („behalten“). Mitbenutzte Datensätze
  rührt das Entfernen nicht an.
- Demo-Vorlagen fallen vor den Demo-Fahrzeugen und dem Demo-Personal. Eine Demo-Vorlage, unter
  der eine eigene Vorlage steht oder die unter einer eigenen Vorlage steht, bleibt als
  „behalten“ stehen, mit ihren Fahrzeugen und ihrer Stammbesetzung.
- **Neu importieren** entfernt und importiert in einem Zug. Scheitert der Import, bleibt der
  bisherige Demo-Stand erhalten.
- Die Planung „Stadtfest Musterstadt“ fällt mit der Lage Stadtfest, auch wenn sie schon
  übernommen ist. „Neu importieren“ legt sie wieder frisch und nicht übernommen an; so lässt sich
  die Übernahme erneut üben (Kapitel [Vorplanung](vorplanung.md)).
- Die Adresse eines entfernten Demo-Einsatzes führt nie zu einem anderen Einsatz: seine
  interne Kennung vergibt das System nicht wieder.

Echte Einsätze und Stammdaten ohne Marke berühren beide Vorgänge nicht.

### Einschalten

Die Demo-Daten schaltet der Betreiber des Servers frei, mit dem Startschalter `--demo-daten` oder
der Umgebungsvariable `LIFELINE_DEMO_DATEN=true`. Ohne Freischaltung fehlt die Seite ganz.
