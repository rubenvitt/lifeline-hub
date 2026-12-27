---
id: ADR-0172
titel: Lesen ist je Modul ein Recht, die Org-Achse geht vor
status: akzeptiert
datum: 2026-12-08
gilt_fuer:
  - crates/lifeline-fachmodule/src/einsatz/recht.rs
  - crates/lifeline-fachmodule/src/einsatz/kontext.rs
  - crates/lifeline-fachmodule/src/einsatz/berechtigung.rs
  - src/routes/live.rs
  - crates/lifeline-fachmodule/src/instanz/spiegel/liefern.rs
  - crates/lifeline-fachmodule/src/instanz/spiegel/uebernehmen.rs
  - crates/lifeline-fachmodule/src/instanz/fuehrung/dienst.rs
  - frontend/src/einsatz/schreibrecht.ts
  - frontend/src/einsatz/gesperrteListen.ts
herleitung:
  - docs/superpowers/specs/2026-12-08-ssymsi7f-lesen-je-modul-design.md
  - Zunder LLH-2526 und LLH-2527 (Checkpoint mit Ruben am 08.12.2026)
---

# ADR-0172: Lesen ist je Modul ein Recht, die Org-Achse geht vor

## Regeln

- MUST: `module:<m>:read` ist das unterste Modulrecht (`read` ⊂ `record` ⊂ `write`,
  `Rechte::vervollstaendigt`). Mitgelieferte Rollen lesen alle Module; eine eigene Rolle bekommt
  das Lesen eines neuen Moduls nicht von selbst.
- MUST: `modul_freigabe` prüft Lesen als letzten Schritt über `ModulPerson.lesen`. Ein Leseweg
  mit Einsatzkontext reicht `ctx.modul_person()` durch; `ModulPerson::default()` steht nur dort,
  wo keine Person dahinter ist. Ohne Lesen ist das Modul gesperrt wie ein abgeschaltetes
  (Navigation, Zähler, Suche, Live, Akte).
- MUST: Admin und Führungskraft der Einsatz-Org lesen trotz eingeschränkter Rolle
  (`darf_fremdeinsatz_lesen`, `EinsatzKontext::liest_modul`).
- MUST NOT: Das Einsatztagebuch blendet keine Einträge aus nicht gelesenen Modulen aus.
- MUST: Ändern sich die Rechte einer Person im Einsatz, endet ihr Live-Strom
  (`LiveHub::melde_rechte_geaendert`), am Führer wie am Spiegel.
- MUST: Ein Gegenüber ohne die Fähigkeit `rollen_lesen` bekommt keine Mitgliedschaft, die nicht
  alle Module liest (Löschung statt Zeile), und die Führung wechselt nicht zu ihm, solange eine
  solche vergeben ist (`LESEN_GESPERRT`).
- SHOULD: Jedes Modul hat einen Eintrag in `LISTEN` (`gesperrteListen.ts`), damit sein
  Offline-Speicher nach dem Entzug verschwindet.

## Prüfung

```sh
verlange 'ModulLesen\(' crates/lifeline-fachmodule/src/einsatz/recht.rs
verlange 'pub fn modul_person\(' crates/lifeline-fachmodule/src/einsatz/kontext.rs
verlange 'fn liest_zu_wenig_fuer\(' crates/lifeline-fachmodule/src/instanz/spiegel/liefern.rs
verlange 'pub const LESEN_GESPERRT' crates/lifeline-fachmodule/src/instanz/fuehrung/dienst.rs
verlange 'fn rechte_geaendert\(' src/routes/live.rs
verlange 'export function liestModul\(' frontend/src/einsatz/schreibrecht.ts
```

## Kontext

Bis LLH-2526 las jedes Mitglied jedes Modul, das die Einsatzeinstellungen zeigten. Eine eigene
Rolle konnte Schreiben und Erfassen abwählen, Lesen nicht; Organisationen wollten etwa
Betroffene oder Personal vor Helfenden verbergen.

## Konsequenzen

Migration 0443 gibt bestehenden eigenen Rollen und Abzügen Lesen in allen Modulen; niemand
verliert durch das Update etwas. Benachrichtigungen werden nach dem Bezugsmodul gefiltert, ihr
Sprungziel aber nicht je Empfänger zugeschnitten. Ältere Gegenüber kennen die Fähigkeit nicht
(Muster von ADR-0088 und ADR-0170).
