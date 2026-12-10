# Arbeitsmodus: Lagekarte und ETB ohne Rahmen bearbeiten (LLH-2305)

Zunder: https://zunder.rubeen.dev/#/aufgabe/sbovli29qfluqltexaj0kbwi · Route `entwurf` (E1, E3:
Rahmen und Sprungpalette, Regel in `frontend/AGENTS.md`).

## Absicht

Ruben am 01.12.2026: Die Lagekarte im Einsatz soll sich „herausgelöst“ bearbeiten lassen, als
„Zen-Modus“, ausdrücklich nicht als Browser-Vollbild, und dasselbe gern auch für das ETB. Heute
nehmen Rail (90 px), Modulpanel (rund 240 px), Suche, Hilfe, Benutzermenü und Ortspfad Platz weg,
der beim Zeichnen auf der Karte oder beim Mitschreiben im ETB fehlt.

Der Rahmen trägt dabei Sicherheitsrelevantes: die Alarmzentrale und die Alarmzone (Sofortmeldung,
Unwetter), die Verbindung (ohne Netz, Live getrennt), die Übungsmarke und die Uhr. Ein Modus, der
das ausblendet, wäre ein Rückschritt, selbst wenn er sonst funktioniert (Anti-Ziel).

## Ziele, Nicht-Ziele

- **Ziel:** Ein Schalter macht den Einsatzrahmen schlank. Lagekarte und ETB bekommen die gewonnene
  Breite. Alles, was einen Zustand mit Handlungsbedarf zeigt, bleibt sichtbar und bedienbar.
- **Ziel:** Der Modus steht in der Adresse. Damit übersteht er ein Neuladen, und über „im neuen
  Tab öffnen“ (Strg/⌘+↵ in der Palette, Mittelklick) lässt er sich auf einen zweiten Bildschirm
  legen.
- **Nicht-Ziel:** Browser-Vollbild, ein Portal über der App wie das Großbild, ein eigener Rahmen
  oder ein eigenes Fenster mit eigener Route.
- **Nicht-Ziel:** Lagekarte ohne Einsatz. Der Aufwand ist nicht klein, und Ruben hat am 10.12.2026
  entschieden, sie nicht hier zu bauen. Nachzug: LLH-2574.
- **Nicht-Ziel:** Weitere Module. Der Mechanismus hängt an einem Merkmal der Modul-Registry;
  freigeschaltet werden zunächst nur `lagekarte` und `etb`.

## Wege (abgestimmt am 10.12.2026)

| Weg | Was er kostet | Ergebnis |
| --- | --- | --- |
| **A. Schalter im Einsatzrahmen** | `EinsatzLayout` blendet Teile aus; Alarmzone, Bänder, Verbindung bleiben echt | **gewählt** |
| B. Hülle wie das Großbild (`GrossbildFlaeche`) | Portal über allem, App dahinter `inert`: Dialoge, Popups und Menüs der Seite hängen per Portal am `body` und wären gesperrt, das Bearbeiten bräche. Alarme nur als Zahl | verworfen |
| C. Eigenes Fenster mit eigenem Rahmen | neuer Rahmen mit Fehlergrenze, Sprunglink, Alarmzone, Kopf; doppelte Pflege | verworfen, A deckt das zweite Fenster über die Adresse ab |

Seitenkopf: **bleibt, ohne Ortspfad** (gewählt). Der ETB-Kopf trägt Zähler, Ordnung und Aktionen,
die Lagekarte ihre Aktionen. Ihn mit der Kopfzeile zu einer Zeile zu verschmelzen hätte mehr Höhe
gebracht, aber `EinsatzSeite` umgebaut.

Erreichbar: **Knopf im Seitenkopf und Befehl in der Sprungpalette**, kein eigenes Tastenkürzel
(gewählt). Esc scheidet als Ausweg aus: Esc beendet schon das Zeichnen auf der Karte und die
Erfassung im ETB.

## Was der Modus zeigt

![Lagekarte heute, mit Einstiegsknopf](bilder/sbovli29/lagekarte-vorher.png)
![Lagekarte im Arbeitsmodus](bilder/sbovli29/lagekarte-arbeitsmodus.png)
![ETB heute, mit Einstiegsknopf](bilder/sbovli29/etb-vorher.png)
![ETB im Arbeitsmodus](bilder/sbovli29/etb-arbeitsmodus.png)
![ETB im Arbeitsmodus ohne Netz: die Störung steht im Kopf](bilder/sbovli29/etb-arbeitsmodus-ohne-netz.png)

Die Bilder sind in der echten App nachgestellt (Elemente per Skript ausgeblendet, der Knopf ist
ein Platzhalter). Wortlaut und Symbol des Knopfs legt die Umsetzung fest.

| Teil des Rahmens | Im Arbeitsmodus |
| --- | --- |
| Betriebszeile (App) | bleibt |
| Kopfleiste: Menüknopf (unter `lg`), Statuspunkt, Einsatznummer, Führung, Übungsmarke, Einsatzname | bleiben; der Name bleibt der Wechsler |
| Kopfleiste: Eingänge, Alarmzentrale, Verbindung (`SyncAnzeige`), „Anmeldung endet“, Uhr | bleiben |
| Kopfleiste: Suchfeld, Hilfe „?“, Benutzermenü, Wortmarke | **weg**; die Palette bleibt über Strg/⌘+K offen |
| Kopfleiste: „Arbeitsmodus verlassen“ | **neu**, letzte Zelle rechts |
| Übungsband, Alarmzone, alle Bänder (Notübernahme, Modulfreigaben, Spiegel, Helfer, iOS-Push) | bleiben unverändert |
| Rail, Modulpanel | **weg** |
| Seitenkopf | bleibt mit Titel, Meta und Aktionen; der **Ortspfad entfällt** |
| Inhalt | nimmt die frei gewordene Breite; `FensterRahmen` misst wie bisher |

Unter `lg` stehen Rail und Panel ohnehin im Drawer „Navigation“. Dort bleibt der Menüknopf, damit
der Weg in andere Module nicht verloren geht.

## Verhalten

1. **Einstieg über die Adresse, Zustand im Tab** (Nachtrag 10.12.2026, Rückfrage in Zunder
   beantwortet): `?arbeitsmodus=1` auf Lagekarten- und ETB-Pfad (Builder `mitArbeitsmodus` in
   `routing/deeplinks.ts`) schaltet ein. Der Rahmen merkt sich Einsatz und Modul im
   `sessionStorage` des Tabs und räumt den Parameter weg (apply-then-clean wie jeder Auftrag).
   Dauerhaft in der Adresse ging nicht: das ETB baut sie beim Filtern neu, die Lagekarte räumt
   ihre Aufträge. Neuladen und „im neuen Tab öffnen“ behalten den Modus; wer die Adresse mitten im
   Modus kopiert, bekommt ihn nicht mit.
2. **Gilt nur für freigeschaltete Module:** Merkmal an `ModulEintrag` (Vorschlag
   `arbeitsmodus: true`) für `lagekarte` und `etb`. Auf anderen Modulen ignoriert der Rahmen den
   Parameter.
3. **Verlassen:** Der Knopf „Arbeitsmodus verlassen“ entfernt den Parameter (`replace`). Wer in
   ein anderes Modul wechselt (Link im ETB, Wechsler, Palette), verlässt den Modus, weil der
   Parameter zur Seite gehört und nicht mitwandert.
4. **Einstieg:** Knopf „Arbeitsmodus“ im Seitenkopf von Lagekarte und ETB, **ab `lg`** (darunter
   gibt es nichts zu gewinnen). In der Sprungpalette je eine Zeile „Lagekarte im Arbeitsmodus“ und
   „ETB im Arbeitsmodus“, Gruppe „Ansichten“. Angeboten werden sie bei `istModulFreigegeben` des
   Zielmoduls, auch für Nur-Lesende (der Modus ist eine Ansicht, kein Schreibweg). Sie stehen
   **nicht** im Modulpanel (sie wären dort zwei Marken ohne Mehrwert). Strg/⌘+↵ öffnet im neuen
   Tab.
5. **Kopfhöhen und Kleben:** Die Rahmenquellen ändern sich nicht (Betriebszeile, Kopf,
   Übungsband, Alarmzone). `--lfh-kopf-oben` und `--lfh-rahmen-oben` werden weiter gemessen, nicht
   gerechnet.
6. **Fokus:** Nach dem Einstieg und nach dem Verlassen liegt der Fokus auf dem Gegenknopf, damit
   die Tastatur nicht im entfernten Teil hängt. Der Sprunglink zum Inhalt bleibt.
7. **Tab-Titel:** unverändert (`useDokumentTitel`).

## Verhältnis zum Bestand

- **Großbild** (Lagebild, Lagebesprechung): bleibt die Fläche zum *Ansehen* im Raum (Portal,
  Element-Vollbild, große Schrift). Der Arbeitsmodus ist der Platz zum *Bearbeiten* am Bedienplatz.
  Keine gemeinsame Hülle (Weg B).
- **Seitenfenster des ETB** (`etb/seitenfenster.ts`): das Blättern der Liste, unberührt.
- **Lagemonitor**: nur Anzeige auf eigenem Gerät, unberührt.

## Regel, die entsteht

Ein Absatz in `frontend/AGENTS.md` unter „Rahmen“: *Arbeitsmodus*. Er hält fest, was der Modus
ausblendet und was nie (alles mit Zustand oder Handlungsbedarf), dass der Parameter in der Adresse
bleibt, und dass ein Modul ihn über das Registry-Merkmal bekommt. Ein Wächtertest prüft am
`EinsatzLayout`, dass im Modus Alarmzentrale, Verbindung, Uhr, Übungsmarke, Alarmzone und Bänder
gerendert werden und Rail und Panel nicht.

## Prüfung

- Einheitentests am `EinsatzLayout` (Modus an und aus, Modul ohne Merkmal ignoriert den Parameter).
- Palette: Zeilen nur bei Freigabe, Ziel mit Parameter.
- e2e: Lagekarte im Modus, Zeichnen einer Figur, Störung (offline) im Kopf sichtbar, Verlassen
  per Knopf; ETB im Modus, Erfassen mit Enter.
- Anwenderdoku: Abschnitt in den Kapiteln Lagekarte und ETB (Mitänderungsregel
  `docs/anwender/AGENTS.md`).

## Dem Builder überlassen

Name des Parameters und des Registry-Merkmals, Symbol des Knopfs, ob der Einstieg im
Seitenkopf als eigener Knopf oder im ⋮ steht (Zwei-Handlungen-Regel der Bedien-Leitlinie), die
genaue Zellform von „Arbeitsmodus verlassen“ in der Kopfleiste.
