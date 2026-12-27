---
id: ADR-0137
titel: Die Stammdaten-Übernahme nimmt einer Org nie ihren letzten aktiven Admin
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/stammdaten/uebernehmen.rs
herleitung:
  - docs/architektur/entscheidungen/ADR-0116-instanzweite-admin-routen-legen-ihr-verhalten-bei-mehreren-orgs-fest.md
---

# ADR-0137: Die Stammdaten-Übernahme nimmt einer Org nie ihren letzten aktiven Admin

## Regeln

- MUST: Würde eine Lieferung vom Hub ein Konto, das hier aktiver System-Admin ist, herabstufen
  (`system_rolle` nicht `admin`, auch durch die Umschreibung ab zwei Orgs) oder deaktivieren
  (`aktiv = 0`, auch durch eine Löschung an der Quelle), und ist es der letzte aktive Admin seiner
  Org, bleibt es aktiver Admin. Die übrigen Felder der Zeile werden übernommen.
- MUST: Gezählt wird je Org wie in `verweigere_admin_lockout` (`src/routes/benutzer.rs`, LFH-1123),
  nicht instanzweit.
- MUST: Die Übernahme sagt es mit einem Hinweis an der Kopplung. Bei einer Löschung an der Quelle
  verliert das Konto seine Herkunft und gehört ab dann der Instanz.
- MUST NOT: Die Regel macht kein Konto zum Admin, das hier keiner ist. Ein neuer Admin vom Hub
  kommt an einer Mehr-Org-Instanz weiter als `keiner`.

## Prüfung

```sh
verlange 'fn ist_letzter_aktiver_admin' 'crates/lifeline-fachmodule/src/instanz/stammdaten/uebernehmen.rs'
verlange 'ist_letzter_aktiver_admin\(conn' 'crates/lifeline-fachmodule/src/instanz/stammdaten/uebernehmen.rs'
```

## Kontext

Die Benutzerverwaltung schützt den letzten aktiven Admin einer Org, die Übernahme vom Hub tat es
nicht: Sie stufte ab zwei Orgs jeden Hub-Admin auf `keiner` um, übernahm Herabstufung und
Deaktivierung und deaktivierte gelöschte Konten. War der Admin vom Hub der einzige seiner Org,
blieb die Org ohne Verwaltung. An einer Mehr-Org-Instanz wächst keiner nach, weil dort weder die
Benutzerverwaltung noch OIDC noch die Übernahme die Rolle vergeben und der Notfallbefehl nur
Zugänge zurücksetzt (LLH-2357).

## Konsequenzen

Keine Org verliert über die Übernahme ihre Verwaltung, an Ein- und Mehr-Org-Instanzen gleich.
Dafür bleibt eine Person, die der Hub herabstuft, deaktiviert oder löscht, hier Admin, bis ein
anderer Admin der Org da ist und sie von Hand herabstuft; der Hinweis an der Kopplung nennt sie.
Ein Befehl am Server, der an einer Mehr-Org-Instanz die Rolle vergibt, gehört zur Betreiberrolle
(LLH-2222, LLH-2358).
