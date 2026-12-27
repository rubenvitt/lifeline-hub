---
id: ADR-0157
titel: Das Sprungziel eines Hinweises bildet der Server beim Lesen
status: ersetzt
ersetzt_durch: ADR-0175
datum: 2026-12-04
gilt_fuer:
  - crates/lifeline-fachmodule/src/benachrichtigung/text.rs
  - crates/lifeline-fachmodule/src/benachrichtigung/adapter.rs
  - frontend/src/alarm/benachrichtigungKatalog.ts
herleitung:
  - docs/superpowers/specs/2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md
  - docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md
---

# ADR-0157: Das Sprungziel eines Hinweises bildet der Server beim Lesen

## Regeln

- MUST: Den Pfad eines Eingangs der Alarmzone bildet `benachrichtigung::text` (Einsatz und
  Organisation) bzw. `benachrichtigung::adapter` (Adapter-Störung), beim Lesen, nicht beim
  Speichern. Alarmzone, Toast, Handy-Blatt, Verlauf, Desktop-Meldung, Web Push und iOS-Push
  verwenden diesen einen Pfad. Zwei Ausnahmen bilden ein eigenes, gröberes Ziel: der Sammel-Sprung
  des Eingangsbands bei mehreren Eingängen desselben Ziels (`zielPfad`) und der Rückfall des
  Service Workers ohne gelesenen Text (`alarm-sw.js`).
- MUST: Der Pfad entspricht einem Builder aus `frontend/src/routing/deeplinks.ts` und folgt „Ein
  Hinweis trägt seinen Ausweg“ (`frontend/AGENTS.md`, „Frontend — Bedien-Leitlinie
  (Einsatzkontexte)“): er endet an der Stelle, an der die Handlung geschieht. Die Tabelle Art →
  Ziel steht in der Herleitung.
- MUST: Ein Sprung, der das Modul des Bezugs verlässt (Einheit → Ablösung oder Kräfteübersicht),
  prüft die ausgeblendeten Module (`load_ausgeblendete_module`) und hat als letzte Stufe ein Ziel
  im Modul des Bezugs (`text::pfad`).
- MUST: Der Rückfall im Client (`ersatzPfad`, ohne gelesenen Text) folgt dem Server, soweit die
  Kennung des Bezugs reicht, und baut seinen Pfad nur über die Builder.
- MUST NOT: Einen Bezugstyp nur für ein Sprungziel anlegen. Ein abweichendes Ziel einer Art
  entscheidet `bilden_markiert` an Art und Bezug.

## Prüfung

```sh
verlange 'pub fn pfad\(einsatz_id: i64, bezug: Bezug\)' 'crates/lifeline-fachmodule/src/benachrichtigung/text.rs'
verlange 'load_ausgeblendete_module' 'crates/lifeline-fachmodule/src/benachrichtigung/text.rs'
verbiete '`/einsaetze/' 'frontend/src/alarm/benachrichtigungKatalog.ts'
```

## Kontext

Ein Eingang der Alarmzone nennt mit „Öffnen“ ein Ziel. Die Prüfung aller Arten (LLH-2429) fand
Ziele, an denen die Handlung erst gesucht werden musste: die ganze Liste der Nachforderungen, die
Geräteliste, die Einsatzdaten ohne offenes Paneel, das Detail einer Einheit statt ihrer Schicht.
Der Client kannte dieselben Ziele ein zweites Mal als Rückfall, mit eigenen Abweichungen. Ein
gespeicherter Pfad wäre nach einer Umbenennung oder einem ausgeblendeten Modul falsch.

## Konsequenzen

Ein Sprungziel ändert sich an einer Stelle und gilt sofort für alle Kanäle und für alte Einträge.
Wer eine Art oder einen Bezug anlegt, trägt das Ziel in `text::pfad` ein und, wenn es das Modul
des Bezugs verlässt, die Stufen mit der Modulprüfung. Das Lesen eines solchen Eingangs kostet
dafür kleine Abfragen je Eintrag: bis zu drei bei „Rückmeldung überfällig“, bis zu fünf bei
„Dienst zu lang“. Der Rückfall im Client kennt nur die Kennung des Bezugs:
die laufende Schicht findet er nicht und springt in den Seitenblick der Einheit.
