# Vorgangs-Wasserfall: zeigen, wo Nachforderungen und Aufträge hängen (LLH-2360)

Zunder: https://zunder.rubeen.dev/#/aufgabe/omo56nzycsx5gb1pfp1gersn
Freigegeben von Ruben am 08.12.2026 (Zunder-Rückfrage: alle Empfehlungen und Entscheidungen).
Bildentwurf: `docs/design/2026-12-08-vorgangs-wasserfall/` (https://claude.ai/artifact/WGNYQKTPZJGScG5MnF9ozK).
Grundlage: Diagramm-Baukasten (LLH-2359, ADR-0139), Skizze A aus LLH-2252.

## Was ich im Code gefunden habe (weicht vom Ticket ab)

1. **Nachforderungen haben vier Stufen, nicht drei.** Zwischen „zugesagt“ und „eingetroffen“ steht
   „unterwegs“ (`unterwegs_at`). Eine Rücknahme leert den Zeitstempel der verlassenen Stufe
   (`src/nachforderung/repo.rs`, LLH-1247) – zurückgenommenes „Eingetroffen“ (LLH-1539) zeigt die
   Phase also von selbst wieder offen, ohne Sonderfall.
2. **Die Auftragskette im Ticket gibt es so nicht.** `angenommen_at` und `erledigt_at` sind
   Zeilenstand der **Helfer-App je Empfänger** (LLH-2154), nur bei Helfer-Empfängern gefüllt.
   `quittiert_at` ist die **Empfangsquittung** (je Empfänger) und kommt früh, nicht am Ende.
   Die Kette des Auftrags selbst ist: erteilt → (Quittung je Empfänger) → in Bearbeitung →
   vollzogen → abgenommen, Abbruch „aufgehoben“ (`erteilt_at`, `quittiert_at`, `in_arbeit_at`,
   `vollzogen_at`, `abgenommen_at`, `aufgehoben_at`).
3. Zwischenschritte dürfen fehlen: „Vollzug melden“ geht ohne „Bearbeitung beginnen“, Quittungen
   können ausbleiben, Altbestand hat Lücken.

## Vorschlag Phasen

**Nachforderung** (eine Zeile je Nachforderung):

| Phase | von → bis | Wort in Legende/Ablesung |
|---|---|---|
| 1 | angefordert → zugesagt | bis Zusage |
| 2 | zugesagt → unterwegs | bis Abmarsch |
| 3 | unterwegs → eingetroffen | unterwegs |

Abgelehnt oder zurückgezogen: die Zeile endet dort, rechts statt Dauer das Wort („abgelehnt“).

**Auftrag** (eine Zeile je Auftrag, nicht je Empfänger):

| Phase | von → bis | Wort |
|---|---|---|
| 1 | erteilt → letzte Quittung (alle Empfänger) | bis Quittung |
| 2 | Quittung → in Bearbeitung | bis Beginn |
| 3 | in Bearbeitung → vollzogen | in Bearbeitung |
| 4 | vollzogen → abgenommen | bis Abnahme |

Fehlt ein Zwischenschritt, geht seine Phase in der nächsten auf (keine Lücke im Balken); die
Ablesung nennt, was fehlt („Quittung 2 von 3“). Helfer-App-Stand (angenommen, erledigt,
abgelehnt) steht nur in der Ablesung, nicht als Phase. Aufgehoben: Zeile endet mit „aufgehoben“.

**Gemeinsam:** Offene Phase gestrichelt bis zur Jetzt-Linie, rechts die Gesamtdauer in Mono
(„1 h 10“), bei offenen „offen 3 h 05“. Links die Kennung und der Name wie im Modul
(„NF 7 · Betreuungszug“, „#12 · Logistiktrupp“). Ein Tab-Stopp, Pfeil hoch/runter wandert durch
die Zeilen, die Ablesung nennt je Phase Beginn, Ende und Dauer.

## Platz (Frage 1, gewählt: A)

- **A. Als zweite Ansicht im Modul (Empfehlung).** Nachforderungen: Umschalter „Board | Verlauf“
  über dem Board. Aufträge: im Reiter „Einzelaufträge“ eine Ansicht „Verlauf“ neben „Offen“ und
  „Abgeschlossen“. Dort arbeitet, wer die Vorgänge treibt; Platz für 30+ Zeilen; dieselben Filter
  (Suche, Richtung, Empfänger) gelten weiter. Ein Klick auf eine Zeile wählt den Vorgang.
- **B. Paneel im Führungsüberblick / Lagebild.** Nur offene Vorgänge beider Arten, längste zuerst,
  höchstens ~8 Zeilen. Gut für den Blick der Einsatzleitung, aber eng, und „Offene Vorgänge“
  steht dort schon als Liste.
- **C. Einsatzbericht (Druck).** Rückblick über alle Vorgänge nach dem Einsatz. Zeigt nicht, wo es
  *jetzt* hängt; eher eine spätere Ergänzung.

## Fenster (Frage 2, gewählt: A)

- **A. Offene und die in den letzten 12 h abgeschlossenen (Empfehlung)**, wie die Board-Regel für
  „Eingetroffen“. Fenster vom frühesten Beginn bis jetzt, sortiert nach Beginn (Wasserfall).
- **B. Alle Vorgänge des Einsatzes.** Bei langen Einsätzen sehr dichte Achse.
- **C. Nur offene.**

## Auftragsphasen (Frage 3, gewählt: A)

- **A. Auftrag als Ganzes, vier Phasen wie oben (Empfehlung).**
- **B. Je Empfänger eine Zeile** (erteilt → Quittung → Helfer angenommen → erledigt). Genauer bei
  Helfer-Aufträgen, aber Vollzug/Abnahme gibt es nur am Auftrag.
- **C. Wie im Ticket** (erteilt → angenommen → erledigt → quittiert): passt nicht zu den Daten.

## Entscheidungen (abgenickt)

- Nachforderung mit „unterwegs“ als eigener Phase (3 Phasen statt 2).
- Farben der Phasen aus den Rollen (gestufte Töne einer Reihe, kein Rot), jede Phase mit Wort in
  der Legende; die offene Phase ungefüllt und gestrichelt (wie im Baukasten).
- Keine neue Abfrage am Server: Felder und Listen sind schon geladen (Aufträge „Offen“ vollständig,
  Abgeschlossene seitenweise – das Fenster nimmt, was geladen ist).
- Nach der Freigabe zeichne ich die gewählte Stelle als Entwurf im Design System „Lifeline Hub“,
  dann erst Code (Kern `vorgangsPhasen.ts` mit Vitest, darüber die Ansicht, Doku-Kapitel nachziehen).

## Umsetzung

- **Baukasten** (`components/instrument/diagramm/`): reiner Kern `wasserfall.ts` (Fenster über
  alle Zeilen bis jetzt, Dauer je Phase und Zeile, Ablesung) und Baustein `Wasserfall.tsx`
  (Namen links als Links, Diagramm mit Spannenbalken, Zeitachse und Jetzt-Linie in der Mitte,
  Dauer rechts, Legende). Den Baustein brauchen beide Module, später LLH-2297 und LLH-2362.
- **Abbruch** (abgelehnt, zurückgezogen, aufgehoben): gepunktete Linie vom letzten Stand bis zum
  Abbruch, rechts das Wort statt der Dauer.
- **Phasenfarben** in `theme/tokens.ts` (`vorgangsPhaseFarben…`, vier Stufen Blau, ordinal,
  nachts umgekehrt) und `theme/statusFarben.ts` (`vorgangsPhaseFarbe`).
- **Nachforderungen** (`nachforderungen/nachforderungVerlaufKern.ts`): Phasen aus den Zeitstempeln,
  Auswahl offen + in 12 h abgeschlossen (Abschluss = eingetroffen, abgelehnt, zurückgezogen),
  Folge nach `angefordert_at`. Seite: Segmentleiste „Board | Verlauf“, Ansicht in der Adresse
  (`?sicht=verlauf`); Filter „Für Stelle“ und `?nur=` gelten weiter. Name → Board mit
  Hervorhebung (`nachforderungenPfad({ nachforderung })`).
- **Aufträge** (`auftraege/auftragVerlaufKern.ts`): eine Zeile je Auftrag, „bis Quittung“ endet mit
  der letzten Quittung, sobald alle Empfänger quittiert haben. Auswahl: die offenen (Server)
  und die abgeschlossenen, deren Abschluss (`auftragAbschlussCursor`: aufgehoben, abgenommen,
  vollzogen) in den letzten 12 h liegt; die Liste lädt dafür Seiten nach, bis eine älter ist.
  Ein vollzogener Auftrag ohne Abnahme zeigt „bis Abnahme“ offen. Ansicht „Verlauf“ als dritter
  Wert von `?sicht=` (eigene Erlaubt-Liste, die Erinnerungen behalten ihre). Name → Auftrag in
  seiner Ansicht (`auftraegePfad({ auftrag })`).
- **Doku:** Kapitel `nachforderungen` und `auftraege-befehle` je ein Ablauf, Bilder per Bildlauf.
- **Design System:** Karte für `Wasserfall` in `PREVIEWS`, neu erzeugen.
