# Lageline

[![Gate](https://github.com/rubenvitt/lifeline-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/rubenvitt/lifeline-hub/actions/workflows/ci.yml)

Führungsunterstützung für Einsatzlagen im Bevölkerungsschutz: Einsatztagebuch, Lagekarte,
Kräfteübersicht, Betroffenen- und Schadenserfassung, Meldungen und Aufträge in einer
Anwendung, die weiterarbeitet, wenn das Netz ausfällt, und der Führungslogik folgt, nach der
Einsatzleitung und Stab ohnehin arbeiten.

Lageline hieß bis Januar 2027 „Lifeline Hub“. Repository, Programm (`lifeline-hub`) und
Einstellungen (`LIFELINE_*`) tragen den früheren Namen weiter, damit bestehende Installationen
unverändert laufen.

> **Stand: Beta.** Seit Dezember 2026 gibt es Beta-Releases (`1.0.0-beta.N`) für bekannte,
> eingewiesene Tester ([Beta-Einweisung](docs/betrieb/beta-einweisung.md)). Bis zum stabilen
> Release können sich Schnittstellen, Datenmodell und Bedienung noch ändern, Migrationspfade
> zwischen Ständen sind nicht zugesichert.
> Wer das produktiv in einer echten Lage einsetzt, tut das auf eigenes Risiko.

## Lizenz

Was mit dem Quelltext und den daraus gebauten Programmen erlaubt ist, steht allein in
[LICENSE](LICENSE). Bitte vor dem ersten Betrieb lesen. Der Server zeigt denselben Text beim ersten
Start und mit `lifeline-hub lizenz`; der erste Start läuft erst, wenn die Lizenz angenommen ist.

Beiträge von außen werden derzeit nicht angenommen. Fehlerberichte sind willkommen.

## Warum überhaupt

Einsatzführung findet an Orten statt, an denen Netz nicht vorausgesetzt werden darf, unter
Zeitdruck und mit Daten über Menschen. Daraus folgt, worauf es ankommt:

- **Arbeitet weiter, wenn das Netz ausfällt.** Der Server kann vor Ort laufen und braucht für
  die Arbeit im lokalen Netz kein Internet; Kartenkacheln, Schriften und Zeichen bringt er mit.
  Reißt die Verbindung eines Geräts ab, bleibt die Lage mit dem Stand der letzten Verbindung
  lesbar. Neue Einträge werden vorgemerkt und gehen von selbst hinaus, sobald wieder Netz da
  ist ([Ohne Netz arbeiten](docs/anwender/kapitel/ohne-netz.md)).
- **Folgt der Führungslogik.** Das Einsatztagebuch lässt sich nicht ändern, nur berichtigen:
  Die Berichtigung steht als eigener Eintrag neben dem alten. Stärken stehen als F/UF/M//Ges,
  Betroffene mit ihrer Sichtungskategorie, und Funkplan und Fernmeldeskizze nennen ihre
  Lücken. Fehlt ein Wert, steht „—“, nie 0.
- **Bedienbar unter Stress.** Trefflächen, Dichte und Farbrollen folgen einer ausformulierten
  Bedienleitlinie statt dem Zufall: drei Dichtestufen bis zum Handschuhbetrieb, Nachtbetrieb als
  Vorgabe, Farbe als Signal und nie als Dekoration.
- **Datenschutz eingebaut.** Rechte hängen an der Rolle im einzelnen Einsatz. Nach Ablauf der
  Aufbewahrungsfrist schwärzt der Server die Personendaten, das Einsatztagebuch bleibt im
  Wortlaut. Gekoppelte Geräte wie das Tablet einer Unfallhilfsstelle arbeiten ohne persönliches
  Konto, der Lagemonitor auf dem Großbild zeigt keine Namen.
- **Einfach zu betreiben.** Als Container auf dem eigenen Server oder direkt als Programm auf
  einem Rechner vor Ort. Oberfläche, SQLite und OpenSSL sind eingebaut, daneben laufen weder
  Datenbank noch Webserver (siehe [Starten](#starten)).

## Bauen

Voraussetzungen: Rust (stable), Node.js und pnpm über [mise](https://mise.jdx.dev), Perl und
ein C-Compiler (für das statisch eingebackene OpenSSL), `nasm` (für die TLS-Krypto).

```bash
./scripts/build-release.sh
```

Ergebnis ist `target/release/lifeline-hub` samt Software-Stückliste. Ein direkter
`cargo build --release` reicht **nicht**: das Skript baut zuvor das Frontend und erzwingt,
dass es auch wirklich neu eingebettet wird.

Für eine andere Zielplattform:

```bash
./scripts/build-release.sh --target x86_64-pc-windows-gnu
```

## Starten

Zwei Wege, dieselbe Anwendung. **Als Container:** Zu jedem Vorabstand gibt es ein Abbild für
amd64 und arm64, getaggt mit der Version ohne `v` (etwa `1.0.0-alpha.99`). Datenbank und
Offline-Karten liegen im Volume `/data`.

```bash
docker run -d -p 8080:8080 -v lifeline-daten:/data -e LIFELINE_LIZENZ_AKZEPTIERT=true \
  ghcr.io/rubenvitt/lifeline-hub:<version>
```

**Direkt:** Das Ergebnis von „Bauen“ ist eine einzelne ausführbare Datei. Backend, eingebettete
Oberfläche, SQLite und OpenSSL stecken darin; auf dem Zielrechner wird weder Node.js noch ein
Webserver noch eine Datenbank installiert. Datei kopieren, starten:

```bash
./target/release/lifeline-hub --db-path lifeline.db --bind 0.0.0.0:8080 --lizenz-akzeptiert
```

Beim ersten Start entstehen Datenbank und Administrationskonto; der Lizenztext und das
erzeugte Passwort stehen in der Ausgabe. Ohne die Annahme der Lizenz (`--lizenz-akzeptiert`,
im Container `LIFELINE_LIZENZ_AKZEPTIERT=true`) bricht der erste Start ab. Alles Weitere — TLS, Anmeldeverfahren, Offline-Karten, Sicherung — steht in
[docs/betrieb/packaging.md](docs/betrieb/packaging.md).
Wer an der Beta teilnimmt, arbeitet vorher die
[Beta-Einweisung](docs/betrieb/beta-einweisung.md) ab.

**Herkunft prüfen:** Jede Server-Datei am Release und jedes Abbild trägt einen
Herkunftsnachweis (Attestation), der sie an den Bau in diesem Repository und an den Tag bindet.
Geprüft wird mit der [GitHub-CLI](https://cli.github.com), ein Abbild über seinen Digest
(`oci://ghcr.io/rubenvitt/lifeline-hub@sha256:…`):

```bash
gh attestation verify lifeline-hub-<version>-x86_64-unknown-linux-gnu --repo rubenvitt/lifeline-hub \
  --signer-workflow rubenvitt/lifeline-hub/.github/workflows/artefakte.yml --source-ref refs/tags/v<version>
```

Was der Nachweis abdeckt und wie man den Digest eines Abbilds findet:
[packaging.md, „Herkunft prüfen“](docs/betrieb/packaging.md#herkunft-prüfen-llh-2214).

Für die Menschen, die die App im Einsatz bedienen, gibt es die Anwenderdokumentation in
[docs/anwender/](docs/anwender/README.md); dieselben Kapitel zeigt die App unter „Hilfe“.

## Entwickeln

```bash
./scripts/check-all.sh
```

Das ist die **eine** Durchsetzungsinstanz: Formatierung, Lint, Typ-Drift zwischen Backend und
Frontend, Rust-Suite, Frontend-Suite, Abhängigkeits-Advisories und die Playwright-Suite. Dieselbe
Datei fährt auch die CI — was hier grün ist, ist dort grün. Im PR prüft die CI nur leicht; vor dem
PR läuft lokal `./scripts/check-all.sh --geaendert --ohne-e2e`, die vollen Suiten laufen auf
`alpha` (oder im PR mit Label `voll`). Ein
roter Schritt hält die übrigen nicht auf; am Ende steht der Gesamtstatus je Schritt
(`--abbrechen` bricht stattdessen beim ersten roten Schritt ab).

Für die tägliche Arbeit laufen Backend und Frontend getrennt, damit Änderungen am Frontend
ohne Neubau des Binaries sichtbar werden:

```bash
cargo run --features dev-seeds
mise exec -- pnpm -C frontend dev
```

Die Konventionen des Projekts — UI-Form, Bedienleitlinie, Fehlercodes, Query-Keys,
Typ-Codegen — stehen in [AGENTS.md](AGENTS.md) und den dort verzeichneten Bereichsdateien. Commits folgen
[Conventional Commits](https://www.conventionalcommits.org/); daraus ermittelt
semantic-release die Version.
