# Kräfteübersicht verständlich: Einheitenliste, Abschnittssicht, Seitenblick

Zunder: LLH-2241 (`c51heg4ubg6flxenndbol50b`) · Stand 30.11.2026 · Status: freigegeben (Ruben, 30.11.2026)

Befund mit Bildern und die drei Ausgangsentwürfe: `/mnt/project-files/LLH-2241/` (`befund.md`,
`entwurf.md`, `ist/`), Canvas https://claude.ai/artifact/7GX8Hm53PusuBg2svUWJ1g.

## Absicht

Ruben, 30.11.2026: „Mega unübersichtlich und komplett unverständlich … so kann ich das nicht
ausliefern.“ Die Seite zeigt heute den ganzen Kräftebaum (Einheit, Fahrzeug, Person, Material,
Beladung) als gleich hohe Tabellenzeilen mit acht Spalten, darüber ein Statusband, das Zustände wie
„gemischt 2“ zählt. Wer sie öffnet, muss sich die Antworten aus Spalten zusammensuchen.

Einsatzerfahrung gibt es noch nicht. Angenommene Fragen an die Seite, in dieser Rangfolge:

1. Lagevortrag: Was habe ich, wo, wie stark?
2. Laufender Betrieb: Wer ist frei oder ohne Auftrag?
3. Wo hakt es? Fahrzeug nicht einsatzbereit, Materialausfall, Rückmeldung überfällig oder nie.
4. Was kommt noch (Zulauf)?
5. Selten: Wer sitzt auf welchem Fahrzeug, was ist geladen?

## Ziele

- Fragen 1 bis 4 auf dem ersten Bildschirm beantworten, ohne Vorwissen über Kürzel.
- Die Einheit ist die Zeile. Fahrzeuge, Personen und Material erst auf Wunsch.
- Zwei Sichten auf dieselben Einheiten: **Liste** (Entwurf A) und **Abschnitte** (Entwurf B).
- Was hakt, steht gesammelt oben und führt mit einem Klick zur Einheit.

## Nicht-Ziele

- Kein Backend, keine Migration, keine neue Fachlogik: alle Werte gibt es heute im Frontend.
- Druck und „In Lagebericht übernehmen“ ändern sich nicht im Inhalt.
- Einheiten-Seite, Lagebild, Überblick, Lagemonitor bleiben unberührt.

## Anti-Ziele

- Ein Bild, das ruhiger aussieht, aber einen Ausfall oder eine überfällige Rückmeldung versteckt.
- Zahlen, die eine Lage behaupten, die nicht geladen ist (Sperre, Laden, Fehler bleiben wie in
  LLH-1462 sichtbar, nie als 0).
- Erklärtexte in der Oberfläche (`frontend/AGENTS.md`, „Texte: zeigen statt erklären“).

## Ansätze

Drei Entwürfe lagen vor (Canvas):

- **A · Einheitenliste mit Hinweisen und Seitenblick:** Kennzahlen, „Braucht Aufmerksamkeit“, flache
  Einheitenliste mit fünf Spalten, Detail einer Einheit rechts.
- **B · Nach Abschnitten:** Spalten je Einsatzabschnitt mit Karten je Einheit.
- **C · Liste und Detail:** schmale Liste links, eine Einheit ganz rechts.

Gewählt (Ruben, 30.11.2026): **A und B, beide direkt.** C gefällt, passt aber nicht als eigene
Seite; sein Gewinn (die ganze Einheit auf einen Blick) geht in den Seitenblick von A ein.

## Entscheidungen

### D1 · Aufbau der Seite

Von oben nach unten: Seitenkopf · Kennzahlenzeile · „Braucht Aufmerksamkeit“ · Werkzeugzeile ·
Sicht (Liste oder Abschnitte) · „Entlassen“ / „Aus dem Einsatz genommen“ (wie heute). Das
Statusband „Status in Zahlen“ (`Statusband`, `KlappBand seite="meldebild"`) entfällt auf dieser
Seite, ebenso Ausklappstufe, Spaltenschalter und das Filter-Popover.

### D2 · Kennzahlenzeile

Ein `Kennzahlenband` mit vier Kennzahlen, jede mit einer Notiz:

| Kennzahl | Zahl | Notiz |
| --- | --- | --- |
| Einheiten | Zahl der Einheiten (rekursiv, wie heute `einheitZeilen`) | „n frei · n ohne Auftrag“ |
| Kräfte | Σ der Stärke | `F/UF/M//Σ` mit `StaerkeSchreibweise` |
| Fahrzeuge | Zahl der Fahrzeuge | „n gebunden · n frei · n nicht einsatzbereit“ (Kategorien) |
| Zulauf | Menge aus `zulaufBand` | Einträge je Art mit Eintreffen, Ziel Nachforderungen; entfällt ohne Zulauf |

„Personal nach Status“ entfällt: es zeigte im Demo-Einsatz nur „gebunden 12“. Ein Personal-Ausfall
erscheint als Hinweis (D3). Gesperrt, Laden und Fehler je Kennzahl wie bisher im Band (`—`, `…`,
Neuladen), nie 0. Die Kopf-Meta „5 Einheiten · Stärke …“ entfällt, die Kennzahlen tragen sie.

### D3 · „Braucht Aufmerksamkeit“

Ein Paneel mit je einem Eintrag pro Einheit und Grund, Gründe aus `toenungsGruende` plus das
auslösende Mittel: „KTW 85-2 nicht einsatzbereit“ statt „1 Ausfall“, „Material: Sanitätsrucksack,
Desinfektion nötig“, „Rückmeldung überfällig, 40 min“, „Keine Rückmeldung“. Reihenfolge: Ausfall
Fahrzeug/Person, Rückmeldung, Material. Alarmrolle für Ausfall und Rückmeldung, Achtung für
Material. Klick öffnet den Seitenblick der Einheit (D6). Ohne Eintrag entfällt das Paneel ganz
(kein „alles in Ordnung“). Ab mehr als 6 Einträgen gebündelt mit „alle n zeigen“, das die
Sicht-Segmente auf „Aufmerksamkeit“ stellt. Baustein: `AlarmZeile`, wenn ihre Eintragsform passt,
sonst ein `Paneel` mit Einträgen (Entscheidung beim Bauen, Bedingung: dieselbe Alarm-Darstellung).

### D4 · Werkzeugzeile

- `SegmentUmschalter` **Liste | Abschnitte** (Gerätewahl gemerkt wie `KlappBand`, Vorgabe Liste).
- `Segmentleiste` **Alle n · Aufmerksamkeit n · Ohne Auftrag n · Frei n** (eine Leiste je Ebene).
  „Aufmerksamkeit“ = Einheiten mit einem Grund aus D3. „Ohne Auftrag“ = bisheriger Einheiten-Filter
  `ohneAuftrag`. „Frei“ = Einheitenstatus der Kategorie „verfügbar“ oder mindestens ein Fahrzeug
  in „verfügbar“. Ohne lesbare Quelle (Aufträge, Meldungen) ist das Segment gesperrt mit Grund
  (`schalterGrund` wie heute).
- Suche (Einheit, Funkrufname, Person, Material; trifft sie ein Mittel, steht seine Einheit da
  und der Seitenblick hebt den Treffer hervor), Abschnitt-Auswahl, Träger-Auswahl nur bei mehr
  als einem Träger. Gesetzte Filter als `Marke` mit Entfernen, „Filter zurücksetzen“ wie heute.
- Drucken und Lagebericht bleiben Kopfaktionen, „+ Einheit“ bleibt primär.

### D5 · Sicht Liste

`Datensicht form="tabelle"`, Zeilen nur Einheiten; Untereinheiten als Baumkinder eingerückt
(Vorgabe aufgeklappt). „Ohne Einheit“ als letzte Zeile, wenn es solche Mittel gibt. Spalten:

| Spalte | Inhalt |
| --- | --- |
| Einheit | Zeichen, Name (Link in Einheiten), darunter Typ · Abschnitt; `NichtUebernommenMarke` |
| Lage | Lagewort (D7), darunter der jüngste offene Auftrag als Link, sonst „kein Auftrag“; darunter der Hinweis aus D3 in seiner Rolle |
| Fahrzeuge | je Fahrzeug ein Status-Chip mit Funkrufname-Kurzform (letztes Wort des Funkrufnamens, voller Name als zugänglicher Name) und FMS-Code (`83-1 S4`), Ton aus der Kategorie; ab 5 Fahrzeugen 4 Chips und „+n“ |
| Kräfte | Σ, darunter `F/UF/M//Σ` klein; Obereinheit „mit Untereinheiten“ |
| Rückmeldung | „vor 12 min“ (`relativ`), überfällig „überfällig 40 min“ in Alarmrolle, nie „—“ ohne Wort; Uhrzeit im Seitenblick |

Problemzeilen: Kante links in der Rolle des Grundes statt Flächentönung. Klick auf die Zeile
(außer auf Links) öffnet den Seitenblick und markiert die Zeile. Ab `lg` in der Breite;
darunter `form="karte"` mit denselben Inhalten (Entwurf A am Handy).

### D6 · Seitenblick einer Einheit

Ein Drawer rechts („Nur ansehen: Drawer“), am Handy Vollbild. Adresse `?einheit=<id>`
(bestehende `useQueryParamSelektion`, Deeplink-Hinweis wie heute). Inhalt:

1. Kopf: Zeichen, Name, Typ, Abschnitt, Obereinheit; „In Einheiten öffnen“.
2. Zeile mit Lage, Auftrag, Kräfte `F/UF/M//Σ`, Rückmeldung (Abstand und Uhrzeit, Meldeweg),
   im Einsatz seit … (Dauer mit Einstufung, `DauerMitEinstufung`).
3. Hinweise der Einheit aus D3.
4. Fahrzeuge: je Fahrzeug Funkrufname, Typ, Status (`StatusWahl` mit Schreibrecht wie im
   FMS-Tableau, sonst `Status`), Besatzung Ist/Soll, Personen mit Stärkeposition und Funktion,
   Beladung mit Ausfall.
5. „Ohne Fahrzeug“: Personal der Einheit ohne Fahrzeug.
6. Material der Einheit mit Zustand.
7. Untereinheiten als Links (öffnen ihren Seitenblick).
8. Handstatus für Einheiten ohne Fahrzeug (heute in der Statusspalte) zieht hierher.

Namen von Personen und Fahrzeugen springen in ihr Modul wie heute (`KraeftebaumZelle`-Sprung,
Sperre mit Grund). Datenquelle: dieselben Rohlisten und `kraeftebaumKern`, kein neuer Abruf.

### D7 · Lagewort einer Einheit

Ersetzt „gemischt · 1× S3 · 1× S4“. Aus dem Einheitenstatus:

- `fahrzeuge` oder `hand`: das Statuswort („Am Einsatzort“).
- `gemischt`: das Wort des häufigsten Status unter den Fahrzeugen ohne Ausfall, bei Gleichstand
  der gebundene vor dem freien, dann die höhere FMS-Ziffer; dahinter die übrigen gezählt in
  Kleinschrift: „Am Einsatzort, 1 Fz auf Anfahrt“, „Am Einsatzort, 1 Fz frei“. Fahrzeuge in
  „nicht verfügbar“ zählen nicht ins Wort, sie stehen als Hinweis (D3).
- ohne Status: „ohne Status“.

Eine reine Funktion in `kraefte/` mit Tests; der FMS-Code bleibt am Chip in der Spalte
Fahrzeuge.

### D8 · Sicht Abschnitte

Je Einsatzabschnitt (Reihenfolge der Abschnittsliste, Abschnittsfarbe als Kante) eine Spalte mit
Kopf: Name, „n Einheiten · n Kräfte · n Fahrzeuge“. Darin je Einheit eine Karte mit den Inhalten
der Listenzeile (D5); eine Untereinheit steht als eigene Karte in IHREM Abschnitt mit „unter
<Obereinheit>“. Einheiten ohne Abschnitt in einer Spalte „Ohne Abschnitt“ am Ende, „Ohne Einheit“
als Karte dort. Das Raster bricht um statt quer zu rollen (`repeat(auto-fill, minmax(260px,
1fr))`), am Handy stehen die Abschnitte untereinander. Klick auf eine Karte öffnet denselben
Seitenblick. Segmente und Suche wirken gleich; ein Abschnitt ohne Treffer entfällt, gewählter
Abschnitt-Filter zeigt nur diese Spalte.

### D9 · Druck und Lagebericht

Der Druck bleibt das Meldeblatt von heute: der voll aufgeklappte Kräftebaum mit Druckkopf
(bisherige `Datensicht` nur unter `@media print`, `kraefteuebersichtPrint.css`). Die Auswahl
(Segment, Suche, Abschnitt, Träger) wirkt auf Druck und Lagebericht wie heute die Filter. Die
Lagebericht-Übernahme (`rendereMeldebildMarkdown`) bleibt unverändert.

### D10 · Rechte, Sperre, Laden

Alles aus LLH-1462 bleibt: gesperrte Nachbarmodule nennen ihren Grund sichtbar, Kennzahlen und
Spalten zeigen `—` oder entfallen, Laden reserviert Platz (CLS, `e2e/erstaufruf-cls.spec.ts`,
`rahmen-cls-dichte.spec.ts`). Dichte-Staffel 30/48/72 gilt für Zeilen, Chips sind keine
Bedienziele, die Zeile ist es.

## Schnitt

Zwei PRs nacheinander im selben Branch-Strang:

1. **PR 1 (A):** Kennzahlen, Aufmerksamkeit, Werkzeugzeile, Liste, Seitenblick, Lagewort,
   Druck unverändert, Kapitel `meldebild.md` und Bilder neu.
2. **PR 2 (B):** Sicht Abschnitte samt Umschalter, Kapitel ergänzt, Bild neu.

## Dem Bauenden überlassen

- `AlarmZeile` oder `Paneel` für D3 (Bedingung dort).
- Aufteilung von `KraefteuebersichtPage.tsx` (heute 1.920 Zeilen) in Teile unter `kraefte/`.
- Welche Seitentests und e2e-Specs (`meldebild-kern.ts`, `kraefte-schmal`, `meldebild-sammelbanner`,
  `rahmen-cls-dichte`, `gate1-ueberlauf`, `mono-ohne-worte`, `zeichen-kontrast`) umgeschrieben statt
  gelöscht werden; jede bisherige Zusicherung zu Sperre, Rückmeldung, Zulauf, Druck bleibt.
- Kartenform der Liste am Handy aus `Datensicht form="karte"` oder eigene Karte wie in Sicht B.

## Entschieden bei der Freigabe

- „Personal nach Status“ entfällt (D2).
- Sicht Abschnitte kommt als eigener PR nach der Liste (Schnitt).
- Beim Planen: Fahrzeugstatus im Seitenblick in PR 1 nur lesend; Statuswahl dort als Folgeaufgabe.
