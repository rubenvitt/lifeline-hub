---
id: ADR-0130
titel: Das Relais begrenzt die Summe, lässt ungenutzte Zugänge verfallen und sperrt bei hohem Anteil ungültiger Token selbst
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - push-relais/src/api.rs
  - push-relais/src/senden.rs
  - push-relais/src/speicher.rs
  - push-relais/src/config.rs
  - push-relais/src/main.rs
herleitung:
  - docs/superpowers/specs/2026-12-02-dch0nw97-relais-gesamtgrenze-design.md
  - https://zunder.rubeen.dev/#/aufgabe/dch0nw97cxrrk6jgte2otfvk
---

# ADR-0130: Das Relais begrenzt die Summe, lässt ungenutzte Zugänge verfallen und sperrt bei hohem Anteil ungültiger Token selbst

Ergänzt [ADR-0090](ADR-0090-ios-push-laeuft-ueber-ein-relais-mit-ende-zu-ende-verschluesselter-nutzlast.md),
die unverändert gilt: `POST /v1/server` bleibt offen. Umgebungswerte und Vorgaben:
`docs/betrieb/push-relais.md`, „Umgebung“; Grenzen im Überblick: `push-relais/AGENTS.md`.

## Regeln

- MUST: `POST /v1/server` zählt zusätzlich über alle Adressen (Vorgabe 60 je Stunde),
  `POST /v1/senden` die Nachrichten über alle Zugänge (Vorgabe 10.000 je Minute); darüber 429 mit
  `Retry-After` bis zum Ende des Fensters.
- MUST: Eine abgewiesene Anfrage zählt in keiner Grenze, weder in der eigenen noch in der Summe.
- MUST: Die Grenze je Adresse zählt IPv6 je /56.
- MUST: Ein Zugang ohne jede Sendung verfällt 7 Tage nach `erstellt_at`, einer mit Sendung
  365 Tage nach `zuletzt_at`. Gelöscht wird beim Start, bei jeder Registrierung und beim
  Sendeaufruf des Zugangs selbst, der dann 401 `unbekannt` bekommt.
- MUST NOT: Ein gesperrter Zugang verfällt.
- MUST: Ein Zugang mit mindestens 200 Meldungen in 24 Stunden, davon mindestens 90 %
  `token_ungueltig`, wird gesperrt (`gesperrt_at`); die `warn`-Zeile trägt nur `server_id` und
  Zähler.
- MUST NOT: Der Zähler der Selbstsperre wird gespeichert; er lebt im Speicher, ein Neustart
  beginnt neu.
- MUST: Jede Zahl ist per `PUSH_RELAIS_*` einstellbar (`push-relais/AGENTS.md`, Konfiguration).
- MUST NOT: Ein weiterer Weg zur Sperre neben Unterbefehl und dieser Selbstsperre.

## Prüfung

```sh
verlange 'REGISTRIERUNGEN_GESAMT: u32 = 60;' push-relais/src/api.rs
verlange 'SENDUNGEN_GESAMT: u32 = 10_000;' push-relais/src/api.rs
verlange 'SPERRE_MINDESTMENGE: u32 = 200;' push-relais/src/api.rs
verlange 'SPERRE_ANTEIL_PROZENT: u8 = 90;' push-relais/src/api.rs
verlange 'header::RETRY_AFTER' push-relais/src/api.rs
verlange 's\[3\] & 0xff00' push-relais/src/api.rs
verlange 'ohne_sendung: Duration::from_secs\(7 \* 86_400\)' push-relais/src/speicher.rs
verlange 'nach_letzter_sendung: Duration::from_secs\(365 \* 86_400\)' push-relais/src/speicher.rs
verlange '"gesperrt_at IS NULL AND' push-relais/src/speicher.rs
verlange 'verfallene_loeschen\(&pool' push-relais/src/main.rs
verlange 'verfallene_loeschen\(&state\.pool' push-relais/src/api.rs
verlange 'verfallenen_zugang_loeschen' push-relais/src/senden.rs
verlange 'meldungen_zaehlen' push-relais/src/senden.rs
verbiete 'meldung|ungueltig' 'push-relais/migrations/*.sql'
verbiete '\.route\("/v1/[a-z/]*sperr' 'push-relais/src/**/*.rs'
```

## Kontext

Begrenzt war nur je Adresse (IPv6 je /64) und je `server_id`, und ein Zugang galt unbefristet.
Wer über viele Netze Zugänge sammelt und mit erfundenen Token sendet, schickt ein Vielfaches von
600 Nachrichten je Minute an Apple; APNs drosselt oder sperrt Anbieter mit vielen ungültigen
Token, und dann fällt iOS-Push für alle Instanzen aus (Befund HUEL-05, LLH-2209).

## Konsequenzen

Gesammelte Zugänge sind nach einer Woche ohne Sendung wertlos, die Summe an Apple ist gedeckelt,
und ein Zugang mit fast nur ungültigen Token sperrt sich selbst. Ein verfallener Zugang heilt
sich am Hub ohne Eingriff (401, einmal neu anmelden); im Alarmpfad kann diese Neuanmeldung an der
Gesamtgrenze der Registrierungen scheitern, dann geht der Push verloren und der nächste Versand
versucht es wieder. Wer die Gesamtgrenze ausschöpft, hält Neuanmeldungen aller Server bis zu
einer Stunde auf (R54).
