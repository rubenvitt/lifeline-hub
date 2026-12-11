# Lagebericht: Abschnitte auf Wunsch vorformulieren (KI, abschaltbar) — Design

Zunder: https://zunder.rubeen.dev/#/aufgabe/w4b4l8l3gc4tjwhndeft8l3v (LLH-2308)
Route `entwurf` (E1: Ort des Modells und Datenumfang; E3: Backend und Frontend).
Entscheidung: [ADR-0178](../../architektur/entscheidungen/ADR-0178-ein-sprachmodell-formuliert-lageberichtsabschnitte-nur-aus-dem-faktenblatt-und-nur-als-gekennzeichneten-entwurf.md).

## Absicht

Ruben am Kapitel „Lageberichte“ (01.12.2026): ein optionales KI-Feature, das die einzelnen
Bereiche eines Lagevortrags aus den Einsatzdaten zusammenschreibt. Heute füllt „Aus … übernehmen“
die Abschnitte Gefahren-/Schadenlage, Eigene Lage, Lageentwicklung und Führungsprobleme mit
Zahlen, Arten und Zeiten in Listenform (`frontend/src/lageberichte/uebernahmen.ts`). Wer vorträgt,
formuliert das von Hand zu Sätzen um. Das Modell nimmt diesen Schritt ab: aus denselben Fakten
entsteht ein vortragbarer Absatz, den der Mensch prüft, ändert und freigibt.

## Ziele

- Je Abschnitt mit Quelle ein Knopf „Vorformulieren“; das Ergebnis steht als Entwurf im Editor,
  gekennzeichnet, mit Rückfrage vor dem Ersetzen wie bei der Übernahme.
- Ausgeschaltet (Vorgabe) verhält sich die App wie heute: kein Knopf, keine Verbindung.
- Ohne Netz oder bei einem Fehler des Modells bleibt der Abschnitt unverändert, ein Hinweis nennt
  den Grund; Übernahme, Speichern und Freigabe gehen wie heute.
- Im Entwurf und in der freigegebenen Fassung ist erkennbar, welcher Abschnitt vorformuliert war.

## Nicht-Ziele

- Kein Chat, keine freie Eingabe an das Modell, keine Zusammenfassung des ganzen Berichts in
  dieser Ausbaustufe (Zusammenfassung, Auftrag, Anträge, Medienlage bleiben von Hand).
- Kein Lagevortrag zur Entscheidung, kein Befehl (beide bleiben von Hand; später eigene Aufgabe).
- Keine automatische Freigabe, kein Vorformulieren im Hintergrund.
- Kein eingebettetes Modell im Server-Binary.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es läuft)

- Ein Name, eine Gesundheitsangabe oder Freitext Dritter (Meldung, ETB-Text, Personen, Schäden)
  verlässt den Server Richtung Modell.
- Ein vorformulierter Text gelangt ungeprüft in eine Freigabe, ohne dass es jemand sieht.
- Der Lagebericht wird langsamer oder hängt, weil das Modell nicht antwortet.

## Ansätze

### A. Ort des Modells

1. **Eine Anbindung „Sprachmodell“ im Adapter-Rahmen, Protokoll OpenAI-kompatible
   Chat-Completions, Adresse frei (empfohlen).** Deckt ein Modell im eigenen Netz (Ollama, vLLM,
   LM Studio über die LAN-Ausnahme, ADR-0105) und einen Anbieter mit Vertrag zur
   Auftragsverarbeitung (Anthropic bietet denselben Endpunkt) mit einem Code ab. Der Schlüssel liegt
   im Geheimnisspeicher (ADR-0077), der Ruf geht über den `AbrufKontext` (Zielschutz, Deckel).
   Welcher Dienst, entscheidet die Org, nicht der Code.
2. Nur ein Modell im eigenen Netz. Datenschutz am einfachsten, aber die meisten Gliederungen
   haben keinen GPU-Rechner; das Feature bliebe für fast alle aus.
3. Fest ein Anbieter (Anthropic Messages-API). Weniger Spielraum, und ein Wechsel bräuchte neuen
   Code.

### B. Was ins Modell geht

1. **Das Faktenblatt der bestehenden Übernahme-Quellen (empfohlen).** Der Text, den „Aus …
   übernehmen“ heute für den Abschnitt erzeugt (`UebernahmeQuelle.erzeuge`), ist schon frei von
   Freitext Dritter (Regel in `frontend/src/entwurf/AGENTS.md`, „Weitere Quellen“: nur Zahlen,
   Nummern, Arten, DTG, Gefahren-Erläuterungen der eigenen Führung). Das Modell bekommt genau ihn,
   dazu Abschnittsname und eine feste Anweisung. Kein zweiter Weg zu den Daten, keine zweite
   Verdichtung.
2. Zusätzlich ETB-Einträge der Typen Lage und Entscheidung (Ticket-Vorschlag). Mehr Gehalt, aber
   ETB-Text ist Freitext, der Namen und Gesundheitsangaben tragen kann; das widerspricht der
   bestehenden Übernahme-Regel und ist ohne zuverlässige Entfernung von Personenbezug nicht
   haltbar. Vorschlag: nicht in dieser Stufe, eigene Aufgabe, wenn das Modell im eigenen Netz
   läuft.
3. Der Server stellt das Faktenblatt selbst zusammen (Rust). Härtere Grenze, aber die Renderer der
   vier Quellen gäbe es doppelt, im Client und im Server.

### C. Kennzeichnung

1. **Stand `vorformuliert_at` am Abschnitt (empfohlen)**, genau wie `uebernommen_at` (LLH-1357):
   im JSON der Abschnitte, keine Spalte; eine Marke „vorformuliert HH:MM“ am Abschnittskopf; ein
   geleerter Abschnitt verliert ihn. Er bleibt, wenn der Mensch den Text danach ändert: erkennbar
   ist, dass er vorformuliert *war*. Die Lesefassung und der Druck nennen am Ende eine Zeile
   „Vorformuliert mit Sprachmodell: <Abschnitte>“.
2. Nur eine flüchtige Markierung im Editor. Nach dem Speichern wäre nicht mehr erkennbar, was
   vorformuliert war — verfehlt das Ticket.

## Entwurf

### Bediensicht

- Lagevortrag zur Information, Entwurf, Schreibrecht: Neben „Aus … übernehmen“ steht
  „Vorformulieren“, wenn die Org eine Anbindung „Sprachmodell“ eingerichtet und aktiv hat.
- Klick: der Client erzeugt das Faktenblatt der Quelle (wie bei der Übernahme), schickt es an den
  Server, der Knopf zeigt „formuliert …“ (abbrechbar). Ist der Abschnitt nicht leer, erst die
  Rückfrage wie beim Ersetzen.
- Antwort: der Text ersetzt den Abschnitt über `onChange` (Verlustschutz, wie „Abschnitt leeren“),
  `vorformuliert_at` wird gesetzt, `uebernommen_at` ebenso (Datenstand der Fakten).
- Fehler (kein Netz, Zeitüberschreitung, Modell lehnt ab, Anbindung gestört): der Abschnitt bleibt,
  ein Hinweis nennt den Grund als Code-Text. Die Anbindung meldet Störungen wie jede andere
  (ADR-0086).
- Verwaltung → Anbindungen: neue Art „Sprachmodell“ mit Feldern Adresse, Modellname, Schlüssel
  (Geheimnisplatz, optional für ein Modell im eigenen Netz). Der Lauf der Art prüft nur die
  Verbindung (`GET /models`), wie Matrix (`adapter::matrix::pruefe`).

### Technik

- **Adapter-Art `sprachmodell`** (`src/adapter/sprachmodell_art.rs`) im
  `art::Verzeichnis::produktiv()`, `http_im_lan` für Modelle im eigenen Netz (nur privates
  IP-Literal, ADR-0105). Org-weit, keine Zuschaltung je Einsatz.
- **Route** `POST /api/incidents/{einsatz_id}/situation-reports/{id}/sections/{schluessel}/draft`
  (Glossar `scripts/api-routen-woerter.tsv`, neues Wort `draft`): Schreibrecht am Lagebericht,
  Bericht im Status `entwurf`, Vorlage `lagebericht`, Schlüssel mit Quelle; Body
  `{ facts: string }` (Deckel 8 KiB). Holt `adapter::live::live_kontext` für die Art
  `sprachmodell` (ADR-0098), ruft `chat/completions` mit fester Systemanweisung je Abschnitt,
  Zeitdeckel 30 s, Antwortdeckel 4 KiB, und gibt `{ text }` zurück. Die Route schreibt nichts;
  gespeichert wird mit dem nächsten PATCH des Entwurfs wie jede Eingabe.
- **Keine Org mit Anbindung → 404 an der Route**, der Client fragt die Verfügbarkeit über die
  bestehende Adapterliste (nur Art und Zustand, kein Geheimnis) ab.
- **Anweisung an das Modell** steht im Code (`src/lagebericht/vorformulieren.rs`), deutsch, je
  Abschnitt ein Satz Zweck: nur die gegebenen Fakten, keine erfundenen Zahlen, „—“-Zeilen als
  fehlend benennen, Vortragsstil, höchstens 120 Wörter.
- **Kennzeichnung:** `vorformuliert_at` neben `uebernommen_at` in `LageberichtAbschnitt`
  (serde, optional; Typ-Codegen), Server verwirft ihn an leerem Abschnitt wie `uebernommen_at`;
  Fortschreiben trägt ihn mit. Frontend über `lageberichte/standFeld.ts`.
- **Kein Log von Faktenblatt oder Antwort**; ein Fehler trägt nur einen `AdapterFehler`-Code.
- **Instanzkopplung / Spiegel:** die Route verweigert an einer Org am Hub (wie `live_kontext`).

### Datenschutz und Betrieb

- Vorgabe aus; das Einrichten der Anbindung ist die bewusste Entscheidung der Org, der Hinweis im
  Formular sagt, dass das Faktenblatt den Server verlässt und an wen.
- Kosten: ein Abruf je Klick, Eingabe unter 8 KiB; kein Hintergrundverkehr außer der
  Verbindungsprüfung des Laufs.
- Anwenderdoku: Kapitel `lageberichte` (Abschnitt „Vorformulieren“) und Kapitel der Anbindungen.
- Architekturdoku: ADR-0178; Kapitel 5 (neue Datei im Adapter-Modul), Kapitel 8 Adapter-Liste.

## Dem Bauenden überlassen

- Genaue Wortwahl der Systemanweisung, Testdoppel des Modells (eigene Test-Art wie
  `tests/adapter_testart/`), Abbrechen per `AbortController`.

## Offen für Ruben

1. Ort des Modells: A1 (freie Adresse, OpenAI-kompatibel) — oder A2/A3.
2. Datenumfang: B1 (nur Faktenblatt) — ETB-Texte (B2) als spätere Aufgabe?
3. Kennzeichnung im Druck: Fußzeile ja (C1) — oder nur im Entwurf?
