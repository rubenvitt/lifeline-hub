# LLH-2517 Rückmelde-Mail-Worker – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mails an rueckmeldung@lifeline-hub.de landen ohne Handgriff als Aufgabe in „Lifeline Hub Eingang“ und weiter im Postfach.

**Architecture:** Cloudflare Email Worker `rueckmeldung-mail` an einer eigenen Routing-Regel. Reine Logik (`einwurf-mail.mjs`) baut den Einwurf aus der von postal-mime zerlegten Mail, `handler.mjs` verbindet Zerlegen, Einwurf und Weiterleitung, `worker.mjs` ist nur der Einstieg mit postal-mime. Der Zunder-Aufruf (`einwerfen`) wird aus `einwurf.mjs` nach `zunder.mjs` gezogen und von beiden Wegen genutzt.

**Tech Stack:** Node 26 (`node --test`), Cloudflare Workers (Email-Handler), postal-mime 4.2.1, wrangler 4.176.0.

**Spec:** `docs/superpowers/specs/2026-12-19-eprb1k1s-rueckmelde-mail-worker-design.md`

## Global Constraints

- Titel höchstens 200 Zeichen (`TITEL_MAX`), Beschreibung höchstens 20 000 (`BESCHREIBUNG_MAX`), kein `type`, keine `links`.
- `external_id` = `mail-` + erste 32 Hex-Zeichen von SHA-256 (über `crypto.subtle`) der Message-ID des Fadenanfangs.
- Kopf `X-Lifeline-Einwurf`: `eingeworfen <ref>` (ohne Kennung: `eingeworfen`), `fehlgeschlagen`, `uebersprungen`.
- Protokoll nur Ergebnis und Kennung; keine Adresse, kein Text, kein Token.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (AGENTS.md); Prosa deutsch.
- Neues npm-Paket: `minimumReleaseAge: 1440`, in `PAKETE` von `check-deps.sh` und `check-karenzzeit.sh` (beide Zeilen gleich), Dependabot-Eintrag.

## Review Focus

- Mail nur mit HTML-Teil (Outlook, Webmailer): Titel und Text kommen aus dem HTML. → Test in Task 2.
- Antwort, deren `References` mehrere IDs trägt: die **erste** zählt, nicht die letzte. → Test in Task 2.
- Betreff „AW: Rückmeldung“ (deutsches Outlook): gilt als Standardbetreff, Titel aus dem Text. → Test in Task 2.
- Zunder wirft oder ist nicht erreichbar: Weiterleitung passiert trotzdem, Kopf `fehlgeschlagen`. → Test in Task 3.
- Weiterleitung scheitert: Handler wirft (Absender stellt erneut zu). → Test in Task 3.

---

### Task 1: Zunder-Aufruf als gemeinsames Modul

**Files:**
- Create: `scripts/rueckmeldung/zunder.mjs`
- Modify: `scripts/rueckmeldung/einwurf.mjs`

**Interfaces:**
- Produces: `einwerfen(einwurf, { zunderUrl, token, abruf?, frist?, versuche?, warte? }) → Promise<{ ok, status, ref?, fehler? }>`, `wiederholt`, `warteAus`, `FRIST_MS`, `VERSUCHE`, `TITEL_MAX`, `BESCHREIBUNG_MAX`, `schlafen` – alles aus `zunder.mjs`, ohne `node:`-Importe.
- `einwurf.mjs` re-exportiert dieselben Namen; `einwurf.test.mjs` bleibt unverändert grün.

- [x] Code verschieben, `einwurf.mjs` importiert/re-exportiert.
- [x] `mise exec -- node --test scripts/rueckmeldung/einwurf.test.mjs` → alles grün.
- [x] Commit `refactor(rueckmeldung): Zunder-Aufruf in eigenes Modul (LLH-2517)`.

### Task 2: Einwurf aus einer Mail

**Files:**
- Create: `scripts/rueckmeldung/mail/einwurf-mail.mjs`, `scripts/rueckmeldung/mail/einwurf-mail.test.mjs`

**Interfaces:**
- Consumes: `TITEL_MAX`, `BESCHREIBUNG_MAX` aus `../zunder.mjs`.
- Produces:
  - `findThreadStart(email) → string` (Message-ID mit `<>`; Eingabe ist postal-mime-`Email`: `messageId`, `inReplyTo`, `references`, `from`, `date`, `subject`).
  - `isAutoReply(email) → boolean` (liest `email.headers` = `[{ key, value }]` und `from.address`).
  - `buildMailEinwurf(email) → Promise<{ external_id, title, description }>`.
  - `EINWURF_KOPF = 'X-Lifeline-Einwurf'`.

- [x] Tests zuerst (`node:test`), je ein Test:
  - Standardbetreff „Rückmeldung“ + App-Angaben → Titel = erste Beobachtungszeile; Beschreibung ohne Angabe-Zeilen; Kontext nennt `**Version:** \`1.0.0-beta.1\``, Oberfläche, Bereich `\`/einsatz/:id/etb\``.
  - Eigener Betreff „Filter springt zurück“ → Titel = Betreff.
  - „AW: Rückmeldung“ / „Re: Rückmeldung“ → wie Standardbetreff.
  - „Sicherheit: XSS im ETB“ → Titel beginnt mit „Sicherheit:“, Art „Sicherheitsmeldung“.
  - Nur HTML (`<p>Karte bleibt leer</p><p>Version: 1.0.0</p>`) → Titel „Karte bleibt leer“, Version erkannt.
  - Kein Text, Standardbetreff → Titel „Rückmeldung per E-Mail“.
  - Zitierte Zeilen (`> …`) zählen nicht als Titel.
  - `references` „<a@x> <b@x>“ → `findThreadStart` = `<a@x>`; nur `inReplyTo` → diese; sonst `messageId`.
  - Antwort und Erstmail desselben Fadens ergeben dieselbe `external_id` (`/^mail-[0-9a-f]{32}$/`).
  - Kontext nennt `**Von:** Name <adresse>` und Anhänge nur mit Dateinamen.
  - Beschreibung über 20 000 → gekürzt auf ≤ 20 000 mit „… gekürzt, vollständig im Postfach.“, Kontextblock bleibt.
  - Titel einzeilig und ≤ 200; Steuerzeichen raus.
  - `isAutoReply`: `Auto-Submitted: auto-replied` ja, `Auto-Submitted: no` nein, `Precedence: bulk` ja, `X-Autoreply` ja, Absender `MAILER-DAEMON@…` ja, `Return-Path: <>` ja, normale Mail nein.
  - Kein `type`, kein `links` im Ergebnis.
- [x] Lauf → rot (Modul fehlt).
- [x] Umsetzen.
- [x] Lauf → grün.
- [x] Commit `feat(rueckmeldung): Einwurf aus einer Rückmelde-Mail bauen (LLH-2517)`.

### Task 3: Handler und Worker

**Files:**
- Create: `scripts/rueckmeldung/mail/handler.mjs`, `scripts/rueckmeldung/mail/handler.test.mjs`, `scripts/rueckmeldung/mail/worker.mjs`

**Interfaces:**
- Consumes: `buildMailEinwurf`, `isAutoReply`, `EINWURF_KOPF` (Task 2), `einwerfen` (Task 1).
- Produces: `handleEmail(message, env, { parse, einwerfen, log }) → Promise<string>` (Rückgabe = Kopfwert). `message` hat `raw`, `forward(adresse, headers)`; `env` hat `ZUNDER_URL`, `ZUNDER_EINGANG_TOKEN`, `WEITERLEITEN_AN`. `worker.mjs`: `export default { email(message, env, ctx) }` mit `parse = PostalMime.parse`.

- [x] Tests: eingeworfen → `forward` an `WEITERLEITEN_AN` mit Kopf `eingeworfen LLHE-7`; Autoantwort → kein Einwurf, `uebersprungen`; `einwerfen` liefert `ok:false` → `fehlgeschlagen`; `einwerfen` wirft → `fehlgeschlagen`, Weiterleitung trotzdem; `parse` wirft → `fehlgeschlagen`, Weiterleitung trotzdem; `forward` wirft → Handler wirft; Protokollzeilen enthalten weder Absenderadresse noch Token.
- [x] rot → umsetzen → grün.
- [x] Commit `feat(rueckmeldung): Email-Handler mit Weiterleitung (LLH-2517)`.

### Task 4: Paket, Gates, Doku

**Files:**
- Create: `scripts/rueckmeldung/mail/package.json` (Skripte `ausrollen` = `wrangler deploy`, `buendeln` = `wrangler deploy --dry-run --outdir dist`), `pnpm-lock.yaml`, `pnpm-workspace.yaml` (`minimumReleaseAge: 1440`, `allowBuilds` esbuild/workerd), `wrangler.jsonc`, `.gitignore` (`dist/`, `node_modules/`)
- Modify: `scripts/check-all.sh` (Schritt 8: beide neuen Tests), `scripts/check-deps.sh`, `scripts/check-karenzzeit.sh` und deren `.test.sh` (viertes Paket), `.github/dependabot.yml`, `scripts/AGENTS.md` („Rückmeldungen“), `docs/anwender/kapitel/rueckmeldung.md` („Was danach passiert“)

- [x] Paket anlegen, `mise exec -- pnpm -C scripts/rueckmeldung/mail install`, `buendeln` → `dist/worker.js` entsteht.
- [x] `scripts/check-deps.test.sh`, `scripts/check-karenzzeit.test.sh`, `scripts/check-karenzzeit.sh`, `scripts/check-deps.sh` → grün.
- [x] Doku-Wächter (`docs/anwender`) und `./scripts/check-all.sh --geaendert --ohne-e2e` → grün bzw. nur bekannte Umgebungsröte.
- [x] Commit `feat(rueckmeldung): Paket rueckmeldung-mail, Gates und Doku (LLH-2517)`.

### Task 5: Ausrollen und Nachweis (nach Rubens Token)

- [x] Bündel über den Cloudflare-Connector als Worker `rueckmeldung-mail` hochladen (Variable `ZUNDER_URL`, Secret `WEITERLEITEN_AN`).
- [x] Ruben trägt `ZUNDER_EINGANG_TOKEN` ein.
- [x] Routing-Regel rueckmeldung@ → Worker anlegen.
- [x] Probemail + Antwort im Faden aus Fastmail; Aufgabe in LLHE und Köpfe prüfen; Bilder.
