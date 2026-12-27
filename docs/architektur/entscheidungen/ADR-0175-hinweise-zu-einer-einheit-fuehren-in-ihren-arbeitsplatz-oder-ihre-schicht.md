---
id: ADR-0175
titel: Hinweise zu einer Einheit führen in ihren Arbeitsplatz oder ihre Schicht, das Sprungziel bildet weiter der Server
status: akzeptiert
datum: 2026-12-10
ersetzt: ADR-0157
gilt_fuer:
  - crates/lifeline-fachmodule/src/benachrichtigung/text.rs
  - crates/lifeline-fachmodule/src/benachrichtigung/adapter.rs
  - frontend/src/alarm/benachrichtigungKatalog.ts
herleitung:
  - docs/superpowers/specs/2026-12-04-xjpeoeza-alarmzone-sprungziele-design.md
  - docs/superpowers/specs/2026-12-03-n46a8sqr-hinweis-mit-ausweg-design.md
  - Zunder LLH-2559 (Arbeitsplatz statt Seitenblick, Weg entschieden von Ruben am 09.12.2026)
  - Zunder LLH-2563
---

# ADR-0175: Hinweise zu einer Einheit führen in ihren Arbeitsplatz oder ihre Schicht, das Sprungziel bildet weiter der Server

## Regeln

- MUST: Den Pfad eines Eingangs der Alarmzone bildet `benachrichtigung::text` (Einsatz und
  Organisation) bzw. `benachrichtigung::adapter` (Adapter-Störung), beim Lesen, nicht beim
  Speichern. Alarmzone, Toast, Handy-Blatt, Verlauf, Desktop-Meldung, Web Push und iOS-Push
  verwenden diesen einen Pfad. Zwei Ausnahmen bilden ein eigenes, gröberes Ziel: der Sammel-Sprung
  des Eingangsbands bei mehreren Eingängen desselben Ziels (`zielPfad`, `sammelZielVon`) und der
  Rückfall des Service Workers ohne gelesenen Text (`alarm-sw.js`).
- MUST: Der Pfad entspricht einem Builder aus `frontend/src/routing/deeplinks.ts` und folgt „Ein
  Hinweis trägt seinen Ausweg“ (`frontend/AGENTS.md`, „Frontend — Bedien-Leitlinie
  (Einsatzkontexte)“): er endet an der Stelle, an der die Handlung geschieht.
- MUST: „Rückmeldung überfällig“ springt in den Arbeitsplatz der Einheit (`/einheiten/<id>`,
  `text::pfad`). „Dienst zu lang“ springt zur laufenden Schicht der Einheit oder des Verbands, der
  sie trägt (`/abloesung?schicht=<id>`); ohne laufende Schicht, bei ausgeblendeter Ablösung oder
  aufgelöster Einheit in den Arbeitsplatz der Einheit.
- MUST NOT: Ein Sprungziel eines Hinweises in die Kräfteübersicht oder in einen Seitenblick
  der Einheit legen.
- MUST: Ein Sprung, der das Modul des Bezugs verlässt (Einheit → Ablösung), prüft die
  ausgeblendeten Module (`load_ausgeblendete_module`) und hat als letzte Stufe ein Ziel im Modul
  des Bezugs (`text::pfad`).
- MUST: Der Rückfall im Client (`ersatzPfad`, ohne gelesenen Text) folgt dem Server, soweit die
  Kennung des Bezugs reicht, und baut seinen Pfad nur über die Builder.
- MUST NOT: Einen Bezugstyp nur für ein Sprungziel anlegen. Ein abweichendes Ziel einer Art
  entscheidet `bilden_markiert` an Art und Bezug.

## Prüfung

```sh
verlange 'pub fn pfad\(einsatz_id: i64, bezug: Bezug\)' 'crates/lifeline-fachmodule/src/benachrichtigung/text.rs'
verlange 'load_ausgeblendete_module' 'crates/lifeline-fachmodule/src/benachrichtigung/text.rs'
verbiete 'kraefteuebersicht\?einheit=' 'crates/lifeline-fachmodule/src/benachrichtigung/text.rs'
verbiete '`/einsaetze/' 'frontend/src/alarm/benachrichtigungKatalog.ts'
```

## Kontext

ADR-0157 legte das Sprungziel jedes Hinweises in den Server und nannte für „Rückmeldung
überfällig“ und „Dienst zu lang“ ohne Schicht den Seitenblick der Einheit in der Kräfteübersicht.
LLH-2559 ersetzt den Seitenblick durch den Arbeitsplatz der Einheit (Entscheidung Ruben
09.12.2026): er trägt jetzt „Rückmeldung erfassen“, die Dienstdauer und die Statushandlungen.
Die übrigen Regeln von ADR-0157 gelten unverändert weiter und stehen hier, damit eine ADR sie
trägt.

## Konsequenzen

Der Sprung von „Rückmeldung überfällig“ bleibt im Modul der Einheit und braucht keine
Modulprüfung mehr; nur „Dienst zu lang“ verlässt das Modul, mit bis zu fünf kleinen Abfragen je
Eintrag beim Lesen. Der Rückfall im Client kennt die laufende Schicht nicht und springt bei
„Dienst zu lang“ in den Arbeitsplatz der Einheit. Die Tabelle Art → Ziel der Herleitung zeigt den
Stand vom 04.12.2026; wo sie von dieser ADR abweicht, gilt die ADR.
