---
id: ADR-0114
titel: Der LAN-Schalter der Fremdebenen gilt je Instanz und wird nie verteilt
status: akzeptiert
datum: 2026-11-25
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/stammdaten/art.rs
  - crates/lifeline-fachmodule/src/org/einstellungen.rs
  - src/routes/org_einstellungen.rs
  - migrations/0396_org_einstellungen_schutz_lokal.sql
herleitung:
  - docs/superpowers/specs/2026-11-25-tp87hv3e-fremdebenen-lan-elw-design.md
---

# ADR-0114: Der LAN-Schalter der Fremdebenen gilt je Instanz und wird nie verteilt

## Regeln

- MUST: `fremdebenen_lan_erlaubt` steht in `ORG_EINSTELLUNGEN_LOKAL` und nie in den verteilten
  Spalten der Art `OrgEinstellungen` (`src/instanz/stammdaten/art.rs`).
- MUST: Jede Spalte von `org_einstellungen` ist entweder verteilt oder lokal; der Schutz-Trigger
  `org_einstellungen_schutz_u` vergleicht genau die verteilten.
- MUST: Den Schalter schreibt nur `PUT /api/org-settings/foreign-layers/lan`
  (`org::einstellungen::save_fremdebenen_lan`), auch auf einer Instanz, deren übrige
  Org-Einstellungen ein Hub liefert; jeder Wechsel steht in der Admin-Spur.
- MUST NOT: Der allgemeine PUT der Org-Einstellungen schreibt den Schalter.

## Prüfung

```sh
verlange '"fremdebenen_lan_erlaubt",' crates/lifeline-fachmodule/src/instanz/stammdaten/art.rs
verlange 'fn save_fremdebenen_lan' crates/lifeline-fachmodule/src/org/einstellungen.rs
verlange 'FremdebenenLanErlaubt' src/routes/org_einstellungen.rs
verlange 'OLD\.zeitzone IS NOT NEW\.zeitzone' migrations/0396_org_einstellungen_schutz_lokal.sql
```

## Kontext

Eine URL-Ebene ruft immer die führende Seite ab, am gekoppelten ELW also dessen Einsatz-LAN.
Dieses Netz ist ein anderes als das des Hubs. Der Schalter aus ADR-0102 lag in
`org_einstellungen`, deren Zeile am ELW vom Hub kommt und komplett schreibgeschützt war; der ELW
konnte so keinen GIS- oder Drohnen-Server im LAN anbinden.

## Konsequenzen

Ein Hub-Admin öffnet mit seinem Schalter nur das Hub-Netz, nie das eines ELW. Am ELW bleibt der
Block „Fremdebenen“ bedienbar, alle verteilten Einstellungen bleiben gesperrt. Eine neue Spalte
an `org_einstellungen` muss eingeordnet werden, sonst schlägt
`jede_spalte_der_org_einstellungen_ist_verteilt_oder_lokal` an.
