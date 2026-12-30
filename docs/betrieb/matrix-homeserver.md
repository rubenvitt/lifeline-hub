# Matrix-Homeserver für den Versand

Lifeline Hub sendet Lageberichte, Befehle und Nachforderungen auf Wunsch in Matrix-Räume
(Anwenderdoku, Kapitel „Anbindungen“, Abschnitte „Matrix-Konto für den Versand einrichten“ und
„Versand in Matrix-Räume“). Dafür meldet er sich mit einem Bot-Konto an einem Homeserver an. Einen
Homeserver bringt Lifeline Hub **nicht** mit, und das Projekt betreibt auch keinen für
Organisationen (ADR-0195, Begründung in `docs/konzepte/2026-12-23-eigener-matrix-homeserver.md`).

## Was der Hub vom Homeserver braucht

- Die **Adresse der Client-API** über `https://` mit gültigem Zertifikat, etwa
  `https://matrix.beispiel.de`. Der Hub schlägt sie nicht über den Servernamen nach
  (kein `.well-known`) und folgt keiner Weiterleitung.
- Ein **eigenes Konto für den Versand** und dessen **Access-Token** aus einer eigenen Anmeldung.
  Kein Token aus einer laufenden Sitzung von Element oder einem anderen Client.
- **Einladungen** des Kontos in die Räume der Stellen, die nicht öffentlich sind. Der Hub legt
  keine Konten und keine Räume an, und er tritt nur Räumen bei, die als Adresse einer Externen
  Stelle eingetragen sind.
- Für verschlüsselte Räume nichts weiter: der Versand ist ein eigenes Gerät des Kontos.

Der Hub sendet nur. Er liest keine Nachrichten und entschlüsselt keine Historie.

## Ohne eigenen Matrix-Server

In dieser Reihenfolge prüfen:

1. **Einen Server mitnutzen, den es schon gibt.** Oft betreiben Landesverband, Kreisverband,
   Kommune oder Leitstelle einen Homeserver, auf dem auch die Lageräume liegen. Dort ein Konto für
   den Versand erbitten. Liegen die Räume der Stellen auf einem fremden Server, muss dieser mit
   ihm föderieren oder das Konto dort angelegt sein.
2. **Behörden-Netze.** BundesMessenger und TI-Messenger föderieren nur innerhalb ihres Netzes.
   Ob dort ein Konto für den Versand möglich ist, entscheidet der Betreiber des Netzes.
3. **Einen eigenen Homeserver betreiben.** Dann gilt:
   - Er muss **aus dem Internet erreichbar** sein, damit Externe Stellen und ihre Server ihn
     erreichen. Ein Server im ELW ohne Netz erreicht niemanden; vom gekoppelten ELW gibt es
     keinen Matrix-Versand.
   - Er braucht eine eigene Domain, ein Zertifikat und offene Föderation zu den Servern der
     Stellen, sonst gehen nur Räume auf ihm selbst.
   - Updates, Sicherheitsmeldungen und Sicherung des Homeservers liegen bei euch. Die Sicherung
     des Hubs enthält ihn nicht.
   - Bietet ihr dort auch Konten für Dritte an, betreibt ihr einen Kommunikationsdienst. Vorher
     mit der oder dem Datenschutzbeauftragten klären (Hinweispapier der Bundesnetzagentur zu NI-ICS:
     <https://bundesnetzagentur.de/DE/Fachthemen/Digitales/Onlinekommunikationsdienste/NIICS/start.html>).
   - Verbreitete Homeserver mit eigener Anleitung: Synapse (<https://github.com/element-hq/synapse>,
     AGPL-3.0, als Element Server Suite Community für nicht-kommerzielle Nutzung) und Tuwunel
     (<https://github.com/matrix-construct/tuwunel>, eine Binary). Eingerichtet wird nach deren
     Anleitung; diese Seite schreibt sie nicht nach.
   - Wer erst sehen will, wie der Versand ankommt, nimmt den Probebetrieb unten.

## Probebetrieb neben dem Hub

Zum Ausprobieren läuft ein Homeserver auf demselben Server wie der Hub, ohne Föderation: Konten
und Räume gibt es nur auf ihm. Die Vorlage liegt unter
[`matrix-probe/`](matrix-probe/) (Tuwunel mit Caddy davor, `compose.yml`, `Caddyfile`,
`.env.beispiel`). Sie ist nicht Teil der Lieferung; Updates, Sicherung und Abbau liegen bei euch.
Für den Einsatz gilt Punkt 3 oben.

Durchgespielt am 24.12.2026 mit Abbild 1.0.0-alpha.259, Tuwunel 2.1.1 und Element Web: ein
freigegebener Lagebericht kam verschlüsselt im Raum an.

1. **Name und Zertifikat.** Einen Namen wie `matrix.beispiel.de` auf den Server zeigen lassen.
   Der Hub nimmt nur `https://` mit einem Zertifikat an, dem das System vertraut;
   ein selbstsigniertes geht nicht.
2. **Starten.** Den Ordner `matrix-probe/` auf den Server kopieren, `.env.beispiel` als `.env`
   ablegen, `MATRIX_DOMAIN` eintragen und `MATRIX_REGISTRIERUNGS_TOKEN` setzen (etwa
   `openssl rand -hex 24`), dann `docker compose up -d`. Caddy holt das Zertifikat bei
   Let's Encrypt und braucht dafür Port 80 und 443. Läuft dort schon ein Reverse-Proxy (Traefik,
   nginx), nur `docker compose up -d tuwunel` starten und `https://matrix.beispiel.de` auf
   `127.0.0.1:8008` leiten. Prüfen:
   `curl https://matrix.beispiel.de/_matrix/client/versions` antwortet mit einer Liste von
   Versionen.
3. **Konten.** In Element (App oder <https://app.element.io>) beim Anmelden den Homeserver
   `https://matrix.beispiel.de` wählen und „Konto erstellen“; Element fragt nach dem
   Registrierungs-Token. Das erste Konto wird Admin des Servers. So ein eigenes Konto anlegen und
   eines für den Versand, etwa `lifeline-versand`.
4. **Token für den Hub.** Mit einer eigenen Anmeldung des Versand-Kontos, nicht aus Element:

   ```sh
   read -rs PASSWORT
   jq -n --arg p "$PASSWORT" '{type: "m.login.password",
     identifier: {type: "m.id.user", user: "lifeline-versand"},
     password: $p, initial_device_display_name: "Lifeline Hub"}' \
   | curl -s -X POST -H 'Content-Type: application/json' -d @- \
       https://matrix.beispiel.de/_matrix/client/v3/login | jq -r .access_token
   ```

5. **Raum.** In Element mit dem eigenen Konto einen Raum anlegen (verschlüsselt ist Vorgabe),
   ihm in den Einstellungen eine Adresse geben, etwa `#lageraum:matrix.beispiel.de`, und
   `@lifeline-versand:matrix.beispiel.de` einladen.
6. **Im Hub.** Das Matrix-Konto einrichten wie im Kapitel „Anbindungen“ der Anwenderdoku,
   Homeserver `https://matrix.beispiel.de`, und „Verbindung prüfen“. Unter „Stammdaten“
   „Externe Stellen“ einer Stelle die Raumadresse unter „Matrix“ geben. Dann in einem
   Übungseinsatz einen Lagebericht freigeben, „Senden“ wählen und den Raum anhaken.
7. **Abbauen.** Im Hub die Anbindung löschen, am Server `docker compose down -v`. Das löscht
   Konten, Räume und Nachrichten.

Löst der Name am Hub auf eine private Adresse auf (gleiches Docker-Netz, interner DNS), braucht
die Anbindung „Ziel im lokalen Netz erlauben“. Den Rechner selbst (`localhost`, `127.0.0.1`)
nimmt der Hub nie als Ziel.

Ohne Homeserver bleiben Mail und das Lagebild für Externe. Matrix-Räume als Adresse einer Stelle
lassen sich trotzdem eintragen; der Senden-Dialog sperrt sie dann mit „Kein Matrix-Konto
eingerichtet“.
