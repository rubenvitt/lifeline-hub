# LLH-2564 · Öffentliche API v1: laufende Einsätze der Org als Liste

Zunder: https://zunder.rubeen.dev/#/aufgabe/sqkfik43fsnesil86lcdy66n
Herkunft: IDA-419 (iuk-suite, Schichtplanung wählt ihren Hub-Einsatz aus einer Liste),
Entscheidung Ruben 09.12.2026 „Erst Hub erweitern“. Entwurf zur Freigabe, 19.12.2026.

## Ausgangslage

`GET /api/v1/incidents` (Scope `einsaetze:read`) liefert nur Einsätze, die die Einsatzleitung für
genau diesen Zugang freigegeben hat, heute höchstens einen (ADR-0113, eindeutiger Index
`maschinenzugang_freigabe(zugang_id)`). Eine Personalplanung, die für eine Veranstaltung vor der
Freigabe entsteht, findet dort nichts. ADR-0113 verbietet, den Einsatz eines Scopes mit
Einsatzbezug aus der Org des Zugangs zu bestimmen; eine org-weite Liste braucht deshalb einen
Scope **ohne** Einsatzbezug und eine eigene ADR.

## Ansätze

- **A (empfohlen): neuer Scope `einsaetze:list`, eigene Route `GET /api/v1/organization/incidents`,
  nur der Kopf zur Wiedererkennung.** Klar getrennt von der Freigabe: Was der Zugang listen darf,
  sagt allein die Org, was er lesen darf, weiter allein die Freigabe.
- B: `GET /api/v1/incidents` antwortet je nach Scope anders (mit `einsaetze:list` alle der Org).
  Verworfen: eine Route mit zwei Bedeutungen, ein Zugang mit beiden Scopes sähe nicht mehr, was
  freigegeben ist, und die Regel von ADR-0113 („nie aus der Org“) bräche an derselben Route.
- C: `GET /api/v1/incidents/running` neben `{id}`. Verworfen: neues Glossarwort, und der Pfad
  liegt unter einer Route, deren Inhalt die Freigabe bestimmt.

## Entscheidungen

1. **Scope `einsaetze:list`**, ohne Einsatzbezug (`has_einsatzbezug` bleibt bei `lage:read`,
   `einsaetze:read`, `meldungen:write`). Klartext in der Verwaltung: „Laufende Einsätze
   auflisten“. Ein Zugang nur mit diesem Scope ist nicht freigebbar (kein Schalter im Paneel
   „Anbindungen“ eines Einsatzes) und wirkt sofort.
2. **Route `GET /api/v1/organization/incidents`** (`organization` und `incidents` stehen im
   Glossar, ADR-0097), `operation_id` `get_einsaetze_der_org`, Tag „Einsätze“, Antwort signiert
   wie jede v1-Route. Abrufprotokoll und Drosselung kommen über den `MachineClient`-Extractor
   (wie bei jeder v1-Route), nichts Eigenes.
3. **Felder** (eigenes Schema `EinsatzKopf`, nicht `Einsatz`): `id`, `einsatznummer`,
   `bezeichnung`, `stichwort`, `einsatzart`, `begonnen_at`. Leere Felder fehlen wie bei
   `Einsatz`. **Nicht** dabei: Einsatzort, Koordinate, Leitstellennummer, Status. Ein Status
   trüge nichts, weil die Liste nur laufende Einsätze enthält. Die `id` ist dieselbe wie in
   `einsaetze:read`, also auch die, die IDA-416 heute aus dem Link liest.
4. **Antwort** `EinsatzlisteResponse { einsaetze: [EinsatzKopf] }`, **ohne Cursor**: zu dieser
   Liste gibt es keine Ereignisse (Entscheidung 6). Sortiert nach `begonnen_at` absteigend, dann
   `id` absteigend. Keine Seiten, weil laufende Einsätze einer Org wenige sind.
5. **Menge:** Einsätze mit `org_id` des Zugangs, `status = 'aktiv'`, `geloescht_at IS NULL`.
   Dazu gehören Übungen (die `einsatzart` sagt es) und Einsätze, die ein ELW führt und der Hub
   als Spiegel hält: Für eine Planung sind beide ein Einsatz der Org. Beendete und gelöschte
   Einsätze fehlen, auch Vorplanungen (die werden erst mit der Übernahme ein Einsatz). Nach dem
   Review ergänzt: Ein Spiegel mit beendetem Abgleich (`einsatz_spiegel.beendet_at`) fehlt, weil
   der Hub nicht mehr weiß, ob der ELW ihn noch führt; sonst bliebe er für immer „laufend“.
6. **Keine Ereignisse:** `events:read` öffnet mit `einsaetze:list` keine Ereignisart. Das
   Fremdsystem fragt die Liste ab, wenn es sie braucht (etwa beim Öffnen der Auswahl). Org-weite
   Ereignisse bräuchten eine eigene Entscheidung.
7. **Gekoppelte Instanz:** wie jeder Zugang außer dem reinen Meldungszugang. Meldet sich die
   Instanz für die Org bei einem Hub, lehnt der Extractor ab (`instanz_gekoppelt`), und die
   Verwaltung bietet dort nur `meldungen:write` an. Kein neuer Code: `is_nur_meldungen` greift
   schon. Die Suite spricht mit dem Hub, und der hält auch die Einsätze des ELW (Entscheidung 5).
8. **ADR-0186** „Ein Maschinenzugang listet mit `einsaetze:list` die laufenden Einsätze seiner
   Org ohne Freigabe, nur ihren Kopf“: MUST-Regeln für Scope ohne Einsatzbezug, Menge, Felder,
   keine Ereignisse, gekoppelte Instanz; Prüfung per `verlange`/`verbiete`. ADR-0113 bleibt
   unverändert, ihre Regel gilt weiter für Scopes mit Einsatzbezug; die neue ADR grenzt sich
   ausdrücklich ab.
9. **Verwaltung (Frontend):** `SCOPE_TEXT` und `SCOPE_WIRKT` (`true`) bekommen den Scope; die
   Auswahl beim Anlegen und Ändern einer Anbindung bietet ihn damit an. Typen aus dem neu
   erzeugten OpenAPI-Dokument.
10. **Doku:** `docs/api/maschinenzugang.md` (Scope-Tabelle, neuer Abschnitt „Laufende Einsätze
    auflisten“ mit Beispiel), `src/public_api/description.md`, `docs/api/public-v1.json`
    (Drift-Test), Anwenderkapitel `anbindungen.md` (ein Satz zum neuen Recht),
    Rust-Client `lifeline-machine-client` bekommt `einsaetze_der_org(...)` wie `lage(...)`.

## Tests

- Integration (`tests/public_api_einsatzliste.rs`): Zugang nur mit `einsaetze:list` sieht die
  laufenden Einsätze seiner Org ohne Freigabe; nicht die einer fremden Org, keinen beendeten,
  keinen gelöschten; Spiegel-Einsatz dabei, Spiegel mit beendetem Abgleich nicht; Reihenfolge. Zugang nur mit `einsaetze:read` bekommt
  `403 missing_scope`; `GET /api/v1/incidents` mit `einsaetze:list` allein ebenfalls 403.
  Gekoppelte Instanz: 401, Grund `instanz_gekoppelt` am Zugang. Abrufprotokoll zählt die Route.
- Unit: `EinsatzKopf` trägt genau die sechs Felder; `einsaetze:list` hat keinen Einsatzbezug;
  keine Ereignisart hängt an `einsaetze:list`.
- Bestehend unverändert grün: `public_api_einsaetze`, Freigabe, Lage, Ereignisse, Wire-Kontrakt
  (`enum_wire_kontrakt` bekommt den neuen Wert).
- Vitest: Auswahl der Anbindung zeigt „Laufende Einsätze auflisten“.

## Bilder der Änderung

Dialog „Anbindung anlegen“ mit dem neuen Recht (hell/dunkel) und die Antwort der Route aus dem
Rust-Client gegen die Übungslage.
