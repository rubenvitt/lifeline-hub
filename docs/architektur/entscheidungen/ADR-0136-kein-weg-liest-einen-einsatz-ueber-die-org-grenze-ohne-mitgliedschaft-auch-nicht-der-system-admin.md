---
id: ADR-0136
titel: Kein Weg liest einen Einsatz über die Org-Grenze ohne Mitgliedschaft, auch nicht der System-Admin
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - crates/lifeline-fachmodule/src/auth/mod.rs
  - crates/lifeline-fachmodule/src/einsatz/berechtigung.rs
  - crates/lifeline-fachmodule/src/einsatz/repo.rs
  - crates/lifeline-fachmodule/src/live/org.rs
herleitung:
  - docs/superpowers/specs/2026-12-02-d12fcc91-fremdeinsatz-org-grenze-design.md
  - LLH-2353 (Entwurf mit Ruben am 02.12.2026 abgestimmt)
---

# ADR-0136: Kein Weg liest einen Einsatz über die Org-Grenze ohne Mitgliedschaft, auch nicht der System-Admin

## Regeln

- MUST: Ohne Mitgliedschaft liest der System-Admin wie die Führungskraft nur Einsätze der eigenen
  Org: `Benutzer::fremdeinsatz_lesezugriff` liefert für ihn `EigeneOrg(org_id)`. Eine Reichweite
  über alle Orgs gibt es nicht, auch nicht für den Betreiber (LLH-2222, ADR-0135).
- MUST: Die Freifahrt des System-Admins an Modulsperren (`einsatz::berechtigung::modul_freigabe`)
  gilt nur bei `benutzer.org_id == einsatz_org_id`, wie an den Schreibwegen (LFH-1066,
  `src/AGENTS.md`, „Admin-Schreibwege am Einsatz“).
- MUST: Live-Meldungen über Einsätze (`OrgEmpfaenger::Einsatzleser`) erreichen ohne Mitgliedschaft
  nur Leser der Einsatz-Org; die System-Rolle allein öffnet keine fremde Org.
- MUST NOT: Ein fremder Einsatz antwortet dem System-Admin nicht anders als der fremden
  Führungskraft (Org-Floor, `KeinLesezugriff(KeinMitglied)`).

## Prüfung

```sh
verbiete 'Serverweit' 'crates/lifeline-fachmodule/src/auth/mod.rs' 'crates/lifeline-fachmodule/src/einsatz/repo.rs'
verbiete 'self\.ist_admin$' 'crates/lifeline-fachmodule/src/live/org.rs'
verbiete 'if benutzer\.ist_admin\(\) \{' 'crates/lifeline-fachmodule/src/einsatz/berechtigung.rs'
```

## Kontext

Die System-Rolle `admin` gilt für die Instanz, vergeben wird sie in der Benutzerverwaltung einer
Org (LLH-2223, ADR-0134). Bis LLH-2353 las jeder Admin über `FremdeinsatzLesezugriff::Serverweit`
Liste, Kopf und Module der Einsätze aller Orgs, umging deren Modulsperren und bekam die
Live-Meldung `einsatzliste` jeder Org. Die Schreibwege schnitten schon auf die eigene Org
(LFH-753, LFH-1066). Produktiv trägt eine Instanz heute nur eine Org; die Lücke war latent.

## Konsequenzen

An einer Ein-Org-Instanz ändert sich nichts. An einer Mehr-Org-Instanz sieht der Admin einer Org
die Einsätze anderer Orgs nur noch als Mitglied, und eine org-fremde Mitgliedschaft entsteht nicht
(`tests/cross_org.rs`). Wer einen org-übergreifenden Lesezugriff braucht (etwa eine Leitstelle für
mehrere Orgs), braucht eine neue ADR mit eigenem Weg statt der System-Rolle.
