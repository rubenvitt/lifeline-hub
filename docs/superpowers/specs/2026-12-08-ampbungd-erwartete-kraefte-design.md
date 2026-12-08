# Angeforderte Kräfte vor dem Eintreffen zeigen (LLH-2295)

Zunder: https://zunder.rubeen.dev/#/aufgabe/ampbungdb6m6fff5ttradi8p
Größe: mittlere Änderung im Frontend (ein reiner Kern, ein Block, drei Seiten, eine Kachel),
Doku in vier Kapiteln. Kein Server-Anteil: den Schritt „Eintreffen buchen“ baut LLH-2296.
Lösungsweg am 08.12.2026 mit Ruben abgestimmt (Zunder-Rückfrage, alle Empfehlungen gewählt).

## Absicht

Ruben am Kapitel „Fahrzeuge“ (30.11.2026): Fahrzeuge, die über eine Nachforderung zu einem
Bereitstellungsraum kommen, sieht man erst, wenn sie da sind und übernommen wurden. Er möchte sie
schon vorher bei den Kräften sehen und dort direkt anbieten bekommen, sie in den Einsatz zu holen.

Heute steht eine zugesagte oder unterwegs gemeldete Kraft nur im Modul Nachforderungen. In der
Kräfteübersicht gibt es die Kachel „Zulauf“ (LLH-1384, `kraefte/zulauf.ts`) mit einer Zahl und
einer Notiz; sie springt ins Modul Nachforderungen. Einheiten und Fahrzeuge zeigen nichts.

## Ziele

1. Kräfteübersicht, Einheiten und Fahrzeuge zeigen, was erwartet wird, mit Stufe, erwartetem
   Eintreffen und Ziel, klar getrennt von dem, was da ist.
2. Von der erwarteten Zeile aus lässt sich das Eintreffen in einem Schritt buchen.
3. Stärke, Kennzahlen „Einheiten“, „Kräfte“, „Fahrzeuge“, Filter, Sichten und „Braucht
   Aufmerksamkeit“ bleiben unverändert.

## Nicht-Ziele

- Kein neuer Server-Schritt in dieser Aufgabe: Route `POST …/resource-requests/{nid}/arrival`
  und Dialog `nachforderungen/EintreffenModal.tsx` baut LLH-2296 (Absprache der Threads vom
  08.12.2026). Diese Aufgabe öffnet den Dialog nur.
- Keine Unterscheidung Kraft/Material an der Nachforderung (kein neues Feld, keine Migration).
- Angeforderte Nachforderungen (ohne Zusage) erscheinen nicht: ein Bedarf ist kein Zulauf
  (LLH-1384 D2).
- Kein Eintrag in Abschnitte-Spalten, Seitenblick, Meldeblatt-Druck oder Lagebericht.

## Anti-Ziele

- Eine zweite Rechnung der Menge: Menge und Überfälligkeit kommen aus denselben Regeln wie die
  Kachel „Zulauf“ (`zulauf.ts`) und das Board (`istUeberfaellig`).
- Eine erwartete Zeile, die in eine Zahl der Seite eingeht (Stärke, Zähler im Kopf, Filterzahl,
  Datensicht-Treffer).

## Entscheidungen

**D1 Ort (Ruben: Block unter der Liste).** Ein eigener Block `kraefte/ErwartetBlock.tsx` direkt
unter der Liste, vor „Entlassen“: Augenbraue „Erwartet“ mit Zahl der Zeilen, offen (nicht
eingeklappt wie „Entlassen“, denn Erwartetes ist aktive Lage). Auf der Kräfteübersicht steht er
in beiden Darstellungen (Liste und Abschnitte) unter der Sicht. Ohne Zeile steht nichts da. Nicht
im Druck (`kraefte-no-print` bzw. Druckregel der Seite).

**D2 Stufen (Ruben: zugesagt und unterwegs).** Erwartet ist eine Nachforderung im Status
`zugesagt` oder `unterwegs` mit Restmenge > 0; Restmenge wie `zulauf.ts`: `anzahl` (ohne Anzahl 1)
minus übernommene Einheiten (`einheit_ids`). Der Kern `kraefte/erwartet.ts` teilt sich diese
Regel mit `zulauf.ts` (eine exportierte Funktion, kein Abschreiben).

**D3 Zeilen je Seite (Ruben: Fahrzeuge und Einheiten nur mit „Wer“).**
- *Kräfteübersicht:* eine Zeile je Nachforderung: „2× RTW“, „Wer: 83-1, 83-2“ (falls angegeben),
  Stufe als Wort („zugesagt“, „unterwegs“), „Eintreffen 1129“ in der Zeitdarstellung des Geräts
  bzw. nichts ohne Angabe, „überfällig“ in Rolle Achtung mit Wort, Ziel („→ BR Nord“,
  „→ Abschnitt Nord“, Freitext). Folge wie die Notiz der Kachel: nach Eintreffen, ohne Zeit
  danach, unterwegs vor zugesagt.
- *Fahrzeuge und Einheiten:* nur Nachforderungen mit Rufnamen der Zusage; je Rufname, der noch
  keine verknüpfte Einheit trägt, eine Zeile („Rotkreuz Musterstadt 83-1 · RTW · unterwegs ·
  Eintreffen 1129 · → BR Nord“). Welche Rufnamen offen sind, bestimmt die vorhandene Regel
  `einheitenVorbelegung` (`nachforderungen/einheitUebernahme.ts`); ist die Einheitenliste nicht
  lesbar, die ersten Rufnamen bis zur Restmenge. So steht „2000× Sandsäcke“ ohne Rufnamen nur in
  der Kräfteübersicht.
- Namen von Raum und Abschnitt nur aus deren Modulen (wie die Karte); nicht lesbar: das Ziel
  entfällt, nie eine Kennung.

**D4 Handlung (Ruben: LLH-2296 baut, 2295 nutzt).** Je Zeile der Knopf „Eintreffen buchen“: er
öffnet `EintreffenModal` von LLH-2296 mit der Nachforderung (Rufnamen und Ziel belegt der Dialog
selbst vor). Ohne Schreibrecht im Einsatz (`darfImEinsatzSchreiben`, `einsatz/schreibrecht.ts`) oder ohne
bedienbares Modul Nachforderungen (`istKeyFreigegeben`) steht der Knopf gesperrt mit Kurzgrund
(M16). Im ⋮ der Zeile „Zur Nachforderung“ (`nachforderungenPfad(…,
{ nachforderung })`, der vorhandene Link-Auftrag hebt die Karte hervor). Nach dem Buchen wandert
die Kraft über die Live-Ereignisse in die Liste darüber; die Zeile verschwindet.

**D5 Kachel „Zulauf“.** Ihr Ziel wird der Block auf derselben Seite statt des Moduls
Nachforderungen: `kraefteuebersichtPfad(…, { erwartet: true })`, ein Link-Auftrag
(`routing/useLinkAuftrag`, einmal je Verlaufseintrag) rollt den Block in Sicht und räumt die
Adresse. Zahl und Notiz der Kachel bleiben, wie sie sind.

**D6 Quelle, Freigabe, Zustand.** Dieselbe Abfrage wie Board und Kachel
(`einsatzKeys.nachforderungen`, live über das Ereignis `nachforderung`); auf Einheiten und
Fahrzeuge neu abonniert, nur mit Freigabe des Moduls Nachforderungen (sonst fehlt der Block, wie
heute die Kachel). Laden: nichts; Fehler: der Block zeigt den Fehlerzustand des Paneels mit
„Neu laden“, nie eine leere Liste.

**D7 Getrennt von der Stärke.** `erwartet.ts` wird von keiner Stärke-, Zähl- oder Filterrechnung
gelesen (wie `zulauf.ts`, D3 dort). Ein Test hält fest, dass Kennzahlen und Treffer der Liste mit
und ohne erwartete Nachforderung gleich sind.

**D8 Doku.** Kapitel `meldebild` (Kräfteübersicht), `einheiten`, `fahrzeuge` und `nachforderung`
bekommen den Ablauf „Erwartete Kräfte sehen und Eintreffen buchen“ bzw. den Satz im Hintergrund;
Bilder über die Bilder-Specs der Kapitel (Übungslage Starkregen trägt schon zugesagte RTW und
Betreuungsgruppe mit „Wer“).

## Abhängigkeit und Reihenfolge

Die Umsetzung von D1–D3, D5–D7 hängt nicht an LLH-2296 und beginnt sofort. D4 braucht
`EintreffenModal`: Ist LLH-2296 bei Fertigstellung noch nicht in `alpha`, wird dieser Branch auf
den von LLH-2296 gestapelt und der PR nennt die Abhängigkeit; er geht erst nach LLH-2296 in
`alpha`. Ändern sich dort Namen oder Props, gilt der Stand von LLH-2296.

LLH-2294 (Neuentwurf Kräfteübersicht/Einheiten/Personal) läuft parallel und entwirft nur. Der
Block ist eine eigene Komponente mit eigenem Kern, damit ein späterer Umbau ihn übernehmen kann.

## Prüfung

- Vitest: Kern `erwartet.ts` (Stufen, Restmenge, Rufnamen gegen verknüpfte Einheiten, Folge,
  überfällig), Block (Zeilen, gesperrter Knopf, Fehlerzustand, kein Block ohne Zeilen), Seiten
  (Block da, Zahlen unverändert, Kachel springt zum Block).
- e2e: eine Spec, die eine zugesagte Nachforderung mit Ziel Raum anlegt, sie in Kräfteübersicht
  und Fahrzeugen als erwartet sieht und über „Eintreffen buchen“ einbucht (nach LLH-2296).
- Bilder der Änderung hell/dunkel in PR und Thread.
