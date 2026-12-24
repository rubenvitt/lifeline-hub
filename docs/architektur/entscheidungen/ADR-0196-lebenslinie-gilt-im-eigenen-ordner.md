---
id: ADR-0196
titel: Das Design System Lebenslinie gilt im eigenen Ordner und geht dort den alten Gestaltungs-ADRs vor
status: akzeptiert
datum: 2026-12-24
gilt_fuer:
  - frontend/src/lebenslinie/**
herleitung:
  - docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md
  - docs/superpowers/plans/2026-12-24-lebenslinie-etappe-1-2.md
  - Zunder LLH-2661 (Entwurf und Plan freigegeben von Ruben am 24.12.2026)
---

# ADR-0196: Das Design System Lebenslinie gilt im eigenen Ordner und geht dort den alten Gestaltungs-ADRs vor

## Regeln

- MUST: In `frontend/src/lebenslinie/` gelten die Regeln der Spec
  `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md` (Abschnitte 4 bis 6).
  Widersprechen sie ADR-0054, ADR-0056, ADR-0057, ADR-0061, ADR-0067, ADR-0070 oder ADR-0094, geht
  dort die Spec vor; was ihr nicht widerspricht, gilt auch dort weiter.
- MUST: Außerhalb des Ordners gelten diese sieben ADRs unverändert, bis die letzte alte Seite weg
  ist. Erst dann löst eine neue ADR sie ab.
- MUST: Farbe, Schriftstufen und Maße des Ordners stehen nur in
  `frontend/src/lebenslinie/grund.css`, gewählt über `data-licht` und `data-hand` an der Klasse
  `ll`; Regel: `frontend/src/lebenslinie/AGENTS.md`.
- MUST: Die Schrift wächst nur im Ordner mit der Hand. Eine alte Seite im neuen Rahmen behält ihre
  Größen.

## Prüfung

```sh
verlange 'data-licht' 'frontend/src/lebenslinie/grund.css'
verlange 'data-hand' 'frontend/src/lebenslinie/grund.css'
verlange 'Text hält sein Maß' 'frontend/src/lebenslinie/kontrast.test.ts'
```

## Kontext

Die Oberfläche wird Seite für Seite auf ein neues Design System umgestellt, alt und neu stehen
dabei mehrere Wochen nebeneinander. Die Spec verlangt an mehreren Stellen anderes als die
geltenden ADRs, etwa eine Schrift, die mit der Hand wächst. Angenommene ADRs sind unveränderlich,
und für die alten Seiten sollen sie weiter gelten. Als die Schrift am 17.11.2026 überall wuchs,
brachen rund 30 Layouttests.

## Konsequenzen

Wer im Ordner arbeitet, findet eine Spec statt sieben Ausnahmen; die alten Seiten und ihre Wächter
bleiben unberührt. Der Preis sind zwei Farbquellen, bis die letzte alte Seite umgezogen ist: ein
geänderter Wert in `theme/rollen.css` kommt in `grund.css` nicht an und umgekehrt. Trägt das neue
System nicht, geht der Ordner samt dieser ADR wieder weg.
