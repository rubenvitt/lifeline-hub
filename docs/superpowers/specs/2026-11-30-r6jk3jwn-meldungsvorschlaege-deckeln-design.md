# Meldungsvorschläge von Fremdsystemen deckeln (LLH-2180)

Zunder: https://zunder.rubeen.dev/#/aufgabe/r6jk3jwnagzevj4lsxs6f0ae
Befund: Security-Review 29.11.2026 (LLH-2165), API-01 · mittel.
Grundlage: `docs/superpowers/specs/2026-11-28-jd4jgna4-maschinen-eingang-meldungen-design.md`
(LLH-2112), ADR-0113. Abgestimmt am 30.11.2026 (Phase-1-Checkpoint, „passt“).

## Absicht

Ein Fremdsystem mit `meldungen:write` und Freigabe (etwa eine kompromittierte Mesh-Brücke am ELW)
kann heute rund 86 000 Vorschläge am Tag ablegen. Jeder bleibt 12 h offen und 7 Tage in der
eingebetteten SQLite, jeder löst `meldung` an alle Clients aus, und jeder Client lädt daraufhin
die ungedeckelte Vorschlagsliste neu. Platte und Meldungsseite laufen voll; Widerruf oder Ende
der Freigabe stoppen nur den Zufluss, die Flut bleibt 12 h stehen und lässt sich nur einzeln
verwerfen.

Ziel: Ein einzelner Zugang kann den Meldungseingang eines Einsatzes nicht mehr unbenutzbar
machen, und die Einsatzleitung räumt eine Flut mit einem Handgriff ab.

## Ziele

- Feste Deckel je Zugang: offene Vorschläge je Einsatz und neue je 24 h.
- Die interne Liste liefert höchstens eine feste Zahl und nennt den Rest.
- Alle offenen Vorschläge eines Zugangs lassen sich auf einmal verwerfen.
- Ohne wirksame Freigabe oder mit widerrufenem Zugang verfallen die offenen Vorschläge sofort.
- Neue Vorschläge lösen gebündelt und nur den nötigen Neulade-Umfang aus.

## Nicht-Ziele

- Kein neuer Fehlercode in der v1-API (`rate_limited` reicht).
- Keine Änderung an ADR-0113 (Freigabe, Scopes, Hub-Regel bleiben).
- Keine Drossel oder Seitenweise-Liste im Frontend.
- Keine Migration.

## Anti-Ziele

- Eine legitime Brücke im Dauerbetrieb darf nicht an die Deckel stoßen.
- Eine Wiederholung (`external_id` schon bekannt) darf nie als 429 enden: die Brücke hielte den
  Vorschlag sonst für verloren und puffert ihn endlos.
- Die Bündelung darf den letzten Stand nicht verschlucken (kein reines Vorne-Drosseln wie bei
  `publiziere_helfer_position`).

## Ansätze

| Punkt | Gewählt | Verworfen | Warum |
| --- | --- | --- | --- |
| Tagesgrenze | 1 000 neue je Zugang in 24 h | 5 000 wie der Einwurf | Mit 200 offenen und 12 h Ablauf kommt eine legitime Brücke nicht in die Nähe; 1 000 × 64 KiB ≈ 64 MB am Tag, ≈ 450 MB in 7 Tagen im schlimmsten Fall statt ≈ 2,2 GB. |
| Listenform | Objekt `{ items, more, by_access }` | Liste bleibt, Gesamtzahl im Kopf `X-Total-Count` | Typisiert über den Codegen, und nur das Objekt trägt die Anzahl je Zugang fürs Sammelverwerfen. Einziger Nutzer ist das eigene Frontend. |
| Sammelverwerfen | Knopf je Zugang über der Vorschlagsliste | Knopf unter Geräte → Anbindungen | Dort, wo die Flut zu sehen ist. |
| Verfall | Beim Lesen bestimmt (Prädikat erweitert) | Status beim Widerruf/Ende der Freigabe fest setzen | Bleibt beim Grundsatz von LLH-2112, ohne Migration (die Tabelle erlaubt `abgelaufen` nicht). |
| Live | Eigenes Ereignis `meldung_vorschlag` **und** Bündelung 5 s je Einsatz | Nur bündeln, `meldung` behalten | Neuladen von 4 auf 2 Abfragen je Client, und höchstens zwei Ereignisse je 5 s. |

## Entscheidungen im Einzelnen

### 1. Deckel beim Einreichen (`POST /api/v1/report-suggestions`)

Konstanten in `src/meldung/vorschlag.rs`:

- `OFFENE_JE_ZUGANG: i64 = 200` — offene, **nicht abgelaufene** Vorschläge eines Zugangs an
  einem Einsatz (Zählung mit demselben Prädikat wie die Liste, also inklusive Abschnitt 4).
- `NEUE_JE_TAG: i64 = 1_000` — Zeilen eines Zugangs mit `empfangen_at` in den letzten 24 h,
  gleich welcher Status.

Reihenfolge in `einreichen_tx` (in der Transaktion des Handlers, wie heute):

1. Gibt es `(zugang_id, external_id)` schon → Bestand mit bestimmtem Status zurück, Ergebnis
   *Wiederholung* (200). Das prüft **vor** den Deckeln: eine Wiederholung bekommt nie 429. Anders
   als beim Einwurf verrät das nichts, denn ein Zugang sieht nur seine eigenen Kennungen.
2. Tagesgrenze erreicht (`>= NEUE_JE_TAG`) → Ergebnis *Tagesgrenze*.
3. Offene erreicht (`>= OFFENE_JE_ZUGANG`) → Ergebnis *ZuVieleOffene*.
4. Einfügen (das `ON CONFLICT DO NOTHING` bleibt als Netz) → *Neu* (201).

Das Ergebnis wird ein Enum statt `(Vorschlag, bool)`, etwa
`Einreichung { Neu(Vorschlag), Wiederholung(Vorschlag), Tagesgrenze, ZuVieleOffene }` (Name dem
Builder).

Antwort im Handler: beide Grenzen `ApiError::rate_limited(..)` mit `Retry-After` **3600** bei der
Tagesgrenze und **300** bei den offenen, Text je Grenze unterscheidbar (Code bleibt
`rate_limited`). Eine Grenze schreibt eine Sammelzeile ins Log wie der Einwurf
(`SammelzeileJe`, `src/public_api/einwurf/routen.rs`), nicht eine Zeile je Anfrage.

OpenAPI-Beschreibung der 429 nennt beide Grenzen und dass eine Wiederholung nicht betroffen ist.

### 2. Liste mit Deckel (`GET /api/incidents/{id}/report-suggestions`)

- `LISTE_MAX: i64 = 200`. `offene()` bekommt `LIMIT`, Reihenfolge bleibt älteste zuerst
  (`empfangen_at, id`): die ältesten laufen zuerst ab und sollen zuerst bearbeitet werden.
- Neue Antwort (englische Wire-Felder, neuer Typ):

  ```json
  {
    "items": [ /* ReportSuggestion wie heute, plus access */ ],
    "more": 37,
    "by_access": [ { "id": "…", "name": "Mesh-Brücke ELW", "count": 237 } ]
  }
  ```

  - `items`: höchstens `LISTE_MAX`.
  - `more`: Zahl der offenen, nicht abgelaufenen Vorschläge über `items` hinaus (0, wenn alle
    drin sind).
  - `by_access`: je Zugang mit offenen Vorschlägen an diesem Einsatz Kennung, Name
    (`maschinenzugang.name`) und Anzahl, absteigend nach Anzahl. Ein gelöschter Zugang
    (`zugang_id` NULL) kann nicht vorkommen, weil Abschnitt 4 seine Vorschläge verfallen lässt.
  - Jeder `ReportSuggestion` bekommt `access: { id, name }`, damit die Zeile ihren Zugang kennt.
- Neue Response-Typen in `src/routes/meldung_vorschlag.rs`, `scripts/check-typ-codegen.sh`,
  beide generierten Dateien mitcommitten (`src/AGENTS.md`).
- Der Modulzähler (`vorschlaege_offen`, `meldung/repo.rs`) bleibt die Gesamtzahl am Einsatz.

### 3. Sammelverwerfen je Zugang

- Route `POST /api/incidents/{id}/report-suggestions/discard`, Body `{ "access_id": "…" }`,
  Antwort `200 { "discarded": n }` (n darf 0 sein). Gate `EinsatzSchreibzugriff<Meldungen>`,
  dazu `kein_geraet` und `kein_spiegel` wie das einzelne Verwerfen. Kein ETB- oder
  Audit-Eintrag (wie beim einzelnen Verwerfen, Design LLH-2112).
- Repo: ein `UPDATE … SET status='verworfen', erledigt_at, erledigt_von_id WHERE einsatz_id = ?
  AND zugang_id = ? AND status='offen' AND NOT abgelaufen` — eine Anweisung, also atomar.
- Nach dem Commit genau ein Live-Ereignis `meldung_vorschlag` (ungedrosselt, Abschnitt 5).
- Frontend (`frontend/src/meldungen/MeldungVorschlaege.tsx`): Titel zeigt die Gesamtzahl
  (`items.length + more`). Bei Schreibrecht steht über den Zeilen je Eintrag aus `by_access` ein
  Knopf „Alle N von ‚<Name>‘ verwerfen“ (danger) mit `Popconfirm` („Lässt sich danach nicht
  mehr übernehmen.“), Erfolg als `message.success("N Vorschläge verworfen")`. Unter der Liste,
  wenn `more > 0`: „und N weitere — ältere zuerst bearbeiten oder verwerfen“.

Skizze:

```
Vorschläge · unverifiziert (237)
[ Alle 237 von „Mesh-Brücke ELW“ verwerfen ]
──────────────────────────────────────────────
09:41  Mesh · Trupp 2 (signiert)
Keller läuft voll
[ Als Meldung übernehmen ] [ Verwerfen ]
… (bis 200 Zeilen)
und 37 weitere — ältere zuerst bearbeiten oder verwerfen
```

### 4. Verfall ohne Freigabe oder mit widerrufenem Zugang

`ist_abgelaufen_sql!` bekommt zwei Bedingungen dazu (weiter `?1` = jetzt):

- `NOT EXISTS (SELECT 1 FROM maschinenzugang_freigabe f WHERE f.zugang_id = v.zugang_id AND
  f.einsatz_id = v.einsatz_id)` — deckt Widerruf (löscht die Freigabe), Ende der Freigabe,
  Umstellen auf einen anderen Einsatz, Entzug des Rechts und gelöschten Zugang
  (`zugang_id` NULL) ab.
- `EXISTS (SELECT 1 FROM maschinenzugang z WHERE z.id = v.zugang_id AND (z.zustand =
  'widerrufen' OR (z.gueltig_bis IS NOT NULL AND z.gueltig_bis <= ?1)))` — für den Fall, dass
  ein Zugang widerrufen oder abgelaufen ist, aber eine Freigabezeile noch liegt.

Damit gelten Liste, Zähler, Deckel (Abschnitt 1), Übernehmen (409) und Verwerfen (409) sofort.
Bewusst: Wird dieselbe Freigabe binnen 12 h wieder erteilt, sind die alten Vorschläge wieder
offen. Der Löschlauf (`purge`) bleibt unverändert.

Live: Widerruf, Ende und Umstellen der Freigabe senden an den betroffenen Einsatz ein
`meldung_vorschlag`, damit offene Listen den Verfall ohne Neuladen zeigen (an den Stellen, die
heute die Freigabe ändern; Fundstellen ermittelt der Builder).

### 5. Live-Ereignis `meldung_vorschlag` mit Bündelung

- Neue Variante `LiveEvent::MeldungVorschlag => "meldung_vorschlag"`, `modul_keys` =
  `&["meldungen"]` (das Objekt gehört zum Modul Meldungen; kein Leak, die Liste liegt hinter
  `EinsatzLesezugriff<Meldungen>`). ADR-0003: Eintrag im Enum-Wire-Kontrakt
  (`tests/enum_wire_kontrakt.rs`) und in `EINSATZ_STREAM_EVENTS`
  (`frontend/src/api/queryKeys.ts`) mit den Keys `meldungVorschlaege` und `modulZaehler`.
  `meldungVorschlaege` fällt aus der Liste von `meldung` heraus, **außer** Übernehmen: das sendet
  weiter `meldung` und dazu `meldung_vorschlag`.
- Neue Vorschläge über `LiveHub::publiziere_meldung_vorschlag(einsatz_id)` mit Bündelung je
  Einsatz, Fenster `VORSCHLAG_BUENDEL = 5 s`:
  - Liegt das letzte Ereignis dieses Einsatzes länger als 5 s zurück → sofort senden.
  - Sonst ein nachlaufendes Ereignis am Ende des Fensters planen, höchstens eins je Einsatz;
    weitere Aufrufe im Fenster tun nichts.
  - Ergebnis: höchstens zwei Ereignisse je 5 s, und das letzte folgt immer dem letzten Vorschlag.
- Verwerfen (einzeln und gesammelt), Freigabe-Änderungen und Übernehmen senden ungedrosselt
  `publiziere_einsatz(…, MeldungVorschlag)`: das sind Handgriffe von Menschen.

## Prüfung (Akzeptanz)

- Der 201. offene Vorschlag eines Zugangs an einem Einsatz bekommt 429 mit `Retry-After: 300`;
  nach dem Verwerfen eines Vorschlags geht der nächste wieder durch (Integrationstest in
  `tests/public_api_meldung_vorschlag.rs`).
- Der 1 001. neue Vorschlag eines Zugangs in 24 h bekommt 429 mit `Retry-After: 3600` (Repo-Test
  mit gesetzten `empfangen_at`, nicht 1 000 HTTP-Anfragen).
- Eine Wiederholung am Deckel antwortet 200 mit dem Bestand.
- Die Liste liefert höchstens 200, `more` und `by_access` stimmen.
- Nach Widerruf des Zugangs, nach Ende der Freigabe und nach Umstellen auf einen anderen Einsatz
  sind seine offenen Vorschläge abgelaufen (Liste leer, Zähler 0, Übernehmen 409).
- Sammelverwerfen verwirft nur die offenen des genannten Zugangs an diesem Einsatz; fremder
  Einsatz, Gerät, Spiegel und Mitarbeit werden abgewiesen.
- Bündelung: mit eingespeister Zeit — erster Aufruf sendet, weitere im Fenster senden einmal am
  Ende, nach dem Fenster wieder sofort.
- Frontend: Komponententest für Titelzahl, „und N weitere“ und den Sammelknopf mit Rückfrage.

## Nach dem Review entschieden

**Ruhende Freigabe am Hub** (30.11.2026, von Ruben an Claude übertragen): Meldet sich die Instanz
für die Org bei einem Hub, ruht die Freigabe eines Zugangs mit mehr als `meldungen:write`
(ADR-0113). Sie gilt im Ablaufprädikat trotzdem als wirksam; die offenen Vorschläge des Zugangs
bleiben bis zum 12-Stunden-Ablauf stehen.

- Ruhen ist vorübergehend und endet mit der Kopplung von selbst; reine Meldungszugänge ruhen nie.
- Neue Vorschläge lehnt der Extractor während der Kopplung ab; der Bestand ist auf 200 gedeckelt
  und mit einem Handgriff verwerfbar. Eine Flut entsteht so nicht.
- Sie verfallen zu lassen hieße, Hub-Kopplung und Scopes in das Ablaufprädikat zu ziehen, und
  versteckte Meldungen, die vor der Kopplung rechtmäßig eingingen.

## Dem Builder überlassen

- Namen der Rust-Typen, Konstanten und Funktionen.
- Wie die Bündelung die Zeit einspeist (Parameter wie `drossel.rs` oder ein Uhr-Trait) und ob
  das nachlaufende Ereignis per `tokio::spawn` mit `sleep` oder über einen vorhandenen Takt läuft.
- Ob `by_access` und `more` in einer oder mehreren Abfragen entstehen.
- Genaue Texte der 429-Meldungen und der Oberfläche im Rahmen oben.
- Die Bilder der Änderung (Wegwerf-Spec mit Vorschlägen aus zwei Zugängen, einer davon über 200).
