---
titel: Karte ohne Einsatz
gruppen: [alle]
reihenfolge: 490
quellen: [frontend/src/karte/KartePage.tsx, frontend/src/karte/KartenZeichnen.tsx, frontend/src/karte/Skizzen.tsx, frontend/src/karte/SkizzeKartePage.tsx, frontend/src/karte/zeichnungsStart.ts, frontend/src/pages/lagekarte/zeichnungsAblage.ts, src/routes/skizze.rs, crates/lifeline-fachmodule/src/skizze/zugriff.rs, crates/lifeline-fachmodule/src/skizze/repo.rs, frontend/src/components/AppLayout.tsx, frontend/src/command-palette/befehle.ts, frontend/src/pages/lagekarte/MarkerSuche.tsx, frontend/src/pages/lagekarte/FachebenenAbschnitt.tsx, frontend/src/pages/lagekarte/useFachebenen.ts, frontend/src/pages/lagekarte/MessSteuerung.tsx, src/routes/ort_suche.rs]
---

## Überblick

Die Karte ohne Einsatz zeigt eine Grundkarte mit Ortssuche, [Fachebenen](fachebenen.md),
Messen und der eigenen Position, ohne dass ein Einsatz offen ist. Sie dient zum Nachschlagen, zur
Vorplanung und zur Vorbereitung von Übungen. Jedes angemeldete Konto kann sie öffnen.

Gezeichnet wird mit denselben Werkzeugen wie auf der [Lagekarte](lagekarte.md): Absperrbereich,
Absperrgrenze, Sperrgebiet, freie Skizze und freie taktische Zeichen. Was hier entsteht, legt man
als **Skizze** ab, öffnet es später wieder und bringt es bei Bedarf in einen laufenden Einsatz
oder in eine Planung (Kapitel [Vorplanung](vorplanung.md)).

## Abläufe

### Einen Ort suchen

1. In der Kopfleiste „Karte“ wählen, oder in der Sprungpalette „Karte“ eingeben.
2. Im Feld „Ort suchen“ eine Adresse eingeben und mit Enter suchen. Eine Koordinate erkennt das
   Feld schon beim Tippen und bietet sie unter „Koordinate“ an.
3. Einen Treffer antippen. Die Karte fliegt hin und setzt eine Suchnadel; „Suchnadel entfernen“
   unten an der Karte nimmt sie wieder weg.

### Fachebenen einblenden

1. In der Leiste unter „Fachebenen“ eine Gruppe aufklappen und eine Ebene antippen.
2. Einen Punkt oder eine Fläche der Ebene auf der Karte antippen. Die Leiste zeigt die Angaben der
   Quelle; „Schließen“ führt zurück zur Ebenenliste.

### Eine Strecke oder Fläche messen

1. Rechts an der Karte „Messen“ antippen.
2. Unten „Strecke“, „Fläche“ oder „Radius“ wählen und die Punkte auf der Karte setzen.
3. „Abschließen“ beendet die Figur, „Neu messen“ beginnt eine neue, „Beenden“ oder Esc beendet
   das Messen.

### Zeichnen und als Skizze ablegen

1. Rechts an der Karte „Zeichenwerkzeuge“ antippen und eine Art wählen, oder über „Zeichen“ ein
   taktisches Zeichen setzen. Gezeichnet wird wie auf der Lagekarte.
2. Sobald etwas auf der Karte liegt, stehen oben „Ablegen“ und „Verwerfen“.
3. „Ablegen“ antippen, einen Namen eingeben und mit „Ablegen“ bestätigen. Die Skizze öffnet sich;
   jede weitere Änderung speichert sofort.

Bis zum Ablegen bleibt die Zeichnung nur in diesem Fenster: Ein Wechsel auf eine andere Seite der
App behält sie, Neuladen oder Schließen verwirft sie (der Browser fragt vorher nach).

### Eine Skizze öffnen

1. Auf der Karte ohne Einsatz in der Leiste „Skizzen“ aufklappen. Dort stehen die eigenen und die
   für die Organisation geteilten Skizzen, zuletzt geänderte zuerst.
2. Einen Eintrag antippen. Die Skizze öffnet sich mit allen Zeichnungen im Bild; „Karte“ im
   Ortspfad führt zurück. Wer die Karte schon beim Laden verschiebt, behält seinen Ausschnitt.

### Eine Skizze teilen, umbenennen oder löschen

1. Die Skizze öffnen und oben das Menü ⋮ antippen.
2. „Für die Organisation teilen“ macht die Skizze für alle Konten der Organisation lesbar;
   „Nicht mehr teilen“ nimmt das zurück.
3. „Umbenennen“ ändert den Namen, „Skizze löschen“ entfernt sie nach einer Rückfrage mit allen
   Zeichnungen.

### Eine Skizze in einen Einsatz oder eine Planung übernehmen

1. Im Menü ⋮ der Skizze „In Einsatz übernehmen“ oder „In Planung übernehmen“ wählen.
2. Den Einsatz oder die Planung auswählen und „Übernehmen“ antippen.
3. Die Lagekarte des Einsatzes oder die Karte der Planung öffnet sich mit den übernommenen
   Zeichnungen.

Im Einsatz landen die Zeichnungen auf allen Kartenansichten, das Einsatztagebuch vermerkt die
Übernahme mit Namen und Anzahl. Die Skizze selbst bleibt unverändert und lässt sich erneut
übernehmen.

## Hintergrund

### Wer eine Skizze sieht und ändert

Eine Skizze gehört dem Konto, das sie abgelegt hat. Ohne Teilen sieht sie nur dieses Konto, auch
kein Admin. Geteilt lesen und übernehmen sie alle Konten der Organisation; ändern, teilen und
umbenennen bleibt beim Ersteller. Eine geteilte Skizze darf zusätzlich der Admin löschen.

In einen Einsatz übernimmt nur, wer dort die Lagekarte bearbeiten darf; in eine Planung nur, wer
planen darf, und nur in eine Planung, die noch nicht übernommen ist. Gekoppelte Geräte sehen
keine Skizzen. Skizzen bleiben, bis jemand sie löscht; je Konto sind es höchstens 200, je Skizze
höchstens 500 Flächen und Linien und 500 freie Zeichen.

### Was die Karte ohne Einsatz nicht kann

Ohne Einsatz gibt es keine Objekte, Gefahrengebiete, Evakuierungsbezirke, Stände und keine
Drohnenlage, denn all das gehört zu einem Einsatz. Die Wahl der Kartengrundlage und der Ebenen gilt nur, solange die Seite
offen ist; die Kartenansichten der Lagekarte bleiben davon unberührt.

### Ortssuche

Die Adresssuche fragt den Geocoder der eigenen Organisation, ohne Einsatz ohne bevorzugte
Umgebung. Sie gilt für jedes angemeldete Konto, ein gekoppeltes Gerät sucht hier nicht. Die
Suche teilt Takt und Zwischenspeicher mit der Ortssuche im Einsatz; ist sie ausgelastet, sagt
die Liste das und bietet einen neuen Versuch an.
