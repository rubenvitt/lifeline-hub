# Push-Relais: Gesamtgrenzen, Verfall, Selbstsperre (LLH-2209, HUEL-05)

Zunder: https://zunder.rubeen.dev/#/aufgabe/dch0nw97cxrrk6jgte2otfvk

Herkunft: Security-Review 29.11.2026 (LLH-2165), Befund HUEL-05, Teil von LLH-2172. Zahlen am
02.12.2026 mit Ruben abgestimmt (Scope-Map Punkt 4: „passt“). HUEL-04 (X-Forwarded-For) läuft als
eigener PR davor.

## Absicht

`POST /v1/server` ist bewusst offen (ADR-0090, R54). Begrenzt ist heute nur je Adresse (10/h,
IPv6 je /64) und je `server_id` (600/min); eine Grenze über alle Zugänge gibt es nicht, und ein
Zugang gilt unbefristet. Wer über viele /64-Netze Zugänge sammelt und mit erfundenen Token
sendet, schickt ein Vielfaches von 600/min an Apple. APNs drosselt oder sperrt Anbieter mit
vielen ungültigen Token; dann fällt iOS-Push für **alle** Instanzen aus. Diese Änderung deckelt
die Summe, lässt ungenutzte Zugänge verfallen und sperrt Zugänge, die fast nur ungültige Token
schicken.

## Ziele

- Gesamtgrenze Registrierungen: **60 je Stunde** über alle Adressen → 429 mit `Retry-After`.
- Gesamtgrenze Sendungen: **10.000 je Minute** über alle Zugänge → 429 mit `Retry-After`.
- IPv6 zählt je **/56** statt /64.
- Verfall: ein Zugang **ohne jede Sendung** nach **7 Tagen** ab `erstellt_at`, ein Zugang mit
  letzter Sendung vor mehr als **365 Tagen**. **Gesperrte Zugänge verfallen nie** (sonst
  meldete sich ein gesperrter Hub nach Verfall einfach neu an).
- Selbstsperre: Ein Zugang mit **mindestens 200 Meldungen in 24 Stunden**, von denen
  **mindestens 90 %** `token_ungueltig` waren, wird gesperrt (`gesperrt_at`), mit `warn`-Log.
- Alle Grenzen sind per Umgebung einstellbar; die Zahlen oben sind die Vorgaben.

## Nicht-Ziele

- Keine Änderung am Hub: Er registriert sich erst beim ersten Versand und meldet sich bei 401
  einmal selbst neu an (`src/ios_push/mod.rs`). Ein verfallener Zugang heilt sich also ohne
  Eingriff. Dass eine Neuanmeldung im Alarmpfad an der Registrierungsgrenze scheitern kann (der
  Push geht dann verloren, der nächste Versand versucht es wieder), steht als bekannte Grenze in
  ADR und Betriebsdoku.
- Kein dauerhafter Zähler für ungültige Token: Die Zählung lebt im Speicher, ein Neustart setzt
  sie zurück (hinnehmbar). Damit keine Migration.
- Kein eigener Hintergrund-Task.

## Ansätze

1. **Verfall beim Zugriff, Grenzen im Speicher** (gewählt). Verfall als `DELETE … WHERE
   gesperrt_at IS NULL AND (…)` beim Registrieren und beim Start; zusätzlich prüft die
   Anmeldung eines Sendeaufrufs dieselbe Bedingung und behandelt einen fälligen Zugang wie
   unbekannt (401, Zeile löschen). Damit ist ein gesammelter Zugang nach Ablauf auch ohne neue
   Registrierungen wertlos. Gesamtgrenzen als Zählfenster in `RelaisState` wie die heutigen.
2. Hintergrund-Task, der periodisch aufräumt: mehr bewegliche Teile, gleiche Wirkung. Verworfen.
3. Zähler für ungültige Token persistent (Migration 0002): überlebt Neustarts, kostet Migration
   und die ADR-0090-Prüfung verbietet `token` in Migrationsnamen/Spalten. Verworfen.

## Entwurf

- `push-relais/src/config.rs`: neue Umgebungswerte, z. B. `PUSH_RELAIS_REGISTRIERUNGEN_STUNDE_GESAMT`
  (60), `PUSH_RELAIS_SENDUNGEN_MINUTE_GESAMT` (10000), `PUSH_RELAIS_VERFALL_OHNE_SENDUNG_TAGE` (7),
  `PUSH_RELAIS_VERFALL_NACH_LETZTER_SENDUNG_TAGE` (365), `PUSH_RELAIS_SPERRE_MINDESTMENGE` (200),
  `PUSH_RELAIS_SPERRE_ANTEIL_PROZENT` (90). Namen entscheidet der Bau im Stil der vorhandenen.
- `push-relais/src/api.rs`: Gesamtfenster für Registrierungen und Sendungen in `RelaisState`;
  neue Grenzen über Builder-Methoden (`mit_…`) statt neuer Parameter von `RelaisState::neu`
  (9 Aufrufer). IPv6-Schlüssel auf /56.
- `push-relais/src/speicher.rs`: `verfallene_loeschen(jetzt, fristen)` und eine Abfrage „ist
  fällig“ für den Sendeaufruf. Zeiten sind RFC-3339-Text; Vergleich so, dass er für das
  gespeicherte Format korrekt ist (Bau prüft).
- `push-relais/src/senden.rs`: je Zugang ein 24-h-Zähler (gesamt, ungültig) im Speicher;
  nach jedem Durchlauf fortschreiben, bei Erreichen der Schwelle `gesperrt_at` setzen. Die
  Zuordnung „ungültig“ ist die vorhandene (`apns.rs`: 410, BadDeviceToken, Unregistered, zu
  lange Token).
- Tests (`tests/registrierung.rs`, `tests/senden.rs`): 61. Registrierung aus verschiedenen
  Adressen → 429; Sendungen über der Gesamtgrenze → 429; Zugang ohne Sendung mit `erstellt_at`
  vor 8 Tagen (per SQL gesetzt) wird beim Registrieren gelöscht und beim Senden mit 401
  abgewiesen; gesperrter alter Zugang bleibt; Selbstsperre bei 200/180 ungültig, keine bei
  200/170; zwei /64 aus einem /56 teilen die Adressgrenze.
- Doku: **ADR-0130** (neu, reserviert) „Das Relais begrenzt die Summe, lässt ungenutzte Zugänge
  verfallen und sperrt bei hohem Anteil ungültiger Token selbst“, Verweis auf ADR-0090 (wird
  nicht geändert). `push-relais/AGENTS.md`: Liste der Grenzen, und die Regel „Sperren nur per
  Unterbefehl“ wird zu „von Hand per Unterbefehl, selbsttätig nur nach ADR-0130“.
  `docs/betrieb/push-relais.md`: Umgebungstabelle, Abschnitt Sperren (Selbstsperre erkennen
  und aufheben). R54 in `docs/architektur/11-risiken-und-technische-schulden.md`: Summe über
  viele Zugänge ergänzen, Restrisiko benennen.

## Dem Bau überlassen

- Genaue Namen der Umgebungswerte, Fenster-Implementierung, ob „fällig“ beim Senden zusätzlich
  die Zeile löscht oder nur ablehnt.
