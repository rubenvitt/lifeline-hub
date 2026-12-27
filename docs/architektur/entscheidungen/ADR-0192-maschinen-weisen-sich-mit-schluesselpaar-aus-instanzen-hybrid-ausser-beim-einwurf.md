---
id: ADR-0192
titel: Maschinen weisen sich mit eigenem Schlüsselpaar und signierten Anfragen aus, Instanzen hybrid, außer beim Einwurf
status: akzeptiert
datum: 2026-12-23
ersetzt: ADR-0034
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/**
  - src/routes/instanz.rs
  - crates/lifeline-fachmodule/src/auth/unterschrift/**
  - crates/lifeline-fachmodule/src/public_api/einwurf/**
herleitung:
  - docs/superpowers/specs/2026-12-23-xqriq2xf-hybride-signaturen-design.md
  - openspec/changes/archive/2026-11-08-ckq15vzr-instanzkopplung-schluessel/design.md
  - openspec/changes/archive/2026-11-13-s1i56dpt-einwurf-zugang/design.md
  - docs/konzepte/2026-10-29-instanzkopplung-elw-hub.md
  - docs/konzepte/2026-11-11-oeffentliche-api.md
---

# ADR-0192: Maschinen weisen sich mit eigenem Schlüsselpaar und signierten Anfragen aus, Instanzen hybrid, außer beim Einwurf

## Regeln

- MUST: Eine Maschine (gekoppelte Instanz, Fremdsystem nach ADR-0022) hat ein eigenes
  Ed25519-Schlüsselpaar, eine gekoppelte Instanz dazu ein ML-DSA-65-Paar (ADR-0191); der Server
  speichert vom Gegenüber nur die öffentlichen Schlüssel.
- MUST: Jede Anfrage trägt ein kurzlebiges kompaktes JWS (`alg` EdDSA oder `EdDSA+ML-DSA-65`
  nach ADR-0191, höchstens 60 s) mit
  `iss`, `aud`, `jti`, `htm`, `htu` und dem Hash des Bodys `bh`; jede Antwort ist ebenso signiert
  und nennt die `jti` der Anfrage (`src/instanz/signatur.rs`).
- MUST NOT: Ein anderer `alg` als diese beiden wird angenommen, auch nicht `none`; welcher gilt,
  legt der Schlüssel des Prüfers fest (`signatur::Pruefschluessel`), nie der Kopf.
- MUST: Geprüft wird in einem Extractor vor dem Handler (`src/instanz/extractor.rs`); der
  Wiederholschutz über `jti` liegt in der DB, nicht im Prozessspeicher.
- MUST: Der Einstieg geschieht per Einmal-Code eines Org-Admins, aus dem beide Seiten Prüfwerte
  über ihre öffentlichen Schlüssel ableiten (`src/instanz/code.rs`); der Code selbst geht nie über
  die Leitung.
- MUST NOT: Routen unter `/api/instanz/` nehmen ein geteiltes Geheimnis oder ein Bearer-Token als
  Anmeldung einer Maschine an.
- MUST: Einzige Ausnahme vom Schlüsselpaar ist der Einwurf nach ADR-0023: ein Schlüssel im Pfad,
  nur unter `/api/v1/intake/`, nur schreibend und nur über TLS.
- MUST NOT: Ein Einwurf-Schlüssel gilt an einer anderen Route als Anmeldung, und er steht nie in
  einem Kopf.
- SHOULD: Eine weitere Ausnahme bekommt eine eigene ADR, die diese ersetzt, statt eine Route
  still mit einem Geheimnis zu öffnen.

## Prüfung

```sh
verlange 'kopf\.alg != ALG_EDDSA && kopf\.alg != ALG_HYBRID' crates/lifeline-fachmodule/src/instanz/signatur.rs
verlange 'Pruefschluessel::Hybrid\(\.\.\), false' crates/lifeline-fachmodule/src/instanz/signatur.rs
verlange 'LEBENSDAUER_S: i64 = 60' crates/lifeline-fachmodule/src/instanz/signatur.rs
verlange 'remember_jti' crates/lifeline-fachmodule/src/instanz/extractor.rs
verlange 'impl FromRequest<AppState> for GekoppelteInstanz' crates/lifeline-fachmodule/src/instanz/extractor.rs
verbiete '[Bb]earer' 'crates/lifeline-fachmodule/src/instanz/**' src/routes/instanz.rs
verbiete 'AUTHORIZATION|[Bb]earer' 'crates/lifeline-fachmodule/src/public_api/einwurf/**'
```

## Kontext

ADR-0034 hielt die Regeln von ADR-0014 zum Verfahren fest: Schlüsselpaar je Maschine, jede
Anfrage signiert (Muster DPoP/`private_key_jwt`), Ausnahme Einwurf (ADR-0023). Seit LLH-2653
signieren gekoppelte Instanzen hybrid (ADR-0191); diese ADR übernimmt alle Regeln und ändert nur
die zum Algorithmus. Fremdsysteme bleiben bis LLH-2654 bei EdDSA.

## Konsequenzen

Jede Maschine braucht weiter einen Schlüssel und eine Uhr, die höchstens fünf Minuten abweicht.
Ein Leck der Datenbank verrät die Instanzschlüssel (R19); Abhilfe ist der Widerruf am Gegenüber.
Der Einwurf ist schwächer als das Verfahren: Sein Schlüssel ist ein geteiltes Geheimnis in einer
URL. Er darf deshalb nur schreiben, braucht TLS und hat enge Grenzen.
