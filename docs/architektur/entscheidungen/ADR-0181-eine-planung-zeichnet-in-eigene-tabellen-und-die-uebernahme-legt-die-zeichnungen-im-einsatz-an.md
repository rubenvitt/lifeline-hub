---
id: ADR-0181
titel: Eine Planung zeichnet in eigene Tabellen, die Übernahme legt die Zeichnungen im Einsatz an
status: akzeptiert
datum: 2026-12-12
gilt_fuer:
  - migrations/0461_planung_zeichnung.sql
  - crates/lifeline-fachmodule/src/planung/karte.rs
  - src/routes/planung_karte.rs
  - crates/lifeline-fachmodule/src/planung/uebernahme.rs
  - crates/lifeline-fachmodule/src/planung/kopie.rs
  - frontend/src/pages/lagekarte/zeichnungsAblage.ts
  - frontend/src/karte/**
herleitung:
  - docs/superpowers/specs/2026-12-12-v9e7fa32-zeichnen-an-planungen-design.md
  - https://zunder.rubeen.dev/#/aufgabe/v9e7fa32vsmon2v2fvk8gi8o
---

# ADR-0181: Eine Planung zeichnet in eigene Tabellen, die Übernahme legt die Zeichnungen im Einsatz an

## Regeln

Die Regel für das Frontend steht in `frontend/src/pages/lagekarte/AGENTS.md`, „Karte ohne
Einsatz“ (Karte einer Planung); hier nur die Entscheidung:

- MUST: Zonen und freie taktische Zeichen einer Planung liegen in `planung_zone` und
  `planung_zeichen`, mit `ON DELETE CASCADE` an `planung`; sie stehen nie in `lage_zone` oder
  `freies_zeichen` mit einem Ersatz-Einsatz.
- MUST: Eine Planung kennt nur die Zonentypen der reinen Zeichnung (`absperrbereich`,
  `absperrgrenze`, `sperrgebiet`, `freie_skizze`); Datenbank (`CHECK`) und `typ_in_planung`
  sagen dasselbe.
- MUST: Jede schreibende Route der Planungskarte prüft das Planungsrecht (`PlanungsZugriff`) und
  schreibt über `schreibbar_tx` (409 nach der Übernahme).
- MUST: Die Übernahme legt alle Zeichnungen als Zonen und freie Zeichen des neuen Einsatzes an,
  über die Anlegewege der Lagekarte und in derselben Transaktion, auch wenn die Vorlage die
  Lagekarte abschaltet. „Als Kopie anlegen“ kopiert sie mit.
- MUST: Das Frontend schreibt Zeichnungen nur über eine `ZeichnungsAblage`; die Karte einer
  Planung ruft keine Einsatzroute.
- SHOULD: Ein neuer Zonentyp für Planungen ist eine Änderung dieser ADR, nicht nur der Liste.

## Prüfung

```sh
verlange "CHECK \(typ IN \('absperrbereich','absperrgrenze','sperrgebiet','freie_skizze'\)\)" 'migrations/0461_planung_zeichnung.sql'
verlange 'REFERENCES planung\(id\) ON DELETE CASCADE' 'migrations/0461_planung_zeichnung.sql'
verlange 'pub fn typ_in_planung' 'crates/lifeline-fachmodule/src/planung/karte.rs'
verlange 'schreibbar_tx' 'crates/lifeline-fachmodule/src/planung/karte.rs'
verlange 'PlanungsZugriff' 'src/routes/planung_karte.rs'
verlange 'karte::paket_tx' 'crates/lifeline-fachmodule/src/planung/uebernahme.rs'
verlange 'karte::kopieren_tx' 'crates/lifeline-fachmodule/src/planung/kopie.rs'
verlange 'export function planungAblage' 'frontend/src/pages/lagekarte/zeichnungsAblage.ts'
verbiete '/api/incidents' 'frontend/src/karte/KartePage.tsx' 'frontend/src/karte/KartenZeichnen.tsx' 'frontend/src/karte/PlanungKartePage.tsx'
```

## Kontext

Die Lagekarte gehört zu einem Einsatz; an einer Planung gibt es noch keinen. Wer einen
Sanitätsdienst vorbereitet, will Absperrungen und Stellen trotzdem vorher zeichnen und sie mit
der Übernahme auf der Lagekarte haben (LLH-2582). Ein Ersatz-Einsatz oder eine nullbare
`einsatz_id` an `lage_zone` hätte jede Einsatzabfrage, jedes Recht und den Live-Strom der
Lagekarte berührt.

## Konsequenzen

Zeichnungen einer Planung leben und sterben mit ihr (Aufbewahrung wie die Planung). Gefahren-
gebiete, Bezirke und Ansichten gibt es an einer Planung nicht; sie entstehen erst im Einsatz.
Die Zeichenwerkzeuge bleiben eine Fassung (`useKartenInteraktion` mit Ablage), eine zweite
Ablage (etwa LLH-2583) kommt ohne Kopie der Werkzeuge aus.
