---
id: ADR-0133
titel: Server-Dateien und eigene Abbilder eines Release tragen einen Herkunftsnachweis
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - .github/workflows/artefakte.yml
  - .github/workflows/deployment.yml
  - .github/workflows/desktop.yml
  - .github/workflows/android.yml
  - scripts/release/assets-ablegen.sh
  - scripts/ci-stufen.test.sh
  - docs/betrieb/packaging.md
herleitung:
  - Zunder LLH-2214 (Entwurf „Abbilder per Digest ausrollen, veröffentlichte Artefakte nie ersetzen, Herkunft per Attestation“, freigegeben von Ruben am 02.12.2026)
---

# ADR-0133: Server-Dateien und eigene Abbilder eines Release tragen einen Herkunftsnachweis

## Regeln

- MUST: Jede Datei, die der Job `veroeffentlichen` in `artefakte.yml` ans Release hängt, außer
  den `*.sha256`, bekommt im selben Job vor dem Hochladen eine Attestation über
  `actions/attest-build-provenance`.
- MUST: Jedes eigene Abbild (Jobs `docker`, `docker-karten`, `docker-relais`) bekommt eine
  Attestation über genau den Index-Digest, den `docker/build-push-action` ausgibt
  (`subject-digest`), mit `push-to-registry: true`.
- MUST: `id-token: write` und `attestations: write` stehen nur an Jobs, die attestieren, nie im
  Kopf eines Workflows.
- MUST: Die Action ist per vollem Commit-SHA mit Versionskommentar gepinnt.
- MUST NOT: Kein eigener Signierschlüssel für die Herkunft (kein minisign, nicht der
  Updater-Schlüssel der Desktop-App).
- MUST: Assets eines Versions-Release legt nur `scripts/release/assets-ablegen.sh` ab: am
  Entwurf ersetzt es, am veröffentlichten Release ergänzt es nur Fehlendes (Vergleich über den
  `digest` der Release-API); fehlende und abweichende zugleich sind rot. Einzige Ersetzung dort:
  `latest.json`, wenn das neue jede Plattform des alten gleich enthält. Namen nur aus
  `A-Z a-z 0-9 . _ + -`. `veroeffentlichen` prüft mit `--nur-pruefen` vor der Attestation.
  `--clobber` nur an Kanal-Releases, mit `# kanal-asset: ersetzt gewollt` in derselben Zeile.
- MUST NOT: Ein Docker-Job pusht keine Version, deren Release schon veröffentlicht ist.
- MUST: Das Deployment nennt die Abbilder per Digest als Objekt `payload.abbilder` (`hub`,
  `karten`, `relais`); der Job `abbilder` hängt sie als `abbilder.json` ans Release. Ungültige
  Abbilder brechen vor dem Anlegen ab; ein Release ohne `abbilder.json` meldet nur `version`.
- SHOULD: GitHubs „Immutable Releases“ kommen als Ausbaustufe, sobald jeder Upload eines Release
  vor dessen Freigabe liegt (heute laden Desktop-Vorabkanal, Android und iOS danach, ADR-0019).
- Prüfanleitung: `docs/betrieb/packaging.md`, „Herkunft prüfen“; Wächter:
  `scripts/ci-stufen.test.sh`, Abschnitt „Herkunftsnachweis“.

## Prüfung

```sh
verlange 'uses: actions/attest-build-provenance@[0-9a-f]{40} # v[0-9]' '.github/workflows/artefakte.yml'
verlange '^ +!versand/\*\.sha256$' '.github/workflows/artefakte.yml'
verlange 'subject-digest: \$\{\{ steps\.abbild\.outputs\.digest \}\}' '.github/workflows/artefakte.yml'
verlange 'push-to-registry: true' '.github/workflows/artefakte.yml'
verbiete 'actions/attest-build-provenance@v' '.github/workflows/*.yml'
verlange 'Herkunftsnachweis \(LLH-2214, ADR-0133\)' 'scripts/ci-stufen.test.sh'
verlange 'gh attestation verify' 'docs/betrieb/packaging.md'
verlange 'assets-ablegen\.sh --streng "\$TAG" versand/\*' '.github/workflows/artefakte.yml'
verlange 'assets-ablegen\.sh --streng --nur-pruefen "\$TAG" versand/\*' '.github/workflows/artefakte.yml'
verlange '--argjson abbilder' '.github/workflows/deployment.yml'
verlange 'ein veröffentlichtes Release ändert sich nicht' 'scripts/ci-stufen.test.sh'
```

## Kontext

Server-Binaries (Hub, karten-service, push-relais) lagen nur mit `.sha256` am Release. Wer ein
Token mit `contents: write` erlangt, ersetzt Datei und Prüfsumme zusammen, und niemand merkt es
(CI-09); bei den Abbildern war unprüfbar, ob ein Server das gebaute Abbild zieht (CI-08). Das Repo
ist öffentlich, Attestationen über Sigstore gibt es damit auf jedem Plan, ohne Schlüssel, den
jemand verwalten müsste. Ein Nachweis hilft nur, wenn veröffentlichte Dateien und Tags danach
nicht mehr wechseln und der Server genau den attestierten Digest zieht.

## Konsequenzen

`gh attestation verify` belegt für jede Server-Datei und jedes Abbild, dass `artefakte.yml` dieses
Repos es am genannten Tag gebaut hat. Wer prüft, braucht `gh` und Netz. Die Signatur steht im
öffentlichen Transparenzlog von Sigstore. Ein Nachbau per Handstart von einem Branch statt vom
Tag trägt eine andere `--source-ref` und besteht die Prüfung mit dem Tag nicht. Die Freigabeliste
der Actions muss `actions/attest-build-provenance` und `actions/attest` zulassen, sonst startet
`artefakte.yml` nicht.
