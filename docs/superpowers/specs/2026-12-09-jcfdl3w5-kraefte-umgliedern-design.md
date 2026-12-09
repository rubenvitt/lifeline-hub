# LLH-2541 Umgliedern auf der Kräfte-Tafel

Stand 09.12.2026 · Zunder: https://zunder.rubeen.dev/#/aufgabe/jcfdl3w58fwdmy0pozyc69dd · baut auf
LLH-2540 (Tafel, PR #2103) · Rahmen: freigegebener Entwurf LLH-2294
(`2026-12-08-zdjft09h-kraefte-einheiten-personal-design.md`, Abschnitt „Umgliedern“, Bild
`docs/design/2026-12-08-kraefte-einheiten-personal/e-umgliedern.png`).

## Warum

Die Tafel aus LLH-2540 beantwortet „wer ist wo“, ändern lässt sich darauf noch nichts. Wer im
Einsatz eine Person in eine andere Einheit gibt oder eine Einheit einem Abschnitt, muss heute auf
die Einheitenseite oder die Gliederung der Abschnitte. Die Führung soll das dort tun, wo sie das
Bild sieht: auf der Tafel, mit der Maus am Fükw-Platz und ohne Ziehen per Menü und Tastatur.

## Ziele

1. **Person umgliedern:** auf eine andere Karte (in die Einheit, ohne Fahrzeug) oder auf eine
   Fahrzeugzeile (in dessen Einheit und auf das Fahrzeug) ziehen; ohne Ziehen über ihr Menü
   „In Einheit …“. Auf „Nicht eingeteilt“ ziehen bzw. „Aus Einheit lösen“ macht sie frei.
2. **Abschnitt geben:** Karte in eine andere Spalte ziehen; ohne Ziehen ⋮ „Abschnitt ▸“.
3. **Unterstellen:** ⋮ „Unterstellen unter …“ (auch „Keiner Einheit unterstellen“).
4. **Quittung mit Rückgängig** nach jedem Schritt, optimistische Anzeige vorher.
5. **Entlassen …** und **Auflösen …** im ⋮ der Karte, je mit Rückfrage und Folgesatz.

**Nicht-Ziele:** Fahrzeuge oder Material zwischen Einheiten ziehen (bleibt auf der
Einheitenseite bzw. dem Arbeitsplatz LLH-2542). Einheit bilden. Tablet-Griffe und
Handschuh-Dichte (LLH-2544). Doku (LLH-2545).

**Anti-Ziele:** Ziehen als einziger Weg. Eine Karte, die unter dem Zeiger wegspringt, weil
andere gleichzeitig ändern. Ein Rückgängig, das jemand anderem still etwas wegnimmt.

## Was schon da ist

- Person in Einheit: `PUT …/units/{eid}/personnel/{ep}` (Schreibrecht Einheiten), hängt um,
  ETB-Zeile mit voriger Einheit. Lässt `fahrzeug_id` stehen: wer so umgehängt wird, sitzt
  weiter auf dem Fahrzeug der alten Einheit (Raster zeigt „fremd“).
- Person auf Fahrzeug: `PUT …/vehicles/{ef}/crew/{ep}` (Schreibrecht Fahrzeuge), setzt nur
  `fahrzeug_id`. Zwei Routen, zwei ETB-Zeilen, kein gemeinsamer Riegel.
- Abschnitt und Unterstellen: `PATCH …/units/{eid}` mit `abschnitt_id` bzw.
  `ueber_einheit_id` und `erwartet` (Feld-CAS, LLH-1831/LLH-1945). Untereinheiten ohne
  eigenen Abschnitt erben den der Obereinheit (`abschnittDerEinheit`).
- Auflösen: `DELETE …/units/{eid}` (unumkehrbar, LLH-1079).
- Entlassen gibt es je Person, Fahrzeug, Material (`…/stand-down`, Rücknahme 10 min über
  `…/stand-down/undo`, LLH-2325), nicht für eine ganze Einheit.
- Ziehen: `@dnd-kit/core` mit `ZugPointerSensor` (Vorbild `pages/einsatzabschnitte/GliederungDrag.tsx`,
  LFH-1212), Schleuse und Sammelbanner stehen auf der Tafel schon (`useZuflussSchleuse`).
- Rechte: Führungspersonal und Einsatzverwaltung haben Schreibrecht in allen Modulen; eigene
  Rollen über die Rechtematrix (LLH-2282). Keine neue Berechtigung.

## Ansätze

**A — Person in einem Schritt umsetzen (empfohlen).** Neue Route
`PUT /api/incidents/{id}/personnel/{ep_id}/placement` mit `{ unit_id, vehicle_id, expected:
{ unit_id, vehicle_id } }`: setzt Einheit und Fahrzeug in einer Transaktion, eine ETB-Zeile
(„Tim Exempel → Betreuungsgruppe (19-1)“), 409 `veraltet`, wenn der Stand nicht mehr
`expected` ist. Ein Fahrzeug muss zur Ziel-Einheit gehören; ohne `vehicle_id` geht die Person
vom alten Fahrzeug, wenn es nicht zur Ziel-Einheit gehört. Rückgängig = dieselbe Route mit
vertauschten Werten, also ein sicherer Riegel. Recht: Einheiten; ändert sich das Fahrzeug,
zusätzlich Fahrzeuge.

**B — Bestehende Routen nacheinander aus dem Client.** Kein Server-Anteil, aber zwei ETB-Zeilen
je Schritt, halbe Stände bei Abbruch dazwischen und ein Rückgängig ohne Prüfung, ob die Person
noch dort steht (verletzt „Rückgängig nimmt nichts woanders weg“).

Abschnitt geben und Unterstellen brauchen keinen neuen Server-Weg (PATCH mit `erwartet`).

**Entlassen einer ganzen Einheit** gibt es noch nicht; drei Wege:

- **E1 (empfohlen):** Neue Route `POST …/units/{eid}/stand-down`: in einer Transaktion jede
  aktive Person, jedes Fahrzeug und jedes Material der Einheit und ihrer Untereinheiten in der
  Karte entlassen (je wie die Einzelroute: Zeitachse, Vorzustand, BR-Austritt), danach die
  Einheit auflösen, eine ETB-Zeile. Rückgängig 10 min für die entlassende Person über
  `…/stand-down/undo`: alles zurück, Einheit wieder aktiv. Das ist eine bewusste Ausnahme zu
  „eine aufgelöste Einheit wird nicht reaktiviert“ (LLH-1079), nur für diese Auflösung, wie
  LLH-1922 bei der Person.
- **E2:** wie E1, aber ohne Rückgängig: Rückfrage reicht; zurück holt man Kräfte einzeln über
  den Block „Entlassen“. Weniger Server, keine Regeländerung.
- **E3:** Entlassen der ganzen Einheit als eigene Folgeaufgabe; hier nur Auflösen.

## Entwurf (Empfehlung A + E1)

**Bedienung auf der Karte**

- Jeder Name auf der Karte und unter „Nicht eingeteilt“ ist ein Bedienziel; Klick oder Enter
  öffnet sein Menü: „In Einheit …“, „Aus Einheit lösen“ (nur mit Einheit), „Ansehen“. „In Einheit …“
  öffnet eine Auswahl mit Suche, Einheiten nach Abschnitt in Tafel-Reihenfolge, je Einheit
  „ohne Fahrzeug“ und ihre Fahrzeuge. Drei Schritte: Name → In Einheit … → Ziel.
- ⋮ der Karte (Bild `e-umgliedern.png`): Öffnen · Abschnitt ▸ (Untermenü mit Haken am aktuellen,
  „Ohne Abschnitt“ zuletzt) · Unterstellen unter … · Rückmeldung erfassen · Ablösung planen ·
  Trenner · Entlassen … · Auflösen … (rot). Abschnitt in zwei Schritten.
- Ziehen nur mit der Maus (`ZugPointerSensor`, Zugschwelle, damit ein Klick die Karte weiter
  öffnet): Person am Namen, Karte am Kopf. Ziele: Karte (Person → Einheit), Fahrzeugzeile
  (Person → Fahrzeug), Spalte bzw. Unterabschnitt (Karte → Abschnitt), „Nicht eingeteilt“
  (Person → frei). Ein gültiges Ziel rahmt sich in Blau; deutsche Ansagen wie `DRAG_ANSAGEN`.
  Kein Ziehen Karte auf Karte (Unterstellen nur per Menü, damit kein Fehlwurf umgliedert).
- Abschnitt geben ändert nur die Einheit der Karte; eingesteckte Untereinheiten ohne eigenen
  Abschnitt wandern mit (Erbe), solche mit eigenem bleiben und stehen dort mit „aus …“.

**Quittung und Rückgängig**

- Optimistisch: der Cache von Einheiten bzw. Personal wird vor der Antwort umgestellt, bei
  Fehler zurückgesetzt; der Grund steht am Seitenhinweis (`SeitenHinweise`), 409 `veraltet`
  zeigt den Dialog „Zwischenzeitlich geändert“ wie die übrigen Wege ohne offenes Feld (LLH-1945).
- Quittung als stehende Zeile über der Tafel (`<Was> → <Wohin> · Rückgängig`), bis zur nächsten
  Umgliederung oder 10 min, statt des 6-s-Toasts: wer zieht, schaut auf die Tafel, nicht in die
  Ecke. Rückgängig schickt den Gegenschritt mit dem neuen Stand als `expected`; scheitert er,
  steht der Grund in der Zeile.
- Rückgängig nach Entlassen (E1) über dieselbe Zeile, Frist und Person wie LLH-2325.

**Schleuse:** Ein eigener Schritt rückt die Karte sofort (eigene Handlung, kein Banner); Änderungen
anderer warten wie bisher hinter dem Sammelbanner, solange Zeiger, Fokus, ein Zug oder ein Dialog
auf der Tafel sind.

**Rückfragen**

- Entlassen: „Betreuungsgruppe entlassen?“ · „3 Personen und 19-1 verlassen den Einsatz.“ (Zahlen
  und Kennungen aus der Karte, Material als „und 2 Materialposten“) · Knopf „Entlassen“.
- Auflösen: „Betreuungsgruppe auflösen?“ · „3 Personen und 19-1 werden frei, 1 Untereinheit rückt
  eine Ebene hoch.“ · Knopf „Auflösen“. Unumkehrbar, kein Rückgängig.

**Rechte:** Ohne Schreibrecht Einheiten fehlen Ziehen und die Umgliederungs-Einträge (Menüs
zeigen sie gesperrt mit Grund, M16); Fahrzeugziele nur mit Schreibrecht Fahrzeuge.

## Prüfliste Einsatztauglichkeit (Ziel dieses PRs)

- **3 Rückmeldung vor Server:** optimistisch, Quittung sofort.
- **4 Zweite Handlung:** Umgliedern umkehrbar; Entlassen und Auflösen mit Rückfrage.
- **12 Kein Sprung:** Schleuse hält fremde Änderungen; eigene Handlung rückt nur ihre Karte.
- **1 Treffläche:** Name als Knopf mit Mindesthöhe der Dichte, ⋮ wie bisher.

## Dem Bau überlassen

Genaue Form der Auswahl „In Einheit …“ (Modal mit Liste wie `ZuordnenAuswahl` oder Popover),
Zugschwelle, Darstellung der Ziehvorschau, Name des Hooks für die Quittungszeile.
