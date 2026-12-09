# LLH-2301 Entwurf: PZC-Hilfe, Anmeldeliste Leitstelle, Zielkliniken

Zunder: LLH-2301 (https://zunder.rubeen.dev/#/aufgabe/ucw3lvpdbjelal5oiurb7gbp), Unteraufgaben LLH-2549 bis LLH-2553.
Freigegeben von Ruben am 09.12.2026, 06:09 (Zielkliniken Variante A, Anmeldeliste Variante A).
Grundlage: Recherche (Projektdatei `LLH-2301/recherche.md`, Kurzfassung unten) und Rubens Wahl (09.12., 06:05):
PZC + Anmeldeliste Leitstelle · Bundes- und Landeslisten · Zielkliniken je Org · BD-Vorschlag aus
der Sichtung.

## Ziel

Die Einsatzleitung an der Unfallhilfsstelle (oder der ELRD/OrgL im MANV) kann für jeden
Patienten den PZC bilden, alle transportbereiten Patienten in einer Liste an die Leitstelle
durchsagen und die Zielklinik, die die Leitstelle nennt, mit einem Griff als Ziel festhalten.
Kein Abruf aus IVENA.

## Teil 1: PZC am Transport

**Ort:** Paneel „Transport festlegen“ im Patientenkopf (dort stehen schon Priorität, Art,
Fachrichtung). Neue Felder:

- **„Indikation“**: Auswahl mit Suche nach Nummer und Klartext („332“ oder „STEMI“), gruppiert
  nach der Liste (Reanimation, Verletzungen …). Zeigt „332 STEMI / OMI“.
- **„Dringlichkeit“** als Segment: „1 Notfall“ · „2 stationär“ · „3 ambulant“. Vorbelegt aus der
  Sichtung (SK I → 1, SK II → 2, SK III → 3; SK IV, tot, unverletzt: keine Vorbelegung), am Segment
  eine Marke „aus Sichtung“, bis jemand selbst wählt. Erlaubt die Liste für die Indikation nur
  bestimmte Dringlichkeiten (Ost: 332, 421 nur rot), sind die anderen gesperrt.
- **Alter** kommt aus der Person (Geburtsdatum → vollendete Jahre, sonst geschätztes Alter;
  Säugling 00, ab 99 → 99). Kein eigenes Feld im Paneel. Fehlt das Alter, steht am Code „Alter
  fehlt“ mit Knopf „+ Alter“ (öffnet die Angabe in den Personendaten).

**Anzeige im Kopf:** Transportzeile wie heute, davor der Code in Mono, gruppiert zum Vorlesen:
`PZC 332 67 1` · „STEMI / OMI · 67 J · Notfall“. Gleich in der Druckansicht der Person und als
Spalte „PZC“ (Vorgabe aus, im Reiter „transportbereit“ an) in der Betroffenenliste.

**Speichern:** `person_transport` bekommt `pzc_indikation` (3 Ziffern), `pzc_dringlichkeit`
(1–3), `pzc_liste` (Kennung der Fassung, z. B. `by-2023-12`) und `pzc_dringlichkeit_aus_sk` (bool).
Wie jeder Transportstand anhängend, im Verlauf sichtbar. Das Alter wird nicht gespeichert, sondern
beim Anzeigen gerechnet (eine Korrektur des Alters ändert den Code mit).

**Datenschutz:** Indikation und Dringlichkeit sind diagnosenah: Scrub-Kategorie Behandlung wie
Fachrichtung, nie im ETB oder Live-Kanal im Klartext. Das ETB nennt „Transport festgelegt“ ohne
Code.

## Teil 2: PZC-Listen (Bund und Länder)

- Die Listen liegen als Daten im Repo (`src/person/pzc/listen/*.json`), je Fassung mit
  Herausgeber, Bereich, Fassung, Stand, Quelle (URL) und den Codes (Nummer, Wortlaut, Gruppe,
  optional erlaubte Dringlichkeiten).
- Mitgeliefert zum Start: **Bayern** (gültig ab 06.12.2023, ZRF Nürnberg), **Berlin/Brandenburg/
  Sachsen/Sachsen-Anhalt** Version 1.1 (gültig ab 01.02.2024, Leitstelle Nordost/Lausitz). Die
  **bundesweite Fassung 1.3.11** (13.06.2025, AG PZC bundesweit) ist öffentlich nicht zu finden;
  sobald Ruben sie hat, kommt sie als dritte Liste dazu und wird die Vorgabe.
- **Wahl:** Org-Einstellung „PZC-Liste“, im Einsatz überschreibbar (Einsatz in einem anderen
  Leitstellenbereich), nach dem bekannten Muster Einsatz ?? Org ?? Vorgabe. Über der Auswahl im
  Paneel stehen Bereich, Fassung und Stand klein.
- Neue Fassung = neue Datei, alte bleibt (gespeicherte Codes zeigen ihren Wortlaut weiter).
- Eigener Import einer Liste durch die Org: **nicht in Stufe 1** (Folgeaufgabe), weil gewählt
  „Bundes- und Landeslisten“.

## Teil 3: Zielkliniken je Organisation

**Variante A (empfohlen):** Neue Art „Krankenhaus“ im Stammdaten-Katalog „Externe Stellen“
(LFH-1194). Der Katalog hat schon Bezeichnung, Rufnummer, Funkrufname und Kanäle. Neu nur für
Krankenhäuser: „Fachrichtungen“ (dieselben acht Werte wie am Transport, Mehrfachwahl) und „Ort“.
**Variante B:** eigener Katalog „Zielkliniken“ unter Stammdaten.

Im Verbleib „Transport“ wird das „Ziel“ zur Auswahl mit Vorschlägen aus dem Katalog (oben die, deren
Fachrichtung zum Transport passt), Freitext bleibt möglich (gespeichert wird wie heute Text,
Speicherform A wie bei den externen Stellen).

## Teil 4: Anmeldeliste für die Leitstelle

**Ort:** neue Ansicht „Anmeldung“ auf der Seite Betroffene, neben Liste, Raster und Karte
(Variante A, empfohlen). Variante B: eigener Reiter im Grundriss der Unfallhilfsstelle.

**Inhalt:** alle Patienten mit Transportstand und ohne Verbleib, sortiert nach Dringlichkeit, dann
Transportpriorität, dann Sichtungszeit. Je Zeile in Vorlesereihenfolge:

| Nr. | PZC | Klartext | Geschl. | Rettungsmittel | Zielklinik | |
|---|---|---|---|---|---|---|
| R-017 | 332 67 1 | STEMI / OMI | m | RTW 83-1 | — | „Ziel eintragen“ |

- Ohne vollständigen PZC (Indikation, Alter oder Dringlichkeit fehlt) steht die Lücke in der
  Zelle („Alter fehlt“), die Zeile bleibt in der Liste.
- **„Ziel eintragen“** hält die Antwort der Leitstelle fest: Zielklinik aus dem Katalog (oder
  Text) und optional „Einsatznummer Leitstelle“. Das ist eine **Zuweisung**, noch kein Verbleib:
  neues Feld `zielklinik` am Transportstand. Erfasst man später den Verbleib „Transport“, ist das
  Ziel damit vorbelegt.
- Druck „Anmeldeliste“ (eine Seite, für den Funktisch), Kopf mit Einsatz, Uhrzeit, PZC-Liste.
- Abgehakt („angemeldet“) wird nichts extra: Zeile mit Zielklinik = angemeldet, Zeile mit
  Verbleib verschwindet.

## Teil 5: Doku

Kapitel `betroffene`: Abschnitte „Den PZC bilden“ und „Patienten bei der Leitstelle anmelden“,
Kapitel Stammdaten/Externe Stellen: Art Krankenhaus. Erklärendes dorthin, nicht in die UI.

## Schnitt in Aufgaben (Unteraufgaben von LLH-2301)

1. PZC-Listen als Daten + Wahl Org/Einsatz (Backend, Einstellungen) – Grundlage für 2.
2. PZC am Transport: Felder, Vorschlag aus SK, Anzeige Kopf/Druck/Spalte (Migration).
3. Zielkliniken: Art „Krankenhaus“ mit Fachrichtungen im Katalog, Auswahl im Verbleib.
4. Anmeldeliste: Ansicht „Anmeldung“, Zuweisung `zielklinik`, Druck – nach 2 und 3.
5. Doku – mit 4.
6. (Folge, nicht Stufe 1) Eigene PZC-Liste je Org einspielen; IVENA-Adapter nur bei Vertrag.

## Entschieden am Freigabe-Checkpoint (09.12.2026)

- Zielkliniken: Variante A (Art „Krankenhaus“ im Katalog Externe Stellen).
- Anmeldeliste: Variante A (Ansicht „Anmeldung“ auf der Seite Betroffene).
- Bundesliste 1.3.11: liegt Ruben nicht vor, wird nachrecherchiert. Bis dahin Vorgabe die Liste „Brandenburg / Bund“ 1.1 (Ost), Bayern wählbar.
- „Erlaubte Dringlichkeiten“ je Code: nur wo die Quelle es belegt (Ost 332, 421 nur 1, Leitstelle Lausitz 31.01.2024).

## Recherche in Kürze

- PZC = Rückmeldeindikation (3) + Alter (2, 00–99, Säugling 00, über 99 = 99) + Behandlungsdringlichkeit (1 Notfall, 2 stationär, 3 ambulant). Quellen: RDA Bayern Empfehlung 01/5-2020; ÄLRD Oberpfalz-Nord „IVENA-Anmeldung Standardvorgehen“ (18.06.2025); ÄLRD Nürnberg „Anmeldung von Patienten“ (05.08.2026).
- Die Behandlungsdringlichkeit ist nicht die Sichtungskategorie (Oberpfalz-Nord); deshalb nur Vorschlag.
- IVENA hat keine öffentliche API; Anbindungen nur über Hersteller und je Leitstelle.

## Ehemals offene Punkte

- A/B bei Zielkliniken (Teil 3) und Ort der Anmeldeliste (Teil 4).
- Hast du die bundesweite Fassung 1.3.11 (PDF über deine Leitstelle/IVENA)? Ohne sie starten wir
  mit Bayern und Ost; welche soll Vorgabe sein?
- Reicht „Zuweisung = Zielklinik am Transportstand“ oder soll „angemeldet um“ mit Uhrzeit
  festgehalten werden?
