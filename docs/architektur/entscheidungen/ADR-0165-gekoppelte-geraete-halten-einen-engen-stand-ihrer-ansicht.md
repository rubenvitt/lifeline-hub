---
id: ADR-0165
titel: Gekoppelte Geräte halten einen engen Stand ihrer Ansicht, höchstens bis zum Ende der Kopplung
status: akzeptiert
datum: 2026-12-06
gilt_fuer:
  - frontend/src/offline/**
  - frontend/src/api/queryKeys.ts
  - frontend/src/auth/AuthContext.tsx
herleitung:
  - docs/superpowers/specs/2026-12-05-gg5dcb69-ohne-netz-luecken-design.md
  - docs/superpowers/plans/2026-12-06-czuobdwz-geraete-ohne-netz.md
  - Zunder LLH-2315 (Entwurf, freigegeben), LLH-2493 (Abstimmung 06.12.2026)
---

# ADR-0165: Gekoppelte Geräte halten einen engen Stand ihrer Ansicht, höchstens bis zum Ende der Kopplung

## Regeln

- MUST: Ein gekoppeltes Gerät schreibt nur Keys, die `GERAET_OFFLINE[ansicht]` in
  `frontend/src/api/queryKeys.ts` nennt, im Einsatz der Kopplung, ein Stellendetail nur für die
  eigene Stelle, gekürzt wie bei einer Person.
- MUST NOT: Das Detail einer Person (`einsatz-person`) liegt auf der Platte eines Geräts.
- MUST: Ein Gerät stellt seinen Stand nur her, solange 24 h ab der letzten Serverbestätigung
  UND `laeuft_ab_at` der Kopplung (verglichen mit der Serveruhr) nicht überschritten sind.
- MUST: Widerruf über den Strom, eine 401 und „Kopplung beendet“ löschen den Stand auf der
  Platte; der Schwärzungswächter gilt wie bei einer Person.
- MUST NOT: Eine Ansicht mit leerer Liste (`lagemonitor`, `helfer`) hält einen Stand oder einen
  Kopf; ein vorhandener Stand wird beim Start geräumt.
- MUST: Ohne Server gilt ein Stand auf der Platte nur dann als Gerät, wenn sein Kopf selbst die
  Kopplung trägt (`benutzer.geraet`).

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verlange '^export const GERAET_OFFLINE' 'frontend/src/api/queryKeys.ts'
verlange '^  lagemonitor: \[\],$' 'frontend/src/api/queryKeys.ts'
verlange 'laeuft_ab_at' 'frontend/src/offline/lagebildStart.ts'
verlange 'lagebildGeraetBinden' 'frontend/src/offline/lagebildSitzung.ts'
verlange "istGeraetOfflineKey\\(uhs, \\['einsatz-person', 5, 9\\]\\)\\)\\.toBe\\(false\\)" \
  'frontend/src/api/geraetOffline.guard.test.ts'
```

## Kontext

LFH-892 D8 ließ Geräte nichts auf der Platte halten, weil ein verlorenes, ausgeschaltetes Tablet
sich nicht leeren lässt. Ein UHS-Tablet, das beim Neustart ohne Netz leer bleibt, ist im Einsatz
aber wertlos: Aufnahme und Patientenliste fehlen genau dann, wenn das Netz weg ist. Diese ADR
ersetzt D8 durch einen Stand, der enger ist als der einer Person und mit der Kopplung endet.

## Konsequenzen

Ein Gerät startet ohne Netz in seine Ansicht mit dem letzten Stand der Liste, ohne Personendetail.
Der Verlust eines Geräts legt bis zu 24 h die Patientenliste seiner UHS offen; deshalb ist die
Bildschirmsperre am UHS-Tablet Pflicht (`docs/betrieb/endgeraete.md`). Eine neue Ansicht braucht
eine bewusste Zeile in `GERAET_OFFLINE` und im Guard `api/geraetOffline.guard.test.ts`.
