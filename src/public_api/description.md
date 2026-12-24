Öffentliche API von Lifeline Hub für Fremdsysteme (Alarmübernahme, Lagemonitore, Einsatzbuch,
eigene Skripte). Grundlage: ADR-0193.

## Stabilitätszusage

- Nur die Pfade unter `/api/v1/` sind öffentlich. Die übrige API dient der eigenen Oberfläche und
  ändert sich ohne Ankündigung.
- Die Zusage gilt ab Version 1.0.0. Bis dahin kann sich v1 noch brechend ändern (ADR-0193).
- Innerhalb von v1 kommen nur hinzu: neue Routen, neue optionale Felder, neue Scopes, neue
  Enum-Werte und neue Fehlercodes.
- Clients überspringen unbekannte Felder und unbekannte Enum-Werte, statt abzubrechen.
- Wer entfernen oder umdeuten muss, macht `/api/v2/`. v1 bleibt dann mindestens sechs Monate
  erreichbar und meldet `Deprecation` und `Sunset` im Kopf jeder Antwort.

## Namen

Pfade sind englisch, auch für Fachbegriffe (ADR-0097). In Feldern, Werten, Scopes und
Ereignisarten sind Fachbegriffe deutsch und alles Technische englisch. Umlaute werden
umschrieben (`einsaetze`).

| Art | Deutsch (Fachbegriff) | Englisch (Technik) |
| --- | --- | --- |
| Pfade | – | `incidents`, `organization`, `situation`, `intake`, `alarm`, `position`, `calculators`, `accommodation`, `reference-values`, `access`, `instance`, `v1`, `me`, `events`, `redeem`, `jwks.json`, `openapi.json` |
| Felder | `stichwort`, `einsatznummer`, `einsatz_id`, `alarmiert_at`, `lagemeldung`, `stand_at`, `weg`, `trennung`, `raeume`, `richtwerte`, `herkunft` | `id`, `external_id`, `cursor`, `type`, `occurred_at`, `state`, `kind` |
| Abfrage | `karte` | `after`, `wait` |
| Fehler | Text (`error`) | `code` |

Felder sind `snake_case`.

## Einsatzbezug

Ein Scope mit Einsatzbezug (`lage:read`, `einsaetze:read`, `meldungen:write`) wirkt nur auf den
Einsatz, den die Einsatzverwaltung für den Zugang freigegeben hat, und nur, solange dieser Einsatz
läuft; die Lese-Scopes sehen ihn, `meldungen:write` reicht dafür Meldungen ein. Je Zugang ist
das höchstens einer. Ohne Freigabe antwortet `GET /api/v1/situation` mit `einsatz: null` und
`GET /api/v1/incidents` mit einer leeren Liste, nicht mit einem Fehler; `GET /api/v1/incidents/{id}`
antwortet mit `404 not_found`. Die Ereignisse eines Zugangs betreffen nur seinen freigegebenen
Einsatz. Dieselbe Freigabe öffnet `rechner:use` die Richtwerte dieses Einsatzes, wenn die Anfrage
ihn mit `einsatz_id` nennt; jeder andere Einsatz ergibt `404 not_found`. Geben oder Nehmen von
`rechner:use` beendet eine Freigabe nicht.

`einsaetze:list` hat keinen Einsatzbezug: `GET /api/v1/organization/incidents` nennt ohne Freigabe
die laufenden Einsätze der Organisation des Zugangs, nur ihren Kopf (Kennung, Einsatznummer,
Bezeichnung, Stichwort, Einsatzart, Beginn), ohne Cursor und ohne Ereignisse.

## Meldungsvorschläge

Mit `meldungen:write` reicht ein Zugang kurze Texte als unverifizierte Vorschläge für den
freigegebenen Einsatz ein; Einsatzverwaltung oder Führungspersonal übernehmen sie oder
verwerfen sie. Die Route
`POST /api/v1/report-suggestions` legt einen Vorschlag an (201), eine Wiederholung mit derselben
`external_id` am selben Zugang antwortet 200 mit demselben Vorschlag. Ohne Freigabe antwortet sie
409 `incident_not_released`, ebenso, wenn das Modul Meldungen im freigegebenen Einsatz
ausgeblendet ist: dort sähe niemand den Vorschlag. Die Brücke hält ihn dann zurück und versucht
es später wieder.

## Zeitpunkte

Zeitpunkte sind UTC im Format `JJJJ-MM-TT hh:mm:ss` (etwa `2026-11-12 08:30:00`), ohne
Zonenkennung, und enden auf `_at`.

## Fehler

Jede Fehlerantwort ist `{"error": "<Text>", "code": "<code>"}`. Vertrag ist `code`; der Text ist
deutsch, für Menschen gedacht und kann sich ändern.

| Status | `code` |
| --- | --- |
| 400 | `invalid_field` |
| 401 | `unauthorized` |
| 403 | `missing_scope` |
| 403 | `tls_required` |
| 404 | `not_found` |
| 405 | `method_not_allowed` |
| 409 | `conflict` |
| 409 | `fuehrung_elsewhere` |
| 409 | `incident_not_released` |
| 410 | `cursor_expired` |
| 413 | `payload_too_large` |
| 422 | `unprocessable` |
| 429 | `rate_limited` |
| 500 | `internal_error` |
| 503 | `unavailable` |

`fuehrung_elsewhere` heißt: Eine andere Instanz führt den Einsatz. `incident_not_released` heißt: Für den Zugang ist kein Einsatz freigegeben (bei Meldungsvorschlägen auch: das Modul Meldungen ist dort ausgeblendet). Ein Status ohne eigene Zeile
trägt `unprocessable` (4xx) oder `internal_error` (5xx).

## Ereignisse

`GET /api/v1/events` (Scope `events:read`) sagt einem Fremdsystem, dass sich an einem für seinen
Zugang freigegebenen Einsatz etwas getan hat. Ein Ereignis trägt nur `id`, `type`, `occurred_at`
und `einsatz_id`; den Inhalt liest der Client über die Leserouten nach.

| `type` | Bedeutung | Sichtbar mit |
| --- | --- | --- |
| `einsatz.created` | Der Einsatz ist für den Zugang lesbar geworden. | `einsaetze:read` |
| `einsatz.updated` | Ein Feld des Einsatzes hat sich geändert. | `einsaetze:read` |
| `einsatz.closed` | Der Einsatz ist für den Zugang nicht mehr lesbar. | `einsaetze:read` |
| `lage.changed` | Die Lage des Einsatzes kann sich geändert haben. | `lage:read` |

- **Cursor:** `id` steigt fortlaufend. Jede Antwort nennt einen `cursor`; der nächste Abruf gibt
  ihn als `after` mit. Ohne `after` kommt der aktuelle Stand ohne Ereignisse.
- **Warten:** `wait` hält den Abruf höchstens 25 Sekunden offen, bis ein Ereignis vorliegt. Es
  warten höchstens 32 Abrufe zugleich, je Zugang einer. Ein Abruf darüber antwortet sofort und
  setzt `Retry-After`.
- **Seiten:** Eine Antwort trägt höchstens 500 Ereignisse. Bei einer vollen Seite gleich mit dem
  neuen Cursor weiter abrufen.
- **`lage.changed` ist verdichtet:** Je Einsatz liegt höchstens eines vor; ein neues ersetzt das
  alte und trägt eine höhere `id`.
- **Aufbewahrung:** Ereignisse leben sieben Tage. Ein älterer Cursor ergibt `410 cursor_expired`;
  der Client baut den Stand neu auf und fährt mit dem dabei gelieferten Cursor fort: mit
  `einsaetze:read` über `GET /api/v1/incidents`, sonst über `GET /api/v1/events` ohne `after` und
  danach `GET /api/v1/situation`.

## Alarme

`POST /api/v1/alarms` (`alarmmeldungen:write`) nimmt eine Alarmmeldung in der Normalform an. Aus
ihr wird ein Einsatzvorschlag; einen Einsatz legt erst ein Mensch an, der den Vorschlag annimmt.

- Alle Meldungen mit derselben `external_id` am selben Zugang gehören zu einem Vorschlag:
  `kind` `neu` oder `nachtrag` schreiben ihn fort, `abbruch` und `abschluss` beenden ihn. Eine
  Meldung mit kleinerer `sequence` als die zuletzt übernommene wird nicht übernommen.
- Die Antwort nennt den Vorschlag (`id`, `state`) und was aus der Meldung wurde
  (`interpretation`). `201` heißt: neuer Vorschlag.
- Offene Vorschläge laufen zwölf Stunden nach ihrer letzten Meldung ab; die abgelegten
  Meldungen leben sieben Tage.

## Einwurf

Absender, die nur eine URL aufrufen und nicht signieren können (BOSWatch, FE2 mit „URL öffnen“,
Divera-Webhook, OsmAnd), werfen über einen Einwurf-Zugang ein (ADR-0023). Wer signieren kann,
nimmt den Maschinenzugang.

- Der Schlüssel (`llh_ew_…`) steht im Pfad: `/api/v1/intake/{schluessel}/alarm` oder
  `…/position`, je nach Zweck des Zugangs. Er ist die Anmeldung; einen Kopf `Authorization` gibt
  es hier nicht.
- Ein Einwurf schreibt nur und liest nichts. Die Antwort ist `204` ohne Body oder ein Fehler.
  Eine neue Meldung und eine Wiederholung bekommen dieselbe Antwort.
- Nur über TLS, sonst `403 tls_required`. Wer POST kann, nimmt POST: Bei GET stehen Schlüssel und
  Inhalt in der URL.
- **Alarmmeldung:** Abfrage und Body werden unverändert abgelegt und nach dem Profil des
  Zugangs gedeutet (Normalform, BOSWatch, Fireboard, FE2). Mit `external_id` oder `message_id`
  ist eine Wiederholung dauerhaft idempotent; ohne sie gilt gleicher Inhalt desselben Zugangs
  zwei Minuten lang als Wiederholung, danach entsteht ein neuer Eintrag. Einen Einsatzvorschlag
  ergibt die Meldung nur, wenn am Zugang die Freigabe des Aufgabenträgers vermerkt ist, oder
  bei einem Probealarm (`is_test`). Die Antwort verrät das nicht.
- **Position:** `id`, `lat`, `lon` und optional `timestamp` (OsmAnd-Protokoll). Je Zugang und
  `id` hält der Server genau eine Position, ohne Verlauf; eine mit älterem Zeitstempel wird
  nicht übernommen.
- Nur GET und POST; jede andere Methode, auch HEAD, ergibt `405`.
- Grenzen: Body höchstens 16 KiB, Abfrage höchstens 8 KiB, abgelegte Rohdaten höchstens 48 KiB,
  30 Einwürfe je Minute und Zugang, 5 000 neue Alarmmeldungen je Zugang in 24 Stunden, 200
  Kennungen für Positionen je Zugang.

## Grenzen

- Ein Body ist höchstens 64 KiB groß, bei einem Einwurf 16 KiB.
- Antworten tragen `Cache-Control: no-store`.
- Es gibt kein CORS: Browser-Clients fremder Seiten sind nicht vorgesehen.
