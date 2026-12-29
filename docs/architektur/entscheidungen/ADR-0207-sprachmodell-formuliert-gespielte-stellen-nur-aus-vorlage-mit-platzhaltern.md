---
id: ADR-0207
titel: Ein Sprachmodell formuliert gespielte Stellen nur aus einer Vorlage mit Platzhaltern und entscheidet nie, was passiert
status: akzeptiert
datum: 2026-12-29
gilt_fuer:
  - crates/lifeline-einsatz/src/uebung/spieler/**
  - crates/lifeline-fachmodule/src/uebung/**
herleitung:
  - /mnt/project-files/LLH-2723/entwurf.md
  - https://zunder.rubeen.dev/#/aufgabe/g4hg6bya04v8gelkswf93bbf
---

# ADR-0207: Ein Sprachmodell formuliert gespielte Stellen nur aus einer Vorlage mit Platzhaltern und entscheidet nie, was passiert

## Regeln

- MUST: Das Ablaufmodell einer gespielten Stelle entscheidet allein, was passiert, und schreibt
  seinen Textbaustein. Das Sprachmodell ersetzt nur das Feld, das die Handlung als `wortlaut`
  nennt (`spieler::wortlaut::anwenden`), kurz vor dem Senden; das Ablaufmodell bekommt seine
  Handlung unverändert zurück.
- MUST: Ins Modell gehen nur die feste Anweisung (`wortlaut::anweisung`), die Stellenart und die
  Vorlage (`Wortlaut::vorlage`): der Baustein ohne Anfang, jeder Wert außerhalb von
  `text::OFFEN` und jeder geschützte Wert eines Fakts als Platzhalter `{A}`, `{B}` …
- MUST NOT: Namen, Stellennamen, Freitext der Übenden (Wortlaut einer Rückfrage, Art einer
  Nachforderung) gehen ins Modell; Vorlage oder Antwort stehen in einem Log oder Fehler.
- MUST: Eine Antwort gilt nur, wenn `Wortlaut::pruefen` sie annimmt (gleiche Platzhalter gleich
  oft, gleiche Zahlen und Sichtungskategorien in gleicher Reihenfolge, eine Zeile, höchstens
  300 Zeichen); sonst bleibt der Baustein. Den Anfang („{Stelle}: “, „Zu Ihrer Anfrage Nr. N: “)
  setzt immer der Rahmen.
- MUST: Die Übung wartet nie: Zeitdeckel je Ruf (`JE_RUF`), Budget je Takt und Übung
  (`JE_TAKT`), nach einem Fehlschlag in diesem Takt kein weiterer Ruf und das Modell der Org
  `uebung::sprachmodell::PAUSE` lang nicht. Der Ruf liegt außerhalb jeder Schreibtransaktion.
- MUST: Das Modell kommt nur über die Anbindung `sprachmodell` der Org (ADR-0178,
  `live_kontext`, `Rahmen::sprachmodell`), nur mit Schalter `uebung.sprachmodell` an; ohne
  Anbindung, am Hub oder mit angehaltener Anbindung bleiben die Bausteine.

## Prüfung

```sh
verlange 'fn anwenden' 'crates/lifeline-einsatz/src/uebung/spieler/wortlaut.rs'
verlange 'fn pruefen' 'crates/lifeline-einsatz/src/uebung/spieler/wortlaut.rs'
verlange 'tokio::time::timeout' 'crates/lifeline-einsatz/src/uebung/spieler/wortlaut.rs'
verlange 'live_kontext\(' 'crates/lifeline-fachmodule/src/uebung/sprachmodell.rs'
verlange 'wortlaut::anwenden' 'crates/lifeline-einsatz/src/uebung/spieler/mod.rs'
verbiete 'tracing::[a-z]+!\(.*(vorlage|antwort|text|kern)' 'crates/lifeline-einsatz/src/uebung/spieler/wortlaut.rs' 'crates/lifeline-fachmodule/src/uebung/sprachmodell.rs'
verbiete 'reqwest::Client' 'crates/lifeline-einsatz/src/uebung/spieler/wortlaut.rs' 'crates/lifeline-fachmodule/src/uebung/sprachmodell.rs'
```

## Kontext

Gespielte Stellen (ADR-0205) melden aus Textbausteinen; das klingt nach Formular. Ruben
entschied am 28.12.2026 „Regeln entscheiden, Sprachmodell formuliert“, mit Rückfall auf die
Bausteine ohne Netz. ADR-0178 ließ ein Modell nur Lageberichtsabschnitte formulieren und hielt
fest, dass Meldungstexte eine neue Entscheidung bräuchten; das ist diese.

## Konsequenzen

Eine Org mit Anbindung bekommt natürlicher klingende Meldungen, ohne dass sich der Ablauf einer
Übung ändert: Gleiches Drehbuch, gleicher Startwert und gleiche Eingaben ergeben dieselben
Handlungen. Die Prüfung verwirft manche brauchbare Umformulierung (etwa „zwei“ statt „2“); dann
bleibt der Baustein. Ein neuer Textbaustein mit einem Wert aus Personendaten oder Freitext
braucht nichts, er ist geschützt, solange sein Platzhalter nicht in `text::OFFEN` steht.
