---
id: ADR-0119
titel: Uploads sind je Konto, nach Mindestdurchsatz und nach freiem Platz begrenzt, an einer Stelle vor dem Handler
status: akzeptiert
datum: 2026-11-30
gilt_fuer:
  - crates/lifeline-fachmodule/src/transfer.rs
  - crates/lifeline-fachmodule/src/speicher.rs
  - crates/lifeline-fachmodule/src/anhang/mod.rs
  - src/app.rs
herleitung:
  - docs/superpowers/specs/2026-11-30-nuaecp0s-uploads-begrenzen-design.md
---

# ADR-0119: Uploads sind je Konto, nach Mindestdurchsatz und nach freiem Platz begrenzt, an einer Stelle vor dem Handler

## Regeln

- MUST: Jede Upload-Route (Body-Grenze über 4 MiB) trägt den Stapel `upload_grenze` aus
  `src/app.rs`: außen `transfer::upload_konto` (Konto, Mindestplatz, Plätze je Konto,
  Speicherhinweis), innen `transfer::upload_grenze` (gemeinsamer Platz, Mindestdurchsatz).
  Wächter: `tests/zulassung_guard.rs`.
- MUST: Ein Konto hat höchstens `transfer::MAX_UPLOADS_JE_KONTO` gleichzeitige Uploads; ein
  weiterer bekommt sofort 429 mit `Retry-After`, ohne einen gemeinsamen Platz zu belegen.
- MUST: Ein Upload, der in einem `DURCHSATZ_FENSTER` weniger als `MINDEST_BYTES_JE_FENSTER`
  liefert, endet mit 408; Pausen, in denen der Handler nicht liest, zählen nicht.
- MUST NOT: Uploads bekommen keine feste Gesamtdauer.
- MUST: Bleibt nach einem Upload weniger als der Mindestplatz frei (`speicher::pruefe_platz`),
  antwortet der Server 503 mit gemessenen Zahlen, bevor er ein Byte liest; ist der Platz nicht
  messbar, geht der Upload durch.
- MUST: Der Dateiname eines Uploads wird in `anhang::ermittle_mime_aus` gegen
  `anhang::DATEINAME_MAX` geprüft (400), nie gekürzt.
- MUST: Eine neue Tabelle mit Datei-Bytes eines Einsatzes zählt in `speicher::einsatz_belegt`.
- MUST NOT: Die Grenzen stehen nicht in einem prozessweiten `OnceLock`; sie reisen in
  `AppState::speicher` und `RouterOptionen::upload_durchsatz`.

## Prüfung

```sh
verlange 'pub const MAX_UPLOADS_JE_KONTO: usize' crates/lifeline-fachmodule/src/transfer.rs
verlange 'speicher::pruefe_platz' crates/lifeline-fachmodule/src/transfer.rs
verlange 'pruefe_dateiname\(dateiname\)\?' crates/lifeline-fachmodule/src/anhang/mod.rs
verlange 'transfer::upload_konto' src/app.rs
verbiete 'LeerlaufBody' crates/lifeline-fachmodule/src/transfer.rs
verbiete 'OnceLock' crates/lifeline-fachmodule/src/speicher.rs
```

## Kontext

Das Security-Review vom 29.11.2026 (LLH-2165, DATEI-04 und DATEI-07) fand drei Lücken: ein
Dateiname ohne Grenze im append-only-ETB, vier gemeinsame Upload-Plätze, die ein Konto mit
einem Byte je Minute dauerhaft belegen konnte, und kein Schutz vor einem vollen Datenträger.
Neun Handler und das Archiv-Einspielen speichern auf eigenen Wegen; nicht alle gehen durch
`anhang::pruefe_vor_persist`.

## Konsequenzen

Jede künftige Upload-Route bekommt die Grenzen allein über den Stapel, ohne Code im Handler.
Zwei Konten können die vier gemeinsamen Plätze weiterhin füllen, aber nur über dem
Mindestdurchsatz. Die Konto-Schicht liest die Sitzung ein zweites Mal (eine Abfrage je Upload).
Routen mit kleiner Body-Grenze (Organisationslogo, Importe) bleiben bewusst ohne diese Grenzen.
