---
id: ADR-0116
titel: Instanzweite Admin-Routen legen fest, was sie bei mehreren Orgs tun; die Sicherung gibt dann keinen Klartext aus
status: akzeptiert
datum: 2026-11-30
gilt_fuer:
  - src/routes/backup.rs
  - src/routes/system.rs
  - src/routes/karte.rs
  - src/routes/auth.rs
  - crates/lifeline-kern/src/extract.rs
herleitung:
  - docs/superpowers/specs/2026-11-30-vxpej34y-sicherung-download-absichern-design.md
---

# ADR-0116: Instanzweite Admin-Routen legen fest, was sie bei mehreren Orgs tun; die Sicherung gibt dann keinen Klartext aus

## Regeln

- MUST: Eine neue Route hinter `AdminUser`, die Daten oder Einstellungen aller Orgs berührt (globale
  Tabelle ohne `org_id`, Datei des Servers, Prozess-Einstellung), legt fest, was sie tut, wenn
  die Instanz mehr als eine Org trägt (ablehnen oder einschränken), und wird in einer Folge-ADR
  oder der Betreiberrolle (LLH-2222) nachgetragen.
- MUST: `GET /api/backup` prüft vor der Kopie `SELECT COUNT(*) > 1 FROM organisation` und gibt
  ab zwei Orgs keinen Klartext aus; mit `--backup-empfaenger` liefert sie verschlüsselt.
- MUST: `GET /api/backup` schreibt den Eintrag `sicherung_heruntergeladen` in die Admin-Spur,
  bevor das erste Byte geht; scheitert er, geht nichts hinaus.
- MUST: `GET /api/backup` und jede neue GET-Route mit Wirkung (Kopie in Datenbankgröße, Eintrag
  in einer Spur, belegter Bauplatz) ziehen `SameOriginRequest` (`src/extract.rs`). Die
  bestehenden GET-Routen mit Wirkung (Einsatzakte-ZIP, Archiv-Download, Lese-Audits) sichert
  LLH-2190 mit einer allgemeinen Herkunftsprüfung.
- SHOULD: Die übrigen instanzweiten Routen (Kontext) bekommen ihre Regel für mehrere Orgs mit der
  Betreiberrolle (LLH-2222); bis dahin ist eine Instanz mit mehreren Orgs ohne Betreiberrolle
  nicht vorgesehen.

## Prüfung

```sh
verlange 'SameOriginRequest' 'src/routes/backup.rs'
verlange 'COUNT\(\*\) > 1 FROM organisation' 'src/routes/backup.rs'
verlange 'SicherungHeruntergeladen' 'src/routes/backup.rs'
```

## Kontext

Die System-Rolle `admin` gilt für die ganze Instanz, vergeben wird sie aber in der
Benutzerverwaltung einer Org. Am 30.11.2026 wirken 19 `AdminUser`-Routen instanzweit, keine
prüfte die Org-Zahl: `GET /api/backup`, `GET /api/system/storage`, `PUT /api/auth/providers/{id}`
und 16 Kartenrouten unter `/api/map/online-sources` und `/api/map/offline-maps`. Alle übrigen
schneiden auf die Org des Admins. Produktiv legt heute nur der Erststart eine Org an; das
Security-Review vom 29.11.2026 (DATEI-01, VERW-07) zeigte, dass die Sicherung die Mandantengrenze
bricht, sobald es eine zweite gibt.

## Konsequenzen

Die Sicherung ist an einer Mehr-Org-Instanz nur noch für den Inhaber des Empfängerschlüssels
lesbar; ohne Schlüssel bleiben der Befehl `backup` und die automatische Sicherung. Die übrigen
18 Routen bleiben bis zur Betreiberrolle wie sie sind; eine Regel, die sie sofort bräche, wäre ein
rot geborenes Gate. Wer eine neue instanzweite Route baut, muss die Frage „was bei zwei Orgs?“
beantworten. Die bestehenden GET-Routen mit Wirkung hat LLH-2190 nachgezogen, dazu kam die Prüfung
schreibender Methoden ([ADR-0141](ADR-0141-schreibende-browseranfragen-fremder-seiten-und-eingebettete-abrufe-mit-wirkung-enden-mit-403.md)).
