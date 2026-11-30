# TOTP-Einrichtung absichern (LLH-2175)

Zunder: https://zunder.rubeen.dev/#/aufgabe/wmxxph98zv0uy3ekpk5lzd2r

Befunde AUTH-04 (mittel) und AUTH-10 (niedrig) aus dem Security-Review vom 29.11.2026 (LLH-2165).

## Ziel

`POST /api/auth/totp/enroll/finish` zählt heute keine Versuche, und ein begonnenes, nie
bestätigtes Secret verfällt nie. Wer eine fremde Sitzung hält, rät den Code bei einem Konto mit
offener Einrichtung in Minuten bis Stunden (drei gültige Codes je Zeitpunkt, rund 330.000
Anfragen im Mittel), aktiviert damit TOTP mit seinem Authenticator, bekommt die zehn
Recovery-Codes und sperrt den Eigentümer bis zum Admin-Reset aus. `enroll/start` ist seit LFH-1013
durch das Passwort geschützt; `enroll/finish` verließ sich darauf, dass nur der Starter das Secret
kennt, und das trägt nur, solange Raten nicht lohnt.

Daneben (AUTH-10): ein falsches Passwort an `enroll/start` und eine abgeschlossene Einrichtung
hinterlassen keine Zeile in `auth_audit`.

## Bediensicht

- Die Einrichtung des zweiten Faktors gilt **15 Minuten** ab „Zweiten Faktor einrichten“. Danach
  meldet „Bestätigen“: „Keine offene Einrichtung. Bitte neu beginnen.“
- Nach **fünf falschen Codes** ist die Einrichtung verworfen, mit derselben Meldung; auch ein
  danach richtiger Code aktiviert nichts. Vorher heißt es wie bisher „Code ungültig“.
- In der QR-Ansicht steht neben „Bestätigen“ der Knopf **„Neu beginnen“**: er schließt die
  QR-Ansicht und öffnet wieder die Passwortabfrage. Bisher kam man aus der QR-Ansicht nur durch
  Neuladen heraus.
- Im Zugangsprotokoll unter „Anmeldungen“ erscheinen **„Zweitfaktor aktiviert“** und
  **„Zweitfaktor-Einrichtung abgewiesen“** (falsches Passwort beim Start oder falscher Code beim
  Bestätigen).

## Ansätze

1. **Zähler aus `totp::schutz` mitbenutzen, Secret beim Erreichen der Schwelle löschen
   (gewählt).** Der Zähler ist schon atomar gegen gleichzeitige Anfragen gebaut
   (`versuch_beginnen` zählt vorab in einem `UPDATE`). Solange TOTP nicht aktiv ist, wirkt er an
   keiner anderen Stelle; die Anmeldung fragt erst nach Aktivierung nach dem Code.
2. **Eigener Zähler nur für die Einrichtung (verworfen).** Doppelte Mechanik für dieselbe Frage,
   eine zweite Spalte und ein zweiter Satz Nebenläufigkeitstests.
3. **Nur die Sperre je Quelle (`auth::rate_limit`) (verworfen).** Lässt sich mit wechselnden
   Adressen umgehen; genau deshalb gibt es `totp::schutz`.

Weitere Entscheidungen (abgestimmt am 30.11.2026):

- **Neustart räumt die Sperre (1a).** Ein `enroll/start` mit richtigem Passwort setzt
  `totp_fehlversuche = 0` und `totp_gesperrt_bis = NULL`. Der Eigentümer hat sich ausgewiesen und
  soll sofort neu einrichten können. Die Anmeldesperre berührt das nicht: `enroll/start` schreibt
  nur bei `totp_aktiviert = 0`. Verworfen: Sperre 15 Minuten stehen lassen.
- **Zwei Meldungen (2a).** „Code ungültig“, solange Versuche übrig sind; „Keine offene
  Einrichtung. Bitte neu beginnen.“ für nie begonnen, abgelaufen oder verworfen. Dass die
  Antwort verrät, ob ein Secret offen ist, ist bei fünf Versuchen wertlos, und der Eigentümer
  erfährt, was zu tun ist. Verworfen: eine Einheitsmeldung für alles.
- **Audit je Fehlcode (3a).** `zweitfaktor_einrichtung_abgewiesen` bei falschem Passwort in
  `enroll/start` und bei jedem falschen Code in `enroll/finish`, höchstens fünf je Secret.
  Verworfen: nur beim Verwerfen schreiben (der einzelne Fehlcode bliebe unsichtbar).
- **„Neu beginnen“ als Knopf (4a).** Kein neues Signal vom Server, die Meldung genügt.
  Verworfen: eigener Fehlergrund mit automatischem Rücksprung.

## Entwurf

### Backend

- **Migration `0401_totp_einrichtung.sql`** (nächste freie Nummer bei der Umsetzung):
  - `ALTER TABLE benutzer ADD COLUMN totp_einrichtung_seit TEXT` — UTC im Format `zeit::FORMAT`
    (ADR-0012), gesetzt von `enroll/start`, NULL ohne offene Einrichtung.
  - Umbau von `auth_audit` mit erweitertem `ereignis`-CHECK um `zweitfaktor_aktiviert` und
    `zweitfaktor_einrichtung_abgewiesen`, nach Muster 0169, aber mit Spalte `org_id` und Index
    `idx_auth_audit_org` aus 0191. Blatt-Umbau, deshalb ohne `-- no-transaction`
    (`migrations/AGENTS.md`).
- **`auth::audit::Ereignis`** bekommt `ZweitfaktorAktiviert` und
  `ZweitfaktorEinrichtungAbgewiesen`; Typ-Codegen neu erzeugen.
- **`totp::schutz`** bekommt `EINRICHTUNG_FRIST_SEKUNDEN = 15 * 60`.
- **`enroll/start`:**
  - Falsches Passwort → `auth_audit` `zweitfaktor_einrichtung_abgewiesen`, Anmeldeweg `passwort`.
    400, 403 und 429 schreiben nichts (wie beim Passwortwechsel).
  - Das bedingte `UPDATE` setzt zusätzlich `totp_einrichtung_seit = <jetzt>`,
    `totp_fehlversuche = 0`, `totp_gesperrt_bis = NULL`.
- **`enroll/finish`** in dieser Reihenfolge:
  1. Zustand lesen (`totp_secret`, `totp_aktiviert`, `totp_einrichtung_seit`). Aktiv → 422 wie
     bisher.
  2. Kein Secret, oder `totp_einrichtung_seit` fehlt oder liegt mehr als die Frist zurück →
     Secret und Zeitstempel löschen (falls vorhanden), 422 „Keine offene Einrichtung. Bitte neu
     beginnen.“ Ohne Audit: kein Code geprüft.
  3. `schutz::versuch_beginnen`. `false` (Sperre läuft) → Secret löschen, 422 wie in 2. Das
     deckt gleichzeitige Anfragen ab, die nach dem fünften Versuch eintreffen.
  4. Code prüfen. Falsch → Audit `zweitfaktor_einrichtung_abgewiesen` (Anmeldeweg `totp`). Hat
     dieser Versuch die Sperre begonnen (Zähler stand auf 4), Secret und Zeitstempel löschen und
     422 „Keine offene Einrichtung …“, sonst 422 „Code ungültig“.
  5. Richtig → in einer Transaktion (`write_retry!`) aktivieren, sofern Secret und Zeitstempel
     noch dieselben sind (bedingtes `UPDATE`, sonst 422 „Keine offene Einrichtung …“),
     `totp_einrichtung_seit = NULL`, Recovery-Codes speichern; danach `schutz::erfolg` und Audit
     `zweitfaktor_aktiviert` (Anmeldeweg `totp`).
- Admin-Reset (`routes::benutzer`) und die Stammdaten-Übernahme der Instanzkopplung löschen
  `totp_secret`; `totp_einrichtung_seit` läuft ohne Secret ins Leere (Schritt 2), muss dort also
  nicht mit.

### Frontend

- `EREIGNIS_TEXT` (`frontend/src/zugangsprotokoll/zugangsprotokollText.ts`):
  „Zweitfaktor aktiviert“, „Zweitfaktor-Einrichtung abgewiesen“.
- `ProfilPage`: Knopf „Neu beginnen“ neben „Bestätigen“ in der QR-Ansicht; setzt Einrichtung,
  Fehler und Formular zurück und öffnet den `TotpPasswortDialog`.
- Doku-Kommentar in `api/totp.ts` (`enrollFinish`) um Frist und Fehlversuche ergänzen.

### Doku

- `docs/betrieb/observability.md`, Tabelle der Auth-Audit-Ereignisse: zwei Zeilen.
- `docs/anwender/kapitel/zugangsprotokoll.md`, „Anmeldungen“: die zwei Ereignisse.
- `docs/anwender/kapitel/profil-sicherheit.md`, „Den zweiten Faktor einrichten“: Frist, fünf
  Versuche, „Neu beginnen“. Das Bild `zweiter-faktor.png` zeigt den neuen Knopf, wenn der
  Bildlauf es neu aufnimmt (Regeln `docs/anwender/AGENTS.md`).

## Nicht im Umfang

- Die Anmeldung mit aktivem TOTP (`totp/finish`) bleibt unverändert.
- Kein Aufräumlauf für alte offene Secrets im Scheduler: ein abgelaufenes Secret ist wirkungslos
  und wird beim nächsten `enroll/finish` oder `enroll/start` überschrieben.

## Tests

- Integration (`tests/totp_einrichtung.rs`):
  - Fünf falsche Codes → Secret ist NULL, ein danach richtiger Code scheitert mit 422.
  - Vier falsche Codes, dann der richtige → aktiviert.
  - Zeitstempel älter als 15 Minuten → richtiger Code scheitert, Secret ist NULL.
  - Neustart nach Verwerfen räumt Zähler und Sperre, der richtige Code aktiviert.
  - Gleichzeitige falsche Codes: höchstens fünf werden geprüft, danach ist das Secret weg.
  - `auth_audit`: Aktivierung schreibt `zweitfaktor_aktiviert`; falsches Passwort beim Start und
    falscher Code beim Bestätigen schreiben `zweitfaktor_einrichtung_abgewiesen`; 400 schreibt
    nichts.
- `jede_variante_passiert_den_db_check` (`src/auth/audit.rs`) und die Migrationstests in
  `src/db/tests.rs` decken die neuen Werte gegen den CHECK ab; Enum-Wire-Kontrakt
  (`tests/enum_wire_kontrakt.rs`).
- Frontend: `ProfilPage.test.tsx` — „Neu beginnen“ führt zurück zur Passwortabfrage;
  `zugangsprotokollText` per Typecheck (exhaustiver `Record`).
