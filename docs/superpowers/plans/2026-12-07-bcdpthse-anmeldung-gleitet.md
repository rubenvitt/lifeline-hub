# Anmeldung gleitet bis zur Höchstdauer — Implementation Plan (LLH-2322)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine benutzte Personensitzung gleitet (Leerlauf 7 Tage) bis zu einer Höchstdauer von 30 Tagen; die Oberfläche warnt 24 h und 1 h vor der Höchstdauer und erneuert die Anmeldung ohne Seitenverlust.

**Architecture:** Neue Spalte `session.hoechstens_bis`; das Gleiten fährt im bestehenden 5-Minuten-`UPDATE` von `zuletzt_gesehen_at` mit. `/me` nennt die Höchstdauer, der Client rechnet daraus die Vorwarnung und öffnet `AnmeldeFormular` in einem schließbaren Dialog. Eine neue Anmeldung derselben Person im Browser löscht deren alte Sitzung.

**Tech Stack:** Rust (axum, sqlx/SQLite), React + TypeScript (antd, TanStack Query), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-bcdpthse-anmeldung-gleitet-design.md` (freigegeben 07.12.2026, alle Entscheidungen D1–D11 abgenickt).

## Global Constraints

- `LEERLAUF_TAGE = 7`, `HOECHSTDAUER_TAGE = 30` (Personensitzung), `GERAET_COOKIE_TAGE = 7` (Cookie gekoppelter Geräte und Helfer, unverändert lang).
- Vorwarnung ab **24 h** und ab **1 h** vor `hoechstens_bis`; `/app-anmeldung` verlangt eine frische Anmeldung, wenn `hoechstens_bis` der Browser-Sitzung in **weniger als 24 h** liegt.
- Zeitpunkte UTC im Format `zeit::FORMAT` (`%Y-%m-%d %H:%M:%S`), Anzeige nur über `frontend/src/anzeige/` (ADR-0012).
- Gerätesitzungen (`kopplung_id IS NOT NULL`) gleiten nie, haben `hoechstens_bis = NULL`, bekommen kein `sitzung_endet_spaetestens` und keine Vorwarnung.
- Bezeichner: Fachbegriffe deutsch, Technik englisch (Wurzel-`AGENTS.md`); neues Wire-Feld in `MeAntwort` deutsch: `sitzung_endet_spaetestens`.
- UI-Texte ohne Anrede (`frontend/AGENTS.md`, „Anrede“).
- Migration anhängen, Nummer größer als jede auf `origin/alpha` (`migrations/AGENTS.md`); Stand heute: `0433`.
- Nach der DTO-Änderung `scripts/check-typ-codegen.sh` und beide generierten Dateien mitcommitten.
- Commit-Body: `Zunder: https://zunder.rubeen.dev/#/aufgabe/bcdpthsedoglh3lp2kuq164a`.

## Review Focus

1. **Gleiten verkürzt nie:** Eine Sitzung, deren `expires_at` schon später liegt als `jetzt + 7 Tage` (darf nicht vorkommen, aber Uhrsprung am Server), wird durch das Gleiten nicht verkürzt → Test in Task 1 (`gleiten_verkuerzt_nie`).
2. **Erneuern in Tab A, Tab B daneben offen:** Die alte Sitzung wird gelöscht, Tab B bekommt bei der nächsten Anfrage das neue Cookie mit; zeigt B trotzdem „Sitzung beendet“, löst die `/me`-Prüfung es auf (dieselbe Person). → e2e in Task 8 mit zweitem Tab.
3. **Geräteuhr falsch:** Die Vorwarnung rechnet mit `Date.now() + useServeruhrVersatz()`, nicht mit der rohen Geräteuhr → Unit-Test der reinen Funktion in Task 6 mit Versatz.
4. **Tab lange verdeckt/Gerät im Ruhezustand über die Schwelle hinweg:** Die Stufe wird aus der Uhr bei jedem Takt neu gerechnet, nicht hochgezählt; der 1-h-Hinweis erscheint auch, wenn der Tab erst nach der Schwelle wieder sichtbar wird → Test in Task 6 (Uhr springt von 2 h auf 30 min).
5. **Anmeldung einer anderen Person im Erneuern-Dialog:** Seite lädt neu, nichts von A wird im laufenden Baum übernommen → Test in Task 5.

---

### Task 1: Schema, Anlegen mit Höchstdauer, Gleiten

**Files:**
- Create: `migrations/0436_session_hoechstens_bis.sql`
- Modify: `src/auth/session.rs` (Konstanten Z. 87–95, `anlegen_mit`, `einfuegen`, `sitzung_aus_token`, Tests ab Z. 1005)

**Interfaces:**
- Produces: `pub const LEERLAUF_TAGE: i64 = 7;`, `pub const HOECHSTDAUER_TAGE: i64 = 30;` in `session.rs`; `SITZUNG_TAGE` entfällt. `einfuegen(…, hoechstens_basis: &str, hoechstens_versatz: &str)` setzt `hoechstens_bis = datetime(basis, versatz)` und `expires_at = min(datetime('now', '+7 days'), hoechstens_bis)`.

- [ ] **Step 1: Migration schreiben**

`ALTER TABLE session ADD COLUMN hoechstens_bis TEXT;` und `UPDATE session SET hoechstens_bis = expires_at WHERE kopplung_id IS NULL;` (Bestand nicht verlängern; Geräte bleiben `NULL`). Kommentar mit LLH-2322 und Verweis auf das Design-Doc.

- [ ] **Step 2: Failing Tests in `session.rs` schreiben**

- `neue_sitzung_laeuft_nach_leerlauf_und_hat_hoechstdauer` (ersetzt `sitzung_laeuft_nach_sitzung_tagen_ab`): nach `anlegen` gilt `julianday(expires_at) - julianday('now') ≈ 7` und `julianday(hoechstens_bis) - julianday('now') ≈ 30` (Toleranz 0,01; Literale 7 und 30 bewusst, wie bisher).
- `benutzung_schiebt_ende_im_takt`: Sitzung anlegen, `expires_at` auf `now+1 day` und `zuletzt_gesehen_at` auf `now-10 minutes` setzen, `sitzung_aus_token` aufrufen → `expires_at ≈ now+7 days`.
- `benutzung_im_takt_schreibt_nichts`: `zuletzt_gesehen_at = now-1 minute`, `expires_at = now+1 day` → nach `sitzung_aus_token` unverändert `≈ 1 day`.
- `gleiten_endet_an_der_hoechstdauer`: `hoechstens_bis = now+2 days`, `zuletzt_gesehen_at` veraltet → `expires_at ≈ 2 days`.
- `gleiten_verkuerzt_nie`: `expires_at = now+9 days`, `hoechstens_bis = now+20 days`, veraltet → `expires_at` bleibt `≈ 9 days`.
- `geraetesitzung_gleitet_nicht`: Gerätesitzung über `anlegen_geraet` mit Ende `now+1 day`, veraltet, `kopplung_id` gültig (Muster der bestehenden Gerätetests) → `expires_at` bleibt `≈ 1 day`, `hoechstens_bis IS NULL`.
- Die Bestandsmigration (`hoechstens_bis = expires_at`) bekommt keinen eigenen Test: ein reines `UPDATE`, das der Review liest.

- [ ] **Step 3: Tests laufen lassen, rot**

Run: `cargo test --lib auth::session::tests`
Expected: FAIL (Spalte/Konstanten fehlen).

- [ ] **Step 4: Implementieren**

`anlegen_mit` ruft `einfuegen(…, "now", "+30 days")`. Das `UPDATE` in `sitzung_aus_token` wird zu
`UPDATE session SET zuletzt_gesehen_at = datetime('now'), expires_at = max(expires_at, min(datetime('now', ?), COALESCE(hoechstens_bis, expires_at))) WHERE token_hash = ? AND kopplung_id IS NULL` plus ein zweites, unverändertes `UPDATE` nur von `zuletzt_gesehen_at` für Gerätesitzungen — oder **ein** `UPDATE` mit `CASE WHEN kopplung_id IS NULL …`; Wahl beim Umsetzer, Hauptsache ein Schreibvorgang. Doc-Kommentare (Z. 92–97, 142–145) auf Leerlauf/Höchstdauer umschreiben, Verweis auf ADR aus Task 9.

- [ ] **Step 5: Tests grün**

Run: `cargo test --lib auth::session::tests`
Expected: PASS

- [ ] **Step 6: Commit** (`feat: Sitzung gleitet bis zur Höchstdauer (LLH-2322)`)

---

### Task 2: Cookies und App-Code erben die Höchstdauer

**Files:**
- Modify: `src/auth/session.rs` (`SitzungEnde`, `ende_lebender_sitzung`, `anlegen_bis`)
- Modify: `src/routes/auth.rs` (`session_cookie` Z. 32–52, `app_code_einloesen` um Z. 2740–2755, Cookie-Tests um Z. 2784)
- Modify: `src/routes/geraet.rs:531`, `src/routes/helfer.rs:542`, `src/routes/helfer_geraet.rs:676`
- Test: `tests/app_anmeldung.rs`

**Interfaces:**
- Consumes: Task 1 (`hoechstens_bis`, `HOECHSTDAUER_TAGE`).
- Produces: `pub struct SitzungEnde { pub hoechstens_bis: String, pub rest_sekunden: i64 }` (Rest bis `hoechstens_bis`); `pub async fn anlegen_bis(pool, benutzer_id, geraet, anmeldeweg, hoechstens_bis: &str) -> Result<String, AppError>` (setzt `hoechstens_bis` = Argument, `expires_at = min(now+7d, Argument)`); `pub(crate) fn session_cookie(token, secure)` mit `Max-Age = HOECHSTDAUER_TAGE`; `pub(crate) fn geraet_session_cookie(token, secure)` mit `GERAET_COOKIE_TAGE = 7` (Konstante in `routes/auth.rs`).

- [ ] **Step 1: Failing Tests**

- `routes/auth.rs` Cookie-Test: `session_cookie(..).max_age() == Some(Duration::days(30))`, `geraet_session_cookie(..).max_age() == Some(Duration::days(7))`.
- `tests/app_anmeldung.rs`: bestehende Tests, die „endet mit der ausstellenden“ prüfen, auf `hoechstens_bis` umstellen. Neu: `eingeloeste_sitzung_erbt_hoechstdauer_und_gleitet_selbst` — ausstellende Sitzung mit `hoechstens_bis = now+3 days`, `expires_at = now+2 days`; nach dem Einlösen hat die neue Sitzung `hoechstens_bis` gleich der ausstellenden und `expires_at ≈ min(now+7d, now+3d) = now+3 days`; Cookie-`Max-Age` ≈ 3 Tage. Neu: `kette_verlaengert_die_hoechstdauer_nicht` — aus der eingelösten Sitzung einen zweiten Code ausstellen und einlösen → `hoechstens_bis` unverändert.

- [ ] **Step 2: rot** — Run: `cargo test --test app_anmeldung` und `cargo test --lib routes::auth::tests` → FAIL.

- [ ] **Step 3: Implementieren**

`ende_lebender_sitzung` liest `COALESCE(hoechstens_bis, expires_at)` und rechnet den Rest bis dorthin. `app_code_einloesen` übergibt `ende.hoechstens_bis`. Die drei Geräte-/Helfer-Stellen rufen `geraet_session_cookie`. Kommentare an `session_cookie`/`session_cookie_fuer` (LFH-779): Cookie lebt bis zur Höchstdauer; endet die Sitzung früher (Leerlauf, Widerruf), läuft es in eine 401.

- [ ] **Step 4: grün** — dieselben Kommandos → PASS.

- [ ] **Step 5: Commit** (`feat: App-Anmeldung erbt die Höchstdauer, Cookie bis zur Höchstdauer (LLH-2322)`)

---

### Task 3: Neue Anmeldung derselben Person ersetzt ihre alte Browser-Sitzung

**Files:**
- Modify: `src/auth/session.rs` (neue Funktion)
- Modify: `src/routes/auth.rs` (Handler `login` Z. ~401, `passwort_festlegen` Z. ~866, OIDC-Callback Z. ~1298, Passkey Z. ~1858 und ~2033, TOTP Z. ~2468)
- Test: `tests/sitzungen.rs`

**Interfaces:**
- Produces: `pub async fn loeschen_wenn_von(pool: &SqlitePool, token: &str, benutzer_id: i64) -> Result<Option<String>, AppError>` — löscht nur eine Personensitzung (`kopplung_id IS NULL`) dieses Benutzers, liefert die Kennung. In `routes/auth.rs`: `async fn replace_sitzung_cookie(state: &AppState, jar: CookieJar, benutzer_id: i64, token: String, secure: bool) -> Result<CookieJar, AppError>` — liest das alte Cookie, ruft `loeschen_wenn_von`, meldet die Kennung an `state.live.melde_sitzung_ende`, setzt `session_cookie(token, secure)`.

- [ ] **Step 1: Failing Tests in `tests/sitzungen.rs`**

- `neue_anmeldung_derselben_person_beendet_ihre_alte_sitzung`: Login, Cookie merken, erneut per Passwort-Login mit diesem Cookie → Sitzungsliste hat **eine** Zeile, alter Token liefert 401 auf `/api/auth/me`.
- `neue_anmeldung_einer_anderen_person_laesst_die_alte_stehen`: Login A, dann Login B mit A-Cookie → A-Token gilt weiter (`/me` mit A-Token = 200, A).
- `passwort_festlegen` bekommt keinen eigenen Test: das Einmalpasswort beendet vorher ohnehin jede Sitzung der Person, ein altes Cookie derselben Person lässt sich dort nicht herstellen. Dass alle sechs Wege den Helfer nutzen, belegt die Grep-Prüfung in Step 4.

- [ ] **Step 2: rot** — Run: `cargo test --test sitzungen` → FAIL.

- [ ] **Step 3: Implementieren** — alle sechs `jar.add(session_cookie(token, secure))` der Personenwege durch `replace_sitzung_cookie(&state, jar, benutzer.id, token, secure).await?` ersetzen.

- [ ] **Step 4: grün + Grep**

Run: `cargo test --test sitzungen` → PASS. Run: `grep -n "jar.add(session_cookie" src/routes/auth.rs` → nur noch innerhalb von `replace_sitzung_cookie`.

- [ ] **Step 5: Commit** (`feat: neue Anmeldung ersetzt die alte Sitzung derselben Person (LLH-2322)`)

---

### Task 4: `/me` nennt die Höchstdauer

**Files:**
- Modify: `src/auth/session.rs` (neue Funktion), `src/routes/auth.rs` (`me` Z. 530–572, `MeAntwort` Z. 577–597)
- Modify (generiert): die beiden Dateien aus `scripts/check-typ-codegen.sh` (u. a. `frontend/src/api/types.generated.ts`)
- Test: `tests/auth.rs` (oder `tests/sitzungen.rs`, wo `/me` schon geprüft wird)

**Interfaces:**
- Produces: `pub async fn hoechstens_bis_zu(pool, kennung: &str) -> Result<Option<String>, AppError>` (nur `kopplung_id IS NULL`); `MeAntwort.sitzung_endet_spaetestens: Option<String>` mit `#[serde(skip_serializing_if = "Option::is_none")]` und Doc-Kommentar (LLH-2322).

- [ ] **Step 1: Failing Tests** — `me_nennt_die_hoechstdauer_der_sitzung` (Login → `/me` hat `sitzung_endet_spaetestens` gleich `hoechstens_bis` aus der DB); `me_eines_geraets_nennt_keine_hoechstdauer` (Gerätesitzung → Feld fehlt).
- [ ] **Step 2: rot** — Run: `cargo test --test auth me_` → FAIL.
- [ ] **Step 3: Implementieren**, dann `scripts/check-typ-codegen.sh` laufen lassen und Ausgabe übernehmen.
- [ ] **Step 4: grün** — Run: `cargo test --test auth me_` und `scripts/check-typ-codegen.sh` → PASS / „aktuell“.
- [ ] **Step 5: Commit** (`feat: /me nennt die Höchstdauer der Sitzung (LLH-2322)`)

---

### Task 5: AuthContext — Erneuern derselben Person im laufenden Baum

**Files:**
- Modify: `frontend/src/auth/AuthContext.tsx` (`angemeldet` Z. ~618, `aktualisiere` Z. ~697)
- Test: `frontend/src/auth/AuthContext.erneuern.test.tsx` (neu, Muster `AuthContext.unterbrechung.test.tsx`)

**Interfaces:**
- Consumes: `benutzer.sitzung_endet_spaetestens?: string` (aus Task 4 über `SitzungsBenutzer`).
- Produces: keine neue API; `login`, `aktualisiere`, `passwortFestlegen` verhalten sich bei angemeldetem Tab so: dieselbe Identität (`gleicheIdentitaet`) → übernehmen **ohne** Räumen, dazu `meldeSitzungWiederhergestellt()`, `queryClient.invalidateQueries(undefined, { cancelRefetch: false })`, `pushKanal().abgleichen(b.id, { nurBeiBedarf: true })`; eine andere Identität bei gesetztem `benutzerRef.current` → wie der Andere-Person-Zweig in `unterbrechungAufloesen` (`geraetTabRaeumen`, `meldeAuthWechsel`, `seiteNeuLaden`). Web-Push-Abgleich läuft nach **jedem** Anmeldeabschluss (D10), auch ohne Wechsel der `benutzerId`.

- [ ] **Step 1: Failing Tests**
  - `erneuern derselben Person räumt weder Lagebild noch Gerätedaten`: angemeldet als A, `login` als A → `lagebildLoeschen`/`geraetRaeumen` nicht gerufen, `invalidateQueries` gerufen, `meldeSitzungWiederhergestellt` gerufen.
  - `erneuern gleicht Web Push ab`: `pushKanal().abgleichen` mit A gerufen.
  - `andere Person im Erneuern lädt die Seite neu`: angemeldet als A, `login` liefert B → `seiteNeuLaden` gerufen, `benutzer` bleibt A.
- [ ] **Step 2: rot** — Run: `mise exec -- pnpm -C frontend exec vitest run src/auth/AuthContext.erneuern.test.tsx` → FAIL.
- [ ] **Step 3: Implementieren** (gemeinsamer Helfer für `angemeldet` und `aktualisiere`, keine Kopie).
- [ ] **Step 4: grün** — dasselbe Kommando plus `vitest run src/auth/` → PASS (keine Regression der Unterbrechungstests).
- [ ] **Step 5: Commit** (`feat: Erneuern derselben Person ohne Räumen (LLH-2322)`)

---

### Task 6: Vorwarnung und Erneuern-Dialog

**Files:**
- Create: `frontend/src/auth/anmeldungEndet.ts` (reine Funktion + Store), `frontend/src/auth/anmeldungEndet.test.ts`
- Create: `frontend/src/auth/AnmeldungEndetHinweis.tsx` (Kopfhinweis), `frontend/src/auth/SitzungErneuernDialog.tsx` (1-h-Hinweis und Anmeldedialog), je mit `.test.tsx`
- Modify: `frontend/src/App.tsx` (Dialog neben `<SitzungBeendetDialog />`, Z. 318), `frontend/src/components/AppLayout.tsx` und `frontend/src/einsatz/EinsatzLayout.tsx` (Hinweis im Kopf rechts, neben der Sync-Anzeige)

**Interfaces:**
- Consumes: `benutzer.sitzung_endet_spaetestens`, `useServeruhrVersatz()` (`offline/useServeruhrVersatz.ts`), `alsZeitpunkt`/`tagUndUhrzeit` (`anzeige/`), `AnmeldeFormular`, `useAuth().login/aktualisiere` (Task 5).
- Produces: `export type AnmeldungEndetStufe = 'keine' | 'bald' | 'gleich';` `export function anmeldungEndetStufe(endetUtc: string | null | undefined, jetztMs: number): AnmeldungEndetStufe` (`bald` ab ≤ 24 h, `gleich` ab ≤ 1 h, `keine` bei fehlendem Wert, Gerät oder schon vorbei); `export const BALD_MS = 24 * 3_600_000`, `GLEICH_MS = 3_600_000`; `export function oeffneErneuern(): void` und `export function useErneuernOffen(): [boolean, (offen: boolean) => void]` (Store per `useSyncExternalStore`, Muster `live/liveStatusStore.ts`).

- [ ] **Step 1: Failing Tests**
  - `anmeldungEndet.test.ts`: 25 h → `keine`; 24 h → `bald`; 61 min → `bald`; 60 min → `gleich`; vorbei → `keine`; `undefined` → `keine`; Versatz: `jetztMs = geraet + versatz` wird vom Aufrufer gebildet, Test prüft den Aufrufer in `AnmeldungEndetHinweis.test.tsx` mit Versatz +2 h (Gerät meint 3 h, Server 1 h → `gleich`).
  - `AnmeldungEndetHinweis.test.tsx`: Stufe `bald` zeigt „Anmeldung endet …“ mit Zeit in Anzeigezone und Knopf „Erneuern“; Klick ruft `oeffneErneuern`; Gerät (`benutzer.geraet` gesetzt) und Unterbrechung zeigen nichts; Uhr springt von 2 h auf 30 min (Review Focus 4) → Stufe `gleich` beim nächsten Minutentakt (`useMinutenTakt`).
  - `SitzungErneuernDialog.test.tsx`: Stufe `gleich` öffnet einmal den Hinweis mit „Erneuern“ und „Später“; „Später“ schließt ihn und er kommt in diesem Tab nicht wieder; „Erneuern“ zeigt `AnmeldeFormular` im schließbaren Dialog, Benutzername vorbelegt; offline (`useOnline() === false`) sagt der Dialog, dass Erneuern Netz braucht; erfolgreiche Anmeldung schließt den Dialog; SSO-Knopf trägt den Satz, dass er die Seite verlässt.
- [ ] **Step 2: rot** — Run: `mise exec -- pnpm -C frontend exec vitest run src/auth/anmeldungEndet.test.ts src/auth/AnmeldungEndetHinweis.test.tsx src/auth/SitzungErneuernDialog.test.tsx` → FAIL.
- [ ] **Step 3: Implementieren** — Bausteine und Stil nach `frontend/AGENTS.md` (Gestaltungssprache, Kopf, Bausteinwahl); im Kopf im Stil der `SyncZelle` (`components/Kopfleiste.tsx`), schmal nur Icon mit zugänglichem Namen. Kein `VERDECKT`, die Seite bleibt sichtbar. In der Hülle (`huelleAnmeldungImBrowser()`) startet „Erneuern“ den Browserweg wie `AnmeldeFormular` es dort schon tut.
- [ ] **Step 4: grün** — dasselbe Kommando → PASS; `mise exec -- pnpm -C frontend exec tsc -b --noEmit` und `pnpm -C frontend lint` sauber.
- [ ] **Step 5: Commit** (`feat: Vorwarnung vor der Höchstdauer und Erneuern ohne Seitenverlust (LLH-2322)`)

---

### Task 7: `/app-anmeldung` verlangt eine frische Browser-Anmeldung

**Files:**
- Modify: `frontend/src/pages/AppAnmeldungPage.tsx`
- Test: `frontend/src/pages/AppAnmeldungPage.test.tsx`

**Interfaces:**
- Consumes: `anmeldungEndetStufe`, `BALD_MS` (Task 6), `AnmeldeFormular`, `useAuth().benutzer`.

- [ ] **Step 1: Failing Tests** — `unter 24 h verlangt die Seite zuerst eine Anmeldung` (kein Knopf „In der App anmelden“, stattdessen Satz + `AnmeldeFormular`; nach erfolgreicher Anmeldung mit neuem `sitzung_endet_spaetestens` in 30 Tagen erscheint der Knopf); `über 24 h unverändert` (Knopf sofort da).
- [ ] **Step 2: rot** — Run: `mise exec -- pnpm -C frontend exec vitest run src/pages/AppAnmeldungPage.test.tsx` → FAIL.
- [ ] **Step 3: Implementieren.**
- [ ] **Step 4: grün** — dasselbe Kommando → PASS.
- [ ] **Step 5: Commit** (`feat: App-Anmeldung verlangt frische Browser-Anmeldung kurz vor der Höchstdauer (LLH-2322)`)

---

### Task 8: e2e — Erneuern ohne Seitenverlust

**Files:**
- Create: `frontend/e2e/sitzung-erneuern.spec.ts` (Muster `e2e/sitzung-beendet-dialog.spec.ts`; Zustand per `node:sqlite` wie `e2e/aufbewahrung.spec.ts`)

- [ ] **Step 1: Test schreiben** — Admin anmelden, Meldung halb erfassen, `UPDATE session SET hoechstens_bis = datetime('now','+30 minutes')` für diese Sitzung, Seite sichtbar machen (`visibilitychange`, damit `/me` neu lädt) → Hinweis „Erneuern“ sichtbar; „Erneuern“ → Dialog, Passwort eingeben → Dialog zu, Formularinhalt unverändert, Kopfhinweis weg, Sitzungsliste (`GET /api/auth/sessions`) hat eine Zeile. Zweiter Tab derselben Person bleibt ohne „Sitzung beendet“ (Review Focus 2; erscheint er kurz, muss er sich ohne Eingabe auflösen).
- [ ] **Step 2: laufen lassen** — Run (in `frontend/`): `mise exec -- pnpm exec playwright test e2e/sitzung-erneuern.spec.ts --trace off` → PASS (vorher `cargo build`).
- [ ] **Step 3: Commit** (`test: e2e Erneuern ohne Seitenverlust (LLH-2322)`)

---

### Task 9: ADR, Regeln, Doku

**Files:**
- Create: `docs/architektur/entscheidungen/ADR-0168-eine-anmeldung-gleitet-mit-der-benutzung-bis-zu-einer-hoechstdauer.md` (nächste freie Nummer prüfen; Vorlage `VORLAGE.md`)
- Modify: `frontend/src/auth/AGENTS.md` (neuer Abschnitt „Anmeldung endet: Vorwarnung und Erneuern (LLH-2322)“; Regel zu D10 in „Sitzungen beenden“)
- Modify: `docs/architektur/06-laufzeitsicht.md` (Z. 104, 115–116, 130)
- Modify: `docs/anwender/kapitel/anmelden-abmelden.md` (Z. 122–147), `profil-sicherheit.md:208`, `geraet-verloren.md:76`
- Modify: `docs/betrieb/desktop-app.md:422`, `src-tauri/AGENTS.md:50`

- [ ] **Step 1: ADR schreiben** — `status: akzeptiert`, `gilt_fuer: src/auth/session.rs, src/routes/auth.rs, frontend/src/auth/**`, `herleitung:` Design-Doc. Regeln (MUST): Leerlauf und Höchstdauer nur als `LEERLAUF_TAGE`/`HOECHSTDAUER_TAGE` in `session.rs`; `expires_at` nie über `hoechstens_bis`; Gerätesitzungen gleiten nicht; eine aus einer anderen hervorgehende Sitzung erbt deren `hoechstens_bis`; Personen-Cookie bis zur Höchstdauer. Prüfung: `verbiete 'SITZUNG_TAGE' 'src/**/*.rs'` und `verlange 'pub const HOECHSTDAUER_TAGE' 'src/auth/session.rs'`.
- [ ] **Step 2: Doku und Regeln nachziehen** — Anwenderkapitel ohne Code-Namen, Kapitelform nach `docs/anwender/AGENTS.md`; Bild des Hinweises, falls die Wächter es verlangen.
- [ ] **Step 3: Wächter** — Run: `scripts/check-architektur.sh` und die Doku-Wächter aus `docs/anwender/AGENTS.md` → grün.
- [ ] **Step 4: Commit** (`docs: Anmeldung gleitet bis zur Höchstdauer, ADR und Kapitel (LLH-2322)`)

---

### Task 10: Abschluss

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün (ein Aufruf).
- [ ] Review-Agent (Anlass: Sitzung und Anmeldung) mit Diff, geltenden `AGENTS.md`, Design-Doc, Plan; Befunde abarbeiten.
- [ ] Bilder der Änderung (Kopfhinweis 24 h, 1-h-Hinweis, Erneuern-Dialog, `/app-anmeldung` unter 24 h) per Wegwerf-Spec.
- [ ] PR gegen `alpha`.
