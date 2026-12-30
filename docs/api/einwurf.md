# Einwurf: einliefern ohne Signatur

Ein Einwurf-Zugang ist für Absender gedacht, die nur eine URL aufrufen können: BOSWatch 3 (GET
mit Platzhaltern), FE2 mit „URL öffnen“, OsmAnd und der Traccar-Client. Der Divera-Webhook
geht an die Webhook-Adresse eines Adapters (Abschnitt „Abruf anstoßen“). Wer
signieren kann, nimmt den [Maschinenzugang](maschinenzugang.md). Der Vertrag steht im
OpenAPI-Dokument (`docs/api/public-v1.json`, `GET /api/v1/openapi.json`); Entscheidung:
[ADR-0023](../architektur/entscheidungen/ADR-0023-absender-ohne-signatur-werfen-ueber-einen-einwurf-zugang-ein.md).

Code: `crates/lifeline-fachmodule/src/public_api/einwurf/` (Schlüssel, Routen, Ablage), Verwaltung
`src/routes/einwurf_zugaenge.rs`, Tests `tests/einwurf.rs`.

## Zugang und Adresse

Ein System-Admin legt den Zugang auf der Seite „Anbindungen“ an und wählt den Zweck. Die Seite
zeigt die Adresse mit dem Schlüssel genau einmal:

```text
https://hub.example/api/v1/intake/llh_ew_Q2x…/alarm
https://hub.example/api/v1/intake/llh_ew_Q2x…/position
```

- Der Schlüssel besteht aus `llh_ew_` und 43 Zeichen (32 Zufallsbytes, base64url). Der Server
  speichert nur seinen SHA-256.
- Ein Zugang hat genau einen Zweck. An der Route des anderen Zwecks antwortet er mit
  `403 missing_scope`.
- „Schlüssel wechseln“ gibt eine neue Adresse aus; die alte gilt im selben Augenblick nicht mehr.
  Ein Widerruf wirkt ebenfalls sofort. Ein abgelaufener Zugang bekommt keinen neuen Schlüssel.
- Nur GET und POST. Jede andere Methode, auch HEAD, ergibt `405` und legt nichts ab; die Antwort
  auf HEAD nennt `Allow: GET, POST`.

## Nur über TLS

Der Server nimmt einen Einwurf nur an, wenn er verschlüsselt ankam, sonst `403 tls_required`:

- direkt mit `--tls`, oder
- über einen Reverse-Proxy aus `--trusted-proxies`, der `X-Forwarded-Proto: https` setzt. Jeder
  Wert des Kopfes muss `https` lauten.

Für ein Netz, das selbst verschlüsselt (Tailnet, WireGuard), gibt es den Schalter
`--einwurf-allow-http`. Einzelheiten: [`docs/betrieb-tls.md`](../betrieb-tls.md).

Bei GET stehen Schlüssel und Inhalt in der URL. Wer POST kann, nimmt POST. Der Reverse-Proxy darf
unter `/api/v1/intake/` weder Pfad noch Abfrage protokollieren.

## Alarmmeldung

Der Server legt ab, was ankommt: Abfrage und Body unverändert. Er verlangt nur, dass eines von
beiden Inhalt trägt (`?&` allein ist leer). Danach deutet er die Meldung nach dem **Profil** des
Zugangs und macht daraus einen Einsatzvorschlag, über den ein Mensch entscheidet (LLH-1192).

| Profil | Absender |
| --- | --- |
| `normalform` (Vorgabe) | die Normalform wie bei `POST /api/v1/alarms` (siehe `maschinenzugang.md`, „Alarme einliefern“), als JSON, Formular oder Abfrage |
| `boswatch` | `ric`, `subric`, `text` (auch `msg`, `message`) aus der URL-Vorlage des Http-Plugins; ein Stichwort am Textanfang aus dem Stichwortkatalog der Organisation wird erkannt |
| `fireboard` | `fireboardOperation` 1.0.3 als XML oder JSON |
| `fe2` | FE2 „Datenformat Externe Schnittstelle“ v2 (`type` `ALARM` oder `CLOSE`); das Feld `authorization` wird vor dem Ablegen durch `***` ersetzt |

Einen Vorschlag gibt es nur, wenn am Zugang die **Freigabe des Aufgabenträgers** vermerkt ist
(Verwaltung „Anbindungen“), oder bei einem Probealarm (`is_test`). Ohne Freigabe wird nur
abgelegt. Die Antwort bleibt in jedem Fall `204`; was aus der letzten Meldung wurde, zeigt die
Verwaltung am Zugang. Namen Betroffener (Fireboard `location_name`, FE2 `patient`) übernimmt der
Server nicht in den Vorschlag.

Die Abfrage liegt als dekodierte Paare in der Ablage. Kam sie nicht in UTF-8 an (etwa `%F6` für
„ö“ aus einem Latin-1-Absender), liegt sie zusätzlich so dabei, wie sie ankam, damit nichts
verloren geht.

```sh
# BOSWatch: nur GET, Platzhalter in der Abfrage
curl -i 'https://hub.example/api/v1/intake/llh_ew_Q2x…/alarm?ric=1234567&subric=a&text=B2%20Wohnung'

# POST mit JSON
curl -i -X POST 'https://hub.example/api/v1/intake/llh_ew_Q2x…/alarm' \
  -H 'Content-Type: application/json' \
  -d '{"external_id": "LS-2026-118833", "message_id": "1", "stichwort": "RD 2"}'
```

Der Body darf JSON, ein Formular (`application/x-www-form-urlencoded`), Text oder XML sein und
muss UTF-8 sein.

### Kennungen und doppelte Einwürfe

Der Server erkennt zwei Kennungen: in der Abfrage, in Formularfeldern oder auf oberster Ebene
eines JSON-Objekts. Der Body geht der Abfrage vor.

| Meldung trägt | Wiederholung, wenn derselbe Zugang schon hat | Zeitgrenze |
| --- | --- | --- |
| `message_id` | dieselbe `external_id` und `message_id` | keine |
| nur `external_id` | dieselbe `external_id` und denselben Inhalt | keine |
| keine Kennung | denselben Inhalt, letzter Empfang höchstens 2 Minuten her | 2 Minuten |

- `external_id` ist die Kennung des Alarms beim Absender, `message_id` die der einzelnen
  Meldung. Sie bleibt bei einer Wiederholung gleich; ein Nachtrag bekommt eine neue.
- Eine Wiederholung legt keinen zweiten Eintrag an. Sie wird am bestehenden mit Zahl und Zeit
  vermerkt; still verworfen wird nichts.
- Ohne Kennung zählt der Inhalt Byte für Byte. Die zwei Minuten laufen ab dem letzten Empfang.
  Kommt derselbe Inhalt später, entsteht ein neuer Eintrag mit Verweis auf den früheren.
- Ein Absender ohne Kennung wiederholt deshalb höchstens zwei Minuten lang.
- Eine `message_id` muss je Meldung eindeutig bleiben, solange der Eintrag lebt (7 Tage). Zählt
  ein Absender sie nach einem Neustart wieder von 1 hoch, gilt eine neue Meldung als
  Wiederholung der alten: Sie wird gezählt, ihr Inhalt aber nicht abgelegt. Eine `external_id` je
  Alarm verhindert das.

Abgelegte Alarmmeldungen werden sieben Tage nach dem ersten Empfang gelöscht, ihre Rohdaten
schon, sobald ein Mensch den Vorschlag annimmt oder mit einem Einsatz verknüpft.

## Position

Das OsmAnd-Protokoll, das auch der Traccar-Client spricht:

```sh
curl -i 'https://hub.example/api/v1/intake/llh_ew_Q2x…/position?id=elw1&lat=52.1&lon=9.3&timestamp=1794475200'
```

| Feld | Bedeutung |
| --- | --- |
| `id` (auch `deviceid`) | Kennung des Absenders, höchstens 128 Zeichen |
| `lat`, `lon` | Grad (WGS 84), −90 bis 90 und −180 bis 180 |
| `timestamp` | optional: Unix-Sekunden, Unix-Millisekunden oder RFC 3339; ohne ihn gilt der Empfang |

- Die Felder stehen in der Abfrage, in einem Formular-Body oder in einem flachen JSON-Objekt.
- Je Zugang und `id` hält der Server genau eine Position. Eine neue ersetzt sie, ohne Verlauf.
- Eine Position mit älterem Zeitstempel als die gespeicherte wird nicht übernommen; die Antwort
  ist trotzdem `204`. Springt die Uhr eines Absenders zurück (etwa auf ein Werksdatum), bleibt
  die gespeicherte Position deshalb stehen, bis sie nach 24 Stunden verfällt. Ein Absender ohne
  verlässliche Uhr lässt `timestamp` besser weg.
- Die Kennung muss gültiges UTF-8 sein, sonst `400`.
- Ein Zeitstempel, der mehr als 5 Minuten in der Zukunft liegt, ist `422`.
- Weitere Felder (`speed`, `bearing`, `altitude`, `accuracy`, `batt` …) werden mit der Position
  abgelegt und mit ihr ersetzt.
- Eine Position wird 24 Stunden nach ihrem Empfang gelöscht, wenn keine neuere kam.

Die Ablage selbst zeigt nichts auf der Lagekarte. Ein Fahrzeug bewegt sich nur, wenn die
Organisation die Ortung freigegeben hat (Schalter „Ortung im Einsatz“) und die Kennung im
laufenden Einsatz an ein Einsatzfahrzeug gekoppelt ist (Ortung, LLH-2091, ADR-0103); sonst ändert
ein Einwurf keinen Einsatz. Die Antwort bleibt in jedem Fall `204`. Am Fahrzeug steht die Position
mit der Quelle `einwurf` und dem `timestamp` des Absenders als Zeitpunkt; liegt er mehr als 60
Sekunden in der Zukunft, gilt die Serverzeit. Ein Fix mit älterem Zeitpunkt als die Position am
Fahrzeug (auch eine von Hand gesetzte) wird dort nicht übernommen. Je Fahrzeug schreibt die
Ortung höchstens einen Fix je 15 Sekunden Messzeit; ein zu früher folgt als jüngste Position nach
Ablauf.

## Abruf anstoßen

Ein Adapter, dessen Art einen Webhook nimmt (bisher Divera 24/7), bekommt in seiner Ansicht auf
Wunsch eine Webhook-Adresse (LLH-2669, `crates/lifeline-fachmodule/src/adapter/ausloeser.rs`):

```text
https://hub.example/api/v1/intake/llh_ew_Q2x…/trigger
```

- GET oder POST; Abfrage und Body werden nicht gelesen, nichts wird abgelegt. Der Aufruf zieht nur
  den nächsten Abruf des Adapters vor: Der Lauf ruft binnen fünf Sekunden ab, frühestens zehn
  Sekunden nach dem letzten erfolgreichen Abruf. Mehrere Aufrufe darin werden ein Abruf. Kam ein
  Aufruf, während gerade abgerufen wurde, folgt zehn Sekunden danach noch einer.
- Angehalten oder in der Wartezeit nach einem Fehler zieht der Aufruf nichts vor; die Antwort ist
  trotzdem `204`.
- Schlüssel, TLS-Pflicht, Maskierung im Log und Sperre der Quelle wie beim Einwurf. Der Schlüssel
  eines Einwurf-Zugangs ergibt hier `403 missing_scope`, umgekehrt ebenso. Eine gewechselte oder
  entfernte Adresse bleibt bekannt, auch nach dem Löschen des Adapters, und zählt nicht als
  Fehlversuch.
- Drossel: 30 Aufrufe am Stück je Adapter, einer je zwei Sekunden nach.

## Antworten

Jede Antwort trägt `Cache-Control: no-store`. An einer Antwort sind eine neue Meldung und eine
Wiederholung nicht zu unterscheiden.

| Status | `code` | Bedeutung |
| --- | --- | --- |
| 204 | – | angenommen, kein Body |
| 405 | `method_not_allowed` | andere Methode als GET oder POST, auch HEAD |
| 400 | `invalid_field` | Kennung zu lang, Body kein UTF-8, Koordinate oder Zeitstempel unlesbar |
| 401 | `unauthorized` | Schlüssel unbekannt, widerrufen oder abgelaufen |
| 403 | `tls_required` | nicht über TLS angekommen |
| 403 | `missing_scope` | der Zugang hat den anderen Zweck |
| 413 | `payload_too_large` | Body über 16 KiB, Abfrage über 8 KiB oder abgelegte Rohdaten über 48 KiB |
| 422 | `unprocessable` | leerer Einwurf, Zeitstempel in der Zukunft, zu viele Kennungen |
| 429 | `rate_limited` | gedrosselt; `Retry-After` nennt die Wartezeit in Sekunden |

## Grenzen

- 30 Einwürfe am Stück je Zugang, einer je zwei Sekunden nach. Wird ein Zugang gedrosselt,
  schreibt der Server eine Warnzeile mit der Kennung des Zugangs (je Zugang höchstens eine je
  Minute). Dasselbe gilt an der Tagesgrenze.
- Höchstens 5 000 neue Alarmmeldungen je Zugang in 24 Stunden. Wiederholungen zählen nicht mit;
  ist die Grenze erreicht, bekommt aber jeder Einwurf `429`, auch eine Wiederholung.
- Ein Eintrag der Ablage ist höchstens 48 KiB groß. Text mit vielen Steuer- oder
  Anführungszeichen wird beim Ablegen länger und kann die Grenze schon unter 16 KiB erreichen.
- Höchstens 200 Kennungen mit einer Position je Zugang.
- Zehn Einwürfe mit unbekanntem Schlüssel in fünf Minuten sperren die Quelle für die
  Maschinenwege, auch für signierte Anfragen. Ein widerrufener, abgelaufener oder durch einen
  Wechsel abgelöster Schlüssel zählt nicht: Wer nach einem Wechsel noch die alte Adresse aufruft,
  bekommt `401`, sperrt aber niemanden aus. Die Anmeldung von Menschen ist davon nie betroffen.
- Drosselung und Sperre liegen im Prozessspeicher; ein Neustart setzt sie zurück.

## Betrieb

- Am ELW, der sich für seine Org bei einem Hub meldet, nimmt die Instanz keine Einwürfe an.
  Einwurf-Zugänge gehören dann an den Hub.
- Der Server schreibt den Schlüssel in kein Protokoll: Im Pfad jeder Logzeile steht `***`
  (`pfad_fuer_protokoll`, `src/app.rs`), die Abfrage steht nie darin. Das gilt auch für einen
  vertippten Pfad, solange der Schlüssel sein Präfix `llh_ew_` trägt.
