---
id: ADR-0140
titel: Ein Befehl am Server vergibt die Admin-Rolle und hält sie gegen Lieferungen vom Hub
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - crates/lifeline-einsatz/src/auth/admin_rolle.rs
  - crates/lifeline-fuehrung/src/instanz/stammdaten/uebernehmen.rs
  - src/routes/benutzer.rs
  - migrations/0413_benutzer_system_rolle_am_server.sql
herleitung:
  - Zunder LLH-2358 (Entwurf 02.12.2026, Variante C freigegeben)
  - docs/architektur/entscheidungen/ADR-0134-die-verwaltung-einer-org-vergibt-die-system-rolle-nur-an-einer-instanz-mit-einer-org.md
  - docs/architektur/entscheidungen/ADR-0137-die-stammdaten-uebernahme-nimmt-einer-org-nie-ihren-letzten-aktiven-admin.md
---

# ADR-0140: Ein Befehl am Server vergibt die Admin-Rolle und hält sie gegen Lieferungen vom Hub

## Regeln

- MUST: Die Startbefehle `admin-rolle-vergeben` und `admin-rolle-entziehen`
  (`src/auth/admin_rolle.rs`) sind der einzige Weg, der an einer Instanz mit mehreren Orgs die
  System-Rolle `admin` vergibt. Sie laufen gegen die Datenbank, nie über HTTP, und prüfen keine
  Betreiberliste: Wer die Maschine bedient, ist Betreiber (ADR-0135).
- MUST: `admin-rolle-vergeben` nimmt nur aktive Konten und setzt `system_rolle_am_server = 1`.
- MUST: Ist `system_rolle_am_server = 1`, übernimmt die Stammdaten-Übernahme die `system_rolle`
  des Kontos nicht; alle übrigen Felder, Deaktivierung und Löschung wirken wie sonst.
- MUST: Ändert die Benutzerverwaltung die System-Rolle oder entzieht der Befehl sie, wird
  `system_rolle_am_server = 0`.
- MUST: `admin-rolle-entziehen` lässt den letzten aktiven Admin einer Org stehen (gezählt je Org
  wie `verweigere_admin_lockout`) und widerruft die Unterschriftsschlüssel wie die
  Benutzerverwaltung.
- MUST: Beide Befehle schreiben die Admin-Spur mit dem Akteur „Befehl am Server“.
- MUST NOT: Außer der Übernahme setzt nur `src/auth/admin_rolle.rs` den Merker
  `stammdaten_uebernahme`, und nur für die eigene Transaktion.

## Prüfung

```sh
verlange 'system_rolle_am_server = 1' 'crates/lifeline-fuehrung/src/instanz/stammdaten/uebernehmen.rs'
verlange 'rolle_am_server\.is_none\(\)' 'crates/lifeline-fuehrung/src/instanz/stammdaten/uebernehmen.rs'
verlange 'system_rolle_am_server = CASE WHEN' 'src/routes/benutzer.rs'
verlange 'pub const AKTEUR: &str = "Befehl am Server"' 'crates/lifeline-einsatz/src/auth/admin_rolle.rs'
test "$(git grep -l 'INTO stammdaten_uebernahme' -- 'src/**/*.rs' 'crates/lifeline-einsatz/src/**/*.rs' 'crates/lifeline-fuehrung/src/**/*.rs' 'crates/lifeline-fachmodule/src/**/*.rs' | tr '\n' ' ')" = \
  'crates/lifeline-einsatz/src/auth/admin_rolle.rs crates/lifeline-fuehrung/src/instanz/stammdaten/uebernehmen.rs '
```

## Kontext

An einer Mehr-Org-Instanz vergibt die Benutzerverwaltung die System-Rolle nicht (ADR-0134), OIDC
und die Übernahme legen `keiner` an, und die Übernahme schreibt jeden Hub-Admin auf `keiner` um.
ADR-0137 hält nur den letzten Admin einer Org. Fiel er anders weg oder brauchte die Org einen
zweiten, wuchs keiner nach. Ein Konto vom Hub ist hier nur lesbar, also kann auch kein Admin der
Org es herabstufen.

## Konsequenzen

Der Betreiber gibt jeder Org einen Admin, auch aus Konten vom Hub, ohne deren Herkunft zu lösen:
Passwort, Name, Sperre und Löschung kommen weiter vom Hub. Eine am Server vergebene Rolle ändert
der Hub nicht mehr; zurück geht sie nur über die Benutzerverwaltung (lokale Konten) oder
`admin-rolle-entziehen`. Einen Web-Weg für den Betreiber gibt es bewusst nicht. Die Befehle
sind die Ausnahme zur SHOULD-Regel aus ADR-0134, nach der ein neuer Weg zur System-Rolle die
Grenze „eine Org“ prüft: Sie sind der Weg des Betreibers, nicht der Verwaltung einer Org.
