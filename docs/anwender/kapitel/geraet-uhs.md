---
titel: UHS-Tablet und UHS-Laptop
gruppen: [geraete]
reihenfolge: 720
quellen: [frontend/src/geraet/GeraetPatientenPage.tsx, frontend/src/personen/LeichterFallModal.tsx, frontend/src/pages/uhs/UhsLagezeile.tsx, frontend/src/pages/uhs/dringlichkeit.ts, frontend/src/geraet/GeraeteLayout.tsx, frontend/src/geraet/geraetSicht.ts, frontend/src/geraet/BestaetigtVonFeld.tsx, frontend/src/personen/SichtungsWahl.tsx, frontend/src/personen/Patientenkopf.tsx, frontend/src/personen/PatientenkopfPaneele.tsx, frontend/src/personen/koerperschema/Koerperschema.tsx, frontend/src/personen/personEintragSpeichern.ts, frontend/src/offline/personEintrag.ts, frontend/src/personen/ZeilenSichtung.tsx, frontend/src/geraet/GeraetStellePage.tsx, frontend/src/geraet/GeraetMeldungen.tsx, frontend/src/pages/personen/AufnahmePage.tsx, frontend/src/pages/uhs/UhsDetailPage.tsx, frontend/src/pages/uhs/Grundriss.tsx, frontend/src/pages/uhs/UhsKraefte.tsx, src/geraet/mod.rs, src/geraet/bestaetigung.rs, frontend/src/api/queryKeys.ts, frontend/src/offline/lagebildStart.ts, frontend/src/pages/PersonenDetailPage.tsx, frontend/src/pages/einstellungen/geraeteKern.ts]
---

## Überblick

Das **UHS-Tablet** begleitet die Arbeit in einer Unfallhilfsstelle: Patienten aufnehmen, sichten,
auf Plätze legen, Transport, Maßnahmen und Verletzungen erfassen und im Blick behalten. Der **UHS-Laptop** am Tisch der UHS-Leitung kann dasselbe
und pflegt dazu Plätze, Kräfte und Dateien der UHS und schickt Meldungen an die Einsatzleitung.

Beide sind an genau eine Unfallhilfsstelle gekoppelt (siehe [Geräte koppeln](geraete-koppeln.md))
und zeigen nur deren Patienten. Die Navigation unten führt zu „Patienten“, „Aufnahme“ und
„Grundriss“, am Laptop zusätzlich zu „UHS“. Die Bedienung des Geräts selbst steht in
[Gerät bedienen](geraet-bedienen.md).

## Abläufe

### Patienten im Blick behalten

1. „Patienten“ öffnen. Die Liste zeigt je Person Registriernummer, Name, Sichtungskategorie,
   Zustand, Zeit und Platz in der UHS (Wartebereich oder Platz); eine kontaminierte Person trägt
   „kontaminiert“. Sie steht nach Dringlichkeit: ungesichtet zuerst, dann SK I bis SK IV, tot und
   unverletzt, je Kategorie nach der Transportpriorität und dann, wer am längsten wartet.

   ![Patientenliste eines UHS-Tablets mit der Gruppe „In der UHS“ und dem Knopf „Patient aufnehmen“](../bilder/geraet-uhs/patienten.png)

2. Eine Zeile antippen, um die Person zu öffnen. Die Suche findet Personen nach R-Nr.,
   PAT-Nr. und Name.
3. Zum Nachsichten ohne Öffnen die Sichtung in der Zeile antippen, die Fläche der Kategorie wählen
   und „Übernehmen“ wählen.

Wer die UHS verlassen hat, steht in der Gruppe „Ausgetreten“ mit seinem Verbleib. Eine Sichtung
mit „Bestätigt von“ oder Kurzbegründung geht über den Patientenkopf (unten).

### Patient aufnehmen

1. „Patient aufnehmen“ oder unten „Aufnahme“ wählen.
2. Die Fläche der Sichtungskategorie antippen und, soweit bekannt, Geschlecht, geschätztes Alter und
   Fundort angeben. Name und weitere Angaben, auch die Koordinate des Fundorts, stehen unter
   „Weitere Angaben“. Eine Ortssuche gibt es am Gerät nicht; der Fundort ist freier Text.

   ![Aufnahme am UHS-Tablet mit gewählter Sichtungskategorie SK II](../bilder/geraet-uhs/aufnahme.png)

3. „Erfassen“ wählen oder „Speichern und nächste“, um gleich die nächste Person aufzunehmen.

Die Bestätigung nennt die neue Registriernummer, die Kategorie und den Ort, etwa „Erfasst als
R-013 · SK II · im Wartebereich“. Nach „Erfassen“ öffnet sich der Grundriss, und die Bestätigung
steht dort einige Sekunden oben. Die Aufnahme geht immer in die eigene UHS.

### Leichten Fall versorgen und entlassen

Wer nur kurz versorgt wird und gleich wieder geht, braucht keine Aufnahme mit Platz:

1. „Versorgt und entlassen“ wählen.
2. Den „Anlass“ antippen und bis zu drei „Maßnahmen“, etwa „Kühlung“ oder „Wundversorgung“. Der
   „Fundort“ ist mit der eigenen UHS vorbelegt; Name und Alter sind freiwillig.
3. „Entlassen“ wählen. Die Bestätigung nennt die Registriernummer („Entlassen als R-…“).

Die Person ist zur Erfassungszeit in die UHS aufgenommen und gleich wieder entlassen; sie steht
nicht unter „In der UHS“. Ohne Netz merkt das Gerät den Fall vor („Offline vorgemerkt · R-…“).

### Patient einem Platz zuweisen

1. „Grundriss“ öffnen. Er zeigt Wartebereich und Plätze der UHS mit ihrer Belegung.

   ![Grundriss der UHS Turnhalle Musterstadt mit Wartebereich, Behandlungsplätzen, Trage und Transportbereitstellung](../bilder/geraet-uhs/grundriss.png)

2. Einen freien Platz antippen. Der Dialog „Patient zuweisen — …“ öffnet sich.
3. Unter „Patient“ ist der dringlichste Patient vorgewählt; bei Bedarf einen anderen antippen.
   „Zuweisen“ wählen.

Jede Patientenmarke im Grundriss trägt vorn die Sichtung, im Wartebereich dazu die Wartezeit.
Die Reihenfolge erklärt [Unfallhilfsstellen](unfallhilfsstellen.md). Alternativ lässt sich die
Karte einer wartenden Person auf den Platz ziehen. Über das Menü eines
Platzes lässt er sich als frei, defekt, in Aufbereitung oder gesperrt markieren.

### Sichten mit „Bestätigt von“

1. Die Person öffnen und oben im Patientenkopf auf die Sichtung tippen („ungesichtet“ oder die
   bisherige Kategorie).
2. In der aufgeklappten Sichtungswahl die Fläche der Kategorie antippen und, wenn nötig, eine
   „Kurzbegründung (optional)“ angeben.
3. Unter „Bestätigt von“ die Person wählen, die die Sichtung verantwortet, etwa die Notärztin.

   ![Patientenkopf mit aufgeklappter Sichtungswahl, Kategorie SK II und „Bestätigt von“ Anna Probe · Notarzt](../bilder/geraet-uhs/sichtung.png)

4. „Übernehmen“ wählen. Die Sichtung trägt danach „bestätigt: …“ mit dem Namen.

### Transport, Maßnahme und Verletzung mit „Bestätigt von“

1. Die Person öffnen. Im Patientenkopf „Transport festlegen“ (steht schon ein Transport da: auf
   ihn tippen), „Maßnahme erfassen“ oder „Verletzung markieren“ wählen.
2. Im Paneel die Angaben wählen wie am Arbeitsplatz
   ([Betroffene und Sichtung](betroffene.md)): beim Transport Priorität, Art und Fachrichtung,
   bei der Maßnahme die Fläche der Maßnahme, bei der Verletzung erst die Stelle am Körperschema.
3. Unter „Bestätigt von“ die Person wählen, die den Eintrag verantwortet.
4. Speichern: „Transport festlegen“ bzw. „Erfassen“ wählen; bei der Verletzung
   speichert der Tipp auf die Fläche der Art. Der Verlauf nennt danach „bestätigt: …“.

Im Handschuh-Betrieb wächst das Körperschema mit, sodass auch Hand, Fuß und Hals groß genug zum
Antippen sind.

### Plätze, Kräfte und Meldungen am Laptop

Für den UHS-Laptop:

1. Unten „UHS“ wählen. Die Leiste oben wechselt zwischen „Plätze“, „Kräfte“, „Material“,
   „Meldungen“ und „Dateien“.
2. „Plätze“ zeigt die Lage der Stelle in Zahlen wie am Fükw: „In der Stelle“ mit der Sichtung,
   „Plätze frei“, „Wartend“ mit der längsten Wartezeit und „Unterwegs“
   ([Unfallhilfsstellen](unfallhilfsstellen.md)). Ein Tipp auf „In der Stelle“ öffnet die
   Patienten, auf die übrigen Zahlen den Grundriss. „Grundriss bearbeiten“ führt in den
   Grundriss, wo „Plätze bearbeiten“ Plätze anlegt und ändert.
3. „Kräfte“ zeigt die Stärke der UHS und ihre Kräfte. „Kraft zuordnen“ holt eine Person des
   Einsatzes an die UHS, „Kraft erfassen“ legt eine neue an, „Abziehen“ nimmt sie wieder heraus.
   Ihre Zeile bleibt als „Gelöst“ stehen, bis Zeiger und Fokus die Liste verlassen haben;
   „Rückgängig“ an der Stelle ihrer Funktion oder im Hinweis holt sie zurück, außer sie steht
   inzwischen an einer anderen UHS.
   Ein Klick auf einen Spaltenkopf sortiert die Kräfte, im Kopf von „Position“ und „Einheit“ lässt
   sich filtern.

   ![Bereich „UHS“ am Laptop mit dem Reiter „Kräfte“, der Stärke und den Kräften der UHS](../bilder/geraet-uhs/laptop-uhs.png)

4. Unter „Meldungen“ den „Inhalt“ eingeben, unter „Art“ „Meldung“ oder „Lagemeldung“ und die
   „Priorität“ (normal, dringend, sofort) wählen und „Erfassen“ wählen. Eine Lagemeldung steht
   bei der Führung gleich in den Lagemeldungen. Die Bestätigung lautet „Meldung #… gesendet“; darunter stehen die
   „Eigenen Meldungen“.

## Hintergrund

### Tablet und Laptop im Vergleich

|                                                           | UHS-Tablet | UHS-Laptop |
| --------------------------------------------------------- | ---------- | ---------- |
| Patientenliste, Aufnahme, Sichtung                        | ja         | ja         |
| Transport, Maßnahmen, Verletzungen                        | ja         | ja         |
| Grundriss belegen, Verfügbarkeit setzen                   | ja         | ja         |
| Plätze anlegen und ändern                                 | nein       | ja         |
| Bereich „UHS“: Kräfte, Material lesen, Meldungen, Dateien | nein       | ja         |

Keines der beiden Geräte legt eine UHS an, löst sie auf oder ordnet ganze Einheiten zu; das bleibt
der Einsatzleitung. Wechsel in andere Module (Lagekarte, Einsatzübersicht) und die Druckansicht
einer Person gibt es am Gerät nicht.

### Wer gesichtet hat

Das Tablet ist keine Person. Damit nachvollziehbar bleibt, wer eine Sichtung, einen Verbleib,
einen Transport, eine Maßnahme oder eine Verletzung verantwortet, nennt „Bestätigt von“ eine
Person aus dem Personal des Einsatzes. Das Feld ist freiwillig und ohne Vorauswahl, bei der
ersten Sichtung wie bei jeder weiteren. Es ist keine Anmeldung: das Gerät bekommt dadurch keine
weiteren Rechte, als Erfasser bleibt das Gerät stehen.

Geprüft wird, ob die Person zum Zeitpunkt der Erfassung im Einsatz eingesetzt war. Wird sie
entlassen, bevor ein ohne Netz vorgemerkter Eintrag ankommt, gilt die Bestätigung trotzdem.

### Ohne Netz

Aufnahmen, leichte Fälle und Meldungen merkt das Gerät ohne Netz vor und sendet sie nach (siehe
[Arbeiten ohne Netz](ohne-netz.md)). Bis dahin trägt eine aufgenommene Person „R-…“ statt ihrer
Registriernummer.

An einer schon geöffneten Person merkt das Gerät auch Nachsichtung, Verbleib, Notiz, Transport,
Maßnahme und Verletzung vor, samt „Bestätigt von“. Der Patientenkopf zeigt sie unter „Offline
vorgemerkt“ mit ihrer Zeit. Nach der Rückkehr des Netzes steht jeder Eintrag genau einmal mit
seiner Erfassungszeit im Verlauf. Das Aufheben einer Maßnahme oder Verletzung und das Eintragen
von PAT-Nummer und Kontamination brauchen Netz; ohne Netz stehen sie gesperrt mit Grund.

Für die Arbeit ohne Netz hält das Gerät einen engen Stand seiner Ansicht: die Patientenliste der
eigenen UHS, gekürzt wie bei einer Person (ohne PAT-Nummer, Zustand, Notiz, Fundort und die
übrigen Freitexte), die eigene UHS mit dem Grundriss (in den Bewegungen steht die Notiz dann als
„nicht geladen“), die Personen für „Bestätigt von“ und die Transportmittel. Nach einem Neuladen oder Neustart ohne Netz öffnet es wieder mit dem letzten
Stand, die Kopfzeile zeigt „Stand … · offline“. Patientenliste, Aufnahme, Sichtung in der Zeile
und „Versorgt und entlassen“ gehen dann weiter. Das Detail einer Person hält das Gerät nicht: nach
einem Neustart ohne Netz steht dort „Person konnte nicht geladen werden“, die Person öffnet erst
wieder mit Netz. Der Stand gilt höchstens 24 Stunden nach der letzten Verbindung und höchstens bis
zum Ende der Kopplung (siehe [Arbeiten ohne Netz](ohne-netz.md)).

Die vorgemerkten Einträge selbst, auch Notiztexte, liegen bis zum Senden oder Verwerfen auf dem
Gerät.

### Bildschirmsperre

Weil das Gerät die Patientenliste seiner UHS ohne Netz bis zu 24 Stunden hält, ist am UHS-Tablet
und am UHS-Laptop eine Bildschirmsperre am Gerät Pflicht. Die Maske „Gerät koppeln“ erinnert
daran (siehe [Geräte koppeln](geraete-koppeln.md)). Geht ein Gerät verloren, widerruft die
Einsatzverwaltung die Kopplung sofort (siehe [Gerät verloren](geraet-verloren.md)).
