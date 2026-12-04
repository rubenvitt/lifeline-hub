# Helfer-App Frontend (LLH-2393) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web-Oberfläche für Helfergeräte (Verwaltung), Selbstanmeldung, Wartende Helfer mit Profil, Bestätigen mit Kraftwahl, „Alle bestätigen“, Helfer-App-Zeichen im Seitenblick und Spiegelansicht am Hub.

**Architecture:** Zwei kleine additive Backend-Erweiterungen (Stand des Org-QR, `relay_supported` in der Helfer-Übersicht), sonst nur Frontend gegen die bestehenden Routen aus LLH-2391/2392. Neue Admin-Sektion über die Registry `adminNav.tsx`; der Einsatz-Teil bleibt in `EinsatzHelfer.tsx`, der Dialog zieht in eine eigene Datei.

**Tech Stack:** Rust/axum/sqlx (Backend), React 19 + antd 6 + TanStack Query, Vitest + MSW, Playwright (verify).

**Spec:** `docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md`, Abschnitt „Oberfläche (Web)“, plus der in Zunder freigegebene Oberflächenentwurf (Canvas https://claude.ai/artifact/Fxqa9114orCPy7VudkeaxR, acht Entscheidungen, 03.12.2026 13:16Z). Kopie der Entwurfsdateien unter `docs/design/2026-12-03-helfergeraete/`.

## Global Constraints

- `frontend/AGENTS.md` gilt: UI-Texte erklären nie Bedienung oder Technik (Platzhalter, Knopf, Marke statt Satz); Rot ist Marke, Bedienung blau; Radius 0; Zahlen, Zeiten, Codes in Mono (`schriftStil`/Mono-Bausteine); Augenbrauen in Versalien; Bausteine aus `components/instrument` und vorhandene Muster (Formularpaneel, Liste/ListenEintrag/MetaZeile, ErfassungsModal, Rückfrage vor Unumkehrbarem).
- Routen-/Feldnamen englisch nach `scripts/api-routen-woerter.tsv`; Rust-Bezeichner nach „Bezeichner-Sprache“ des Repos.
- `frontend/src/api/types.generated.ts` nur über den Generator des Repos neu erzeugen (siehe `AGENTS.md`/`package.json`), nie von Hand.
- Texte wörtlich aus dem Entwurf: „Helfergeräte“, „Org-QR“, „Beantragt“, „Freigeschaltet“, „Gesperrt“, „Freischalten“, „Ablehnen“, „Sperren …“, „Entfernen …“, „Wieder freischalten“, „Drucken …“, „Ersetzen …“, „Widerrufen …“, „Selbstanmeldung aus der App“, „Wartende Helfer“, „Alle bestätigen“, „Angemeldete Helfer“, „Als Kraft aufnehmen“, „Vorhandene Kraft“, „Aus Stammdaten“, „Keine“, „Gleicher Name im Einsatz“, „Diese Kraft nehmen“, „Stärke“, „Funktion“, „Ziel“, „über <Name> (Hub)“, „geteiltes Gerät“, „geteilt“, „möchte geortet werden“, „Kraft“, „entscheidet <ELW>“, „wartet am ELW“, „nur vor Ort per QR“, „kein Telefon“, „Helfer-App“.
- Org-QR: der Code kommt nur in der Antwort auf das Anlegen (Server speichert nur den Hash). Ruling 03.12.: QR wird nach Erstellen/Ersetzen auf der Seite angezeigt und ist druckbar; nach Neuladen zeigt das Feld nur „gültig seit <Zeit>“ mit Ersetzen/Widerrufen; ohne gültigen QR „Org-QR erstellen“.
- Keine echten Namen in Tests, Demo oder Bildern (Kim Beispiel, Sam Probe, Alex Muster, Robin Test).
- Vor dem Push: `*.guard.test.ts`, betroffene Vitest-Dateien, `cargo test` der berührten Testziele, `scripts/check-all.sh` soweit in der Cloud lauffähig.

## Review Focus

1. „Alle bestätigen“ mit gemischten Wartenden (mit/ohne Ziel, mit/ohne Ortungswunsch, Ziel schon mit Ortungsgerät): Kollisionen (409/422) lassen die Person wartend, die anderen werden bestätigt, eine Meldung nennt die Zahl der nicht bestätigten.
2. Bestätigen ohne Ziel (Selbstanmeldung ohne Wunschziel): Dialog erlaubt es, solange kein Ortungsgerät gewählt ist; Ziel ist Pflicht nur mit Ortungsgerät.
3. Spiegel am Hub: keine Aktion (Bestätigen, Ablehnen, Abmelden, Schalter, Einladen) ist bedienbar; `relay_supported=false` zeigt nur „nur vor Ort per QR“.
4. Nutzer ohne Leitungsrecht in der Kräfteübersicht: der 403 der Helfer-Übersicht erzeugt keinen Fehler, nur kein Zeichen.
5. Admin-Seite ohne Org-QR und mit leeren Listen: leere Listen ausgeblendet, kein „keine Einträge“-Satz; Menüzahl verschwindet bei 0.

---

### Task 1: Backend — Stand des Org-QR und `relay_supported`

**Files:**
- Modify: `src/routes/helfer_geraet.rs`, `src/helfer/geraet.rs` (oder wo `einladung_anlegen` liegt), `src/app.rs`
- Modify: `src/routes/helfer.rs` (`HelferUebersicht`, `baue_uebersicht`)
- Test: bestehende Integrationstests der Helfergeräte bzw. Helfer-Routen (`tests/…helfer_geraet…`, `tests/…helfer…`) erweitern
- Regenerate: `frontend/src/api/types.generated.ts` (OpenAPI-Export des Repos)

**Interfaces:**
- Produces: `GET /api/helper-devices/invitations` (AdminUser) → 200 `HelferGeraetEinladungStand { created_at: String, redemptions: i64 }` oder 200 `null`, wenn kein gültiger Org-QR (Name des Typs und der Route gegen das Glossar prüfen; Route im OpenAPI registrieren wie die Nachbarn).
- Produces: `HelferUebersicht.relay_supported: bool` — an einem eigenen Einsatz `true`, an einem Spiegel `vermittlung::hub::is_vermittelbar(...)`.
- Produces: `HelferUebersicht.led_by: Option<String>` — nur am Spiegel: Name der führenden Gegenstelle (gleiche Quelle wie `HelferGeraetEinsatz.led_by`).

- [ ] Step 1: Tests: (a) ohne Org-QR → `null`; nach `POST …/invitations` → `created_at` gesetzt, `redemptions == 0`; nach `…/revoke` → `null`; fremde Org/Nicht-Admin → 403 wie die Nachbarrouten. (b) Übersicht eines eigenen Einsatzes → `relay_supported == true`, `led_by == None`; Spiegel ohne Fähigkeit → `false` (vorhandene Test-Helfer aus LLH-2392 für Spiegel/Fähigkeit nutzen).
- [ ] Step 2: Tests laufen lassen, rot.
- [ ] Step 3: Implementieren.
- [ ] Step 4: Tests grün (`CARGO_BUILD_JOBS=2 cargo test --test <ziel>`), Typen neu erzeugen.
- [ ] Step 5: Commit.

### Task 2: API-Modul und Admin-Seite „Helfergeräte“

**Files:**
- Create: `frontend/src/api/helferGeraete.ts` (+ `.test.ts` falls das Repo API-Module testet)
- Create: `frontend/src/stammdaten/HelferGeraeteTab.tsx`, `HelferGeraeteTab.test.tsx`
- Modify: `frontend/src/admin/adminNav.tsx` (Eintrag `{ key: 'helfergeraete', label: 'Helfergeräte' }` direkt nach `organisation`), `frontend/src/admin/AdminLayout.tsx` (Menüzahl), Tests `adminNav.test.tsx`/`AdminLayout.test.tsx`
- Modify: `frontend/src/api/types.ts` (Aliase), Query-Keys nach Repo-Muster (`queryKeys`-Guard beachten)

**Interfaces:**
- Produces (`api/helferGeraete.ts`): `loadHelferGeraete(): Promise<HelferGeraetAnzeige[]>`, `loadOrgQrStand(): Promise<HelferGeraetEinladungStand | null>`, `createOrgQr(): Promise<HelferGeraetEinladung>`, `revokeOrgQr(): Promise<void>`, `confirmHelferGeraet(id)`, `rejectHelferGeraet(id)`, `deactivateHelferGeraet(id)`, `reactivateHelferGeraet(id)`, `deleteHelferGeraet(id)`; `orgQrAdresse(code: string, url: string | null): string` baut `<origin>/helfer-org#<CODE>` wie `helferAdresse` für Einsatz-Codes.
- Produces: optionales Feld `zahl?: () => number | undefined` (oder gleichwertig) an `AdminSektion`, gerendert in `AdminLayout` als blaue Mono-Marke mit `aria-label="<n> beantragt"`; nur bei `n > 0`.

- [ ] Step 1: Tests: Seite zeigt Kopf-Zähler „<n> freigeschaltet · <n> beantragt · <n> gesperrt“ (Mono-Zahlen); Listen Beantragt/Freigeschaltet/Gesperrt mit den Knöpfen aus den Global Constraints; „geteilt“-Marke; leere Liste fehlt ganz; Freischalten ruft `POST /api/helper-devices/{id}/confirm`; Entfernen … fragt zurück und ruft `DELETE`; Sperren … fragt zurück. Org-QR: ohne Stand Knopf „Org-QR erstellen“; nach Erstellen QR + Code in Mono + Drucken …; mit Stand ohne Code „gültig seit <Zeit>“; Ersetzen … und Widerrufen … fragen zurück. Menüzahl erscheint bei 2 beantragten, fehlt bei 0.
- [ ] Step 2: rot.
- [ ] Step 3: Implementieren nach Canvas-Board „Main“: links Feld „Org-QR“ (340 px), rechts die Listen; QR-Baustein und Druck-CSS des Einsatz-Einladungsdialogs wiederverwenden (`helferEinladungPrint.css`, vorhandene QR-Komponente). „Zuletzt gesehen“ ohne Wert: „noch nie“.
- [ ] Step 4: grün.
- [ ] Step 5: Commit.

### Task 3: Einsatz › Helfer — Schalter, Zeilen, Alle bestätigen, Spiegel

**Files:**
- Modify: `frontend/src/pages/einstellungen/EinsatzHelfer.tsx`, `EinsatzHelfer.test.tsx`, `frontend/src/einsatz/helferKern.ts` (+ Test), `frontend/src/api/helfer.ts`
- Modify: `frontend/src/pages/einstellungen/EinsatzGeraete.tsx` (Spiegel-Info durchreichen, falls nötig)

**Interfaces:**
- Consumes: `HelferUebersicht.enrollment_open`, `.relay_supported`, `.led_by` (Task 1), `HelferAnzeige.{qualifications, phone, wants_tracking, via_device, relayed_by, person}`.
- Produces (`api/helfer.ts`): `setSelbstanmeldung(einsatzId: number, open: boolean): Promise<void>` → `PUT /api/incidents/{id}/helpers/enrollment`.
- Produces (`helferKern.ts`): `alleBestaetigenKoerper(h: HelferAnzeige, uebersicht: HelferUebersicht): HelferBestaetigungBody` — `admit: {}` (Vorgaben des Servers), `expected_target` = Wunschziel falls vorhanden, `is_tracker = wants_tracking && tracking_enabled && target != null`.

- [ ] Step 1: Tests: Schalter zeigt `enrollment_open` und ruft PUT; „Helfer einladen“ auch bei `tracking_enabled=false`; wartende Zeile zeigt Qualifikationen, Telefon-Link (`tel:`, aria „<Name> anrufen“), Wunschziel, „möchte geortet werden“ nur bei `wants_tracking`, Marke „über <relayed_by> (Hub)“, Marke „geteiltes Gerät“ (Geteilt-Kennzeichen aus den vorhandenen Feldern ableiten; fehlt eins, als Ruling im Bericht nennen und weglassen); „Alle bestätigen“ ab 2 Wartenden, bestätigt alle, eine 409 lässt genau diese Person wartend und meldet „1 nicht bestätigt“; angemeldete Zeile mit `person` trägt Marke „Kraft“. Spiegel (`istSpiegel`): Marke „entscheidet <led_by>“, Zeilen ohne Aktionen mit „wartet am ELW“, kein Schalter, kein Einladen; `relay_supported=false` am Spiegel: nur Marke „nur vor Ort per QR“.
- [ ] Step 2: rot.
- [ ] Step 3: Implementieren nach Canvas-Boards „Einsatz“ und „Spiegel“.
- [ ] Step 4: grün.
- [ ] Step 5: Commit.

### Task 4: Dialog „Helfer bestätigen“ mit Kraftwahl

**Files:**
- Create: `frontend/src/pages/einstellungen/HelferBestaetigenDialog.tsx`, `HelferBestaetigenDialog.test.tsx` (Dialog aus `EinsatzHelfer.tsx` herausziehen)
- Modify: `frontend/src/pages/einstellungen/EinsatzHelfer.tsx`, `frontend/src/api/helfer.ts` (`HelferBestaetigungBody` um `admit?: { strength_position?: 'fuehrer'|'unterfuehrer'|'mannschaft'; function?: string }` und `personal_id?: number`)

**Interfaces:**
- Consumes: Einsatzkräfte (vorhandene Abfrage, die der Dialog heute für `person_id` nutzt), Stammdaten-Personal (vorhandene API für die Disposition aus Stammdaten), Qualifikationskatalog (vorhandene API) für die Funktions-Vorgabe.
- Produces: `namensTreffer(name: string, kraefte: EinsatzPersonalAnzeige[]): EinsatzPersonalAnzeige | null` (in `helferKern.ts`, Vergleich getrimmt, ohne Groß/Klein, nur nicht entlassene).

- [ ] Step 1: Tests: Segment „Als Kraft aufnehmen“ vorgewählt; Stärke Vorgabe Mannschaft; Funktion vorbelegt mit erster Profil-Qualifikation in Katalogreihenfolge; Absenden schickt `admit {strength_position:'mannschaft', function:'Sanitäter'}`; Namenstreffer zeigt „Gleicher Name im Einsatz: <Name> · <Einheit>“ + „Diese Kraft nehmen“ → Segment „Vorhandene Kraft“ mit dieser Kraft → Body `person_id`; „Aus Stammdaten“ → `personal_id`; „Keine“ → weder noch; Ortungsgerät deaktiviert ohne `wants_tracking` oder ohne Ziel; Ziel Pflicht nur mit Ortungsgerät; 409 `tracker_taken`/`target_changed` wie heute.
- [ ] Step 2: rot.
- [ ] Step 3: Implementieren nach Canvas-Board „Bestaetigen“.
- [ ] Step 4: grün.
- [ ] Step 5: Commit.

### Task 5: Kräfteübersicht › Seitenblick — Helfer-App und Telefon

**Files:**
- Modify: `frontend/src/kraefte/meldebild/EinheitSeitenblick.tsx`, `frontend/src/kraefte/KraeftebaumZelle.tsx` (Personenzeile), Tests daneben

**Interfaces:**
- Consumes: `loadHelfer(einsatzId)` (Leitung; 403 für andere → still nichts), Zuordnung über `HelferAnzeige.person.id` == `EinsatzPersonalAnzeige.id`, nur Helfer im Zustand `aktiv`.

- [ ] Step 1: Tests: Person mit aktivem Helfer zeigt Zeichen (SVG `role="img"`, `aria-label="Helfer-App"`) und Telefon als `tel:`-Link in Mono; ohne Telefon „kein Telefon“; Person ohne Helfer unverändert; 403 der Helferabfrage → kein Zeichen, keine Fehlermeldung.
- [ ] Step 2: rot.
- [ ] Step 3: Implementieren nach Canvas-Board „Kraefte“; Query nur aktiv, wenn der Seitenblick offen ist.
- [ ] Step 4: grün.
- [ ] Step 5: Commit.

### Task 6: Entwurfsdateien, Doku-Hinweis, Abschluss

**Files:**
- Create: `docs/design/2026-12-03-helfergeraete/README.md` (Herkunft: Canvas-Link, Freigabe 03.12., acht Entscheidungen, Ruling Org-QR) + die fünf `.dc.html`-Boards und `canvas.json`
- Modify: Anwenderdoku nur, wenn ein bestehendes Kapitel die geänderten Knöpfe wörtlich nennt (sonst LLH-2396)

- [ ] Step 1: Dateien ablegen, Guard-Tests (`*.guard.test.ts`) laufen lassen.
- [ ] Step 2: Commit.
