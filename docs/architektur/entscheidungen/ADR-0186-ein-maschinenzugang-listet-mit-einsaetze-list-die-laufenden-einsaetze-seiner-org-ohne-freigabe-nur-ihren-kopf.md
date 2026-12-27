---
id: ADR-0186
titel: Ein Maschinenzugang listet mit einsaetze:list die laufenden Einsätze seiner Org ohne Freigabe, nur ihren Kopf
status: akzeptiert
datum: 2026-12-19
gilt_fuer:
  - crates/lifeline-fachmodule/src/public_api/einsaetze.rs
  - crates/lifeline-fachmodule/src/public_api/scope.rs
  - crates/lifeline-fachmodule/src/public_api/mod.rs
  - frontend/src/api/anbindungen.ts
herleitung:
  - docs/superpowers/specs/2026-12-19-sqkfik43-api-einsatzliste-org-design.md
---

# ADR-0186: Ein Maschinenzugang listet mit einsaetze:list die laufenden Einsätze seiner Org ohne Freigabe, nur ihren Kopf

Präzisiert ADR-0096 („Einsatzbezogenes Lesen braucht die Freigabe der Einsatzleitung“): Den Kopf
laufender Einsätze aufzulisten ist kein einsatzbezogenes Lesen. Alles darüber hinaus bleibt an
der Freigabe nach ADR-0113.

## Regeln

- MUST: `einsaetze:list` ist ein Scope ohne Einsatzbezug (`Scope::has_einsatzbezug` ist
  `false`); ein Zugang nur mit ihm ist nicht freigebbar, und die Regel von ADR-0113, den Einsatz
  nie aus der Org des Zugangs zu bestimmen, gilt für ihn nicht.
- MUST: `GET /api/v1/organization/incidents` liefert die Einsätze mit der Org des Zugangs,
  `status = 'aktiv'` und ohne `geloescht_at`, auch Übungen und Spiegel, der zuletzt begonnene
  zuerst. Ein Spiegel mit beendetem Abgleich (`einsatz_spiegel.beendet_at`) fehlt.
- MUST: Ein Eintrag trägt nur `id`, `einsatznummer`, `bezeichnung`, `stichwort`, `einsatzart`
  und `begonnen_at` (Schema `EinsatzKopf`); ein weiteres Feld braucht eine neue Entscheidung.
- MUST NOT: Die Liste nennt Einsatzort, Koordinate, Leitstellennummer, Sachverhalt, meldende
  Stelle oder Personen.
- MUST NOT: Eine Ereignisart hängt an `einsaetze:list`; die Antwort trägt keinen Cursor.
- MUST: An einer Instanz, die sich für die Org bei einem Hub meldet, gilt ein Zugang mit
  `einsaetze:list` wie jeder andere außer dem reinen Meldungszugang als `instanz_gekoppelt`.
- MUST: `GET /api/v1/incidents`, `GET /api/v1/situation` und die Freigabe bleiben unverändert:
  `einsaetze:list` öffnet keine dieser Routen.

## Prüfung

```sh
verlange 'EinsaetzeList => "einsaetze:list"' crates/lifeline-fachmodule/src/public_api/scope.rs
verlange 'path = "/api/v1/organization/incidents"' crates/lifeline-fachmodule/src/public_api/einsaetze.rs
verlange 'ScopeAnforderung::Scope\(Scope::EinsaetzeList\)' crates/lifeline-fachmodule/src/public_api/mod.rs
verlange "status = 'aktiv' AND geloescht_at IS NULL" crates/lifeline-fachmodule/src/public_api/einsaetze.rs
verlange 's\.beendet_at IS NOT NULL' crates/lifeline-fachmodule/src/public_api/einsaetze.rs
verbiete 'Scope::EinsaetzeList' crates/lifeline-fachmodule/src/public_api/events.rs crates/lifeline-fachmodule/src/public_api/freigabe.rs
verlange "'einsaetze:list'" frontend/src/api/anbindungen.ts
```

## Kontext

Eine Personalplanung der iuk-suite soll ihren Hub-Einsatz aus einer Liste wählen (IDA-419). Mit
`einsaetze:read` sieht ein Zugang nur den einen Einsatz, den die Einsatzleitung freigegeben hat
(ADR-0113); vor der Freigabe, etwa bei einer Veranstaltung, ist die Liste leer. Ruben hat am
09.12.2026 entschieden, dafür zuerst den Hub zu erweitern (LLH-2564), am 19.12.2026 diesen Weg.

## Konsequenzen

Ein Fremdsystem erfährt ohne Zutun der Einsatzleitung, welche Einsätze laufen, aber nur so viel,
wie es zum Wiedererkennen braucht. `bezeichnung` und `stichwort` sind Freitext: Was dort steht,
geht an jeden Zugang der Org mit `einsaetze:list`. Eindeutig ist nur `id`; ein Spiegel trägt die
Einsatznummer des ELW, die eine Nummer des Hubs doppeln kann. Es fragt die Liste ab, statt Ereignisse zu bekommen. Lesen
bleibt an der Freigabe; wer mehr will, braucht weiter `einsaetze:read` und die Freigabe.
