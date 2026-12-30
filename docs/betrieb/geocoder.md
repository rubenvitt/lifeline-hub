# Geocoder: eigener Nominatim des Projekts

Ortssuche und Ort-Vorschau fragen einen Nominatim-kompatiblen Dienst (`/search`,
`/reverse?format=jsonv2`). Welchen, legt jede Organisation unter „Verwaltung“ → „Anzeige“ →
„Ort-Vorschau“ im Feld „Geocoder-URL“ fest. Ohne Eintrag fragt der Server den öffentlichen
Nominatim (`https://nominatim.openstreetmap.org`, `NOMINATIM_DEFAULT` in `crates/lifeline-fachmodule/src/geocoding/mod.rs`).

Für die Beta betreibt das Projekt einen eigenen Nominatim unter **`https://geocoder.rubeen.dev`**
(LLH-2626). Die Adresse ist nicht einkompiliert: Wer ihn nutzen soll, trägt sie als
„Geocoder-URL“ ein; die Beta-Einweisung nennt sie (LLH-2625). Damit gehen Suchtexte und
Koordinaten nur von Installationen an den Projektserver, die das bewusst eingetragen haben.

## Was er kann

- Volle Nominatim-Installation mit Adressen, Straßen, Orten und POIs (Kliniken, Hallen, Schulen
  …), nicht nur dem Adressindex der Offline-Karten (LLH-1119).
- Gebiet: Deutschland und die Nachbarländer des Kartenkatalogs: Belgien, Dänemark, Frankreich,
  Luxemburg, Niederlande, Österreich, Polen, Schweiz, Tschechien. Außerhalb findet er nichts.
- Erreichbar sind nur `/search`, `/reverse` und `/status`. Alles andere antwortet 404.

## Betrieb

Der Dienst läuft auf dem Alpha-Server (r-server) neben dem Karten-Dienst, als eigener Stack
`nominatim` im Infrastruktur-Repo des Servers (nicht in diesem Repo). Abbild
`mediagis/nominatim:5.3.3`, per Tag und Digest festgelegt; Importstil `full` mit POIs und
Wikipedia-Wichtigkeit.

| Punkt | Stand |
| --- | --- |
| Adresse | `https://geocoder.rubeen.dev`, Traefik mit Let's Encrypt hinter dem Cloudflare-Proxy (wie `karten.rubeen.dev`) |
| Daten | Geofabrik-Auszüge der zehn Länder, gemeinsam importiert, je Land ein eigener Update-Stand (Nominatim „Importing multiple regions“) |
| Updates | täglich um 02:30 (Timer `nominatim-update` des Servers) mit den Geofabrik-Diffs je Land, danach Indexierung; der Stand eines Landes rückt erst vor, wenn sein Diff eingespielt ist, und der Datenstand des Dienstes ist der des Landes, das am weitesten zurückliegt. Kein Neuimport, keine Ausfallzeit; die Daten sind höchstens einen Tag alt. |
| Überwachung | Checkmk-Dienste für den letzten Update-Lauf und das Datenalter aus `/status` (Warnung ab 3, kritisch ab 7 Tagen) |
| Zugang | ohne Schlüssel (der Hub schickt keinen mit), Ratenbremse je Client-IP am Traefik (5 je Sekunde, Spitze 20, IPv6 je /64), darüber 429; Antworten mit `Cache-Control: no-store`, damit Cloudflare keine Suchtexte zwischenspeichert |
| Sicherung | keine: die Datenbank lässt sich aus den Auszügen neu aufbauen (Neuimport rund 16 h plus Download der Auszüge, am 20.12.2026 zusammen knapp ein Tag) |
| Platte | Datenbank mit Update-Tabellen 375 GB (Stand 21.12.2026), ohne Flatnode-Datei; ein Wächter bricht den Import ab, wenn auf dem Server weniger als 120 GB frei bleiben |

Ein Lifeline-Server schickt seine Abrufe wie an jeden Geocoder mit Kennung im User-Agent
(`LifelineHub-Geocoder/<Version> (+…; <Kontakt>)`, LLH-1547) und höchstens einem Abruf je Sekunde.
Für den eigenen Geocoder ist `--betreiber-kontakt` nicht nötig, schadet aber nicht.

## Ausfallverhalten

Ist der Geocoder nicht erreichbar, zeigt die Ortssuche „Adresssuche nicht erreichbar“, und die
Ort-Vorschau bleibt leer. Treffer aus einer installierten Offline-Karte mit Adressindex („aus Offline-Karte“)
kommen weiter. Alles andere läuft weiter: Karte, Offline-Karten, Koordinateneingabe. Der Server fällt **nicht** still auf den öffentlichen Nominatim
zurück: Die Organisation hat einen bestimmten Dienst gewählt, ein Rückfall schickte ihre
Suchtexte an einen Dritten.

Während eines Neuimports (nur nach Datenverlust oder einem Nominatim-Major-Update) ist der Dienst
rund einen Tag nicht erreichbar. Wer in dieser Zeit suchen muss, trägt vorübergehend
`https://nominatim.openstreetmap.org` ein oder leert das Feld.

## Prüfen

```sh
curl -s 'https://geocoder.rubeen.dev/status?format=json'
curl -s 'https://geocoder.rubeen.dev/search?q=Rathausmarkt%201%20Hamburg&format=jsonv2&limit=1'
curl -s 'https://geocoder.rubeen.dev/reverse?lat=52.5163&lon=13.3777&format=jsonv2&zoom=18&accept-language=de'
```

`/status` nennt im Feld `data_updated` den Stand der Daten. Liegt er mehr als zwei Tage zurück,
laufen die Updates nicht.

## Abhängigkeit

Der Geocoder ist wie der Vorgabe-Katalog der Offline-Karten (R31) ein Dienst auf dem Server des
Projekts. Risiko und Grenzen stehen in [Risiken, R62](../architektur/11-risiken-und-technische-schulden.md).
Eine Organisation, die das nicht will, betreibt einen eigenen Nominatim und trägt dessen Adresse
ein; die Schnittstelle ist dieselbe.
