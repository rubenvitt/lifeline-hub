---
id: ADR-0163
titel: Ein am Push-Relais gesperrter Server fragt alle 15 Minuten mit leerem senden nach, der ELW springt weiter nicht ein
status: akzeptiert
datum: 2026-12-05
gilt_fuer:
  - crates/lifeline-fachmodule/src/ios_push/mod.rs
  - crates/lifeline-fachmodule/src/ios_push/repo.rs
  - src/main.rs
  - push-relais/src/senden.rs
herleitung:
  - docs/superpowers/specs/2026-12-05-atgy3rkd-relais-sperre-nachfrage-design.md
  - https://zunder.rubeen.dev/#/aufgabe/atgy3rkd2eah7p8mtur9gy2l
---

# ADR-0163: Ein am Push-Relais gesperrter Server fragt alle 15 Minuten mit leerem senden nach, der ELW springt weiter nicht ein

## Regeln

- MUST: Eine Sperre des Relais (`403`) gilt am Lifeline-Server `SPERRE_GILT_MINUTEN` (15)
  Minuten nach der letzten Abweisung ohne Kontakt; danach versucht es der nächste Versand einmal
  mit demselben Zugang. `gesperrt_at` bleibt der Beginn der Sperre (Anzeige „seit …“).
- MUST: Solange eine Sperre steht und älter als diese Frist ist, fragt der Server von selbst mit
  einem leeren `POST /v1/senden` nach (Prüftakt eine Minute); ohne gespeicherten Zugang oder
  ohne Sperre fragt er nie.
- MUST: Das Relais beantwortet ein `senden` mit leerer Liste nach Zugang und Sperre
  (200/401/403) und zählt es in keiner Grenze.
- MUST NOT: Der ELW stellt bei einer Sperre des Hubs nicht selbst über das Relais zu
  ([ADR-0095](ADR-0095-ein-am-relais-gesperrter-hub-wird-am-elw-angezeigt-nicht-ersetzt.md)
  bleibt).

## Prüfung

```sh
verlange 'SPERRE_GILT_MINUTEN: u64 = 15' 'crates/lifeline-fachmodule/src/ios_push/mod.rs'
verlange 'pub async fn check_sperre' 'crates/lifeline-fachmodule/src/ios_push/mod.rs'
verlange 'start_sperre_check' 'src/main.rs'
verlange 'fn leeres_senden_ist_statusabfrage' 'push-relais/tests/senden.rs'
```

## Kontext

Sperrte das Relais einen Hub, bekamen die iPhones seiner Konten bis zu einem Tag nach dem
Entsperren nichts, auch keine Alarme, und das Band am ELW blieb bis zum nächsten echten Versand
stehen. Ein Rückfall über den ELW bräuchte die Token und Geräteschlüssel vom Hub, umginge eine
Sperre wegen Missbrauchs und sperrte bei einer Selbstsperre wegen toter Token
([ADR-0130](ADR-0130-das-relais-begrenzt-die-summe-laesst-ungenutzte-zugaenge-verfallen-und-sperrt-bei-hohem-anteil-ungueltiger-token-selbst.md))
auch den ELW. Das Relais prüft Zugang und Sperre vor allem anderen; ein leeres `senden` ist so
ohne neuen Relais-Stand eine Statusabfrage.

## Konsequenzen

Nach dem Entsperren nimmt der Server den Versand nach spätestens etwa 15 Minuten wieder auf, und
Band, Hinweis und Warnungen verschwinden ohne echten Versand. Ein gesperrter Server spricht das
Relais rund 96-mal am Tag an statt einmal; das Log warnt nur beim Beginn der Sperre. Die
Sperre bleibt ein Betriebsrisiko (R54), das die Einsatzleitung über Funk oder Telefon abfängt.
