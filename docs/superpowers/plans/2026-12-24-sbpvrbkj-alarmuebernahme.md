# Alarmübernahme (LLH-1192) — Plan

Design-Doc: `docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md` (freigegeben
24.12.2026). Drei PRs gegen `alpha`; dieser Plan gliedert sie, abgehakt wird je PR.

## PR 1 Server

- [x] Migration 0481: `einsatzvorschlag`, `alarmmeldung.vorschlag_id/deutung`, Profil und
      Freigabe am `einwurf_zugang`, dritter Ort der Benachrichtigung
- [x] `alarmuebernahme::koordinate`: UTM und Gauß-Krüger nach WGS 84, Referenzwerte aus proj4
- [x] `alarmuebernahme::normalform`: Normalform aus JSON (verschachtelt) und flachen Feldern,
      streng (signierte Route, 422) und nachsichtig (Einwurf, kürzt)
- [x] `alarmuebernahme::profil`: BOSWatch, Fireboard (XML und JSON), FE2 v2; FE2-`authorization`
      aus den Rohdaten
- [x] `alarmuebernahme::repo`: übernehmen (neu, Nachtrag, Ende, `sequence`, früher, ähnlich),
      Liste, Laden mit Verlauf, Annehmen, Verknüpfen, Verwerfen, Probealarm, Löschlauf
- [x] Einwurf: Profil deuten, Freigabe prüfen, in derselben Transaktion übernehmen
- [x] `POST /api/v1/alarms` (signiert, Normalform, 201/200/422)
- [x] Routen `GET /api/incident-suggestions[/{id}]`, `POST …/{id}/link`, `POST …/{id}/discard`;
      `POST /api/incidents` mit `einsatzvorschlag_id`
- [x] Admin: `PATCH /api/admin/intake-credentials/{id}` (Profil, Freigabe),
      `POST …/{id}/test-alarm`
- [x] Hinweis (Art `einsatzvorschlag`), Org-Live `einsatzvorschlaege`, Admin-Spur, Löschlauf
- [x] ADR-0198, Glossar `incident-suggestions`, OpenAPI
- [x] Gates, PR, Auto-Merge

## PR 2 Oberfläche + Doku

- [x] Band über den Kacheln auf „Einsätze“, Leseansicht im Drawer, vorbelegter Anlegedialog,
      Verknüpfen, Verwerfen
- [x] „Anbindungen“: Profil, Freigabe vermerken, Probealarm, Deutung der letzten Meldung
- [x] Anwenderkapitel mit Beispielen für BOSWatch, FE2, Fireboard; `docs/api/`
- [x] Bilder hell/dunkel

## PR 3 Veranstaltungen

- [x] `veranstaltung_extern` `zugesagt` → Vorschlag (`quelle_art` `veranstaltung`),
      `abgesagt`/`entfernt` → von der Quelle beendet (D15, Migration 0482)
- [x] Band, Leseansicht und vorbelegter Dialog zeigen Name, Zeitraum, Art, Veranstalter
- [x] Anwenderdoku, Bausteinsicht, Bilder hell und dunkel
