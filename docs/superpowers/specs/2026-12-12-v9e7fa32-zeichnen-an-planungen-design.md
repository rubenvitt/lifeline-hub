# Zeichnen an Planungen, mit Übernahme in den Einsatz — Design

Aufgabe: LLH-2582 (Zunder `v9e7fa32vsmon2v2fvk8gi8o`), Nachzug aus LLH-2574, Form (b).
Grundlage: Ansichtskarte `/karte` (LLH-2574, `2026-12-11-yxe6kpem-karte-ohne-einsatz-design.md`).
Geschwister: LLH-2583 (Karte ohne Planung mit Ablage) nutzt das Besitzer-Modell von hier.

## Absicht

Wer einen Einsatz vorplant (Stadtfest, Übung), soll die Lage schon vorher auf die Karte bringen:
Absperrungen, Sperrgebiete, Skizzen, taktische Zeichen für geplante Stellen. Das Gezeichnete hängt
an der Planung, bleibt gespeichert und steht nach „Übernehmen“ auf der Lagekarte des neuen Einsatzes.

## Ziele

- Jede Planung hat eine **Karte** (`/planungen/{id}/karte`, Knopf „Karte“ im Planungskopf). Sie ist
  die Ansichtskarte aus LLH-2574 plus Zeichnen.
- Zeichnen wie auf der Lagekarte: Fläche, Linie, Kreis, Punkte bearbeiten, Kreis verschieben,
  Inspector (Bezeichnung, Notiz, Farbe), Löschen, freie taktische Zeichen stempeln und bearbeiten.
- **Zonentypen der Planung:** Freie Skizze, Absperrbereich, Absperrgrenze, Sperrgebiet. Gefahrengebiet
  (braucht Gefahrenmatrix und Gruppe) und Evakuierungsbezirk (braucht einen Bezirk) gibt es nur im
  Einsatz.
- **Übernahme:** In derselben Transaktion wie die übrige Übernahme entstehen die Zonen und Zeichen
  im neuen Einsatz (über `lage_zone::repo::anlegen_tx` / `freies_zeichen::repo::anlegen_tx`, also mit
  Spiegellog und allen Prüfungen). Vorschau und ETB-Zusammenfassung nennen die Anzahl.
- **Kopie** („Als Kopie anlegen“) nimmt die Zeichnungen mit (ohne Zeitverschiebung, Orte bleiben).
- Nach der Übernahme ist die Karte der Planung nur lesbar (wie die übrige Planung, 409 am Server).

## Nicht-Ziele

- Keine Kartenansichten (`karten_ansicht`), keine Fremdebenen-Übernahme, keine Lageplan-Bilder,
  keine Abschnittsflächen, kein Verorten von Fachobjekten (UHS, Einheiten …) an der Planung.
- Keine Gefahrenmatrix, keine Evakuierungsbezirke an der Planung.
- Kein ETB an der Planung (sie hat keins). Das Einsatz-ETB bekommt bei der Übernahme eine Zeile.
- Keine Offline-Zusage für die Planungskarte (Planungen sind heute online).
- `/karte` ohne Planung bleibt ohne Zeichnen (das ist LLH-2583).

## Anti-Ziele

- Die Einsatz-Lagekarte verhält sich nach dem Umbau genau wie vorher. Netz: die bestehenden
  Hook-Tests (`useKartenInteraktion*.test.tsx`) und die Zeichnen-e2e (`lagekarte-werkzeugmenue`,
  `-kreis`, `-zone-bearbeiten`, `-zeichnen-korrigierbar`, `-touch`, `-smoke`, `-offline-zeichnen`).
- `lage_zone` und `freies_zeichen` bekommen keinen zweiten Besitzer.

## Ansätze

### Speicherort

**A — eigene Tabellen `planung_zone` und `planung_zeichen` (gewählt, ADR).** Kinder der Planung
mit `ON DELETE CASCADE`, kein Verweis auf Einsatz, Ansicht, Gefahrengebiet oder Bezirk. Damit
bleiben die Planungsdaten außerhalb von Spiegel, Schwärzungs-Registry und GUARD 5, die Löschfrist
(90 Tage nach Ende) und die Kopie greifen über die Planung. Die Prüfungen (Typ × Geometrie,
Stützpunkte, Kreis, Grenzen, Farbe, Zeichen-Spec) werden aus `lage_zone` / `freies_zeichen`
aufgerufen, nicht kopiert.

**B — `lage_zone` um `planung_id` erweitern.** Verworfen: Tabellenumbau (`einsatz_id NOT NULL` im
CHECK-/FK-Bestand), sechs Spiegel-Trigger, Schwärzung und das Gefahrengebiet-Gruppenmodell müssten
alle einen zweiten Besitzer verstehen; jeder Fehler träfe die Lagekarte im Einsatz.

### Zeichnen im Frontend

**A — Ablage-Schnittstelle plus Kern-Hook (gewählt).** Die zehn Schreibwege des Zeichnens in
`useKartenInteraktion` (Zone anlegen/ändern/löschen, Zeichen anlegen/ändern/verschieben/löschen und
die Cache-Auffrischung) gehen über eine `ZeichnungsAblage` (`pages/lagekarte/zeichnungsAblage.ts`):
`einsatzAblage(einsatzId, qc)` für die Lagekarte, `planungAblage(planungId, qc)` in `planung/`.
Der Zeichen-Teil des Hooks (Reducer, Auswahl, Zone, Kreis, Bearbeiten, Stempel, Messen) wird als
`useKartenZeichnen({ ablage, … })` herausgelöst; `useKartenInteraktion` setzt sich daraus und dem
Einsatz-Teil (Verorten, Abschnitt, Symbol, Bild) zusammen, der Reducer bleibt eine Union. Die
Esc-Stufen der Lagekarte (`LagekartePage`) wandern in einen Hook `useZeichnenEsc`, die Ableitung
Zone → Kartenfläche aus `useLagekarteDaten` in eine reine Funktion. LLH-2583 bekommt später nur
eine dritte Ablage.

**B — `einsatzId` optional machen.** Verworfen: ~96 Stellen bekämen „ohne Einsatz“-Zweige, dieselbe
Gefahr, die LLH-2574 Ansatz B verworfen hat.

**C — eigener schlanker Hook für die Planung.** Verworfen: kopiert ~600 Zeilen heikler Logik
(Serie/Nonce, Doppeltipp, Esc-Stufen, Kreis), zwei Quellen für dieselbe Bedienung.

## Entwurf im Einzelnen

### Daten (Migration 0461, eine reine Anlage ohne Umbau)

```sql
CREATE TABLE planung_zone (
  id INTEGER PRIMARY KEY,
  planung_id INTEGER NOT NULL REFERENCES planung(id) ON DELETE CASCADE,
  typ TEXT NOT NULL CHECK (typ IN ('absperrbereich','absperrgrenze','sperrgebiet','freie_skizze')),
  geometrie_typ TEXT NOT NULL CHECK (geometrie_typ IN ('Polygon','LineString')),
  geometrie TEXT NOT NULL, label TEXT, farbe TEXT, notiz TEXT,
  kreis_mitte_lat REAL, kreis_mitte_lon REAL, kreis_radius_m REAL,
  erstellt_von INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
  erstellt_at TEXT NOT NULL DEFAULT (datetime('now')),
  geaendert_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE planung_zeichen (
  id INTEGER PRIMARY KEY,
  planung_id INTEGER NOT NULL REFERENCES planung(id) ON DELETE CASCADE,
  lat REAL NOT NULL, lon REAL NOT NULL, zeichen_spec TEXT NOT NULL, label TEXT,
  erstellt_von INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
  erstellt_at TEXT NOT NULL DEFAULT (datetime('now')),
  geaendert_at TEXT NOT NULL DEFAULT (datetime('now')));
```

Obergrenzen je Planung (422 wie Programmpunkte): `PLANUNG_ZONEN_MAX = 500`,
`PLANUNG_ZEICHEN_MAX = 500`. Zeichen-Bezeichnung höchstens 200 Zeichen (`ZEICHEN_LABEL_MAX`,
gespiegelt in `eingabegrenzen.ts`), Koordinaten in WGS84.

### Routen (Planungsrecht über `PlanungsZugriff`, Schreiben über `schreibbar_tx`)

- `GET|POST /api/plans/{id}/zones`, `PATCH|DELETE /api/plans/{id}/zones/{zid}`
- `GET|POST /api/plans/{id}/free-symbols`, `PATCH|DELETE /api/plans/{id}/free-symbols/{sid}`

Jede Schreibung zählt `stand` hoch (Übernahme sieht die Änderung, 409 bei veralteter Vorschau),
nach der Übernahme 409, danach Org-Ereignis `planung` (live für alle Planer). Neue Wire-Typen
mit englischen Feldern (`PlanZone`, `PlanSymbol`, Eingaben `NewPlanZone`, `PlanZonePatch` …),
Codegen über `api_doc.rs`. Das Frontend bildet sie in der `planungAblage` auf die schmale
Zonenform ab, die Inspector und Kartenfläche schon lesen.

### Übernahme

`uebernehmen` legt nach `write_tx` und vor `mark_uebernommen_tx` jede Zone und jedes Zeichen im
neuen Einsatz an (Ansicht leer). `ImportZaehlung` bekommt `zonen_neu` und `zeichen_neu`
(aus einer Datei immer 0); damit zeigt die Vorschau „n Zeichnungen“, das Ergebnis die Marke, und
die ETB-Zusammenfassung „Planung „X“ übernommen: …“ nennt sie. Nach dem Commit gehen die
Zonen und Zeichen live hinaus (`LiveEvent::LageZone` / `FreiesZeichen`). Ist das Modul Lagekarte im
neuen Einsatz per Vorlage aus, werden die Zeichnungen trotzdem übernommen (siehe Frage 4).

### Oberfläche

- `/planungen/{id}/karte` (Builder in `routing/deeplinks.ts`, `NurMitPlanungsrecht`): `KartePage`
  mit optionaler Planung. Kopf: Name der Planung, Rückweg zur Planung. Ohne Planung (`/karte`)
  unverändert ohne Zeichnen.
- Werkzeuge wie im Einsatz: „Zeichenwerkzeuge“ (Werkzeugmenü mit den vier Typen), „Zeichen“
  (Schnellwahl/Stempel), Inspector für Zone und Zeichen, Fuß-Bänder Zeichnen/Kreis/Bearbeiten.
  Kontextmenü an der Kartenstelle: „Kreis hier“, „Zeichen hier“.
- Nur lesbar nach der Übernahme: Zeichnungen sichtbar, Werkzeuge weg, Hinweis mit Weg zum Einsatz.
- Knopf „Karte“ im Planungskopf, im Übernahme-Dialog die Anzahl der Zeichnungen.
- Am Handschirm (390 px) gelten die Zusagen der Lagekarte (Leiste zu, Modi geben die Karte frei).

### Doku und Regeln

- Kapitel `docs/anwender/kapitel/vorplanung.md`: Abschnitt „Karte der Planung“, Bild.
- `pages/lagekarte/AGENTS.md`: Regel „Karte ohne Einsatz“ um Ablage und Planungskarte ergänzt.
- ADR-0181 (Zeichnungen der Planung in eigenen Tabellen, Übernahme über die Einsatz-Repos).

## Tests

- Rust: Migrationstest 0461; Bündel `buendel_kraefte` (planung_karte.rs): Rechte (403/404),
  Prüfungen (Typ × Geometrie, Kreis, Grenzen, 422 Obergrenze), Stand zählt, 409 nach Übernahme,
  Übernahme legt Zonen/Zeichen im Einsatz an und zählt sie, Kopie nimmt sie mit, Löschfrist räumt sie.
- Vitest: `zeichnungsAblage`, `planungAblage` (Abbildung), `KartePage` mit Planung (zeichnet, ruft nie
  `/api/incidents/`), Werkzeugmenü mit Typauswahl, Hook-Tests bleiben unverändert grün.
- e2e: `planung-karte.spec.ts` — Fläche zeichnen, neu laden, steht noch; übernehmen; Lagekarte des
  Einsatzes zeigt sie; 390 px.

## Schnitt

Ein PR gegen alpha, in Commits: (1) Hook-Schnitt ohne Verhaltensänderung, (2) Backend mit Migration,
(3) Planungskarte, (4) Übernahme/Kopie, (5) Doku und Bilder.
