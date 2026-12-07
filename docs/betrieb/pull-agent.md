# Pull-Agent: Deployments am Server abholen

Der Pull-Agent rollt ein Release auf einem Server aus, den GitHub nicht erreichen kann und nicht
erreichen soll. `.github/workflows/deployment.yml` legt nach jedem freigegebenen Alpha-Release
ein GitHub-Deployment an und setzt es auf `queued`. Der Agent auf dem Server fragt minütlich
nach, zieht die Abbilder, startet neu, prüft die Gesundheit und meldet `success` oder `failure`
zurück. Die Deployments-Seite des Repos zeigt so den echten Stand des Servers. Warum Pull und
nicht Push, steht im Kopf von `deployment.yml`.

Quelltext: `scripts/pull-agent/deploy-agent.sh`, Selbsttest `scripts/pull-agent/deploy-agent.test.sh`
(Schritt 8 von `check-all.sh`), Vorlagen für Konfiguration und systemd daneben. Der Agent ist
allgemein gehalten. Pfade, Hostnamen und Meldewege eines bestimmten Servers stehen nur in dessen
Konfigurationsdatei, nicht im Repo.

## Was er ausrollt

Ein Deployment nennt die Version (`payload.version`) und ab LLH-2214 b die Abbilder mit Digest:

```json
{ "version": "1.0.0-alpha.211",
  "abbilder": { "hub": "ghcr.io/rubenvitt/lifeline-hub@sha256:…",
                "karten": "ghcr.io/rubenvitt/lifeline-hub-karten-service@sha256:…",
                "relais": "ghcr.io/rubenvitt/lifeline-hub-push-relais@sha256:…" } }
```

1. **`payload.abbilder` vorhanden:** Der Agent prüft jedes Abbild und rollt es per Digest aus.
2. **Fehlt es,** liest er `abbilder.json` am Release `v<version>`. Liegt die Datei dort, gilt
   dasselbe wie in 1. Ein Release ab LLH-2214 b lässt sich also nie ungeprüft ausrollen, auch
   nicht über ein Deployment, das nur die Version trägt.
3. **Fehlt auch das** (Release vor LLH-2214 b) oder gibt es das Release nicht: abgelehnt. Ungeprüft
   rollt der Agent nichts aus.

Es müssen genau die drei Abbilder `hub`, `karten` und `relais` sein. Ist das Release nicht
abrufbar (Netz, Rate-Limit), lehnt der Agent ebenfalls ab.

### Prüfungen vor der ersten Änderung

Erst wenn alle bestanden sind, fasst der Agent `.env` und Container an.

- **Form:** `abbilder` ist ein Objekt mit `hub` und höchstens `karten` und `relais`. Jeder Wert
  ist genau das Abbild dieses Schlüssels aus dem eigenen Repo (`ghcr.io/<repo>`,
  `…-karten-service`, `…-push-relais`) mit `@sha256:` und 64 Hex-Zeichen. Ein fremder Name, ein
  Tag oder ein vertauschter Schlüssel ergibt `failure`.
- **Herkunft:** für jedes Abbild

  ```sh
  gh attestation verify oci://<abbild>@sha256:… --repo rubenvitt/lifeline-hub \
    --signer-workflow rubenvitt/lifeline-hub/.github/workflows/artefakte.yml \
    --source-ref refs/tags/v<version> --deny-self-hosted-runners
  ```

  Damit ist das Abbild an den Workflow `artefakte.yml`, an den Tag des Release und an die
  gehosteten Runner gebunden. Scheitert eine Prüfung, gibt es `failure` mit dem Namen des Abbilds
  und keine Änderung am Server. Kann das installierte `gh` keine Herkunft prüfen (kein
  `gh attestation` oder kein `--source-ref`), gibt es `error`, ebenfalls ohne Änderung.
- **Version:** `^[0-9]+\.[0-9]+\.[0-9]+(-…)?$`, wie in `deployment.yml`. Der Wert landet in `.env`.

### Ausrollen und Rücksprung

1. `.env` des Stacks und des Relais als `.env.vorher` sichern, `in_progress` melden.
2. **Push-Relais zuerst**, falls konfiguriert. Ein älteres Relais schickt neue Nachrichtenarten
   mit falschem Thema an Apple (`push-relais.md`). Ohne Relais-Abbild für die Version bleibt es
   stehen.
3. `LIFELINE_VERSION`, `LIFELINE_ABBILD` und `KARTEN_ABBILD` in die `.env`.
4. `docker compose pull` und `up -d --remove-orphans`, danach der optionale Nachlauf `NACHHER`.
5. **Gesund heißt dreierlei:** `HEALTH_URL` liefert `{"status":"ok","version":"<version>"}`, und
   der Hub- und der karten-service-Container laufen mit genau dem Abbild aus der `.env`
   (`docker inspect`). Das Relais muss mit seinem Abbild laufen und `RELAIS_STATUS_URL` muss
   antworten.
6. Scheitert etwas, spielt der Agent beide `.env` vollständig zurück, samt den alten Digests.
   Danach startet er neu und prüft die alte Version. Er meldet `failure`, wenn die alte Version
   gesund läuft, und `error`, wenn auch sie nicht gesund ist.

Ein `in_progress`, das der Agent vorfindet, stammt von einem abgebrochenen Lauf, denn der Lock
verhindert Doppelläufe. Er setzt es auf `failure`, statt es zu wiederholen.

## Einrichten

Voraussetzungen am Server: Docker mit Compose, `jq`, `curl`, `flock`, ein aktuelles `gh` mit
`gh attestation verify --source-ref`. `gh` meldet sich entweder selbst an oder nutzt ein
Fine-grained-Token aus `TOKEN_DATEI` (Datei mit Modus 600). Empfohlene Ausstattung des Tokens:
nur dieses Repo, „Deployments: Read and write“, „Contents“, „Attestations“ und „Metadata“ jeweils
„Read-only“, mit Ablaufdatum. Ist `TOKEN_DATEI` gesetzt, aber unlesbar oder leer, bricht
der Agent ab (Exit 78), statt auf den `gh`-Login auszuweichen. `--pruefen` nennt die Quelle.

1. **Compose-Dateien:** Die `image`-Zeilen müssen den Digest aus der `.env` vorziehen:

   ```yaml
   lifeline-hub:
     image: ${LIFELINE_ABBILD:-ghcr.io/rubenvitt/lifeline-hub:${LIFELINE_VERSION:?LIFELINE_VERSION fehlt}}
   karten-service:
     image: ${KARTEN_ABBILD:-ghcr.io/rubenvitt/lifeline-hub-karten-service:${LIFELINE_VERSION}}
   push-relais:   # eigener Stack, eigene .env
     image: ${RELAIS_ABBILD:-ghcr.io/rubenvitt/lifeline-hub-push-relais:${RELAIS_VERSION:?RELAIS_VERSION fehlt}}
   ```

   Ein nächtliches `docker compose pull` zieht dann denselben Digest und kein umgehängtes Tag.
2. `deploy-agent.sh` nach `~/lifeline-pull-agent/` kopieren, ausführbar machen.
3. `pull-agent.conf.beispiel` nach `~/.config/lifeline-pull-agent/pull-agent.conf` kopieren und
   ausfüllen. Die Datei wird nur gelesen, nicht ausgeführt. Ein unbekannter Schlüssel bricht ab.
4. `systemd/pull-agent.{service,timer}` nach `~/.config/systemd/user/` kopieren und Pfade
   anpassen. Danach `systemctl --user daemon-reload`, `systemctl --user enable --now
   pull-agent.timer` und `loginctl enable-linger <nutzer>`.
5. `deploy-agent.sh --pruefen` prüft Werkzeuge, `gh attestation`, Compose-Zeilen und den Zugriff auf
   die Deployments, ohne etwas zu ändern.

## Betrieb

- Stand: `deploy-agent.sh --status` zeigt die laufende Version, die Abbilder und die letzten drei
  Deployments.
- Log: `journalctl --user -u pull-agent`. Ein Ergebnis steht zusätzlich in den Status des
  Deployments auf GitHub und geht an `MELDER`, wenn einer gesetzt ist.
- Rücksprung: Workflow „Deployment“ von Hand (`workflow_dispatch`) mit dem älteren Tag. Für ein
  Release ab LLH-2214 b liest `deployment.yml` dessen `abbilder.json`, und der Agent prüft wie
  gewohnt. Ältere Releases lehnt der Agent ab. Dorthin geht es nur von Hand: Version in der
  `.env` setzen, `docker compose up -d`, mit dem Wissen, dass das Abbild ungeprüft ist.
- Pausieren: `systemctl --user stop pull-agent.timer`.
- Herkunft von Hand prüfen: der `gh attestation verify`-Befehl oben, mit dem Digest aus
  `--status` oder aus `abbilder.json` am Release.

## Grenzen

- Ein Release vor LLH-2214 b hat keine Attestation. Der Agent rollt es nicht aus (seit 07.12.2026,
  vorher per Tag ohne Prüfung).
- Wer im Repo Deployments anlegen darf, bestimmt, **welches** geprüfte Release läuft, auch ein
  älteres. Ein fremdes oder verändertes Abbild bringt er nicht durch.
- Der Agent prüft nur die eigenen Abbilder. Fremde Abbilder im Stack (z. B. Garage) pinnt die
  Compose-Datei des Servers selbst.
- Ob der Server den Stand dieses Repos fährt, zeigt nur der Server: Der Agent wird von Hand
  kopiert, nicht ausgerollt.
