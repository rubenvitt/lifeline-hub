---
id: ADR-0118
titel: Meldungsvorschläge eines Maschinenzugangs sind je Zugang gedeckelt und verfallen mit seiner Freigabe
status: akzeptiert
datum: 2026-11-30
gilt_fuer:
  - crates/lifeline-fachmodule/src/meldung/vorschlag.rs
  - crates/lifeline-fachmodule/src/public_api/meldung_vorschlag.rs
  - src/routes/meldung_vorschlag.rs
herleitung:
  - docs/superpowers/specs/2026-11-30-r6jk3jwn-meldungsvorschlaege-deckeln-design.md
---

# ADR-0118: Meldungsvorschläge eines Maschinenzugangs sind je Zugang gedeckelt und verfallen mit seiner Freigabe

## Regeln

- MUST: Ein Zugang hält an einem Einsatz höchstens `OFFENE_JE_ZUGANG` (200) offene, nicht
  abgelaufene Vorschläge und legt in 24 Stunden höchstens `NEUE_JE_TAG` (1 000) neue ab
  (`meldung::vorschlag`). Darüber antwortet `POST /api/v1/report-suggestions` mit 429
  `rate_limited` und `Retry-After`.
- MUST: Eine Wiederholung (`external_id` am Zugang bekannt) antwortet 200 mit dem Bestand, auch an
  einer Grenze; die Prüfung auf Wiederholung geht den Deckeln voraus.
- MUST: Ein offener Vorschlag gilt als abgelaufen, sobald sein Zugang den Einsatz nicht mehr
  freigegeben hat oder widerrufen bzw. abgelaufen ist. Bestimmt wird das beim Lesen im einen
  Prädikat `ist_abgelaufen_sql!`, nicht durch einen Zustandswechsel.
- MUST: Die interne Liste liefert höchstens `LISTE_MAX` (200) Vorschläge und nennt den Rest
  (`more`) und die Zahl je Zugang (`by_access`).
- MUST: Neue Vorschläge melden sich live als `meldung_vorschlag` über
  `LiveHub::publiziere_meldung_vorschlag` (gebündelt je Einsatz), nicht als `meldung`.
- SHOULD: Alle offenen Vorschläge eines Zugangs lassen sich in einer Anweisung verwerfen
  (`POST …/report-suggestions/discard`).

## Prüfung

```sh
verlange 'pub const OFFENE_JE_ZUGANG: i64 = 200;' crates/lifeline-fachmodule/src/meldung/vorschlag.rs
verlange 'pub const NEUE_JE_TAG: i64 = 1_000;' crates/lifeline-fachmodule/src/meldung/vorschlag.rs
verlange 'pub const LISTE_MAX: i64 = 200;' crates/lifeline-fachmodule/src/meldung/vorschlag.rs
verlange 'FROM maschinenzugang_freigabe f' crates/lifeline-fachmodule/src/meldung/vorschlag.rs
verlange 'publiziere_meldung_vorschlag' crates/lifeline-fachmodule/src/public_api/meldung_vorschlag.rs
verbiete 'LiveEvent::Meldung\b' crates/lifeline-fachmodule/src/public_api/meldung_vorschlag.rs
```

## Kontext

Ein Zugang mit `meldungen:write` konnte nur durch Drossel und Größe begrenzt rund 86 000
Vorschläge am Tag ablegen; jeder löste das Neuladen aller Meldungsabfragen bei allen Clients aus,
und die Liste kam ohne `LIMIT`. Widerruf oder Ende der Freigabe stoppten nur den Zufluss. Das
Security-Review vom 29.11.2026 (LLH-2165, API-01) nannte das; das Design-Doc von LLH-2112 hatte
die Tagesgrenze offen gelassen.

## Konsequenzen

Ein einzelner Zugang kann Platte und Meldungsseite nicht mehr fluten; eine legitime Brücke liegt
weit unter den Deckeln. Die Liste ist ein Objekt statt eines Arrays (nur das eigene Frontend liest
sie). Wird eine Freigabe binnen 12 Stunden wieder erteilt, sind die alten Vorschläge wieder offen.
Eine ruhende Freigabe am Hub (ADR-0113) gilt als wirksam: ihre Vorschläge bleiben bis zum Ablauf
stehen (Begründung im Design-Doc, „Nach dem Review entschieden“).
