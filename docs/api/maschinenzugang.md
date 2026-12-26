# Maschinenzugang: Fremdsysteme an Lifeline Hub anbinden

Stand: 23.12.2026 · LLH-1652, LLH-1638, LLH-1524, LLH-2112, LLH-2654 · Regeln: [ADR-0193](../architektur/entscheidungen/ADR-0193-fremdsysteme-signieren-hybrid-mit-ed25519-und-ml-dsa-65.md),
Spec `maschinenzugang`, Vertrag der API: [`public-v1.json`](public-v1.json).

Ein Fremdsystem (Alarm-Adapter, Lagemonitor, Einsatzbuch, Rechner) meldet sich mit eigenen
Schlüsseln an: Ed25519 und ML-DSA-65 (FIPS 204), jede Signatur trägt beide („hybrid“). Es gibt kein
Passwort und kein Token, das man stehlen und wiederverwenden könnte: Jede Anfrage ist einzeln
signiert und an Methode, Pfad und Body gebunden. Solange eines der beiden Verfahren hält, ist eine
Signatur nicht zu fälschen; ML-DSA hält auch gegen einen künftigen Quantenrechner.

## Kurz

1. Ein System-Admin legt unter **Verwaltung › Einstellungen › Anbindungen** einen Zugang an:
   Name, Rechte (Scopes), optional „gültig bis“. Er bekommt einen Einmal-Code, 15 Minuten gültig.
2. Das Fremdsystem löst den Code ein:

   ```sh
   lifeline-hub zugang redeem https://hub.example ABCD-EFGH-JKMN-PQRS
   ```

   Das Kommando erzeugt das Schlüsselpaar, bindet es an den Zugang und legt
   `lifeline-zugang.json` ab (nur für den Besitzer lesbar, wird nie überschrieben). Es nennt den
   Fingerabdruck des Schlüssels; derselbe steht danach auf der Seite „Anbindungen“ am Zugang.

3. Erster Aufruf ist immer die Prüfroute:

   ```sh
   lifeline-hub zugang me lifeline-zugang.json
   ```

   Sie zeigt Zugang, Org, Rechte, Serverzeit und die Abweichung der eigenen Uhr.

Ohne das Binary: die Referenz-Clients unten tun dasselbe.

## Scopes

| Scope                  | Darf                                          |
| ---------------------- | --------------------------------------------- |
| `lage:read`            | Lage lesen (`GET /api/v1/situation`)               |
| `einsaetze:read`       | Einsätze lesen (`GET /api/v1/incidents`)      |
| `events:read`          | Ereignisse abrufen (`GET /api/v1/events`)     |
| `alarmmeldungen:write` | Alarmmeldungen als Einsatzvorschlag einliefern (`POST /api/v1/alarms`) |
| `positionen:write`     | Positionen einliefern                         |
| `rechner:use`          | Rechner nutzen (`/api/v1/calculators/accommodation`) |
| `meldungen:write`      | Meldungen einreichen (`POST /api/v1/report-suggestions`) |
| `einsaetze:list`       | Laufende Einsätze auflisten (`GET /api/v1/organization/incidents`) |

Scopes mit Einsatzbezug (`lage:read`, `einsaetze:read`, `meldungen:write`) wirken nur auf den
Einsatz, den die Einsatzverwaltung für den Zugang freigegeben hat; siehe „Lage lesen“, „Einsätze
lesen“ und „Meldungen einreichen“. Jede Änderung an diesen drei Scopes beendet die Freigabe,
gleich ob einer dazukommt oder wegfällt. Dieselbe
Freigabe öffnet `rechner:use` die Richtwerte dieses Einsatzes (siehe „Rechner Unterkunft und
Zelte“). Geben oder Nehmen von `rechner:use` beendet eine Freigabe nicht: Ein Zugang, der einen
Einsatz liest und `rechner:use` dazubekommt, rechnet ab da mit dessen Richtwerten.
`events:read` allein öffnet nichts: Welche Ereignisse ein Zugang sieht, folgt aus seinen übrigen
Lese-Scopes. `einsaetze:list` hat keinen Einsatzbezug: Es braucht keine Freigabe, öffnet keine
Ereignisse und berührt eine Freigabe nicht (siehe „Laufende Einsätze auflisten“). Neue Scopes
kommen nur hinzu; ein Client überspringt unbekannte Werte.

## Einlösen im Einzelnen

Der Code selbst geht nie über die Leitung. Aus ihm werden drei Werte abgeleitet:

1. **Normalform:** Großbuchstaben, Leerzeichen und `-` entfernt, `O` → `0`, `I` und `L` → `1`.
   Genau 16 Zeichen aus `0123456789ABCDEFGHJKMNPQRSTVWXYZ`.
2. **HKDF-SHA256** (RFC 5869) mit Salz `lifeline-machine-client/1` über die Normalform, je 32
   Byte mit den Infos `suche` (→ `lookup`, Base64url), `einloeser` (Schlüssel `K_e`) und
   `aussteller` (Schlüssel `K_a`).
3. **Transkripte:** eine Kennung, dann je Teil seine Länge als u32 Big Endian und seine
   UTF-8-Bytes.
   - `T_e` = `machine-einloeser` ‖ `lookup` ‖ `public_key` ‖ `public_key_pq`
   - `T_a` = `machine-aussteller` ‖ `lookup` ‖ `public_key` ‖ `instanz_id` ‖
     `instanz_public_key` ‖ `zugang_id` ‖ `public_key_pq` ‖ `instanz_public_key_pq`

   `public_key` und `instanz_public_key` sind Base64url der 32 Ed25519-Schlüsselbytes,
   `public_key_pq` und `instanz_public_key_pq` Base64url der 1952 Bytes des öffentlichen
   ML-DSA-65-Schlüssels. Ein Client von vor LLH-2654 lässt beide `_pq`-Teile weg (siehe
   „Übergang“).

4. **Prüfwerte:** HMAC-SHA256, Base64url ohne Auffüllung.

```http
POST /api/v1/access/redeem
Content-Type: application/json

{"lookup": "<lookup>",
 "public_key": {"kty": "OKP", "crv": "Ed25519", "x": "<public_key>"},
 "public_key_pq": {"kty": "AKP", "alg": "ML-DSA-65", "pub": "<public_key_pq>"},
 "proof": "<HMAC(K_e, T_e)>"}
```

Die Antwort:

```json
{
  "zugang_id": "<UUID>",
  "instanz_id": "<UUID>",
  "instanz_public_key": {
    "kty": "OKP",
    "crv": "Ed25519",
    "x": "…",
    "kid": "<instanz_id>",
    "use": "sig",
    "alg": "EdDSA"
  },
  "instanz_public_key_pq": {
    "kty": "AKP",
    "alg": "ML-DSA-65",
    "pub": "…",
    "kid": "<instanz_id>",
    "use": "sig"
  },
  "proof": "<HMAC(K_a, T_a)>"
}
```

Der Client prüft `proof`. Stimmt er, hat genau die Instanz geantwortet, die den Code ausgestellt
hat, und beide Instanzschlüssel sind ihre. Er legt `zugang_id`, `instanz_id`, seine privaten
Schlüssel und beide Instanzschlüssel ab. Fehlt `instanz_public_key_pq`, ist die Instanz älter als
LLH-2654; die Referenz-Clients brechen dann ab. Private ML-DSA-Schlüssel stehen in der
Schlüsseldatei als 32-Byte-Seed (FIPS 204, ξ).

Ein falscher Code, ein falscher Prüfwert oder ein zweites Einlösen ergeben `401`. Zehn
Fehlschläge in fünf Minuten sperren die Quelle auf den Maschinenwegen (`429`); die Anmeldung von
Menschen bleibt davon unberührt.

**Schlüssel wechseln:** Der Admin stellt am Zugang einen neuen Code aus, das Fremdsystem löst ihn
mit einem neuen Schlüssel ein. Der alte Schlüssel gilt, bis der neue zum ersten Mal eine Anfrage
signiert hat.

## Jede Anfrage signieren

```http
GET /api/v1/me
Authorization: Machine <jws>
```

`<jws>` ist ein kompaktes JWS: `B64(kopf) . B64(claims) . B64(signatur)`, Base64url ohne
Auffüllung. Die Signatur ist Ed25519 (64 Byte) ‖ ML-DSA-65 (3309 Byte, leerer Kontext), beide über
dieselbe Nachricht `lifeline-hub/hybrid/v1\n` ‖ `typ` ‖ `\n` ‖ `B64(kopf) . B64(claims)`.
Die Kennung vorn trennt die Signatur von jeder anderen über dieselben Bytes.

- **Kopf:** `{"alg":"EdDSA+ML-DSA-65","typ":"lifeline-machine+jwt","kid":"<zugang_id>"}`
- **Claims:**

  | Claim | Wert                                                                  |
  | ----- | --------------------------------------------------------------------- |
  | `iss` | `zugang_id`                                                           |
  | `aud` | `instanz_id`                                                          |
  | `iat` | jetzt, Unix-Sekunden                                                  |
  | `exp` | höchstens `iat + 60`                                                  |
  | `jti` | Zufall, je Anfrage neu (16 Bytes, Base64url)                          |
  | `htm` | Methode in Großbuchstaben                                             |
  | `htu` | Pfad samt Abfrage, genau wie gesendet (`/api/v1/events?after=4711`)   |
  | `bh`  | SHA-256 des Bodys, Base64url (leerer Body: Hash der leeren Bytefolge) |

Der Server verlangt keine Reihenfolge der Felder. Die Testvektoren nutzen die Reihenfolge der
Tabelle; nur dann ist das JWS bytegleich.

Die Uhren dürfen um 5 Minuten abweichen. Dasselbe JWS gilt genau einmal. Je Zugang gehen 60
Anfragen je Minute; darüber kommt `429` mit `Retry-After`. Eine gedrosselte Anfrage verbraucht
ihre `jti` nicht und darf nach der Wartezeit mit demselben JWS wiederholt werden, solange es lebt.

## Antworten prüfen

Jede erfolgreiche Antwort einer angemeldeten Anfrage trägt den Kopf `Lifeline-Signature`: ein JWS
mit `typ` `lifeline-machine-response+jwt`, `kid` = `instanz_id` und den Claims `iss`
(`instanz_id`), `aud` (`zugang_id`), `iat`, `exp`, `jti`, `req` (die `jti` der Anfrage),
`status` und `bh` (SHA-256 des Antwort-Bodys, wie empfangen). Sie ist hybrid wie die Anfrage.
Geprüft wird gegen beide Instanzschlüssel aus dem Einlösen, und beide Teile müssen gelten; eine
Antwort nur mit `EdDSA` nimmt ein hybrider Client nicht an. `GET /api/v1/instance/jwks.json`
nennt beide Schlüssel und dient nur ihrem Wechsel. Die Prüfung ist freiwillig, aber empfohlen.

## Übergang von Ed25519 auf hybrid

Ein Zugang, der vor LLH-2654 eingelöst wurde, hat nur einen Ed25519-Schlüssel. Er arbeitet bis
1.0.0 unverändert mit `alg` `EdDSA` weiter, Antworten und Webhooks bekommt er ebenso. Ein
Zugang nimmt nur das Verfahren seines Schlüssels: ein hybrider kein `EdDSA`, ein reiner Ed25519
kein hybrides Token.

Umgestellt wird wie beim Schlüsselwechsel: Der Admin stellt am Zugang einen neuen Code aus, das
Fremdsystem löst ihn mit einem aktuellen Client ein. Der alte Schlüssel gilt, bis der neue zum
ersten Mal signiert hat; danach ist der Zugang hybrid. Mit 1.0.0 endet `EdDSA` (ADR-0193).

## Lage lesen

`GET /api/v1/situation` mit dem Scope `lage:read` liefert das Lagebild genau eines Einsatzes: Kopf,
Zahlen zu Betroffenen und Kräften, Belegung der Unfallhilfsstellen, offene Sofortmeldungen als
Zahl, die Lagemeldung und die Lagekarte. Namen, Personenkennungen und freie Notizen kommen nicht
vor. Gedacht ist die Route für Anzeigen wie den Lagemonitor im Führungskraftwagen.

**Freigabe.** Welchen Einsatz ein Zugang liest, entscheidet allein die Einsatzverwaltung des
Einsatzes (Führungspersonal nicht, ein System-Admin nur mit dieser Stufe): im Einsatz unter
„Einstellungen“, „Geräte“ im Paneel „Anbindungen“. Ein Zugang liest höchstens einen Einsatz.
Schaltet die Einsatzverwaltung ihn an einem zweiten Einsatz ein, liest er ab dann diesen. Die
Freigabe endet mit dem Abschluss des Einsatzes, dem Widerruf oder Ablauf des Zugangs und jeder
Änderung an den Scopes mit Einsatzbezug (siehe „Scopes“).

**Ohne Freigabe** ist die Antwort kein Fehler:

```json
{ "stand_at": "2026-11-12 19:02:11", "einsatz": null }
```

**Mit Freigabe** (gekürzt):

```json
{
  "stand_at": "2026-11-12 19:02:11",
  "einsatz": {
    "id": 42,
    "bezeichnung": "Stadtfest",
    "stichwort": "San 2",
    "einsatzart": "sanitaetsdienst",
    "begonnen_at": "2026-11-12 16:00:00",
    "betroffene": {
      "gesamt": 4, "patienten": 3, "sk1": 1, "sk2": 1, "sk3": 1, "sk4": 0,
      "tot": 0, "unverletzt": 0, "ohne": 0, "vermisst": 1, "abgeschlossen": 0
    },
    "kraefte": {
      "einheiten": 2, "personal": 8,
      "staerke": { "fuehrer": 0, "unterfuehrer": 2, "mannschaft": 6 }
    },
    "uhs": [
      {
        "id": 5, "bezeichnung": "BHP Nord", "kind": "behandlungsplatz", "state": "aktiv",
        "belegt": 3, "plaetze": 10, "wartend": 2, "kraefte": 4
      }
    ],
    "sofortmeldungen_offen": 0,
    "lagemeldung": { "text": "Lage stabil.", "freigegeben_at": "2026-11-12 18:30:00" }
  },
  "karte": { "type": "FeatureCollection", "features": [] },
  "karte_etag": "3f1c0a9d2b7e4c55"
}
```

- `stand_at` ist der Zeitpunkt der Berechnung. `lagemeldung` ist die Zusammenfassung des jüngsten
  freigegebenen Lageberichts, ohne einen solchen `null`.
- `einsatz.uhs[]`: `belegt` zählt die Personen auf einem Platz, `plaetze` die Plätze ohne
  Wartebereich, `wartend` die Personen in der Stelle ohne Platz oder im Wartebereich. `belegt` und
  `wartend` zusammen sind alle Personen der Stelle; für die Belegung zählt nur `belegt`.
- `einsatz.sanitaetsdienst` (`kontakte`, `kontakte_letzte_stunde`, `in_versorgung`, `transporte`)
  kommt nur, wenn am Einsatz die Reihe „Sanitätsdienst“ gewählt ist.
- `einsatz.spiegel` (`letzter_abgleich_at`, `abgleich_beendet`) kommt nur, wenn die Instanz den
  Einsatz als Spiegel einer anderen hält, etwa der Hub einen Einsatz, den ein ELW führt. Die
  Zahlen sind dann so alt wie der letzte Abgleich; eine Anzeige sollte das kennzeichnen.

**Karte.** `karte` ist eine GeoJSON-FeatureCollection in WGS 84. `properties.kind` nennt die Art
jedes Features; unbekannte Arten überspringt ein Client.

| `kind`       | Weitere Eigenschaften                                                                      |
| ------------ | ------------------------------------------------------------------------------------------ |
| `einsatzort` | keine; ein Punkt                                                                           |
| `zone`       | `id`, `subkind`: `gefahrengebiet`, `absperrbereich`, `absperrgrenze` oder `sperrgebiet`    |
| `abschnitt`  | `id`, `bezeichnung`, optional `kurzbezeichnung`                                            |
| `uhs`        | `id` (wie in `einsatz.uhs`), `bezeichnung`, `subkind` (wie `uhs[].kind`), `belegt`, `plaetze`, `wartend` |
| `zeichen`    | `id`, `zeichen_spec`: die Zeichenbeschreibung als JSON-Text, ohne Beschriftung             |

Die Karte ändert sich selten und ist der größte Teil der Antwort. `karte_etag` nennt ihre
Fassung:

- `GET /api/v1/situation?karte=<karte_etag>`: Gleicht die genannte Fassung der aktuellen, fehlt
  `karte`, und `karte_etag` bleibt. Sonst kommt die neue Karte mit neuer Fassung.
- `GET /api/v1/situation?karte=none`: weder `karte` noch `karte_etag`.

Die Abfrage gehört zum signierten Pfad (`htu` ist `/api/v1/situation?karte=…`).

**Prüfen am Terminal.** Ob Anbindung und Freigabe stehen, zeigt

```sh
lifeline-hub zugang lage lifeline-zugang.json
```

Die Ausgabe ist die Antwort ohne Karte; `--karte` gibt sie mit aus. Steht dort `"einsatz": null`,
ist für den Zugang kein Einsatz freigegeben. Aus Rust:
`lifeline_machine_client::lage(&client, &cred, karte, now)` mit `karte` `None`, `Some("none")`
oder `Some(<karte_etag>)`.

## Einsätze lesen

Mit dem Scope `einsaetze:read` liest ein Fremdsystem den Kopf des Einsatzes, den die
Einsatzverwaltung für seinen Zugang freigegeben hat (Freigabe wie bei „Lage lesen“). Gedacht ist das
für ein Einsatzbuch, das Stichwort, Ort und Nummern führt.

`GET /api/v1/incidents` liefert die Liste und einen Cursor für die Ereignisse:

```json
{
  "cursor": 4711,
  "einsaetze": [
    {
      "id": 42,
      "einsatznummer": "2026-0042",
      "bezeichnung": "Hochwasser Süd",
      "stichwort": "B3",
      "einsatzart": "realeinsatz",
      "leitstellen_nr": "L-2026-118833",
      "einsatzort": "Marktplatz 1",
      "koordinate": { "lat": 52.1, "lon": 9.3 },
      "begonnen_at": "2026-11-12 16:00:00"
    }
  ]
}
```

- Ohne Freigabe ist die Liste leer; das ist kein Fehler. Heute steht höchstens ein Einsatz darin,
  weil ein Zugang höchstens einen liest. Die Form bleibt eine Liste.
- `stichwort`, `einsatznummer`, `leitstellen_nr`, `einsatzort` und `koordinate` fehlen, wenn sie
  leer sind. `koordinate` ist WGS 84.
- Sachverhalt, meldende Stelle, Zahl der Betroffenen, Personen und Mitglieder kommen nicht vor.
- `GET /api/v1/incidents/{id}` liefert denselben Einsatz einzeln. Für jeden anderen Einsatz kommt
  `404 not_found`, gleich ob er nicht freigegeben, abgeschlossen, fremd oder unbekannt ist.

## Laufende Einsätze auflisten

Mit dem Scope `einsaetze:list` sieht ein Fremdsystem, welche Einsätze seiner Organisation gerade
laufen, ohne dass die Einsatzleitung etwas freigibt (ADR-0186). Gedacht ist das für eine Auswahl,
etwa eine Personalplanung, die ihren Einsatz wählt. Weil keine Freigabe davorsteht, kommt nur, was
einen Einsatz wiedererkennbar macht.

`GET /api/v1/organization/incidents`:

```json
{
  "einsaetze": [
    {
      "id": 43,
      "einsatznummer": "2026-0043",
      "bezeichnung": "Stadtfest",
      "stichwort": "SAN",
      "einsatzart": "sanitaetsdienst",
      "begonnen_at": "2026-11-14 09:00:00"
    },
    {
      "id": 42,
      "einsatznummer": "2026-0042",
      "bezeichnung": "Hochwasser Süd",
      "einsatzart": "realeinsatz",
      "begonnen_at": "2026-11-12 16:00:00"
    }
  ]
}
```

- In der Liste stehen alle laufenden, nicht gelöschten Einsätze der Organisation des Zugangs,
  auch Übungen und Einsätze, die ein ELW führt und der Hub mitführt; der zuletzt begonnene zuerst.
  Ohne laufenden Einsatz ist sie leer.
- Ein Einsatz, den der Hub nicht mehr mit dem ELW abgleicht, fehlt: Ob er dort noch läuft, weiß
  der Hub nicht.
- `einsatznummer` und `stichwort` fehlen, wenn sie leer sind. Einsatzort, Koordinate, Nummer der
  Leitstelle, Sachverhalt und Personen kommen nie vor. `bezeichnung` und `stichwort` stehen so
  da, wie die Einsatzleitung sie eingetragen hat.
- Die `id` ist dieselbe wie unter `GET /api/v1/incidents` und in der Adresse des Einsatzes in der
  App. Eindeutig ist nur sie: Ein Einsatz, den ein ELW führt, trägt dessen Einsatznummer, und die
  kann eine Nummer des Hubs doppeln.
- Mehr über den Einsatz liest nur ein Zugang mit Freigabe, mit `einsaetze:read` den Kopf, mit
  `lage:read` die Lage.
- Zu dieser Liste gibt es keine Ereignisse und keinen Cursor: Ein Fremdsystem fragt sie ab, wenn
  es sie braucht, etwa beim Öffnen seiner Auswahl.
- An einem ELW, der sich bei einem Hub meldet, gilt der Zugang nicht (`instanz_gekoppelt`, siehe
  „Betrieb“); die Liste kommt vom Hub, der auch die Einsätze des ELW kennt.

Am Terminal: `lifeline-hub zugang einsaetze lifeline-zugang.json`. Aus Rust:
`lifeline_machine_client::einsaetze_der_org(&client, &cred, now)`.

## Meldungen einreichen

Mit dem Scope `meldungen:write` reicht ein Fremdsystem, etwa ein Funk-Gateway im Mesh-Netz, einen
kurzen Text als unbestätigten Vorschlag in den Meldungseingang des freigegebenen Einsatzes ein.
Eine Meldung, einen Eintrag im Einsatztagebuch oder einen Alarm gibt es erst, wenn ein Mensch den
Vorschlag übernimmt. Übernehmen und Verwerfen dürfen Einsatzverwaltung und Führungspersonal mit
Zugriff auf das Modul „Meldungen“; die Mitarbeit sieht die Vorschläge nur.
Offen bleibt ein Vorschlag höchstens 12 Stunden.

`POST /api/v1/report-suggestions`:

```json
{
  "text": "Abschnitt Nord: Pegel steigt, Damm hält.",
  "external_id": "gw1-000815",
  "sent_at": "2026-11-28T09:41:12Z",
  "source": { "adapter": "funk-gateway", "sender_id": "!a1b2c3d4", "sender_name": "Trupp 2", "signed": false }
}
```

- Pflicht sind `text` (höchstens 20 000 Zeichen), `external_id` (höchstens 128 Zeichen),
  `source.adapter` (`[a-z0-9_-]`, 1 bis 32 Zeichen), `source.sender_id` (höchstens 64 Zeichen) und
  `source.signed` (ob das Fremdsystem den Absender selbst geprüft hat). `sent_at` ist optional.
  Was fehlt oder nicht passt, ergibt `422 unprocessable` mit dem Feld im Text.
- `201` legt den Vorschlag neu ab, `200` heißt: diese `external_id` kam an diesem Zugang schon an;
  die Antwort nennt `id`, `status` (`offen`, `angenommen`, `verworfen`, `abgelaufen`) und
  `received_at`. Eine Wiederholung ist also gefahrlos.
- `409 incident_not_released`: Für den Zugang ist kein Einsatz freigegeben, oder das Modul
  „Meldungen“ ist im freigegebenen Einsatz ausgeblendet. Den Vorschlag behalten und später neu
  senden.
- `409 fuehrung_elsewhere`: Eine andere Instanz führt den freigegebenen Einsatz. Vorschläge nimmt
  nur die führende Instanz an; am Spiegel lässt sich ein reiner Meldungszugang gar nicht erst
  freigeben.
- `429 rate_limited` mit `Retry-After`: gedrosselt (60 am Stück, dann eine je Sekunde), 200 offene
  Vorschläge des Zugangs im Einsatz oder 1 000 neue in 24 Stunden.

**Freigabe** wie bei „Lage lesen“. Ein Zugang, der genau `meldungen:write` trägt und keinen
weiteren Scope, gilt auch an einem ELW, der sich bei einem Hub meldet (siehe „Betrieb“).

## Alarme einliefern

Mit dem Scope `alarmmeldungen:write` liefert eine Leitstelle oder ein Alarmierungssystem
Alarmmeldungen in der **Normalform**. Daraus wird ein Einsatzvorschlag; einen Einsatz legt erst ein
Mensch an, der den Vorschlag annimmt, mit einem laufenden Einsatz verknüpft oder verwirft.
Gesehen und entschieden werden Vorschläge von System-Admins und Führungskräften der Organisation.
Kein Einsatz muss freigegeben sein.

`POST /api/v1/alarms`:

```json
{
  "external_id": "LS-2026-118833",
  "message_id": "1",
  "sequence": 1,
  "kind": "neu",
  "einsatznummer": "4711",
  "stichwort": "TH 1",
  "meldung": "ÜBUNG – Baum auf Straße",
  "ort": { "strasse": "Hauptstraße", "hausnummer": "1", "plz": "12345", "gemeinde": "Musterstadt" },
  "koordinate": { "system": "wgs84", "lat": 51.1657, "lon": 10.4515 },
  "alarmiert_at": "2026-12-24T09:41:12Z",
  "einsatzmittel": [{ "funkrufname": "Rotkreuz Musterstadt 83-1" }],
  "zusatz": [{ "bezeichnung": "Objekt", "wert": "Schule" }]
}
```

- Pflicht ist `stichwort` oder `meldung`; `kind` `abbruch` oder `abschluss` braucht nur
  `external_id`. Ein ungültiges oder zu langes Feld ergibt `422 unprocessable` mit dem Feld im
  Text.
- Alle Meldungen mit derselben `external_id` am selben Zugang gehören zu einem Vorschlag. `neu`
  und `nachtrag` schreiben ihn fort: Ein Nachtrag überschreibt nur die Felder, die er mitbringt,
  den Ort als Ganzes und Listen ganz. `abbruch` und `abschluss` beenden ihn. Eine Meldung mit
  kleinerer `sequence` als die zuletzt übernommene wird nicht übernommen.
- `koordinate` als WGS 84 (`lat`, `lon`), UTM (`system: "utm"`, `zone` wie `32U`, `easting`,
  `northing`) oder Gauß-Krüger (`system: "gk"`, Rechts- und Hochwert). Der Server rechnet nach
  WGS 84 um; eine unbrauchbare Koordinate fällt weg, der Ort als Text bleibt.
- `is_test: true` kennzeichnet einen Probealarm: Der Vorschlag trägt das Zeichen und löst keinen
  Hinweis aus.
- `201` heißt: neuer Vorschlag. `200` für alles andere: Nachtrag, Ende, Wiederholung oder eine
  Meldung zu einem Vorschlag, über den schon entschieden ist. Die Antwort nennt `id` und `state`
  des Vorschlags und `interpretation` (`vorschlag`, `beendet`, `ohne_vorschlag`, `veraltet`,
  `frueher`, `nach_entscheidung`).
- Wiederholungen erkennt der Server wie beim Einwurf (`message_id`, sonst `external_id` mit
  gleichem Inhalt). `429 rate_limited` mit `Retry-After`: gedrosselt oder 5 000 neue Meldungen in
  24 Stunden.
- Offene Vorschläge laufen zwölf Stunden nach ihrer letzten Meldung ab; ein Nachtrag macht sie
  wieder frisch.

## Ereignisse abrufen

Mit dem Scope `events:read` erfährt ein Fremdsystem, dass sich an seinem freigegebenen Einsatz
etwas getan hat. Ein Ereignis sagt nur, **was** sich geändert hat; den Inhalt liest der Client
danach über `GET /api/v1/incidents` oder `GET /api/v1/situation`.

```http
GET /api/v1/events?after=4711&wait=25
```

```json
{
  "cursor": 4714,
  "events": [
    { "id": 4712, "type": "einsatz.updated", "occurred_at": "2026-11-12 19:04:00", "einsatz_id": 42 },
    { "id": 4714, "type": "lage.changed", "occurred_at": "2026-11-12 19:05:30", "einsatz_id": 42 }
  ]
}
```

| `type`            | Bedeutung                                                      | Sichtbar mit     |
| ----------------- | -------------------------------------------------------------- | ---------------- |
| `einsatz.created` | Der Einsatz ist für den Zugang lesbar geworden (freigegeben).  | `einsaetze:read` |
| `einsatz.updated` | Ein Feld des Einsatzes aus „Einsätze lesen“ hat sich geändert. | `einsaetze:read` |
| `einsatz.closed`  | Der Einsatz ist für den Zugang nicht mehr lesbar.              | `einsaetze:read` |
| `lage.changed`    | Die Lage des Einsatzes kann sich geändert haben.               | `lage:read`      |

`einsatz.closed` kommt beim Abschluss des Einsatzes, wenn die Einsatzverwaltung die Freigabe
zurücknimmt oder den Zugang auf einen anderen Einsatz umstellt und wenn der Einsatz gelöscht wird.
Danach antworten die Leserouten für diesen Einsatz mit `404` bzw. ohne ihn. Wird dem Zugang ein
Recht genommen, sieht er die Ereignisse dieses Rechts nicht mehr, auch kein `einsatz.closed`; die
Route des Rechts antwortet dann mit `403 missing_scope`. Nach einer Änderung der Rechte deshalb
den Stand neu aufbauen (Schritt 1 der Schleife).

**Die Schleife:**

1. Beim ersten Start den Stand aufbauen und den `cursor` merken: mit `einsaetze:read` über
   `GET /api/v1/incidents`, sonst über `GET /api/v1/events` ohne `after` und danach
   `GET /api/v1/situation`. In dieser Reihenfolge, damit keine Änderung zwischen Stand und Cursor fällt.
2. `GET /api/v1/events?after=<cursor>&wait=25` aufrufen. Der Abruf bleibt höchstens 25 Sekunden
   offen und antwortet, sobald ein Ereignis vorliegt (binnen etwa einer Sekunde).
3. Die Ereignisse verarbeiten, den neuen `cursor` merken, weiter bei 2. Auch eine leere Antwort
   nennt einen neuen `cursor`; ihn merken, sonst altert der eigene.
4. Bei `410 cursor_expired` wieder bei 1 beginnen. Ein `403 missing_scope` heißt: dem Zugang
   wurde ein Recht genommen. An einer Leseroute bei 1 beginnen, mit den Rechten, die er noch hat;
   am Abruf selbst (`events:read` fehlt) aufhören und den Betreiber fragen, statt zu wiederholen.

**Zu beachten:**

- **Reihenfolge und Lücken:** `id` steigt in der Reihenfolge der Änderungen. Zwischen zwei eigenen
  Ereignissen können Nummern fehlen; sie gehören anderen Zugängen oder wurden ersetzt.
- **`lage.changed` ist verdichtet:** Je Einsatz liegt höchstens eines vor; ein neues ersetzt das
  alte und trägt eine höhere `id`. In einem lebhaften Einsatz kommt es oft. Die Lage danach
  höchstens alle paar Sekunden neu lesen, sonst läuft der Zugang in seine Drosselung (60 je
  Minute, `429` mit `Retry-After`). Das Ereignis meldet eher zu oft als zu selten. Zwei Dinge
  meldet es nicht: eine Änderung an Stammdaten, die in die Stärke einfließt, und den bloßen Takt
  des Abgleichs an einem Spiegel (`letzter_abgleich_at`); wer diese Zeit anzeigt, liest die Lage
  eines Spiegels zusätzlich in festem Abstand, etwa jede Minute. Das Ende des Abgleichs meldet es.
- **Seiten:** Eine Antwort trägt höchstens 500 Ereignisse. Bei einer vollen Seite gleich weiter
  abrufen.
- **Warteplätze:** Es warten höchstens 32 Abrufe zugleich, je Zugang einer. Ein Abruf darüber
  antwortet sofort mit `200`, leerer Liste und `Retry-After: 10`: so viele Sekunden bis zum
  nächsten Abruf warten.
- **Aufbewahrung:** Ereignisse leben sieben Tage. Ein älterer Cursor ergibt `410 cursor_expired`,
  ebenso ein Cursor, den der Server nicht kennt (etwa nach dem Zurückspielen einer Sicherung).
- **Sicherung:** Nach dem Zurückspielen einer Sicherung kann ein gemerkter Cursor wieder gültig
  aussehen, obwohl der Stand am Server ein anderer ist. Den Stand deshalb regelmäßig neu aufbauen
  (Schritt 1), etwa stündlich.
- **Freigabe und Rechte:** Jede Änderung an „Lage lesen“ oder „Einsätze lesen“ beendet die
  Freigabe; das Fremdsystem sieht `einsatz.closed` (sofern es `einsaetze:read` noch hat) und nach
  der neuen Freigabe durch die Einsatzverwaltung `einsatz.created`.
- **Unbekannte Arten** überspringen; neue kommen nur hinzu.
- **Abfragewerte:** `after` ist eine ganze Zahl ab 0, `wait` eine von 0 bis 25. Anderes ergibt
  `400 invalid_field`. Die Abfrage gehört zum signierten Pfad (`htu`).

In Python, mit [`clients/python/machine_client.py`](clients/python/machine_client.py) daneben:

```python
import json, os, time, urllib.error, urllib.request
from machine_client import b64, sign_request, verify_response


def get(cred, path):
    jti, now = b64(os.urandom(16)), int(time.time())
    auth = sign_request(cred, "GET", path, b"", now, jti)
    req = urllib.request.Request(cred["base_url"] + path, headers={"Authorization": auth})
    with urllib.request.urlopen(req, timeout=40) as r:
        body = r.read()
        verify_response(cred, r.headers["Lifeline-Signature"], jti, r.status, body, now)
        return json.loads(body), r.headers.get("Retry-After")


cred = json.load(open("lifeline-zugang.json", encoding="utf-8"))
cursor = get(cred, "/api/v1/incidents")[0]["cursor"]
while True:
    try:
        antwort, warten = get(cred, f"/api/v1/events?after={cursor}&wait=25")
    except urllib.error.HTTPError as e:
        if e.code != 410:
            raise
        cursor = get(cred, "/api/v1/incidents")[0]["cursor"]  # cursor_expired: neu aufbauen
        continue
    cursor = antwort["cursor"]
    for ereignis in antwort["events"]:
        print(ereignis["id"], ereignis["type"], ereignis["einsatz_id"], flush=True)
    if warten:
        time.sleep(int(warten))
```

## Webhooks empfangen

Statt selbst abzurufen, kann ein Fremdsystem sich die Ereignisse zustellen lassen. Ein Admin
richtet dafür an der Anbindung einen **Webhook** ein (Seite „Anbindungen“, Ansicht der Anbindung,
Paneel „Webhook“): Ziel-URL (nur `https`) und Ereignisarten. Je Anbindung gibt es höchstens einen.
Zugestellt werden dieselben Ereignisse wie beim Abruf, nach denselben Rechten; der Zugang braucht
`events:read`.

**Eine Zustellung** ist ein `POST` an die Ziel-URL mit genau einem Ereignis als Body:

```http
POST /lifeline HTTP/1.1
Content-Type: application/json
Lifeline-Event-Id: 4712
Lifeline-Signature: eyJhbGciOiJFZERTQSIsInR5cCI6ImxpZmVsaW5lLWV2ZW50K2p3dCIsImtpZCI6Ij…

{"id":4712,"type":"einsatz.created","occurred_at":"2026-11-11 19:04:00","einsatz_id":7}
```

**Prüfen, bevor der Body gilt.** `Lifeline-Signature` ist ein kompaktes JWS:

- Kopf: `alg` `EdDSA+ML-DSA-65`, `typ` `lifeline-event+jwt`, `kid` die Instanzkennung; die
  Signatur wie bei „Jede Anfrage signieren“. Ein Zugang von vor LLH-2654 bekommt `EdDSA`.
- Claims: `iss` (Instanzkennung), `aud` (Kennung des Webhooks, steht in der Ansicht unter
  „Webhook-Kennung (aud)“), `iat`, `exp` (höchstens 300 s nach `iat`), `jti` (je Versuch neu),
  `bh` (SHA-256 der empfangenen Bytes, Base64url).
- Geprüft wird gegen **beide Instanzschlüssel aus dem Einlösen**; `GET /api/v1/instance/jwks.json`
  hilft nur beim Schlüsselwechsel. Ein HMAC-Geheimnis gibt es nicht.
- Wegen `aud` taugt eine Zustellung nur für diesen Webhook: Wer sie an einen anderen Empfänger
  weiterreicht, fällt dort durch.

Die Referenz-Clients prüfen das vollständig (`Credentials::verify_webhook` in Rust,
`verifyWebhook` in TypeScript, `verify_webhook` in Python). Ein Empfänger in Node:

```ts
import { createServer } from 'node:http';
import { verifyWebhook } from './machineClient';

createServer(async (req, res) => {
  const teile: Buffer[] = [];
  for await (const t of req) teile.push(t as Buffer);
  const body = new Uint8Array(Buffer.concat(teile));
  try {
    await verifyWebhook(
      cred.instanz_public_key,
      cred.instanz_public_key_pq,
      cred.instanz_id,
      WEBHOOK_ID,
      String(req.headers['lifeline-signature']),
      body,
      Math.floor(Date.now() / 1000),
    );
  } catch {
    res.writeHead(401).end();
    return;
  }
  const ereignis = JSON.parse(new TextDecoder().decode(body));
  if (!schonGesehen(ereignis.id)) verarbeite(ereignis); // Entdoppeln über id
  res.writeHead(204).end();
}).listen(8443);
```

Dasselbe in Python:

```python
from machine_client import verify_webhook

def empfange(kopf: str, body: bytes) -> dict:
    verify_webhook(cred["instanz_public_key"], cred["instanz_public_key_pq"], cred["instanz_id"],
                   WEBHOOK_ID, kopf, body, int(time.time()))  # wirft ValueError mit dem Grund
    return json.loads(body)
```

**Antwort und Wiederholung:**

- Als Erfolg zählt jede `2xx`-Antwort; ihr Rumpf wird gelesen und verworfen. Weiterleitungen
  (`3xx`) zählen als Fehlschlag, ihnen folgt die Instanz nie.
- Nach einem Fehlschlag kommt **dasselbe Ereignis** erneut, nach 1, 2, 4 … Minuten, höchstens
  alle 6 Stunden. Die folgenden Ereignisse warten so lange; die Reihenfolge bleibt.
- Zugestellt wird **mindestens einmal**: Verarbeitet der Empfänger, antwortet aber zu spät
  (Zeitlimit 15 s), kommt das Ereignis noch einmal. Entdoppeln über `id`.
- Nach **24 Stunden ohne Erfolg** hält die Instanz den Webhook an; die Seite „Anbindungen“ zeigt
  ihn als angehalten. Ein Admin nimmt ihn wieder auf. Liegt der Rückstand dann noch in der
  Outbox (sieben Tage), kommt er der Reihe nach; sonst setzt der Webhook beim aktuellen Stand an,
  und der Empfänger liest den Stand über `GET /api/v1/incidents` und `GET /api/v1/situation` neu.

**Testereignis:** „Testereignis senden“ in der Ansicht schickt `{"type":"ping","occurred_at":"…"}`,
gleich signiert, ohne `Lifeline-Event-Id`. Ein Empfänger, der unbekannte Arten überspringt und
`2xx` antwortet, besteht ihn.

**Erlaubte Ziele:** nur `https`, ohne Benutzername oder Passwort in der URL. Die Instanz löst den
Namen selbst auf und verbindet sich nur mit geprüften Adressen; ein Proxy aus der Umgebung wird
nicht genutzt. Gesperrt sind interne Adressen. Ein Ziel in einem privaten Netz (etwa im ELW) geht
nur, wenn der Admin am Webhook „Ziel im lokalen Netz erlauben“ setzt; Rechner selbst, Link-Local
(auch `169.254.169.254`) und Multicast bleiben auch dann gesperrt. Das Zertifikat des Ziels muss
von einer Stelle stammen, der der Server vertraut; ein selbstsigniertes scheitert mit „Zertifikat
des Ziels nicht anerkannt“.

## Fehler

Fehler sind `{"error": "<Text>", "code": "<code>"}`. Vertrag ist `code`
([`public-v1.json`](public-v1.json), Beschreibung). Für die Anmeldung zählen:

| Status | `code`          | Bedeutung                                              |
| ------ | --------------- | ------------------------------------------------------ |
| 401    | `unauthorized`  | Anmeldung gescheitert. Den Grund sieht nur der Admin.  |
| 403    | `missing_scope` | Angemeldet, aber dem Zugang fehlt das Recht der Route. |
| 429    | `rate_limited`  | Gedrosselt; `Retry-After` nennt die Sekunden.          |

Ein `401` nennt bewusst keinen Grund. Der Admin sieht ihn auf der Seite „Anbindungen“ am Zugang,
etwa „Uhr geht 7 min nach“, „Body passt nicht zur Signatur (bh)“ oder „Anfrage für eine andere
Instanz (aud)“. Bei `5xx`, `429` und Zeitüberschreitung mit Backoff und neuer `jti` wiederholen,
bei anderen `4xx` nicht.

## Rechner Unterkunft und Zelte

Mit dem Scope `rechner:use` rechnet ein Fremdsystem eine Unterkunft durch, mit denselben Regeln
wie der Rechner der Oberfläche (LLH-1524, Spec `rechner-api-unterkunft`). Die Rechnung speichert
nichts.

`POST /api/v1/calculators/accommodation` nimmt `weg` (`personen`, `raeume`, `flaeche` oder `zelte`),
`trennung` (Männer und Frauen getrennt) und genau den Block des Wegs:

```json
{
  "weg": "raeume",
  "trennung": false,
  "raeume": [
    {
      "bezeichnung": "Halle",
      "laenge_m": 15,
      "breite_m": 13.5,
      "abzuege": [{ "laenge_m": 4, "breite_m": 2.5 }]
    },
    {
      "bezeichnung": "Gymnastikraum",
      "laenge_m": 12,
      "breite_m": 8,
      "abzuege": [{ "laenge_m": 3, "breite_m": 2 }]
    }
  ]
}
```

Die Antwort trägt `ergebnis` (hier 48 und 22 Plätze je Raum, 70 gesamt, dazu Material, Sanitär,
Gesundheit, Versorgung und Verpflegung für 70 Personen), `richtwerte` (jeder Richtwert mit
wirksamem Wert und Herkunft) und `stand` (Stand der Vorgaben). Weitere Beispiele für jeden Weg
stehen als `eingabe` und `erwartet` in
[`tests/fixtures/unterkunft/faelle.json`](../../tests/fixtures/unterkunft/faelle.json); jede
`eingabe` dort ist eine gültige Anfrage. Trägt ein Fall `richtwerte`, gehören sie als Feld
`richtwerte` in die Anfrage, sonst kommt nicht `erwartet` heraus. `erwartet` gilt, solange die
Organisation keine eigenen Werte gesetzt hat.

**Richtwerte.** Wirksam ist je Schlüssel:

1. der Wert aus `richtwerte` der Anfrage (Herkunft `anfrage`), etwa
   `"richtwerte": { "wasser_je_person_l": 15 }`,
2. sonst, wenn die Anfrage `einsatz_id` nennt, der Wert, den dieser Einsatz in seinen
   Einstellungen gesetzt hat (`einsatz`),
3. sonst der Wert, den die Organisation des Zugangs in ihren Stammdaten gesetzt hat (`org`),
4. sonst die Vorgabe des Programms (`basis`).

Schlüssel, Bezeichnung, Einheit und Grenzen jedes Richtwerts und die Zelttypen nennt
`GET /api/v1/calculators/accommodation/reference-values`, mit `?einsatz_id=<id>` samt den Werten des Einsatzes.

**Werte eines Einsatzes** (LLH-1856). Die Rechnung nimmt sie mit `"einsatz_id": <id>` im Body, die
Auskunft mit `?einsatz_id=<id>`. Das geht nur für den Einsatz, den die Einsatzverwaltung für den
Zugang freigegeben hat (wie bei „Lage lesen“), und nur, solange er läuft. Freigeben lässt sich ein
Zugang mit einem Scope mit Einsatzbezug (siehe „Scopes“); für einen Rechner-Zugang empfiehlt sich
`einsaetze:read`, denn `GET /api/v1/incidents` nennt die `id` des freigegebenen Einsatzes. Jeder
andere Einsatz, ob nicht freigegeben, abgeschlossen, fremd oder unbekannt, ergibt stets dieselbe
`404 not_found`. Ohne `einsatz_id` (oder mit `null`) bleibt der Einsatz außen vor.

**Prüfung.** Anders als die Maske der Oberfläche rechnet die API nie still mit 0. Zusammen passen
die Felder, wenn

- genau der Block des Wegs da ist;
- ohne Trennung `gesamt` steht (bei Personen und Fläche gehen stattdessen `maenner` und `frauen`
  zusammen, dann zählt die Summe; Zelte brauchen `gesamt`);
- mit Trennung `maenner` und `frauen` stehen, beide und ohne `gesamt`; eine leere Gruppe ist
  ausdrücklich `0`, bei Zelten `{}`;
- ein Raum genau dann eine `belegung` trägt, wenn getrennt wird.

| Status | `code`          | Wann                                                                                            |
| ------ | --------------- | ----------------------------------------------------------------------------------------------- |
| 400    | `invalid_field` | Ein Feld für sich: unbekanntes Feld, unbekannter Richtwert, Zahl außerhalb der Grenzen.         |
| 422    | `unprocessable` | Die Felder passen nicht zusammen, etwa ein Block eines anderen Wegs oder `gesamt` bei Trennung. |
| 404    | `not_found`     | `einsatz_id` nennt keinen Einsatz, den die Einsatzverwaltung für den Zugang freigegeben hat.    |

Geprüft wird in dieser Reihenfolge: erst die Anfrage (400, 422), dann der Einsatz (404).

Der Text nennt das Feld, etwa `raeume[1].laenge_m`, auch bei einem falschen Typ. Ein doppelter
Schlüssel und eine Liste an Stelle eines Objekts sind 400.

Grenzen: höchstens 200 Räume mit je höchstens 5 Abzügen, Maße über 0 und höchstens 1000 m, Flächen
höchstens 1 000 000 m², Personen je Angabe höchstens 1 000 000, Zelte je Typ höchstens 1000,
Bezeichnung eines Raums höchstens 80 Zeichen. Daneben gilt wie überall die Body-Grenze von 64 KiB
(`413 payload_too_large`): 200 Räume mit je 5 Abzügen passen hinein, wenn die Bezeichnungen kurz
bleiben, die Maße höchstens zwei Nachkommastellen tragen und das JSON ohne Einrückung geschrieben
ist. Eine leere Raumliste ist gültig und ergibt 0 Plätze.

## Referenz-Clients

- **Rust:** Crate [`crates/lifeline-machine-client`](../../crates/lifeline-machine-client),
  Feature `http` für Einlösen, `me` und `lage`. Das Kommando `lifeline-hub zugang` nutzt sie.
- **TypeScript:** [`clients/typescript/machineClient.ts`](clients/typescript/machineClient.ts),
  nur WebCrypto, für Node ab 24.7 (ML-DSA in WebCrypto; Node nennt es noch experimentell). Die
  API erlaubt kein CORS, also keine Browser-Clients fremder Seiten.
- **Python:** [`clients/python/machine_client.py`](clients/python/machine_client.py), braucht
  `cryptography` ab 47 (ML-DSA). `redeem URL CODE`, `me DATEI`, `--selftest`.
- Alle drei prüfen auch Webhook-Zustellungen („Webhooks empfangen“).

## Testvektoren

[`machine-auth-testvektoren.json`](machine-auth-testvektoren.json): fester Code, feste Schlüssel,
feste Zeit und `jti`. Ed25519 ist deterministisch, die ML-DSA-Teile sind deterministisch signiert
(FIPS 204, Algorithmus 2). Viele Bibliotheken (WebCrypto, `cryptography`, der Server) signieren
ML-DSA randomisiert: Wer so signiert, vergleicht Kopf, Claims und die ersten 64 Byte der Signatur
bytegleich und prüft den ML-DSA-Teil mit dem öffentlichen Schlüssel. Der Abschnitt `webhooks`
enthält eine gültige Zustellung und je ungültigem Fall den Grund, den die Prüfung melden muss
(`Signatur`, `Body`, `Ziel`, `Zeit`, `Typ`), darunter ein gültiges `EdDSA`-Token (`Typ`: kein
Rückfall) und ein fremder ML-DSA-Teil (`Signatur`). Server, Rust-, TypeScript- und Python-Client werden im Sammel-Gate gegen diese Datei
geprüft. Neu geschrieben wird sie mit

```sh
LIFELINE_TESTVEKTOREN_SCHREIBEN=1 cargo test -p lifeline-machine-client
```

## Absender ohne Signatur

Ein Absender, der nur eine URL aufrufen kann (BOSWatch, FE2 mit „URL öffnen“, Divera-Webhook,
OsmAnd), nimmt statt des Maschinenzugangs einen Einwurf-Zugang: [`einwurf.md`](einwurf.md).

## Betrieb

- Am Hub öffentlich hinter TLS; am ELW, der sich bei einem Hub meldet, nimmt die Instanz keine
  Fremdsysteme an. Anbindungen gehören dann an den Hub. Ausgenommen ist ein Zugang, der genau
  `meldungen:write` trägt: Ihn legt das ELW selbst an und gibt ihn für einen Einsatz frei, den es
  selbst führt, etwa für ein Funk-Gateway vor Ort.
- Signierte Anfragen verraten ohne TLS kein wiederverwendbares Geheimnis, wohl aber ihren Inhalt:
  TLS, wo es geht.
- Drosselung und Sperre liegen im Prozessspeicher; ein Neustart setzt sie zurück.
