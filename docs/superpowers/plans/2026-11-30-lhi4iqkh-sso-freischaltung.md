# SSO-Konten erst nach Freischaltung — Umsetzungsplan (LLH-2177)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Ein erstes SSO-Login bekommt keine Sitzung, bis ein Admin das Konto freischaltet; die Anmeldeseite sagt das, die Benutzerliste bietet „Freischalten“, die Betriebsdoku stimmt mit dem Code überein.

**Architecture:** JIT-Insert mit `aktiv = 0`; der Callback weist inaktive Konten schon ab und leitet sie künftig auf einen eigenen Fehlercode. Freischalten ist das bestehende `PATCH /api/users/{id}` mit `aktiv: true`. Frontend: neuer Hinweis auf der Anmeldeseite, anderer Menütext für inaktive SSO-Konten.

**Tech Stack:** Rust/axum/sqlx (SQLite), React/antd, Vitest + MSW.

**Spec:** `docs/superpowers/specs/2026-11-30-lhi4iqkh-sso-freischaltung-design.md`

## Global Constraints

- Redirect für ein bekanntes, inaktives SSO-Konto: `/login?fehler=oidc-freischaltung`; alle anderen Fehlschläge bleiben `/login?fehler=oidc`.
- Text auf der Anmeldeseite, wörtlich: „Das Konto ist angelegt und wartet auf Freischaltung durch einen Admin.“ — als sachlicher Hinweis (`Alert type="info"`), nicht als Fehler.
- Menütext für inaktive reine SSO-Konten (`passwort_gesetzt = false`): „Freischalten“; sonst „Reaktivieren“.
- Keine Migration, kein neues Feld, keine Änderung an Wire-Typen.
- Audit-Spur unverändert: Abweisung eines inaktiven Kontos schreibt `login_fehlgeschlagen` mit Benutzer.

## Review Focus

- Wiederholtes Login eines noch nicht freigeschalteten Kontos legt kein zweites Konto an und bleibt abgewiesen → Test in Task 1 (`zweiter_login_vor_freischaltung_bleibt_abgewiesen`).
- Nach Freischaltung meldet sich dasselbe Konto an und liest `/api/personnel` → Test in Task 1.
- Ein später deaktiviertes SSO-Konto bekommt denselben Freischaltungs-Redirect → bestehender Test `deaktiviertes_oidc_konto_hinterlaesst_einen_fehlschlag_mit_benutzer` wird angepasst (Task 1).
- Ein ungültiges Token (keine Identität) bekommt weiter den generischen Redirect → bestehender Test `ungueltiges_id_token_hinterlaesst_genau_einen_fehlschlag` bleibt grün.
- Inaktives Konto mit lokalem Passwort zeigt weiter „Reaktivieren“ → Test in Task 2.

---

### Task 1: Backend — JIT inaktiv, eigener Redirect

**Files:**
- Modify: `src/auth/oidc/provisioning.rs` (Insert um `aktiv` = 0 ergänzen; Test `unbekannter_issuer_sub_legt_least_privilege_konto_an` prüft `!benutzer.aktiv`; Modul-/Funktionsdoku nachziehen)
- Modify: `src/routes/auth.rs` (`oidc_callback`: Abweisung mit `benutzer: Some(_)` → `Redirect::to("/login?fehler=oidc-freischaltung")`; Doku-Punkt 8 nachziehen)
- Modify: `tests/anmelde_audit.rs` (OIDC-Abschnitt)

**Interfaces:**
- Produces: Redirect-Code `oidc-freischaltung` (Task 2 liest ihn).
- Testhelfer in `tests/anmelde_audit.rs`: `async fn freischalten(app: &axum::Router, pool: &sqlx::SqlitePool, benutzername: &str)` — Admin-Login (`login_cookie(app, "admin", "startpw12")`), dann `PATCH /api/users/{id}` mit `{"aktiv": true}`, erwartet 200.

- [x] **Step 1: Tests schreiben/anpassen**
  - Provisioning-Test: `assert!(!benutzer.aktiv)`.
  - Neu `erstes_sso_login_wartet_auf_freischaltung`: Callback → `location == Some("/login?fehler=oidc-freischaltung")`, kein `Set-Cookie` mit `lifeline_sid=`; Spur = `fehlschlag("oidc", Some(("sso.nutzer", id)))`.
  - Neu `zweiter_login_vor_freischaltung_bleibt_abgewiesen`: zwei Callbacks → beide `oidc-freischaltung`, `SELECT COUNT(*) FROM benutzer WHERE oidc_subject = 'sub-1'` = 1.
  - Neu `nach_freischaltung_liest_sso_konto_personal_und_fahrzeuge`: Callback, `freischalten`, Callback → `/einsaetze` + Session-Cookie; `GET /api/personnel` und `GET /api/vehicles` mit dem Cookie → 200.
  - Bestehende Erfolgs-Tests (`oidc_anmeldung_hinterlaesst_genau_einen_login_ok`, `abmeldung_nach_sso_nennt_sso`): erst Callback + `freischalten` + `spur_leeren`, dann der geprüfte Callback.
  - `deaktiviertes_oidc_konto_…`: Konto vorher freischalten und anmelden; Erwartung `oidc-freischaltung`.
- [x] **Step 2: Laufen lassen, rot sehen** — `cargo test --test anmelde_audit oidc` und `cargo test --lib provisioning`; erwartet: neue/angepasste Tests FAIL (Konto aktiv, Redirect `fehler=oidc`).
- [x] **Step 3: Umsetzen** — Insert mit Spalte `aktiv` und Wert `0` (gebunden als `false`); im Callback auf `Err(Abgewiesen { fehler: AppError::Unauthorized, benutzer: Some(_), .. })` vor dem generischen Arm matchen.
- [x] **Step 4: Grün** — dieselben Kommandos, alle PASS; dazu `cargo test --test auth` (OIDC-Bezug) PASS.
- [x] **Step 5: Commit** `fix: SSO-Konten erst nach Freischaltung aktiv (LLH-2177)`

### Task 2: Frontend — Hinweis bei der Anmeldung, „Freischalten“ in der Liste

**Files:**
- Modify: `frontend/src/auth/AnmeldeFormular.tsx` (Prop `anfangsHinweis?: string | null`, Startwert des `hinweis`-States)
- Modify: `frontend/src/pages/LoginPage.tsx` (`fehler=oidc-freischaltung` → `anfangsHinweis` mit dem Text aus den Global Constraints)
- Modify: `frontend/src/pages/BenutzerPage.tsx` (Label „Freischalten“, wenn `!b.aktiv && !b.passwort_gesetzt`)
- Test: `frontend/src/pages/LoginPage.test.tsx`, `frontend/src/pages/BenutzerPage.test.tsx`

**Interfaces:**
- Consumes: Redirect-Code `oidc-freischaltung` aus Task 1.

- [x] **Step 1: Tests schreiben**
  - LoginPage: `zeigt den Freischaltungs-Hinweis, wenn der OIDC-Callback auf fehler=oidc-freischaltung zurückleitet` → `findByText('Das Konto ist angelegt und wartet auf Freischaltung durch einen Admin.')`; die Fehlermeldung „Die Anmeldung über Single Sign-On ist fehlgeschlagen“ ist nicht im Dokument.
  - BenutzerPage: `bietet bei einem inaktiven SSO-Konto „Freischalten“ statt „Reaktivieren“` → `eva({ aktiv: false, passwort_gesetzt: false })`, `waehle('Eva', 'Freischalten')` sendet `PATCH /api/users/{id}` mit `{ aktiv: true }`. Bestehender Reaktivieren-Test (lokales Konto) bleibt.
- [x] **Step 2: Rot** — `mise exec -- pnpm -C frontend exec vitest run src/pages/LoginPage.test.tsx src/pages/BenutzerPage.test.tsx`; neue Tests FAIL.
- [x] **Step 3: Umsetzen** wie unter Files.
- [x] **Step 4: Grün** — dasselbe Kommando PASS; `mise exec -- pnpm -C frontend exec tsc --noEmit` ohne Fehler.
- [x] **Step 5: Commit** `feat: Hinweis und „Freischalten“ für wartende SSO-Konten (LLH-2177)`

### Task 3: Betriebsdoku

**Files:**
- Modify: `docs/betrieb-oidc.md` (Abschnitt JIT: Konto entsteht inaktiv, Anmeldeseite zeigt Hinweis, Admin schaltet unter Benutzer → „Freischalten“ frei, Admin-Spur `benutzer_reaktiviert`; was ein freigeschaltetes, rollenloses Konto liest: Personal- und Fahrzeugliste der Organisation, Einsätze erst über eine Einsatzrolle; Bestand vor LLH-2177 einmal durchsehen. Abschnitt Ein-/Ausschalten: SSO-Admins sind seit LFH-286 möglich, melden sich nur über den IdP an, ohne TOTP und Passkey am Hub — der IdP muss den zweiten Faktor erzwingen; der Aussperr-Guard zählt sie trotzdem mit, LFH-287)
- Modify: `docs/betrieb-mfa.md` (Replay-Punkt: ein Code wird je Zeitschritt nur einmal angenommen, seit LFH-791, `totp::schutz::schritt_annehmen`; „Beide Punkte“ → nur noch das Klartext-Secret als akzeptierter Trade-off)

- [x] **Step 1: Prüfen, was der Code sagt** — `grep -n "schritt_annehmen" -r src/auth/totp` und Guard-Kommentar `src/routes/benutzer.rs:241-262` gegenlesen.
- [x] **Step 2: Doku ändern** wie unter Files.
- [x] **Step 3: Commit** `docs: Betriebsdoku zu SSO-Freischaltung, SSO-Admins und TOTP-Replay (LLH-2177)`

### Task 4: Gate

- [x] `./scripts/check-all.sh --geaendert --ohne-e2e` grün (ein Aufruf); Ergebnis im PR unter „Geprüft“.

Nachträge aus dem Review: Hinweistext ohne Anrede (LLH-1830, „Das Konto ist …“), eigener
State-Schlüssel je Test, Anwenderkapitel „Benutzer“ und „Anmelden und Abmelden“,
Laufzeitsicht (Kapitel 6) und `betrieb-mfa.md` Kopfabsatz mitgezogen.
