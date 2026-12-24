# Ansichten für den Prototyp bauen

Wegwerf-Prototyp: er zeigt Aussehen und Bedienung, kein Produktcode. Kein Framework, kein Build. Quelle der Wahrheit für Bausteine: `teile.js` (jede Funktion hat einen Kommentar mit Signatur), Rahmen: `rahmen.js`, Übungslage: `daten.js`, Muster: `a-kern.js`, Aussehen: `../app.css`.

## Aufbau einer Datei

```js
(() => { // alles in einer Hülle: Namen auf oberster Ebene stoßen sonst zusammen
  const MATERIAL = [ … ]; // eigene Beispieldaten, passend zur Übungslage
  Object.assign(TUN, { 'material.ausgeben': (id) => { … buche('…', [art, 'Einsatzleitung', 'Text'], () => zurueck); } }); // Handlungsname beginnt mit der Seite
  seite('material', { bereich: 'Kräfte', name: 'Material', form: 'Bestand', heute: 'material', schreib: true, haupt: () => ['Material ausgeben', 'material.ausgeben'], mehr: [['Drucken oder als PDF', 'gehe|druck']], inhalt: () => `…`, akte: (id) => ({ z, titel, neben, inhalt, fuss }) });
})();
```

- `heute` ist der Name des Bildes `../bilder/h-<name>.webp` der heutigen App (nur setzen, wenn die Datei da ist).
- `linie`: 'voll' nur Überblick und Termine, sonst weglassen (flach); 'keine' für Zählfläche, Einrichtung, Zugang, Anzeige, Verwaltung, Dokument. `schreib: false` auf Personen-, Chat- und Infotelefon-Seiten.
- `ganz: true` für Flächen bis an den Rand (Karte). `rahmen`: 'app' (Vorgabe), 'verwaltung', 'geraet' (mit `stelle: 'Ausgabe Gesamtschule'`), 'ohne' (Zugang mit Klasse `zugang`, Wand mit Klasse `wand` und `wand: true, geraet: 'wand'`). `geraet: 'tablet'` legt ein Gerät fest.
- `W[id]` hält Eingaben, `A[id]` am Ort geänderte Angaben, `S` den Zustand. `gehe|seite:akte` öffnet eine Akte im Seitenplatz. Nach jeder Handlung wird neu gemalt.
- Eine Handlung kann einen CSS-Selektor zurückgeben, auf den der Fokus geht.
- Am Handy (`schmal()`) wird die Haupttaste unten angezeigt, der Seitenplatz füllt den Schirm.

## Regeln, die jede Ansicht hält

1. **Der Inhalt entscheidet die Form** (siehe `bausteine.md`, Abschnitt 6: Form und Haupttaste je Ansicht). Erst was eine Handlung braucht, dann der Bestand. Offene Sachen stehen oben und nennen Grund und Alter.
2. **Höchstens eine blau gefüllte Taste** zu jedem Zeitpunkt. Sie nennt Verb und Ding („Stromerzeuger ausgeben“, nie „Speichern“, „OK“, „Weiter“).
3. **Rot nur**, wenn Warten schadet und niemand sich kümmert. **Gelb**: beachten, noch Zeit. In Ordnung: farblos. Kümmert sich jemand: umrandet (`stand(ton, wort, true)`). Nie rote Tasten. Farbe nie ohne Wort. Fehlendes ist `stand('fehlt', …)`, ohne Farbe.
4. **Bedienbar hat einen Rahmen oder ist blau**, Auskunft ist neutral. Ecken sind hart. Gleichartiges ist eine Tabelle mit ausgerichteten Spalten (`liste`, `zeile`, `tabelle`). Keine Karten in Karten, keine Kartenraster, kein Schatten, kein Verlauf, kein farbiger Balken am Rand, keine Riesenzahlen.
5. **Eingeben am Ort** oder im einen Seitenplatz, kein Fenster darüber. Übernommen wird mit Taste oder Enter. Unumkehrbares: `taste(…, {frage, ja})`.
6. **Jede Handlung quittiert** über `buche(…)` (mit Eintrag im Tagebuch, wenn ein Mensch die Lage geändert hat) oder `melde(…)`, mit Rückweg, wo es fachlich geht. Nichts Lesendes erzeugt einen Eintrag.
7. **Namen von Betroffenen nie ins Tagebuch**, nur die Nummer. Wand ohne Personen und Adressen.
8. **Wörter:** Deutsch, kurz, sachlich. Überschriften benennen („Offen 6“), sie erzählen nicht. Keine Anrede (weder Du noch Sie), keine Großbuchstaben-Etiketten, keine Mittelpunkt- oder Pfeilketten, kein Gedankenstrich als Trenner. Uhrzeit vierstellig ohne Doppelpunkt (1858), Dauer „42 min“. „Hilfsstelle“, „Nachfordern“, „Auftrag erteilen“, „Quittieren“ (Auftrag), „Empfang bestätigen“ (Meldung), „Gesehen“ (nur Alarm), „Erinnerung“, „Ich übernehme das“.
9. **Ziele wachsen mit der Hand.** Keine festen Pixelhöhen, Maße aus `var(--b)`, `var(--ziel)`, `var(--a)`. Nichts rollt quer außer Zeitplan, Tafel und breiter Tabelle in ihrem eigenen Kasten; am Handy wird aus einer Tabelle eine Liste.
10. **Stimmige Zahlen.** Gleiche Tatsache, gleiche Zahl auf jeder Seite; aus `daten.js` rechnen, nicht abschreiben.

## Festgelegte Übungslage (für alle gleich)

Mittwoch 23.12., 1858, Beginn 1530. UHS Turnhalle: 8 warten, 5 von 5 Plätzen frei (R-009 SK I wartet seit 1816). 12 Betroffene, 4 ohne Verbleib. 19 Kräfte in 11 Einheiten. Gesamtschule: 71 untergebracht, Kapazität 150. Evakuierung Mühlbachweg: 96 von 120 (geschätzt), 1 Haushalt weigert sich. Pegel Mühlbach 412 cm, stagniert, Meldestufe 2 ab 380, Stufe 3 ab 450. Nachforderungen: 2 RTW von 1804 ohne Antwort; Betreuungsgruppe Kreis zugesagt, trifft 1945 ein (9 Kräfte). Lagebesprechung 1918. Ablösung Rettungsstaffel 2028. Vermisst: ein Mädchen, 8 Jahre, Wohnhaus Mühlbachweg 12, Suche Fläche 1 Ostufer (läuft, Rückmeldung überfällig), Fläche 2 Westufer (ohne Befund). KTW 85-2 Ausfall. Sofortmeldung Nr. 166 von 1706 bestätigt, niemand bearbeitet sie. Sporthalle Nord: 14 Personen eingetroffen (Meldung 1856). Am Platz: S. Beispiel, ELW 1, S3. Weitere erfundene Namen nur nach dem Muster Muster/Beispiel/Probe/Platzhalter.

## Seiten und Akten, auf die andere zeigen

`auftraege:neu` (Auftrag erteilen, leer), `nachforderungen:rtw`, `fahrzeuge:<Kennung>` (Schlüssel aus FZ), `hilfsstelle` (UHS Turnhalle), `lagebesprechung`, `uebergabe`, `druck`, `vermisste`, `meldungen`, `bereitstellung`, `abloesung`, `evakuierung`, `einrichtung`, `einsaetze`, `profil`, `anmelden`, `lagemonitor`, `ausgabe`, `koppeln`, `v-stand`.

## Prüfen

`node pruefe.cjs <Bilderordner> seite seite:akte …` malt jede Ansicht am Führungsplatz (Dämmerung, Maus), am Tablet (Nacht, Handschuh) und am Handy (Tag, Finger), misst Überlauf, Kontrast, Zielgröße, Haupttasten, Schriftgröße und fehlende Handlungen und legt Bilder ab. „Ziel fehlt“ für eine Seite, die ein anderer baut, ist kein Fehler.
