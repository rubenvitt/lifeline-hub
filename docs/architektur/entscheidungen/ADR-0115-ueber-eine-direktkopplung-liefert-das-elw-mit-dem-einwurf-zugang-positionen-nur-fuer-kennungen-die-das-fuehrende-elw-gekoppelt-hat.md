---
id: ADR-0115
titel: Über eine Direktkopplung liefert das ELW mit dem Einwurf-Zugang Positionen nur für Kennungen, die das führende ELW gekoppelt hat
status: akzeptiert
datum: 2026-11-28
gilt_fuer:
  - crates/lifeline-fachmodule/src/ortung/fern.rs
  - crates/lifeline-fachmodule/src/ortung/kopplung.rs
  - src/routes/ortung.rs
  - crates/lifeline-fachmodule/src/instanz/spiegel/abgleich.rs
  - crates/lifeline-fachmodule/src/fahrzeug/disposition_repo.rs
herleitung:
  - docs/superpowers/specs/2026-11-28-u2nn8yzi-ortung-direktkopplung-elw-design.md
---

# ADR-0115: Über eine Direktkopplung liefert das ELW mit dem Einwurf-Zugang Positionen nur für Kennungen, die das führende ELW gekoppelt hat

Ergänzt ADR-0109; ADR-0109 gilt weiter, soweit nicht eine Regel hier sie für `vor_ort` erweitert.

## Regeln

- MUST: Über eine Kopplung der Art `vor_ort` tragen beide Paketrichtungen des Spiegelabgleichs
  Anfragen (`tracking_requests`, `tracking_candidates_wanted`) und Antworten
  (`tracking_positions`, `tracking_candidates`). Über `standard` bleibt es bei ADR-0109: nur das
  ELW fragt, nur der Hub antwortet.
- MUST: Das liefernde ELW liefert nur auf Anfrage des Gegenübers, nur über die Org-Abbildung der
  Kopplung (ADR-0039) und nur für einen Zugang dieser Org mit `positionen:write`, der weder
  widerrufen noch abgelaufen ist. Sonst entfällt der Eintrag stumm.
- MUST: Der Org-Schalter „Ortung im Einsatz“ gilt je ELW und muss auf beiden Seiten an sein: das
  führende ELW prüft ihn beim Koppeln, Anfragen und Übernehmen, das liefernde beim Beantworten.
- MUST NOT: Die Kandidatenliste (`RemoteTrackingCandidate`) trägt Koordinaten.
- MUST: Geliefert wird nur aus `position_letzte` (eigener Einwurf, ADR-0023). MUST NOT: Ein ELW
  gibt eine Position weiter, die es selbst über eine Kopplung bekommen hat.
- MUST NOT: Die Anfragen des Gegenübers stehen in der Datenbank. Im Speicher liegen sie je
  Kopplung höchstens einen Takt, längstens 30 s (`ANFRAGEN_DAUER`), ohne Koordinaten, und werden
  nur zum Beantworten gelesen.
- MUST: Antworten entstehen außerhalb der Schreibtransaktion des Abgleichs, ebenso die Anfragen
  der gerufenen Seite (die rufende baut sie wie seit ADR-0109 beim Zusammenstellen der Anfrage).
  Beide bekommen nur den Restplatz bis `SPIEGEL_MAX`. Ein Fehler dieses Wegs lässt den Abgleich
  nicht scheitern.
- MUST: Geschrieben wird nur am führenden ELW über `ortung::schreibe_position` mit Quelle
  `einwurf`, an einem aktiven Fahrzeug eines aktiven, nicht gespiegelten Einsatzes; kein
  Nachlauf (ADR-0109).
- MUST: `PROTOKOLL_SPIEGEL` bleibt; ein Gegenüber mit Stand LLH-2119 nutzt die Gegenrichtung nicht,
  und der Abgleich bricht daran nicht.
- MUST NOT: Ein Protokoll trägt Kennung, Schlüssel oder Koordinaten; Fehler dieses Wegs zählt
  eine Sammelzeile ohne Kennung.

## Prüfung

```sh
# Geliefert wird nur aus dem eigenen Einwurf; fern.rs schreibt kein Fahrzeug.
verlange 'position_letzte' crates/lifeline-fachmodule/src/ortung/fern.rs
verbiete 'UPDATE einsatz_fahrzeug' crates/lifeline-fachmodule/src/ortung/fern.rs
# Die Anfragen des Gegenübers liegen nur im Speicher, mit Verfall, nie in der Datenbank.
verbiete 'INSERT INTO|CREATE TABLE' crates/lifeline-fachmodule/src/ortung/fern.rs
verlange 'ANFRAGEN_DAUER' crates/lifeline-fachmodule/src/ortung/fern.rs
# Fragen, Antworten und Übernehmen beider Richtungen in einem Baustein.
verlange 'fn answer_requests' crates/lifeline-fachmodule/src/ortung/fern.rs
verlange 'fn build_requests' crates/lifeline-fachmodule/src/ortung/fern.rs
verlange 'fn apply_answer' crates/lifeline-fachmodule/src/ortung/fern.rs
# Kein Logfeld trägt Kennung, Schlüssel oder Koordinaten (wie ADR-0109).
verbiete 'tracing::[a-z]+!\(.*[%?( ](kennung|schluessel|lat|lon|koordinaten)[ ,=)]' crates/lifeline-fachmodule/src/ortung/fern.rs
verbiete '^ *[%?]?(kennung|schluessel|lat|lon|koordinaten)( =|,$)' crates/lifeline-fachmodule/src/ortung/fern.rs
verlange 'SammelzeileJe' crates/lifeline-fachmodule/src/ortung/fern.rs
```

## Kontext

Eine Direktkopplung zweier ELW (`vor_ort`) macht keine Seite zum Hub: Beide nehmen Einwurf an, und
führen kann jede, gleich welche den Abgleich ruft. Meldet ein Gerät an das ELW, das den Einsatz
nur spiegelt, erreichte die Position das Fahrzeug nie. Der Weg aus ADR-0109 deckte nur die
Standardkopplung ab. Entschieden am 28.11.2026 (LLH-2144).

## Konsequenzen

Ruft das führende ELW, kommt die Position binnen eines Abgleichs (≈ 5 s); wird es gerufen, fahren
die Anfragen in seiner Antwort mit, und die Position kommt einen Takt später (≈ 10 s). Ketten über
mehr als eine Kopplung gibt es nicht. Ein Partner mit älterem Stand antwortet nie; der Dialog
nennt das je Quelle, ohne die übrigen Kennungen zu sperren.
