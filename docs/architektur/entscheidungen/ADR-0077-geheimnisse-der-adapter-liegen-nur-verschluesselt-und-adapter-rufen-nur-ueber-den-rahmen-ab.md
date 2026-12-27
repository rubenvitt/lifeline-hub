---
id: ADR-0077
titel: Geheimnisse der Adapter liegen nur verschlüsselt, Adapter rufen nur über den Rahmen ab
status: akzeptiert
datum: 2026-11-21
gilt_fuer:
  - crates/lifeline-fachmodule/src/adapter/**
  - src/routes/adapter.rs
herleitung:
  - docs/superpowers/specs/2026-11-21-r19tuh60-adapter-rahmen-design.md
  - docs/konzepte/2026-11-10-schnittstellen-ausbau.md
  - https://zunder.rubeen.dev/#/aufgabe/r19tuh60j02y0c7o547p5d7z
  - docs/superpowers/specs/2026-11-22-z211l8p5-schluesselwechsel-geheimnisspeicher-design.md
  - https://zunder.rubeen.dev/#/aufgabe/z211l8p5cw3oc2zkj34r2rwx
---

# ADR-0077: Geheimnisse der Adapter liegen nur verschlüsselt, Adapter rufen nur über den Rahmen ab

## Regeln

- MUST: Ein Geheimnis eines Adapters (Accesskey, API-Key, Passwort) liegt in der Datenbank nur
  als age-Chiffrat an den Empfänger des Schlüssels aus `LIFELINE_GEHEIMNIS_SCHLUESSEL`, mit dem
  Fingerabdruck dieses Empfängers je Zeile.
- MUST NOT: Ein Geheimnis wird über eine API-Antwort gelesen, ins Log, in die Admin-Spur oder in
  einen Fehlertext geschrieben; die Verwaltung sieht nur, ob und wann es gesetzt ist.
- MUST: Trägt eine Änderung der Einstellungen ein neues Ziel ein (anderer oder neuer Host einer
  URL), werden die Geheimnisse des Adapters entfernt und müssen neu gesetzt werden.
- MUST NOT: Der Schlüssel des Speichers liegt in der Datenbank oder einer Sicherung; er kommt aus
  der Umgebung oder aus einer Datei, deren Pfad die Umgebung nennt (`…_DATEI`).
- MUST: Für einen Schlüsselwechsel lädt der Server höchstens einen alten Schlüssel zusätzlich
  (`LIFELINE_GEHEIMNIS_SCHLUESSEL_ALT`); er liest mit dem Schlüssel des passenden Fingerabdrucks,
  verschlüsselt nur mit dem neuen und schlüsselt beim Start alle Chiffrate des alten in einer
  Transaktion um (`adapter::lauf::umschluesseln`).
- MUST: Fehlt der Schlüssel, startet der Server; Geheimnisse lassen sich dann nicht speichern, und
  ein Adapter, der eines braucht, hält mit einem Fehlercode an.
- MUST: Ein Adapter erreicht das Netz nur über den Abrufkontext des Rahmens: jede URL besteht vor
  jeder Anfrage den Zielschutz der Webhooks, der Client folgt keiner Weiterleitung, nimmt keinen
  Proxy und nutzt den pinnenden Resolver; Antworten liest er nur gedeckelt (`http_begrenzt`).
- MUST: Während eines Abrufs hält der Lauf keine Datenbankverbindung; Übernahme, Zustand und
  Versuch schreibt er danach in einer Transaktion.
- MUST: Ein Fehler, den nur ein Mensch beheben kann (abgelehnt, Geheimnis fehlt oder unlesbar,
  Speicher gesperrt, Einstellung oder Ziel ungültig, Weiterleitung), hält den Adapter an; ein
  vorübergehender wird mit Wartezeit wiederholt. Fehler stehen als Code, nie als Text des Ziels.

## Prüfung

```sh
verlange 'age::encrypt\(' crates/lifeline-fachmodule/src/adapter/geheimnis.rs
verlange 'fn umschluesseln\(' crates/lifeline-fachmodule/src/adapter/lauf.rs
verlange 'has_neues_ziel\(' src/routes/adapter.rs
verbiete 'load_chiffrate|\.decrypt\(' 'src/routes/**/*.rs'
verbiete 'Zweck::Adapter' 'src/**/*.rs' ':(exclude)crates/lifeline-fachmodule/src/adapter/ziel.rs' ':(exclude)crates/lifeline-kern/src/ausgehend.rs'
verlange 'redirect::Policy::none\(\)' crates/lifeline-fachmodule/src/adapter/ziel.rs
verlange '\.no_proxy\(\)' crates/lifeline-fachmodule/src/adapter/ziel.rs
verlange 'dns_resolver\(Arc::new\(WebhookResolver' crates/lifeline-fachmodule/src/adapter/ziel.rs
verlange 'check_adapter_url\(url, self\.lan_erlaubt' crates/lifeline-fachmodule/src/adapter/ziel.rs
verbiete 'tracing::[a-z]+!\(.*(wert|geheimnis|secret)' 'crates/lifeline-fachmodule/src/adapter/**/*.rs' src/routes/adapter.rs
```

## Kontext

Divera, HiOrg, Postfach und die Kanäle nach außen brauchen Zugangsdaten, die Lifeline Hub selbst
vorhält; bisher lag kein solches Geheimnis in der Datenbank, und die Datenbank ist im Klartext
(R19). Ein Abruf im Hintergrund an eine Adresse, die ein Admin einträgt, ist derselbe Weg in
interne Netze wie bei den Webhooks (ADR-0046). Jede Anbindung soll das nicht neu lösen.

## Konsequenzen

Ein Diebstahl der Datenbank oder einer Sicherung verrät kein Adapter-Geheimnis. Wer den Schlüssel
verliert oder auf einem anderen Rechner ohne ihn wiederherstellt, setzt die Geheimnisse neu; der
Schlüssel wird getrennt gesichert (`docs/betrieb/backup-restore.md`). Ein Wechsel braucht nur
einen Neustart mit altem und neuem Schlüssel; Sicherungen von vorher bleiben am alten. Gegen eine Übernahme des
laufenden Servers schützt der Speicher nicht. Eine neue Adapterart schreibt nur Übersetzung und
Übernahme, keinen eigenen Client.
