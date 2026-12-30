---
id: ADR-0121
titel: Das Manifest des Offline-Katalogs ist mit Ed25519 signiert, der Hub prüft es gegen einkompilierte Schlüssel
status: ersetzt
ersetzt_durch: ADR-0194
datum: 2026-11-30
gilt_fuer:
  - crates/karten-katalog/**
  - karten-service/src/manifest.rs
  - karten-service/src/build/mod.rs
  - crates/lifeline-fachmodule/src/karte/katalog.rs
  - crates/lifeline-fachmodule/src/karte/mbtiles.rs
herleitung:
  - Zunder LLH-2203 (Entwurf im Auto-Modus am 30.11.2026, Grundsatz aus LLH-2171)
  - Security-Review LLH-2165 (HUEL-09, QUER-08)
---

# ADR-0121: Das Manifest des Offline-Katalogs ist mit Ed25519 signiert, der Hub prüft es gegen einkompilierte Schlüssel

## Regeln

- MUST: Der karten-service legt mit `KS_MANIFEST_SCHLUESSEL` neben `offline-katalog-manifest.json`
  die Hülle `offline-katalog-manifest.signiert.json` ab (`karten_katalog::signatur`), die Hülle
  zuerst. Signiert wird `KONTEXT` und die Bytes des Manifests.
- MUST: Vertraut der Hub mindestens einem Schlüssel (`crates/karten-katalog/manifest-schluessel.pub`
  oder `--offline-katalog-schluessel`), nimmt er nur eine gültige Hülle an; ohne sie bleibt der
  letzte geprüfte Stand.
- MUST NOT: Bei fehlender oder ungültiger Hülle fällt ein Hub mit Schlüssel nicht auf das
  unsignierte Manifest zurück.
- SHOULD: Ohne vertrauten Schlüssel (Übergang) nimmt der Hub das unsignierte Manifest an und warnt.
- MUST: Mit Schlüssel liest der karten-service seinen Bestand beim Start aus der geprüften Hülle;
  eine Hülle mit fremdem Schlüssel hält den Start an.
- MUST NOT: Ein privater Schlüssel steht nicht im Repo; einen neuen Schlüssel erzeugt
  `karten-service schluessel-erzeugen` dort, wo er bleibt.
- MUST: `http` als Kartenquelle gilt nur im Entwicklungsbau (`cfg!(debug_assertions)`).
- MUST: Heruntergeladene SQLite-Dateien öffnet der Hub über `mbtiles::optionen_fremde_datei`.

## Prüfung

```sh
verlange 'pub const HUELLE_DATEI' crates/karten-katalog/src/signatur.rs
verlange 'verify_strict' crates/karten-katalog/src/signatur.rs
verlange 'cfg!\(debug_assertions\) && host_ist_loopback_http' crates/karten-katalog/src/lib.rs
verlange 'h\.pruefe\(vertraut\)' crates/lifeline-fachmodule/src/karte/katalog.rs
verlange 'pragma\("trusted_schema", "OFF"\)' crates/lifeline-fachmodule/src/karte/mbtiles.rs
verlange 'optionen_fremde_datei' crates/lifeline-fachmodule/src/geocoding/offline.rs
verlange 'ct_eq' karten-service/src/api.rs
```

## Kontext

Das Manifest trägt URL und Prüfsumme jeder Karte und jedes Adressindex; wer in den Bucket
schreibt, bestimmte beides und damit Dateien, die jeder Hub selbsttätig lädt und öffnet. Einkompilierte
Prüfsummen hätten jeden Kartenstand an ein Hub-Release gebunden und die Selbstaktualisierung
(LFH-993) ausgehebelt. Ältere Hubs lesen das nackte Array weiter, deshalb bleibt es neben der Hülle.

## Konsequenzen

Ein Schreiber des Buckets kann ohne den privaten Schlüssel keine fremde Karte mehr unterschieben,
aber eine ältere, gültig signierte Hülle zurücklegen (älterer echter Stand, hingenommen).
Betreiber eines eigenen karten-service brauchen `--offline-katalog-schluessel`, sobald ein
Schlüssel einkompiliert ist. Ein Schlüsselwechsel heißt: neuen Schlüssel dazuschreiben, Hülle im
Bucket löschen, Dienst umstellen, alten Schlüssel streichen (Runbook).
