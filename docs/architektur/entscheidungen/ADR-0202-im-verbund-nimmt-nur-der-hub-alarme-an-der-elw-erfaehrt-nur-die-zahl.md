---
id: ADR-0202
titel: Im Verbund nimmt nur der Hub Alarme an, der ELW erfährt nur die Zahl
status: akzeptiert
datum: 2026-12-24
gilt_fuer:
  - crates/lifeline-einsatz/src/alarmuebernahme/repo.rs
  - crates/lifeline-fachmodule/src/alarmuebernahme/repo.rs
  - crates/lifeline-fuehrung/src/instanz/melden.rs
  - src/routes/einwurf_zugaenge.rs
  - src/routes/einsatzvorschlag.rs
  - frontend/src/einsatzvorschlag/**
herleitung:
  - Zunder LLH-1679 (Entwurf und vier Entscheidungen, freigegeben von Ruben 24.12.2026, Projektdatei LLH-1679/entwurf.md)
  - docs/konzepte/2026-10-29-instanzkopplung-elw-hub.md
---

# ADR-0202: Im Verbund nimmt nur der Hub Alarme an, der ELW erfährt nur die Zahl

## Regeln

- MUST: Eine Org, die über eine Standard-Kopplung beim Hub gemeldet ist, nimmt am ELW keine
  Alarme an: Einwurf, signierte Route, Adapter und Probealarm sind dort zu (Probealarm 409).
- MUST: Der Hub nennt dem ELW in der Antwort auf die Meldung je Org nur die Zahl offener
  Einsatzvorschläge ohne Probealarme (`einsatzvorschlaege_offen`, `Fluss::Alarme`).
- MUST NOT: Inhalt, Ort, Quelle oder Rohdaten eines Vorschlags gehen über die Kopplung an den
  ELW, solange kein Mensch am Hub einen Einsatz daraus gemacht hat.
- MUST: Ein angenommener Vorschlag wird ein Einsatz des Hubs (Epoche 1); der ELW übernimmt ihn
  wie jeden anderen über „Führung anfragen“.
- MUST: Verknüpfen am Hub mit einem Einsatz, den eine andere Instanz führt, schreibt den
  ETB-Eintrag zur Herkunft als Antrag an den Führer (`etb_beantragen_tx`) und setzt die
  Einsatznummer nicht; ist der Abgleich des Spiegels beendet, 409.
- SHOULD: Eine Direktkopplung zweier ELW und eine Kopplung „vor Ort“ tragen keine Alarme; dort
  nimmt jede Seite selbst an.

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verlange 'traegt\(super::Fluss::Alarme\)' 'crates/lifeline-fuehrung/src/instanz/melden.rs'
verlange 'fn zahl_offen' 'crates/lifeline-einsatz/src/alarmuebernahme/repo.rs'
verlange 'etb_beantragen_tx' 'crates/lifeline-fachmodule/src/alarmuebernahme/repo.rs'
verlange 'gesperrt_grund' 'src/routes/einwurf_zugaenge.rs'
verbiete 'alarmuebernahme::repo::(offene|laden|verlauf)' 'crates/lifeline-fuehrung/src/instanz/**/*.rs'
```

## Kontext

Mit einem gekoppelten ELW gäbe es zwei Stellen, an denen derselbe Alarm Einsatz werden kann.
Zwei Einsätze für ein Ereignis wären im Verbund schwer zusammenzuführen, und Alarmdaten sollen
nur dort liegen, wo der Aufgabenträger die Übernahme freigegeben hat. Der ELW braucht trotzdem
den Hinweis, dass am Hub etwas wartet, auch ohne eigenen Zugang zum Hub.

## Konsequenzen

Es gibt im Verbund genau einen Ort der Entscheidung, und der ELW bekommt den Einsatz über den
bestehenden Weg der Führung. Am ELW sieht man nur „n Einsatzvorschläge am Hub“ und öffnet den
Hub, um zu entscheiden; ohne Verbindung zum Hub bleibt die Zahl auf dem letzten Stand. Die
Zahl kommt im Takt der Meldung (60 s), nicht sofort.
