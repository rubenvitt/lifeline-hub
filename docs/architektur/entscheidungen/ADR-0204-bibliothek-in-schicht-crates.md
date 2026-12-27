---
id: ADR-0204
titel: Die Bibliothek ist in Schicht-Crates geschnitten, der Hub gibt sie als Fassade weiter
status: akzeptiert
datum: 2026-12-27
gilt_fuer:
  - crates/lifeline-kern/**
  - crates/lifeline-fachmodule/**
  - src/lib.rs
  - quellwurzeln.txt
herleitung:
  - https://zunder.rubeen.dev/#/aufgabe/tk1wa8lcn5np6z4hr9m4h8j7
---

# ADR-0204: Die Bibliothek ist in Schicht-Crates geschnitten, der Hub gibt sie als Fassade weiter

## Regeln

- MUST: Grundbausteine ohne Fachwissen (Fehler, Datenbank, Transaktion, Zeit, ausgehende
  Clients, Wire-Enums) liegen in `crates/lifeline-kern`. Ein neuer solcher Baustein kommt dorthin.
- MUST NOT: Der Kern verweist auf kein Modul darüber (`einsatz`, `instanz`, `routes`, `app` …).
  Was Fachwissen braucht, bleibt oben; ein Fachtyp kommt per `impl From<FachTyp> for AppError`
  in seinem eigenen Modul zum Fehler.
- MUST: `src/lib.rs` gibt jedes Schicht-Crate per `pub use lifeline_<name>::{…}` weiter, damit
  `crate::db`, `lifeline_hub::error` usw. gültig bleiben.
- MUST: Jede Quellwurzel steht in `quellwurzeln.txt`. Wächter und Skripte, die den Quelltext
  durchsuchen, lesen die Liste (`lifeline_kern::quellwurzeln`, `scripts/lib/quellwurzeln.sh`).
- MUST: Testhilfen eines Crates stehen hinter `cfg(any(test, feature = "testhilfen"))`; das
  Feature schaltet nur eine Dev-Abhängigkeit ein.

## Prüfung

```sh
verbiete 'crate::(einsatz|instanz|routes|app|stab|benachrichtigung|karte)::' 'crates/lifeline-kern/src/**/*.rs'
verbiete 'lifeline_hub::' 'crates/lifeline-kern/src/**/*.rs'
verlange '^pub use lifeline_kern::\{' 'src/lib.rs'
verlange '^crates/lifeline-kern/src$' 'quellwurzeln.txt'
verlange '^testhilfen = \[\]' 'crates/lifeline-kern/Cargo.toml'
verlange '^pub use lifeline_fachmodule::\{' 'src/lib.rs'
verlange '^crates/lifeline-fachmodule/src$' 'quellwurzeln.txt'
verlange '^testhilfen = \[\]' 'crates/lifeline-fachmodule/Cargo.toml'
```

## Kontext

Der Bau der Unit-Tests einer Bibliothek von über 500 000 Zeilen brauchte je rustc bis 16 GB und
wuchs um etwa 2,5 GB im Monat (LLH-2692). Ein rustc baut ein Crate; nur ein Schnitt in Crates
senkt die Spitze. 110 von 122 Modulen hängen in einem Zyklus, also wird in Schichten geschnitten:
erst der Kern, dann Web von Fach, dann Fach in drei Crates.

## Konsequenzen

Jedes Crate baut für sich und mit weniger Speicher; Pfade im Hub bleiben dank Fassade gleich.
Dafür braucht ein Kern-Baustein, der Fachwissen bräuchte, einen Weg über `From` oder einen
Parameter, und Wächter müssen alle Quellwurzeln kennen. Sichtbarkeit wird gröber: was ein Crate
darüber nutzt, ist `pub` statt `pub(crate)`.
