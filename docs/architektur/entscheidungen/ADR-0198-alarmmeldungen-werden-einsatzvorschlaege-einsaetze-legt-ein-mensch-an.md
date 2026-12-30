---
id: ADR-0198
titel: Alarmmeldungen werden Einsatzvorschläge, einen Einsatz legt immer ein Mensch an
status: akzeptiert
datum: 2026-12-24
gilt_fuer:
  - crates/lifeline-fachmodule/src/alarmuebernahme/**
  - crates/lifeline-fachmodule/src/public_api/alarme.rs
  - crates/lifeline-fachmodule/src/public_api/einwurf/**
  - src/routes/einsatzvorschlag.rs
herleitung:
  - docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md
  - docs/konzepte/2026-11-11-oeffentliche-api.md
---

# ADR-0198: Alarmmeldungen werden Einsatzvorschläge, einen Einsatz legt immer ein Mensch an

## Regeln

- MUST: Eine Alarmmeldung (Einwurf nach ADR-0023 oder `POST /api/v1/alarms`) wird abgelegt und
  gedeutet; das Ergebnis ist höchstens ein Einsatzvorschlag (`src/alarmuebernahme/`).
- MUST NOT: Der Weg einer Alarmmeldung legt einen Einsatz an oder ändert einen. Einen Einsatz
  entsteht nur über `POST /api/incidents` mit `einsatzvorschlag_id`, verknüpft wird nur über
  `POST /api/incident-suggestions/{id}/link`, beides durch einen Menschen mit Anlegerecht.
- MUST: Ein Einwurf-Zugang ohne vermerkte Freigabe des Aufgabenträgers legt nur ab (Deutung
  `ohne_freigabe`); nur ein Probealarm (`is_test`) wird trotzdem Vorschlag. Vermerken und
  entfernen darf nur der System-Admin, mit Eintrag in der Admin-Spur.
- MUST NOT: Namen Betroffener aus dem Absender (Fireboard `location_name`, FE2 `patient`) gehen
  in einen Vorschlag; sie bleiben nur in den Rohdaten, die mit der Annahme oder nach sieben
  Tagen fallen.
- MUST: Das Geheimnis eines Absenders im Body (FE2 `authorization`) wird vor dem Ablegen
  ersetzt.
- MUST: Der ETB-Eintrag zur Herkunft nennt Quelle und Einsatznummer, nie den Meldungstext.
- SHOULD: Ein weiteres Absenderformat kommt als Profil in `src/alarmuebernahme/profil.rs` dazu,
  nicht als eigene Route.

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verbiete 'anlegen_mit_mitgliedern|einsatz::repo::anlegen_tx' 'crates/lifeline-fachmodule/src/alarmuebernahme/**/*.rs' 'crates/lifeline-fachmodule/src/public_api/alarme.rs' 'crates/lifeline-fachmodule/src/public_api/einwurf/**/*.rs'
verbiete 'location_name|"patient"' 'crates/lifeline-fachmodule/src/alarmuebernahme/repo.rs' 'crates/lifeline-fachmodule/src/alarmuebernahme/normalform.rs'
verlange 'fn ohne_geheimnis' 'crates/lifeline-fachmodule/src/alarmuebernahme/profil.rs'
verlange 'freigabe.is_some\(\)' 'crates/lifeline-fachmodule/src/public_api/einwurf/routen.rs'
```

## Kontext

Leitstellen und Alarmierungssysteme (BOSWatch, Fireboard, FE2) liefern Alarme in eigenen
Formaten, oft unvollständig, wiederholt oder in falscher Reihenfolge. Ein automatisch angelegter
Einsatz wäre bei einer Fehldeutung, einem Probealarm oder einem fremden Zugang schwer
zurückzunehmen und stünde im ETB. Die Übernahme von Alarmdaten braucht außerdem die Zustimmung
des Aufgabenträgers.

## Konsequenzen

Kein Alarm geht ohne einen Blick eines Menschen in einen Einsatz über; dafür kostet die Annahme
einen zweiten Klick im vorbelegten Dialog. Profile wachsen an einer Stelle, und die Deutung ist
je Meldung nachvollziehbar (`alarmmeldung.deutung`). Ohne vermerkte Freigabe sieht ein Admin,
dass Meldungen ankommen, aber niemand bekommt einen Vorschlag.
