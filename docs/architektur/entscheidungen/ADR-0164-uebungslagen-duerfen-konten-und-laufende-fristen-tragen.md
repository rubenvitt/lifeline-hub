---
id: ADR-0164
titel: Übungslagen dürfen Konten und laufende Fristen tragen, aber nach dem Import keinen Alarm
status: akzeptiert
datum: 2026-12-05
gilt_fuer:
  - crates/lifeline-fachmodule/src/demo/**
  - src/routes/demo_daten.rs
herleitung:
  - docs/superpowers/specs/2026-12-05-qg9dfis1-uebungslagen-erweitern-design.md
  - Zunder LLH-2316 (Entwurf, freigegeben 05.12.2026)
---

# ADR-0164: Übungslagen dürfen Konten und laufende Fristen tragen, aber nach dem Import keinen Alarm

## Regeln

- MUST NOT: Ein Import ohne die Wahl „Übungskonten“ legt ein Benutzerkonto oder eine weitere
  Mitgliedschaft im Demo-Einsatz an.
- MUST: Ein Import mit der Wahl „Übungskonten“ legt je Lage genau zwei Konten an („Übung Führung“,
  „Übung Mitarbeit“), beide mit der Demo-Marke, Mitglied im Demo-Einsatz und mit keinem Personal
  verknüpft.
- MUST NOT: Ein demo-markiertes Konto wird an eine gekoppelte Instanz verteilt.
- MUST NOT: Der erste Scheduler-Takt nach dem Import löst etwas aus, gleich welcher Stufe.
- MUST NOT: In den ersten 30 Minuten nach dem Import entsteht etwas der Stufe Alarm
  (`BenachrichtigungArt::stufe`).
- MUST: Fristen und Fälligkeiten der Lage setzt das Drehbuch relativ zum Import, nie aus
  Wechselzeiten oder Fristeinstellungen der Organisation.
- MUST NOT: Eine Lage legt einen maßgeblichen Pegel fest.
- MUST: Jeder Demo-Einsatz trägt die Einsatzart `uebung`.

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verlange 'fn scheduler_takt_nach_import_loest_nichts_aus' 'crates/lifeline-fachmodule/src/demo/import_tests.rs'
verlange 'fn keine_alarmstufe_in_den_ersten_30_minuten' 'crates/lifeline-fachmodule/src/demo/import_tests.rs'
verbiete 'crate::pegel' 'crates/lifeline-fachmodule/src/demo/**'
verlange 'fn uebungskonto_bleibt_am_hub' 'tests/instanz_stammdaten.rs'
verlange 'fn import_mit_uebungskonten_nennt_passwoerter_nur_in_der_antwort' 'tests/demo_daten.rs'
verbiete 'einmalpasswort' 'crates/lifeline-fachmodule/src/demo/**'
```

## Kontext

Die eingefrorene Spec `openspec/specs/demo-daten/spec.md` verbot Konten, weitere Mitgliedschaften,
Fristen in der Zukunft und jeden Alarm nach dem Import (LFH-690, D10). Damit blieben neun Module der
Einsatz-Rail in den Übungslagen leer, und Übungen zu zweit brauchten ein Konto von Hand. Diese ADR
löst die Szenarien „Kein Benutzerkonto“, „Einzige Mitgliedschaft“ und „Kein Alarm nach dem
Import“ sowie die Zukunftsregel ab; das Pegel-Verbot und die Einsatzart bleiben.

## Konsequenzen

Übungslagen zeigen Vorwarnung und Überfälligkeit wie im Betrieb, aber kein Alarm überfällt die
Übung beim Öffnen. Ein neuer Vorgang im Drehbuch muss die 30-Minuten-Regel halten; der Test dazu
steht in `src/demo/import_tests.rs`. Übungskonten sind Daten der Lage: Entfernen deaktiviert sie,
sie verlassen die Instanz nie.
