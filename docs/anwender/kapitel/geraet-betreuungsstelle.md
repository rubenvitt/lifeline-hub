---
titel: Betreuungsstelle am Gerät
gruppen: [geraete]
reihenfolge: 730
quellen: [frontend/src/betreuung/registrierung/, frontend/src/geraet/GeraetBetroffenePage.tsx, frontend/src/geraet/GeraetBetreuungsstellePage.tsx, frontend/src/geraet/GeraetMeldungen.tsx, frontend/src/geraet/GeraeteLayout.tsx, frontend/src/geraet/geraetSicht.ts, frontend/src/pages/personen/AufnahmePage.tsx, frontend/src/betreuung/BetreuungDialoge.tsx, frontend/src/betreuung/StellenBlock.tsx, crates/lifeline-fachmodule/src/geraet/mod.rs, frontend/src/geraet/GeraetRegistrierlisteDruckPage.tsx, crates/lifeline-fachmodule/src/betreuung/registrierung.rs, frontend/src/api/queryKeys.ts, frontend/src/offline/lagebildStart.ts]
---

## Überblick

Ein Tablet an einer **Betreuungsstelle** (Notunterkunft, Sammelstelle) nimmt Betroffene auf,
zeigt, wer in der Stelle untergebracht ist, meldet die Belegung und schickt Meldungen an die
Einsatzleitung. Es ist an genau eine Betreuungsstelle gekoppelt (siehe
[Geräte koppeln](geraete-koppeln.md)).

Die Navigation unten führt zu „Betroffene“, „Aufnahme“ und „Stelle“. Die Bedienung des Geräts
selbst steht in [Gerät bedienen](geraet-bedienen.md).

## Abläufe

### Betroffene der Stelle im Blick behalten

1. „Betroffene“ öffnen. Die Liste zeigt je Person Registriernummer, Name, Zeit und Verbleib; wer
   hier untergebracht ist, trägt „hier“.

   ![Liste „Betroffene“ der Gesamtschule mit drei untergebrachten Personen und dem Knopf „Aufnehmen“](../bilder/geraet-betreuungsstelle/betroffene.png)

2. Eine Zeile antippen, um die Person zu öffnen.

Wer die Stelle verlassen hat, steht in der Gruppe „Weitergezogen“ mit seinem neuen Verbleib.

### Betroffene aufnehmen

1. „Aufnehmen“ oder unten „Aufnahme“ wählen.
2. Soweit bekannt Geschlecht, geschätztes Alter und Fundort angeben; Name, Vorname und weitere
   Angaben stehen unter „Weitere Angaben“.

   ![Aufnahme am Tablet der Betreuungsstelle ohne Sichtungskategorie, mit den Knöpfen „Speichern und nächste“ und „Erfassen“](../bilder/geraet-betreuungsstelle/aufnahme.png)

3. „Erfassen“ wählen oder „Speichern und nächste“, um gleich die nächste Person aufzunehmen.

Die Bestätigung lautet etwa „Erfasst als R-016 · untergebracht“: Die Person ist in dieser
Betreuungsstelle untergebracht. Nach „Erfassen“ öffnet sich die Liste der Betroffenen, und die
Bestätigung steht dort einige Sekunden oben.

### Haushalte registrieren und abmelden

1. Unten „Stelle“ öffnen und oben „Registrierung“ wählen.
2. „Registrieren“ wählen und den Haushalt eintragen: oben „Herkunft / Adresse“ und „Kontakt“, je
   Person „Nachname“, die übrigen Angaben und die „Kostform“; „Person hinzufügen“ für jedes
   weitere Mitglied.
3. „Registrieren“ wählen. Der Haushalt steht danach in der Liste, das Band „Kostformen“ zählt
   ihn mit.
4. Zum Abmelden den Haushalt aufklappen und „Abmelden“ am Haushalt oder an einer Person wählen,
   ein „Ziel“ angeben und bestätigen. Die Person trägt danach den Verbleib „entlassen“; ihr
   Status im Modul „Betroffene“ bleibt, wie er war.
5. Bezugsperson und Haushalt einer Person ändern sich über das Menü „⋮“ an der Person: „Zur
   Bezugsperson machen“ oder „Haushalt ändern …“. Das geht nur mit Verbindung.

Die Maske und die Liste sind dieselben wie auf der Seite der Stelle ([Betreuung](betreuung.md)).

### Die Registrierliste drucken

1. Unten „Stelle“ öffnen, oben „Registrierung“ wählen und im Kopf von
   „Registrierung“ „Registrierliste – Druckansicht“ wählen.
2. Die Druckansicht zeigt die Registrierten der eigenen Stelle, mit Summen je Kostform und einer
   Spalte zum Abhaken. „Unverträglichkeiten mitdrucken“ nimmt die Gesundheitsangaben auf das
   Blatt.
3. „Drucken / als PDF“ wählen; „Zurück zur Stelle“ führt zurück.

Das Gerät druckt nur die Liste seiner eigenen Stelle. Jedes Öffnen steht im Zugriffsprotokoll
der Betroffenen, im „Zugriffs-Audit“ jeder Person auf dem Blatt, mit dem Gerät als Abrufer. Das Blatt ist dasselbe wie auf der Seite
der Stelle ([Betreuung](betreuung.md)).

### Belegung melden

1. Unten „Stelle“ öffnen. Der Bereich „Belegung“ zeigt „Belegt“, „Kapazität“, „Frei“ und „Davon
   namentlich“, darunter den Meldeverlauf.
2. „Belegung melden“ wählen.
3. Unter „Belegt gesamt (Personen)“ die Zahl aller Personen in der Stelle eintragen. Die Zeile
   darüber nennt die letzte Meldung und die Kapazität; unter „Weitere Angaben“ lässt sich ein
   abweichender Zeitpunkt angeben.

   ![Dialog „Belegung melden: Gesamtschule“ mit „Bisher: 71, Kapazität 150“ und dem Feld „Belegt gesamt (Personen)“](../bilder/geraet-betreuungsstelle/belegung-melden.png)

4. „Melden“ wählen. Die Bestätigung lautet „Belegung gemeldet: …“.

Eine falsche Meldung lässt sich im Meldeverlauf zurücknehmen.

Ist die Stelle namentlich geführt, ist „Belegung melden“ gesperrt („Belegung kommt aus der
Registrierung“): Die Belegung ergibt sich aus den registrierten Personen.

### Meldung an die Einsatzleitung

1. Unten „Stelle“ öffnen und oben „Meldungen“ wählen.
2. Den „Inhalt“ eingeben, unter „Art“ „Meldung“ oder „Lagemeldung“ und die „Priorität“ (normal,
   dringend, sofort) wählen. Eine Lagemeldung steht bei der Führung gleich in den Lagemeldungen.
3. „Erfassen“ wählen. Die Bestätigung lautet „Meldung #… gesendet“; darunter stehen die
   „Eigenen Meldungen“.

## Hintergrund

### Belegt gesamt und namentlich

„Belegt“ ist die zuletzt gemeldete Gesamtzahl, auch für Personen, die nicht einzeln erfasst sind.
„Davon namentlich“ zählt die Personen, die mit Namen in dieser Stelle untergebracht sind. Beides
kann auseinanderliegen; die Meldung der Gesamtzahl ersetzt nicht die Aufnahme einzelner Personen.

### Was das Tablet nicht tut

Das Tablet sichtet nicht: An der Betreuungsstelle gibt es keine Sichtungskategorie, weder bei der
Aufnahme noch an der Person. Stellen anlegen, ändern oder schließen bleibt der Einsatzleitung.
Ist die Stelle geschlossen, fehlt „Belegung melden“, und der Meldeverlauf zeigt „Stelle
geschlossen: Zurücknehmen gesperrt“.

### Ohne Netz

Aufnahmen, Registrierungen, Abmeldungen, Belegungsmeldungen und Meldungen merkt das Gerät ohne
Netz vor und sendet sie nach
(siehe [Arbeiten ohne Netz](ohne-netz.md)).

Startet das Tablet ohne Netz neu, öffnet es mit dem letzten Stand der Betreuung; „Belegung melden“
geht dann weiter. Die Betroffenen der Stelle und die Registrierliste hält das Tablet nicht, sie
kommen erst mit Netz wieder. Der Stand gilt höchstens 24 Stunden nach der letzten Verbindung und
höchstens bis zum Ende der Kopplung.
