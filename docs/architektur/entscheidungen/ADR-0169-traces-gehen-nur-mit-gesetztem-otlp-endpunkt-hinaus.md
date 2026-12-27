---
id: ADR-0169
titel: Traces gehen nur mit gesetztem OTLP-Endpunkt hinaus, über eine gemeinsame Crate
status: akzeptiert
datum: 2026-12-08
gilt_fuer:
  - crates/lifeline-telemetry/**
  - src/main.rs
  - karten-service/src/main.rs
herleitung:
  - Zunder LLH-2522 (Tracing Stufe 2, Auftrag 08.12.2026)
---

# ADR-0169: Traces gehen nur mit gesetztem OTLP-Endpunkt hinaus, über eine gemeinsame Crate

## Regeln

- MUST: `lifeline-hub` und `karten-service` richten Log und Traces nur über
  `lifeline_telemetry::init` ein (`crates/lifeline-telemetry/src/lib.rs`).
- MUST NOT: ohne `OTEL_EXPORTER_OTLP_ENDPOINT` entsteht kein Exporter und keine Verbindung;
  `traceparent` wird dann weder gelesen noch gesendet.
- MUST: `traceparent` geht nur an eigene Dienste (karten-service) hinaus, nie an Fremddienste
  (Geocoder, Fachebenen, Adapter, Webhooks).
- MUST NOT: kein Request- oder Response-Body, keine Abfrage, kein Token und keine vollständige
  SQL-Anweisung als Span-Attribut; Datenbank-Spans tragen nur `db.query.summary`.
- SHOULD: Ein Hintergrundlauf mit echter Arbeit (Sicherung, Aufbewahrung, Zustellung, Abruf, Bau)
  bekommt je Lauf einen eigenen Wurzel-Span (`info_span!(parent: None, "lauf", otel.name = …)`).

## Prüfung

```sh
verbiete 'tracing_subscriber::fmt\(\)' 'src/main.rs' 'karten-service/src/main.rs'
verlange 'lifeline_telemetry::init' 'src/main.rs'
verlange 'lifeline_telemetry::init' 'karten-service/src/main.rs'
verbiete 'propagation_headers' 'crates/lifeline-fachmodule/src/adapter/**' 'crates/lifeline-fachmodule/src/public_api/**' 'crates/lifeline-fachmodule/src/geocoding/**'
```

## Kontext

Der Server des Projekts sammelt Traces in Tempo; Traefik liefert je Anfrage einen Trace und
`traceparent`. Installationen bei Organisationen haben meist keinen Collector und dürfen keinen
Netzverkehr zu einem Ziel bekommen, das sie nicht eingetragen haben. Hub und karten-service
brauchen dieselbe Einrichtung, sonst laufen Log-Format und Felder auseinander.

## Konsequenzen

Ohne Variable bleibt alles wie zuvor, auch die Textzeilen des Logs (Felder `otel.*`/`http.*`
blendet das Text-Log aus). Mit Variable kosten Spans und Datenbank-Spans etwas Rechenzeit; der
Export läuft im eigenen Thread. Ein ausgefallener Collector fällt nur durch fehlende Traces auf,
weil die internen Logs des SDK aus sind.
