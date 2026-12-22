<!-- Freigegeben von Ruben am 21.12.2026 in Zunder (LLH-2640): Variante A, alle leeren Listen in drei PRs, ohne Schreibrecht gesperrte Kacheln mit Grund, Band „unterwegs“ ja. -->

# LLH-2640 · Leere Listen im Einsatz: ein Einstieg, der hilft

Stand 21.12.2026, freigegeben. Grundlage: alpha `ed6b9aa9`.

## Befund

Ruben zeigte die leere Materialliste. Dort sieht man „0 einsatzbereit · 0 im Einsatz · 0 Ausfall“,
ein Suchfeld, „Spalten“ und acht Spaltenköpfe. In der Tabelle steht nur „Noch kein Material
disponiert“. Die Knöpfe zum Anlegen stehen oben rechts im Seitenkopf, weit weg vom Blick.

Bestand aller leeren Listen im Einsatz (rund 40 Stellen):

- **Nur Text, keine Handlung (die Hälfte):** Material, Fahrzeuge (Liste und FMS-Tableau),
  Kräfte → Personen, Betroffene, Dokumente, Tiere, Schäden, Evakuierungsbezirke, Meldungen,
  Nachforderungen, Ablösung, Erinnerungen, Infotelefon, Funkplan. Bei den `Datensicht`-Listen
  stehen dazu Suche, „Spalten“ und Spaltenköpfe über nichts.
- **Mit einem Knopf (`SeitenLeer`):** Kräfte-Tafel, ETB, Aufträge, Befehle, Chat, Lageberichte,
  Betreuung, UHS, BR, Verpflegung, Gefahren, Lagemeldungen, Abschnitte. Betreuung und BR sind das
  beste Muster: keine Tabelle, keine Nullen, ein Knopf, ohne Schreibrecht gesperrt mit Grund.
- **Die besten Quellen liegen brach.** Gerade die Listen mit einer echten Quelle zeigen keine
  Handlung: Material (Lagerbestand, Einheiten-Vorlagen mit Beladung), Fahrzeuge (Bestand),
  Personal (Stamm), Dokumente (QR-Eingang für Externe), Verpflegung („Tag aus Vorlage“ steckt
  unter „Weitere“), Schichtplan („Schichtplan einlesen“).

## Was im Einsatzfall wirklich hilft

1. **Der nächste echte Schritt, nicht ein Satz.** Wer eine leere Liste öffnet, will etwas
   hineinbringen. Der Leerzustand zeigt die zwei oder drei Wege, auf denen im Einsatz tatsächlich
   etwas in diese Liste kommt, in der Reihenfolge, in der sie vorkommen.
2. **Mit Zahl aus der Quelle.** „43 Posten verfügbar“, „3 Vorlagen mit Beladung“, „2
   Nachforderungen unterwegs“: Die Zahl sagt, ob sich der Weg lohnt, ohne Erklärtext (Regel
   LFH-1078 bleibt: kein Satz erklärt Bedienung).
3. **Was schon unterwegs ist.** Offene Nachforderungen des Moduls stehen als Band darunter, mit
   dem Sprung „Eintreffen buchen“.
4. **Kein Rauschen über nichts.** Solange die Gesamtmenge leer ist, entfallen Suche, „Spalten“,
   Spaltenköpfe und Nullzähler. Sie kommen mit der ersten Zeile. Ein Filter, der alles
   ausblendet, bleibt wie heute („Keine Treffer für die gewählten Filter“ mit Rückweg).
5. **Groß genug für Handschuh und Tablet.** Ganze Kacheln sind die Trefferfläche.

## Varianten (Beispiel Material)

**A · Startfläche mit Einstiegskacheln (Empfehlung).** Ein Paneel im Fugenraster: Augenbrauen-
Quadrat, Titel „Noch kein Material im Einsatz“, darunter zwei bis drei Kacheln, durch Haarlinien
getrennt. Die erste ist die Hauptaktion (blaue Oberkante). Jede Kachel hat Icon, Verb und eine
Mono-Zahl aus der Quelle. Darunter das Band „unterwegs“. Am Handy werden die Kacheln zu Zeilen.
Bilder: `bilder/vlcwfavc/variante-a-dark.png`, `-light`, `-handy-dark`, `-handy-light`.

**B · Ein Knopf und Nebenwege.** Wie `SeitenLeer` heute, nur mit Icon und zwei Textlinks darunter.
Klein im Umbau, aber ohne Zahlen, und der Knopf wiederholt nur den Seitenkopf.
Bild: `bilder/vlcwfavc/variante-b-dark.png`.

**C · Schnellgriff.** Die leere Liste ist gleich die Auswahl: ein Suchfeld über dem Lager und die
häufigsten Posten mit „+ Disponieren“ je Zeile, die anderen Wege als Links darunter. Am
schnellsten, wenn die Quelle eine Liste ist (Material, Fahrzeuge, Personal). Für Module ohne
Quelle passt es nicht, und es braucht je Modul eigene Arbeit.
Bild: `bilder/vlcwfavc/variante-c-dark.png`.

A und C lassen sich später verbinden: Die Hauptkachel „Aus dem Lager disponieren“ kann das
Suchfeld aus C tragen. Das wäre ein zweiter Schritt.

## Einstiege je Modul (Variante A)

| Modul | Kachel 1 (Haupt) | Kachel 2 | Kachel 3 | Band |
|---|---|---|---|---|
| Material | Aus dem Lager disponieren · n Posten verfügbar | Einheit aus Vorlage bilden · n Vorlagen mit Beladung | Ad-hoc erfassen | n Nachforderungen Material unterwegs → Eintreffen buchen |
| Fahrzeuge | Aus dem Bestand disponieren · n einsatzbereit | Einheit aus Vorlage bilden · n Vorlagen mit Fahrzeugen | Ad-hoc-Fahrzeug | Nachforderungen Fahrzeuge |
| Kräfte-Tafel | Einheit bilden · n Vorlagen | Personal disponieren · n im Stamm | Fahrzeuge disponieren | Nachforderungen Kräfte |
| Kräfte → Personen | Personal disponieren · n im Stamm | Einheit aus Vorlage bilden | Ad-hoc-Person | Nachforderungen Kräfte |
| Betroffene | Betroffene erfassen | Vermisst melden | PASS-Liste / CSV einlesen | – |
| Dokumente | Dokument ablegen | QR-Code für Externe | – | n im Eingang |
| Verpflegung | Tag aus Vorlage anlegen (wenn Vorlage da) | Zeitfenster anlegen | Stelle anlegen | – |
| Ablösung | Schicht beginnen · n Einheiten ohne Schicht | Schichtplan einlesen | Blöcke erzeugen | – |
| Nachforderungen | Nachforderung anlegen | – | – | – |
| Meldungen, Tiere, Schäden, Bezirke, Erinnerungen | die eine Anlegen-Handlung des Seitenkopfs | ggf. „Vermisst melden“ (Tiere) | – | – |

Module, die heute schon einen Knopf haben (ETB, Aufträge, Befehle, Chat, Lageberichte, Betreuung,
UHS, BR, Gefahren, Lagemeldungen, Abschnitte), bekommen denselben Baustein mit ihrer einen Kachel,
damit alle leeren Listen gleich aussehen.

## Baustein

- Neuer Baustein `SeitenAnfang` neben `SeitenLeer` in `components/SeitenZustand.tsx`: `titel`,
  `einstiege` (1 bis 3, der erste ist Haupt), je Einstieg `label`, `icon`, `zahl`/`zahlWort`
  (optional), `pfad` oder `onClick`, `gesperrt`; dazu `unterwegs` (Band, optional).
- `Datensicht` bekommt `anfang`: Ist die Gesamtmenge leer und keine Einschränkung aktiv, steht
  der Anfang an Stelle von Werkzeugleiste, Suche, „Spalten“ und Tabelle. `leerText` bleibt für
  Nebenlisten (Detailseiten, Paneele), dort ändert sich nichts.
- Seiten blenden ihre Nullzähler (z. B. `MaterialVerdichtung`) bei leerer Gesamtmenge aus, wie
  die Betreuung schon heute („Ohne Stelle keine Nullen“).
- Zahlen kommen aus Abfragen, die die Seite ohnehin lädt (Material: `poolQuery`, Nachforderungen)
  oder aus einer kleinen zusätzlichen (Einheiten-Vorlagen). Eine unbekannte Zahl steht als „—“,
  nie als 0; die Kachel bleibt bedienbar.
- Seitenkopf-Knöpfe bleiben. Die Regel „genau eine Primäraktion“ gilt je Seitenkopf; die
  Startfläche steht im Inhalt.
- Design System: neue Karte im Generator, danach neu veröffentlichen.
- Doku: betroffene Bilder in `docs/anwender/bilder/` neu erzeugen, Schulungsdeck prüfen.

## Ohne Schreibrecht

Empfehlung: Die Kacheln stehen gesperrt da, der Grund in wenigen Wörtern einmal darunter
(„Nur Ansicht · keine Schreibrechte im Modul Material“), wie bei der Betreuung heute. Wer liest,
sieht, was hier hineingehört und warum er es nicht tun kann.

## Schnitt (nach Freigabe)

- **PR 1:** Baustein `SeitenAnfang`, `Datensicht.anfang`, Material als erstes Modul, Design-System-Karte, Tests.
- **PR 2:** Fahrzeuge, Kräfte-Tafel, Personen, Betroffene, Dokumente, Verpflegung, Ablösung.
- **PR 3:** übrige Listen und die vorhandenen `SeitenLeer`-Knöpfe auf den Baustein, Doku-Bilder.

## Fragen an Ruben

1. Welche Gestaltung? (A empfohlen)
2. Welcher Umfang? (alle leeren Listen in drei PRs empfohlen)
3. Ohne Schreibrecht: Kacheln gesperrt mit Grund (empfohlen) oder nur Titel mit „Nur Ansicht“?
4. Das Band „unterwegs“ mit offenen Nachforderungen: ja (empfohlen) oder weglassen?

## Nachträge aus der Umsetzung (PR 1)

- **Band „erwartet“ ohne Sparte.** Eine Nachforderung kennt keine Sparte Material oder Kräfte,
  `art` ist Freitext; erst das Eintreffen entscheidet, als was sie gebucht wird. Das Band zählt
  deshalb alle zugesagten und unterwegs befindlichen Nachforderungen mit Restmenge (dieselbe Regel
  wie der Block „Erwartet“ der Kräfteseiten) und heißt „n Nachforderungen erwartet“. Sein Knopf
  „Eintreffen buchen“ führt auf die Nachforderungen.
- **Gemerkte Suche über leerer Gesamtmenge.** Im Klientmodus schneidet sie nichts; die
  Startfläche steht trotzdem. Im Servermodus steht sie nur ohne Einschränkung.
- **„Ad-hoc erfassen“** statt „Ad-hoc-Material“ auf der Kachel, damit Kachel und Kopfknopf zwei
  Namen tragen.
- **Weg über die Vorlage** nur mit freiem Modul Einheiten und mindestens einer Vorlage mit
  Beladung; er öffnet „Einheit bilden“ und nennt die Sperre des Moduls Einheiten selbst.
