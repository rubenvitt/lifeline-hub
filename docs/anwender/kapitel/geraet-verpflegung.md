---
titel: Verpflegung am Gerät
gruppen: [geraete]
reihenfolge: 760
quellen: [frontend/src/pages/VerpflegungPage.tsx, frontend/src/geraet/stellenName.ts, crates/lifeline-fachmodule/src/verpflegung/stellensicht.rs, crates/lifeline-fachmodule/src/geraet/stelle.rs, frontend/src/verpflegung/ZeitfensterKarte.tsx, frontend/src/verpflegung/AusgabeAnsicht.tsx, frontend/src/verpflegung/ausgabeSammlung.ts, frontend/src/verpflegung/useAusgabeSammlung.ts, frontend/src/verpflegung/useAusgabeNachtragen.ts, frontend/src/verpflegung/VerpflegungDialoge.tsx, frontend/src/verpflegung/StellenListe.tsx, frontend/src/verpflegung/stellenKern.ts, frontend/src/verpflegung/empfaengerKern.ts, frontend/src/verpflegung/EmpfaengerStand.tsx, frontend/src/geraet/GeraeteLayout.tsx, frontend/src/verpflegung/deckung.ts, frontend/src/verpflegung/verpflegungText.ts, frontend/src/geraet/GeraetMeldungenPage.tsx, frontend/src/geraet/geraetSicht.ts, crates/lifeline-fachmodule/src/geraet/mod.rs, src/routes/verpflegung.rs, crates/lifeline-fachmodule/src/verpflegung/repo.rs, frontend/src/api/queryKeys.ts, frontend/src/offline/lagebildStart.ts]
---

## Überblick

Ein Tablet an der **Essensausgabe** zählt, wie viele Essensportionen (EP) je Zeitfenster
ausgegeben sind, bucht sie bei Bedarf auf die Einheit, die abholt, zeigt, welche Einheit noch
ohne Ausgabe ist, und meldet eine Fehlmenge an die Einsatzleitung. Die Zeitfenster mit ihrem
Bedarf plant die Einsatzleitung; das Tablet arbeitet mit ihnen, plant aber selbst nicht.

Die Einsatzverwaltung koppelt das Tablet einsatzweit oder an eine Verpflegungsstelle (siehe
[Geräte koppeln](geraete-koppeln.md)). Einsatzweit sieht es alle Zeitfenster und alle
Verpflegungsstellen des Einsatzes und wählt beim Zählen, an welcher Stelle ausgegeben wird. An
einer Stelle gekoppelt nennt die Kopfzeile die Stelle, das Tablet sieht nur ihre Zeitfenster und
die ohne Zuordnung, und jede Ausgabe gehört zu ihr. Die Navigation unten führt zu „Verpflegung“ und
„Melden“. Die Bedienung des Geräts selbst steht in [Gerät bedienen](geraet-bedienen.md).

## Abläufe

### Zeitfenster im Blick behalten

1. „Verpflegung“ öffnen. Oben wechselt die Leiste zwischen „laufend & anstehend“, „vergangen“
   und „Stellen“.
2. Jede Karte zeigt Bezeichnung, Zeitraum und die Art, etwa „warm“, dazu „Bedarf“, „ausgegeben“
   und „fehlt“. Darunter stehen als Notiz die Aufteilung des Bedarfs (etwa „Kräfte 26 · Betreute
   55“), je Stelle das dort Ausgegebene und die Sonderkost („davon … vegetarisch“). Die einzelnen
   Ausgaben liegen in der Klappe „Ausgaben“, die Einheiten in der Klappe „Einheiten“.

   ![Zwei Zeitfenster am Verpflegungstablet: „Mittagessen“ warm mit Unterdeckung, 30 von 81 EP ausgegeben, alle an der „Feldküche Gesamtschule“, und „Abendessen“ offen, je mit den Klappen „Ausgaben“ und „Einheiten“](../bilder/geraet-verpflegung/zeitfenster.png)

3. Unter „Stellen“ die Verpflegungsstellen des Einsatzes lesen: Art, Standort, Status und das
   laufende Zeitfenster mit den an der Stelle ausgegebenen Portionen.

Rechts oben steht die Deckung: „gedeckt“, „offen“ (Fehlmenge, Zeitfenster noch nicht begonnen)
oder „Unterdeckung“ (Fehlmenge, Zeitfenster hat begonnen).

### Portionen zählen

1. Am Zeitfenster „Ausgabe öffnen“ wählen. Oben stehen „Bedarf“, „ausgegeben“ und „fehlt“,
   unten die Zähltasten; die Navigation zeigt weiter „Verpflegung“.
2. Unter den Zahlen die eigene Stelle wählen oder „ohne Stelle“. Ist dem Zeitfenster genau eine
   Stelle zugeordnet, ist sie schon gewählt. Daneben steht, wie viel an ihr ausgegeben ist, etwa
   „an der Stelle 30 EP“. An einer Stelle gekoppelt gibt es keine Wahl: Dort steht fest
   „Stelle …“ mit der eigenen Stelle.
3. Holt eine Einheit ab, unter „Empfänger“ die Einheit wählen; oben in der Liste stehen unter
   „ohne Ausgabe“ die Einheiten, die in diesem Zeitfenster noch nichts bekommen haben. Die Taste mit ihrer Stärke, etwa „+9“, zählt so
   viele Portionen auf einmal; „−1“ nimmt einzelne zurück, wenn weniger da sind. Für eine
   Zuführung „Zuführung …“ mit dem Abschnitt wählen, für Betroffene in einer Betreuungsstelle die
   Stelle unter „Betreuungsstelle“, sonst bleibt es bei „ohne Empfänger“.
4. Je ausgegebene Portion „+1“ tippen, für mehrere „+5“, „+10“ oder „Menge …“. Für Sonderkost die
   Taste der Kostform tippen, etwa „vegetarisch“; sie zählt auch in die Sammlung. Neben „Buchen“
   steht, was gezählt und noch nicht gebucht ist, etwa „2 EP gezählt“.

   ![Ausgabe „Mittagessen“ am Tablet mit der gewählten Stelle „Feldküche Gesamtschule“, dem gewählten Empfänger „Rettungsstaffel“ mit der Taste „+4“, „2 EP gezählt“ und „+ 3 ausstehend“, der zugeklappten Klappe „Einheiten“ und den Zähltasten am unteren Rand](../bilder/geraet-verpflegung/ausgabe-zaehlen.png)

5. Verzählt: „−1“ nimmt die zuletzt gezählte Portion zurück.
6. Nichts weiter tun: eine dünne Leiste unter „… EP gezählt“ läuft ab, dann bucht das Tablet die
   Sammlung als eine Ausgabe, zeigt „… EP gebucht“ mit der Uhrzeit und meldet „Gebucht: …“ mit
   „Rückgängig“. „Buchen“ bucht sofort.

### Sehen, welche Einheit noch ohne Ausgabe ist

1. In der Ausgabeansicht unter den Sonderkost-Tasten die Klappe „Einheiten“ aufklappen. Ihr Kopf
   nennt die Zahlen, etwa „Einheiten · 3 ohne Ausgabe · 1 mit Ausgabe · 20 EP ohne Empfänger“.
2. Unter „Ohne Ausgabe“ stehen die eingetroffenen Einheiten ohne Ausgabe in diesem Zeitfenster,
   mit Funkrufname, Stärke und Abschnitt. Darunter stehen gesondert die Einheiten „ohne
   Eintreffen“.
3. Unter „Mit Ausgabe“ stehen die Einheiten mit Menge und Uhrzeit ihrer Ausgabe, die Zuführungen
   an Abschnitte und die Ausgaben an Betreuungsstellen. Am an eine Stelle gekoppelten Tablet steht
   eine Einheit, die an einer anderen Stelle oder ohne Stelle Portionen bekam, dort als „Ausgabe
   anderswo · … EP“.
4. Auf der Liste der Zeitfenster zeigt die Klappe „Einheiten“ jeder Karte dieselben Listen.

### Ausgabe nachtragen

1. Beim Zeitfenster „Ausgabe nachtragen“ wählen, auch bei einem vergangenen. Der Dialog
   „Ausgabe nachtragen: …“ nennt Bedarf, bisher Ausgegebenes und die Fehlmenge.
2. Unter „Menge (EP)“ die ausgegebenen Portionen eintragen, unter „Empfänger“ bei Bedarf die
   Einheit, die Zuführung oder die Betreuungsstelle wählen (bei leerer Menge trägt die Einheit
   ihre Stärke ein; eine geschlossene Betreuungsstelle steht unter „geschlossen“) und
   unter „Stelle“ die Stelle; an einer Stelle gekoppelt steht dort fest die eigene, und ein
   Zuführungsziel gibt es nicht. „Zeitpunkt“ leer heißt jetzt. Der Ort (im Einsatz mit Stellen
   „Zuführungsziel“), Sonderkost und eine Bemerkung stehen unter „Weitere Angaben“.
3. „Nachtragen“ wählen. Die Ausgabe steht danach in der Klappe „Ausgaben“ der Karte,
   „ausgegeben“ und „fehlt“ rechnen sie mit.

### Ausgabe zurücknehmen

1. In der Karte die Klappe „Ausgaben“ aufklappen oder in der Ausgabeansicht unter „Letzte
   Buchungen“ bei der Ausgabe „Zurücknehmen“ wählen.
2. Die Rückfrage „Ausgabe zurücknehmen?“ mit „Zurücknehmen“ bestätigen.

Die Rücknahme ist endgültig. Eine falsch gezählte Ausgabe wird zurückgenommen und neu gezählt
oder nachgetragen.

### Fehlmenge melden

1. Beim Zeitfenster „Fehlmenge melden“ wählen. Der Knopf steht nur da, solange etwas fehlt.
2. Die Seite „Melden“ öffnet sich mit vorbereitetem Text, etwa „Fehlmenge Verpflegung ‚Mittagessen‘
   …: 51 EP (Bedarf 81, ausgegeben 30).“ samt fehlender Sonderkost.

   ![Seite „Melden“ mit vorbefüllter Fehlmeldung zum Mittagessen und der Priorität normal](../bilder/geraet-verpflegung/fehlmenge.png)

3. Bei Bedarf Text und „Priorität“ anpassen und „Erfassen“ wählen.

## Hintergrund

### Was das Tablet nicht tut

Zeitfenster anlegen, den Bedarf ändern und Zeitfenster löschen bleiben der Einsatzleitung,
ebenso Stellen anlegen, bearbeiten, in Betrieb nehmen, auflösen und stornieren und das Zuordnen
von Stellen zu Zeitfenstern; am Tablet fehlen diese Knöpfe. Eine Ausgabe auf eine Nachforderung zu buchen, lehnt der Server für
ein Gerät ab. Statt nachzufordern meldet das Tablet die Fehlmenge an die Einsatzleitung.

### An einer Verpflegungsstelle

Ist das Tablet an eine Verpflegungsstelle gekoppelt, gelten „Bedarf“, „ausgegeben“ und „fehlt“
weiter für das ganze Zeitfenster, auch für das, was an anderen Stellen ausgegeben wurde. Einzeln
sieht das Tablet nur die Ausgaben seiner eigenen Stelle, unter „Stellen“ nur sie selbst und auf der
Karte nur ihre Zeile. Was anderswo an Einheiten ausgegeben wurde, kennt es nur als Summe je Einheit
(„Ausgabe anderswo“), ohne Zeit und Stelle; so steht eine dort versorgte Einheit nicht unter
„Ohne Ausgabe“. Ein Zeitfenster, das nur anderen Stellen zugeordnet ist, sieht das Tablet
nicht. Benennt die Einsatzleitung die Stelle um, zeigt die Kopfzeile den neuen Namen ohne neue
Anmeldung. Löst sie die Stelle auf, bleibt das Tablet gekoppelt und liest weiter; die Karte nennt
die Stelle dann „aufgelöst“. Die Zähltasten sind gesperrt („Stelle aufgelöst“), auch ohne Netz,
sobald das Tablet die Auflösung kennt. Eine gerade offene Sammlung geht sofort an den Server; da
sie nach der Auflösung liegt, lehnt er sie ab, und unter den Zähltasten steht „Nicht gebucht: …
EP“ mit „Verpflegungsstelle ‚…‘ ist aufgelöst“. „Ausgabe nachtragen“ bleibt bedienbar; der Server
nimmt einen Nachtrag nur mit einem Zeitpunkt vor der Auflösung an. Wie es ohne Netz aussieht,
steht unter „Ohne Netz“.

### Wie gezählt wird

Gezählte Portionen sammeln sich erst auf dem Tablet und gehen als eine Ausgabe an den Server:
3 Sekunden nach dem letzten Tipp, spätestens 15 Sekunden nach dem ersten, sofort ab 50 Portionen,
mit „Buchen“, wenn das Zeitfenster endet oder wenn eine andere Stelle oder ein anderer Empfänger
gewählt wird. Die Ausgabe trägt Stelle und Empfänger, die bei ihrer ersten Portion gewählt
waren. Den Empfänger merkt sich das Tablet nicht. Eine aufgelöste Stelle steht nicht zur
Wahl. Die gewählte Stelle merkt sich das Tablet nicht; geöffnet wird mit der einzigen
zugeordneten Stelle, sonst ohne Stelle. Die Wahl beim Öffnen bleibt, auch wenn die Einsatzleitung währenddessen die Stellen des
Zeitfensters ändert; nur das Auflösen der gewählten Stelle setzt sie auf „ohne Stelle“.

Bei einem vergangenen Zeitfenster fragt die Ausgabe einmal nach; erst nach „Trotzdem zählen“
zählen die Tasten, mit der Uhrzeit jetzt. Für eine früher ausgegebene Mahlzeit ist „Ausgabe
nachtragen“ der passendere Weg. „fehlt“ zählt nur Gebuchtes; die Sammlung steht daneben.

Zählt ein zweites Gerät am selben Zeitfenster, stehen seine Ausgaben sofort in „ausgegeben“ und
„fehlt“. Unter „Letzte Buchungen“ rücken sie nicht ein, solange die Maus, der Stift oder der
Fokus in der Liste steht oder die Rückfrage „Ausgabe zurücknehmen?“ offen ist: die gezeigten
Zeilen bleiben, wo sie sind, und im Kopf der Liste steht der Knopf „1 neu“, bis er sie einreiht.
Eigene Ausgaben, auch nachgesendete, stehen immer sofort.

### Wer eine Ausgabe hat

Die App kennt Buchungen, nicht, wer gegessen hat. Eine Ausgabe an eine Einheit gilt auch für ihre
Untereinheiten. Eine Ausgabe ohne Empfänger deckt den Bedarf, steht aber bei keiner Einheit; die
Klappe „Einheiten“ nennt solche Portionen als „… EP ohne Empfänger“. Eine Zuführung an einen
Abschnitt zählt für keine Einheit; die Zeilen der Einheiten im Abschnitt nennen sie nur. Eine
Ausgabe an eine Betreuungsstelle zählt ebenfalls für keine Einheit. Ohne
Eintreffen in der Kräfte-Zeitachse steht eine Einheit gesondert unter „ohne Eintreffen“, wer erst
nach dem Ende des Zeitfensters eintraf, fehlt für dieses Zeitfenster. Die Einheiten liest das
Tablet aus der Verpflegung selbst, mit Namen und Stärke, aber ohne Namen von Personen; die
Einheitenliste des Einsatzes bleibt ihm verschlossen.

### Länge der Angaben

Der Ort einer Ausgabe darf höchstens 500 Zeichen lang sein, ihre Bemerkung 2 000. Darüber sendet
der Dialog „Ausgabe nachtragen“ nicht, und der Zähler unter dem Feld nennt die Überlänge; gekürzt
wird nichts. Eine zu lange Bemerkung klappt „Weitere Angaben“ beim Nachtragen auf. Zugeklappt
nennt der Kopf, was darin eingetragen ist, etwa „Weitere Angaben · 3 vegan · Bemerkung“.

### Ohne Netz

Ausgaben merkt das Gerät ohne Netz vor und sendet sie nach (siehe
[Arbeiten ohne Netz](ohne-netz.md)). Bis dahin stehen sie in der Karte im Kopf der Klappe
„Ausgaben“ als „… ausstehend“, in der Ausgabeansicht unter „Letzte Buchungen“ und als „+ …
ausstehend“, und zählen noch nicht in „ausgegeben“ und „fehlt“; eine vorgemerkte Ausgabe an eine
Einheit nimmt diese noch nicht aus „Ohne Ausgabe“, ihre Zeile zeigt „ausstehend … EP“. Wird das Tablet gesperrt, die Ansicht verlassen oder ein anderes
Zeitfenster geöffnet, geht die offene Sammlung ohne Meldung in die Warteschlange; verloren geht
nichts. Startet das Tablet ohne Netz neu, öffnet es mit dem letzten Stand der Zeitfenster und
Ausgaben, und das Zählen geht weiter. Dieser Stand gilt höchstens 24 Stunden nach der letzten
Verbindung und höchstens bis zum Ende der Kopplung; danach startet das Tablet ohne Netz nicht mehr
in seine Ansicht. Löst die Einsatzleitung eine
Stelle auf, während das Tablet ohne Netz an ihr zählt, nimmt der Server die vor der Auflösung
gezählten Ausgaben an; eine später gezählte lehnt er ab, sie steht dann unter „abgelehnt –
prüfen“.

### Absender der Meldungen

Meldungen tragen „Verpflegung“ und die Gerätebezeichnung als Absender, etwa „Verpflegung ·
Tablet Ausgabe“; an einer Stelle gekoppelt die Stelle und die Gerätebezeichnung, etwa
„Feldküche BR Sportplatz · Tresen“.
