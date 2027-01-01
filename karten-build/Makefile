# karten-build/Makefile — Shortbread-MBTiles bau-zeitig erzeugen (VersaTiles-Planetiler).
# Läuft NUR beim Bau, nie in der App. Fertiges Upstream-Image, kein Custom-Dockerfile. Docker nötig.
#
# AREA = Geofabrik-Gebietsname (gegen den Geofabrik-Index gematcht), z. B. "germany" oder "bremen"
#        (NICHT die Pfadnotation "europe/germany/bremen").
AREA   ?= germany
FORMAT ?= mbtiles
OUT    ?= out
# LLH-1546 (R15): Image per Datums-Tag UND Digest gepinnt, damit zwei Bauten desselben Stands
# dieselben Kacheln liefern und eine neue Upstream-Version nicht unbemerkt wirkt. Heben: neuen
# Datums-Tag auf hub.docker.com/r/versatiles/versatiles-planetiler/tags wählen, Digest mit
# `docker buildx imagetools inspect versatiles/versatiles-planetiler:<tag>` lesen, beide hier
# ersetzen und eine Region probebauen (`make tiles AREA=bremen && make validate`).
IMAGE  := versatiles/versatiles-planetiler:2026-11-09@sha256:403be2da98557a2bd9339b25b45f48cd5f0c46965f2797cd601d85776bd82ad6
# HOST_OUT = derselbe Ordner wie $(OUT), aber so, wie ihn der DOCKER-DAEMON sieht (LFH-602).
# Läuft `make` selbst in einem Container und spricht über den gemounteten Socket mit dem
# Daemon des Hosts, löst der Daemon den `-v`-Pfad auf dem HOST auf — $(CURDIR) ist dort ein
# Pfad, den es nicht gibt, und Docker legt stillschweigend einen leeren Ordner an: der Bau
# läuft durch, das Ergebnis landet aber außerhalb des Containers und die Bounds-Prüfung
# findet nichts. Ohne Container ist beides derselbe Pfad, der Default ändert daher nichts.
HOST_OUT ?= $(CURDIR)/$(OUT)

# LLH-1119: Binary des karten-service (Subkommando `adressindex`); im Abbild liegt es im PATH.
KARTEN_SERVICE ?= karten-service

# LLH-2769: Docker-CLI (Tests setzen eine Attrappe ein) und Pause zwischen zwei Abrufen des Abbilds.
DOCKER     ?= docker
PULL_PAUSE ?= 20

.PHONY: tiles tiles-start vorbereiten validate adressen
# Bau von Hand: im Vordergrund, der Container verschwindet mit seinem Ende.
tiles: vorbereiten
	$(DOCKER) run --pull=never --name ks-$(AREA) --rm -v "$(HOST_OUT):/app/data" $(IMAGE) \
	  --area $(AREA) --format $(FORMAT) --checksum
	@echo "Fertig. Fertige Datei liegt in $(CURDIR)/$(OUT)/result/osm*.$(FORMAT) (+ .sha256; Abbild 2026-11-09: osm-vector.<area>.<datum>)."
	@echo "Diese .mbtiles hosten und URL + Groesse + SHA256 in crates/lifeline-fachmodule/src/config.rs::default_offline_katalog() pinnen."
	@echo "Rest von $(OUT)/ (Quelldaten/tmp, mehrere hundert MB) kann geloescht werden."

# LLH-2769: Bau durch den karten-service. Der Container läuft abgekoppelt und ohne --rm, damit ein
# Neustart des Dienstes ihn nicht verliert: der neue Dienst erkennt ihn am Label, wartet auf sein
# Ende oder liest den Exit-Code. Der Dienst räumt ihn nach dem Veröffentlichen weg.
tiles-start: vorbereiten
	$(DOCKER) run --detach --pull=never --name ks-$(AREA) --label "$(LABEL)" \
	  -v "$(HOST_OUT):/app/data" $(IMAGE) --area $(AREA) --format $(FORMAT) --checksum

vorbereiten:
	mkdir -p "$(CURDIR)/$(OUT)"
	# LFH-200: Der geteilte sources-Cache (`out/sources/`) darf pro Build nur die AKTUELLE Region als
	# *.osm.pbf enthalten. Der Renumber-Schritt im Image nimmt `find … ! -name renumbered.osm.pbf |
	# head -1` — bei mehreren Region-PBFs immer dieselbe (erste) Datei, sodass `--area` ignoriert wird
	# und JEDER Build dieselbe Region liefert. Also die Region-PBFs (klein, werden neu geladen) +
	# renumbered.osm.pbf vor dem Build entfernen; Wasser-Polygone/Countries/tile_weights bleiben gecacht.
	rm -f "$(CURDIR)/$(OUT)/sources/"*.osm.pbf "$(CURDIR)/$(OUT)/sources/renumbered.osm.pbf"
	# LFH-927: Der Container trägt einen festen Namen, damit karten-service ihn nach einer
	# Zeitüberschreitung gezielt beenden kann (`docker rm -f ks-<area>`) — ein beendetes `make`
	# nimmt den Container nicht mit. Ein verwaister Container gleichen Namens geht vorher weg.
	# Das Image wird in einem eigenen Schritt gezogen: stirbt make während eines hängenden Pulls,
	# startet danach kein Container mehr, den niemand beaufsichtigt (`run --pull=never`). Gezogen
	# wird wie bisher nur, wenn das Image fehlt.
	$(DOCKER) rm -f ks-$(AREA) >/dev/null 2>&1 || true
	# LLH-2769: Ein einzelner Fehler beim Abruf soll keine Region kosten, also drei Versuche.
	$(DOCKER) image inspect $(IMAGE) >/dev/null 2>&1 || { n=1; until $(DOCKER) pull $(IMAGE); do \
	  if [ $$n -ge 3 ]; then echo "Abbild nach $$n Versuchen nicht abrufbar" >&2; exit 1; fi; \
	  echo "Abruf des Abbilds gescheitert (Versuch $$n von 3), weiter in $(PULL_PAUSE) s" >&2; \
	  sleep $(PULL_PAUSE); n=$$((n + 1)); done; }

validate:
	@f=$$(ls "$(CURDIR)/$(OUT)"/result/osm*.mbtiles 2>/dev/null | head -1); \
	if [ -z "$$f" ]; then echo "keine osm*.mbtiles in $(OUT)/result/ — erst 'make tiles'"; exit 1; fi; \
	echo "Datei: $$f"; \
	sqlite3 "$$f" "SELECT 'tiles=' || count(*) FROM tiles;"; \
	sqlite3 "$$f" "SELECT name||'='||substr(value,1,120) FROM metadata WHERE name IN ('format','minzoom','maxzoom','json');"

# LLH-1119: Offline-Adressindex aus dem Region-Extrakt, den `tiles` in out/sources/ hinterlässt
# (nicht renumbered.osm.pbf). Der karten-service baut ihn im Regionenbau selbst mit
# (`MakeRunner::baue_adressindex`); dieses Ziel ist der Handweg, etwa nach einem `make tiles`.
adressen:
	@pbf=$$(ls -t "$(CURDIR)/$(OUT)"/sources/*.osm.pbf 2>/dev/null | grep -v '/renumbered.osm.pbf$$' | head -1); \
	if [ -z "$$pbf" ]; then pbf=$$(ls "$(CURDIR)/$(OUT)"/sources/renumbered.osm.pbf 2>/dev/null); fi; \
	if [ -z "$$pbf" ]; then echo "kein Region-Extrakt in $(OUT)/sources/ — erst 'make tiles AREA=$(AREA)'"; exit 1; fi; \
	mkdir -p "$(CURDIR)/$(OUT)/result"; \
	$(KARTEN_SERVICE) adressindex --pbf "$$pbf" --out "$(CURDIR)/$(OUT)/result/osm.$(AREA).adressen.sqlite"
