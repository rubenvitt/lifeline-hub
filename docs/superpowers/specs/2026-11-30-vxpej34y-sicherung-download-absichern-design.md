# Sicherungs-Download absichern (LLH-2187)

Zunder: https://zunder.rubeen.dev/#/aufgabe/vxpej34y7q8z9oldsiipxcd8 · Route `entwurf` (E1, E2) ·
Weg abgestimmt am 30.11.2026 (1a, 2a, 3a, 4a).

## Absicht

`GET /api/backup` liefert eine Vollkopie der Datenbank (alle Orgs, Passwort-Hashes,
TOTP-Secrets, private Schlüssel, Gesundheitsdaten). Heute prüft die Route nur die
instanzweite System-Rolle, schreibt keine Spur, trägt kein `Cache-Control` und lässt sich per
Link von einer fremden Seite auslösen (Lax-Cookie bei Top-Level-Navigation). Security-Review
29.11.2026: DATEI-01/VERW-07 (mittel), DATEI-05/VERW-04 (niedrig).

## Ziele

- Ab der zweiten Org gibt es über HTTP keinen Klartext mehr.
- Jeder Download steht in der Admin-Spur; ohne Eintrag kein Download.
- Eine Navigation von fremder Seite (oder vom Nachbar-Port) erzeugt keine Kopie.
- Der dokumentierte Weg „URL im Browser öffnen“ und `curl` mit Cookie funktionieren weiter.
- Die bewusst instanzweiten Admin-Routen sind als Entscheidung nachlesbar.

## Nicht-Ziele

- Keine Betreiberrolle (eigene Folgeaufgabe auf dem Board).
- Keine allgemeine Herkunftsschicht für alle Routen (LLH-2190); der Helfer hier ist so
  geschnitten, dass LLH-2190 ihn übernehmen oder ersetzen kann.
- Kein Knopf in der Oberfläche.
- Archiv-Download nicht auf fail-closed umstellen (außerhalb des Auftrags; als Befund am Task
  vermerkt).

## Anti-Ziele

- Der Betreiber einer Ein-Org-Instanz verliert seinen Browserweg.
- Eine Sicherung entsteht (Platz und I/O in DB-Größe), bevor Herkunft, Rolle und Org-Zahl
  geprüft sind.

## Ansätze

| Frage | Gewählt | Verworfen |
| --- | --- | --- |
| Mehrere Orgs | **1a:** Klartext ab zweiter Org 403 mit Erklärung; mit `--backup-empfaenger` weiter verschlüsselt (öffnen kann nur der Schlüsselinhaber, also der Betreiber) | 1b immer ablehnen (nimmt dem Betreiber den Browserweg ohne Gewinn); 1c Betreiberrolle jetzt (Migration, Erststart, Oberfläche, erst nötig mit einem Weg zu mehreren Orgs) |
| Fremdes Auslösen | **2a:** GET bleibt; `Sec-Fetch-Site` muss, wenn vorhanden, `same-origin` oder `none` sein; fehlt der Kopf (curl, Skripte), ist es erlaubt | 2b POST plus Formular-Knopf (bricht den Doku-Weg, Formular-POST braucht dieselbe Prüfung) |
| Admin-Spur | **3a:** neue Aktion, fail-closed vor dem ersten Byte | 3b Fehler schlucken wie `admin_audit::schreibe` (verfehlt „jeder Download steht in der Spur“) |
| Doku | **4a:** neue ADR zu instanzweiten Admin-Routen | 4b nur ein Absatz in `src/AGENTS.md` |

## Entwurf

**Reihenfolge im Handler** (`src/routes/backup.rs`), alles vor `belegen()` und `VACUUM INTO`:

1. Herkunft: neuer Extractor `SameOriginRequest` in `src/extract.rs`. Liest
   `Sec-Fetch-Site`; `same-origin` und `none` lassen durch, fehlender Kopf auch, jeder andere
   Wert (`same-site`, `cross-site`, Unbekanntes) ergibt 403 `ForbiddenMit` mit Klartext
   („Die Sicherung lässt sich nur aus Lifeline Hub selbst oder per eingetippter Adresse
   abrufen“). Doc-Kommentar verweist auf LLH-2190. Kein Zustand, keine DB.
2. Rolle: `AdminUser` wie bisher, dazu `PeerIp` für die Spur.
3. Org-Zahl: `SELECT COUNT(*) > 1 FROM organisation`; bei `true` und leerem Empfänger
   403 `ForbiddenMit` („Diese Instanz trägt mehrere Organisationen. Über die Weboberfläche gibt
   es die Sicherung nur verschlüsselt (`--backup-empfaenger`); sonst per Befehl `backup` oder
   automatische Sicherung.“). Statuscode nach `src/AGENTS.md`, Statuscode-Konvention: es ist
   eine Berechtigungsgrenze, kein Konflikt.
4. Sperre belegen, Kopie erzeugen (unverändert).
5. **Admin-Spur, fail-closed:** nach erfolgreicher Kopie, vor dem Öffnen des Streams,
   `admin_audit::schreibe_tx` auf einer Verbindung aus dem Pool mit
   `AdminAktion::SicherungHeruntergeladen` und `Ziel::Sicherung(<Dateiname>)`. Scheitert das
   Schreiben: 500, Kopie und Sperre fallen mit dem Scope, kein Byte geht raus. Danach eine
   `tracing::info!`-Zeile mit Akteur-ID, Dateiname, verschlüsselt ja/nein (`schreibe_tx` loggt
   selbst nicht). Der Dateiname mit Zeitstempel wird einmal gebildet und für Spur und
   `Content-Disposition` benutzt; die Endung `.sqlite.age` zeigt in der Spur, ob verschlüsselt.
6. Antwort zusätzlich mit `Cache-Control: no-store`.

**Admin-Spur:**

- `AdminAktion::SicherungHeruntergeladen => "sicherung_heruntergeladen"` (`src/auth/admin_audit.rs`).
- `Ziel::Sicherung(&str)`: Name-Ziel ohne Benutzer, wie `Ziel::Archiv`.
- Migration `04xx_admin_audit_sicherung.sql`: Rebuild nach Muster 0392 (Blatt-Umbau in der
  Transaktion, kein `-- no-transaction`), CHECK-Liste = 0392 plus der neue Wert. Netz:
  `jede_aktion_passiert_den_db_check`, Enum-Wire-Kontrakt.
- Der Eintrag gehört zur Org des Admins (wie jeder Eintrag von `schreibe_tx`).
- Frontend: `AKTION_TEXT.sicherung_heruntergeladen = 'Sicherung heruntergeladen'` und
  `hasNamensziel` deckt die Aktion ab, damit der Dateiname als Ziel erscheint
  (`frontend/src/zugangsprotokoll/zugangsprotokollText.ts`, Test daneben). Generierte Typen
  nach `scripts/check-typ-codegen.sh` mitcommitten.

**ADR** (`docs/architektur/entscheidungen/ADR-<nächste>-…md`, `status: akzeptiert`):
Instanzweite Admin-Routen.

Bestandsaufnahme 30.11.2026 (rund 150 `AdminUser`-Handler gelesen): **19 Routen** wirken
instanzweit, keine prüft die Org-Zahl. Alle übrigen schneiden auf `admin.org_id`.

- Sicherung: `GET /api/backup`.
- Server: `GET /api/system/storage` (Datenträger).
- Anmeldewege: `PUT /api/auth/providers/{id}` (`auth_provider` ohne `org_id`).
- Karten, 16 Routen unter `/api/map/online-sources…` und `/api/map/offline-maps…`: globale
  Tabellen `karte_online_quelle`, `karte_offline_karte`, `karte_auto_aktualisierung`, Dateien in
  `karten_dir`, karten-service des Betreibers.

Regeln:

- MUST: Eine neue `AdminUser`-Route, die Daten oder Einstellungen aller Orgs berührt, legt fest,
  was sie bei mehr als einer Org tut (ablehnen oder einschränken), und kommt in die Liste der
  ADR-Herleitung bzw. eine Folge-ADR.
- MUST: `GET /api/backup` gibt ab zwei Orgs keinen Klartext aus.
- MUST: Eine GET-Route mit Wirkung (Kopie, Spur, Bauplatz) zieht `SameOriginRequest`, bis
  LLH-2190 eine allgemeine Schicht bringt.
- SHOULD: Bestandsrouten bekommen ihre Mehr-Org-Regel mit der Betreiberrolle (Folgeaufgabe);
  bis dahin gilt: Eine Instanz mit mehreren Orgs ist ohne Betreiberrolle nicht vorgesehen.

Die Bestandsrouten außer der Sicherung werden **hier nicht** umgebaut: Eine Regel, die sie
sofort bricht, wäre ein rot geborenes Gate (Wurzel-`AGENTS.md`, Qualitäts-Gates). Prüfung per
`verlange` auf `SameOriginRequest` und die Org-Zahl-Prüfung in `src/routes/backup.rs`.
`gilt_fuer`: `src/routes/backup.rs`, `src/routes/system.rs`, `src/routes/karte.rs`,
`src/routes/auth.rs`, `src/extract.rs`.

**Grenzfälle der Bestandsaufnahme, nicht Teil dieses Tasks** (als Aufgaben aufs Board):
Org-Routen vergeben die instanzweite `system_rolle=admin` ohne Mehr-Org-Prüfung
(`routes/benutzer.rs`); `GET /api/map/online-sources` zeigt Upstream-URLs samt API-Key jeder
Führungskraft; `GET /api/auth/providers/admin` und `…/auto-update` lesen instanzweite Daten mit
`darf_admin_bereich`.

**Doku:** `docs/betrieb/backup-restore.md` Variante A: verschlüsselt ab zweiter Org, Herkunft,
Admin-Spur; der nie gebaute „Backup herunterladen“-Link fliegt raus.

## Tests (in `tests/backup.rs`, je zuerst rot)

- Zweite Org, ohne Empfänger → 403, Meldung nennt den Grund, keine Kopie neben der DB.
- Zweite Org, mit Empfänger → 200, `.sqlite.age`.
- `Sec-Fetch-Site: cross-site` und `same-site` → 403, keine Kopie, kein Spur-Eintrag;
  `same-origin` und `none` → 200.
- Nach einem Download genau ein `admin_audit`-Eintrag `sicherung_heruntergeladen` mit Org des
  Admins und Dateiname als Ziel.
- Spur nicht schreibbar (Trigger, der `INSERT` in `admin_audit` abbricht) → 500, kein Body.
- `Cache-Control: no-store` gesetzt.
- Unit-Tests des Extractors in `src/extract.rs`.

## Dem Bauenden überlassen

Wortlaut der Fehlermeldungen im Detail, Slug und Nummer der ADR, Platz des Org-Zählens (inline
oder kleine Funktion), Form des Spur-Fehlertests.
