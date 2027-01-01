# karten-build — Offline-Basemap-Bau (bau-zeitig)

Erzeugt das **Shortbread-MBTiles** der Offline-Lagekarte. Läuft NUR beim Bau, nie in der App.
Nutzt das fertige Upstream-Image **`versatiles/versatiles-planetiler`** (Planetiler + Shortbread-
Profil) direkt — kein Custom-Dockerfile. Voraussetzung: Docker.

## Bauen
    make tiles AREA=germany        # ganz DE
    make tiles AREA=bremen         # kleine Region (Test)
    make validate                  # tiles-Anzahl + metadata (inkl. vector_layers) prüfen

`AREA` ist ein Geofabrik-Gebietsname (gegen den Geofabrik-Index gematcht — z. B. `germany`,
`bremen`, `berlin`), NICHT die Pfadnotation `europe/germany/bremen`. Die fertige Datei landet in
**`out/result/osm*.mbtiles`** (gzip, für uns; das Abbild 2026-11-09 nennt sie
`osm-vector.<area>.<datum>.mbtiles`, ältere `osm.<area>.<datum>.mbtiles`, der karten-service nimmt
beide, LLH-2628) + `.sha256` (via `--checksum`); daneben `.versatiles`
(Brotli, ungenutzt). Der Rest von `out/` (Quelldaten wie das Wasser-Polygon-ZIP ~880 MB, `tmp/`,
`sources/`) ist Arbeitsdaten und kann nach dem Bau gelöscht werden. Zoom = Shortbread-Default
(z2–14, `name=Shortbread`). `out/` ist gitignored.

**Wichtig (LFH-200):** Das `tiles`-Target löscht vor jedem Build die Region-`*.osm.pbf` (+
`renumbered.osm.pbf`) aus `out/sources/`. Grund: der Renumber-Schritt im Upstream-Image wählt die
Eingabe per `find … | head -1` — liegen mehrere Region-Extrakte im geteilten Cache, wird `--area`
ignoriert und **jeder Build liefert dieselbe (erste) Region**. Der Region-Extrakt ist klein und wird
neu geladen; die teuren Wasser-Polygone bleiben gecacht. Nach einem Build immer `make validate` +
die `bounds` in der `metadata` gegen die erwartete Region prüfen.

Die zugrundeliegende CLI ist `generate_tiles --area <name> --format mbtiles --checksum` (Default-
Format wäre `versatiles`, deshalb `--format mbtiles` explizit). `docker run` ohne Args startet einen
interaktiven Wizard.

Der karten-service ruft statt `tiles` das Ziel **`tiles-start`**: derselbe Bau, aber abgekoppelt, mit
Label und ohne `--rm`, damit ein Neustart des Dienstes ihn nicht verliert (LLH-2769,
[Runbook](../docs/ops/lfh-204-karten-service-ops-runbook.md), 6.4). Von Hand bleibt `tiles` richtig.

## Adressindex (LLH-1119)
Zu jeder Region baut der karten-service aus demselben OSM-Extrakt einen **Offline-Adressindex**
(`osm.<area>.adressen.sqlite`, SQLite mit FTS5 und R*-Baum: Straße, Hausnummer, PLZ, Ort, Ortsteil,
Koordinate). Damit findet der Hub Adressen ohne Internet. Er geht neben der Karte hoch
(`<slug>.<datum>.adressen.sqlite`) und steht mit `url`, `groesse` und `sha256` im Manifest
(`adressindex`); der Hub lädt ihn mit der Region. Scheitert sein Bau, erscheint die Region ohne
Index (Warnung im Log). Von Hand nach einem `make tiles`:

    make adressen AREA=bremen      # braucht das karten-service-Binary im PATH (KARTEN_SERVICE=…)

Format und Normalisierung: `crates/karten-katalog/src/adressindex.rs`.

## Publizieren
Das übernimmt der `karten-service`: er lädt `out/result/osm*.mbtiles` datiert in seinen Bucket und
schreibt `url`, `groesse` und `sha256` ins Manifest. Der Vorgabe-Katalog der App ist das Manifest
unter `https://karten.rubeen.dev` (`crates/lifeline-fachmodule/src/karte/katalog.rs`, LLH-1546); `default_offline_katalog()`
in `crates/lifeline-fachmodule/src/config.rs` ist nur die ungepinnte Baseline (Namen, Regionen, Gruppen).

## Reproduzierbarkeit
Das Image ist im `Makefile` per Datums-Tag und Digest gepinnt (`IMAGE`, LLH-1546). Heben: neuen
Datums-Tag wählen, Digest mit `docker buildx imagetools inspect
versatiles/versatiles-planetiler:<tag>` lesen, beides in `IMAGE` ersetzen und eine kleine Region
probebauen. Das Geofabrik-Extract-Datum steht im Stand der Region.

## Assets (Glyphs/Sprite)
Der Offline-Style braucht lokal gebündelte **Glyphs (OFL)** + **Sprite (CC0)** unter
`../assets/karten/{fonts,sprites}`. `gen-assets.sh` bezieht sie aus gepinnten Release-Artefakten
(versatiles-fonts `v2.2.0` → „Noto Sans Regular", nur DE/europäisch-latein-relevante Ranges;
versatiles-style `v5.13.0` → CC0-Sprite `basics` als `basemap`, +@2x). Ausführen: `bash
gen-assets.sh`; danach die erzeugten Dateien einchecken und das Backend neu bauen (rust-embed
bettet sie zur Compile-Zeit ein). Update = Tags im Skript anheben, neu laufen lassen, Provenienz
(vom Skript ausgegeben) im Commit festhalten.
