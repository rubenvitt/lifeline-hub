---
id: ADR-0072
titel: Erfassen ohne Schreibrecht hat eigene Gate-Typen, die nur an einer Positivliste stehen
status: akzeptiert
datum: 2026-11-19
gilt_fuer:
  - crates/lifeline-fachmodule/src/einsatz/kontext.rs
  - crates/lifeline-fachmodule/src/einsatz/berechtigung.rs
  - tests/einsatz_kontext_guard.rs
herleitung:
  - docs/superpowers/specs/2026-11-19-yd9hmb6c-einsatzrolle-mitarbeit-design.md
---

# ADR-0072: Erfassen ohne Schreibrecht hat eigene Gate-Typen, die nur an einer Positivliste stehen

## Regeln

- MUST: `EinsatzErfassungszugriff` (Org-Floor, Erfassungsrecht, Modul, `fordere_aktiv`) und
  `EinsatzErfassungsfreigabe` (Org-Floor, Erfassungsrecht, Modul, `fordere_lesezugriff`) stehen
  nur an den Handlern der Positivliste im Design-Doc `herleitung`.
- MUST: Jeder andere schreibende Handler bleibt hinter `EinsatzSchreibzugriff` oder
  `EinsatzSchreibfreigabe`.
- MUST: Beide Typen stehen in `SANKTIONIERTE_GATES` (Regeln zu Gate-Typen: ADR-0005).
- MUST NOT: `EinsatzRolle::darf_schreiben` wird für Mitarbeit nicht wahr.

## Prüfung

```sh
verlange 'EinsatzErfassungszugriff' tests/einsatz_kontext_guard.rs
verlange 'EinsatzErfassungsfreigabe' tests/einsatz_kontext_guard.rs
verlange 'FromRequestParts<AppState> for EinsatzErfassungszugriff<M>' crates/lifeline-fachmodule/src/einsatz/kontext.rs
verlange 'FromRequestParts<AppState> for EinsatzErfassungsfreigabe<M>' crates/lifeline-fachmodule/src/einsatz/kontext.rs
verlange 'pub fn fordere_erfassungsrecht' crates/lifeline-fachmodule/src/einsatz/berechtigung.rs
```

## Kontext

Die Einsatzrolle Mitarbeit darf erfassen, aber nichts ändern. Das Schreibrecht
(`fordere_schreibrecht`) wäre zu weit, ein Prüfen im Handlerrumpf widerspräche ADR-0005.

## Konsequenzen

Das Erfassen bekommt eine Prüfung über die Signatur, spiegelbildlich zu den Schreib-Typen. Wer
einen Handler zur Positivliste hinzufügt, ändert das Design-Doc und damit eine bewusste
Entscheidung statt einer Nebenbei-Lockerung.

## Nachtrag

08.12.2026, LLH-2282: Erfassen und Schreiben sind Rechte der Mitgliedschaft
([ADR-0170](ADR-0170-einsatz-gates-pruefen-einzelrechte-der-mitgliedschaft.md)). Das
Erfassungsrecht ist `module:<m>:record`, das Schreibrecht `module:<m>:write`;
`EinsatzRolle::darf_schreiben` gibt es nicht mehr. Die MUST-NOT-Regel liest sich als: Die
mitgelieferte Mitarbeit trägt kein `write` (`recht::mitgeliefert`). Die Positivliste bleibt.
