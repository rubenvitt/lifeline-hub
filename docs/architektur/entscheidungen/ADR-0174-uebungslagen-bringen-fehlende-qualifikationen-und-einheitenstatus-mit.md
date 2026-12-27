---
id: ADR-0174
titel: Übungslagen bringen fehlende Qualifikationen und Einheitenstatus mit und nehmen sie beim Entfernen wieder
status: akzeptiert
datum: 2026-12-09
gilt_fuer:
  - crates/lifeline-fachmodule/src/demo/**
  - migrations/0447_demo_herkunft_katalog.sql
herleitung:
  - Zunder LLH-2533 (Rückfrage „Katalogweg“, Variante A, entschieden 09.12.2026)
  - Zunder LLH-2300 (Konzept Rettungshundeteams, freigegeben 08.12.2026)
---

# ADR-0174: Übungslagen bringen fehlende Qualifikationen und Einheitenstatus mit und nehmen sie beim Entfernen wieder

## Regeln

- MUST: Eine Lage nennt jede Qualifikation und jeden Einheitenstatus, den sie mitbringt,
  ausdrücklich (`Szenario::qualifikationen`, `Szenario::einheitenstatus`); nur diese legt der
  Import an, wenn ein aktiver Eintrag gleichen Namens fehlt.
- MUST: Ein angelegter Eintrag trägt die Demo-Marke; ein vorhandener aktiver gleichen Namens wird
  unverändert mitbenutzt, ohne Marke.
- MUST: Ein deaktivierter Eintrag gleichen Namens bricht den Import mit 422 ab, bevor geschrieben
  wird.
- MUST: Das Entfernen löscht einen markierten Eintrag nur, wenn ihn weder ein Fremdschlüssel noch
  ein Qualifikationssoll (JSON ohne Fremdschlüssel) mehr nennt; sonst bleibt er, die Marke fällt.
- MUST NOT: Eine Lage bringt Einheitstypen oder Personalstatus mit; fehlen sie, bleibt es bei 422.
- MUST: Ein mitgebrachter Einheitenstatus hat keinen FMS-Anker.

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verlange 'fn mitgebrachte_katalogeintraege_fallen_beim_entfernen' 'crates/lifeline-fachmodule/src/demo/entfernen_tests.rs'
verlange 'fn mitgebrachte_qualifikation_bleibt_wenn_ein_soll_sie_nennt' 'crates/lifeline-fachmodule/src/demo/entfernen_tests.rs'
verlange 'fn deaktivierter_mitgebrachter_eintrag_bricht_mit_422_ab' 'crates/lifeline-fachmodule/src/demo/import_tests.rs'
verbiete 'INSERT INTO (einheit_typ|personal_status)' 'crates/lifeline-fachmodule/src/demo/import.rs' 'crates/lifeline-fachmodule/src/demo/import/**' 'crates/lifeline-fachmodule/src/demo/stammdaten.rs' 'crates/lifeline-fachmodule/src/demo/katalog.rs'
verlange 'VALUES \(\?1, \?2, \?3, NULL' 'crates/lifeline-fachmodule/src/demo/stammdaten.rs'
```

## Kontext

Die eingefrorene Spec `openspec/specs/demo-daten/spec.md` („Stammdaten mit Konfliktregel“) ließ
Kataloge nur mitbenutzen: eine neue Katalogzeile könnte von echten Einsätzen festgehalten werden.
Die Rettungshundegruppe der Starkregen-Lage (LLH-2533) braucht aber Sparten-Qualifikationen und
die Status „Suche“ und „Pause“, die keine Organisation von Haus aus hat. Diese ADR löst die
Katalogregel der Spec für diese beiden Kataloge ab; Ruben wählte die Lage als Träger statt einer
Erweiterung der Startliste aller Organisationen.

## Konsequenzen

Echte Organisationen ohne Rettungshunde sehen nach dem Entfernen keine Spur der Lage. Nutzt eine
Organisation einen mitgebrachten Eintrag weiter (Person, Soll, echter Einsatz), bleibt er als
Bestand stehen. Das Entfernen muss jede JSON-Spalte kennen, die Qualifikationen nennt
(`QUALIFIKATION_IM_SOLL` in `src/demo/entfernen.rs`); eine neue solche Spalte gehört dort dazu.
