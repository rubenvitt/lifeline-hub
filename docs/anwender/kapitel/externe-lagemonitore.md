---
titel: Externe Lagemonitore
gruppen: [fuehrung, administration]
reihenfolge: 780
quellen: [frontend/src/pages/einstellungen/EinsatzAnbindungen.tsx, frontend/src/pages/einstellungen/Anbindungen.tsx, src/routes/einsatz_anbindungen.rs, src/routes/anbindungen.rs, crates/lifeline-fachmodule/src/public_api/lage.rs, crates/lifeline-fachmodule/src/public_api/freigabe.rs, crates/lifeline-fachmodule/src/lagemonitor.rs, src/routes/leitung_freigabe.rs, crates/lifeline-fachmodule/src/einsatz/repo.rs, crates/lifeline-fachmodule/src/public_api/scope.rs, crates/lifeline-fachmodule/src/erinnerung/scheduler.rs]
---

## Überblick

Ein **externer Lagemonitor** ist eine eigene Anzeige außerhalb der App, etwa der Monitor im
Führungskraftwagen, der das Lagebild mehrerer Quellen zusammenführt. Er koppelt sich nicht wie
ein Gerät, sondern liest als **Anbindung** mit dem Recht „Lage lesen“ das Lagebild genau eines
Einsatzes.

Die Anbindung legt der System-Admin in der Verwaltung unter „Anbindungen“ an (siehe
[Anbindungen](anbindungen.md)). Welchen Einsatz der Monitor zeigt, entscheidet die
Einsatzverwaltung auf der Seite „Geräte“ ihres Einsatzes. Für den gekoppelten Großbildschirm in der
App siehe [Lagemonitor](lagemonitor.md), für Stellen ohne eigenen Monitor das
[Lagebild für Externe](lagebild-extern.md).

## Abläufe

### Monitor anbinden

Für den System-Admin:

1. In der Verwaltung unter „Einstellungen“ „Anbindungen“ wählen.
2. „Anbindung anlegen“ wählen, einen „Name“ eintragen, etwa „FüKW Monitor“, und unter „Rechte“
   „Lage lesen“ ankreuzen.

   ![Dialog „Anbindung anlegen“ mit dem Namen „FüKW Monitor“ und dem angekreuzten Recht „Lage lesen“](../bilder/externe-lagemonitore/anbindung-anlegen.png)

3. „Anlegen und Code zeigen“ wählen und den Code am Monitor einlösen, wie es der Dialog nennt.
4. „Fertig“ wählen. Sobald der Monitor den Code eingelöst hat, steht die Anbindung auf „aktiv“.
   Solange kein Einsatz freigegeben ist, nennt ihre Zeile „kein Einsatz freigegeben“.

### Einsatz für einen Monitor freigeben

Für die Einsatzverwaltung:

1. Im Einsatz „Einstellungen“ und dort „Geräte“ öffnen.
2. Im Paneel „Anbindungen“ den Schalter des Monitors einschalten. Die Zeile nennt „liest diesen
   Einsatz“.

   ![Paneel „Anbindungen“ mit dem eingeschalteten „FüKW Monitor“, der „liest diesen Einsatz“ nennt](../bilder/externe-lagemonitore/freigabe.png)

3. Zum Beenden den Schalter wieder ausschalten.

Steht an einer Zeile „liest einen anderen Einsatz“, zeigt der Monitor gerade einen anderen
Einsatz der Organisation. Das Einschalten stellt ihn auf diesen Einsatz um.

### Monitor abschalten

Für den System-Admin:

1. Unter „Einstellungen“, „Anbindungen“ im Menü der Zeile „Widerrufen …“ wählen.
2. Die Rückfrage mit „Widerrufen“ bestätigen.

## Hintergrund

### Wer was darf

Anbindungen anlegen, ändern und widerrufen darf nur der System-Admin. Einen Einsatz freigeben
oder die Freigabe beenden darf nur die Einsatzverwaltung dieses Einsatzes, solange er aktiv ist.
Auch ein System-Admin ohne Rolle im Einsatz gibt nicht frei. Das Paneel „Anbindungen“ zeigt nur
Anbindungen mit dem Recht „Lage lesen“, „Einsätze lesen“ oder „Meldungen einreichen“, die weder
widerrufen noch abgelaufen sind; ohne eine solche fehlt es. Eine Anbindung nur mit „Meldungen
einreichen“ ist kein Monitor, sondern etwa ein Funk-Gateway, das Vorschläge in den
Meldungseingang reicht; sie wird hier genauso freigegeben (siehe [Anbindungen](anbindungen.md)).

Lehnt der Server ein Umschalten ab, weil die Anbindung inzwischen widerrufen oder abgelaufen
ist, verschwindet ihre Zeile. Der Grund bleibt im Paneel stehen, bis er geschlossen wird.

### Ein Monitor, ein Einsatz

![Skizze: Gibt die Einsatzverwaltung von Einsatz B den FüKW Monitor frei, endet seine Freigabe an Einsatz A; Einsatz B kann zugleich weitere Monitore haben. Die Freigabe endet mit dem Abschluss des Einsatzes, wenn die Anbindung widerrufen wird oder ihr „Gültig bis“ verstreicht und wenn eines ihrer Rechte genommen oder dazugegeben wird. Danach liest der Monitor erst nach einer neuen Freigabe.](../bilder/externe-lagemonitore/skizze-einsatz.png)

Eine Anbindung liest höchstens einen Einsatz. Gibt die Einsatzverwaltung eines zweiten Einsatzes
sie frei, endet die Freigabe am ersten. Ohne Freigabe erhält der Monitor kein Lagebild. Ein
Einsatz kann für mehrere Monitore freigegeben sein.

Die Freigabe endet

- mit dem Abschluss des Einsatzes,
- wenn der System-Admin die Anbindung widerruft oder ihr „Gültig bis“ verstreicht,
- wenn der System-Admin eines ihrer Rechte „Lage lesen“, „Einsätze lesen“ oder „Meldungen
  einreichen“ ändert, gleich ob er eines nimmt oder dazugibt.

Danach, und auch nach einem verlängerten „Gültig bis“, liest sie erst nach einer neuen Freigabe.

Die Seite „Anbindungen“ nennt an jeder Anbindung mit „Lage lesen“, „Einsätze lesen“ oder
„Meldungen einreichen“, die weder widerrufen noch abgelaufen ist, welchen Einsatz sie gerade liest.

### Was der Monitor erhält

![Skizze: Mit der Freigabe erhält der FüKW Monitor nur das Lagebild: Bezeichnung, Stichwort, Einsatzart und Beginn, die Zahlen zu Betroffenen, Kräften und Unfallhilfsstellen samt offenen Sofortmeldungen und beim Sanitätsdienst die Hilfeleistungen, die Zusammenfassung des zuletzt freigegebenen Lagevortrags zur Information und die Karte mit dem Einsatzort als Punkt, Gefahrenzonen, Abschnitten, Unfallhilfsstellen und taktischen Zeichen ohne Beschriftung. In der App bleiben Namen, Meldungstexte, Einsatztagebuch, Entwürfe und andere Vorlagen, Lagemeldungen aus dem Modul, die Adresse des Einsatzorts und Zeichen, die nur in einer eigenen Kartenansicht stehen.](../bilder/externe-lagemonitore/skizze-inhalt.png)

Der Monitor erhält Bezeichnung, Stichwort, Einsatzart und Beginn des Einsatzes, die Zahlen zu
Betroffenen und Kräften, die Belegung der Unfallhilfsstellen (belegte Plätze und Wartende
getrennt) und die Zahl der offenen Sofortmeldungen, also dieselben Zahlen wie der
[Lagemonitor](lagemonitor.md); in der Reihe „Sanitätsdienst“ auch die Hilfeleistungen (Kontakte, letzte Stunde, in Versorgung, Transporte).
Dazu kommt die „Zusammenfassung“ des zuletzt freigegebenen Lagevortrags zur Information (siehe
[Lageberichte](lageberichte.md)), im Lagebild für Externe unter der Überschrift „Lagebericht“; ein
Entwurf und die anderen Vorlagen gehen nicht hinaus, Lagemeldungen aus dem Modul ebenso wenig. Die Zusammenfassung geht so
hinaus, wie sie freigegeben ist: Bei einem freigegebenen Einsatz gehören keine Namen hinein.

Die Karte trägt den Einsatzort als Punkt ohne Adresse, die Gefahrenzonen, die Flächen der
Einsatzabschnitte mit ihrer Bezeichnung, die verorteten Unfallhilfsstellen mit Bezeichnung und
Belegung und die taktischen Zeichen der Lagekarte ohne ihre Beschriftung. Zeichen, die nur in
einer eigenen Kartenansicht stehen, fehlen. Namen, Meldungstexte und das Einsatztagebuch erhält
der Monitor nicht. Wer den Einsatz freigibt, gibt damit auch die Lage des Einsatzorts weiter.

### Einsatz, den eine andere Instanz führt

![Skizze: Der ELW führt den Einsatz und gleicht ihn mit seinem Spiegel am Hub ab. Der Monitor hängt am Hub; die Einsatzverwaltung gibt den Einsatz dort genauso frei, und der Monitor erhält die Zahlen des Spiegels mit dem Zeitpunkt des letzten Abgleichs. Eine Anbindung nur mit „Meldungen einreichen“ ist am Spiegel gesperrt, denn Vorschläge nimmt nur die Instanz an, die den Einsatz führt.](../bilder/externe-lagemonitore/skizze-spiegel.png)

Monitore werden am Hub angebunden. Führt ein ELW den Einsatz, liegt er am Hub als Spiegel; die
Einsatzverwaltung gibt ihn dort genauso frei. Der Monitor erhält dann die Zahlen des Spiegels samt
dem Zeitpunkt des letzten Abgleichs. Ist der Abgleich des Spiegels beendet, lässt sich der
Einsatz nicht mehr neu freigeben; eine bestehende Freigabe lässt sich weiter beenden.

Eine Anbindung nur mit „Meldungen einreichen“ gibt die Einsatzverwaltung an einem Spiegel nicht frei:
Vorschläge nimmt nur die Instanz an, die den Einsatz führt. Ihr Schalter ist gesperrt, daneben
steht „Der Einsatz wird an einer anderen Instanz geführt; dort werden Meldungen eingereicht.“

### Instanz, die sich selbst bei einem Hub meldet

Meldet sich die Instanz für die Organisation bei einem Hub, nimmt sie keine Fremdsysteme an,
außer Anbindungen nur mit „Meldungen einreichen“ (siehe [Anbindungen](anbindungen.md)). Das
Paneel „Anbindungen“ zeigt dort nur solche Anbindungen und Monitore mit ruhender Freigabe (unten)
und fehlt ohne beide; schalten lassen sich die Anbindungen nur in einem Einsatz, den die Instanz
selbst führt. Auch die Seite „Anbindungen“ nennt nur an
ihnen einen gelesenen Einsatz.

Las ein Monitor den Einsatz schon vor der Kopplung, ruht seine Freigabe: Er erhält kein
Lagebild, solange die Kopplung besteht, und liest danach wieder. Das Paneel zeigt diesen Monitor
dann mit „Freigabe ruht: Instanz meldet sich bei einem Hub“. Die Einsatzverwaltung kann
die Freigabe dort beenden; neu freigeben lässt sich an dieser Instanz erst wieder nach dem Ende
der Kopplung.

### Stand des Paneels und Verhalten ohne Netz

Das Paneel „Anbindungen“ fragt alle 30 Sekunden nach. Stellt die Einsatzverwaltung eines
anderen Einsatzes die Anbindung auf ihren Einsatz um oder widerruft der System-Admin sie, zeigt
das Paneel das nach spätestens dieser Zeit. Ohne Verbindung sind die Schalter gesperrt; daneben steht „Ohne
Verbindung nicht änderbar“. Eine Freigabe wird nie vorgemerkt und später nachgeholt.

### Was das Einsatztagebuch festhält

Freigabe, Ende der Freigabe und Umstellen auf einen anderen Einsatz stehen im Einsatztagebuch
des betroffenen Einsatzes, mit dem Namen der Person. An einem Spiegel geht der Eintrag als
Antrag an die führende Instanz. Beim Umstellen bekommt der frühere Einsatz seinen Eintrag, wenn
die Instanz ihn führt oder die Person auch dort zur Führung gehört.

Widerruft der System-Admin die Anbindung oder ändert er diese Rechte, steht das im
Einsatztagebuch des gelesenen Einsatzes, wenn die Instanz ihn führt, und immer im
[Zugangsprotokoll](zugangsprotokoll.md). Verstreicht das „Gültig bis“ der Anbindung, liest sie
ab diesem Zeitpunkt nicht mehr, und binnen 30 Sekunden nennt das Einsatztagebuch des laufenden
Einsatzes das Ende mit dem Zeitpunkt des Ablaufs, ohne dass jemand die Anbindung ändert. An einem Spiegel
geht der Eintrag als Antrag an die führende Instanz, im Namen der Person, die freigegeben hat,
wenn sie dort zur Führung gehört und der Abgleich noch läuft; sonst endet die Freigabe ohne
Eintrag.
