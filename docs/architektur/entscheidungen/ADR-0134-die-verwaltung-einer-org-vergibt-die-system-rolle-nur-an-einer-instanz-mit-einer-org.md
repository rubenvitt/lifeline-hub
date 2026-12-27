---
id: ADR-0134
titel: Die Verwaltung einer Org vergibt die System-Rolle nur an einer Instanz mit einer Org
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - src/routes/benutzer.rs
  - crates/lifeline-fachmodule/src/org/mod.rs
herleitung:
  - Zunder LLH-2223 (Entwurf 02.12.2026, Entscheidung an Claude übergeben; Bestandsaufnahme LLH-2187, Epic LLH-2165)
  - docs/architektur/entscheidungen/ADR-0116-instanzweite-admin-routen-legen-ihr-verhalten-bei-mehreren-orgs-fest.md
---

# ADR-0134: Die Verwaltung einer Org vergibt die System-Rolle nur an einer Instanz mit einer Org

## Regeln

- MUST: `POST /api/users` und `PATCH /api/users/{id}` antworten mit 403 und Grund, wenn ein Konto
  dadurch System-Admin würde, das es vorher nicht war, und die Instanz mehr als eine Org trägt
  (`org::has_mehrere_orgs`).
- MUST NOT: Ein unverändert mitgeschicktes `system_rolle: "admin"`, ein Herabstufen, ein
  Deaktivieren oder ein Reaktivieren eines bestehenden Admins wird deshalb abgelehnt.
- MUST: Der Schutz „letzter aktiver Admin“ zählt in der Org des Zielkontos, nicht instanzweit.
- SHOULD: Ein neuer Weg, der `system_rolle` setzt (Route, Übernahme, Befehl), prüft dieselbe
  Grenze; die Übernahme vom Hub tut es schon (`src/instanz/stammdaten/uebernehmen.rs`).

## Prüfung

```sh
verlange 'crate::org::has_mehrere_orgs' 'src/routes/benutzer.rs'
verlange 'COUNT\(\*\) > 1 FROM organisation' 'crates/lifeline-fachmodule/src/org/mod.rs'
verlange 'verweigere_admin_vergabe\(&state\.pool, rolle == ROLLE_ADMIN\)' 'src/routes/benutzer.rs'
verlange 'system_rolle == ROLLE_ADMIN && !ziel\.ist_admin\(\)' 'src/routes/benutzer.rs'
verlange 'system_rolle = \? AND aktiv = 1 AND org_id = \?' 'src/routes/benutzer.rs'
```

## Kontext

Die System-Rolle `admin` gilt für die ganze Instanz (`AdminUser`), vergeben wird sie aber in der
Benutzerverwaltung einer Org, die auf die Org des Admins geschnitten ist. Ab der zweiten Org
machte der Admin von Org A ein Konto seiner Org zum Admin aller (ADR-0116, Kontext). Die
Übernahme vom Hub entzieht die Rolle an Mehr-Org-Instanzen schon (Entscheidung 09.11.2026).
Produktiv legt heute nur der Erststart eine Org an; der Fehler war latent.

## Konsequenzen

An einer Mehr-Org-Instanz wächst über die Oberfläche kein System-Admin nach. Deshalb bleibt der
Schutz „letzter Admin“ je Org: Zählte er instanzweit, könnte eine Org ihren letzten Admin
verlieren, und kein anderer könnte ihre Konten verwalten. Die Übernahme vom Hub umgeht diesen
Schutz noch (LLH-2357). Die Betreiberrolle (LLH-2222) kann die
Vergabe für Betreiber wieder öffnen; die Leserechte bestehender Admins über Org-Grenzen regelt
LLH-2353.
