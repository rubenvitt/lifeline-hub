---
id: ADR-0189
titel: Archivieren schwärzt erst nach der Karenz
status: akzeptiert
datum: 2026-12-20
gilt_fuer:
  - crates/lifeline-fachmodule/src/einsatz/archiv.rs
  - crates/lifeline-fachmodule/src/einsatz/archiv/karenz.rs
  - crates/lifeline-fachmodule/src/einsatz/archiv/loeschersuchen.rs
  - crates/lifeline-fachmodule/src/einsatz/repo.rs
  - crates/lifeline-fachmodule/src/einsatz/purge_scheduler.rs
  - crates/lifeline-fachmodule/src/aufbewahrung/antrag.rs
herleitung:
  - docs/superpowers/specs/2026-12-20-zskrbrey-archiv-karenz-design.md
  - Zunder LLH-2635 (Entwurf freigegeben 20.12.2026, Projektdatei LLH-2635/entwurf.md)
---

# ADR-0189: Archivieren schwärzt erst nach der Karenz

## Regeln

- MUST: Phase N legt die Blöcke ab und merkt den Einsatz nur zur Löschung vor
  (`vormerken_nach_archiv_tx`); geschwärzt wird er wie jeder vorgemerkte Einsatz in Phase B nach
  `KARENZ_TAGE`.
- MUST: Wiederherstellen in der Karenz löscht alle Blöcke und setzt `nachbereitung_bis` auf NULL,
  sonst archivierte der nächste Lauf den Einsatz an dieselben Schlüssel neu.
- MUST: Ein Löschersuchen für eine Person in der Karenz vollzieht der Server im Purge-Lauf aus dem
  Klartext und baut die Blöcke neu (`archiv/karenz.rs`); ohne geprüften Schlüssel löscht er das
  Archiv, statt die Person darin zu lassen.
- MUST NOT: Phase B schwärzt keinen archivierten Einsatz mit offenem Löschersuchen
  (`ARCHIV_WARTET_AUF_ANTRAG`); der Befehl `archiv loeschersuchen` fasst nur geschwärzte an.
- MUST: Die Admins der Org bekommen `einsatz_archiviert`; erledigt ist er mit dem ersten
  Download, dem Wiederherstellen oder der Schwärzung.

## Prüfung

```sh
verbiete 'schwaerze_nach_archiv_tx' 'src/**/*.rs'
verlange 'vormerken_nach_archiv_tx' 'crates/lifeline-fachmodule/src/einsatz/archiv.rs'
verlange 'ARCHIV_WARTET_AUF_ANTRAG' 'crates/lifeline-fachmodule/src/einsatz/repo.rs'
verlange 'karenz::faellige_einsaetze' 'crates/lifeline-fachmodule/src/einsatz/purge_scheduler.rs'
```

## Kontext

Bisher schwärzte der Server einen Einsatz in derselben Transaktion, in der er ihn archivierte
(LLH-1494). Die Schlüsselprobe belegt nur, dass der private Schlüssel am Tag des Eintragens da
war; fehlt er später oder ist ein Block defekt, war der Einsatz sofort verloren. Für die Beta 1
sollte Archivieren nutzbar sein, ohne dass ein Fehler beim Schlüssel zu Datenverlust führt.

## Konsequenzen

Der Klartext liegt nach der Nachbereitung noch 30 Tage gesperrt an der Installation; wer eine
Höchstfrist einhalten muss, rechnet die Karenz mit, wie bei jedem anderen vorgemerkten Einsatz.
Das Archiv lässt sich in dieser Zeit prüfen und der Einsatz wiederherstellen. Ein
Person-Löschersuchen braucht in der Karenz keinen privaten Schlüssel, danach weiter den Befehl.
