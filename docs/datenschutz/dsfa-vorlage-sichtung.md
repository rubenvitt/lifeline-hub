# Vorlage: Datenschutz-Folgenabschätzung (DSFA) zur Sichtung mit der Helfer-App

Stand: 08.12.2026. Vorlage für die Sichtung in der App „Lifeline Helfer“: Ersteintreffende
sichten Patienten am Handy, auch ohne Server und ohne Einsatz, und senden die Sichtungen später an
einen Einsatz in Lifeline Hub (Zunder LLH-2443 bis LLH-2448). Herleitung und Regeln:
[ADR-0156](../architektur/entscheidungen/ADR-0156-ein-helfergeraet-sendet-sichtungen-an-einen-einsatz-seiner-organisation.md),
`ios/Helfer/AGENTS.md` und `android/helfer/AGENTS.md` (Abschnitte „Sichtung am Handy“ und
„Sichtung an den Hub senden“), Betrieb: `docs/betrieb/helfer-app.md`, Abschnitt „Sichtung am
Handy“. Für die Helfenden selbst (Anmeldung, Profil, Helfergerät, Ortung) gilt die Vorlage
[dsfa-vorlage-ortung.md](dsfa-vorlage-ortung.md); diese hier ergänzt sie um die Patienten.

Die Vorlage beschreibt, was Lifeline Hub tut. **Ob eine DSFA nötig ist und wie sie ausfällt,
entscheidet die verantwortliche Organisation** mit ihrer oder ihrem Datenschutzbeauftragten.
Bitte alle Felder in `<…>` ausfüllen und das Ergebnis bei der Organisation aufbewahren; es ist
keine Rechtsberatung.

## 1. Verantwortliche Stelle

| Feld | Eintrag |
| --- | --- |
| Verantwortliche Organisation | `<Name, Anschrift>` |
| Datenschutzbeauftragte | `<Name, Kontakt>` |
| Betreiber des Servers | `<Organisation selbst oder Dienstleister; bei Dienstleister: Auftragsverarbeitungsvertrag>` |
| Handys | `<eigene Handys der Helfenden, Handys der Organisation oder beides>` |
| Stand und Bearbeiter | `<Datum, Name>` |

## 2. Zweck

Sichtung bei einer Lage mit vielen Verletzten: Wer zuerst eintrifft, hält je Patient die Nummer
der Patientenanhängetasche, die Sichtungskategorie und die Uhrzeit fest, sieht die Zähler je
Kategorie für die Rückmeldung an die Leitstelle und übergibt die Liste an die Einsatzleitung, als
PDF oder durch Senden an den Einsatz in Lifeline Hub. Dort wird jeder Patient eine betroffene
Person mit Registriernummer.

Nicht der Zweck: Dokumentation der Behandlung, Personalien, Auswertung über die Helfenden. Die App
fragt keine Namen, kein Alter und keine Befunde ab.

## 3. Rechtsgrundlage

Sichtungskategorie und Notiz sind Gesundheitsdaten (Art. 9 Abs. 1 DSGVO). Die Grundlage wählt und
belegt die Organisation:

- **Patienten:** `<von der Organisation zu prüfen und einzutragen: etwa Art. 9 Abs. 2 lit. c DSGVO
  (lebenswichtige Interessen, wenn die Person nicht einwilligen kann), Art. 9 Abs. 2 lit. h bzw.
  lit. i DSGVO mit dem Rettungsdienst- oder Katastrophenschutzrecht des Landes, ergänzend
  § 22 BDSG oder Landesdatenschutzrecht>`. Eine Einwilligung der Patienten holt die App nicht ein.
- **Helfende** („gesichtet von“, Name aus dem Profil): wie in der Vorlage zur Ortung, Abschnitt 3
  (`<Einwilligung, Mitgliedschaft oder Betriebsvereinbarung>`). Am geteilten Gerät bleibt das Feld
  leer.
- **Private Handys:** `<Regelung der Organisation zur Nutzung privater Geräte, etwa Hinweis oder
  Vereinbarung mit den Helfenden>`.

## 4. Verarbeitete Daten

| Datum | Wo | Bemerkung |
| --- | --- | --- |
| PAT-Nummer der Tasche oder vorläufige Nummer (`S7-001`) | Handy, nach dem Senden Hub | Schlüssel zwischen Tasche, Handy und Hub |
| Sichtungskategorie (SK I bis SK IV, tot, unverletzt, „Betroffen, nicht gesichtet“) mit Uhrzeit, auch Nachsichtungen | Handy, Hub | Gesundheitsdaten |
| Notiz (höchstens 200 Zeichen, freier Text) | Handy, Hub | soll keine Namen tragen; die App kann das nicht prüfen |
| Fundort (Breite, Länge) | Handy, Hub | eine Messung beim ersten Erfassen, nur mit Standortfreigabe |
| „gesichtet von“ (Name aus dem Profil) | Handy, Hub (`herkunft_name`) | Daten der Helfenden |
| Registriernummer und Ergebnis des Abgleichs | Handy | vom Hub vergeben, nach dem Senden |
| Stand im Hub: aktuelle Kategorie mit Uhrzeit, Storno, Verbleib (vor Ort, abtransportiert, abgemeldet, vermisst) | Handy | nur zu Patienten, die dieses Handy gesendet hat; abgeholt, solange verbunden und die App offen ist; Gesundheitsdaten |
| Name des Einsatzes, an den gesendet wird | Handy | Stichwort |
| PDF mit Zählern und Liste (Nummer, Kategorie, Uhrzeit) | Handy, dann die gewählte App | nur beim Teilen |

Keine Namen, Geburtsdaten, Anschriften, Befunde oder Fotos von Patienten. Im Hub steht der Patient
danach wie jede betroffene Person; was die Einsatzleitung dort ergänzt (Personalien, Verbleib),
gehört zur Verarbeitung im Hub, nicht zu dieser Vorlage (`<Verweis auf die Dokumentation der
Organisation zu Betroffenen im Hub>`).

## 5. Speicherdauer und Löschung

- **Auf dem Handy:** bis „Sichtung beenden“ oder bis 72 Stunden nach der letzten Änderung; dann
  löscht die App Datei und Schlüssel. Solange die Sichtung mit einem Einsatz verbunden oder dort
  vorgemerkt ist und noch Patienten offen sind, löscht die Frist nicht, damit nichts verloren geht,
  bevor der Hub es hat.
- **PDF:** nur, solange das Teilen-Menü es braucht (iOS im temporären Ordner, Android im Cache bis
  zum nächsten Teilen oder Start). Kopien in der gewählten App: `<Regel der Organisation, etwa
  nur an die Einsatzleitung, danach löschen>`.
- **Im Hub:** als Teil des Einsatzes, mit dessen Aufbewahrung (Kapitel „Aufbewahrung“ der
  Anwenderdoku); die Schwärzung des Einsatzes erfasst auch „gesichtet von“
  (`crates/lifeline-fachmodule/src/einsatz/schwaerzung_registry.rs`, `herkunft_name`).
- **Einsatztagebuch:** ein Eintrag je Sendung mit Zahlen, Registriernummern und, bei mehrfach
  vorkommender Nummer, der PAT-Nummer; keine Kategorie je Person, keine Notiz.

## 6. Empfänger

- Niemand, solange nicht gesendet oder geteilt wird: Die Sichtung liegt nur auf dem Handy.
- **Abholen** (umgekehrte Richtung): Das Handy bekommt vom Hub den Stand nur der Patienten, die es
  selbst gesendet hat, erkannt an seinen eigenen Kennungen; keine Namen, keine Notizen anderer,
  kein Transportziel. Der Stand liegt in derselben verschlüsselten Ablage und wird mit ihr
  gelöscht. Führt ein gekoppeltes ELW den Einsatz, liest der Hub den Stand aus seinem Spiegel des
  Einsatzes; dafür geht keine Anfrage und kein Datum zusätzlich an das ELW.
- **Senden:** an einen laufenden Einsatz der eigenen Organisation mit Modul „Personen“, den der
  Server des Handys selbst führt. Dort lesen die Personen alle, die das Modul „Betroffene“ des
  Einsatzes lesen dürfen (`<Rollen der Organisation eintragen>`); den Hinweis „Sichtung I“ bekommen
  dieselben, nur mit Registriernummer.
- **Teilen als PDF:** an die App, die die sichtende Person im Teilen-Menü wählt (Mail, Messenger,
  Drucker). Das liegt außerhalb der Software: `<erlaubte Wege der Organisation>`.
- Auftragsverarbeiter: `<falls der Server bei einem Dienstleister läuft>`. Die Software selbst gibt
  nichts an Dritte; die App sendet nur an den Server der eigenen Organisation.

## 7. Notwendigkeit und Verhältnismäßigkeit

`<Von der Organisation zu begründen: Warum reicht die Sichtung auf Papier bzw. an der Tasche
nicht?>` Was die Software dazu beiträgt:

- **Datensparsam:** nur Nummer, Kategorie, Uhrzeit, Fundort und Notiz; keine Namen.
- **Nur auf dem Handy,** bis jemand sendet oder teilt; kein Server, kein Konto nötig.
- **Kurz:** Löschen nach 72 Stunden ohne Änderung, sofort mit „Sichtung beenden“.
- **Fundort** nur mit Standortfreigabe, eine Messung je Patient, keine Ortung im Hintergrund.
- **Senden** nur an Einsätze der eigenen Organisation, nur mit freigeschaltetem Handy oder
  bestätigter Anmeldung.

## 8. Risiken und Maßnahmen

| Risiko | Maßnahme |
| --- | --- |
| Handy geht verloren oder wird gestohlen | Datei mit AES-GCM verschlüsselt, Schlüssel nur bei entsperrtem Gerät lesbar und nur auf diesem Gerät (iOS Schlüsselbund, Android Keystore); Löschen nach 72 Stunden; `<Bildschirmsperre als Pflicht der Organisation>` |
| Daten in der Gerätesicherung (iCloud, Google) | Datei und Schlüssel sind von der Sicherung ausgenommen |
| Einblick über den App-Umschalter | iOS und Android ab 13 zeigen dort kein Bild der App; Bildschirmfotos bleiben erlaubt |
| Namen oder Befunde in der Notiz | höchstens 200 Zeichen; die Anwenderdoku sagt „keine Namen“; `<Einweisung der Helfenden>` |
| PDF verlässt die App über das Teilen-Menü | nur Nummern, Kategorien und Uhrzeiten; die Datei liegt nur kurz in der App; `<Regel für erlaubte Wege>` |
| Patient wird im Hub der falschen Person zugeordnet | Abgleich nur bei genau einem anwesenden Treffer; mehrere Treffer legen neu an und stehen im Einsatztagebuch, die Einsatzleitung ordnet zu; vorläufige Nummern werden nie zusammengelegt |
| Falsche Uhr am Handy | der Hub rechnet die Zeiten über den Unterschied beim Senden um |
| Doppelte Personen durch wiederholtes Senden | der Hub erkennt Patienten und Sichtungen an ihrer Kennung und legt nichts doppelt an |
| Senden an einen fremden oder falschen Einsatz | nur Einsätze der eigenen Organisation; Rückfrage „An … senden?“ mit dem Stichwort |
| Sichtung ist am Handy nicht mehr lesbar (Schlüsselfehler) | die App überschreibt sie nicht; nur „Sichtung beenden“ löscht sie |
| `<weitere Risiken der Organisation>` | `<Maßnahme>` |

## 9. Betroffenenrechte

Auskunft, Berichtigung, Löschung und Widerspruch: Ansprechpartner `<Stelle>`. Auf dem Handy sind
Patienten nur über die Nummer der Tasche zu finden; nach „Sichtung beenden“ oder der Frist ist
dort nichts mehr. Im Hub gelten die Rechte wie für jede betroffene Person des Einsatzes. Die
Information der Patienten erfolgt `<Weg der Organisation, etwa nachträglich über die
Einsatzdokumentation>`; die der Helfenden über `<Datenschutzhinweis der Organisation>`.

## 10. Ergebnis

| Feld | Eintrag |
| --- | --- |
| Restrisiko | `<gering / mittel / hoch>` |
| Beteiligung der Datenschutzbeauftragten | `<Datum, Votum>` |
| Wiedervorlage | `<Datum, spätestens bei Änderung von Zweck, Daten oder Empfängern>` |
