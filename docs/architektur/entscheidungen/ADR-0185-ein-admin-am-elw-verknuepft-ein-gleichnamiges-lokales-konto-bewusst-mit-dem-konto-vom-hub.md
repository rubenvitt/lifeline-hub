---
id: ADR-0185
titel: Ein Admin am ELW verknüpft ein gleichnamiges lokales Konto bewusst mit dem Konto vom Hub oder benennt es um
status: akzeptiert
datum: 2026-12-18
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/stammdaten/konflikt.rs
  - crates/lifeline-fachmodule/src/instanz/stammdaten/uebernehmen.rs
  - src/routes/instanz.rs
  - migrations/0475_stammdaten_konto_konflikt.sql
herleitung:
  - docs/superpowers/specs/2026-12-18-yf8nj5uj-gleichnamiges-konto-design.md
  - Zunder LLH-2489 (Entwurf freigegeben 18.12.2026, Projektdatei LLH-2489/entwurf.md)
  - docs/architektur/entscheidungen/ADR-0137-die-stammdaten-uebernahme-nimmt-einer-org-nie-ihren-letzten-aktiven-admin.md
---

# ADR-0185: Ein Admin am ELW verknüpft ein gleichnamiges lokales Konto bewusst mit dem Konto vom Hub oder benennt es um

## Regeln

- MUST NOT: Die Stammdaten-Übernahme führt ein Konto vom Hub nie still mit einem gleichnamigen
  Konto zusammen. Sie merkt den Konflikt (`stammdaten_konto_konflikt`) samt Angaben vom Hub und
  lässt die Zeile aus.
- MUST: Nur ein Admin der Org an der meldenden Seite löst ihn, an der Kopplung: „Verknüpfen“
  (dieselbe Person) oder „Umbenennen“ (eine andere Person). Danach gleicht die Org ihre
  Stammdaten neu ab.
- MUST: Beides nur für ein Konto „nur hier“ der eigenen Org; ein Konto einer anderen Org oder
  eines, das schon vom Hub kommt, bleibt ohne Ausweg und nennt den Grund.
- MUST: Verknüpfen trägt die Herkunft des Hub-Kontos am lokalen Konto ein; es behält seine ID
  und damit Mitgliedschaften, Einträge und Passkeys. Passwort und zweiter Faktor gelten wie bei
  einem neuen Konto vom Hub (Lieferung oder Einmalpasswort), seine Sitzungen enden.
- MUST NOT: Ein Admin verknüpft nicht sein eigenes Konto.
- MUST: Umbenennen ändert nur den Benutzernamen; die Benutzerverwaltung bleibt ohne Umbenennen.
- MUST: Beide Wege schreiben die Admin-Spur (`konto_verknuepft`, `konto_umbenannt`).

## Prüfung

```sh
verlange 'konflikt::merken\(conn' 'crates/lifeline-fachmodule/src/instanz/stammdaten/uebernehmen.rs'
verlange 'EIGENES_KONTO' 'crates/lifeline-fachmodule/src/instanz/stammdaten/konflikt.rs'
verlange 'AdminAktion::KontoVerknuepft' 'src/routes/instanz.rs'
verlange 'AdminAktion::KontoUmbenannt' 'src/routes/instanz.rs'
```

## Kontext

War ein Benutzername am ELW schon vergeben, kam das Konto vom Hub nie an. Der Admin sah nur einen
Hinweis, der dokumentierte Ausweg (umbenennen, erneut abgleichen) ging in der App nicht, weil sich
Benutzernamen nicht ändern und Konten nicht löschen lassen. Meist ist es dieselbe Person, die den
ELW vor der Kopplung allein betrieb; ihre Anträge am Spiegel endeten mit „Konto am Führer
unbekannt“.

## Konsequenzen

Dieselbe Person behält ihre Geschichte am ELW und bekommt Name, Rollen und Passwort vom Hub;
zufällig gleiche Namen lassen sich trennen. Einträge, die schon bei einem Stellvertreter eines
Spiegels stehen, wandern nicht um. Ein Konflikt mit einem Konto einer anderen Org löst nur der
Betrieb des Servers.
