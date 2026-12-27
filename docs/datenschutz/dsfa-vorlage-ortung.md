# Vorlage: Datenschutz-Folgenabschätzung (DSFA) zur Ortung im Einsatz

Stand: 17.12.2026. Gemeinsame Vorlage für die Ortung in Lifeline Hub: Positionen von Einheiten
und Fahrzeugen über die Helfer-App und, wenn die Organisation es freigibt, von Personen. Dazu die
Selbstanmeldung mit dem eigenen Handy (Profil, Helfergerät, Vermittlung über den Hub; LLH-2391 bis
LLH-2396), auch wenn dabei nicht geortet wird. Die
Vorlage aus LLH-2091 gab es beim Anlegen noch nicht; diese Datei ist deshalb die gemeinsame, und
eine spätere Vorlage dort bezieht sich auf sie. Herleitung:
`docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`, Abschnitt „Datenschutz“, und
`docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, Abschnitt
„Datenschutz“
([ADR-0153](../architektur/entscheidungen/ADR-0153-ein-freigeschaltetes-helfergeraet-sieht-die-laufenden-einsaetze-seiner-organisation-und-meldet-sich-an-seiner-heimat-an.md));
Regeln der App: [ADR-0101](../architektur/entscheidungen/ADR-0101-die-helfer-app-ist-eine-eigene-native-app-und-ortet-im-hintergrund-nur-fuer-eine-aktive-helfer-kopplung.md).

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
| Stand und Bearbeiter | `<Datum, Name>` |

## 2. Zweck

Lageführung im Einsatz: Die Einsatzleitung sieht auf der Lagekarte, wo Einheiten, Fahrzeuge und
(sofern freigegeben) einzelne Kräfte stehen, wie aktuell die Angabe ist und woher sie stammt.
Nicht der Zweck: Leistungs- oder Verhaltenskontrolle, Arbeitszeiterfassung, Auswertung nach dem
Einsatz. Die Software hält dafür keinen Verlauf vor.

Selbstanmeldung: Aufnahme der Helfenden in den Einsatz (als Kraft mit Stärke und Funktion) und
ihre Erreichbarkeit für die Einsatzleitung, etwa per Telefon, wenn die App nicht erreichbar ist.
Das Helfergerät dient nur dazu, dass die Organisation weiß, wessen Handy sich anmelden darf.

## 3. Rechtsgrundlage

Je nach Beschäftigungsverhältnis, von der Organisation zu wählen und zu belegen:

- **Ehrenamt:** Einwilligung der Helfenden (Art. 6 Abs. 1 lit. a DSGVO). Die App holt sie je
  Anmeldung ein, im Blatt „Ich bin dabei“ wie auf der Seite „Mit wem bist du unterwegs?“: Über
  „Anmelden“ steht „Mit dem Anmelden gehen Name, Qualifikationen und Telefon an die
  Einsatzleitung dieses Einsatzes.“, mit „Mich orten lassen“ dazu, dass die Position an die
  Einsatzleitung geht, auch bei gesperrtem Bildschirm, bis zum Ende, und dass nur die letzte
  gespeichert wird. Erst „Anmelden“ löst die Einwilligung ein. Ortung ist ein eigenes Häkchen
  („Mich orten lassen“), Personenortung ein weiteres („… auch als Person“); ohne Häkchen wird
  nicht geortet. Eine Einwilligung lässt sich jederzeit durch „Pausieren“ (Ortung) oder „Ich bin
  raus“ (Anmeldung und Ortung) widerrufen.
- **Antrag des Helfergeräts:** Wer den Org-QR scannt, sendet Name und Gerätename an den Server
  der eigenen Organisation, damit ein Admin das Handy freischalten kann. Das Profil selbst
  bleibt bis zur Anmeldung auf dem Handy. `<Grundlage von der Organisation zu wählen, etwa
  Einwilligung mit dem Antrag oder die Mitgliedschaft>`
- **Hauptamt:** Betriebsvereinbarung bzw. Dienstvereinbarung `<Bezeichnung, Datum>`; ergänzend
  `<§ 26 BDSG oder Landesrecht>`.
- **Weitere Grundlagen** (etwa öffentliche Aufgabe im Katastrophenschutz): `<von der
  Organisation zu prüfen>`.

Die Organisation bestätigt beim Einschalten von „Ortung im Einsatz“ in den Einsatz-Vorgaben der
Verwaltung, dass diese Grundlage vorliegt; der Server hält fest, wer es wann bestätigt hat. Die
Selbstanmeldung ohne Ortung braucht diesen Schalter nicht; sie schaltet die Einsatzverwaltung je
Einsatz mit „Selbstanmeldung aus der App“.

## 4. Verarbeitete Daten

| Datum | Wann | Bemerkung |
| --- | --- | --- |
| Letzte Position (Breite, Länge, Genauigkeit) mit Zeitpunkt | solange die Kopplung besteht und nicht pausiert ist | nur die letzte, kein Verlauf |
| Name der Helfenden | bei der Anmeldung | aus dem Profil auf dem Handy bzw. bei einem geteilten Gerät je Anmeldung eingegeben |
| Qualifikationen und Telefon (freiwillig) | bei der Anmeldung | aus dem Profil; das Telefon sieht nur die Einsatzverwaltung |
| Wunsch „Mich orten lassen“ und „… auch als Person“ | bei der Anmeldung | die Einsatzverwaltung sieht „möchte geortet werden“ |
| Kraft des Einsatzes (Name, Stärke, Funktion) | beim Bestätigen mit „Als Kraft aufnehmen“ | in der Kräfteübersicht, wie jede Kraft |
| Helfergerät: Name beim Antrag, Gerätename (Hersteller und Modell), geteilt ja/nein, Zeitpunkte (beantragt, geschaltet, zuletzt gesehen) | mit dem Antrag über den Org-QR | an der Installation, die die Heimat ist; nicht gespiegelt |
| Zielzuordnung (Einheit oder Fahrzeug) | bei der Anmeldung, von der Einsatzverwaltung bestätigt | |
| Zuordnung zu einer Person des Einsatzes | nur mit Freigabe „Auch Personen orten“ und Bestätigung der Einsatzverwaltung | |
| Quelle der Position („Helfer-App“) | mit jeder Position | für die Anzeige auf der Lagekarte |
| Aufträge an Einheit, Fahrzeug oder Person (Text, Ort, Frist) und ihre Quittung | im laufenden Einsatz, nur bestätigte Kopplungen (ADR-0111) | kann Personendaten Dritter tragen, etwa Angaben zu Verletzten |
| Push-Anmeldung der iOS-App (Gerätetoken, Schlüssel) | solange die Kopplung besteht | mit der Kopplung gelöscht, nicht in Sicherungen |

Keine Bewegungsprofile, keine Geschwindigkeits- oder Routendaten, keine Weitergabe an Dritte. Die
App sendet nur an ihre Heimat und an den Server ihrer Kopplung, beides der Server der eigenen
Organisation (`ios/Helfer/AGENTS.md`, `android/helfer/AGENTS.md`). Auf dem Gerät liegt die letzte
Position nur im Speicher, nie in einer Datei. Auf dem Handy liegen außerdem die Heimat (Adresse
des Servers), der Geräteschlüssel (verschlüsselt bzw. im Schlüsselbund) und, bei „Mein Handy“,
das Profil; nichts davon in der Gerätesicherung.

## 5. Speicherdauer und Löschung

- **Personenposition:** bis zum Ende der Kopplung; beim Pausieren, Abmelden, Entfernen durch die
  Einsatzverwaltung, Ablauf der Kopplung (höchstens 72 Stunden nach der Bestätigung, spätestens mit dem
  Einsatzende) und bei „Alle Helfer abmelden“ löscht der Server sie. Ebenso beim Abschalten von
  „Auch Personen orten“ oder „Ortung im Einsatz“; ein Spiegel (etwa ein ELW), der die
  Einstellungen vom Hub übernimmt, löscht sie mit dem nächsten Abgleich.
- **Position an Einheit oder Fahrzeug:** bleibt als Lagestand erhalten, bis der Einsatz gelöscht
  wird (Aufbewahrung nach dem Kapitel Aufbewahrung der Anwenderdoku). Eine Handposition der
  Leitung ersetzt sie.
- **Telefon der Helfer-Kopplung:** nur solange die Kopplung läuft. Mit ihrem Ende löscht der
  Server es (Entfernen, Abmelden, Ablehnen, Ablauf, Einsatzabschluss, Führungswechsel); danach
  zeigt auch die Liste „Helfer“ keins mehr (LLH-2453).
- **Helfer-Kopplung** (Name, Qualifikationen, Ziel, Zeiten) und die aufgenommene Kraft: als Teil
  des Einsatzes, mit dessen Aufbewahrung; die Schwärzung oder Löschung des Einsatzes erfasst sie
  (`crates/lifeline-fachmodule/src/einsatz/schwaerzung_registry.rs`, `geraet_kopplung`).
- **Löschersuchen einer Person:** Es erfasst die Helfer-Kopplung über die Kraft, die die
  Einsatzverwaltung ihr zugeordnet hat (`crates/lifeline-fachmodule/src/einsatz/schwaerzung_person.rs`). Eine Kopplung
  **ohne zugeordnete Kraft** (nie bestätigt, abgelehnt oder bestätigt ohne Kraft) ist kein Ziel
  eines Löschersuchens: Im Einsatz gibt es dann keine Person, die man auswählen könnte. Ihr
  Telefon fällt mit dem Ende der Kopplung, Name und Qualifikationen mit der Schwärzung des
  Einsatzes. Ebenso bleibt eine Kopplung, deren Kraft die Einsatzverwaltung später gegen eine
  andere getauscht hat, bei der zuletzt zugeordneten. Bewusst so entschieden (LLH-2453): Die
  Daten sind nach dem Ende auf Name und Qualifikationen beschränkt und fallen mit der
  Aufbewahrungsfrist des Einsatzes; ein eigenes Ziel im Löschersuchen stünde dazu in keinem
  Verhältnis. `<Falls die Organisation früher löschen muss: Schwärzung des Einsatzes>`
- **Helfergerät:** bis ein Admin es entfernt, spätestens 12 Monate nach dem letzten Kontakt (Anfrage
  der App, Verbindung für den Helfer-Alarm, Freischaltung oder Antrag); eine laufende Anmeldung
  schiebt das auf. Ein abgelehnter Antrag wird sofort gelöscht. Das automatische Löschen steht im
  Zugangsprotokoll als „Helfergerät entfernt“, nur mit der Kennung des Geräts.
- **Vermittlung über den Hub:** Meldungen an das ELW (etwa die Anmeldung mit dem Profil) liegen im
  Ausgang des Hubs, bis das ELW sie quittiert, unzugestellt höchstens 24 Stunden (außer „Ich bin
  raus“ und Abmeldung, die bis zur Quittung bleiben). Positionen hält der Hub nur im Speicher,
  höchstens 2 Minuten. Die vermittelte Kopplung am Hub gehört zu dessen Spiegel des Einsatzes.
  Die Akte führt das ELW; am Hub erreicht eine Schwärzung den Spiegel nicht. Deshalb löscht der
  Hub mit dem Ende der vermittelten Kopplung ihr ganzes Profil (Name, Qualifikationen, Telefon),
  spätestens nach 30 Sekunden (LLH-2453).
- **Auf dem Handy:** Profil, Heimat und Geräteschlüssel bleiben nach „Ich bin raus“; das Profil
  löscht „Gerätenutzung“ → „Geteiltes Gerät“, alles zusammen das Löschen der App.
- Eintrag im Einsatztagebuch: Anmelden, Bestätigen und Beenden einer Kopplung stehen als
  Systemeinträge ohne Position.

## 6. Empfänger

- Die Einsatzverwaltung des Einsatzes (Liste „Helfer“, Lagekarte, Liste „Geortet“).
- Wer die Lagekarte des Einsatzes lesen darf, sieht die Position von Einheit oder Fahrzeug mit
  Quelle und Alter, nach den Rechten des Einsatzes (`<Rollen der Organisation eintragen>`).
- Das Live-Ereignis „helfer“ geht nur an die Einsatzverwaltung; ebenso Telefon und Qualifikationen
  der Helfenden.
- Helfergeräte (Name beim Antrag, Gerätename) sehen nur System-Admins der Organisation unter
  „Helfergeräte“.
- **Vermittlung:** Führt ein ELW den Einsatz und ist das Handy am Hub zu Hause, geht die Anmeldung
  über den Hub an das ELW. Der Hub ist dabei Übermittler; beide sind Installationen der
  Organisation (`<bei getrennten Betreibern: Verhältnis der Betreiber eintragen>`).
- Auftragsverarbeiter: `<falls der Server bei einem Dienstleister läuft>`. Kein Dritter der
  Software selbst; die Positionen verlassen den Server der Organisation nicht.

## 7. Notwendigkeit und Verhältnismäßigkeit

`<Von der Organisation zu begründen: Warum reicht die manuelle Positionsmeldung per Funk nicht?>`
Mildere Mittel, die die Software bietet:

- Ortung ist **aus**, solange die Organisation sie nicht einschaltet; Personenortung ist ein
  zweiter, eigener Schalter.
- Ortung nur **je Kopplung** und nur mit Einwilligung der Person; sichtbar durch die
  Standortanzeige und Live-Aktivität (iOS) bzw. die Benachrichtigung des Dienstes (Android).
- **Nur „When in Use“** (iOS) bzw. Vordergrund-Dienst (Android), nie „Immer“ (ADR-0101).
- **Pausieren** jederzeit; die Personenposition wird dabei gelöscht.
- Takt: höchstens alle 30 Sekunden und nur bei Bewegung über 25 m, sonst ein Lebenszeichen alle
  5 Minuten; gepuffert wird höchstens die letzte Position bis zu 10 Minuten.
- Befristung: Kopplung bis Einsatzende, höchstens 72 Stunden.

## 8. Risiken und Maßnahmen

| Risiko | Maßnahme |
| --- | --- |
| Bewegungsprofil entsteht | kein Verlauf auf Server und Gerät, nur die letzte Position |
| Ortung ohne Wissen der Person | sichtbare Anzeige durch das System, Einwilligungssatz vor dem Anmelden |
| Ortung nach dem Einsatz | Kopplung endet mit dem Einsatz oder nach 72 Stunden; die Einsatzverwaltung kann alle abmelden |
| Zugriff Unbefugter | Positionen nur über die Rechte des Einsatzes; Live-Ereignis nur an die Einsatzverwaltung; Einladung per Code mit Drosselung; Helfergerät erst nach Freischaltung durch einen Admin, Geräteschlüssel nur für Liste und Anmeldung |
| Org-QR gerät in falsche Hände | ein Antrag allein öffnet nichts; ein Admin schaltet frei; „Ersetzen …“ oder „Widerrufen …“ macht den Code ungültig |
| Telefon und Qualifikationen werden weiter genutzt als nötig | nur die Einsatzverwaltung sieht sie; das Telefon fällt mit dem Ende der Kopplung, am Hub das ganze Profil der vermittelten; Schwärzung des Einsatzes bzw. der zugeordneten Kraft erfasst den Rest |
| Gerät geht verloren | die Einsatzverwaltung entfernt die Kopplung; die Sitzung endet sofort; ein Admin sperrt oder entfernt das Helfergerät |
| Auftragstext auf dem Sperrbildschirm eines Privatgeräts | Android zeigt dort nur „Neuer Auftrag“; unter iOS gilt die Einstellung „Vorschauen“ des Geräts; Aufträge liegen nicht in Dateien |
| Auftrag über Apple-Push | Inhalt Ende-zu-Ende verschlüsselt, Relais und Apple sehen nur Token und Chiffrat |
| Druck zur Teilnahme (Beschäftigte) | Betriebsvereinbarung; Freiwilligkeit der Personenortung als eigenes Häkchen |
| `<weitere Risiken der Organisation>` | `<Maßnahme>` |

## 9. Betroffenenrechte

Auskunft, Berichtigung, Löschung und Widerspruch: Ansprechpartner `<Stelle>`. Die Löschung der
Personenposition geschieht sofort durch „Ich bin raus“ oder „Pausieren“; ein Verlauf zur Auskunft
liegt nicht vor. Das Profil ändern die Helfenden selbst unter „Profil“; die geänderten Angaben
gehen mit der nächsten Anmeldung. Die Information der Helfenden erfolgt im Blatt „Ich bin dabei“
bzw. auf der Seite „Mit wem bist du unterwegs?“, beim Profil und über
`<Datenschutzhinweis der Organisation>`.

## 10. Ergebnis

| Feld | Eintrag |
| --- | --- |
| Restrisiko | `<gering / mittel / hoch>` |
| Beteiligung der Datenschutzbeauftragten | `<Datum, Votum>` |
| Beteiligung des Personalrats bzw. Betriebsrats | `<Datum, Votum>` |
| Wiedervorlage | `<Datum, spätestens bei Änderung von Zweck, Daten oder Empfängern>` |
