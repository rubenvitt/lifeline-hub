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
| Ortssuche und Ort-Vorschau | Der öffentliche Nominatim wird nie gefragt; ohne eigene Geocoder-URL der Organisation gibt es nur Treffer aus den Offline-Karten. Eine eingetragene eigene Geocoder-URL gilt weiter. |
| Offline-Karten, automatische Aktualisierung | Die Vorgabe ist aus. Hat eine Organisation sie in der Verwaltung ausdrücklich eingeschaltet, gilt diese Einstellung weiter. |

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

## Noch offen

Online-Grundkarten, der Offline-Karten-Katalog und die Ortssuche sagen in Lagekarte und
Verwaltung noch nicht eigens, dass sie ohne Internet nicht gehen; sie verhalten sich bis dahin wie
bei einem Ausfall. Das ist eine eigene Folgeaufgabe.
