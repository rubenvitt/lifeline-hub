# LLH-2294 Kräfte, Einheiten und Personal als ein Zusammenhang

Stand 08.12.2026 · Canvas: https://claude.ai/artifact/JoSiMrVWVcxwrHLEhNUTKk · Bilder: `docs/design/2026-12-08-kraefte-einheiten-personal/`

## Warum

Ruben am Leitfaden (30.11.): Kräfteübersicht und Einheiten sind „sooo unverständlich für Anwender“, die Personalverwaltung fraglich. Am 08.12. bestätigt: auch die Liste mit Seitenblick aus LLH-2241 überzeugt nicht („Liste und Layout der List-Items“). Heute verteilen sich die Antworten auf drei Seiten (Kräfteübersicht, Einheiten, Personal) mit drei Listen derselben Kräfte. Wer im Einsatz wissen will, wer wo ist und wer frei ist, muss die Gliederung im Kopf zusammensetzen.

## Ziele

Eine Seite **„Kräfte“** beantwortet die sechs Fragen der Führung (Ruben 08.12., alle sechs gewählt):

1. Wer ist da?
2. Wer ist frei?
3. Wer hat sich nicht gemeldet?
4. Einheit bilden und umgliedern.
5. Einem Abschnitt geben.
6. Ablösen und entlassen; wer kann was (Qualifikation).

**Nicht-Ziele:** Fahrzeuge-Modul, Material-Modul, Ablösung/Schichtplan, Druck des Kräftebaums und Übernahme in den Lagebericht bleiben, wie sie sind. Es ändert sich kein Datenmodell und keine Regel der Zeitachse.

**Anti-Ziele:** Es darf keine vierte Liste derselben Kräfte entstehen. Auch eine Tafel, die bei 20 Einheiten unlesbar wird, oder Ziehen als einziger Weg wäre ein Fehlschlag.

## Entscheidungen von Ruben (08.12.)

- Richtung **A + B kombiniert**: Die Lagetafel (A) ist die Seite „Kräfte“, ein Klick auf eine Einheit öffnet den Arbeitsplatz (B).
- Die Personalliste wird die **Ansicht „Personen“ in Kräfte** und ist keine eigene Seite mehr.
- **Fükw zuerst, Tablet mitdenken**: Ziehen hat überall einen Weg ohne Ziehen, und die Tablet-Fassung folgt.

Verworfen wurde C (Fragen zuerst): Diese Variante bietet kein Gesamtbild. Ihre Fragen stehen jetzt als Zeile oben in A.

## Aufbau

### Seite „Kräfte“ (Route `kraefteuebersicht` bleibt, Bild `a-lagetafel.png`)

- **Kopf:** Titel, Stärke `F/UF/M//Σ`, Zahl der Einheiten und Fahrzeuge. Ein Umschalter wählt die Ansicht **Tafel · Personen · Verlauf** (Verlauf = LLH-2297). Daneben stehen „+ Einheit bilden“, „Personal disponieren“ und „Drucken“, im ⋮ „In Lagebericht übernehmen“.
- **Fragezeile:** sechs Felder mit Wort und Zahl: Wer ist da · Wer ist frei · Ohne Rückmeldung · Ablösung fällig · Ausfall · Erwartet. Ein Klick hebt die Treffer auf der Tafel hervor und blendet den Rest gedämpft ab. Nichts verschwindet, damit nichts springt (Prüfliste 12). Ein zweiter Klick hebt das auf. Die Zahlen kommen aus denselben Kernen wie heute: Hinweise und Einstufung aus `kraefte/meldebild/hinweise.ts` und `buildEinstufungen`, Zulauf bzw. Erwartet aus `kraefte/erwartet.ts` (LLH-2295).
- **Tafel:** eine Spalte je Einsatzabschnitt in der Reihenfolge der Abschnitte, Unterabschnitte als Zwischenkopf in der Spalte. Die Spalte „Ohne Abschnitt“ steht vorn und nur, wenn sie etwas enthält: Einheiten ohne Abschnitt, „Nicht eingeteilt“ (Personen ohne Einheit), „Erwartet“ und „nicht übernommen“. Spalten haben eine Mindestbreite von 280 px; bei vielen Abschnitten rollt die Tafel waagerecht, der Spaltenkopf bleibt stehen.
- **Karte je Einheit:** Zeichen, Name, Stärke; darunter Lage und Auftrag. Hinweise stehen in Wort und Farbe, jeder mit seinem Ausweg (LLH-2274). Es folgt je Fahrzeug eine Zeile mit Kennung, FMS-Status und Besatzung (Kurzname, EF markiert), dann „ohne Fz“ für Personen ohne Fahrzeug, am Fuß Rückmeldung und ⋮. Eine Untereinheit im selben Abschnitt sitzt eingerückt in ihrer Karte; steht sie in einem anderen Abschnitt, hat sie dort eine eigene Karte mit „aus <Einheit>“, wie heute bei der Stärke.
- **Umgliedern:** Eine Person lässt sich auf eine andere Karte oder ein Fahrzeug ziehen, eine Karte in eine andere Spalte (= Abschnitt geben). Ohne Ziehen gehen dieselben Schritte über das ⋮ der Karte („Abschnitt ▸“, „Unterstellen unter …“) bzw. der Person („In Einheit …“). Jeder Schritt quittiert mit „Rückgängig“ (Bild `e-umgliedern.png`).
- **Änderungen anderer** warten hinter dem Sammelbanner, solange der Zeiger auf der Tafel steht (`useZuflussSchleuse`).
- **Entlassen und Auflösen** gehen über das ⋮ und je eine Rückfrage mit einem Satz zur Folge (Prüfliste 4).

### Arbeitsplatz einer Einheit (Route `einheiten/{id}`, Bild `b-arbeitsplatz.png`)

- Links steht die Gliederung in der Reihenfolge der Tafel mit Farbpunkt und Wort für Hinweise, darunter „Erwartet“.
- In der Mitte steht die Einheit: Kopf, dann vier Felder (Abschnitt, Unterstellt, Stärke Ist/Soll, Dienst). Darunter liegen die Reiter **Besatzung · Angaben · Material · Zeitachse**. „Angaben“ nimmt die heutigen Paneele der Einheitenseite auf (Kopfdaten, Funk, Telefon, Zeichen, Gerät). Die Besatzung zeigt je Fahrzeug die Personen mit Qualifikation, dazu die Zeile „Qualifikation“ mit Soll, wo es eins gibt. Unten stehen „Untereinheit bilden“, „Ablösen“, „Entlassen“ und „Zur Tafel“.
- Rechts stehen die Personen: Suche, Filter (Frei, Alle, Qualifikationen, Pause). Eine freie Person trägt „→ <Einheit>“ als Hauptknopf; ziehen lässt sie sich auch.
- Der Arbeitsplatz ersetzt `EinheitDetailPage` und die Gliederungstabelle von `EinheitenPage`. „Einheiten“ in der Navigation führt auf die Tafel.

### Ansicht „Personen“ (Bild `d-personen.png`)

- Sie hat dieselbe Fragezeile; ein Klick filtert hier die Tabelle.
- Die Tabelle ist nach Einheit gruppiert, „Ohne Einheit“ zuerst. Spalten: Name, Qualifikation, Einsatzfunktion, Fahrzeug, Status, Im Einsatz (mit Einstufung in Wort). Ausgeblendet und einblendbar: Träger, Ruhe, Bemerkung, Abschnitt.
- Ein Klick auf den Namen öffnet die Ansicht der Person wie heute.
- Sie ersetzt `PersonalPage`; `personal` leitet auf `kraefteuebersicht?ansicht=personen` um.

### Tablet (Skizze `f-tablet.png`)

Die Spalten rollen waagerecht mit Seitenmarke. Griffe sind ≥ 48 px, Zeilen ≥ 40 px, und die Fragezeile hat drei Felder. Statt Ziehen gibt es nur den Menüweg. Die Handschuh-Dichte folgt im eigenen Umbau.

## Rechte und Module

- Die Tafel braucht die Freigabe des Moduls Einheiten. Ohne die Freigabe von Personal zeigen die Karten nur die Stärke, keine Namen; „Personen“ ist dann gesperrt mit Grund.
- Lesen und Schreiben folgen den heutigen Rollen; Umgliedern dürfen Einsatzverwaltung und Führungspersonal.

## Prüfliste Einsatztauglichkeit (Entwurf; je Umbau-PR am Code zu belegen)

| # | Verdikt | Beleg / Ziel |
|---|---|---|
| 1 Treffläche | erfüllt im Entwurf | Knöpfe 32 px, ⋮ 28 px mit freiem Umkreis; Tablet 48 px |
| 2 Handschuh-Modus | offen → Umbau 5 | Dichtestufe Handschuh für Tafel und Arbeitsplatz |
| 3 Rückmeldung vor Server | erfüllt im Entwurf | Umgliedern optimistisch mit Quittung, Rückgängig |
| 4 Zweite Handlung | erfüllt | Entlassen, Auflösen mit Rückfrage; Umgliedern umkehrbar |
| 5 Kontrast | zu messen | Farben nur aus Rollen; Gedämpft-Zustand ≥ 4,5 : 1 halten |
| 6 Nicht nur Farbe | erfüllt | Jeder Hinweis mit Wort; Rand nur zusätzlich; „lang“ an der Dauer |
| 7 Eine Farbe, eine Bedeutung | erfüllt | Blau = Bedienung/Auswahl, Rot = Ausfall/überfällig, Gelb = Achtung, Grün = frei |
| 8 Helligkeitsregler | nicht anwendbar | App-weit, nicht Teil dieser Seite |
| 9 Kritisches im Blickfeld | erfüllt | Fragezeile oben, Hinweise an der Karte oben |
| 10 Alarmbudget | erfüllt | Keine neuen Alarme, nur Anzeigen aus bestehenden Kernen |
| 11 Warnverhalten | erfüllt | Kein Blinken |
| 12 Kein Sprung | erfüllt im Entwurf | Fragezeile dämpft statt ausblenden; Sammelbanner |
| 13 Fokus nie verdeckt | zu prüfen | Spaltenkopf sticky in der Tafel, nicht über Karten |
| 14 Tabellenseite | erfüllt (Personen) | Kopf fix, Name fix, Spalten umschaltbar mit Zähler |
| 15 Erfassungsmaske | nicht anwendbar | Bilden/Disponieren nutzen die bestehenden Dialoge |

## Umbau in eigenen Aufgaben (nach Freigabe anlegen)

1. Seite „Kräfte“ mit Tafel und Fragezeile, nur lesend; ersetzt Liste und „Abschnitte“ aus LLH-2241, mit Seitenblick-Aufgaben aus der Karte.
2. Umgliedern auf der Tafel: Ziehen und Menüweg, Abschnitt geben, Unterstellen, Quittung mit Rückgängig, Sammelbanner.
3. Arbeitsplatz der Einheit: ersetzt Einheitenseite und Gliederung, mit Personen rechts.
4. Ansicht „Personen“ in Kräfte: ersetzt die Seite Personal, dazu Navigation und Weiterleitungen.
5. Tablet und Handschuh-Dichte für Tafel und Arbeitsplatz.
6. Kapitel `meldebild`, `einheiten`, `personal` neu schreiben, Bilder und Leitfaden nachziehen.

Abhängigkeiten: 1 vor 2 und 3; 4 unabhängig; 5 nach 1–3; 6 je PR mitziehen. Die Kerne `kraefte/erwartet.ts` (LLH-2295) und der Verlauf (LLH-2297) ziehen als Bausteine in die neue Seite um.

## Dem Umbau überlassen

- Genaue Spaltenbreiten, die Kürzung von Namen auf der Karte und ab wann eine Karte „Besatzung zugeklappt“ zeigt.
- Wie das Ziehen technisch gebaut wird (dnd-kit oder native), solange der Menüweg gleichwertig ist.
