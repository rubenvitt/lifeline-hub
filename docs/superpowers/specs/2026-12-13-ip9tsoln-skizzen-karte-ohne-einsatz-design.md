# Skizzen an der Karte ohne Einsatz — Design

LLH-2583 (Zunder: https://zunder.rubeen.dev/#/aufgabe/ip9tsolnxk0qamujiiqjmeoo), Nachzug aus
LLH-2574. Freigegeben von Ruben am 13.12.2026 (Zunder-Rückfrage mit vier Fragen und sechs
Entscheidungen). Grundlage: die Ansichtskarte `/karte` (LLH-2574) und die Karte der Planung
(LLH-2582, ADR-0181, `ZeichnungsAblage`).

## Was „ablegen“ heißt

Eine **Skizze** ist eine benannte Zeichnung auf der Karte ohne Einsatz: Flächen und Linien der
reinen Zeichnung (Absperrbereich, Absperrgrenze, Sperrgebiet, Freie Skizze) und freie taktische
Zeichen, genau der Umfang der Planungskarte. Kein Gefahrengebiet, kein Bezirk, keine Ansichten.

Entscheidungen Ruben (13.12.2026):

| Frage | Antwort |
| --- | --- |
| Wer sieht und ändert? | **Eigene, auf Wunsch geteilt.** Jedes angemeldete Konto legt eigene Skizzen ab (privat). Der Schalter „Für die Organisation“ macht eine Skizze für alle der Organisation lesbar. Ändern nur der Ersteller; löschen der Ersteller und, an einer geteilten Skizze, der Admin. |
| Wohin übernehmen? | **In einen laufenden Einsatz** (Lagekarte) und **in eine Planung**. Kein „Als Kopie ablegen“. |
| Wann ablegen? | **Erst zeichnen, dann „Ablegen“** mit Namen; danach speichert jede Änderung sofort. |
| Wie lange? | **Bis jemand löscht**, keine Frist. |

Nur am Hub einer Organisation; Gerätesitzungen erreichen die Routen nicht. Freitext an Skizzen
(Name, Bezeichnung, Notiz) ist wie bei Planungen nicht für Personendaten gedacht.

## Bediensicht

- `/karte` bekommt die Zeichenwerkzeuge der Planungskarte (Knöpfe „Zeichen“ und
  „Zeichenwerkzeuge“, Schnellwahl am Punkt, Inspector). Man zeichnet sofort los.
- Was noch nicht abgelegt ist, liegt nur im Tab (Abfrage-Cache, nicht im Browserspeicher). Der
  Seitenkopf zeigt dann „Nicht abgelegt“ und den Knopf **„Ablegen“**: ein Dialog fragt nach dem
  Namen und legt die Skizze mit allem Gezeichneten in einem Aufruf an, danach öffnet sich
  `/karte/skizzen/{id}`. Wer den Tab schließt oder neu lädt, wird gefragt (`beforeunload`); ein
  Wechsel innerhalb der App behält den Entwurf.
- Die Leiste von `/karte` hat den Abschnitt **„Skizzen“**: eigene und geteilte Skizzen (Name,
  geändert, bei fremden der Ersteller, Marke „Geteilt“). Ein Klick öffnet die Skizze.
- `/karte/skizzen/{id}` zeigt die Skizze; der Seitenkopf trägt den Namen und ein ⋮-Menü:
  Umbenennen, Für die Organisation teilen / Nicht mehr teilen, In Einsatz übernehmen, In Planung
  übernehmen, Löschen. Eine fremde, geteilte Skizze ist nur lesbar (Übernehmen geht).
- „In Einsatz übernehmen“ wählt einen laufenden Einsatz; die Zeichnungen kommen auf dessen
  Lagekarte (alle Ansichten), ein ETB-Eintrag nennt die Anzahl. „In Planung übernehmen“ wählt
  eine nicht übernommene Planung (nur mit Planungsrecht). Beides kopiert; die Skizze bleibt.

## Technik

- **Migration** `skizze` (org_id, name, geteilt, erstellt_von, Zeitstempel), `skizze_zone`,
  `skizze_zeichen` (CASCADE an `skizze`; `skizze` CASCADE an Organisation und Ersteller), Typen
  wie `planung_zone` per `CHECK`.
- **Gemeinsamer Kern** `src/zeichnung/`: Zeilen, Prüfung des Zusammenhangs (`wende_an`),
  Grenzen und Schreibwege für Zonen und Zeichen an einer `Ablage` (Planung oder Skizze), dazu
  Paket und Kopie zwischen Ablagen. `planung::karte` behält DTOs, Schreibbarkeit und Wrapper; die
  Prüfung der Request-Bodies wandert nach `routes/zeichnung.rs` und gilt für beide.
- **Skizze** `src/skizze/` (DTOs `Sketch`, `SketchZone`, `SketchSymbol`, `SketchTransferResult`,
  Zugriff, Repo) und `src/routes/skizze.rs`:
  `GET/POST /api/sketches`, `GET/PATCH/DELETE /api/sketches/{id}`,
  `…/zones[/{zid}]`, `…/free-symbols[/{sid}]`,
  `POST /api/incidents/{id}/sketches/{sid}/transfer` (Gate `EinsatzSchreibzugriff<Lagekarte>`,
  Zonen und Zeichen über die Anlegewege der Lagekarte in einer Transaktion, ein System-ETB-Eintrag,
  SSE je Objekt), `POST /api/plans/{id}/sketches/{sid}/transfer` (Gate `PlanungsZugriff`,
  `schreibbar_tx`, Grenzen der Planung).
- **Statuscodes:** fremde oder fremde private Skizze 404; geteilte fremde Skizze ändern 403;
  leere Skizze übernehmen 422; zu viele Skizzen je Konto (`SKIZZEN_MAX`) 422.
- **Grenzen:** Name `SKIZZE_NAME_MAX` (200, Spiegel `eingabegrenzen.ts`), Zonen und Zeichen je
  Skizze wie je Planung (500), Anlegen mit Inhalt bis `SKIZZE_BODY_MAX` (1 MiB).
- **Frontend:** dritte und vierte `ZeichnungsAblage` (`skizzeAblage`, `entwurfAblage` im
  Abfrage-Cache); `PlanungZeichnen` wird zu `KartenZeichnen` mit Daten und Ablage von außen;
  `KartePage` bekommt `zeichnen` statt `planung`; neue Seite `SkizzeKartePage`, Abschnitt
  `SkizzenAbschnitt`, Dialoge Ablegen und Übernehmen.
- **ADR-0182**, Kapitel `karte-ohne-einsatz` der Anwenderdoku, e2e bei 1280 und 390 px.

## Nicht in diesem Schritt

- Live-Aktualisierung einer geteilten Skizze bei anderen Lesern (sie laden beim Öffnen und beim
  Fokus neu).
- Übernahme in einen Einsatz mit Wahl der Ansicht.
