# Skizzen an der Karte ohne Einsatz — Plan

Design: `docs/superpowers/specs/2026-12-13-ip9tsoln-skizzen-karte-ohne-einsatz-design.md`.
Ein Branch, ein PR, je Aufgabe ein Commit. Jede Aufgabe test-first.

1. **Kern-Schnitt** (`refactor`): `src/zeichnung/` aus `planung::karte` lösen (Ablage
   Planung/Skizze), Body-Prüfung nach `routes/zeichnung.rs`. Nachweis: `tests/planung_karte.rs`
   unverändert grün, Unit-Tests des Kerns.
2. **Migration und Repo der Skizze:** `migrations/0464_skizze.sql`, `db::tests::migration_0464_skizze`
   (CASCADE, CHECK), `src/skizze/` (Liste, Anlegen mit Inhalt, Ändern, Löschen, Zugriff).
3. **Routen der Skizze** mit Integrationstests `tests/skizze.rs` (Rechte privat/geteilt/Admin,
   Grenzen, Anlegen mit Inhalt, Zonen/Zeichen CRUD), Glossar `sketches`, OpenAPI, Typ-Codegen,
   Grenzen-Spiegel, Body-Limit.
4. **Übernahme** in Einsatz und Planung mit Tests (Recht, leer 422, ETB-Text, übernommene
   Planung 409, Grenzen).
5. **ADR-0182** mit Prüfungen.
6. **Frontend-Kern:** `zeichnungsAblage.ts` (`skizzeAblage`, `entwurfAblage`) mit Tests;
   `PlanungZeichnen` → `KartenZeichnen` (verhaltensgleich).
7. **Frontend Seiten:** `/karte` mit Entwurf, „Ablegen“, Abschnitt „Skizzen“; `/karte/skizzen/{id}`
   mit Menü und Übernahme-Dialogen; Vitest.
8. **Doku und e2e:** Kapitel `karte-ohne-einsatz`, Bilder, `karte-skizzen.spec.ts` (1280/390).
9. Gates (`check-all --geaendert --ohne-e2e`), Bilder der Änderung, PR.
