# LLH-2509 · Verlauf der amtlichen Wetterwarnungen je Einsatz

Zunder: https://zunder.rubeen.dev/#/aufgabe/wti025a75woy4vauyjh1ssd0
Herkunft: LLH-2491 (Ohne Netz A), Entscheidung Ruben 06.12.2026. Freigegeben von Ruben am
19.12.2026 in Zunder: alle vier Fragen wie empfohlen, alle Entscheidungen bestätigt.

## Ausgangslage

Der Server holt Warnungen nur auf Anfrage (`GET /api/incidents/{id}/weather`). Jedes Gerät mit
offenem Einsatz fragt alle 5 min, auch im Hintergrund (`useUnwetterHinweis`). Der Cache hält die
Warnungen je Organisation und gerundetem Ort ohne Einsatzbezug, `quelle::gueltige` wirft jede
Warnung mit `ende ≤ jetzt` weg, und Bright Sky liefert nur Laufendes und Angekündigtes. Seit
LLH-2491 zeigt die Seite „Abgelaufen“, aber nur, was das Gerät selbst noch im Speicher hat.

## Entscheidungen

1. **Tabelle `einsatz_wetterwarnung`**: je Einsatz und Kennung der Quelle eine Zeile mit Stufe,
   Ereignis, Überschrift, Beschreibung, Handlungsempfehlung, Beginn, Ende, Ausgabe, Warnzelle,
   `gesehen_at` und `aufgehoben_at`. Kennung ist `alert_id` (CAP-Kennung der Fassung); fehlt sie,
   ein Inhaltsschlüssel aus Stufe, Ereignis, Beginn und Ende.
2. **Festhalten in der Wetter-Route** (Frage 1): Jede Antwort mit Warnstand `ok` schreibt fort,
   solange der Einsatz läuft und hier nicht als Spiegel liegt. Neu ist eine Warnung, die zum
   Zeitpunkt der Anfrage gilt oder angekündigt ist. `gesehen_at` ist der Abrufzeitpunkt des
   Stands, nicht die Uhr der Anfrage (stale-while-revalidate liefert bis 6 h alte Stände).
   Eine Lücke entsteht nur, wenn kein Gerät den Einsatz offen hat. Fehler beim Schreiben
   reißen die Antwort nicht mit (Warnung im Log).
3. **Aufgehoben** (Frage 2): Fehlt eine festgehaltene Warnung in einem Stand, der jünger ist als
   ihr `gesehen_at`, und ist ihr Ende noch nicht erreicht, bekommt sie `aufgehoben_at` = Zeitpunkt
   dieses Stands. Taucht sie wieder auf, wird `aufgehoben_at` gelöscht. Nur Zustandswechsel
   schreiben, sonst bliebe das Änderungslog des Spiegels alle 5 min in Bewegung.
   **Ersetzt** ist eine aufgehobene Warnung, wenn eine später gesehene desselben Ereignisses in
   derselben Warnzelle zeitlich überlappt oder an sie anschließt; dann steht nur die neuere da.
4. **Antwort**: `warnungen.abgelaufen` als eigene Liste (auch bei `ausfall` und `kein_ort`; fehlt,
   solange der Verlauf leer ist, damit ältere Clients und Fixtures unberührt bleiben): Ende
   verstrichen oder aufgehoben, ohne Ersetzte, die zuletzt beendete zuerst (Schlüssel
   `aufgehoben_at`, sonst `ende`). `daten` bleibt bei den gültigen; Kopfmarke, Unwetteralarm, Zähler
   und Lagebericht ändern sich nicht. Die Einträge tragen zusätzlich `aufgehoben_at` und
   `warnzelle`.
5. **Ortswechsel** (Frage 3): Alles bleibt. Weicht die Warnzelle einer abgelaufenen Warnung von
   der heutigen ab, steht ihr Name an der Warnung.
6. **Frontend**: Die Gruppe „Abgelaufen“ nimmt die Liste des Servers und die eigenen abgelaufenen
   aus `daten` zusammen, gleiche Warnung (Kennung, sonst Stufe, Ereignis, Beginn, Ende) nur einmal.
   Eine aufgehobene steht mit „aufgehoben um …“, eine abgelaufene mit „abgelaufen um …“. Ohne Netz
   kommt die Liste mit dem vorgehaltenen Stand (`einsatz-wetter` in `LAGEBILD_OFFLINE`). Die Gruppe
   steht auch bei „Stand unbekannt“, weil ihr Inhalt nicht vom Abruf abhängt.
7. **Spiegel und Aufbewahrung**: gespiegelt (Kategorie Lage), Log- und Schutz-Trigger aus
   `spiegel::art::trigger_sql`. Keine Personendaten, keine eigene Datenkategorie; die Zeilen
   fallen mit dem Einsatz (CASCADE) und bleiben in der Schwärzung erhalten wie `einsatz_pegel`.
8. **Einsatzakte** (Frage 4): nicht in diesem PR, Folgeaufgabe.

## Verworfen

- Eigener Server-Takt für alle laufenden Einsätze: lückenlos, ruft die Quelle aber auch ohne
  Nutzer ab.
- ETB-Eintrag je Warnung: brächte Akte, Spiegel und Archiv mit, füllt das ETB aber mit Fassungen
  der Quelle.
- Abgelaufene in `daten` mischen: jeder Verbraucher müsste selbst filtern.
- `zuletzt_gesehen_at` je Abruf fortschreiben: schriebe jede Warnung alle 5 min neu.
