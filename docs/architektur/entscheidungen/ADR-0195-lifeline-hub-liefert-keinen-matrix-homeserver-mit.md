---
id: ADR-0195
titel: Lifeline Hub liefert keinen Matrix-Homeserver mit, der Matrix-Ausgang nutzt einen vorhandenen
status: akzeptiert
datum: 2026-12-24
gilt_fuer:
  - Dockerfile
  - compose.yml
  - .github/workflows/artefakte.yml
  - docs/betrieb/matrix-homeserver.md
  - docs/betrieb/matrix-probe/compose.yml
herleitung:
  - docs/konzepte/2026-12-23-eigener-matrix-homeserver.md
  - https://zunder.rubeen.dev/#/aufgabe/atn1zhc5thlcprumwpvpljdp
---

# ADR-0195: Lifeline Hub liefert keinen Matrix-Homeserver mit, der Matrix-Ausgang nutzt einen vorhandenen

Ergänzt ADR-0107 (Matrix ist ein Kanal des Ausgangskorbs).

## Regeln

- MUST NOT: Abbild, Server-Binary, Release-Artefakte und das Entwicklungs-Compose (`compose.yml`)
  enthalten oder starten keinen Matrix-Homeserver (Synapse, Tuwunel, conduwuit, Conduit, Continuwuity, Dendrite).
- MUST NOT: Das Projekt betreibt keinen Homeserver für Organisationen; keine Doku nennt einen
  Projektserver als Ziel des Matrix-Ausgangs.
- MUST: Der Matrix-Ausgang spricht nur einen Homeserver an, den die Organisation selbst einträgt
  (Client-API-URL und Access-Token, ADR-0107); der Hub legt dort keine Konten und keine Räume an.
- MUST: `docs/betrieb/matrix-homeserver.md` beschreibt, was der Hub von einem Homeserver braucht
  und welche Wege eine Organisation ohne eigenen Server hat, und verweist auf die Anleitungen der
  Homeserver, statt deren Einrichtung nachzuschreiben.
- MAY: Eine Vorlage zum Ausprobieren neben dem Hub liegt nur unter `docs/betrieb/matrix-probe/`.
  Sie läuft ohne Föderation, kein Abbild, Release oder Code des Hubs hängt von ihr ab, und ihre
  Updates liegen bei der Organisation, die sie startet.

## Prüfung

```sh
verbiete '[Ss]ynapse|[Tt]uwunel|[Cc]onduwuit|[Cc]onduit|[Cc]ontinuwuity|[Dd]endrite' Dockerfile compose.yml .github/workflows/artefakte.yml
verlange 'ADR-0195' docs/betrieb/matrix-homeserver.md
verlange "TUWUNEL_ALLOW_FEDERATION: 'false'" docs/betrieb/matrix-probe/compose.yml
```

## Kontext

Der Matrix-Ausgang (LLH-2094) setzt einen vorhandenen Homeserver voraus; viele Gliederungen
haben keinen. Ein mitgelieferter Server wäre ein zweiter Dienst neben dem einen Serverprozess,
mit eigener Update- und Sicherheitspflicht. Am ELW ohne Netz erreicht er keine Externe Stelle,
für die eigenen Kräfte gibt es den Chat, und Behörden-Netze entscheiden selbst, mit wem sie
föderieren.

## Konsequenzen

Der Hub bleibt ein Prozess, das Projekt wird kein Anbieter eines Kommunikationsdienstes.
Organisationen ohne Matrix-Server nutzen einen fremden (Landesverband, Kommune) oder stellen
selbst einen daneben; ohne einen davon bleiben ihnen Mail und das Lagebild für Externe. Wer den
Versand erst sehen will, startet die Probe-Vorlage auf dem Server des Hubs; für den Einsatz
taugt sie ohne Föderation und Sicherung nicht.
