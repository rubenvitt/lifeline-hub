---
name: zunder-task-anlegen
description: Use when a task, follow-up, bug, tech-debt item, deferred work ("später"/"machen wir nachher"), open question, or feature idea surfaces while working on this Lifeline-Hub project and should be captured on the Zunder Entwicklungsboard instead of being done now or forgotten.
---

# Zunder-Aufgabe anlegen (Lifeline Hub)

## Überblick

Aufgaben und Follow-ups werden **selbstständig** über den Zunder-Connector angelegt — ohne
vorher um Erlaubnis oder nach der Stelle zu fragen. Ziel ist immer das Dev-Projekt
**„Dev: Lifeline-Hub“** (Entwicklungsboard). IDs, Status und Kennungen stehen zentral in
`AGENTS.md`, Abschnitt „Zunder“.

## Wann anlegen

Sobald etwas auftaucht, das nicht jetzt erledigt wird, aber nicht verloren gehen darf:

- Bug/Defekt bemerkt, der nicht zur aktuellen Aufgabe gehört
- Tech-Debt / Refactoring-Bedarf entdeckt
- Vom User vertagt ("machen wir später", "nicht jetzt")
- Offene Frage, die später geklärt werden muss
- Idee / Feature-Vorschlag aus dem Gespräch

**Nicht** für Schritte der aktuellen Aufgabe — die werden direkt erledigt.

## So anlegen

`create_task` des Zunder-Connectors mit:

- `location`: `{"kind":"project","id":"<ID des Dev-Projekts>"}`, die ID steht in `AGENTS.md`,
  Abschnitt „Zunder“ (fix — nicht nach der Stelle fragen; ohne `location` landet die Aufgabe in
  der Inbox)
- `title`: kurzer, konkreter Titel auf Deutsch; BOS-/Fachsprache statt generischer Dev-Begriffe
- `description`: strukturiert (siehe unten), Markdown
- `type`: `bug` für Defekte, `feature` für Funktionales, sonst `aufgabe`
- **`parent_id`** (Festlegung des Users vom 17.12.2026, LLH-2458): Eine Unteraufgabe hält ihre
  Elternaufgabe offen, bis sie geschlossen ist. Deshalb:
  - **Teil der Akzeptanz** einer laufenden Aufgabe (sie ist erst mit diesem Punkt erfüllt, etwa
    ein Paket eines Epics): `parent_id` = diese Aufgabe.
  - **Folge, Nachzug, Restpaket, Idee** aus einer Aufgabe, deren Akzeptanz ohne den Punkt
    erfüllt ist: als **Geschwister**, also `parent_id` = der Parent dieser Aufgabe; hat sie
    keinen, ohne `parent_id`. Die Herkunft („Nachzug aus LLH-…“) steht im Kontext.
  - Mehrere Teilaufgaben auf einmal: `decompose_task` statt einzelner `create_task`-Aufrufe.

Prioritäten, Tags und Zuständige gibt es in Zunder nicht.

### Aufbau der Beschreibung

```
## Kontext
Woher der Punkt kommt (kurz), warum relevant.

## Zu tun
Konkret, was gemacht werden soll.

## Akzeptanzkriterien   (wenn sinnvoll)
- …

## Referenzen
- Commit / PR / Branch / Datei:Zeile
```

## Abschluss

Am Ende der Antwort kurz auflisten, was angelegt wurde (`id` aus der Tool-Antwort):

```
📋 Angelegte Aufgaben
- [Titel](https://zunder.rubeen.dev/#/aufgabe/<id>)
```

## Don'ts

- Nicht nach der Stelle fragen — sie ist fix.
- Nicht vor dem Anlegen um Erlaubnis bitten — selbstständig anlegen.
- Nichts löschen (`delete_task`) — Überflüssiges auf `dropped` setzen.
