---
id: ADR-0206
titel: Namen der Besatzung gehen nur an eine Sitzung mit Freigabe Personal, der Einheitsführer bleibt
status: akzeptiert
datum: 2026-12-29
gilt_fuer:
  - src/routes/einsatz_einheit.rs
  - src/routes/lage_snapshot.rs
  - crates/lifeline-fachmodule/src/einheit/mod.rs
  - crates/lifeline-fachmodule/src/lage_snapshot/repo.rs
herleitung:
  - https://zunder.rubeen.dev/#/aufgabe/i11sywc04lmsrolmf7o84ss6
---

# ADR-0206: Namen der Besatzung gehen nur an eine Sitzung mit Freigabe Personal, der Einheitsführer bleibt

## Regeln

- MUST: Jede Antwort mit `EinheitAnzeige` geht durch `fuer_leser` in
  `src/routes/einsatz_einheit.rs`: ohne Freigabe Personal (`darf_zielmodul::<Personal>`) ruft sie
  `EinheitAnzeige::ohne_personennamen`. Ein neuer Weg, der Einheiten ausliefert, tut dasselbe.
- MUST: Ohne Freigabe fehlt nur `name` an `personal_mitglieder` und `letzte_besetzung.personal`.
  Der Eintrag bleibt mit Kennung, Funktion, Position und „führt“, damit Anzahl und Stärke stimmen.
- MUST NOT: `fuehrer_name` fällt nicht unter diese Regel. Der Einheitsführer ist eine
  Führungsangabe wie Abschnittsleitung, Führungskräfte der Lagekarte und Kommunikationsplan.
- MUST: Ein Lagebild-Stand friert keine Namen der Besatzung ein; beim Lesen eines älteren Stands
  nimmt `src/routes/lage_snapshot.rs` sie für alle heraus.
- SHOULD: Die Oberfläche zeigt ohne Namen die Zahl und „keine Freigabe“ statt leerer Zeilen
  (`frontend/src/kraefte/besatzungNamen.ts`).

## Prüfung

```sh
verlange 'fn fuer_leser' 'src/routes/einsatz_einheit.rs'
verlange 'darf_zielmodul::<Personal>' 'src/routes/einsatz_einheit.rs'
verlange 'ohne_personennamen' 'crates/lifeline-fachmodule/src/lage_snapshot/repo.rs'
verlange 'fn ohne_personennamen' 'src/routes/lage_snapshot.rs'
```

## Kontext

Der Server lieferte mit jeder Einheit die Namen ihrer Mitglieder an alle, die Einheiten sehen,
auch ohne Freigabe Personal; die alte Einheitenseite zeigte sie an (aufgefallen bei LLH-2664).
Ruben entschied am 29.12.2026: Namen nur mit Freigabe, Anzahl und Stärke für alle, der
Einheitsführer bleibt sichtbar.

## Konsequenzen

Rollen ohne Personal sehen die Besatzung nur noch gezählt; den Einheitsführer wählen können sie
nicht mehr, lesen schon. Gekoppelte Geräte bekommen nie Namen, weil keine Funktionsansicht das
Modul Personal führt. Alte Lagebild-Stände verlieren die Namen der Besatzung beim Lesen, keine
Karte zeigt sie.
