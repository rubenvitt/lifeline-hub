---
id: ADR-0194
titel: Das Manifest des Offline-Katalogs ist hybrid signiert (Ed25519 und ML-DSA-65), der Hub prüft es gegen einkompilierte Schlüssel
status: akzeptiert
datum: 2026-12-24
gilt_fuer:
  - crates/karten-katalog/**
  - karten-service/src/manifest.rs
  - karten-service/src/build/mod.rs
  - crates/lifeline-fachmodule/src/karte/katalog.rs
  - crates/lifeline-fachmodule/src/karte/mbtiles.rs
ersetzt: ADR-0121
herleitung:
  - Zunder LLH-2655, Entwurf E7 in docs/superpowers/specs/2026-12-23-xqriq2xf-hybride-signaturen-design.md
  - Zunder LLH-2203 (Ed25519-Hülle), Security-Review LLH-2165 (HUEL-09, QUER-08)
---

# ADR-0194: Das Manifest des Offline-Katalogs ist hybrid signiert (Ed25519 und ML-DSA-65), der Hub prüft es gegen einkompilierte Schlüssel

## Regeln

- MUST: Der karten-service legt mit `KS_MANIFEST_SCHLUESSEL` neben `offline-katalog-manifest.json`
  die Hülle `offline-katalog-manifest.signiert.json` ab (`format` 1, Ed25519 über `KONTEXT` und
  die Bytes des Manifests), mit `KS_MANIFEST_SCHLUESSEL_PQ` zusätzlich
  `offline-katalog-manifest.hybrid.json` (`format` 2, hybrid nach ADR-0191, `typ`
  `lifeline-offline-katalog`). Reihenfolge: hybride Hülle, Hülle 1, nacktes Manifest.
- MUST: Ein vertrauter hybrider Schlüssel steht als `h1.<ed25519>.<ml-dsa-65>` in
  `crates/karten-katalog/manifest-schluessel.pub` oder `--offline-katalog-schluessel`; eine Hülle
  2 gilt nur mit genau diesem Paar und nur, wenn beide Teilsignaturen gelten.
- MUST: Vertraut der Hub einem Schlüssel, nimmt er nur eine gültige Hülle an; ohne sie bleibt der
  letzte geprüfte Stand. Vertraut er einem hybriden Paar, holt er nur die hybride Hülle.
- MUST NOT: Vertraut der Hub einem hybriden Paar, nimmt er keine Hülle `format` 1 an, auch keine
  gültige mit demselben Ed25519-Schlüssel und auch keine unter dem Pfad der hybriden.
- MUST NOT: Bei fehlender oder ungültiger Hülle fällt ein Hub mit Schlüssel nicht auf eine ältere
  Hülle oder das unsignierte Manifest zurück.
- SHOULD: Ohne vertrauten Schlüssel (Übergang) nimmt der Hub das unsignierte Manifest an und warnt.
- MUST: Mit Schlüssel liest der karten-service seinen Bestand beim Start aus der geprüften Hülle 1;
  eine Hülle mit fremdem Schlüssel hält den Start an. Fehlt die hybride Hülle trotz
  `KS_MANIFEST_SCHLUESSEL_PQ`, schreibt er sie sofort.
- MUST NOT: Ein privater Schlüssel steht nicht im Repo; ein neues Paar erzeugt
  `karten-service schluessel-erzeugen` dort, wo es bleibt (`--nur-pq`: nur der ML-DSA-Teil neu).
- MUST: `http` als Kartenquelle gilt nur im Entwicklungsbau (`cfg!(debug_assertions)`).
- MUST: Heruntergeladene SQLite-Dateien öffnet der Hub über `mbtiles::optionen_fremde_datei`.

## Prüfung

```sh
verlange 'pub const HUELLE_DATEI' crates/karten-katalog/src/signatur.rs
verlange 'pub const HUELLE_HYBRID_DATEI' crates/karten-katalog/src/signatur.rs
verlange 'HybridVerlangt' crates/karten-katalog/src/signatur.rs
verlange 'verify_strict' crates/karten-katalog/src/signatur.rs
verlange 'cfg!\(debug_assertions\) && host_ist_loopback_http' crates/karten-katalog/src/lib.rs
verlange 'h\.pruefe\(vertraut\)' crates/lifeline-fachmodule/src/karte/katalog.rs
verlange 'verlangt_hybrid\(vertraut\)' crates/lifeline-fachmodule/src/karte/katalog.rs
verlange 'HUELLE_HYBRID_DATEI' karten-service/src/manifest.rs
verlange 'pragma\("trusted_schema", "OFF"\)' crates/lifeline-fachmodule/src/karte/mbtiles.rs
verlange 'optionen_fremde_datei' crates/lifeline-fachmodule/src/geocoding/offline.rs
verlange 'ct_eq' karten-service/src/api.rs
```

## Kontext

Das Manifest trägt URL und Prüfsumme jeder Karte und jedes Adressindex; wer in den Bucket
schreibt, bestimmt ohne Signatur beides. ADR-0121 signierte mit Ed25519, das ein Quantenrechner
bricht; Hubs laufen lange im Feld, ein Fälscher könnte später Karten unterschieben (ADR-0191).
Ältere Hubs lesen Hülle 1 oder das nackte Array weiter, deshalb bleiben beide neben Hülle 2. Ein
eigener Pfad statt einer zweiten Signatur in Hülle 1 hält ältere Hubs unberührt.

## Konsequenzen

Ein Schreiber des Buckets kann ohne beide privaten Schlüssel keine fremde Karte unterschieben, aber
eine ältere gültige Hülle zurücklegen (hingenommen). Hubs, die nur dem Ed25519-Schlüssel
vertrauen, bleiben auf Hülle 1, bis das hybride Paar einkompiliert ist; ab dann ist die Hülle 1
für sie wertlos. Betreiber eines eigenen karten-service tragen ihr Paar per
`--offline-katalog-schluessel` ein. Schlüsselwechsel wie bisher: neues Paar dazuschreiben, Hüllen
im Bucket löschen, Dienst umstellen, altes Paar streichen (Runbook).
