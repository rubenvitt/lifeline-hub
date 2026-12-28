# Betrieb: Server ohne Internet

Ein Server, der bewusst ohne Internet läuft (Einsatzleitwagen, abgeschottetes Einsatz-LAN), wird
mit `--internet false` bzw. `LIFELINE_INTERNET=false` gestartet (LLH-2680). Vorgabe ist an.

Ohne den Schalter versucht der Server weiter, seine öffentlichen Quellen zu erreichen, und die
Oberfläche zeigt jeden Ausfall als Störung, etwa ein dauerhaftes „?“ an der Alarmtaste, weil die
Unwetterwarnungen nicht abrufbar sind. Mit dem Schalter weiß der Server, dass das gewollt ist: Er
ruft nichts ab, und die Oberfläche sagt ruhig, was hier nicht verfügbar ist.

## Was abgeschaltet ist

| Bereich | Mit `--internet false` |
|---|---|
| Wetter und Unwetter (Bright Sky / DWD) | Kein Abruf, auch kein alter Cache-Stand. `GET …/weather` antwortet 200 mit allen drei Teilen im Zustand `abgeschaltet`. Kein „?“ an der Alarmtaste; das Alarmblatt sagt „Unwetterwarnungen: hier nicht verfügbar.“ Im Browser gemerkte Warnungen zählen nicht. Der Verlauf der Warnungen eines Einsatzes bleibt lesbar. |
| Pegel (PEGELONLINE) | Kein Abruf von Messung, Kennwerten und Vorhersage. Die Stationen tragen `abgeschaltet: true`; die Seite „Wetter & Pegel“ zeigt „Auf diesem Server abgeschaltet“. Die Stationsliste der Pegel-Einstellungen (Fachebene `pegelonline`) und `…/gauges/{id}/prediction` antworten 404. |
| Fachebenen der Lagekarte aus dem Netz | DWD, PEGELONLINE, NINA, Hochwasser, Autobahn, Parken, Luftqualität, ODL, Energie, Copernicus gelten als abgeschaltet wie mit `--nina false`: Route 404, `GET /api/map/config` meldet sie unter `fachebenen_abgeschaltet`, die Lagekarte zeigt sie nicht. KRITIS bleibt (eigener Bestand). |
| Online-Grundkarten | Keine, auch keine eingetragenen Online-Quellen (LLH-2738). `GET /api/map/config` liefert `online_styles: []` und `ohne_internet: true`, der Kachel-Proxy (`/api/map/proxy/…`) antwortet 404 ohne Abruf. Die Lagekarte sperrt „Online“ mit „Online-Karte auf diesem Server abgeschaltet“, die Verwaltung „Online-Quellen“ sagt es über der Liste; die Quellen bleiben eingetragen. |
| Ortssuche und Ort-Vorschau | Der öffentliche Nominatim wird nie gefragt; ohne eigene Geocoder-URL der Organisation gibt es nur Treffer aus den Offline-Karten. Ohne Treffer meldet die Suche den Zustand `abgeschaltet` („Keine Adresse zu „…“ in den Offline-Karten“) statt „nicht erreichbar“. Eine eingetragene eigene Geocoder-URL gilt weiter. |
| Offline-Karten-Katalog | Ohne eigene Katalogadresse (`--offline-katalog-manifest-url`) kein Abruf des Vorgabe-Katalogs (LLH-2738): `GET …/offline-maps/catalog` und `POST …/{id}/update-now` antworten 409, die Liste meldet keinen neueren Stand. Die Verwaltung zeigt „Offline-Katalog: auf diesem Server abgeschaltet“; „Gebaute Region übernehmen“ (Datei im Kartenverzeichnis) und „Per URL herunterladen“ bleiben. |
| Offline-Karten, automatische Aktualisierung | Die Vorgabe ist aus. Ohne eigene Katalogadresse läuft die Automatik nie, auch wenn eine Organisation sie in der Verwaltung eingeschaltet hat; die Einstellung bleibt gespeichert, der Status meldet `katalog_abgeschaltet: true` und der Schalter ist gesperrt. Mit eigener Katalogadresse gilt die gespeicherte Einstellung. |

## Was der Start verweigert

Diese Dienste gehen nur über das Internet. Ist einer davon zusammen mit `--internet false`
ausdrücklich eingeschaltet, startet der Server nicht und nennt den Schalter:

- `--kritis-extrakt` (Import von Geofabrik)
- `--web-push`, `--ios-push` (Push-Dienste der Hersteller, Push-Relais)
- `--passwort-leckpruefung` (`api.pwnedpasswords.com`)
- `--nina true`, `--karten-auto-aktualisierung true` (auch über die Umgebung). Ohne ausdrückliche
  Angabe folgen diese beiden still dem Schalter.

## Was unberührt bleibt

Eingerichtete Ziele können im eigenen Netz liegen, deshalb fasst der Schalter sie nicht an:
Anmeldung über OIDC, Adapter, Webhooks, Instanzkopplung, ein eigener karten-service, eine eigene
Katalogadresse (`--offline-katalog-manifest-url`) und eine eigene Geocoder-URL.
