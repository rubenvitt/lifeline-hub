# Browserspeicher an die Instanz binden – Umsetzungsplan (LLH-2205)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Zunder: https://zunder.rubeen.dev/#/aufgabe/c7yx0mzvekxgo5hr211cb4uj

**Goal:** Jeder Satz im Browserspeicher trägt eine Speicherkennung der Instanz; Sätze fremder Instanz werden weder gesendet noch angezeigt.

**Architecture:** Der Server leitet aus `instanz_identitaet.kennung` eine Speicherkennung ab, liefert sie in `GET /api/auth/me` und prüft sie im neuen Kopf `X-Offline-Queue-Instanz`. Der Client behandelt (Benutzer-ID, Speicherkennung) als Identität, schreibt die Kennung in jedes neue Feld `instanz` (ohne neue IndexedDB-Version) und filtert beim Lesen im Code.

**Tech Stack:** Rust (axum, sqlx, sha2), React/TypeScript (idb, Vitest).

**Spec:** `docs/superpowers/specs/2026-12-02-c7yx0mzv-speicher-an-instanz-design.md`

## Global Constraints

- Speicherkennung = Hex(SHA-256(`"lifeline-speicher\0"` ‖ `kennung`)), die ersten **32** Hex-Zeichen, klein geschrieben.
- Nur in `MeAntwort` (`GET /api/auth/me`), **nicht** in `/api/shell` (`ShellInfo` bleibt).
- Kopf `X-Offline-Queue-Instanz`; fehlt er → wie bisher ok; weicht er ab → `AppError::OfflineQueueInstanzMismatch`, HTTP **412**.
- **Keine** neue IndexedDB-Version in `offline/queue.ts` und `etb/entwuerfe/entwurfStore.ts`; Feld `instanz` ohne Index.
- Keine Migration. ADR-Nummer **0128** (reserviert).
- Neue API-Bezeichner englisch (ADR-0085); der Feldname `speicher_kennung` folgt dem bestehenden deutschen `MeAntwort` und ist keine neue Route.
- Keine Erklärsätze in der UI (Regel `ui-text-erklaert-nie-bedienung`); Anzeige „nicht zugeordnet“ bleibt wie sie ist.
- Vorgemerkte Einträge dürfen durch das Update nicht verloren gehen.

## Review Focus

1. Update mitten in der Offline-Phase: Zeilen ohne `instanz` aus der Zeit vor dem Update werden bei der ersten online bestätigten Sitzung ihres Benutzers übernommen und gesendet, nicht als „nicht zugeordnet“ verworfen → Test in Task 3.
2. Offline-Start ohne `/me`: Identität kommt aus dem Lagebild-Kopf; ein Kopf ohne Kennung (Altbestand) gilt einmalig als eigen, das Vormerken geht weiter → Test in Task 4.
3. Alter Tab ohne Update neben neuem Tab: der alte schreibt Zeilen ohne `instanz`, der neue darf sie bei gleicher Benutzer-ID übernehmen, ohne `VersionError` → Test in Task 3 (Zeile ohne Feld nach Übernahme gelesen).
4. Instanzwechsel während des Sendens: Server antwortet 412, Zeile bleibt liegen, keine Abmeldung, kein Endlos-Senden → Test in Task 3 (412 → Zeile bleibt, nächster Lauf wählt sie nicht aus, weil Kennung fremd).
5. Wiederherstellung aus Sicherung: gleiche `kennung` → gleiche Speicherkennung über Neustarts → Rust-Test in Task 1.

---

### Task 1: Server – Speicherkennung in `/me` und Prüfung im Queue-Kopf

**Files:**
- Modify: `src/instanz/identitaet.rs` (Funktion), `src/instanz/mod.rs` (OnceLock), `src/main.rs:~280`
- Modify: `src/routes/auth.rs` (`MeAntwort`, `me`-Handler), `src/routes/support.rs`, `src/error.rs`
- Modify: `frontend/src/api/types.generated.ts`, `openapi.json` über den vorhandenen Codegen (`AGENTS.md` nennt den Befehl)
- Test: Unit-Test in `identitaet.rs`; Integrationstest in `tests/` neben den vorhandenen `auth`/Offline-Queue-Tests

**Interfaces:**
- Produces: `pub fn speicher_kennung(kennung: &str) -> String` (rein); `pub fn set_speicher_kennung(String)` / `pub fn speicher_kennung_aktuell() -> Option<&'static str>` im Muster `instanz::set_name`/`name()`.
- Produces: `MeAntwort.speicher_kennung: String`; Kopf-Konstante `OFFLINE_QUEUE_INSTANZ_HEADER = "x-offline-queue-instanz"`.
- Produces: `AppError::OfflineQueueInstanzMismatch` → 412, Fehlercode-Text englisch/maschinenlesbar wie bei `OfflineQueueBenutzerMismatch`.

- [x] Unit-Test: `speicher_kennung("00000000-0000-4000-8000-000000000000")` hat Länge 32, ist Hex-klein, ist deterministisch und ≠ Eingabe; erwarteten Wert einmal mit `printf 'lifeline-speicher\0%s' … | sha256sum | cut -c1-32` bestimmen und fest eintragen.
- [x] Implementieren; in `main.rs` direkt nach `load_or_create` setzen.
- [x] `me`-Handler: Wert aus dem OnceLock; ist er nicht gesetzt (Tests ohne `main`), `load_or_create(&pool)` lesen und daraus ableiten (die Kennung liegt in der DB, das Ergebnis ist dasselbe). Gleiche Rückfallregel in `fordere_offline_queue_benutzer`, das dafür keinen Pool hat: ist der OnceLock leer, wird der Instanz-Kopf **nicht** geprüft. Test-Setup (`tests/`-Helfer, der den Server baut) setzt den OnceLock aus der Test-DB, damit die 412-Prüfung testbar ist; wenn das OnceLock prozessweit über Tests kollidiert, stattdessen die Kennung im `AppState` ablegen (Entscheidung beim Bauen, Signatur der 26 Aufrufer bleibt).
- [x] Integrationstests: (a) `GET /api/auth/me` enthält `speicher_kennung` mit 32 Zeichen; zweimal Server mit derselben DB bauen → gleicher Wert. (b) Queue-Anfrage (z. B. ETB-Eintrag mit `X-Offline-Queue-Benutzer-Id`) mit fremdem `X-Offline-Queue-Instanz` → 412, nichts geschrieben. (c) ohne Instanz-Kopf → wie bisher 2xx.
- [x] Codegen laufen lassen, `types.generated.ts`/`openapi.json` committen.
- [x] `cargo test` gezielt (Unit + neue Integrationstests + bestehende `auth`-Tests), `cargo clippy -p lifeline-hub -- -D warnings`.
- [x] Commit `feat(offline): Speicherkennung der Instanz in /me und Queue-Kopf (LLH-2205)`.

### Task 2: Client – Identität aus Benutzer-ID und Speicherkennung

**Files:**
- Modify: `frontend/src/api/client.ts` (Option + Kopf), `frontend/src/auth/AuthContext.tsx` (~Z. 305, 401, 411, 489), `frontend/src/components/erfassungsSitzung.ts:72`
- Test: vorhandene `AuthContext`-Tests und `erfassungsSitzung`-Tests erweitern

**Interfaces:**
- Consumes: `MeAntwort.speicher_kennung` (Task 1).
- Produces: Client-Option `offlineQueueInstanz?: string` neben `offlineQueueBenutzerId`; `OFFLINE_QUEUE_INSTANZ_HEADER = 'X-Offline-Queue-Instanz'`, gesetzt nur, wenn die Option da ist.
- Produces: Helfer `gleicheIdentitaet(a, b): boolean` für `{ id: number; speicher_kennung?: string }` (fehlende Kennung auf **einer** Seite = Altbestand, zählt als gleich; beide vorhanden und verschieden = ungleich). Ort: neben `AuthContext` oder `offline/` – Entscheidung beim Bauen.

- [x] Tests: gleiche ID + andere Kennung → Benutzerkonflikt (vorhandener Dialog); zweiter Tab übernimmt Anmeldung nur bei gleicher Identität; behaltene Formularwerte `lfh:erfassung:*` gehen bei anderer Kennung nicht über.
- [x] Alle „derselbe Benutzer?“-Vergleiche auf `gleicheIdentitaet` umstellen.
- [x] `client.ts`: Kopf setzen; Kommentar dort um die Instanzbindung ergänzen.
- [x] Vitest der berührten Dateien grün; Commit `feat(offline): Identität aus Benutzer und Instanz im Client (LLH-2205)`.

### Task 3: Warteschlange – Feld `instanz`, Filter, Altbestand, Kopf beim Senden

**Files:**
- Modify: `frontend/src/offline/queue.ts`, `frontend/src/offline/schreiben.ts`, `frontend/src/offline/useOfflineSync.ts`, `frontend/src/App.tsx:269`, `frontend/src/geraete/…/GeraeteLayout.tsx:~497` (Aufrufer von `useOfflineSync`/`abgleichFuer`), ETB-Senden (wo `offlineQueueBenutzerId` für ETB gesetzt wird)
- Test: `frontend/src/offline/queue.test.ts`, `useOfflineSync.test.tsx` (vorhandene erweitern)

**Interfaces:**
- Consumes: `gleicheIdentitaet`, `offlineQueueInstanz` (Task 2).
- Produces: `instanz?: string` an `AusstehendeSchreibaktion`, `AusstehenderEintrag`, `PersonErfassungsQuittung` (abgelehnte erben). Einreihen-Funktionen (`queueEinreihen`, `schreibaktionEinreihen`, Quittung schreiben) bekommen die Kennung als Parameter und schreiben sie. Lade-Funktionen (`queueLaden`, `queueAlleLaden`, `schreibaktionenLaden`, `abgelehntLaden`, `schreibaktionenAbgelehntLaden`, `personErfassungsQuittungenLaden`, `queueZaehlerLaden`) bekommen `instanz: string` und liefern nur Zeilen mit `instanz === instanz`.
- Produces: `queueAltbestandUebernehmen(benutzerId: number, instanz: string): Promise<number>` – setzt bei Zeilen dieses Benutzers **ohne** `instanz` das Feld; aufgerufen nach online bestätigtem `/me` (nicht im Offline-Start).
- Produces: `queueNichtZugeordnetZaehlen(instanz?: string)` zählt Zeilen ohne `benutzer_id` **plus** Zeilen mit gesetzter, fremder `instanz` (Zeilen ohne `instanz`, aber mit Benutzer, zählen nicht – sie warten auf ihre Übernahme). `queueNichtZugeordnetAlleVerwerfen(instanz?: string)` verwirft dieselbe Menge.
- Produces: `rebindQueueKonten(von, nach, instanz)` nimmt nur Zeilen mit `instanz === instanz` oder ohne `instanz` und setzt dabei `instanz`.
- Produces: `useOfflineSync(identitaet?: { benutzerId: number; instanz: string })`; `abgleichFuer(benutzer, ruht)` liefert dieses Objekt (Benutzer aus `/me` bzw. Lagebild-Kopf). Beim Senden: `offlineQueueInstanz` = Kennung der Zeile.

- [x] Tests: Zeile fremder Kennung wird nicht gesendet und zählt als „nicht zugeordnet“; „verwerfen“ löscht sie; Altzeile (über `queueLegacyEinreihenFuerTests`-Muster ohne `instanz` mit Benutzer-ID) wird nach `queueAltbestandUebernehmen` geladen und gesendet; 412 auf eine Zeile → Zeile bleibt, Abgleich ruht nicht dauerhaft; `rebindQueueKonten` lässt Zeilen fremder Kennung liegen; Quittungen fremder Instanz werden nicht geliefert.
- [x] Umsetzen; Kommentar `queue.ts:57` („`benutzer.id` ist datenbankweit eindeutig …“) auf die Instanzbindung korrigieren; Kopfkommentar „keine neue Version“ mit Grund (alte Tabs, `registerType: 'prompt'`).
- [x] Vitest `src/offline` grün; Commit `feat(offline): Warteschlange an die Instanz gebunden (LLH-2205)`.

### Task 4: Entwürfe, Lagebild-Kopf, Gerätekonten

**Files:**
- Modify: `frontend/src/etb/entwuerfe/entwurfStore.ts`, `frontend/src/offline/lagebildSpeicher.ts` (Typ `BenutzerAnzeige` Z. 28, `wennEigen` Z. 117), `frontend/src/offline/fruehereKopplung.ts`
- Test: vorhandene Tests dieser Dateien erweitern

**Interfaces:**
- Consumes: `gleicheIdentitaet`, `rebindQueueKonten(von, nach, instanz)` (Task 3).
- Produces: `EtbEntwurf.instanz?: string`; Entwurf-Lesefunktionen bekommen `instanz` und liefern nur eigene; `entwuerfeAufraeumen(benutzerId, jetzt, instanz)` übernimmt Entwürfe des Benutzers ohne `instanz`.
- Produces: `wennEigen(benutzerId, instanz, schreiben)`; fremder Kopf (Kennung gesetzt und anders) wird verworfen wie bei anderem Benutzer; Kopf ohne Kennung gilt einmalig als eigen und bekommt sie beim nächsten Schreiben.
- Produces: Einträge in `lifeline-hub.geraet-konten` tragen `instanz`; Einträge ohne `instanz` gelten als Altbestand (übernehmbar); Anzeige „Kopplung beendet“ zählt weiter alle.

- [x] Tests: Entwurf fremder Instanz unsichtbar; Altentwurf wird übernommen; fremder Lagebild-Kopf wird verworfen; Kopf ohne Kennung bleibt für Offline-Start nutzbar; Gerätekonto fremder Instanz wird bei der Übernahme ignoriert.
- [x] Umsetzen; Vitest der berührten Ordner grün; Commit `feat(offline): Entwürfe, Lagebild und Gerätekonten an die Instanz gebunden (LLH-2205)`.

### Task 5: Doku und Regel

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0128-browserspeicher-ist-an-die-instanz-gebunden.md` (Aufbau wie ADR-0127; Index in `09-architekturentscheidungen.md` nachziehen, falls dort gelistet)
- Modify: `frontend/src/offline/AGENTS.md`, `frontend/src/etb/AGENTS.md`, `docs/betrieb/backup-restore.md`, `docs/betrieb-webauthn.md`, `docs/betrieb/packaging.md:~188`

- [x] ADR: Kennung, Ableitung, Wiederherstellung (Kennung bleibt → Nachsenden), Klon (Identität neu erzeugen), Altbestand-Übernahme, Restrisiko ID-Neuvergabe → Folgeaufgabe UUID je Konto; Verweis ADR-0018 (bleibt unverändert).
- [x] AGENTS-Regeln: neue Browserspeicher tragen die Kennung; keine IndexedDB-Versionssprünge dafür.
- [x] Betriebsdoku: Restore behält Kennung, Klon muss `instanz_identitaet` neu erzeugen (Befehl/Vorgehen aus dem Code ablesen); Passkey-Hinweis; mehrere ELW unter gleicher Origin abgesichert.
- [x] `./scripts/check-all.sh --nur schnell` (ADR-/Doku-Wächter) grün; Commit `docs(offline): ADR-0128 Browserspeicher an die Instanz gebunden (LLH-2205)`.
