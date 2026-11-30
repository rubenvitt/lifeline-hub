# Anmeldung: vier Kleinbefunde aus dem Security-Review (LLH-2178)

Zunder: https://zunder.rubeen.dev/#/aufgabe/q14jog701obfl4nei7dcjl05
Befunde: AUTH-06, AUTH-08, AUTH-09, AUTH-12 aus dem Review vom 29.11.2026 (LLH-2165), alle niedrig.
Weg abgestimmt am 30.11.2026 (Punkte 1a, 2, 3a, 4a, Route `entwurf`).

## Absicht

Vier kleine Lücken der Anmeldung schließen, ohne ihren Schutz aufzuweichen: kein Admin soll sich
durch einen abgeschalteten Passkey-Weg aussperren, „8 Zeichen“ sollen 8 Zeichen sein, das
Startpasswort des ersten Admins soll nicht dauerhaft gelten, und erfundene Codes sollen nicht
mehr die Passwort-Anmeldung einer ganzen Wache hinter einer NAT-Adresse sperren.

**Nicht-Ziele:** keine neue Oberfläche, keine Änderung an Grenzwerten (10 Fehlversuche je 300 s,
8–128 Zeichen), keine Änderung an der Passkey-Pflicht selbst (wer unter sie fällt), keine
persistente Sperre über Neustarts.

**Anti-Ziel:** Die Passkey-Pflicht darf nicht über die Oberfläche nebenbei abschaltbar werden;
sonst gälten die an ELW gelieferten Passwort-Hashes stillschweigend wieder am Hub.

## Ansätze (gewählt am Checkpoint)

| Befund | Gewählt | Verworfen |
|---|---|---|
| AUTH-06 | **a:** Pflicht nur, wenn `webauthn` konfiguriert **und** aktiviert ist, **und** Abschalten von `webauthn` verweigern, solange ein aktiver Admin mit Anmelde-Passkey unter der Pflicht steht | b: nur die Bedingung (Abschalten öffnet die Passwörter still wieder); c: nur die Abschaltsperre (Hostnamenwechsel bleibt ein Aussperren) |
| AUTH-09 | **a:** Änderungszwang für erzeugtes **und** vorgegebenes Passwort | b: nur für das erzeugte (`LIFELINE_ADMIN_PASSWORD` bliebe dauerhaft gültig — genau der Befund) |
| AUTH-12 | **a:** eigener Zähler je Code-Weg; ein Code-Weg prüft nur seinen Zähler | b: Code-Wege zusätzlich weiter an der Anmeldesperre (koppelt die Wege wieder, kaum Schutzgewinn bei 80-Bit-Codes) |

AUTH-08 hatte keine Alternative.

## Entwurf

### AUTH-06 — Passkey-Pflicht nur mit lebendem Passkey-Weg

- `registry` bekommt eine Abfrage „ist Provider X konfiguriert und aktiviert“ (aus `konfiguriert()`
  und dem Override in `auth_provider`).
- `geheimnis::check_passkey_pflicht` weist nur ab, wenn zusätzlich `webauthn` konfiguriert und
  aktiviert ist. `is_passkey_pflichtig` behält seine Bedeutung („fällt das Konto unter die
  Pflicht“); Einmalpasswort und Lieferung (`liefern::load_geheimnis`) bleiben unverändert.
- `registry::darf_deaktivieren` verweigert `webauthn` (409, eigener Text), solange ein aktiver
  System-Admin mit Anmelde-Passkey existiert, für den `is_passkey_pflichtig` gilt.
- Tests: (1) Pflicht-Admin mit Passkey, `webauthn` abgeschaltet → Passwort-Login gelingt;
  (2) `webauthn` nicht konfiguriert → gelingt; (3) aktiv → 403 wie bisher;
  (4) `schalten("webauthn", false)` mit Pflicht-Admin → Conflict, ohne → erlaubt.

### AUTH-08 — Mindestlänge in Zeichen

`pruefe_passwort_laenge` zählt die Untergrenze mit `chars().count()`. Test: „Müller1“ und „ääää“
→ 400, „Müllerin“ (8 Zeichen) → ok.

### AUTH-09 — Start-Admin unter Änderungszwang

- `bootstrap_admin` legt den Admin mit `passwort_wechsel_pflicht = 1` an. Ein vorgegebenes
  Passwort läuft vorher durch `pruefe_passwort_laenge`; zu kurz oder zu lang bricht den ersten
  Start mit der Meldung ab (der Bootstrap läuft nur auf leerer DB, bestehende Installationen
  merken nichts).
- Die WARN-Zeile in `main.rs` sagt, dass das Passwort beim ersten Login neu festgelegt wird.
- `dev_seed` setzt beim Upsert der Seed-Benutzer `passwort_wechsel_pflicht = 0`, damit die
  Schnellanmeldung weiter direkt anmeldet.
- e2e und Doku-Bildlauf: das Backend startet mit `${ADMIN_PW}-start`; je `globalSetup`
  (`e2e/globale-vorbereitung.ts`, `e2e/doku-bilder/vorbereitung.ts`) meldet einmal mit dem
  Startpasswort an und legt über `POST /api/auth/password/set` `ADMIN_PW` fest — ein gemeinsamer
  Helfer in `e2e/rollen-kern.ts`, Muster wie `kontoAnlegen`. Alle Specs nutzen danach `ADMIN_PW`
  unverändert.
- Unit-Tests, die `bootstrap_admin` mit kurzem Passwort (`"pw"`) rufen, bekommen ein gültiges.
- Test: nach dem Bootstrap antwortet `POST /api/auth/login` mit
  `passwort_wechsel_erforderlich: true`; erst `password/set` legt die Sitzung an. Ein Test für
  die Länge am vorgegebenen Passwort.
- Doku: `docs/betrieb/packaging.md` (Tabelle und Kasten „Erstes Admin-Passwort“), Hilfetext
  von `--admin-password` in `config.rs`, `docs/architektur/06-laufzeitsicht.md` falls dort der
  Ablauf beschrieben ist.

### AUTH-12 — eigener Zähler je Code-Weg

- `rate_limit` bekommt ein Modul `code` mit einem Enum `Weg` (Gerät koppeln, Helfer-Einladung,
  Instanz koppeln, App-Code, Lagebild-Link) und je Weg einer eigenen `Tabelle` mit denselben
  Regeln wie die Anmeldesperre (10 je 300 s, Quelle wie `quelle()`), gebaut wie `maschine`.
  API: `code::ist_gesperrt(weg, ip)`, `code::fehlversuch(weg, ip)`.
- Die fünf Aufrufstellen (`routes/geraet.rs`, `routes/helfer.rs`, `routes/instanz.rs`,
  App-Code in `routes/auth.rs`, `lagebild_extern/mod.rs`) prüfen und zählen nur noch ihren Weg.
  Die Anmeldesperre prüfen sie nicht mehr. Texte der 429-Antworten bleiben.
- Passwort-Login, Passwortprüfung in der Sitzung und Passkey bleiben auf der Anmeldesperre.
- Tests: Einheit — zehn Fehlversuche auf einem Code-Weg sperren ihn, lassen Anmeldesperre und
  die anderen Code-Wege frei. Integration — zehn falsche Gerätekopplungscodes aus einer Quelle,
  danach gelingt `POST /api/auth/login` dieser Quelle (heute 429).
- Doku: Modulkopf `rate_limit.rs`, `src/AGENTS.md` (Absatz zu eigenständigen Testdateien, falls
  die Begründung sich ändert), `docs/architektur/08-querschnittliche-konzepte.md`, R23 in
  `docs/architektur/11-risiken-und-technische-schulden.md`.

### ADR

ADR-0016 ist `akzeptiert` und damit unveränderlich (`docs/architektur/AGENTS.md`). Die neue
**ADR-0117** ersetzt sie (`ersetzt: ADR-0016`, dort `status: ersetzt`, `ersetzt_durch`), übernimmt
deren Regeln und Prüfungen und ergänzt:

- MUST: Die Passkey-Pflicht wirkt nur, solange `webauthn` konfiguriert und aktiviert ist; das
  Abschalten von `webauthn` verweigert die Registry, solange ein aktiver Admin mit Anmelde-Passkey
  unter der Pflicht steht.
- MUST: Fehlversuche auf Wegen ohne Konto (Codes, Links) zählen je Weg in `rate_limit::code`,
  nie in der Anmeldesperre; sie prüfen nur ihren eigenen Zähler.
- MUST: Das Konto aus dem ersten Start steht unter Änderungszwang.

Unter 80 Zeilen; Nummer vor dem PR gegen `origin/alpha` und offene PRs prüfen (heute frei).

## Dem Bauenden überlassen

Namen der neuen Funktionen und des Enums, Wortlaut der 409-Meldung, wo die Integrationstests
liegen (eigene Testdatei nach `src/AGENTS.md`, wenn sie echte Fehlversuche über 127.0.0.1
erzeugen), Reihenfolge der Commits.

## Prüfung

Je Befund ein Test, der ohne den Fix rot ist; `./scripts/check-all.sh --geaendert --ohne-e2e`;
Review vor dem PR (Anlass: Anmeldung).
