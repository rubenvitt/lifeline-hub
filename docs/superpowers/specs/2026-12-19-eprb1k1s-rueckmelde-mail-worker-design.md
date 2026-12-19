# LLH-2517 Rückmelde-Mails automatisch in den Zunder-Eingang einwerfen

Zunder: https://zunder.rubeen.dev/#/aufgabe/eprb1k1sg928mhtlx8knuww1

Stand: alpha `679a7bbc` (1.0.0-alpha.239), 19.12.2026

## Ist

- Die App öffnet eine Mail an rueckmeldung@lifeline-hub.de, Betreff immer „Rückmeldung“, im Text
  die Zeilen `Version: …`, `Oberfläche: …` und (wenn eine Route passt) `Bereich der App: …`
  (`frontend/src/rueckmeldung/adresse.ts`). Sicherheitslücken gehen an dieselbe Adresse mit
  Betreff „Sicherheit: …“ (Kapitel `rueckmeldung`, `SECURITY.md`).
- lifeline-hub.de empfängt über Cloudflare Email Routing (LLH-2516). Einzige Regel: Catch-all →
  Rubens Postfach. Im Account gibt es keinen Email Worker.
- Ruben übernimmt jede Mail von Hand nach „Lifeline Hub Eingang“ (LLHE). Der GitHub-Weg wirft
  dagegen automatisch ein (`scripts/rueckmeldung/einwurf.mjs`, `POST /intake/v1/tasks`,
  `external_id` = `github-issue-N`).

## Entscheidungen von Ruben (19.12., Zunder)

- Weg: **Cloudflare Email Worker**.
- Bereitstellung: **von Hand, Befehl dokumentiert**. Kein Deploy-Workflow, kein Cloudflare-Token
  in GitHub.
- Antworten im selben Mail-Faden: **keine neue Aufgabe**.
- Betreff „Sicherheit:“: **einwerfen, markiert**.

## Ansätze

1. **Email Worker auf der Regel rueckmeldung@ (gewählt).** Der Worker liest die Mail, wirft sie
   über den Zunder-Eingang ein und leitet sie an das Postfach weiter. Code im Repo, Logik testbar
   mit `node --test` wie der GitHub-Weg.
2. Mail-Eingang in Zunder selbst (verworfen): Arbeit im Zunder-Projekt, und der Zuschnitt
   (Titel aus den Angaben, Faden-Regel) gehört zum Rückmeldeweg dieses Repos.
3. Regel im Postfach (verworfen): Fastmail kann keinen Webhook aufrufen, es bräuchte doch einen
   Dienst dazwischen.

## Entwurf

### Weg einer Mail

```
Absender → MX Cloudflare → Regel „rueckmeldung@lifeline-hub.de“ → Worker rueckmeldung-mail
   1. Mail zerlegen (postal-mime)
   2. Autoantwort/Bounce?  ja → nicht einwerfen
                           nein → POST /intake/v1/tasks (Frist, Wiederholung, idempotent)
   3. weiterleiten an das Postfach, Kopf X-Lifeline-Einwurf: <Ergebnis>
alle übrigen Adressen → Catch-all wie bisher
```

- **Nichts geht verloren.** Der Einwurf steckt in `try/catch`, die Weiterleitung läuft immer.
  Der Kopf `X-Lifeline-Einwurf` trägt `eingeworfen LLHE-12`, `fehlgeschlagen` oder
  `uebersprungen` (nur `X-`-Köpfe übersteht `forward()`). Eine Fastmail-Regel kann auf
  `fehlgeschlagen` markieren. Scheitert die Weiterleitung selbst, wirft der Worker. Dann meldet
  Cloudflare dem Absender einen vorübergehenden Fehler, sein Server stellt erneut zu, und der
  Einwurf bleibt dank `external_id` einfach.
- Die Weiterleitung kommt nach dem Einwurf, weil der Kopf das Ergebnis tragen soll. Der Einwurf
  hat höchstens drei Versuche mit je 20 s Frist, wie beim GitHub-Weg.

### Aufgabe in LLHE

- **`external_id`**: `mail-` + die ersten 32 Hex-Zeichen von SHA-256 über die Message-ID des
  **Fadenanfangs**. Das ist die erste ID aus `References`, sonst `In-Reply-To`, sonst die eigene
  `Message-ID`. Antworten und Ergänzungen im selben Faden treffen so die vorhandene Aufgabe:
  Zunder antwortet 200, es entsteht keine zweite. Sie bleiben im Postfach. Ohne jede Message-ID
  (kommt praktisch nicht vor) wird über Absender, Datum und Betreff gehasht.
- **Titel** (höchstens 200 Zeichen, einzeilig): Ist der Betreff ohne `Re:`/`AW:`/`Fwd:`/`WG:`
  etwas anderes als „Rückmeldung“, gilt er. Sonst gilt die erste Zeile des Texts, die weder eine
  Angabe noch leer noch zitiert (`>`) ist. Fehlt beides: „Rückmeldung per E-Mail“. Ein Betreff, der
  mit „Sicherheit:“ beginnt, bleibt vorn stehen. So steht die Markierung im Titel.
- **Beschreibung** (höchstens 20 000 Zeichen): Text der Mail ohne die Angabe-Zeilen. Gibt es nur
  HTML, wird es grob in Text gewandelt (Tags raus, Absätze bleiben). Darunter folgt ein
  Kontextblock wie beim GitHub-Weg:
  - **Art:** Rückmeldung per E-Mail · bzw. **Sicherheitsmeldung**
  - **Von:** Name und Adresse. Ruben antwortet aus dem Postfach, die Adresse braucht er zum
    Finden. LLHE ist privat.
  - **Version / Oberfläche / Bereich** aus den Angaben, wenn vorhanden.
  - **Eingang:** E-Mail vom <Datum> an rueckmeldung@
  - **Anhänge:** nur die Namen, die Dateien bleiben im Postfach.
  Wird gekürzt, steht der Hinweis „… gekürzt, vollständig im Postfach.“ darunter.
- Kein `type` (Lehre IDA-251), keine `links`.
- Fremder Text geht nur als Daten in JSON. Der Worker protokolliert nur das Ergebnis und die
  Kennung (`LLHE-12`), keine Adresse, keinen Text, keinen Token.

### Nicht eingeworfen (nur weitergeleitet)

Autoantworten und Bounces: `Auto-Submitted` ungleich `no`, `X-Autoreply`/`X-Autorespond`,
`Precedence: bulk|junk|auto_reply|list`, leerer Rückweg (`Return-Path: <>`), Absender
`mailer-daemon@`/`postmaster@`. Spam wird nicht gefiltert. Davon kommt auf einer
nicht veröffentlichten Adresse wenig, die Triage in LLHE verwirft ihn.

### Code und Ablage

- `scripts/rueckmeldung/zunder.mjs` (neu): `einwerfen`, `wiederholt`, `warteAus` aus
  `einwurf.mjs` herausgezogen, ohne Node-Importe. `einwurf.mjs` importiert sie von dort und
  exportiert sie weiter, der GitHub-Weg ändert sich nicht.
- `scripts/rueckmeldung/mail/` (neu, eigenes Paket wie `website/`):
  - `einwurf-mail.mjs`: reine Funktionen `findThreadStart`, `isAutoReply`, `buildMailEinwurf`.
    Eingabe ist das Ergebnis von postal-mime, also ohne Abhängigkeit testbar.
  - `worker.mjs`: Handler `email()`, verbindet postal-mime, `buildMailEinwurf`, `einwerfen` und
    `forward`.
  - `einwurf-mail.test.mjs`: Selbsttest mit `node --test`, Schritt 8 von `check-all.sh` neben dem
    GitHub-Test.
  - `wrangler.jsonc`: Name `rueckmeldung-mail`, Variable `ZUNDER_URL`. Die Secrets
    `ZUNDER_EINGANG_TOKEN` und `WEITERLEITEN_AN` (das Postfach, eine in Email Routing bestätigte
    Zieladresse) stehen nur am Worker: Das Repo ist öffentlich.
  - `package.json`, `pnpm-lock.yaml` und `pnpm-workspace.yaml` mit `minimumReleaseAge: 1440`.
    Abhängigkeiten: `postal-mime`, als devDependency `wrangler` (fest gepinnt).
    Das Paket kommt in `PAKETE` von `check-deps.sh` und `check-karenzzeit.sh`.
- **Ausrollen:** `pnpm --dir scripts/rueckmeldung/mail install && pnpm --dir
  scripts/rueckmeldung/mail run ausrollen` (`wrangler deploy`, angemeldet per `wrangler login`).
  Aus einer Cloud-Sitzung ohne Wrangler-Anmeldung: `wrangler deploy --dry-run --outdir` bündelt,
  hochgeladen wird über den Cloudflare-Connector. Beides steht in `scripts/AGENTS.md`.
- **Routing-Regel** (einmalig, liegt nicht im Repo): Adresse rueckmeldung@lifeline-hub.de →
  Worker `rueckmeldung-mail`, angelegt über die API. Der Catch-all bleibt.

### Einmalig von Ruben

- In Zunder einen eigenen Eingang „mail“ für das Projekt LLHE anlegen.
- Dessen Token als Secret `ZUNDER_EINGANG_TOKEN` am Worker eintragen: im Dashboard (Worker →
  Settings → Variables and Secrets) oder mit `wrangler secret put`. Der Token läuft nie über den
  Chat.

### Doku

- Kapitel `rueckmeldung`, „Was danach passiert“: Jede Rückmeldung landet automatisch in der
  Aufgabenliste der Entwicklung. Rückfragen kommen per E-Mail. Ergänzungen gehen als Antwort auf
  dieselbe E-Mail.
- `scripts/AGENTS.md`, „Rückmeldungen“: Mail-Weg, Faden-Regel, Kopf `X-Lifeline-Einwurf`,
  Ausrollen und Secret.

## Nachweis

- Selbsttest: Titelwahl, Angaben, Faden-ID, Autoantwort, Sicherheit, Kürzen, HTML-only, Anhänge.
- Probemail an rueckmeldung@ aus Rubens Fastmail über den Connector. Es ist eine eigene Mail an
  die eigene Domain. Danach eine Antwort im selben Faden. Erwartet: genau eine neue LLHE-Aufgabe,
  beide Mails im Postfach mit `X-Lifeline-Einwurf`. Die Bilder dazu zeigen die Aufgabe in Zunder
  und die Köpfe der weitergeleiteten Mail.

## Grenzen

- Ergänzungen im Faden erscheinen nicht in Zunder. Der Intake-Vertrag kennt keine Kommentare.
- Anhänge bleiben im Postfach.
- Fällt Zunder länger aus als die drei Versuche, steht die Mail mit `fehlgeschlagen` im Postfach
  und wird von Hand übernommen.
